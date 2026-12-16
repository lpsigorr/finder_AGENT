#!/bin/bash
# Double-click this file to open Finder. The first time it installs what it needs (2 to 5 minutes).
cd "$(dirname "$0")" || exit 1
fail() { echo; echo "  $1"; echo; read -r -p "  Press Enter to close this window. " _; exit 1; }
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
good() { command -v node >/dev/null 2>&1 && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' >/dev/null 2>&1; }
if ! good; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [ -s "$NVM_DIR/nvm.sh" ]; then
    . "$NVM_DIR/nvm.sh" --no-use
    for v in 24 22 26 25; do nvm use "$v" >/dev/null 2>&1 && good && break; done
    if ! good; then echo "  Installing Node 22 with nvm"; nvm install 22 && nvm use 22 >/dev/null; fi
  fi
fi
good || fail "Finder needs Node 22.13 or newer. Install the LTS version from https://nodejs.org and double-click this file again."
stamp="node_modules/.finder-ready"; want="$(cat package.json | cksum) $(node -p 'process.version + process.arch')"
if [ ! -f "$stamp" ] || [ "$(cat "$stamp")" != "$want" ]; then
  echo "  First start: installing. This takes 2 to 5 minutes and only happens once."
  npm install --no-fund --no-audit || fail "The installation stopped. Check your internet connection and try again."
  if npx playwright install chromium; then
    printf '%s' "$want" > "$stamp"
  else
    echo "  The hidden browser could not be downloaded. Finder tries again at the next start, and uses Google Chrome until then if you have it."
  fi
fi
node --disable-warning=ExperimentalWarning src/cli.js app || fail "Finder stopped with the message above."
