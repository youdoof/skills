import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Command } from "./command.ts";
import { currentEffort } from "./effort.ts";
import { EXIT } from "./errors.ts";
import { ticketNumber } from "./graph.ts";
import { readEffort, type TicketFile } from "./ticket.ts";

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
} as const satisfies Record<string, { severity: Severity; fixable: boolean }>;

export type Code = keyof typeof FINDINGS;

export interface Finding {
  severity: Severity;
  code: Code;
  /** The effort as given, or its path relative to the cwd (`.` for the cwd). */
  effort: string;
  ticket: number | null;
  /** Path relative to the effort. */
  file: string;
  /** 1-based line, or null when the finding is about something missing. */
  line: number | null;
  message: string;
  fixable: boolean;
}

/** A finding before the effort label and registry fields are filled in. */
interface Raw {
  code: Code;
  ticket: number | null;
  file: string;
  line: number | null;
  message: string;
}

const USAGE = `usage: pocket check [effort...] [--json]

Validate efforts after hand edits. Each finding is one line,
<file>:<line>: <severity> <code>: <message>, then a count. Errors exit 1;
warnings alone exit 0. With no effort, checks the one holding the cwd (or -e).

--json findings are {severity, code, effort, ticket, file, line, message, fixable}.
`;

interface HeaderLine {
  key: string;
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
    header.push({
      key: colon === -1 ? line : line.slice(0, colon),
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

/** Every finding for one effort directory, in file then line order. */
export function checkEffort(dir: string, label: string): Finding[] {
  const tickets = readEffort(dir);
  const texts = new Map(tickets.map((t) => [t.file, readFileSync(join(dir, t.file), "utf8")]));
  const raw = [...checkGraph(tickets, texts)];
  return raw
    .map(({ code, ticket, file, line, message }) => ({
      severity: FINDINGS[code].severity,
      code,
      effort: label,
      ticket,
      file,
      line,
      message,
      fixable: FINDINGS[code].fixable,
    }))
    .sort(
      (a, b) =>
        (a.ticket ?? Infinity) - (b.ticket ?? Infinity) ||
        a.file.localeCompare(b.file) ||
        (a.line ?? 0) - (b.line ?? 0),
    );
}

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? "" : "s"}`;
}

function location(f: Finding): string {
  const file = f.effort === "." ? f.file : `${f.effort}/${f.file}`;
  return f.line === null ? file : `${file}:${String(f.line)}`;
}

export const checkCommand: Command = {
  name: "check",
  usage: USAGE,
  flags: [],
  positionals: { min: 0, max: Number.POSITIVE_INFINITY },
  run: ({ options, global, positionals }) => {
    const given = positionals.length > 0 ? positionals : [global.effort];
    const findings = given.flatMap((arg) => {
      const dir = currentEffort(options.cwd, arg, "check");
      return checkEffort(dir, arg ?? (relative(options.cwd, dir) || "."));
    });
    const errors = findings.filter((f) => f.severity === "error").length;
    const warnings = findings.length - errors;
    const lines = findings.map((f) => `${location(f)}: ${f.severity} ${f.code}: ${f.message}\n`);
    const summary =
      findings.length === 0
        ? "check: no findings\n"
        : `check: ${plural(errors, "error")}, ${plural(warnings, "warning")}\n`;
    return Promise.resolve({
      text: lines.join("") + summary,
      data: { findings, counts: { error: errors, warning: warnings } },
      warnings: [],
      exitCode: errors > 0 ? EXIT.refused : EXIT.ok,
    });
  },
};
