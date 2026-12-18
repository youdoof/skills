import { run, type RunResult } from "../../skills/pocket/scripts/run.ts";

export interface PocketOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  stdin?: string;
  now?: Date;
  width?: number;
  /** git `user.name`; unset by default. */
  gitName?: string;
}

/** Run pocket in-process with deterministic defaults. */
export function pocket(argv: readonly string[], options: PocketOptions = {}): Promise<RunResult> {
  const stdin = options.stdin ?? "";
  return run(argv, {
    cwd: options.cwd ?? process.cwd(),
    env: options.env ?? {},
    stdin: () => Promise.resolve(stdin),
    now: options.now ?? new Date("2026-12-18T12:00:00Z"),
    width: options.width,
    gitName: () => options.gitName,
  });
}
