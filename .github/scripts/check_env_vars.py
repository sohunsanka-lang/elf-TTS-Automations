#!/usr/bin/env python3
"""Fail a pull request that starts reading an environment variable .env.example does not list.

Only lines the PR adds are checked, so variables that predate this check never fail it.
Test files are skipped (they set fake values), and a line ending in an "env-check: ignore"
comment is skipped too.
Usage: check_env_vars.py <base-sha> <head-sha>
"""

import re
import subprocess
import sys
from pathlib import Path

TEMPLATE = Path(".env.example")

PATTERNS = [
    # JavaScript / TypeScript (Node, Bun, Vite, Deno)
    r"process\.env\.([A-Z][A-Z0-9_]*)",
    r"process\.env\[\s*['\"]([A-Z][A-Z0-9_]*)['\"]\s*\]",
    r"Bun\.env\.([A-Z][A-Z0-9_]*)",
    r"Bun\.env\[\s*['\"]([A-Z][A-Z0-9_]*)['\"]\s*\]",
    r"import\.meta\.env\.([A-Z][A-Z0-9_]*)",
    r"Deno\.env\.get\(\s*['\"]([A-Z][A-Z0-9_]*)['\"]",
    # Python
    r"os\.environ\[\s*['\"]([A-Z][A-Z0-9_]*)['\"]\s*\]",
    r"os\.environ\.get\(\s*['\"]([A-Z][A-Z0-9_]*)['\"]",
    r"os\.getenv\(\s*['\"]([A-Z][A-Z0-9_]*)['\"]",
]
CODE_SUFFIXES = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".py"}

# Set by the runtime, the CI runner or the host, never by a developer's .env.
RUNTIME = {"CI", "HOME", "PATH", "PWD", "USER", "SHELL", "TMPDIR", "TZ", "LANG", "NODE_ENV", "PORT", "DEBUG"}
RUNTIME_PREFIXES = ("GITHUB_", "RUNNER_", "VERCEL", "NEXT_RUNTIME", "npm_", "BUN_", "DENO_", "PYTHON", "PLAYWRIGHT_")
TEST_FILE = re.compile(r"(^|/)(tests?|__tests__)/|\.(test|spec)\.[a-z]+$|(^|/)test_[^/]*\.py$|_test\.py$")


def run(*args: str) -> str:
    return subprocess.run(args, check=True, capture_output=True, text=True).stdout


def documented() -> set[str]:
    names = set()
    for line in TEMPLATE.read_text().splitlines():
        m = re.match(r"\s*#?\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=", line)
        if m:
            names.add(m.group(1))
    return names


def added_reads(base: str, head: str) -> dict[str, list[str]]:
    diff = run("git", "diff", "--unified=0", "--no-color", f"{base}...{head}")
    found: dict[str, list[str]] = {}
    path = None
    for line in diff.splitlines():
        if line.startswith("+++ "):
            target = line[4:]
            path = target[2:] if target.startswith("b/") else None
            continue
        if path is None or not line.startswith("+") or Path(path).suffix not in CODE_SUFFIXES:
            continue
        if TEST_FILE.search(path) or "env-check: ignore" in line:
            continue
        for pattern in PATTERNS:
            for name in re.findall(pattern, line):
                if name in RUNTIME or name.startswith(RUNTIME_PREFIXES):
                    continue
                found.setdefault(name, [])
                if path not in found[name]:
                    found[name].append(path)
    return found


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    if not TEMPLATE.exists():
        print("No .env.example in this repo; nothing to check.")
        return 0
    known = documented()
    missing = {name: files for name, files in added_reads(sys.argv[1], sys.argv[2]).items() if name not in known}
    if not missing:
        print("Every environment variable this PR reads is listed in .env.example.")
        return 0
    print("This PR reads environment variables that .env.example does not list:")
    for name, files in sorted(missing.items()):
        print(f"  {name}  (in {', '.join(files)})")
        for f in files:
            print(f"::error file={f}::{name} is read here but is not listed in .env.example")
    print("Add each one to .env.example with a placeholder value and a comment saying what needs it.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
