import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PocketError, EXIT } from "./errors.ts";

/** An Effort is any directory holding `issues/`, `map.md` or `spec.md`. */
export function isEffort(dir: string): boolean {
  const issues = join(dir, "issues");
  return (
    (existsSync(issues) && statSync(issues).isDirectory()) ||
    existsSync(join(dir, "map.md")) ||
    existsSync(join(dir, "spec.md"))
  );
}

/**
 * The effort a command works on: `-e <path>` resolved against the cwd, or
 * else the nearest effort at or above the cwd.
 */
export function currentEffort(cwd: string, effortFlag: string | undefined, what: string): string {
  if (effortFlag !== undefined) {
    const dir = resolve(cwd, effortFlag);
    if (isEffort(dir)) return dir;
    throw new PocketError(
      what,
      `not an effort: ${effortFlag}`,
      `pocket -e <effort> ${what}`,
      EXIT.refused,
    );
  }
  let dir = cwd;
  for (;;) {
    if (isEffort(dir)) return dir;
    const parent = dirname(dir);
    if (parent === dir) {
      throw new PocketError(
        what,
        "no effort holds the current directory",
        `pocket -e <effort> ${what}`,
        EXIT.refused,
      );
    }
    dir = parent;
  }
}
