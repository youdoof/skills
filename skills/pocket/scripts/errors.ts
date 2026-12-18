/** Exit codes, the CLI's contract with scripts. */
export const EXIT = {
  ok: 0,
  refused: 1,
  usage: 2,
  lockBusy: 3,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

export interface ErrorDetail {
  lines: string[];
  data: Record<string, unknown>;
}

/**
 * A failure pocket explains to the caller: printed as
 * `pocket: <what>: <why>` then `try: <next command>`.
 */
export class PocketError extends Error {
  readonly what: string;
  readonly why: string;
  readonly tryCommand: string;
  readonly exitCode: ExitCode;
  /** Extra lines printed after `try:`, and extra keys for the `--json` error. */
  readonly detail: ErrorDetail | undefined;

  constructor(
    what: string,
    why: string,
    tryCommand: string,
    exitCode: ExitCode,
    detail?: ErrorDetail,
  ) {
    super(`${what}: ${why}`);
    this.name = "PocketError";
    this.what = what;
    this.why = why;
    this.tryCommand = tryCommand;
    this.exitCode = exitCode;
    this.detail = detail;
  }
}

export function usageError(what: string, why: string, tryCommand: string): PocketError {
  return new PocketError(what, why, tryCommand, EXIT.usage);
}
