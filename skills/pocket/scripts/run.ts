import { parseArgs, type FlagSpec } from "./args.ts";
import type { Command, GlobalFlags } from "./command.ts";
import { checkCommand } from "./check.ts";
import { claimCommand } from "./claim.ts";
import { closeCommand } from "./close.ts";
import { commentCommand } from "./comment.ts";
import { PocketError, usageError } from "./errors.ts";
import { frontierCommand } from "./frontier.ts";
import { helpCommand } from "./help.ts";
import { listCommand } from "./list.ts";
import { newCommand } from "./new.ts";
import { renderError, renderSuccess } from "./output.ts";
import { releaseCommand } from "./release.ts";
import { reopenCommand } from "./reopen.ts";
import { resolveCommand } from "./resolve.ts";
import { setCommand } from "./set.ts";
import { showCommand } from "./show.ts";

export interface RunOptions {
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
  /** Read all of stdin; called only by commands that take a body. */
  stdin: () => Promise<string>;
  now: Date;
  /** Terminal width when stdout is a tty; undefined when piped. */
  width: number | undefined;
  /** git `user.name`, looked up only by commands that write a Holder. */
  gitName?: () => string | undefined;
}

export interface RunResult {
  stdout: string;
  stderr: string;
  code: number;
}

const GLOBAL_FLAGS: readonly FlagSpec[] = [
  { name: "--effort", short: "-e", takesValue: true },
  { name: "--json", takesValue: false },
  { name: "--as", takesValue: true },
  { name: "--help", short: "-h", takesValue: false },
];

const commands = new Map<string, Command>();
const lookup = (name: string): Command | undefined => commands.get(name);
for (const command of [
  helpCommand(lookup),
  frontierCommand,
  showCommand,
  listCommand,
  claimCommand,
  releaseCommand,
  reopenCommand,
  resolveCommand,
  closeCommand,
  checkCommand,
  commentCommand,
  newCommand,
  setCommand,
]) {
  commands.set(command.name, command);
}

/** Names of every implemented command. */
export function commandNames(): readonly string[] {
  return [...commands.keys()];
}

/** The first argument that is not a flag (or a global flag's value). */
function commandName(argv: readonly string[]): string | undefined {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? "";
    if (arg === "--") return argv[index + 1];
    if (arg === "-e" || arg === "--effort" || arg === "--as") {
      index += 1;
      continue;
    }
    if (!arg.startsWith("-")) return arg;
  }
  return undefined;
}

function wantsJson(argv: readonly string[]): boolean {
  const end = argv.indexOf("--");
  return (end === -1 ? argv : argv.slice(0, end)).includes("--json");
}

/** Run one pocket invocation in-process. Never touches process state. */
export async function run(argv: readonly string[], options: RunOptions): Promise<RunResult> {
  const name = commandName(argv) ?? "help";
  const json = wantsJson(argv);
  try {
    const command = commands.get(name);
    if (command === undefined) {
      throw usageError(name, "unknown command", "pocket help");
    }
    const parsed = parseArgs(argv, [...GLOBAL_FLAGS, ...command.flags], {
      what: name,
      helpCommand: `pocket ${name} --help`,
    });
    const positionals =
      parsed.positionals[0] === name ? parsed.positionals.slice(1) : parsed.positionals;
    const effort = parsed.flags.get("--effort");
    const as = parsed.flags.get("--as");
    const global: GlobalFlags = {
      effort: typeof effort === "string" ? effort : undefined,
      as: typeof as === "string" ? as : undefined,
      json,
    };
    if (parsed.flags.has("--help")) {
      return renderSuccess(
        name,
        { text: command.usage, data: { text: command.usage }, warnings: [] },
        json,
      );
    }
    if (
      positionals.length < command.positionals.min ||
      positionals.length > command.positionals.max
    ) {
      throw usageError(name, "wrong number of arguments", `pocket ${name} --help`);
    }
    const result = await command.run({ positionals, flags: parsed.flags, global, options });
    return renderSuccess(name, result, json);
  } catch (error) {
    if (error instanceof PocketError) {
      return renderError(name, error, [], json);
    }
    throw error;
  }
}
