#!/bin/bash
# check.sh — the skills repo gate.
# Fails when any skills/*/SKILL.md has frontmatter that does not parse
# (missing/empty name or description) or a relative link that does not
# resolve on disk. Exit 0 = clean, 1 = violations.
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"

python3 - "$ROOT" <<'EOF'
import glob, os, re, sys

try:
    import yaml
except ImportError:
    print("check: PyYAML missing — run: pip install pyyaml", file=sys.stderr)
    sys.exit(1)

root = sys.argv[1]
fail = False

skills = sorted(glob.glob(os.path.join(root, "skills", "*", "SKILL.md")))
if not skills:
    print("check: no skills/*/SKILL.md found", file=sys.stderr)
    sys.exit(1)

for path in skills:
    rel = os.path.relpath(path, root)

    # Frontmatter must parse and carry name + description.
    text = open(path, encoding="utf-8").read()
    if not text.startswith("---"):
        print(f"FAIL {rel}: missing frontmatter block")
        fail = True
        continue
    try:
        fm = yaml.safe_load(text.split("---", 2)[1])
    except yaml.YAMLError as e:
        print(f"FAIL {rel}: frontmatter does not parse: {e}")
        fail = True
        continue
    if not isinstance(fm, dict):
        print(f"FAIL {rel}: frontmatter is not a mapping")
        fail = True
        continue
    for key in ("name", "description"):
        value = fm.get(key)
        if not isinstance(value, str) or not value.strip():
            print(f"FAIL {rel}: missing or empty '{key}'")
            fail = True

    # Every relative markdown link must resolve on disk.
    base = os.path.dirname(path)
    for m in re.finditer(r"\]\(([^)\s]+)\)", text):
        target = m.group(1)
        if target.startswith(("http://", "https://", "mailto:", "#")):
            continue
        target_path = target.split("#", 1)[0]
        if target_path and not os.path.exists(os.path.join(base, target_path)):
            print(f"FAIL {rel}: broken relative link: {target}")
            fail = True

if fail:
    sys.exit(1)
print("check: clean")
EOF
