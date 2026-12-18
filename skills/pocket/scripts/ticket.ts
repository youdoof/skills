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

export interface Claim {
  human: string;
  session: string;
  /** Claim time, minute precision, UTC. */
  time: Date;
}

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

/** A ticket file the reader could not read. Counts as blocking. */
export interface Unparseable {
  parsed: false;
  number: number;
  file: string;
  /** Why, e.g. `line 4: unknown key Labels`. */
  reason: string;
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

/** A ticket file name: `<N>-<slug>.md`. */
export const FILENAME = /^(\d+)-(.+)\.md$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLAIM = /^(.+) \[([^\]\s]+)\] (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z)$/;

class ReadError extends Error {}

function includes<T extends string>(list: readonly T[], value: string): value is T {
  return (list as readonly string[]).includes(value);
}

function parseBlockers(value: string): number[] {
  if (value === "none") return [];
  const numbers = value.split(", ").map((item) => {
    if (!/^\d+$/.test(item)) throw new ReadError(`Blocked by: not a ticket number: ${item}`);
    return Number(item);
  });
  return [...new Set(numbers)].sort((a, b) => a - b);
}

function parseClaim(value: string): Claim {
  const match = CLAIM.exec(value);
  const [, human, session, stamp] = match ?? [];
  if (human === undefined || session === undefined || stamp === undefined) {
    throw new ReadError(`Claim: expected "<human> [<session>] <YYYY-MM-DDTHH:MMZ>"`);
  }
  const time = new Date(stamp);
  if (Number.isNaN(time.getTime())) throw new ReadError(`Claim: bad timestamp ${stamp}`);
  return { human, session, time };
}

/** Read header lines; `first` is the 1-based line number of `lines[0]`. */
function readHeader(lines: readonly string[], first: number): Map<Key, string> {
  const header = new Map<Key, string>();
  let last = -1;
  for (const [index, line] of lines.entries()) {
    const at = `line ${String(index + first)}`;
    const colon = line.indexOf(": ");
    const key = colon === -1 ? line : line.slice(0, colon);
    if (colon === -1) throw new ReadError(`${at}: expected "Key: value"`);
    if (!includes(KEYS, key)) throw new ReadError(`${at}: unknown key ${key}`);
    if (header.has(key)) throw new ReadError(`${at}: duplicate key ${key}`);
    const position = KEYS.indexOf(key);
    if (position < last) throw new ReadError(`${at}: ${key} out of order`);
    last = position;
    header.set(key, line.slice(colon + 2));
  }
  return header;
}

function parse(number: number, file: string, text: string): Ticket {
  const lines = text.split("\n");
  /** Offset just past line `count - 1`'s newline. */
  const offsetOfLine = (count: number): number =>
    lines.slice(0, count).reduce((sum, line) => sum + line.length + 1, 0);
  const legacy: Legacy[] = [];
  const h1 = lines[0] ?? "";
  if (!h1.startsWith("# ") || h1.slice(2).trim() === "") {
    throw new ReadError('line 1: expected "# <title>"');
  }
  let title = h1.slice(2).trim();
  const numbered = /^\d+(?:: | — |\. )(.*)$/.exec(title)?.[1]?.trim();
  if (numbered !== undefined && numbered !== "") {
    legacy.push({ code: "numbered-title", line: 1, message: `title prefix dropped: # ${title}` });
    title = numbered;
  }
  // The header is the first block after the title: on the next line or after
  // exactly one blank line. It ends at the first blank line after it starts.
  const gap = lines[1]?.trim() === "";
  const headerStart = gap ? 2 : 1;
  if (gap && lines[headerStart]?.trim() === "") {
    throw new ReadError(`line ${String(headerStart + 1)}: expected the header after "# <title>"`);
  }
  const end = lines.findIndex((line, index) => index >= headerStart && line.trim() === "");
  const headerEnd = end === -1 ? lines.length : end;
  const header = readHeader(lines.slice(headerStart, headerEnd), headerStart + 1);

  const type = header.get("Type");
  if (type !== undefined && !includes(TYPES, type)) throw new ReadError(`Type: unknown ${type}`);
  const role = header.get("Role");
  if (role !== undefined && !includes(ROLES, role)) throw new ReadError(`Role: unknown ${role}`);
  if (type !== undefined && role !== undefined) throw new ReadError("Type and Role together");

  const status = header.get("Status");
  if (status === undefined) throw new ReadError("missing Status");
  if (status !== "open" && !includes(CLOSING_REASONS, status)) {
    throw new ReadError(`Status: unknown ${status}`);
  }
  const superseded = header.get("Superseded by");
  if (superseded !== undefined && !/^\d+$/.test(superseded)) {
    throw new ReadError(`Superseded by: not a ticket number: ${superseded}`);
  }
  if (header.get("Moved to") === "") throw new ReadError("Moved to: empty");

  const blockers = header.get("Blocked by");
  if (blockers === undefined) throw new ReadError("missing Blocked by");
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
    status,
    blockedBy: parseBlockers(blockers),
    claim: claim === undefined ? undefined : parseClaim(claim),
    supersededBy: superseded,
    movedTo: header.get("Moved to"),
    created: header.get("Created"),
    closed: header.get("Closed"),
    rest: text.slice(Math.min(text.length, offsetOfLine(headerEnd))),
    legacy,
  };
}

/** Read one ticket file's text. Never throws: what it can't read is unparseable. */
export function readTicket(number: number, file: string, text: string): TicketFile {
  try {
    return parse(number, file, text);
  } catch (error) {
    if (error instanceof ReadError) return { parsed: false, number, file, reason: error.message };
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
        ? { parsed: false, number: t.number, file: t.file, reason: "duplicate ticket number" }
        : t,
    )
    .sort((a, b) => a.number - b.number || a.file.localeCompare(b.file));
}
