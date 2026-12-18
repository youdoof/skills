import { CLOSING_REASONS, type Claim, type Ticket, type TicketFile } from "./ticket.ts";

/** A blocker closed for a reason other than resolved, flagged on dependents. */
export interface Flag {
  ticket: number;
  status: string;
}

export interface FrontierEntry {
  ticket: Ticket;
  flags: Flag[];
}

/** Why an open ticket is not on the frontier. */
export interface Explanation {
  ticket: number;
  state: "claimed" | "blocked" | "triage" | "unparseable";
  /** Open blockers, for `blocked`. */
  waitsOn: number[];
  /** One clause of the empty-frontier line, e.g. `11 waits on 10 (claimed by X 2d ago)`. */
  text: string;
}

export interface Frontier {
  entries: FrontierEntry[];
  /** Filled only when the frontier is empty. */
  explanation: Explanation[];
}

const TAKEABLE_ROLES = new Set([undefined, "ready-for-agent", "ready-for-human"]);

/** Ticket numbers are shown with at least two digits. */
export function ticketNumber(number: number): string {
  return String(number).padStart(2, "0");
}

/** Claim age as `45m`, `3h` or `2d`. */
export function age(since: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60_000));
  if (minutes < 60) return `${String(minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)}h`;
  return `${String(Math.floor(hours / 24))}d`;
}

/** Who holds a claim: `Pat Doe [a1b2c3d4]`, or `an unknown holder` for `Claim: unknown`. */
export function holderOf(claim: Claim): string {
  return claim.session === undefined ? "an unknown holder" : `${claim.human} [${claim.session}]`;
}

/** A claim's age as `2d`, or `?` for `Claim: unknown`. */
export function claimAge(claim: Claim, now: Date): string {
  return claim.time === undefined ? "?" : age(claim.time, now);
}

/** `claimed 2d ago`, or `claimed at an unknown time` for `Claim: unknown`. */
export function claimedSince(claim: Claim, now: Date): string {
  return claim.time === undefined
    ? "claimed at an unknown time"
    : `claimed ${age(claim.time, now)} ago`;
}

export function claimedBy(claim: Claim, now: Date): string {
  if (claim.time === undefined) return `claimed by ${holderOf(claim)}`;
  return `claimed by ${holderOf(claim)} ${age(claim.time, now)} ago`;
}

/** The frontier: open ∧ unblocked ∧ unclaimed ∧ takeable Role, in number order. */
export function frontier(tickets: readonly TicketFile[], now: Date): Frontier {
  const byNumber = new Map(tickets.map((t) => [t.number, t]));

  const openBlockers = (t: Ticket): number[] => openBlockersOf(t, byNumber);

  const flags = (t: Ticket): Flag[] =>
    t.blockedBy.flatMap((n) => {
      const blocker = byNumber.get(n);
      return blocker?.parsed === true && blocker.status !== "open" && blocker.status !== "resolved"
        ? [{ ticket: n, status: blocker.status }]
        : [];
    });

  const entries: FrontierEntry[] = [];
  for (const t of tickets) {
    if (!t.parsed || t.status !== "open" || t.claim !== undefined) continue;
    if (!TAKEABLE_ROLES.has(t.role) || openBlockers(t).length > 0) continue;
    entries.push({ ticket: t, flags: flags(t) });
  }
  if (entries.length > 0) return { entries, explanation: [] };

  const describeBlocker = (n: number): string => {
    const blocker = byNumber.get(n);
    const label = ticketNumber(n);
    if (blocker === undefined) return `${label} (unknown)`;
    if (!blocker.parsed) return `${label} (unparseable)`;
    if (blocker.claim !== undefined) return `${label} (${claimedBy(blocker.claim, now)})`;
    return label;
  };

  const explanation: Explanation[] = [];
  for (const t of tickets) {
    const label = ticketNumber(t.number);
    if (!t.parsed) {
      explanation.push({
        ticket: t.number,
        state: "unparseable",
        waitsOn: [],
        text: `${label} unparseable`,
      });
      continue;
    }
    if (t.status !== "open") continue;
    if (t.claim !== undefined) {
      const text = `${label} ${claimedBy(t.claim, now)}`;
      explanation.push({ ticket: t.number, state: "claimed", waitsOn: [], text });
      continue;
    }
    const waitsOn = openBlockers(t);
    if (waitsOn.length > 0) {
      const text = `${label} waits on ${waitsOn.map(describeBlocker).join(", ")}`;
      explanation.push({ ticket: t.number, state: "blocked", waitsOn, text });
      continue;
    }
    explanation.push({
      ticket: t.number,
      state: "triage",
      waitsOn: [],
      text: `${label} ${t.role ?? ""}`,
    });
  }
  return { entries, explanation };
}

/**
 * A ticket's open blockers: a blocker is cleared once it is closed for any
 * reason; unknown and unparseable blockers stay open.
 */
export function openBlockersOf(t: Ticket, byNumber: ReadonlyMap<number, TicketFile>): number[] {
  return t.blockedBy.filter((n) => {
    const blocker = byNumber.get(n);
    return blocker?.parsed !== true || blocker.status === "open";
  });
}

/**
 * Every derived state word — frontier, claimed, blocked, triage, unparseable
 * or a closing reason — in the order list footers count them.
 */
export const STATES = [
  "frontier",
  "claimed",
  "blocked",
  "triage",
  "unparseable",
  ...CLOSING_REASONS,
] as const;
export type State = (typeof STATES)[number];

export interface Derived {
  state: State;
  /** Blockers still open, unknown or unparseable, in number order; empty once closed. */
  openBlockers: number[];
}

export interface TicketState extends Derived {
  ticket: TicketFile;
}

/**
 * The one state rule. A closed ticket is held by nothing, so it has no open
 * blockers. For an open ticket a claim wins over open blockers, and
 * open blockers win over a triage Role.
 */
function stateOf(t: TicketFile, byNumber: ReadonlyMap<number, TicketFile>): Derived {
  if (!t.parsed) return { state: "unparseable", openBlockers: [] };
  if (t.status !== "open") return { state: t.status, openBlockers: [] };
  const openBlockers = openBlockersOf(t, byNumber);
  if (t.claim !== undefined) return { state: "claimed", openBlockers };
  if (openBlockers.length > 0) return { state: "blocked", openBlockers };
  if (!TAKEABLE_ROLES.has(t.role)) return { state: "triage", openBlockers };
  return { state: "frontier", openBlockers };
}

/** Derive one ticket's state against the rest of its effort. */
export function derive(t: TicketFile, tickets: readonly TicketFile[]): Derived {
  return stateOf(t, new Map(tickets.map((other) => [other.number, other])));
}

/** One derived state per ticket, in input order. */
export function ticketStates(tickets: readonly TicketFile[]): TicketState[] {
  const byNumber = new Map(tickets.map((t) => [t.number, t]));
  return tickets.map((t) => ({ ticket: t, ...stateOf(t, byNumber) }));
}
