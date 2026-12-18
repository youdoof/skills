import { readTicket, reasonText, type Claim, type Ticket } from "./ticket.ts";

/** Ticket numbers are written with at least two digits. */
function padded(number: number): string {
  return String(number).padStart(2, "0");
}

/** A claim time as written in the header: `YYYY-MM-DDTHH:MMZ`, UTC. */
export function claimStamp(time: Date): string {
  return `${time.toISOString().slice(0, 16)}Z`;
}

/** A `Created` or `Closed` date: the UTC day of `now`, `YYYY-MM-DD`. */
export function dateStamp(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function formatClaim(claim: Claim): string {
  if (claim.time === undefined) return "unknown";
  return `${claim.human} [${claim.session}] ${claimStamp(claim.time)}`;
}

/**
 * Parsed ticket → canonical text: the reader's inverse. Header keys in fixed
 * order, `Blocked by` ascending and deduplicated, the body untouched. The
 * header goes one blank line under the title, or directly under it when
 * `headerGap` is false, so a write keeps the shape it found.
 */
export function writeTicket(t: Ticket): string {
  const blockers = [...new Set(t.blockedBy)].sort((a, b) => a - b);
  const header: [string, string | undefined][] = [
    ["Type", t.type],
    ["Role", t.role],
    ["Status", t.status],
    ["Superseded by", t.supersededBy === undefined ? undefined : padded(Number(t.supersededBy))],
    ["Moved to", t.movedTo],
    ["Blocked by", blockers.length === 0 ? "none" : blockers.map(padded).join(", ")],
    ["Claim", t.claim === undefined ? undefined : formatClaim(t.claim)],
    ["Created", t.created],
    ["Closed", t.closed],
  ];
  const lines = t.headerGap === false ? [`# ${t.title}`] : [`# ${t.title}`, ""];
  for (const [key, value] of header) {
    if (value !== undefined) lines.push(`${key}: ${value}`);
  }
  return `${lines.join("\n")}\n${t.rest}`;
}

/**
 * Why a planned ticket must not be written, or undefined when it is valid:
 * the field rules of the domain model plus a check that the canonical text
 * reads back to itself.
 */
export function invalidTicket(t: Ticket): string | undefined {
  const open = t.status === "open";
  if (t.type !== undefined && t.role !== undefined) return "Type and Role together";
  if (!open && t.role !== undefined) return "Role on a closed ticket";
  if (!open && t.claim !== undefined) return "Claim on a closed ticket";
  if (open !== (t.closed === undefined)) return "Closed must be set exactly when not open";
  if ((t.status === "superseded") !== (t.supersededBy !== undefined)) {
    return "Superseded by must be set exactly when superseded";
  }
  if ((t.status === "moved") !== (t.movedTo !== undefined)) {
    return "Moved to must be set exactly when moved";
  }
  if (t.blockedBy.includes(t.number)) return "a ticket cannot block itself";
  const text = writeTicket(t);
  const back = readTicket(t.number, t.file, text);
  if (!back.parsed) return `writes unreadable text: ${reasonText(back.reason)}`;
  if (writeTicket(back) !== text) return "writes text that does not read back canonically";
  return undefined;
}
