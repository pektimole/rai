# Your AI's memory is a database someone else can open

Busted Library · your agent · layer L0 · last checked 28 Dec 2026 · RAI (https://withrai.xyz/busted/your-ais-memory-is-a-database-someone-else-can-open)

Some AI agents and apps keep what you tell them in an outside memory service. One of them, Mem0, says an attacker used an internal secret to get into 721 customer accounts between 6 and 8 December 2026. In a small number of them, stored memories were read. In two, memories were deleted. Mem0 contained it on 9 December.

## What it looks like

A sign-in link for your memory account arrives by email. You never asked for it.

## Signals

1. a sign-in email you did not ask for (Mem0 says this alone does not mean your account was opened)
2. API keys, members or settings in your account that you did not create
3. memories that changed or disappeared

## What to do

1. **Keep secrets out of AI memory.** No passwords, API keys or tokens in anything an AI remembers for you. Whoever gets in can read them.
2. **Mem0 customer? New keys first.** In Mem0's order: create new API keys, update your apps, then revoke the old ones. Also rotate model provider keys stored in Mem0.
3. **Look for changes.** Check keys, members, project and model settings for anything you do not recognise.

## Why it works

A memory makes an AI more useful, and it collects what matters to you in one place. Mem0 thinks the attacker was after API keys and other secrets people had left in there.

## Sources

- [Mem0: postmortem of the December 2026 security incident](https://mem0.ai/blog/postmortem-december-2026-security-incident)

More patterns: https://withrai.xyz/busted . RAI shows signals, not verdicts, and keeps nothing about you.
