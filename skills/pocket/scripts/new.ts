import type { Command } from "./command.ts";
import { currentEffort } from "./effort.ts";
import { ticketNumber } from "./output.ts";
import { usageError } from "./errors.ts";
import { checkBlockers, numberList, roleValue, stringFlag, typeValue } from "./fields.ts";
import { dateStamp } from "./writer.ts";
import { writeEffort } from "./store.ts";

const USAGE = `usage: pocket new "<title>" [--type T | --role R] [--blocked-by 1,4] [-e <effort>] [--json]

Create the next ticket in the effort from the body on stdin. Writes a
canonical header with Status: open, Blocked by and today's Created.
Prints "created <N> issues/<N>-<slug>.md".
`;

/** A filename slug: lowercase words of the title joined by dashes. */
function slugOf(title: string): string {
  return title
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .filter((word) => word !== "")
    .join("-");
}

export const newCommand: Command = {
  name: "new",
  usage: USAGE,
  flags: [
    { name: "--type", takesValue: true },
    { name: "--role", takesValue: true },
    { name: "--blocked-by", takesValue: true },
  ],
  positionals: { min: 1, max: 1 },
  run: async ({ positionals, flags, global, options }) => {
    const title = (positionals[0] ?? "").trim();
    const help = "pocket new --help";
    if (title === "" || title.includes("\n")) {
      throw usageError("new", "the title must be one non-empty line", help);
    }
    if (slugOf(title) === "") {
      throw usageError("new", "the title needs a letter or digit for the filename", help);
    }
    const type = typeValue(stringFlag(flags, "--type"), "new", help) ?? undefined;
    const role = roleValue(stringFlag(flags, "--role"), "new", help) ?? undefined;
    if (type !== undefined && role !== undefined) {
      throw usageError("new", "Type and Role together", help);
    }
    const blockedBy =
      numberList(stringFlag(flags, "--blocked-by"), "--blocked-by", "new", help, true) ?? [];
    const effort = currentEffort(options.cwd, global.effort, "new", options.env);
    const body = await options.stdin();
    const created = dateStamp(options.now);
    const { changed, result } = await writeEffort(effort, "new", ({ tickets }) => {
      const number = Math.max(0, ...tickets.map((t) => t.number)) + 1;
      checkBlockers(blockedBy, number, tickets, "new");
      const file = `issues/${ticketNumber(number)}-${slugOf(title)}.md`;
      return {
        changes: [
          {
            kind: "ticket",
            action: "created",
            ticket: {
              parsed: true,
              number,
              file,
              title,
              type,
              role,
              status: "open",
              blockedBy,
              claim: undefined,
              supersededBy: undefined,
              movedTo: undefined,
              created,
              closed: undefined,
              rest: `\n${body}`,
            },
          },
        ],
        result: { number, file },
      };
    });
    return {
      text: `created ${ticketNumber(result.number)} ${result.file}\n`,
      warnings: [],
      data: { ticket: result.number, file: result.file, changed },
    };
  },
};
