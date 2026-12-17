#!/bin/zsh
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
 source "$HOME/.nvm/nvm.sh"
fi
if ! command -v node >/dev/null; then
 echo "Install Node.js 22 or newer from https://nodejs.org and reopen Stride."
 exit 1
fi
if ! command -v pnpm >/dev/null || [[ ! -x node_modules/.bin/tsc ]]; then
 echo "Install pnpm and run pnpm install --frozen-lockfile in Stride first."
 exit 1
fi
if curl -sf http://127.0.0.1:4380/status | grep -q '"connected"'; then
 open http://127.0.0.1:4380
else
 pnpm build && node dist/server/index.js --open
fi
