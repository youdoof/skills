import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree } from "./fixtures.ts";
import { pocket } from "./harness.ts";

const BODY = "\n## What to build\n\nSomething.\n";

void test("the header may sit directly under the title or after one blank line, with no warning", async (t) => {
  const root = tree(t, {
    "issues/01-tight.md": `# Tight\nStatus: open\nBlocked by: none\n${BODY}`,
    "issues/02-spaced.md": `# Spaced\n\nRole: ready-for-agent\nStatus: open\nBlocked by: none\n${BODY}`,
  });
  const result = await pocket(["frontier"], { cwd: root });
  assert.deepEqual(result, {
    stdout: "01  -                Tight\n02  ready-for-agent  Spaced\n",
    stderr: "",
    code: 0,
  });
});

void test("two blank lines or any text between the title and the header is unparseable", async (t) => {
  const root = tree(t, {
    "issues/01-two-gaps.md": `# Two gaps\n\n\nStatus: open\nBlocked by: none\n${BODY}`,
    "issues/02-prose.md": `# Prose\nSome words.\n\nStatus: open\nBlocked by: none\n${BODY}`,
    "issues/03-spaced-prose.md": `# Spaced prose\n\nSome words.\nStatus: open\nBlocked by: none\n${BODY}`,
  });
  const result = await pocket(["list"], { cwd: root });
  assert.equal(
    result.stderr,
    'warning: issues/01-two-gaps.md: unparseable: line 3: expected the header after "# <title>"\n' +
      'warning: issues/02-prose.md: unparseable: line 2: expected "Key: value"\n' +
      'warning: issues/03-spaced-prose.md: unparseable: line 3: expected "Key: value"\n',
  );
});

void test("a write keeps whichever header position the ticket had", async (t) => {
  const root = tree(t, {
    "issues/01-tight.md": ticket({ title: "Tight", tight: true }),
    "issues/02-spaced.md": ticket({ title: "Spaced" }),
  });
  for (const n of ["1", "2"]) {
    const result = await pocket(["claim", n, "--as", "bot-7"], { cwd: root, gitName: "Pat Doe" });
    assert.equal(result.code, 0, result.stderr);
  }
  const claim = "Claim: Pat Doe [bot-7] 2026-12-18T12:00Z\n";
  assert.equal(
    readFileSync(join(root, "issues/01-tight.md"), "utf8"),
    `# Tight\nStatus: open\nBlocked by: none\n${claim}Created: 2026-12-01\n${BODY}`,
  );
  assert.equal(
    readFileSync(join(root, "issues/02-spaced.md"), "utf8"),
    `# Spaced\n\nStatus: open\nBlocked by: none\n${claim}Created: 2026-12-01\n${BODY}`,
  );
});
