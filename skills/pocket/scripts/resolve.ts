import { existsSync, readFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import type { Command } from "./command.ts";
import { findTicket } from "./address.ts";
import { target } from "./claim.ts";
import { EXIT, PocketError, usageError } from "./errors.ts";
import { ticketNumber } from "./output.ts";
import { claimedByOther, holds, resolveHolder } from "./holder.ts";
import { appendIndexLine, MAP_FILE } from "./map-index.ts";
import { writeEffort, type Change } from "./store.ts";

const USAGE = `usage: pocket resolve <N | issues/<N>-<slug>.md> [--gist "<line>"] [--answer-file <path>] [--take-over] [-e <effort>] [--as <name>] [--json]

Record the outcome of ticket <N> and close it, in one locked step: check the
claim, write ## Answer (before any ## Comments), set Status: resolved and
Closed, clear Claim and Role, and for a Decision ticket in an effort with a
map append "- [<title>](issues/<file>): <gist>" under ## Decisions so far.
The answer comes from --answer-file, or else stdin; an empty answer is
refused. Prints "resolved <N>" or "resolved <N>; map: +1 decision".

Allowed when you hold the claim or the ticket is unclaimed; another
Holder's claim is refused with their name and the claim's age.

  --gist <line>         one-line summary for the map; required for a Decision
                        ticket (one with a Type) in an effort with map.md,
                        ignored otherwise
  --answer-file <path>  read the answer from a file instead of stdin
  --take-over           resolve despite another Holder's claim
`;

/**
 * `rest` with `## Answer` holding `answer`: before an existing `## Comments`
 * section, else at the end of the body. Everything else is kept verbatim.
 */
export function addAnswer(rest: string, answer: string): string {
  const lines = rest.split("\n");
  const comments = lines.findIndex((line) => line.trimEnd() === "## Comments");
  const at = comments === -1 ? lines.length : comments;
  const before = lines.slice(0, at).join("\n").replace(/\s+$/, "");
  const after = lines.slice(at).join("\n");
  const block = `## Answer\n\n${answer}\n`;
  return `${before === "" ? "\n" : `${before}\n\n`}${block}${after === "" ? "" : `\n${after}`}`;
}

/** The answer text: from --answer-file, or else stdin, trimmed and checked. */
async function readAnswer(
  file: string | true | undefined,
  cwd: string,
  stdin: () => Promise<string>,
  what: string,
  ref: string,
): Promise<string> {
  let text: string;
  if (typeof file === "string") {
    try {
      text = readFileSync(resolvePath(cwd, file), "utf8");
    } catch {
      throw usageError(
        what,
        `cannot read --answer-file ${file}`,
        `pocket resolve ${ref} --answer-file <path>`,
      );
    }
  } else {
    text = await stdin();
  }
  const answer = text.trim();
  const retry = `echo "<answer>" | pocket resolve ${ref}`;
  if (answer === "") throw usageError(what, "empty answer", retry);
  const heading = answer.split("\n").find((line) => /^#{1,2}\s/.test(line));
  if (heading !== undefined) {
    throw usageError(
      what,
      `answer has a top-level heading line (${heading}); it would split ## Answer`,
      `${retry}  (use ### or deeper headings)`,
    );
  }
  return answer;
}

/** What the locked step decided: the map line written, or why --gist was ignored. */
interface Outcome {
  decision: string | undefined;
  ignored: string | undefined;
}

export const resolveCommand: Command = {
  name: "resolve",
  usage: USAGE,
  flags: [
    { name: "--gist", takesValue: true },
    { name: "--answer-file", takesValue: true },
    { name: "--take-over", takesValue: false },
  ],
  positionals: { min: 1, max: 1 },
  run: async ({ positionals, flags, global, options }) => {
    const ref = positionals[0] ?? "";
    const what = `resolve ${ref}`;
    const holder = resolveHolder(global, options, "resolve", `pocket resolve ${ref}`);
    const gistFlag = flags.get("--gist");
    const gist = typeof gistFlag === "string" ? gistFlag.trim() : undefined;
    if (gist?.includes("\n") === true) {
      throw usageError(what, "--gist must be one line", `pocket resolve ${ref} --gist "<line>"`);
    }
    const answer = await readAnswer(
      flags.get("--answer-file"),
      options.cwd,
      options.stdin,
      what,
      ref,
    );
    const found = findTicket(ref, options.cwd, global.effort, "resolve", options.env);
    const label = ticketNumber(found.ticket.number);
    const closed = options.now.toISOString().slice(0, 10);
    const { changed, result } = await writeEffort<Outcome>(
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
          throw claimedByOther(
            ticket.claim,
            options.now,
            what,
            `pocket resolve ${ref} --take-over`,
          );
        }
        if (/^## Answer\s*$/m.test(ticket.rest)) {
          throw new PocketError(
            what,
            `${ticket.file} already has ## Answer`,
            `rename or remove it by hand, then: pocket resolve ${ref}`,
            EXIT.refused,
          );
        }
        const changes: Change[] = [
          {
            kind: "ticket",
            ticket: {
              ...ticket,
              status: "resolved",
              closed,
              claim: undefined,
              role: undefined,
              rest: addAnswer(ticket.rest, answer),
            },
            action: "resolved",
          },
        ];
        const mapPath = join(effort, MAP_FILE);
        if (ticket.type === undefined || !existsSync(mapPath)) {
          const ignored =
            ticket.type === undefined
              ? "it is an implementation ticket"
              : `the effort has no ${MAP_FILE}`;
          return {
            changes,
            result: { decision: undefined, ignored: gist === undefined ? undefined : ignored },
          };
        }
        if (gist === undefined || gist === "") {
          throw usageError(
            what,
            `${label} is a Decision ticket and the effort has a map: --gist is required`,
            `pocket resolve ${ref} --gist "<one-line summary>"`,
          );
        }
        const decision = `- [${ticket.title}](${ticket.file}): ${gist}`;
        const map = appendIndexLine(readFileSync(mapPath, "utf8"), "Decisions so far", decision);
        if ("why" in map) {
          throw new PocketError(
            what,
            `${MAP_FILE}: ${map.why}; the decision line would be dropped`,
            `add one "## Decisions so far" heading to ${MAP_FILE}, then: pocket resolve ${ref}`,
            EXIT.refused,
          );
        }
        changes.push({ kind: "text", file: MAP_FILE, text: map.text, action: "decision-added" });
        return { changes, result: { decision, ignored: undefined } };
      },
    );
    const { decision, ignored } = result;
    return {
      text: `resolved ${label}${decision === undefined ? "" : "; map: +1 decision"}\n`,
      warnings: ignored === undefined ? [] : [`--gist ignored: ${ignored}`],
      data: { ticket: found.ticket.number, holder, decision: decision ?? null, changed },
    };
  },
};
