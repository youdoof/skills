import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, normalize, relative, sep } from "node:path";
import type { Command } from "./command.ts";
import { currentEffort, effortName } from "./effort.ts";
import { EXIT } from "./errors.ts";
import { claimedBy, holderOf, ticketNumber } from "./graph.ts";
import { writeEffort, type Changed } from "./store.ts";
import { FILENAME, KEYS, readEffort, readTicket, type Ticket, type TicketFile } from "./ticket.ts";
import { writeTicket } from "./writer.ts";

export type Severity = "error" | "warning";

/**
 * Every finding code check can report, with its severity and whether
 * `check --fix` repairs it. Codes are stable: agents act on them.
 */
export const FINDINGS = {
  "unknown-blocker": { severity: "error", fixable: false },
  "self-block": { severity: "error", fixable: false },
  cycle: { severity: "error", fixable: false },
  "duplicate-number": { severity: "error", fixable: false },
  unparseable: { severity: "error", fixable: false },
  "unknown-key": { severity: "error", fixable: false },
  "bad-key-order": { severity: "warning", fixable: true },
  "closed-with-role": { severity: "error", fixable: false },
  "closed-with-claim": { severity: "error", fixable: false },
  "missing-answer": { severity: "error", fixable: false },
  "closed-date": { severity: "error", fixable: false },
  "closing-target": { severity: "error", fixable: false },
  "broken-map-link": { severity: "error", fixable: false },
  "blocker-order": { severity: "warning", fixable: true },
  "stale-claim": { severity: "warning", fixable: false },
  "missing-created": { severity: "warning", fixable: false },
  "missing-map-heading": { severity: "warning", fixable: false },
  "misspelled-map-heading": { severity: "warning", fixable: false },
  "missing-decision-pointer": { severity: "warning", fixable: false },
  "numbered-title": { severity: "warning", fixable: true },
  "labels-line": { severity: "warning", fixable: true },
  "type-suffix": { severity: "warning", fixable: true },
  "legacy-status": { severity: "warning", fixable: true },
  "none-spelling": { severity: "warning", fixable: true },
  "prose-blockers": { severity: "warning", fixable: true },
  "bold-dialect": { severity: "warning", fixable: true },
} as const satisfies Record<string, { severity: Severity; fixable: boolean }>;

export type Code = keyof typeof FINDINGS;

export interface Finding {
  severity: Severity;
  code: Code;
  /** The effort's name: its path under the tracker root, or its full path outside it. */
  effort: string;
  ticket: number | null;
  /** Path relative to the effort. */
  file: string;
  /** 1-based line, or null when the finding is about something missing. */
  line: number | null;
  message: string;
  fixable: boolean;
}

/** A finding before the effort name and registry fields are filled in. */
interface Raw {
  code: Code;
  ticket: number | null;
  file: string;
  line: number | null;
  message: string;
  /** False when `--fix` cannot repair this one, whatever its code says (an unparseable ticket). */
  fixable?: false;
}

function isCode(code: string): code is Code {
  return Object.hasOwn(FINDINGS, code);
}

/** The legacy shapes the reader accepted, as findings. */
function checkLegacy(t: Ticket): Raw[] {
  return (t.legacy ?? []).map(({ code, line, message }) => {
    if (!isCode(code)) throw new Error(`unregistered legacy code ${code}`);
    return { code, ticket: t.number, file: t.file, line, message };
  });
}

const USAGE = `usage: pocket check [effort...] [--fix] [--json]

Validate efforts after hand edits. Each finding is one line,
<file>:<line>: <severity> <code>: <message>, then a count. Errors exit 1;
warnings alone exit 0. With no effort, checks the one holding the cwd (or -e).

  --fix   rewrite legacy shapes canonically (the fixable findings) and
          nothing else, then report what is left. Never invents a date.

--json findings are {severity, code, effort, ticket, file, line, message, fixable}.
`;

interface HeaderLine {
  /** Undefined for a line with no `: `. */
  key: string | undefined;
  value: string;
  /** 1-based line number in the file. */
  line: number;
}

/**
 * The raw header block: the lines under `# <title>` (after at most one blank
 * line) up to the next blank line, split at the first `: `.
 */
function headerLines(text: string): HeaderLine[] {
  const lines = text.split("\n");
  let index = lines[1]?.trim() === "" ? 2 : 1;
  const header: HeaderLine[] = [];
  for (; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (line.trim() === "") break;
    const colon = line.indexOf(": ");
    // Only a word or words before the colon can be a key; prose such as a bold field is not.
    const key = colon === -1 ? undefined : line.slice(0, colon);
    header.push({
      key: key !== undefined && /^[A-Za-z][A-Za-z ]*$/.test(key) ? key : undefined,
      value: colon === -1 ? "" : line.slice(colon + 2),
      line: index + 1,
    });
  }
  return header;
}

function lineOf(header: readonly HeaderLine[], key: string): number | null {
  return header.find((h) => h.key === key)?.line ?? null;
}

/**
 * One blocker cycle per strongly connected group of two or more tickets,
 * each as a path from its lowest number back to itself.
 */
function cycles(edges: ReadonlyMap<number, readonly number[]>): number[][] {
  let counter = 0;
  const index = new Map<number, number>();
  const low = new Map<number, number>();
  const stack: number[] = [];
  const onStack = new Set<number>();
  const groups: number[][] = [];
  const visit = (v: number): void => {
    index.set(v, counter);
    low.set(v, counter);
    counter += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of edges.get(v) ?? []) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v) ?? 0, low.get(w) ?? 0));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v) ?? 0, index.get(w) ?? 0));
      }
    }
    if (low.get(v) !== index.get(v)) return;
    const group: number[] = [];
    for (let w = stack.pop(); w !== undefined; w = stack.pop()) {
      onStack.delete(w);
      group.push(w);
      if (w === v) break;
    }
    if (group.length > 1) groups.push(group);
  };
  for (const v of [...edges.keys()].sort((a, b) => a - b)) if (!index.has(v)) visit(v);
  return groups.map((group) => pathBack(Math.min(...group), new Set(group), edges));
}

/** The shortest blocker path from `start` back to itself inside `group`. */
function pathBack(
  start: number,
  group: ReadonlySet<number>,
  edges: ReadonlyMap<number, readonly number[]>,
): number[] {
  const previous = new Map<number, number>();
  const queue = [start];
  // The queue grows while it is walked: a breadth-first search.
  for (const v of queue) {
    for (const w of edges.get(v) ?? []) {
      if (!group.has(w)) continue;
      if (w === start) {
        const between: number[] = [];
        for (let at = v; at !== start; at = previous.get(at) ?? start) between.unshift(at);
        return [start, ...between, start];
      }
      if (!previous.has(w)) {
        previous.set(w, v);
        queue.push(w);
      }
    }
  }
  return [start, start];
}

function checkGraph(tickets: readonly TicketFile[], texts: ReadonlyMap<string, string>): Raw[] {
  const numbers = new Set(tickets.map((t) => t.number));
  const findings: Raw[] = [];
  const edges = new Map<number, number[]>();
  const blockedByLine = new Map<number, { file: string; line: number | null }>();
  for (const t of tickets) {
    if (!t.parsed) {
      if (t.reason !== "duplicate ticket number") continue;
      const others = tickets.filter((o) => o.number === t.number && o.file !== t.file);
      findings.push({
        code: "duplicate-number",
        ticket: t.number,
        file: t.file,
        line: null,
        message: `ticket number ${ticketNumber(t.number)} is also used by ${others.map((o) => o.file).join(", ")}`,
      });
      continue;
    }
    const line = lineOf(headerLines(texts.get(t.file) ?? ""), "Blocked by");
    blockedByLine.set(t.number, { file: t.file, line });
    edges.set(
      t.number,
      t.blockedBy.filter((n) => n !== t.number && numbers.has(n)),
    );
    for (const n of t.blockedBy) {
      const at = { ticket: t.number, file: t.file, line };
      if (n === t.number) {
        findings.push({ code: "self-block", ...at, message: "blocks itself" });
      } else if (!numbers.has(n)) {
        findings.push({
          code: "unknown-blocker",
          ...at,
          message: `blocked by ${ticketNumber(n)}, which is not a ticket here`,
        });
      }
    }
  }
  for (const path of cycles(edges)) {
    const first = path[0] ?? 0;
    const at = blockedByLine.get(first) ?? { file: "", line: null };
    findings.push({
      code: "cycle",
      ticket: first,
      ...at,
      message: `blocker cycle: ${path.map(ticketNumber).join(" → ")}`,
    });
  }
  return findings;
}

const STALE_MS = 7 * 24 * 60 * 60 * 1000;

/** Reader failures that the header findings already report. */
const COVERED_REASONS = /unknown key|^duplicate ticket number$/;

/**
 * Why an unparseable ticket failed, from its raw header: unknown keys,
 * `Labels:` lines and keys out of order are named; any other failure is
 * reported as unparseable. None of it is fixable while the ticket fails to read.
 */
function checkUnparseable(t: TicketFile & { parsed: false }, header: readonly HeaderLine[]): Raw[] {
  const findings: Raw[] = [];
  const at = (line: number) => ({ ticket: t.number, file: t.file, line, fixable: false as const });
  let latest: { key: string; position: number } | undefined;
  for (const { key, line } of header) {
    if (key === undefined) continue;
    if (key === "Labels") {
      findings.push({ code: "labels-line", ...at(line), message: "Labels line dropped" });
      continue;
    }
    const position = (KEYS as readonly string[]).indexOf(key);
    if (position === -1) {
      findings.push({ code: "unknown-key", ...at(line), message: `unknown key ${key}` });
      continue;
    }
    if (latest !== undefined && position < latest.position) {
      findings.push({
        code: "bad-key-order",
        ...at(line),
        message: `${key} comes after ${latest.key} (order: ${KEYS.join(", ")})`,
      });
      continue;
    }
    latest = { key, position };
  }
  if (!COVERED_REASONS.test(t.reason)) {
    const match = /^line (\d+): (.*)$/.exec(t.reason);
    findings.push({
      code: "unparseable",
      ticket: t.number,
      file: t.file,
      line: match?.[1] === undefined ? null : Number(match[1]),
      message: `unparseable: ${match?.[2] ?? t.reason}`,
    });
  }
  return findings;
}

/** Field rules the reader leaves to check, on a ticket it could read. */
function checkFields(t: Ticket, header: readonly HeaderLine[], now: Date): Raw[] {
  const findings: Raw[] = [];
  const add = (code: Code, key: string | null, message: string): void => {
    findings.push({
      code,
      ticket: t.number,
      file: t.file,
      line: key === null ? null : lineOf(header, key),
      message,
    });
  };
  const open = t.status === "open";
  if (!open && t.role !== undefined)
    add("closed-with-role", "Role", `Role ${t.role} on a closed ticket`);
  if (!open && t.claim !== undefined) {
    add("closed-with-claim", "Claim", `Claim on a closed ticket (${holderOf(t.claim)})`);
  }
  if (!open && !/^## Answer[ \t]*$/m.test(t.rest)) {
    add("missing-answer", null, `closed (${t.status}) with no ## Answer section`);
  }
  if (open && t.closed !== undefined) add("closed-date", "Closed", "Closed on an open ticket");
  if (!open && t.closed === undefined) {
    add("closed-date", null, `closed (${t.status}) with no Closed date`);
  }
  for (const [key, status, value] of [
    ["Superseded by", "superseded", t.supersededBy],
    ["Moved to", "moved", t.movedTo],
  ] as const) {
    if (t.status === status && value === undefined)
      add("closing-target", null, `${status} with no ${key}`);
    if (t.status !== status && value !== undefined) {
      add("closing-target", key, `${key} on a ticket that is ${t.status}`);
    }
  }
  if (t.claim?.time !== undefined && now.getTime() - t.claim.time.getTime() > STALE_MS) {
    add("stale-claim", "Claim", claimedBy(t.claim, now));
  }
  if (t.created === undefined) add("missing-created", null, "no Created date");
  return findings;
}

/** The map's standard headings, in order. Fog stays prose: only these are checked. */
const MAP_HEADINGS = [
  "Destination",
  "Notes",
  "Decisions so far",
  "Not yet specified",
  "Out of scope",
] as const;

/** Edit distance, for spotting a misspelled heading. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (const [i, ca] of Array.from(a).entries()) {
    const next = [i + 1];
    for (const [j, cb] of Array.from(b).entries()) {
      next.push(
        Math.min((row[j + 1] ?? 0) + 1, (next[j] ?? 0) + 1, (row[j] ?? 0) + (ca === cb ? 0 : 1)),
      );
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/** The standard heading `text` is a misspelling of, if any. */
function misspelling(text: string): string | undefined {
  const folded = text.toLowerCase().replace(/\s+/g, " ").trim();
  return MAP_HEADINGS.find((h) => distance(folded, h.toLowerCase()) <= 2);
}

interface MapLink {
  /** Effort-relative path of a link into `issues/`, fragment dropped. */
  target: string;
  line: number;
}

function checkMap(dir: string, tickets: readonly TicketFile[]): Raw[] {
  const file = "map.md";
  if (!existsSync(join(dir, file))) return [];
  const lines = readFileSync(join(dir, file), "utf8").split("\n");
  const findings: Raw[] = [];
  const add = (code: Code, ticket: number | null, line: number | null, message: string): void => {
    findings.push({ code, ticket, file, line, message });
  };

  /** Each standard heading's line, found as written or misspelled. */
  const found = new Map<string, number>();
  const sections: { heading: string | undefined; start: number }[] = [];
  const links: (MapLink & { section: string | undefined })[] = [];
  for (const [index, text] of lines.entries()) {
    const line = index + 1;
    const h2 = /^## (.*)$/.exec(text)?.[1]?.trim();
    if (h2 !== undefined) {
      const standard = (MAP_HEADINGS as readonly string[]).includes(h2) ? h2 : misspelling(h2);
      if (standard !== undefined && standard !== h2) {
        add("misspelled-map-heading", null, line, `"## ${h2}" should read "## ${standard}"`);
      }
      if (standard !== undefined && !found.has(standard)) found.set(standard, line);
      sections.push({ heading: standard, start: line });
      continue;
    }
    for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const href = (match[1] ?? "").split("#")[0] ?? "";
      if (href === "" || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
      const target = normalize(href);
      if (!target.startsWith("issues/")) continue;
      links.push({ target, line, section: sections.at(-1)?.heading });
    }
  }
  for (const heading of MAP_HEADINGS) {
    if (!found.has(heading)) add("missing-map-heading", null, null, `no "## ${heading}" heading`);
  }
  for (const { target, line } of links) {
    if (existsSync(join(dir, target))) continue;
    const number = FILENAME.exec(target.slice("issues/".length))?.[1];
    add(
      "broken-map-link",
      number === undefined ? null : Number(number),
      line,
      `link to ${target}, which does not exist`,
    );
  }
  const pointed = new Set(
    links.filter((l) => l.section === "Decisions so far").map((l) => l.target),
  );
  for (const t of tickets) {
    if (!t.parsed || t.type === undefined || t.status !== "resolved" || pointed.has(t.file))
      continue;
    add(
      "missing-decision-pointer",
      t.number,
      found.get("Decisions so far") ?? null,
      `resolved decision ${ticketNumber(t.number)} has no pointer under ## Decisions so far`,
    );
  }
  return findings;
}

/** Every finding for one effort directory, in file then line order. */
export function checkEffort(dir: string, name: string, now: Date): Finding[] {
  const tickets = readEffort(dir);
  const texts = new Map(tickets.map((t) => [t.file, readFileSync(join(dir, t.file), "utf8")]));
  const raw = [...checkGraph(tickets, texts)];
  for (const t of tickets) {
    // A bold-dialect ticket has no header block to point into.
    const bold = t.parsed && (t.legacy ?? []).some((l) => l.code === "bold-dialect");
    const header = bold ? [] : headerLines(texts.get(t.file) ?? "");
    if (t.parsed) raw.push(...checkLegacy(t), ...checkFields(t, header, now));
    else raw.push(...checkUnparseable(t, header));
  }
  raw.push(...checkMap(dir, tickets));
  return raw
    .map(({ code, ticket, file, line, message, fixable }) => ({
      severity: FINDINGS[code].severity,
      code,
      effort: name,
      ticket,
      file,
      line,
      message,
      fixable: fixable ?? FINDINGS[code].fixable,
    }))
    .sort(
      (a, b) =>
        (a.ticket ?? Infinity) - (b.ticket ?? Infinity) ||
        a.file.localeCompare(b.file) ||
        (a.line ?? 0) - (b.line ?? 0),
    );
}

/**
 * The canonical text for a ticket read through the legacy set, or undefined
 * when there is nothing to fix or the rewrite would not read back cleanly.
 * Only the legacy shapes change: other errors stay for a human.
 */
function fixedText(t: TicketFile): string | undefined {
  if (!t.parsed || (t.legacy ?? []).length === 0) return undefined;
  const text = writeTicket(t);
  const back = readTicket(t.number, t.file, text);
  if (!back.parsed || (back.legacy ?? []).length > 0 || writeTicket(back) !== text) {
    return undefined;
  }
  return text;
}

/** Rewrite every legacy ticket in one effort canonically, under the effort lock. */
async function fixEffort(dir: string): Promise<Changed[]> {
  const { changed } = await writeEffort(dir, "check --fix", ({ tickets }) => ({
    changes: tickets.flatMap((t) => {
      const text = fixedText(t);
      return text === undefined ? [] : [{ kind: "text", file: t.file, text, action: "fixed" }];
    }),
    result: undefined,
  }));
  return changed;
}

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? "" : "s"}`;
}

/** A finding's place for text output: its file from the cwd (absolute outside it), and line. */
function location(cwd: string, dir: string, f: Pick<Finding, "file" | "line">): string {
  const full = join(dir, f.file);
  const path = relative(cwd, full);
  const file = path.startsWith("..") || isAbsolute(path) ? full : path.split(sep).join("/");
  return f.line === null ? file : `${file}:${String(f.line)}`;
}

export const checkCommand: Command = {
  name: "check",
  usage: USAGE,
  flags: [{ name: "--fix", takesValue: false }],
  positionals: { min: 0, max: Number.POSITIVE_INFINITY },
  run: async ({ options, global, positionals, flags }) => {
    const given = positionals.length > 0 ? positionals : [global.effort];
    const dirs = given.map((arg) => currentEffort(options.cwd, arg, "check", options.env));
    const lines: string[] = [];
    const changed: (Changed & { effort: string })[] = [];
    const findings: Finding[] = [];
    for (const dir of dirs) {
      const name = effortName(dir, options.cwd, options.env);
      if (flags.has("--fix")) {
        for (const c of await fixEffort(dir)) {
          changed.push({ effort: name, ...c });
          lines.push(`fixed ${location(options.cwd, dir, { file: c.file, line: null })}\n`);
        }
      }
      const found = checkEffort(dir, name, options.now);
      for (const f of found) {
        lines.push(`${location(options.cwd, dir, f)}: ${f.severity} ${f.code}: ${f.message}\n`);
      }
      findings.push(...found);
    }
    const errors = findings.filter((f) => f.severity === "error").length;
    const warnings = findings.length - errors;
    const summary =
      findings.length === 0
        ? "check: no findings\n"
        : `check: ${plural(errors, "error")}, ${plural(warnings, "warning")}\n`;
    return {
      text: lines.join("") + summary,
      data: { findings, counts: { error: errors, warning: warnings }, changed },
      warnings: [],
      exitCode: errors > 0 ? EXIT.refused : EXIT.ok,
    };
  },
};
