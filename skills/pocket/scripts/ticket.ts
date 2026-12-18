import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const TYPES = ["research", "prototype", "grilling", "task"] as const;
export const ROLES = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human"] as const;
export const CLOSING_REASONS = [
  "resolved",
  "wontfix",
  "out-of-scope",
  "superseded",
  "moved",
] as const;

export type Role = (typeof ROLES)[number];
export type Status = "open" | (typeof CLOSING_REASONS)[number];

/** A claim written by pocket: who holds the ticket and since when. */
export interface KnownClaim {
  human: string;
  session: string;
  /** Claim time, minute precision, UTC. */
  time: Date;
}

/**
 * `Claim: unknown`, from the legacy `Status: claimed`: claimed, by nobody
 * pocket can name, so taking it needs `--take-over`.
 */
export interface UnknownClaim {
  human: "unknown";
  session: undefined;
  time: undefined;
}

export type Claim = KnownClaim | UnknownClaim;

export const UNKNOWN_CLAIM: UnknownClaim = {
  human: "unknown",
  session: undefined,
  time: undefined,
};

/**
 * A legacy shape the reader accepted: a warning for check, rewritten
 * canonically by `check --fix` and by any other write. `code` is a check
 * finding code.
 */
export interface Legacy {
  code: string;
  /** 1-based line, or null when the shape is a missing line. */
  line: number | null;
  message: string;
}

/** A ticket the reader understood, strictly or through the legacy set. */
export interface Ticket {
  parsed: true;
  number: number;
  /** Path relative to the effort, e.g. `issues/07-slug.md`. */
  file: string;
  title: string;
  /**
   * False when the header sits on the line right after `# <title>`. Otherwise
   * (true, or left out for a new ticket) one blank line separates them: the
   * canonical shape.
   */
  headerGap?: boolean;
  type: string | undefined;
  role: Role | undefined;
  status: Status;
  blockedBy: number[];
  claim: Claim | undefined;
  /** `Superseded by:` target number, as written. */
  supersededBy: string | undefined;
  /** `Moved to:` target. */
  movedTo: string | undefined;
  /** `Created` date, `YYYY-MM-DD`. */
  created: string | undefined;
  /** `Closed` date, `YYYY-MM-DD`. */
  closed: string | undefined;
  /**
   * Everything after the header lines, verbatim: the blank line that ends the
   * header and the body. The writer appends it unchanged.
   */
  rest: string;
  /** Legacy shapes found while reading; empty or absent for a canonical file. */
  legacy?: Legacy[];
}

/**
 * Why the reader could not read a ticket file. `code` names the failures
 * check reports under their own finding code; every other one is
 * `unparseable`.
 */
export interface Reason {
  code: "unknown-key" | "duplicate-number" | "unparseable";
  /** 1-based line, or null when the failure is not tied to one line. */
  line: number | null;
  /** What failed, e.g. `unknown key Labels`. */
  text: string;
}

/** A reason as one phrase: `line 4: unknown key Labels`, or the text alone. */
export function reasonText(reason: Reason): string {
  return reason.line === null ? reason.text : `line ${String(reason.line)}: ${reason.text}`;
}

/**
 * A warning line about one file, shared by every reader warning:
 * `issues/07-x.md: unparseable: line 4: unknown key Owner`.
 */
function fileWarning(file: string, kind: string, line: number | null, text: string): string {
  return `${file}: ${kind}: ${reasonText({ code: "unparseable", line, text })}`;
}

/** One warning per legacy shape the reader accepted in `t`. */
export function legacyWarnings(t: Ticket): string[] {
  return (t.legacy ?? []).map((l) => fileWarning(t.file, "legacy", l.line, l.message));
}

/**
 * The warnings a read of an effort gives: one per unparseable file and one
 * per legacy shape, in ticket order.
 */
export function readWarnings(tickets: readonly TicketFile[]): string[] {
  return tickets.flatMap((t) =>
    t.parsed
      ? legacyWarnings(t)
      : [fileWarning(t.file, "unparseable", t.reason.line, t.reason.text)],
  );
}

/** A ticket file the reader could not read. Counts as blocking. */
export interface Unparseable {
  parsed: false;
  number: number;
  file: string;
  reason: Reason;
}

export type TicketFile = Ticket | Unparseable;

/** Header keys in their fixed order. */
export const KEYS = [
  "Type",
  "Role",
  "Status",
  "Superseded by",
  "Moved to",
  "Blocked by",
  "Claim",
  "Created",
  "Closed",
] as const;
type Key = (typeof KEYS)[number];
/** Header values by key, with each one's 1-based line. */
type Header = Map<Key, { value: string; line: number }>;

/** A ticket file name: `<N>-<slug>.md`. */
export const FILENAME = /^(\d+)-(.+)\.md$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLAIM = /^(.+) \[([^\]\s]+)\] (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z)$/;

class ReadError extends Error {
  readonly line: number | null;
  readonly code: Reason["code"];
  constructor(text: string, line: number | null = null, code: Reason["code"] = "unparseable") {
    super(text);
    this.line = line;
    this.code = code;
  }
}

function includes<T extends string>(list: readonly T[], value: string): value is T {
  return (list as readonly string[]).includes(value);
}

/** Spellings of "no blockers" the legacy set reads as `none`. */
const NONE_SPELLINGS = /^(?:(?:none|None)(?: \(.*\))?\.?|—|)$/;
/** One prose blocker item: a number, then optionally a title in brackets and prose after a dash. */
const PROSE_ITEM = /^(\d+)(?:\s*\(.*\))?(?:\s+[—–-]\s+(?!\d).*)?$/;

/** Split at commas and semicolons outside brackets. */
function proseItems(value: string): string[] {
  const items: string[] = [];
  let item = "";
  let depth = 0;
  for (const char of value) {
    if (char === "(") depth += 1;
    if (char === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && (char === "," || char === ";")) {
      items.push(item.trim());
      item = "";
    } else {
      item += char;
    }
  }
  return [...items, item.trim()];
}

/**
 * A `Blocked by` value: `none` or ascending numbers, or a legacy spelling of
 * none, an unsorted list, or a prose list (the leading number of each item).
 * Anything else (ranges, titles alone) is unparseable.
 */
function readBlockers(
  written: string | undefined,
  line: number | null,
  legacy: Legacy[],
): number[] {
  if (written === undefined) {
    legacy.push({ code: "none-spelling", line, message: "no Blocked by line, read as none" });
    return [];
  }
  if (written === "none") return [];
  if (NONE_SPELLINGS.test(written)) {
    legacy.push({ code: "none-spelling", line, message: `Blocked by: ${written} read as none` });
    return [];
  }
  const sorted = (numbers: number[]) => [...new Set(numbers)].sort((a, b) => a - b);
  const canonical = (numbers: number[]) =>
    numbers.map((n) => String(n).padStart(2, "0")).join(", ");
  if (/^\d+(?:, \d+)*$/.test(written)) {
    const numbers = written.split(", ").map(Number);
    const blockers = sorted(numbers);
    if (blockers.join() !== numbers.join()) {
      legacy.push({
        code: "blocker-order",
        line,
        message: `Blocked by should read ${canonical(blockers)}`,
      });
    }
    return blockers;
  }
  const value = written.endsWith(".") ? written.slice(0, -1) : written;
  const numbers = proseItems(value).map((item) => {
    const number = PROSE_ITEM.exec(item)?.[1];
    if (number === undefined) throw new ReadError(`Blocked by: not a ticket number: ${item}`);
    return Number(number);
  });
  const blockers = sorted(numbers);
  legacy.push({
    code: "prose-blockers",
    line,
    message: `Blocked by: ${written} read as ${canonical(blockers)}`,
  });
  return blockers;
}

function parseClaim(value: string): Claim {
  if (value === "unknown") return UNKNOWN_CLAIM;
  const match = CLAIM.exec(value);
  const [, human, session, stamp] = match ?? [];
  if (human === undefined || session === undefined || stamp === undefined) {
    throw new ReadError(`Claim: expected "<human> [<session>] <YYYY-MM-DDTHH:MMZ>"`);
  }
  const time = new Date(stamp);
  if (Number.isNaN(time.getTime())) throw new ReadError(`Claim: bad timestamp ${stamp}`);
  return { human, session, time };
}

/**
 * A Status value: canonical, or an upstream value (claimed, a triage Role)
 * or a trailing `.`, both legacy. Anything else is unparseable.
 */
function readStatus(
  written: string,
  line: number | null,
  legacy: Legacy[],
): { status: Status; role: Role | undefined; claimed: boolean } {
  const value = written.endsWith(".") ? written.slice(0, -1) : written;
  const found = (status: Status, role: Role | undefined, claimed: boolean) => {
    if (value !== written || role !== undefined || claimed) {
      const becomes = claimed
        ? "open, Claim: unknown"
        : role === undefined
          ? status
          : `open, Role: ${role}`;
      legacy.push({
        code: "legacy-status",
        line,
        message: `Status: ${written} read as ${becomes}`,
      });
    }
    return { status, role, claimed };
  };
  if (value === "open" || includes(CLOSING_REASONS, value)) return found(value, undefined, false);
  if (includes(ROLES, value)) return found("open", value, false);
  if (value === "claimed") return found("open", undefined, true);
  throw new ReadError(`Status: unknown ${written}`);
}

/**
 * Read header lines; `first` is the 1-based line number of `lines[0]`.
 * `Labels:` lines and keys out of the fixed order are legacy shapes.
 */
function readHeader(lines: readonly string[], first: number, legacy: Legacy[]): Header {
  const header: Header = new Map();
  let latest: { key: Key; position: number } | undefined;
  for (const [index, line] of lines.entries()) {
    const number = index + first;
    // `Key:` with nothing after it is an empty value.
    const colon = line.endsWith(":") ? line.length - 1 : line.indexOf(": ");
    const key = colon === -1 ? line : line.slice(0, colon);
    if (colon === -1) throw new ReadError('expected "Key: value"', number);
    if (key === "Labels") {
      legacy.push({ code: "labels-line", line: number, message: "Labels line dropped" });
      continue;
    }
    if (!includes(KEYS, key)) throw new ReadError(`unknown key ${key}`, number, "unknown-key");
    if (header.has(key)) throw new ReadError(`duplicate key ${key}`, number);
    const position = KEYS.indexOf(key);
    if (latest !== undefined && position < latest.position) {
      legacy.push({
        code: "bad-key-order",
        line: number,
        message: `${key} comes after ${latest.key} (order: ${KEYS.join(", ")})`,
      });
    } else {
      latest = { key, position };
    }
    header.set(key, { value: line.slice(colon + 2), line: number });
  }
  return header;
}

/** Where the header came from: its values, whether a blank line sits under the title, the rest. */
interface Block {
  raw: Header;
  gap: boolean;
  /** Everything after the header, starting with the blank line that ends it. */
  rest: string;
}

/**
 * The canonical header block: the first block after the title, on the next
 * line or after exactly one blank line, ending at the first blank line.
 */
function headerBlock(lines: readonly string[], text: string, legacy: Legacy[]): Block {
  const gap = lines[1]?.trim() === "";
  const headerStart = gap ? 2 : 1;
  if (gap && lines[headerStart]?.trim() === "") {
    throw new ReadError('expected the header after "# <title>"', headerStart + 1);
  }
  const end = lines.findIndex((line, index) => index >= headerStart && line.trim() === "");
  const headerEnd = end === -1 ? lines.length : end;
  const raw = readHeader(lines.slice(headerStart, headerEnd), headerStart + 1, legacy);
  const offset = lines.slice(0, headerEnd).reduce((sum, line) => sum + line.length + 1, 0);
  return { raw, gap, rest: text.slice(Math.min(text.length, offset)) };
}

/** A line that starts a header block, canonical or legacy. */
const HEADER_LINE = new RegExp(`^(?:Labels|${KEYS.join("|")}):(?: |$)`);
const BOLD_FIELD = /^\*\*(Status|Blocked by):\*\*(.*)$/;

/**
 * The legacy to-tickets dialect, read only when the title has no header
 * block under it: the first `**Status:**` and `**Blocked by:**` paragraphs,
 * each one line. Their paragraphs leave the body; everything else stays.
 */
function boldBlock(lines: readonly string[], text: string, legacy: Legacy[]): Block | undefined {
  const first = lines.findIndex((line, index) => index > 0 && line.trim() !== "");
  if (first === -1 || HEADER_LINE.test(lines[first] ?? "")) return undefined;
  const raw: Header = new Map();
  const drop = new Set<number>();
  for (const [index, line] of lines.entries()) {
    const [, key, value] = BOLD_FIELD.exec(line) ?? [];
    if ((key !== "Status" && key !== "Blocked by") || raw.has(key)) continue;
    const at = index + 1;
    if (index > 0 && lines[index - 1]?.trim() !== "") {
      throw new ReadError(`**${key}:** is not its own paragraph`, at);
    }
    if ((lines[index + 1] ?? "").trim() !== "") {
      throw new ReadError(`**${key}:** paragraph spans lines`, at);
    }
    raw.set(key, { value: (value ?? "").trim(), line: at });
    drop.add(index);
    // Take the paragraph's blank line with it: the one before, or after when it is first.
    if (index - 1 > 0 && !drop.has(index - 1)) drop.add(index - 1);
    else if (index + 1 < lines.length - 1) drop.add(index + 1);
  }
  if (raw.size === 0) return undefined;
  const lineNumbers = [...raw.values()].map((v) => v.line);
  legacy.push({
    code: "bold-dialect",
    line: Math.min(...lineNumbers),
    message: "bold **Status:**/**Blocked by:** fields moved into a header block",
  });
  const kept = lines.filter((_, index) => index > 0 && !drop.has(index));
  if (kept[0] !== "") kept.unshift("");
  return { raw, gap: true, rest: kept.join("\n") };
}

function parse(number: number, file: string, text: string): Ticket {
  const lines = text.split("\n");
  const legacy: Legacy[] = [];
  const h1 = lines[0] ?? "";
  if (!h1.startsWith("# ") || h1.slice(2).trim() === "") {
    throw new ReadError('expected "# <title>"', 1);
  }
  let title = h1.slice(2).trim();
  const numbered = /^\d+(?:: | — |\. )(.*)$/.exec(title)?.[1]?.trim();
  if (numbered !== undefined && numbered !== "") {
    legacy.push({ code: "numbered-title", line: 1, message: `title prefix dropped: # ${title}` });
    title = numbered;
  }
  const { raw, gap, rest } = boldBlock(lines, text, legacy) ?? headerBlock(lines, text, legacy);
  const header = new Map([...raw].map(([key, { value }]) => [key, value]));
  const lineOf = (key: Key): number | null => raw.get(key)?.line ?? null;

  let type = header.get("Type");
  const suffixed = type === undefined ? undefined : /^(\S+) \((?:AFK|HITL)\)$/.exec(type)?.[1];
  if (suffixed !== undefined) {
    legacy.push({
      code: "type-suffix",
      line: lineOf("Type"),
      message: `Type suffix dropped: ${type ?? ""}`,
    });
    type = suffixed;
  }
  if (type !== undefined && !includes(TYPES, type)) throw new ReadError(`Type: unknown ${type}`);
  let role: Role | undefined;
  const writtenRole = header.get("Role");
  if (writtenRole !== undefined) {
    if (!includes(ROLES, writtenRole)) throw new ReadError(`Role: unknown ${writtenRole}`);
    role = writtenRole;
  }
  if (type !== undefined && role !== undefined) throw new ReadError("Type and Role together");

  const written = header.get("Status");
  if (written === undefined) throw new ReadError("missing Status");
  const status = readStatus(written, lineOf("Status"), legacy);
  if (status.role !== undefined) {
    if (type !== undefined) throw new ReadError(`Type and Status: ${written} together`);
    if (role !== undefined && role !== status.role) {
      throw new ReadError(`Role: ${role} and Status: ${written} together`);
    }
    role = status.role;
  }
  if (status.claimed && header.has("Claim")) {
    throw new ReadError(`Claim and Status: ${written} together`);
  }
  const superseded = header.get("Superseded by");
  if (superseded !== undefined && !/^\d+$/.test(superseded)) {
    throw new ReadError(`Superseded by: not a ticket number: ${superseded}`);
  }
  if (header.get("Moved to") === "") throw new ReadError("Moved to: empty");

  const blockedBy = readBlockers(header.get("Blocked by"), lineOf("Blocked by"), legacy);
  const claim = header.get("Claim");

  for (const key of ["Created", "Closed"] as const) {
    const date = header.get(key);
    if (date !== undefined && !DATE.test(date)) throw new ReadError(`${key}: bad date ${date}`);
  }

  return {
    parsed: true,
    number,
    file,
    title,
    headerGap: gap,
    type,
    role,
    status: status.status,
    blockedBy,
    claim: status.claimed ? UNKNOWN_CLAIM : claim === undefined ? undefined : parseClaim(claim),
    supersededBy: superseded,
    movedTo: header.get("Moved to"),
    created: header.get("Created"),
    closed: header.get("Closed"),
    rest,
    legacy,
  };
}

/** Read one ticket file's text. Never throws: what it can't read is unparseable. */
export function readTicket(number: number, file: string, text: string): TicketFile {
  try {
    return parse(number, file, text);
  } catch (error) {
    if (error instanceof ReadError) {
      const reason = { code: error.code, line: error.line, text: error.message };
      return { parsed: false, number, file, reason };
    }
    throw error;
  }
}

/** Every `<N>-<slug>.md` in the effort's `issues/`, in number order. */
export function readEffort(effort: string): TicketFile[] {
  let names: string[];
  try {
    names = readdirSync(join(effort, "issues"));
  } catch {
    return [];
  }
  const tickets: TicketFile[] = [];
  for (const name of names) {
    const match = FILENAME.exec(name);
    if (match?.[1] === undefined) continue;
    const file = `issues/${name}`;
    tickets.push(readTicket(Number(match[1]), file, readFileSync(join(effort, file), "utf8")));
  }
  const counts = new Map<number, number>();
  for (const t of tickets) counts.set(t.number, (counts.get(t.number) ?? 0) + 1);
  return tickets
    .map((t): TicketFile =>
      (counts.get(t.number) ?? 0) > 1
        ? {
            parsed: false,
            number: t.number,
            file: t.file,
            reason: { code: "duplicate-number", line: null, text: "duplicate ticket number" },
          }
        : t,
    )
    .sort((a, b) => a.number - b.number || a.file.localeCompare(b.file));
}
