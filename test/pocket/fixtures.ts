import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import type { TestContext } from "node:test";

/**
 * Build a throwaway directory tree from inline strings: keys are paths
 * relative to the returned root, values are file contents. Removed when the
 * test ends.
 */
export function tree(t: TestContext, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "pocket-test-"));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
  });
  for (const [path, text] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return root;
}

export interface TicketFields {
  title: string;
  type?: string;
  role?: string;
  status?: string;
  supersededBy?: string;
  movedTo?: string;
  blockedBy?: string;
  claim?: string;
  created?: string;
  closed?: string;
  body?: string;
  /** Put the header on the line right after the title, with no blank line. */
  tight?: boolean;
}

/**
 * A canonical ticket file: `# title`, one blank line, the header in fixed key
 * order, a body. `tight` drops the blank line under the title.
 */
export function ticket(fields: TicketFields): string {
  const lines = fields.tight === true ? [`# ${fields.title}`] : [`# ${fields.title}`, ""];
  const header: [string, string | undefined][] = [
    ["Type", fields.type],
    ["Role", fields.role],
    ["Status", fields.status ?? "open"],
    ["Superseded by", fields.supersededBy],
    ["Moved to", fields.movedTo],
    ["Blocked by", fields.blockedBy ?? "none"],
    ["Claim", fields.claim],
    ["Created", fields.created ?? "2026-12-01"],
    [
      "Closed",
      fields.closed ??
        (fields.status !== undefined && fields.status !== "open" ? "2026-12-10" : undefined),
    ],
  ];
  for (const [key, value] of header) {
    if (value !== undefined) lines.push(`${key}: ${value}`);
  }
  lines.push("", fields.body ?? "## What to build\n\nSomething.\n");
  return lines.join("\n");
}

/**
 * A digest of every file under `root` (paths and bytes), to prove a command
 * left the tree byte-identical.
 */
export function treeDigest(root: string): string {
  const hash = createHash("sha256");
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const full = join(dir, entry.name);
      hash.update(`${relative(root, full)}\0`);
      if (entry.isDirectory()) walk(full);
      else hash.update(readFileSync(full));
    }
  };
  walk(root);
  return hash.digest("hex");
}
