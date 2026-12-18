import type { CommandResult } from "./command.ts";
import type { PocketError } from "./errors.ts";
import type { RunResult } from "./run.ts";

/** The `--json` envelope version. Keys are only ever added while it stays 1. */
export const ENVELOPE_VERSION = 1;

/** Ticket numbers are shown with at least two digits. */
export function ticketNumber(number: number): string {
  return String(number).padStart(2, "0");
}

/** Claim age as `45m`, `3h` or `2d`. */
export function age(since: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60_000));
  if (minutes < 60) return `${String(minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)}h`;
  return `${String(Math.floor(hours / 24))}d`;
}

function warningLines(warnings: readonly string[]): string {
  return warnings.map((w) => `warning: ${w}\n`).join("");
}

export function renderSuccess(command: string, result: CommandResult, json: boolean): RunResult {
  const stderr = warningLines(result.warnings);
  const code = result.exitCode ?? 0;
  if (!json) {
    return { stdout: result.text, stderr, code };
  }
  const envelope = {
    pocket: ENVELOPE_VERSION,
    command,
    ok: code === 0,
    warnings: result.warnings,
    ...result.data,
  };
  return { stdout: `${JSON.stringify(envelope)}\n`, stderr, code };
}

export function renderError(
  command: string,
  error: PocketError,
  warnings: readonly string[],
  json: boolean,
): RunResult {
  const stderr = `${warningLines(warnings)}pocket: ${error.what}: ${error.why}\ntry: ${error.tryCommand}\n${(error.detail?.lines ?? []).map((line) => `${line}\n`).join("")}`;
  if (!json) {
    return { stdout: "", stderr, code: error.exitCode };
  }
  const envelope = {
    pocket: ENVELOPE_VERSION,
    command,
    ok: false,
    warnings,
    error: {
      what: error.what,
      why: error.why,
      try: error.tryCommand,
      exit: error.exitCode,
      ...error.detail?.data,
    },
  };
  return { stdout: `${JSON.stringify(envelope)}\n`, stderr, code: error.exitCode };
}
