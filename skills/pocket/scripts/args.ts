import { usageError } from "./errors.ts";

export interface FlagSpec {
  /** Long name including dashes, e.g. `--take-over`. */
  name: string;
  /** Optional one-letter alias including the dash, e.g. `-m`. */
  short?: string;
  takesValue: boolean;
}

export interface ParsedArgs {
  positionals: string[];
  /** Keyed by long name; `true` for switches, the string for valued flags. */
  flags: Map<string, string | true>;
}

/**
 * Split argv into positionals and known flags. Flags may appear anywhere;
 * `--` ends flag parsing. Unknown flags and missing values are usage errors.
 */
export function parseArgs(
  argv: readonly string[],
  specs: readonly FlagSpec[],
  context: { what: string; helpCommand: string },
): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();
  let index = 0;
  while (index < argv.length) {
    const arg = argv[index] ?? "";
    index += 1;
    if (arg === "--") {
      positionals.push(...argv.slice(index));
      break;
    }
    if (!arg.startsWith("-") || arg === "-") {
      positionals.push(arg);
      continue;
    }
    const equals = arg.startsWith("--") ? arg.indexOf("=") : -1;
    const name = equals === -1 ? arg : arg.slice(0, equals);
    const spec = specs.find((s) => s.name === name || s.short === name);
    if (spec === undefined) {
      throw usageError(context.what, `unknown flag ${name}`, context.helpCommand);
    }
    if (!spec.takesValue) {
      if (equals !== -1) {
        throw usageError(context.what, `${spec.name} takes no value`, context.helpCommand);
      }
      flags.set(spec.name, true);
      continue;
    }
    let value: string | undefined;
    if (equals !== -1) {
      value = arg.slice(equals + 1);
    } else {
      value = argv[index];
      index += 1;
    }
    if (value === undefined) {
      throw usageError(context.what, `${spec.name} needs a value`, context.helpCommand);
    }
    flags.set(spec.name, value);
  }
  return { positionals, flags };
}
