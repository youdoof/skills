import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

/** An Effort is any directory holding `issues/`, `map.md` or `spec.md`. */
export function isEffort(dir: string): boolean {
  const issues = join(dir, "issues");
  return (
    (existsSync(issues) && statSync(issues).isDirectory()) ||
    existsSync(join(dir, "map.md")) ||
    existsSync(join(dir, "spec.md"))
  );
}

function isDirectory(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

function readText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

interface GitTop {
  /** The top level of the working copy holding the cwd. */
  top: string;
  /** The main worktree's top level, or undefined when it can't be read. */
  main: string | undefined;
}

/**
 * Find the git working copy holding `cwd` by reading `.git` (a directory, or
 * a file naming the gitdir) and the gitdir's `commondir`. Never spawns git.
 */
function gitTop(cwd: string): GitTop | undefined {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const dotGit = join(dir, ".git");
    if (existsSync(dotGit)) return { top: dir, main: mainWorktree(dir, dotGit) };
    if (dirname(dir) === dir) return undefined;
  }
}

function mainWorktree(top: string, dotGit: string): string | undefined {
  if (isDirectory(dotGit)) return top;
  const pointer = /^gitdir: (.+)$/m.exec(readText(dotGit) ?? "")?.[1]?.trim();
  if (pointer === undefined) return undefined;
  const gitdir = resolve(top, pointer);
  const commondir = readText(join(gitdir, "commondir"))?.trim();
  const common = commondir === undefined ? gitdir : resolve(gitdir, commondir);
  // Only a `.git` directory has a main worktree beside it; anything else
  // (a bare repo, a submodule's gitdir, a dangling pointer) isn't guessed at.
  if (basename(common) !== ".git" || !isDirectory(common)) return undefined;
  return dirname(common);
}

/**
 * The tracker root: `POCKET_ROOT` if set (relative to the git top level, the
 * main worktree's when it can be read); else `.scratch/` at the main
 * worktree's top level; outside a repo (or when the main worktree can't be
 * read) the nearest `.scratch/` above the cwd. Undefined when there is none.
 */
export function trackerRoot(
  cwd: string,
  env: Readonly<Record<string, string | undefined>> = {},
): string | undefined {
  const git = gitTop(cwd);
  const override = env["POCKET_ROOT"];
  if (override !== undefined && override !== "") {
    return resolve(git?.main ?? git?.top ?? cwd, override);
  }
  if (git?.main !== undefined) return join(git.main, ".scratch");
  for (let dir = cwd; ; dir = dirname(dir)) {
    if (isDirectory(join(dir, ".scratch"))) return join(dir, ".scratch");
    if (dirname(dir) === dir) return undefined;
  }
}

/**
 * Every effort under the root, at any depth, never nested: discovery stops
 * at an effort and skips dot-directories, `node_modules` and symlinks.
 */
export function discoverEfforts(root: string): { name: string; dir: string }[] {
  const found: { name: string; dir: string }[] = [];
  const walk = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "node_modules") {
        continue;
      }
      const child = join(dir, entry.name);
      if (isEffort(child)) {
        found.push({ name: relative(root, child).split(sep).join("/"), dir: child });
      } else {
        walk(child);
      }
    }
  };
  walk(root);
  return found;
}
