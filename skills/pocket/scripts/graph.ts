import type { Claim, Status, Ticket, TicketFile } from "./ticket.ts";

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

export function claimedBy(claim: Claim, now: Date): string {
  return `claimed by ${claim.human} [${claim.session}] ${age(claim.time, now)} ago`;
}

/** The frontier: open ∧ unblocked ∧ unclaimed ∧ takeable Role, in number order. */
export function frontier(tickets: readonly TicketFile[], now: Date): Frontier {
  const byNumber = new Map(tickets.map((t) => [t.number, t]));

  /** A blocker is cleared once it is closed for any reason. */
  const openBlockers = (t: Ticket): number[] =>
    t.blockedBy.filter((n) => {
      const blocker = byNumber.get(n);
      return blocker?.parsed !== true || blocker.status === "open";
    });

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

/** One ticket's derived state word: frontier, claimed, blocked, triage, unparseable or its closing reason. */
export type State =
  "frontier" | "claimed" | "blocked" | "triage" | "unparseable" | Exclude<Status, "open">;

export interface Derived {
  state: State;
  /** Blockers still open, unknown or unparseable, in number order. */
  openBlockers: number[];
}

/** Derive one ticket's state against the rest of its effort. A claim outranks blockers. */
export function derive(t: TicketFile, tickets: readonly TicketFile[]): Derived {
  if (!t.parsed) return { state: "unparseable", openBlockers: [] };
  const byNumber = new Map(tickets.map((other) => [other.number, other]));
  const openBlockers = t.blockedBy.filter((n) => {
    const blocker = byNumber.get(n);
    return blocker?.parsed !== true || blocker.status === "open";
  });
  if (t.status !== "open") return { state: t.status, openBlockers };
  if (t.claim !== undefined) return { state: "claimed", openBlockers };
  if (openBlockers.length > 0) return { state: "blocked", openBlockers };
  if (!TAKEABLE_ROLES.has(t.role)) return { state: "triage", openBlockers };
  return { state: "frontier", openBlockers };
}
