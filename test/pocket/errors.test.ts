import assert from "node:assert/strict";
import { test } from "node:test";
import { pocket } from "./harness.ts";

void test("an unknown command is a usage error naming the next command to try", async () => {
  const result = await pocket(["frobnicate"]);
  assert.deepEqual(result, {
    stdout: "",
    stderr: "pocket: frobnicate: unknown command\ntry: pocket help\n",
    code: 2,
  });
});

void test("an unknown flag is a usage error pointing at the command's usage", async () => {
  const result = await pocket(["help", "--bogus"]);
  assert.deepEqual(result, {
    stdout: "",
    stderr: "pocket: help: unknown flag --bogus\ntry: pocket help --help\n",
    code: 2,
  });
});

void test("a missing flag value is a usage error", async () => {
  const result = await pocket(["help", "-e"]);
  assert.deepEqual(result, {
    stdout: "",
    stderr: "pocket: help: --effort needs a value\ntry: pocket help --help\n",
    code: 2,
  });
});

void test("too many arguments is a usage error", async () => {
  const result = await pocket(["help", "help", "extra"]);
  assert.deepEqual(result, {
    stdout: "",
    stderr: "pocket: help: wrong number of arguments\ntry: pocket help --help\n",
    code: 2,
  });
});

void test("--json reports an error in the envelope as well as on stderr", async () => {
  const result = await pocket(["frobnicate", "--json"]);
  assert.equal(result.code, 2);
  assert.equal(result.stderr, "pocket: frobnicate: unknown command\ntry: pocket help\n");
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "frobnicate",
    ok: false,
    warnings: [],
    error: { what: "frobnicate", why: "unknown command", try: "pocket help", exit: 2 },
  });
});
