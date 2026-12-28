---
name: verify
description: Check a RAI change the way a user meets it, in a real Chrome and with real bot replies. Use after changing packages/extension, packages/telegram-bot, or the P0 rules in packages/core, and before saying such a change works.
---

# Verify RAI end to end

Unit tests show that the parts work. This shows that the product does.

## Run

| Changed | Command | What it does |
|---|---|---|
| Extension | `npm run build -w packages/extension && npm run verify:extension` | Loads the build into a throwaway Chrome profile, then pastes, sends and reads a reply on a stand-in chat page |
| Bot | `npm run build && npm run verify:bot` | Sends four messages through the built bot, then searches the disk for message text |
| P0 rules in core | both | The rules are copied into the extension and used by the bot |

Needs Chrome on this machine (`CHROME_PATH` if it is somewhere unusual). No login, no traffic, nothing is sent to Telegram.

## Then

1. New behavior needs its own check in `scripts/verify/`. Break the code once and see the check fail, otherwise it proves nothing.
2. If the change is visible, run with `VERIFY_SHOT=/tmp/rai.png` and look at the picture.
3. Report the PASS and FAIL lines as they are. A failed check is a finding, never a reason to loosen the check.

## What this does not cover

- The real pages of Claude, ChatGPT and Gemini. If they change their markup, these checks stay green. Try the real page by hand before a store release.
- The second scan with the user's own key (P1), strict mode, right-click scan, the popup and the Google grants page.
- The bot's "Check with AI" button, Telegram itself, and whether the running bot has been redeployed.
