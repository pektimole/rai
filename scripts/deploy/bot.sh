#!/usr/bin/env bash
# Deploy @RAISecuritybot on its server: build, probe, restart, roll back on any failure.
#   bash scripts/deploy/bot.sh [commit]     default: origin/main
# Runs in the server checkout (~/rai-main). The restart happens only after the
# probe passed on the new build, so a bad build never reaches users.
set -Eeuo pipefail
cd "${RAI_CHECKOUT:-$HOME/rai-main}"
UNIT=rai-telegram-bot
PKGS="p2-agent core telegram-bot"
exec 9>"$HOME/.rai-bot-deploy.lock"
flock -n 9 || { echo "another deploy is running"; exit 1; }

build() {
  npm ci $(for p in $PKGS; do echo --workspace packages/$p; done) --include-workspace-root --no-audit --no-fund >/dev/null 2>&1
  for p in $PKGS; do npm run build --workspace packages/$p >/dev/null; done
  npm run -s check:esm --workspace packages/core
}
ready() { # the bot says "ready" in the journal after this moment
  local since; since=$(date '+%Y-%m-%d %H:%M:%S')
  systemctl --user restart $UNIT
  for _ in $(seq 15); do
    sleep 2
    journalctl --user -u $UNIT --since "$since" --no-pager -o cat | grep -q 'ready as @' && return 0
  done
  return 1
}

[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "checkout has local changes, stopping"; exit 1; }
git fetch -q origin
OLD=$(git rev-parse HEAD)
NEW=$(git rev-parse "${1:-origin/main}^{commit}")
[ "$OLD" != "$NEW" ] || { echo "already on $(git log -1 --format='%h %s')"; exit 0; }
git merge-base --is-ancestor "$NEW" origin/main || { echo "$NEW is not on main, stopping"; exit 1; }

RESTARTED=0
rollback() {
  trap - ERR
  echo "FAILED at line $1, back to ${OLD:0:7}"
  git reset -q --hard "$OLD"
  build && { [ $RESTARTED = 0 ] || ready; } && echo "ROLLED BACK" || echo "ROLLBACK FAILED, look at it now"
  exit 1
}
trap 'rollback $LINENO' ERR

echo "deploy ${OLD:0:7} -> ${NEW:0:7}"
git reset -q --hard "$NEW"
build
node scripts/deploy/bot-probe.mjs
RESTARTED=1
ready
systemctl --user is-active --quiet $UNIT
echo "DEPLOYED $(git log -1 --format='%h %s')"
