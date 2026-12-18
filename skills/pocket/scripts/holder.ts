import { usageError } from "./errors.ts";
import type { GlobalFlags } from "./command.ts";
import type { RunOptions } from "./run.ts";

/** Who is writing: a human name plus a session. Only the session is compared. */
export interface Holder {
  human: string;
  session: string;
}

/** The env var Claude Code sets per session; its first 8 characters are the session. */
export const SESSION_ENV = "CLAUDE_CODE_SESSION_ID";

/**
 * The caller's Holder: git `user.name` (`-` if unset) plus `--as`, or else
 * the first 8 characters of `CLAUDE_CODE_SESSION_ID`. With neither, a usage
 * error naming `--as`.
 */
export function resolveHolder(
  global: GlobalFlags,
  options: RunOptions,
  what: string,
  retry: string,
): Holder {
  const name = options.gitName?.()?.trim() ?? "";
  const human = name === "" ? "-" : name;
  if (global.as !== undefined) {
    if (!/^[^\s[\]]+$/.test(global.as)) {
      throw usageError(what, "--as must be one word without brackets", `${retry} --as <name>`);
    }
    return { human, session: global.as };
  }
  const session = options.env[SESSION_ENV]?.trim().slice(0, 8) ?? "";
  if (/^[^\s[\]]+$/.test(session)) return { human, session };
  throw usageError(
    what,
    `no session: ${SESSION_ENV} is unset; pass --as <name>`,
    `${retry} --as <name>`,
  );
}
