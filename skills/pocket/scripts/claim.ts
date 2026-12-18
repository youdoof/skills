import type { Command } from "./command.ts";
import { findTicket } from "./address.ts";
import { EXIT, PocketError } from "./errors.ts";
import { claimedBy, ticketNumber } from "./graph.ts";
import { resolveHolder } from "./holder.ts";
import { writeEffort } from "./store.ts";
import type { Ticket, TicketFile } from "./ticket.ts";

const USAGE = `usage: pocket claim <N | issues/<N>-<slug>.md> [-e <effort>] [--as <name>] [--json]

Mark ticket <N> as yours before you start it. The Holder is git user.name
(- if unset) plus the first 8 characters of CLAUDE_CODE_SESSION_ID, or
--as <name>. Re-claiming your own claim refreshes its timestamp. Prints
"claimed <N> (<human> [<session>])".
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
      `${found.file} is unparseable: ${found.reason}`,
      `fix the header of ${found.file}`,
      EXIT.refused,
    );
  }
  return found;
}

export const claimCommand: Command = {
  name: "claim",
  usage: USAGE,
  flags: [],
  positionals: { min: 1, max: 1 },
  run: async ({ positionals, global, options }) => {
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
      const refreshed = ticket.claim?.session === holder.session;
      if (ticket.claim !== undefined && !refreshed) {
        throw new PocketError(
          what,
          claimedBy(ticket.claim, options.now),
          "pocket frontier",
          EXIT.refused,
        );
      }
      return {
        changes: [
          {
            kind: "ticket",
            ticket: { ...ticket, claim: { ...holder, time: now } },
            action: "claimed",
          },
        ],
        result: { refreshed },
      };
    });
    const who = `${holder.human} [${holder.session}]`;
    return {
      text: `claimed ${label} (${who}${result.refreshed ? ", refreshed" : ""})\n`,
      warnings: [],
      data: { ticket: found.ticket.number, holder, refreshed: result.refreshed, changed },
    };
  },
};
