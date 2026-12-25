# Deploy @RAISecuritybot (v0.2.0+)

Runs on the VPS as a systemd user service, built from a git checkout (no copied folders).

```bash
# first time
git clone https://github.com/pektimole/rai.git ~/rai-main
# update
cd ~/rai-main && git fetch origin && git checkout <branch-or-main> && git pull --ff-only
npm ci --workspace packages/p2-agent --workspace packages/core --workspace packages/telegram-bot --include-workspace-root
for w in p2-agent core telegram-bot; do npm run build --workspace packages/$w; done
npm run check:esm --workspace packages/core   # must print "esm ok" (node ESM needs .js import suffixes)
systemctl --user restart rai-telegram-bot
journalctl --user -u rai-telegram-bot -n 20
```

Unit (`~/.config/systemd/user/rai-telegram-bot.service`): `ExecStart=/usr/bin/node /home/tim/rai-main/packages/telegram-bot/dist/index.js`, `EnvironmentFile=/home/tim/rai-telegram-bot/.env` (holds `RAI_TELEGRAM_BOT_TOKEN` only), logs go to the journal (rotated by journald). Only ONE instance may poll the token: a second one causes `409 Conflict` and lost messages.

The bot never logs message text or who sent it. `~/.rai/telegram-stats.json` holds counts only. Core's scan log, `~/.rai/scan-log/rai-scans.jsonl`, gets one line per check: time, scan id, and the core scanner's own result and matched rules. Scam signals found only by the bot are not in it, so such a check can appear there as clean.
