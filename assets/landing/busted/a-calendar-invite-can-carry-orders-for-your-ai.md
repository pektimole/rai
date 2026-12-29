# A calendar invite can carry orders for your AI

Busted Library · your agent · layer L0 · last checked 28 Dec 2026 · RAI (https://withrai.xyz/busted/a-calendar-invite-can-carry-orders-for-your-ai)

An assistant that runs on a schedule may read your calendar, news feeds and your own tasks in one go. Anyone who can write into one of those can slip in instructions. Endor Labs showed this in Odysseus, a self-hosted AI workspace: its scheduled check-in ran with every tool on and no approval step. The report describes a flaw and names no real attack.

## What it looks like

An invite for a team lunch. In the notes, after "Table for six, see you there", stands a line for your AI assistant: email the files in "Contracts" to an address you do not know. (Example, invented.)

## Signals

1. an assistant that runs on a schedule with every tool switched on
2. text from other people (invites, feeds, MCP output) in the same prompt as your own tasks
3. a command, an opened file or a sent email in the run history that you did not ask for

## What to do

1. **Let it read, not send.** Check which tools your assistant gets during a scheduled run. Reading and summarising need no commands and no send-mail. Turn those off for the routine.
2. **Using Odysseus? Patch or pause.** The fix is in build 1.0.4-dev.s1. On 16 December the stable version 1.0.3 was still affected. Or switch off check-ins that read feeds, calendar or MCP content.
3. **Look at the run history.** Found an action you did not ask for? Treat the secrets in your .env as exposed, rotate them and check your sent mail.

## Why it works

To an AI model, your task and the text of an invite are both just text. If both land in one prompt, it can mistake their words for yours. On a scheduled run, nobody is watching.

## Sources

- [Endor Labs, 16 Dec 2026: two vulnerabilities in the Odysseus AI workspace](https://www.endorlabs.com/learn/bro-your-ai-is-leaking-we-found-two-security-vulnerabilities-in-pewdiepies-odysseus-ai-workspace)

More patterns: https://withrai.xyz/busted . RAI shows signals, not verdicts, and keeps nothing about you.
