import type { FlagSpec } from "./args.ts";
import type { ExitCode } from "./errors.ts";
import type { RunOptions } from "./run.ts";

export interface GlobalFlags {
  effort: string | undefined;
  as: string | undefined;
  json: boolean;
}

export interface CommandContext {
  positionals: readonly string[];
  flags: ReadonlyMap<string, string | true>;
  global: GlobalFlags;
  options: RunOptions;
}

/** What a command hands to the output layer. */
export interface CommandResult {
  /** Text-mode stdout, newline-terminated (or empty). */
  text: string;
  /** Command-specific `--json` payload keys, merged into the envelope. */
  data: Record<string, unknown>;
  warnings: string[];
  /** Exit code for a command that succeeds but reports failure (check errors); 0 when unset. */
  exitCode?: ExitCode;
}

export interface Command {
  name: string;
  /** Full usage, printed by `pocket <name> --help`. */
  usage: string;
  flags: readonly FlagSpec[];
  positionals: { min: number; max: number };
  run: (context: CommandContext) => Promise<CommandResult>;
}
