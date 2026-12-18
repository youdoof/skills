import type { Command } from "./command.ts";
import type { CommandResult } from "./command.ts";
import { currentEffort, effortName, enclosingEffort, type Env } from "./effort.ts";
import { trackerRoot } from "./root.ts";
import { summarize, summaryLines } from "./summary.ts";
import { usageError } from "./errors.ts";
import { STATES, claimAge, ticketStates, type State, type TicketState } from "./graph.ts";
import { ticketNumber } from "./output.ts";
import { claimJson } from "./holder.ts";
import { CLOSING_REASONS, readEffort, readWarnings } from "./ticket.ts";

const USAGE = `usage: pocket list [effort] [--open] [--state a,b] [--json]

Show every ticket of the effort in number order, closed ones included, as a
table: # STATE KIND BLOCKED BY TITLE, then a footer counting tickets by state.

STATE is one derived word: frontier, claimed, blocked, triage (needs-triage
or needs-info), unparseable, or the closing reason. KIND is the Type or Role
(- for neither). A claimed ticket also shows the claim's age (claimed 3h).
Open blockers are marked, as in *11*. The effort is the one holding the cwd,
or the given effort (the same as -e: a path from the cwd, then a name under
the tracker root). On a tty, titles are cut to the terminal width; piped
output is never cut. Unparseable files and legacy shapes give one warning
each on stderr; pocket check --fix rewrites the legacy ones.

Outside every effort, a bare list prints one line per effort under the
tracker root instead: open, frontier and claimed counts and whether it has a
map or spec; efforts with nothing open come last. The root is .scratch/ at
the main worktree's git top level (shared by every worktree), else the
nearest .scratch/ above the cwd; POCKET_ROOT overrides it.

  --open        only tickets not closed (unparseable ones included)
  --state a,b   only tickets in the named states; the footer counts what is shown
`;

const HEADINGS = ["#", "STATE", "KIND", "BLOCKED BY", "TITLE"] as const;

function row({ ticket, state, openBlockers }: TicketState, now: Date): string[] {
  const number = ticketNumber(ticket.number);
  if (!ticket.parsed) return [number, state, "-", "-", ticket.file];
  const shown = ticket.claim === undefined ? state : `${state} ${claimAge(ticket.claim, now)}`;
  const open = new Set(openBlockers);
  const blockers = ticket.blockedBy
    .map((n) => (open.has(n) ? `*${ticketNumber(n)}*` : ticketNumber(n)))
    .join(", ");
  return [number, shown, ticket.type ?? ticket.role ?? "-", blockers || "-", ticket.title];
}

/** Cut text to `room` characters, marking the cut with an ellipsis. */
function cut(text: string, room: number): string {
  return text.length <= room ? text : `${text.slice(0, Math.max(0, room - 1))}…`;
}

/** Aligned columns; the last (TITLE) is cut to `width` when one is given (a tty). */
function table(rows: readonly (readonly string[])[], width: number | undefined): string {
  const widths = HEADINGS.slice(0, -1).map((heading, column) =>
    Math.max(heading.length, ...rows.map((r) => (r[column] ?? "").length)),
  );
  const lead = widths.reduce((sum, w) => sum + w + 2, 0);
  return [HEADINGS, ...rows]
    .map((r) => {
      const cells = r.map((cell, column) => {
        const columnWidth = widths[column];
        if (columnWidth !== undefined) return cell.padEnd(columnWidth);
        return width === undefined ? cell : cut(cell, width - lead);
      });
      return `${cells.join("  ")}\n`;
    })
    .join("");
}

function countStates(states: readonly TicketState[]): Record<State, number> {
  const counts = Object.fromEntries(STATES.map((state) => [state, 0])) as Record<State, number>;
  for (const { state } of states) counts[state] += 1;
  return counts;
}

function footer(states: readonly TicketState[]): string {
  const counts = Object.entries(countStates(states)).flatMap(([state, count]) =>
    count > 0 ? [`${String(count)} ${state}`] : [],
  );
  const total = `${String(states.length)} ticket${states.length === 1 ? "" : "s"}`;
  return counts.length > 0 ? `${total}: ${counts.join(", ")}\n` : `${total}\n`;
}

function isState(value: string): value is State {
  return (STATES as readonly string[]).includes(value);
}

/** The states a ticket must be in to be shown, from `--open` and `--state`. */
function wanted(flags: ReadonlyMap<string, string | true>): (state: State) => boolean {
  const filters: ((state: State) => boolean)[] = [];
  if (flags.has("--open")) {
    const closed = new Set<State>(CLOSING_REASONS);
    filters.push((state) => !closed.has(state));
  }
  const names = flags.get("--state");
  if (typeof names === "string") {
    const allowed = new Set<State>();
    for (const name of names.split(",")) {
      if (!isState(name)) {
        throw usageError(
          "list",
          `unknown state ${name} (states: ${STATES.join(", ")})`,
          "pocket list --state frontier,blocked",
        );
      }
      allowed.add(name);
    }
    filters.push((state) => allowed.has(state));
  }
  return (state) => filters.every((keep) => keep(state));
}

/** Outside every effort: one line per effort under the tracker root. */
function effortSummary(cwd: string, env: Env): CommandResult | undefined {
  const root = trackerRoot(cwd, env);
  if (root === undefined) return undefined;
  const efforts = summarize(root);
  const text =
    efforts.length > 0
      ? summaryLines(efforts)
          .map((line) => `${line}\n`)
          .join("")
      : `no efforts under ${root}\n`;
  return { text, warnings: [], data: { root, efforts } };
}

export const listCommand: Command = {
  name: "list",
  usage: USAGE,
  flags: [
    { name: "--open", takesValue: false },
    { name: "--state", takesValue: true },
  ],
  positionals: { min: 0, max: 1 },
  run: ({ options, global, positionals, flags }) => {
    const keep = wanted(flags);
    const named = positionals[0] ?? global.effort;
    if (named === undefined && enclosingEffort(options.cwd) === undefined) {
      const summary = effortSummary(options.cwd, options.env);
      if (summary !== undefined) return Promise.resolve(summary);
    }
    const effort = currentEffort(options.cwd, named, "list", options.env);
    const tickets = readEffort(effort);
    const states = ticketStates(tickets).filter((s) => keep(s.state));
    const warnings = readWarnings(tickets);
    const text =
      table(
        states.map((s) => row(s, options.now)),
        options.width,
      ) + footer(states);
    return Promise.resolve({
      text,
      warnings,
      data: {
        effort: effortName(effort, options.cwd, options.env),
        tickets: states.map(({ ticket, state, openBlockers }) => ({
          ticket: ticket.number,
          file: ticket.file,
          title: ticket.parsed ? ticket.title : null,
          state,
          kind: ticket.parsed ? (ticket.type ?? ticket.role ?? null) : null,
          blockedBy: ticket.parsed ? ticket.blockedBy : [],
          openBlockers,
          claim:
            ticket.parsed && ticket.claim !== undefined
              ? claimJson(ticket.claim, options.now)
              : null,
        })),
        counts: countStates(states),
      },
    });
  },
};
