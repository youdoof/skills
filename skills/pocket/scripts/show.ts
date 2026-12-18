import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "./command.ts";
import { findTicket } from "./address.ts";
import { claimedBy, derive } from "./graph.ts";
import { ticketNumber } from "./output.ts";
import { claimJson } from "./holder.ts";
import { legacyWarnings, reasonText, type TicketFile } from "./ticket.ts";

const USAGE = `usage: pocket show <N> [-e <effort>] [--json]

Print one derived status line for ticket <N> (state, claim holder and age,
open blockers), then the ticket file exactly as it is on disk.

<N> is a ticket number (10 or 010) in the effort holding the cwd, or a path
to a ticket file (issues/10-slug.md), which finds the effort holding it.
An unparseable ticket says so in the status line and still prints its file;
with --json, reason says why it is unparseable (null for a ticket that reads).
Each legacy shape the ticket was read through gives one warning on stderr;
pocket check --fix rewrites them.
`;

/** `07  claimed by Pat Doe [a1b2c3d4] 2d ago  waits on 05` and the like. */
function statusLine(t: TicketFile, tickets: readonly TicketFile[], now: Date): string {
  const { state, openBlockers } = derive(t, tickets);
  let words: string = state;
  if (!t.parsed) words = `unparseable: ${reasonText(t.reason)}`;
  else if (t.claim !== undefined) words = claimedBy(t.claim, now);
  else if (state === "triage") words = `triage ${t.role ?? ""}`;
  else if (state === "superseded") words = `superseded by ${ticketNumber(Number(t.supersededBy))}`;
  else if (state === "moved") words = `moved to ${t.movedTo ?? "?"}`;
  const columns = [ticketNumber(t.number), words];
  if (openBlockers.length > 0) {
    columns.push(`waits on ${openBlockers.map(ticketNumber).join(", ")}`);
  }
  return columns.join("  ");
}

export const showCommand: Command = {
  name: "show",
  usage: USAGE,
  flags: [],
  positionals: { min: 1, max: 1 },
  run: ({ positionals, options, global }) => {
    const {
      effort,
      tickets,
      ticket: found,
    } = findTicket(positionals[0] ?? "", options.cwd, global.effort, "show", options.env);
    const text = readFileSync(join(effort, found.file), "utf8");
    const status = statusLine(found, tickets, options.now);
    const { state, openBlockers } = derive(found, tickets);
    const claim = found.parsed ? found.claim : undefined;
    return Promise.resolve({
      text: `${status}\n${text}`,
      warnings: found.parsed ? legacyWarnings(found) : [],
      data: {
        ticket: found.number,
        file: found.file,
        title: found.parsed ? found.title : null,
        state,
        claim: claim === undefined ? null : claimJson(claim, options.now),
        openBlockers,
        reason: found.parsed ? null : reasonText(found.reason),
        status,
        text,
      },
    });
  },
};
