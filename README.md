# skills

Agent skills, installable with [npx skills](https://github.com/vercel-labs/skills):

```sh
npx skills add <owner>/skills --skill straitjacket -g
```

## skills/straitjacket

Fit a codebase with a straitjacket: hard gates (strict type check, lint, tests, format check, one-command verify, CI) wired so broken code cannot land. Supports greenfield scaffolding, retrofitting existing repos, and mid-feature tightening, with a one-way ratchet across repeated invocations.
