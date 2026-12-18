import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { PocketError, EXIT } from "./errors.ts";
import { discoverEfforts, isEffort, trackerRoot } from "./root.ts";
import { summarize, summaryLines } from "./summary.ts";

export { isEffort } from "./root.ts";

export type Env = Readonly<Record<string, string | undefined>>;

/** The nearest effort at or above the cwd, or undefined outside every effort. */
export function enclosingEffort(cwd: string): string | undefined {
  for (let dir = cwd; ; dir = dirname(dir)) {
    if (isEffort(dir)) return dir;
    if (dirname(dir) === dir) return undefined;
  }
}

/** Why there is no effort, with the summary of efforts under the root attached. */
function noEffort(what: string, why: string, cwd: string, env: Env): PocketError {
  const root = trackerRoot(cwd, env);
  if (root === undefined) {
    return new PocketError(
      what,
      `${why}, and no tracker root was found`,
      `pocket -e <path> ${what}`,
      EXIT.refused,
    );
  }
  const efforts = summarize(root);
  return new PocketError(what, why, `pocket -e <effort> ${what}`, EXIT.refused, {
    lines: [
      efforts.length > 0 ? `efforts under ${root}:` : `no efforts under ${root}`,
      ...summaryLines(efforts).map((line) => `  ${line}`),
    ],
    data: { root, efforts },
  });
}

/**
 * The effort a command works on: `-e <arg>` as a path from the cwd, then as
 * an effort name under the tracker root (exact only); or else the nearest
 * effort at or above the cwd, which may lie outside the root.
 */
export function currentEffort(
  cwd: string,
  effortFlag: string | undefined,
  what: string,
  env: Env = {},
): string {
  if (effortFlag !== undefined) {
    const dir = resolve(cwd, effortFlag);
    if (isEffort(dir)) return dir;
    const root = trackerRoot(cwd, env);
    const named =
      root === undefined ? undefined : discoverEfforts(root).find((e) => e.name === effortFlag);
    if (named !== undefined) return named.dir;
    throw noEffort(what, `not an effort: ${effortFlag}`, cwd, env);
  }
  const dir = enclosingEffort(cwd);
  if (dir !== undefined) return dir;
  throw noEffort(what, "no effort holds the current directory", cwd, env);
}

/**
 * An effort's name: its path relative to the tracker root, or its full path
 * when it lies outside the root (found by walking up from the cwd).
 */
export function effortName(dir: string, cwd: string, env: Env = {}): string {
  const root = trackerRoot(cwd, env);
  if (root === undefined) return dir;
  const path = relative(root, dir);
  if (path === "" || path.startsWith("..") || isAbsolute(path)) return dir;
  return path.split(sep).join("/");
}
