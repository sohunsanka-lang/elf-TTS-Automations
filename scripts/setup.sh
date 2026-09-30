#!/bin/sh
# setup.sh: first thing to run after cloning. Plain sh on purpose: every other
# script in this repo is Bun, and a Bun script cannot tell you Bun is missing.
#
#   ./scripts/setup.sh          check Bun, offer to install it, then install engines and hooks
#   ./scripts/setup.sh --check  only report whether Bun is ready (exit 1 if not); installs nothing
#
# Bun comes from https://bun.sh. Nothing is installed without a yes.
set -eu

MIN="1.1.0"
cd "$(dirname "$0")/.."

say() { printf '%s\n' "$*"; }
# 0 when $1 >= $2 (dotted versions)
version_ge() {
  [ "$(printf '%s\n%s\n' "$2" "$1" | sort -t. -k1,1n -k2,2n -k3,3n | head -n1)" = "$2" ]
}

find_bun() {
  if command -v bun >/dev/null 2>&1; then command -v bun; return 0; fi
  # installed by bun.sh but not on this shell's PATH yet
  if [ -x "${BUN_INSTALL:-$HOME/.bun}/bin/bun" ]; then printf '%s\n' "${BUN_INSTALL:-$HOME/.bun}/bin/bun"; return 0; fi
  return 1
}

BUN="$(find_bun || true)"

if [ -z "$BUN" ]; then
  say "Bun is not installed. This repo runs on Bun (https://bun.sh), version $MIN or newer."
  say "Install it with:"
  say ""
  say "    curl -fsSL https://bun.sh/install | bash"
  say ""
  if [ "${1:-}" = "--check" ]; then exit 1; fi
  if [ -t 0 ]; then
    printf 'Run that now? [y/N] '
    read -r answer
  else
    answer="n"
  fi
  case "$answer" in
    y|Y|yes|YES)
      curl -fsSL https://bun.sh/install | bash
      BUN="$(find_bun || true)"
      if [ -z "$BUN" ]; then say "Bun install did not leave a bun binary. Open a new terminal and re-run ./scripts/setup.sh"; exit 1; fi
      say ""
      say "Bun installed at $BUN. Open a new terminal (or: export PATH=\"\$HOME/.bun/bin:\$PATH\") so 'bun' is on your PATH."
      ;;
    *)
      say "Not installed. Run the command above, open a new terminal, then re-run ./scripts/setup.sh"
      exit 1
      ;;
  esac
fi

HAVE="$("$BUN" --version)"
if ! version_ge "$HAVE" "$MIN"; then
  say "Bun $HAVE is too old; this repo needs $MIN or newer. Upgrade with:  bun upgrade"
  exit 1
fi
say "Bun $HAVE ok ($BUN)"
if [ "${1:-}" = "--check" ]; then exit 0; fi

"$BUN" scripts/check-engines.ts --install
git config core.hooksPath .githooks
if [ ! -f .env ]; then
  cp .env.example .env
  say "Created .env from .env.example. Paste the client's Cruva key into CRUVA_API_KEY."
fi
say ""
say "Ready. Next: bun run check"
