import type { Command } from "./command.ts";
import { usageError } from "./errors.ts";

export const CHEAT_SHEET = `pocket: local-markdown ticket tracker. Works on the effort holding the cwd, or -e <effort>.

Core:
  pocket frontier [--mine]                  takeable tickets; --mine lists your claims
  pocket show <N>                           status line, then the ticket file
  pocket claim <N> [--take-over]            claim before you start a ticket
  pocket resolve <N> --gist "<line>"        answer on stdin or --answer-file; closes it
  pocket close <N> <reason> -m "<line>"     wontfix | out-of-scope | superseded <M> | moved <target>
  pocket comment <N> -m "<text>"            append a comment (or text on stdin)
More:
  pocket list [effort] [--open] [--state a,b]    pocket new "<title>"    pocket set <N>
  pocket release <N> [--take-over]    pocket reopen <N>    pocket check [effort...] [--fix]
Global flags: -e <effort>  --json  --as <name>
Exit codes: 0 ok, 1 refused, 2 usage, 3 lock busy
Full usage: pocket <command> --help
`;

/** `pocket help [command]`: the cheat sheet, or one command's full usage. */
export function helpCommand(lookup: (name: string) => Command | undefined): Command {
  return {
    name: "help",
    usage: `usage: pocket help [command]

Print the cheat sheet, or the full usage of one command
(the same as pocket <command> --help).
`,
    flags: [],
    positionals: { min: 0, max: 1 },
    run: ({ positionals }) => {
      const name = positionals[0];
      if (name === undefined) {
        return Promise.resolve({ text: CHEAT_SHEET, data: { text: CHEAT_SHEET }, warnings: [] });
      }
      const command = lookup(name);
      if (command === undefined) {
        throw usageError(name, "unknown command", "pocket help");
      }
      return Promise.resolve({ text: command.usage, data: { text: command.usage }, warnings: [] });
    },
  };
}
