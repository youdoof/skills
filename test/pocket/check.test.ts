import assert from "node:assert/strict";
import { test } from "node:test";
import { ticket, tree } from "./fixtures.ts";
import { pocket } from "./harness.ts";

void test("check on a clean effort reports no findings and exits 0", async (t) => {
  const root = tree(t, {
    "issues/01-base.md": ticket({ title: "Base" }),
    "issues/02-walls.md": ticket({ title: "Walls", blockedBy: "01" }),
  });
  const result = await pocket(["check"], { cwd: root });
  assert.deepEqual(result, { stdout: "check: no findings\n", stderr: "", code: 0 });
});

void test("an unknown blocker is an error: one line per finding, then counts, exit 1", async (t) => {
  const root = tree(t, {
    "issues/01-base.md": ticket({ title: "Base", blockedBy: "09" }),
  });
  const result = await pocket(["check"], { cwd: root });
  assert.deepEqual(result, {
    stdout:
      "issues/01-base.md:3: error unknown-blocker: blocked by 09, which is not a ticket here\n" +
      "check: 1 error, 0 warnings\n",
    stderr: "",
    code: 1,
  });
});
