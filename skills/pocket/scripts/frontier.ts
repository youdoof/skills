import type { Command } from "./command.ts";
import { currentEffort } from "./effort.ts";
import { frontier, ticketNumber, type FrontierEntry } from "./graph.ts";
import { readEffort } from "./ticket.ts";

const USAGE = `usage: pocket frontier [-e <effort>] [--json]

List the takeable tickets of the effort holding the cwd, in number order:
open, every blocker closed, unclaimed, and Role unset, ready-for-agent or
ready-for-human. Each line is the number, the Type or Role (- for neither),
any blocker closed for a reason other than resolved (!07 wontfix), and the
title. Unknown blockers and unparseable tickets count as blocking.

An empty frontier exits 0 and says why: which ticket waits on which, who
holds a claim and for how long, and which tickets need triage.
`;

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
  flags: [],
  positionals: { min: 0, max: 0 },
  run: ({ options, global }) => {
    const effort = currentEffort(options.cwd, global.effort, "frontier", options.env);
    const tickets = readEffort(effort);
    const result = frontier(tickets, options.now);
    const warnings = tickets.flatMap((t) =>
      t.parsed ? [] : [`${t.file}: unparseable: ${t.reason}`],
    );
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
