import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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
}

/** A canonical ticket file: `# title`, the header in fixed key order, a body. */
export function ticket(fields: TicketFields): string {
  const lines = [`# ${fields.title}`];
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
