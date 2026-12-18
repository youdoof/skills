import type { Command } from "./command.ts";
import { findTicket } from "./address.ts";
import { claimStamp } from "./writer.ts";
import { target } from "./claim.ts";
import { ticketNumber } from "./output.ts";
import { usageError } from "./errors.ts";
import { resolveHolder } from "./holder.ts";
import { writeEffort } from "./store.ts";

const USAGE = `usage: pocket comment <N | issues/<N>-<slug>.md> [-m <text>] [-e <effort>] [--as <name>] [--json]

Append a note to ticket <N> under ## Comments, as a
"### <human> [<session>] <timestamp>" entry. Text comes from -m, or else
stdin. No claim is needed; entries are only ever appended. Prints
"commented <N> (<human> [<session>])".
`;

const isH2 = (line: string): boolean => line.startsWith("## ");

/** Index of the first `## ` heading after `from`, or the line count. */
function sectionEnd(lines: readonly string[], from: number): number {
  const next = lines.findIndex((line, index) => index > from && isH2(line));
  return next === -1 ? lines.length : next;
}

/**
 * `rest` with `entry` appended under `## Comments`: at the end of that
 * section if it exists, else in a new section after `## Answer`, else at the
 * end of the body. Everything else is kept verbatim.
 */
export function addComment(rest: string, entry: string): string {
  const lines = rest.split("\n");
  const comments = lines.findIndex((line) => line.trimEnd() === "## Comments");
  const answer = lines.findIndex((line) => line.trimEnd() === "## Answer");
  let at = lines.length;
  let block = `## Comments\n\n${entry}`;
  if (comments !== -1) {
    at = sectionEnd(lines, comments);
    block = entry;
  } else if (answer !== -1) {
    at = sectionEnd(lines, answer);
  }
  const before = lines.slice(0, at).join("\n").replace(/\s+$/, "");
  const after = lines.slice(at).join("\n");
  return `${before === "" ? "\n" : `${before}\n\n`}${block}${after === "" ? "" : `\n${after}`}`;
}

export const commentCommand: Command = {
  name: "comment",
  usage: USAGE,
  flags: [{ name: "--message", short: "-m", takesValue: true }],
  positionals: { min: 1, max: 1 },
  run: async ({ positionals, flags, global, options }) => {
    const ref = positionals[0] ?? "";
    const what = `comment ${ref}`;
    const holder = resolveHolder(global, options, "comment", `pocket comment ${ref}`);
    const message = flags.get("--message");
    const text = typeof message === "string" ? message : await options.stdin();
    const body = text.trim();
    if (body === "") throw usageError(what, "empty comment", `pocket comment ${ref} -m "<text>"`);
    const heading = body.split("\n").find((line) => /^#{1,3}\s/.test(line));
    if (heading !== undefined) {
      throw usageError(
        what,
        `comment text has a heading line (${heading}); headings would split the entry`,
        `pocket comment ${ref} -m "<text without # headings>"`,
      );
    }
    const found = findTicket(ref, options.cwd, global.effort, "comment", options.env);
    const label = ticketNumber(found.ticket.number);
    const stamp = claimStamp(options.now);
    const entry = `### ${holder.human} [${holder.session}] ${stamp}\n\n${body}\n`;
    const { changed } = await writeEffort(found.effort, what, ({ tickets }) => {
      const ticket = target(tickets, found.ticket.file, what);
      return {
        changes: [
          {
            kind: "ticket",
            ticket: { ...ticket, rest: addComment(ticket.rest, entry) },
            action: "commented",
          },
        ],
        result: undefined,
      };
    });
    return {
      text: `commented ${label} (${holder.human} [${holder.session}])\n`,
      warnings: [],
      data: { ticket: found.ticket.number, holder, changed },
    };
  },
};
