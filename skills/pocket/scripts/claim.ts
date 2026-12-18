import type { Command } from "./command.ts";
import { findTicket } from "./address.ts";
import { EXIT, PocketError } from "./errors.ts";
import { claimedSince, derive, holderOf } from "./graph.ts";
import { ticketNumber } from "./output.ts";
import { claimJson, claimedByOther, holds, resolveHolder } from "./holder.ts";
import { writeEffort } from "./store.ts";
import { reasonText, type Ticket, type TicketFile } from "./ticket.ts";

const USAGE = `usage: pocket claim <N | issues/<N>-<slug>.md> [--take-over] [-e <effort>] [--as <name>] [--json]

Mark ticket <N> as yours before you start it. The Holder is git user.name
(- if unset) plus the first 8 characters of CLAUDE_CODE_SESSION_ID, or
--as <name>; only the session part is compared. Re-claiming your own claim
refreshes its timestamp. Prints "claimed <N> (<human> [<session>])".

Another Holder's claim is refused with their name and the claim's age.
Claims never expire: after /clear your old claim is another Holder's too.

  --take-over   replace another Holder's claim; the receipt names who was displaced
`;

/** The ticket at `file` in a snapshot read under the lock. */
export function target(tickets: readonly TicketFile[], file: string, what: string): Ticket {
  const found = tickets.find((t) => t.file === file);
  if (found === undefined) {
    throw new PocketError(what, `${file} vanished`, "pocket list", EXIT.refused);
  }
  if (!found.parsed) {
    throw new PocketError(
      what,
      `${found.file} is unparseable: ${reasonText(found.reason)}`,
      `fix the header of ${found.file}`,
      EXIT.refused,
    );
  }
  return found;
}

/** Why claiming `ticket` takes it past the frontier, if it does. */
function pastFrontier(ticket: Ticket, tickets: readonly TicketFile[]): string | undefined {
  const label = ticketNumber(ticket.number);
  const { state, openBlockers } = derive({ ...ticket, claim: undefined }, tickets);
  if (state === "blocked") {
    const waits = openBlockers.map(ticketNumber).join(", ");
    return `${label} is blocked (waits on ${waits}); claimed past the frontier`;
  }
  if (state === "triage")
    return `${label} is ${ticket.role ?? "triage"}; claimed past the frontier`;
  return undefined;
}

export const claimCommand: Command = {
  name: "claim",
  usage: USAGE,
  flags: [{ name: "--take-over", takesValue: false }],
  positionals: { min: 1, max: 1 },
  run: async ({ positionals, flags, global, options }) => {
    const ref = positionals[0] ?? "";
    const what = `claim ${ref}`;
    const holder = resolveHolder(global, options, "claim", `pocket claim ${ref}`);
    const found = findTicket(ref, options.cwd, global.effort, "claim", options.env);
    const label = ticketNumber(found.ticket.number);
    const now = new Date(Math.floor(options.now.getTime() / 60_000) * 60_000);
    const { changed, result } = await writeEffort(found.effort, what, ({ tickets }) => {
      const ticket = target(tickets, found.ticket.file, what);
      if (ticket.status !== "open") {
        throw new PocketError(
          what,
          `ticket is ${ticket.status}`,
          `pocket reopen ${label}`,
          EXIT.refused,
        );
      }
      const refreshed = holds(holder, ticket.claim);
      const displaced = refreshed ? undefined : ticket.claim;
      if (displaced !== undefined && !flags.has("--take-over")) {
        throw claimedByOther(displaced, options.now, what, `pocket claim ${ref} --take-over`);
      }
      return {
        changes: [
          {
            kind: "ticket",
            ticket: { ...ticket, claim: { ...holder, time: now } },
            action: "claimed",
          },
        ],
        result: { refreshed, displaced, warning: pastFrontier(ticket, tickets) },
      };
    });
    const { refreshed, displaced, warning } = result;
    let receipt = `${holder.human} [${holder.session}]`;
    if (refreshed) receipt += ", refreshed";
    if (displaced !== undefined) {
      receipt += `; displaced ${holderOf(displaced)}, ${claimedSince(displaced, options.now)}`;
    }
    return {
      text: `claimed ${label} (${receipt})\n`,
      warnings: warning === undefined ? [] : [warning],
      data: {
        ticket: found.ticket.number,
        holder,
        refreshed,
        displaced: displaced === undefined ? null : claimJson(displaced, options.now),
        changed,
      },
    };
  },
};
