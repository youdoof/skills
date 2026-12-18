import type { Command } from "./command.ts";
import { currentEffort } from "./effort.ts";
import { EXIT, PocketError, usageError } from "./errors.ts";
import { claimedBy, ticketNumber } from "./graph.ts";
import { resolveHolder } from "./holder.ts";
import { writeEffort } from "./store.ts";
import type { Ticket, TicketFile } from "./ticket.ts";

const USAGE = `usage: pocket claim <N> [-e <effort>] [--as <name>] [--json]

Mark ticket <N> as yours before you start it. The Holder is git user.name
(- if unset) plus the first 8 characters of CLAUDE_CODE_SESSION_ID, or
--as <name>. Re-claiming your own claim refreshes its timestamp. Prints
"claimed <N> (<human> [<session>])".
`;

/** Parse a ticket-number argument; a usage error otherwise. */
function ticketArg(arg: string, what: string, usage: string): number {
  if (!/^\d+$/.test(arg)) throw usageError(what, `not a ticket number: ${arg}`, usage);
  return Number(arg);
}

function target(tickets: readonly TicketFile[], n: number, what: string): Ticket {
  const found = tickets.find((t) => t.number === n);
  if (found === undefined) {
    throw new PocketError(what, `no ticket ${ticketNumber(n)}`, "pocket frontier", EXIT.refused);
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
    const n = ticketArg(positionals[0] ?? "", "claim", "pocket claim --help");
    const label = ticketNumber(n);
    const what = `claim ${label}`;
    const holder = resolveHolder(global, options, "claim", `pocket claim ${label}`);
    const effort = currentEffort(options.cwd, global.effort, "claim");
    const now = new Date(Math.floor(options.now.getTime() / 60_000) * 60_000);
    const { changed, result } = await writeEffort(effort, what, ({ tickets }) => {
      const ticket = target(tickets, n, what);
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
      data: { ticket: n, holder, refreshed: result.refreshed, changed },
    };
  },
};
