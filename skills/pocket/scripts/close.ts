import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "./command.ts";
import { findTicket } from "./address.ts";
import { target } from "./claim.ts";
import { EXIT, PocketError, usageError } from "./errors.ts";
import { ticketNumber } from "./output.ts";
import { claimedByOther, holds, resolveHolder } from "./holder.ts";
import { appendIndexLine, MAP_FILE } from "./map-index.ts";
import { addAnswer } from "./resolve.ts";
import { writeEffort, type Change } from "./store.ts";

const USAGE = `usage: pocket close <N | issues/<N>-<slug>.md> <reason> [<target>] [-m "<line>"] [--take-over] [-e <effort>] [--as <name>] [--json]

Close ticket <N> without resolving it, in one locked step: check the claim,
write the one-line note under ## Answer (before any ## Comments), set Status
to the reason and Closed, clear Claim and Role. Any close unblocks
dependents; their frontier lines flag the reason (!<N> <reason>).

Reasons:
  wontfix -m "<line>"        not doing it
  out-of-scope -m "<line>"   beyond the destination; in an effort with map.md
                             also appends "- [<title>](issues/<file>): <line>"
                             under ## Out of scope
  superseded <M> [-m ...]    replaced by ticket <M> of this effort; writes
                             Superseded by: <M> (note defaults to
                             "Superseded by <M>.")
  moved <target> [-m ...]    the work went to <target> (a path or URL); writes
                             Moved to: <target> (note defaults to "Moved to
                             <target>.")

To close with an outcome, use pocket resolve. Prints e.g. "closed 14 wontfix",
"closed 14 superseded by 12" or "closed 14 out-of-scope; map: +1 out of scope".

Allowed when you hold the claim or the ticket is unclaimed; another
Holder's claim is refused with their name and the claim's age.

  -m, --message <line>  the one-line note for ## Answer
  --take-over           close despite another Holder's claim
`;

const REASONS = ["wontfix", "out-of-scope", "superseded", "moved"] as const;
type Reason = (typeof REASONS)[number];

/** A checked close request: the reason, its target, and the note for ## Answer. */
interface Request {
  reason: Reason;
  supersededBy: string | undefined;
  movedTo: string | undefined;
  note: string;
}

/** Check the reason, its target and the note before anything is read. */
function request(
  ref: string,
  given: string,
  aim: string | undefined,
  message: string | true | undefined,
  what: string,
): Request {
  const reason = REASONS.find((r) => r === given);
  if (given === "resolved") {
    throw usageError(
      what,
      "resolved is not a close reason; resolve records an answer",
      `echo "<answer>" | pocket resolve ${ref}`,
    );
  }
  if (reason === undefined) {
    throw usageError(
      what,
      `unknown reason ${given} (${REASONS.join(", ")})`,
      "pocket close --help",
    );
  }
  const noteRetry = `pocket close ${ref} ${reason} -m "<line>"`;
  let supersededBy: string | undefined;
  let movedTo: string | undefined;
  if (reason === "superseded") {
    if (aim === undefined) {
      throw usageError(
        what,
        "superseded needs the ticket that supersedes it",
        `pocket close ${ref} superseded <M>`,
      );
    }
    if (!/^\d+$/.test(aim)) {
      throw usageError(
        what,
        `superseded needs a ticket number of this effort, not ${aim}`,
        `pocket close ${ref} moved ${aim}`,
      );
    }
    supersededBy = aim;
  } else if (reason === "moved") {
    if (aim === undefined || aim.trim() === "") {
      throw usageError(
        what,
        "moved needs where the work went (a path or URL)",
        `pocket close ${ref} moved <target>`,
      );
    }
    movedTo = aim.trim();
  } else if (aim !== undefined) {
    throw usageError(what, `${reason} takes no target`, noteRetry);
  }
  const fallback =
    supersededBy !== undefined
      ? `Superseded by ${ticketNumber(Number(supersededBy))}.`
      : movedTo !== undefined
        ? `Moved to ${movedTo}.`
        : "";
  const note = typeof message === "string" ? message.trim() : fallback;
  if (note === "") throw usageError(what, `${reason} needs a one-line note`, noteRetry);
  if (note.includes("\n")) throw usageError(what, "the note must be one line", noteRetry);
  if (/^#{1,2}\s/.test(note)) {
    throw usageError(what, "the note is a heading line; it would split ## Answer", noteRetry);
  }
  return { reason, supersededBy, movedTo, note };
}

export const closeCommand: Command = {
  name: "close",
  usage: USAGE,
  flags: [
    { name: "--message", short: "-m", takesValue: true },
    { name: "--take-over", takesValue: false },
  ],
  positionals: { min: 2, max: 3 },
  run: async ({ positionals, flags, global, options }) => {
    const [ref = "", given = "", aim] = positionals;
    const what = `close ${ref}`;
    const { reason, supersededBy, movedTo, note } = request(
      ref,
      given,
      aim,
      flags.get("--message"),
      what,
    );
    const again =
      `pocket close ${ref} ${reason}` +
      (aim === undefined ? "" : ` ${aim}`) +
      (flags.has("--message") || aim === undefined ? ' -m "<line>"' : "");
    const holder = resolveHolder(global, options, "close", again);
    const found = findTicket(ref, options.cwd, global.effort, "close", options.env);
    const label = ticketNumber(found.ticket.number);
    const closed = options.now.toISOString().slice(0, 10);
    const { changed, result: mapLine } = await writeEffort<string | undefined>(
      found.effort,
      what,
      ({ effort, tickets }) => {
        const ticket = target(tickets, found.ticket.file, what);
        if (ticket.status !== "open") {
          throw new PocketError(
            what,
            `ticket is ${ticket.status}`,
            `pocket reopen ${label}`,
            EXIT.refused,
          );
        }
        if (
          ticket.claim !== undefined &&
          !holds(holder, ticket.claim) &&
          !flags.has("--take-over")
        ) {
          throw claimedByOther(ticket.claim, options.now, what, `${again} --take-over`);
        }
        if (supersededBy !== undefined) {
          const by = Number(supersededBy);
          if (by === ticket.number) {
            throw new PocketError(
              what,
              "a ticket cannot supersede itself",
              "pocket list",
              EXIT.refused,
            );
          }
          if (!tickets.some((t) => t.number === by)) {
            throw new PocketError(
              what,
              `superseded by ${ticketNumber(by)}, which is not a ticket of this effort`,
              "pocket list",
              EXIT.refused,
            );
          }
        }
        if (/^## Answer\s*$/m.test(ticket.rest)) {
          throw new PocketError(
            what,
            `${ticket.file} already has ## Answer`,
            `rename or remove it by hand, then: ${again}`,
            EXIT.refused,
          );
        }
        const changes: Change[] = [
          {
            kind: "ticket",
            ticket: {
              ...ticket,
              status: reason,
              supersededBy,
              movedTo,
              closed,
              claim: undefined,
              role: undefined,
              rest: addAnswer(ticket.rest, note),
            },
            action: "closed",
          },
        ];
        const mapPath = join(effort, MAP_FILE);
        if (reason !== "out-of-scope" || !existsSync(mapPath)) {
          return { changes, result: undefined };
        }
        const line = `- [${ticket.title}](${ticket.file}): ${note}`;
        const map = appendIndexLine(readFileSync(mapPath, "utf8"), "Out of scope", line);
        if ("why" in map) {
          throw new PocketError(
            what,
            `${MAP_FILE}: ${map.why}; the out-of-scope line would be dropped`,
            `add one "## Out of scope" heading to ${MAP_FILE}, then: ${again}`,
            EXIT.refused,
          );
        }
        changes.push({
          kind: "text",
          file: MAP_FILE,
          text: map.text,
          action: "out-of-scope-added",
        });
        return { changes, result: line };
      },
    );
    const aimed =
      supersededBy !== undefined
        ? `superseded by ${ticketNumber(Number(supersededBy))}`
        : movedTo !== undefined
          ? `moved to ${movedTo}`
          : reason;
    return {
      text: `closed ${label} ${aimed}${mapLine === undefined ? "" : "; map: +1 out of scope"}\n`,
      warnings: [],
      data: {
        ticket: found.ticket.number,
        holder,
        reason,
        target: aim ?? null,
        mapLine: mapLine ?? null,
        changed,
      },
    };
  },
};
