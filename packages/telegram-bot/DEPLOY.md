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

## AI button (optional, off by default)

Off as long as `RAI_AI_CHECK_URL` is not in the bot's `.env`. Before switching it on:

1. The key's OpenRouter account has EU in-region routing (Business plan). The bot tells people the model runs in the EU: without it the relay gets 403 and every AI check fails. Do not point the relay at the normal endpoint to get around that: people would be told something untrue.
2. The relay runs next to the bot: `node packages/core/dist/explain-relay.js` as its own user service, `OPENROUTER_API_KEY` in its own env file, not in the bot's.
3. Model and wording match. The relay pins DeepSeek V4.1 Flash at Doubleword in the EU, and the bot's text (`AI_COPY`) says so. Whoever changes `RAI_CLOUD_MODEL` or `RAI_CLOUD_PROVIDER` changes the text too. Not Mistral 5 Flash: it is a preview model, Mistral may train on what it gets.
4. The website's privacy page names the AI check, Doubleword and OpenRouter.
5. The OpenRouter key has its own hard spending limit. The relay's limits (500 a day, 100 an hour, kept over a restart in `~/.rai/relay-count.json`) and the bot's (10 answers and 20 tries per chat and day, one at a time) come before it, the key limit is the last stop. `RAI_ALERT_WEBHOOK` in the relay's env file sends one line at 50% and one at 100% of the day.
6. `RAI_AI_CHECK_URL=http://127.0.0.1:8787` in the bot's `.env`, restart, test with an invented message.

Off again: remove the line, restart.

The bot never logs message text or who sent it. `~/.rai/telegram-stats.json` holds counts only. Core's scan log, `~/.rai/scan-log/rai-scans.jsonl`, gets one line per check: time, scan id, and the core scanner's own result and matched rules. Scam signals found only by the bot are not in it, so such a check can appear there as clean.
