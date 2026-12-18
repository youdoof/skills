import { EXIT, PocketError, usageError } from "./errors.ts";
import { claimedBy } from "./graph.ts";
import { age } from "./output.ts";
import { claimStamp } from "./writer.ts";
import type { Claim } from "./ticket.ts";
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

/** True when `claim` belongs to `holder`. Only the session part is compared. */
export function holds(holder: Holder, claim: Claim | undefined): boolean {
  return claim?.session === holder.session;
}

/**
 * The refusal for acting on a ticket another Holder has claimed: names them,
 * the claim's age, and `retry` (which should end in `--take-over`).
 */
export function claimedByOther(claim: Claim, now: Date, what: string, retry: string): PocketError {
  return new PocketError(what, claimedBy(claim, now), retry, EXIT.refused);
}

/** A claim as `--json` reports it, with its age. */
/** `session`, `time` and `age` are null for the legacy `Claim: unknown`. */
export interface ClaimJson {
  human: string;
  session: string | null;
  time: string | null;
  age: string | null;
}

export function claimJson(claim: Claim, now: Date): ClaimJson {
  return {
    human: claim.human,
    session: claim.session ?? null,
    time: claim.time === undefined ? null : claimStamp(claim.time),
    age: claim.time === undefined ? null : age(claim.time, now),
  };
}
