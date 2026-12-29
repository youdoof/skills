# Ratchet mechanics

Use the tool's own baseline mechanism so the baseline is machine-checked, not a note in a doc. Confirm flags and rule names against the tool's current docs.

## Baseline mechanism per tool

| Gate | Mechanism |
|---|---|
| ESLint | Bulk suppressions file (`eslint --suppress-all`), or per-directory overrides |
| Biome | Per-path `overrides` in `biome.json` |
| ruff | `per-file-ignores`, each with a comment giving the reason |
| mypy | `[[tool.mypy.overrides]]` per module with strict flags off, shrinking over time |
| pyright | A baseline file (`pyright --writebaseline`), or per-directory config |
| tsc | Strict on globally; a looser `tsconfig` per legacy folder, or `@ts-expect-error` with a reason |
| clippy | `#[allow(...)]` per item with a reason, crate-wide allows only as a last resort |
| Tests | A skip list with a reason per entry |
| Coverage | A threshold in the tool's config or the verify script, set at today's level and raised as coverage grows |

Plain JavaScript has no type gate: propose TypeScript (or `checkJs`) as a new dependency per the tooling protocol.

## Ratchet check

One verify step that compares the working tree to the base branch and fails when:

- a baseline file has more entries than on the base branch, or a new entry appeared
- a gate config (type, lint, format, test, CI) loosened: a rule removed, a strictness flag lowered, an ignore list widened, a threshold lowered

A comment saying "never lower this" is a request; the check is the ratchet. Cover every threshold verify reads, including ones written inline in a Makefile or script.

On the first run, when the base branch has no baseline yet, the check passes and the new file becomes the starting point.

## Suppressions carry a reason

Enable the linter rule that requires a description on suppression comments, e.g. `@typescript-eslint/ban-ts-comment` (allow with description), `eslint-comments/require-description`, ruff `PGH003` and `PGH004`. Skipped tests (`.skip`, `xfail`, `#[ignore]`) carry a reason or a ledger entry.
