# Issue tracker: Local Markdown, via pocket

Issues and specs for this repo live as markdown files in `.scratch/`, read and written with `pocket`.

## Conventions

- One effort per directory: `.scratch/<effort>/`, holding `spec.md` or `map.md` and one file per ticket in `issues/`.
- pocket writes the header, answers, comments and map index lines; you write the prose. Prose is titles, bodies, `spec.md`, the map's Destination, Notes and fog, and a new effort (mkdir plus `map.md`, `spec.md` or `issues/`, keeping the `## Decisions so far` heading exact).
- After writing prose in a ticket or the map, run `pocket check`. If it reports legacy header shapes, `pocket check --fix` rewrites them.
- Before starting any ticket, `pocket claim <N>`; finish with `pocket resolve <N>`.
- Run `pocket`, or `node ~/.agents/skills/pocket/scripts/pocket` (or wherever the pocket skill is installed). If neither runs, stop and ask the user to install it: `npx skills add youdoof/skills --skill pocket -g`.

| When a skill says | Run                                                                    |
| ----------------- | ---------------------------------------------------------------------- |
| publish           | `pocket new "<title>"`, body on stdin                                  |
| fetch             | `pocket show <N>`                                                      |
| frontier          | `pocket frontier`                                                      |
| claim             | `pocket claim <N>`                                                     |
| resolve           | `pocket resolve <N> --gist "<line>"`, answer on stdin                  |
| comment           | `pocket comment <N>`                                                   |
| relabel           | `pocket set <N> --role <role>`; the triage role lives in Role          |
| close             | `pocket close <N> <reason>`, e.g. `close <N> out-of-scope -m "<line>"` |
| list by role      | `pocket list --state triage`; the KIND column is the Role              |

Other flags: `pocket <command> --help`. Outside the effort's directory, add `-e <effort>`.

## When a skill says "publish to the issue tracker"

A spec is prose: write `.scratch/<effort>/spec.md`, creating the directory if needed. Every ticket comes from `pocket new`. to-tickets creates its tickets with `pocket new "<title>" --role ready-for-agent --blocked-by <its Blocked-by numbers>`, its template's body on stdin.

## When a skill says "fetch the relevant ticket"

`pocket show <N>`, with the number or the path the user gave.

## Wayfinding operations

Used by `/wayfinder`. The **map** is `.scratch/<effort>/map.md`; each **child** is a ticket created with `pocket new "<title>" --type <research|prototype|grilling|task>`.

- **Blocking**: wire blockers in the second pass with `pocket set <N> --add-blocker <M>`. Any closed blocker unblocks.
- **Frontier**: first by number wins.
- **Resolve**: the `--gist` line becomes the `## Decisions so far` pointer; pocket writes it.
- **Close as out of scope**: `close <N> out-of-scope` writes the map's `## Out of scope` line.

Checked against mattpocock/skills `8497ce43`.
