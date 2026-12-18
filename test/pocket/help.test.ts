import assert from "node:assert/strict";
import { test } from "node:test";
import { pocket } from "./harness.ts";

const CHEAT_SHEET = `pocket: local-markdown ticket tracker. Works on the effort holding the cwd, or -e <effort>.

Core:
  pocket frontier [--mine]                  takeable tickets; --mine lists your claims
  pocket show <N>                           status line, then the ticket file
  pocket claim <N> [--take-over]            claim before you start a ticket
  pocket resolve <N> --gist "<line>"        answer on stdin or --answer-file; closes it
  pocket close <N> <reason> -m "<line>"     wontfix | out-of-scope | superseded <M> | moved <target>
  pocket comment <N> -m "<text>"            append a comment (or text on stdin)
More:
  pocket list [effort] [--open] [--state a,b]    pocket new "<title>"    pocket set <N>
  pocket release <N> [--take-over]    pocket reopen <N>    pocket check [effort...] [--fix]
Global flags: -e <effort>  --json  --as <name>
Exit codes: 0 ok, 1 refused, 2 usage, 3 lock busy
Full usage: pocket <command> --help
`;

void test("pocket help prints the cheat sheet with the six core commands first", async () => {
  const result = await pocket(["help"]);
  assert.deepEqual(result, { stdout: CHEAT_SHEET, stderr: "", code: 0 });
});

void test("the cheat sheet is about 15 lines and names every command", async () => {
  const { stdout } = await pocket(["help"]);
  assert.equal(stdout.trimEnd().split("\n").length, 15);
  const named = new Set([...stdout.matchAll(/pocket ([a-z]+)/g)].map((m) => m[1]));
  for (const name of [
    "frontier",
    "show",
    "claim",
    "resolve",
    "close",
    "comment",
    "list",
    "new",
    "set",
    "release",
    "reopen",
    "check",
  ]) {
    assert.ok(named.has(name), `cheat sheet names ${name}`);
    const usage = await pocket([name, "--help"]);
    assert.equal(usage.code, 0, `pocket ${name} --help runs`);
  }
});

const HELP_USAGE = `usage: pocket help [command]

Print the cheat sheet, or the full usage of one command
(the same as pocket <command> --help).
`;

void test("bare pocket prints the cheat sheet", async () => {
  const result = await pocket([]);
  assert.deepEqual(result, { stdout: CHEAT_SHEET, stderr: "", code: 0 });
});

void test("pocket <cmd> --help prints that command's full usage", async () => {
  const result = await pocket(["help", "--help"]);
  assert.deepEqual(result, { stdout: HELP_USAGE, stderr: "", code: 0 });
});

void test("pocket help <cmd> is the same as pocket <cmd> --help", async () => {
  const result = await pocket(["help", "help"]);
  assert.deepEqual(result, { stdout: HELP_USAGE, stderr: "", code: 0 });
});

void test("pocket help <unknown> is a usage error", async () => {
  const result = await pocket(["help", "frobnicate"]);
  assert.deepEqual(result, {
    stdout: "",
    stderr: "pocket: frobnicate: unknown command\ntry: pocket help\n",
    code: 2,
  });
});

void test("pocket help --json wraps the cheat sheet in the envelope", async () => {
  const result = await pocket(["help", "--json"]);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "help",
    ok: true,
    warnings: [],
    text: CHEAT_SHEET,
  });
});
