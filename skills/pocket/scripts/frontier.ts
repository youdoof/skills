import type { Command } from "./command.ts";
import { currentEffort } from "./effort.ts";
import { claimedSince, frontier, type FrontierEntry } from "./graph.ts";
import { ticketNumber } from "./output.ts";
import { claimJson, holds, resolveHolder, type Holder } from "./holder.ts";
import { readEffort, readWarnings, type Ticket, type TicketFile } from "./ticket.ts";

const USAGE = `usage: pocket frontier [--mine] [-e <effort>] [--as <name>] [--json]

List the takeable tickets of the effort holding the cwd, in number order:
open, every blocker closed, unclaimed, and Role unset, ready-for-agent or
ready-for-human. Each line is the number, the Type or Role (- for neither),
any blocker closed for a reason other than resolved (!07 wontfix), and the
title. Unknown blockers and unparseable tickets count as blocking.
Unparseable files and legacy shapes give one warning each on stderr; pocket
check --fix rewrites the legacy ones.

An empty frontier exits 0 and says why: which ticket waits on which, who
holds a claim and for how long, and which tickets need triage.

  --mine   list the open tickets you hold instead, with each claim's age, to
           pick up after /clear or compaction (your Holder is found as for
           claim; a claim from an earlier session id needs claim --take-over)
`;

/** The open tickets `holder` has claimed, in number order. */
function mine(tickets: readonly TicketFile[], holder: Holder): Ticket[] {
  return tickets.flatMap((t) =>
    t.parsed && t.status === "open" && holds(holder, t.claim) ? [t] : [],
  );
}

function mineLines(held: readonly Ticket[], now: Date): string {
  const rows = held.map((t) => [
    ticketNumber(t.number),
    t.type ?? t.role ?? "-",
    t.claim === undefined ? "" : claimedSince(t.claim, now),
    t.title,
  ]);
  const widths = [0, 1, 2].map((column) => Math.max(...rows.map((r) => (r[column] ?? "").length)));
  return rows
    .map((r) => `${r.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join("  ")}\n`)
    .join("");
}

function lines(entries: readonly FrontierEntry[]): string {
  const kinds = entries.map(({ ticket }) => ticket.type ?? ticket.role ?? "-");
  const numberWidth = Math.max(...entries.map(({ ticket }) => ticketNumber(ticket.number).length));
  const kindWidth = Math.max(...kinds.map((k) => k.length));
  return entries
    .map(({ ticket, flags }, index) => {
      const columns = [
        ticketNumber(ticket.number).padEnd(numberWidth),
        (kinds[index] ?? "-").padEnd(kindWidth),
        ...flags.map((f) => `!${ticketNumber(f.ticket)} ${f.status}`),
        ticket.title,
      ];
      return `${columns.join("  ")}\n`;
    })
    .join("");
}

export const frontierCommand: Command = {
  name: "frontier",
  usage: USAGE,
  flags: [{ name: "--mine", takesValue: false }],
  positionals: { min: 0, max: 0 },
  run: ({ options, global, flags }) => {
    const holder = flags.has("--mine")
      ? resolveHolder(global, options, "frontier", "pocket frontier --mine")
      : undefined;
    const effort = currentEffort(options.cwd, global.effort, "frontier", options.env);
    const tickets = readEffort(effort);
    const warnings = readWarnings(tickets);
    if (holder !== undefined) {
      const held = mine(tickets, holder);
      return Promise.resolve({
        text:
          held.length > 0
            ? mineLines(held, options.now)
            : `no claims held by [${holder.session}]\n`,
        warnings,
        data: {
          frontier: held.map((t) => ({
            ticket: t.number,
            file: t.file,
            title: t.title,
            kind: t.type ?? t.role ?? null,
            flags: [],
            claim: t.claim === undefined ? null : claimJson(t.claim, options.now),
          })),
          explanation: [],
        },
      });
    }
    const result = frontier(tickets, options.now);
    const text =
      result.entries.length > 0
        ? lines(result.entries)
        : `nothing takeable: ${result.explanation.length > 0 ? result.explanation.map((e) => e.text).join("; ") : "no open tickets"}\n`;
    return Promise.resolve({
      text,
      warnings,
      data: {
        frontier: result.entries.map(({ ticket, flags }) => ({
          ticket: ticket.number,
          file: ticket.file,
          title: ticket.title,
          kind: ticket.type ?? ticket.role ?? null,
          flags,
        })),
        explanation: result.explanation,
      },
    });
  },
};
