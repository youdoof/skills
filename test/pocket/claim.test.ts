import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree } from "./fixtures.ts";
import { pocket } from "./harness.ts";

const SESSION_ENV = { CLAUDE_CODE_SESSION_ID: "a1b2c3d4-5e6f-7a8b-9c0d-ffffffffffff" };

void test("claim marks an unclaimed ticket with the Holder and a minute timestamp", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      role: "ready-for-agent",
      body: "## What to build\n\nTurn the soil.\n",
    }),
  });
  const result = await pocket(["claim", "1"], {
    cwd: root,
    env: SESSION_ENV,
    gitName: "Pat Doe",
    now: new Date("2026-12-18T12:34:56Z"),
  });
  assert.deepEqual(result, {
    stdout: "claimed 01 (Pat Doe [a1b2c3d4])\n",
    stderr: "",
    code: 0,
  });
  assert.equal(
    readFileSync(join(root, "issues/01-dig-beds.md"), "utf8"),
    "# Dig the beds\n" +
      "Role: ready-for-agent\n" +
      "Status: open\n" +
      "Blocked by: none\n" +
      "Claim: Pat Doe [a1b2c3d4] 2026-12-18T12:34Z\n" +
      "Created: 2026-12-01\n" +
      "\n" +
      "## What to build\n\nTurn the soil.\n",
  );
});
