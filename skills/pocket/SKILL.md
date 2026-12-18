---
name: pocket
description: "The pocket CLI for the local-markdown issue tracker in .scratch/. Use to install pocket, to set up a repo so the mattpocock/skills tracker verbs run through pocket, or when pocket is missing from PATH."
---

# pocket

pocket reads and writes the local-markdown issue tracker: one atomic, validated command per tracker verb. Commands are in `pocket help`; flags in `pocket <command> --help`.

## Install

1. Install the skill for every repo:

   ```sh
   npx skills add youdoof/skills --skill pocket -g
   ```

2. Once per machine, link the CLI onto your PATH, so a bare `pocket` runs:

   ```sh
   ln -s ~/.agents/skills/pocket/scripts/pocket ~/.local/bin/pocket
   ```

   The link points into the skill folder, so it survives `npx skills update`. Done when `pocket help` prints the cheat sheet (pocket needs Node >= 22.18).

## Set up a repo

Run from the repo's top level. Done when both files are written and `pocket check` has run on each existing effort under `.scratch/`.

1. **Tracker doc.** If `docs/agents/issue-tracker.md` exists, show the user a diff from it to this skill's [`issue-tracker.md`](issue-tracker.md) and copy only once they approve; their file may carry customisations. Otherwise copy it in, creating `docs/agents/`.
2. **Pointer.** In `AGENTS.md`, or `CLAUDE.md` if the repo has no `AGENTS.md`, set the line under `### Issue tracker` (inside `## Agent skills`) to:

   ```markdown
   Local markdown in `.scratch/`, read and written with `pocket`. See `docs/agents/issue-tracker.md`.
   ```

   Add the heading if it is missing.

3. **Existing efforts.** Run `pocket check -e <effort>` on each and handle its findings as the tracker doc says.
