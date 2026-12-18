import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "./command.ts";
import { findTicket } from "./address.ts";
import { target } from "./claim.ts";
import { EXIT, PocketError } from "./errors.ts";
import { ticketNumber } from "./output.ts";
import { MAP_FILE, removeIndexLine, type MapSection } from "./map-index.ts";
import { dateStamp } from "./writer.ts";
import { writeEffort, type Change } from "./store.ts";
import type { Status, Ticket } from "./ticket.ts";

const USAGE = `usage: pocket reopen <N | issues/<N>-<slug>.md> [-e <effort>] [--json]

Undo the close of ticket <N>, in one locked step: set Status: open, clear
Closed and Superseded by / Moved to, leave Role unset, and rename ## Answer
to "## Previous answer (<closed date>)" so the history stays.

The map line the close wrote is removed: for a resolved Decision ticket its
line under ## Decisions so far, for an out-of-scope close its line under
## Out of scope. If that line was hand-edited (or is missing), reopen warns
and leaves map.md alone. Prints e.g. "reopened 07" or
"reopened 07; map: -1 decision". Reopening an open ticket is refused.
`;

/** The map section a close of this kind wrote to, if any. */
function closeSection(ticket: Ticket): MapSection | undefined {
  if (ticket.status === "resolved" && ticket.type !== undefined) return "Decisions so far";
  if (ticket.status === "out-of-scope") return "Out of scope";
  return undefined;
}

/** Line indexes of the `## Answer` heading and the end of its section. */
function answerSpan(lines: readonly string[]): { at: number; end: number } | undefined {
  const at = lines.findIndex((line) => /^## Answer[ \t]*$/.test(line));
  if (at === -1) return undefined;
  const next = lines.findIndex((line, index) => index > at && /^#{1,2} /.test(line));
  return { at, end: next === -1 ? lines.length : next };
}

/** The trimmed text under `## Answer`, if there is one. */
function answerText(rest: string): string | undefined {
  const lines = rest.split("\n");
  const span = answerSpan(lines);
  return span === undefined
    ? undefined
    : lines
        .slice(span.at + 1, span.end)
        .join("\n")
        .trim();
}

/** `rest` with `## Answer` renamed `## Previous answer (<date>)`. */
function retireAnswer(rest: string, date: string): string {
  const lines = rest.split("\n");
  const span = answerSpan(lines);
  if (span === undefined) return rest;
  lines[span.at] = `## Previous answer (${date})`;
  return lines.join("\n");
}

/** What the locked step decided about the map. */
interface Outcome {
  was: Status;
  removed: string | undefined;
  section: MapSection | undefined;
  warning: string | undefined;
}

export const reopenCommand: Command = {
  name: "reopen",
  usage: USAGE,
  flags: [],
  positionals: { min: 1, max: 1 },
  run: async ({ positionals, global, options }) => {
    const ref = positionals[0] ?? "";
    const what = `reopen ${ref}`;
    const found = findTicket(ref, options.cwd, global.effort, "reopen", options.env);
    const label = ticketNumber(found.ticket.number);
    const today = dateStamp(options.now);
    const { changed, result } = await writeEffort<Outcome>(
      found.effort,
      what,
      ({ effort, tickets }) => {
        const ticket = target(tickets, found.ticket.file, what);
        if (ticket.status === "open") {
          throw new PocketError(what, "ticket is open", `pocket show ${label}`, EXIT.refused);
        }
        const changes: Change[] = [
          {
            kind: "ticket",
            ticket: {
              ...ticket,
              status: "open",
              supersededBy: undefined,
              movedTo: undefined,
              closed: undefined,
              claim: undefined,
              role: undefined,
              rest: retireAnswer(ticket.rest, ticket.closed ?? today),
            },
            action: "reopened",
          },
        ];
        const outcome: Outcome = {
          was: ticket.status,
          removed: undefined,
          section: undefined,
          warning: undefined,
        };
        const section = closeSection(ticket);
        const mapPath = join(effort, MAP_FILE);
        if (section === undefined || !existsSync(mapPath)) return { changes, result: outcome };
        const prefix = `- [${ticket.title}](${ticket.file}): `;
        const note = section === "Out of scope" ? answerText(ticket.rest) : undefined;
        const matches = (line: string): boolean =>
          note === undefined ? line.startsWith(prefix) : line === `${prefix}${note}`;
        const map = removeIndexLine(readFileSync(mapPath, "utf8"), section, matches);
        if ("why" in map) {
          outcome.warning =
            `${MAP_FILE}: the line ${prefix}… was not found under ## ${section} ` +
            `(${map.why}; hand-edited?); map left alone`;
          return { changes, result: outcome };
        }
        changes.push({
          kind: "text",
          file: MAP_FILE,
          text: map.text,
          action: section === "Out of scope" ? "out-of-scope-removed" : "decision-removed",
        });
        return { changes, result: { ...outcome, removed: map.line, section } };
      },
    );
    const { was, removed, section, warning } = result;
    const mapNote =
      removed === undefined
        ? ""
        : section === "Out of scope"
          ? "; map: -1 out of scope"
          : "; map: -1 decision";
    return {
      text: `reopened ${label}${mapNote}\n`,
      warnings: warning === undefined ? [] : [warning],
      data: { ticket: found.ticket.number, was, mapLine: removed ?? null, changed },
    };
  },
};
