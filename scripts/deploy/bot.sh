#!/usr/bin/env bash
# Deploy @RAISecuritybot on its server: build, probe, restart, roll back on any failure.
#   bash scripts/deploy/bot.sh [commit]     default: origin/main
# Runs in the server checkout (~/rai-main). The restart happens only after the
# probe passed on the new build, so a bad build never reaches users.
set -Eeuo pipefail
cd "${RAI_CHECKOUT:-$HOME/rai-main}"
UNIT=rai-telegram-bot
RELAY=rai-ai-relay   # runs from the same checkout, so it moves with the bot if it is on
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

relay() {
  systemctl --user is-active --quiet $RELAY || return 0
  systemctl --user restart $RELAY
  for _ in $(seq 10); do
    sleep 1
    curl -fsS -m 3 "http://127.0.0.1:${RAI_RELAY_PORT:-8787}/health" >/dev/null 2>&1 && { echo "relay ok"; return 0; }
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
RELAY_ON=0; ! systemctl --user is-active --quiet $RELAY || RELAY_ON=1
rollback() {
  trap - ERR
  echo "FAILED at line $1, back to ${OLD:0:7}"
  git reset -q --hard "$OLD"
  # A relay that did not come up is not "active" any more, so start it by name.
  [ $RELAY_ON = 0 ] || [ $RESTARTED = 0 ] || systemctl --user start $RELAY || true
  build && { [ $RESTARTED = 0 ] || { relay && ready; }; } && echo "ROLLED BACK" || echo "ROLLBACK FAILED, look at it now"
  exit 1
}
trap 'rollback $LINENO' ERR

echo "deploy ${OLD:0:7} -> ${NEW:0:7}"
git reset -q --hard "$NEW"
build
node scripts/deploy/bot-probe.mjs
RESTARTED=1
relay
ready
systemctl --user is-active --quiet $UNIT
echo "DEPLOYED $(git log -1 --format='%h %s')"
