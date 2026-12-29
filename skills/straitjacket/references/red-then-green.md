# Red-then-green

A gate that has never gone red is decoration. For each gate: make the break below, run verify, confirm it fails for the right reason (red), revert the break, confirm it passes (green).

| Gate | Break |
|---|---|
| Type check | Assign a string to a number-typed variable |
| Lint | Add an unused variable, or violate a rule the project enforces |
| Tests | Flip one assertion in an existing or smoke test |
| Format | Add bad indentation or spacing |
| Ratchet check | Add one entry to a baseline, lower a threshold, or add a bare suppression comment |
| CI | Push a red change to a throwaway branch and watch the check fail |

Revert every break before the real commit, and read `git diff` to confirm nothing is left behind.

CI blocks a merge only when the host requires the check. That is a branch-protection setting, usually out of reach from files, so name it in the final report: "require status checks to pass" on the main branch.
