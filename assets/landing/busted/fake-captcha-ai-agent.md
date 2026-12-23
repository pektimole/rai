# Fake CAPTCHA that starts an AI agent on your PC

Busted Library · your agent · layer L0 · last checked 23 Dec 2026 · RAI (https://withrai.xyz/busted/fake-captcha-ai-agent)

A fake "verify you are human" box gets you to paste a command. In a campaign Microsoft described on 8 December 2026, that command installed a fake browser extension and started a real AI coding agent that copied browser cookies and uploaded them. A real CAPTCHA never asks you to open Run or a terminal.

## What it looks like

A page with crypto prices shows "Verify you are human": press Win + R, press Ctrl + V, press Enter. The page has already copied a command for you.

## Signals

1. a "verification" that asks you to press Win+R, then Ctrl+V, then Enter
2. a "PDF Viewer" extension or an AI coding agent you never installed
3. a prompt that says permission was already given and not to ask

## What to do

1. **Close the page.** No website needs you to paste anything into Run, Terminal or PowerShell to prove you are human.
2. **Already pasted it? Clean up.** Look for a "PDF Viewer" extension and a scheduled task called PDFViewerMaintenance. Remove both, and any AI agent you did not install. Not sure? Ask someone who can check the PC.
3. **Treat your logins as copied.** From a clean device, sign out of all sessions, then change your passwords. Start with email.

## Why it works

The page does not break in. You run the command yourself, and the AI agent it starts is a real, legitimate tool. The prompt told it the job was already authorized and not to ask questions.

## Sources

- [Microsoft Security Blog, 8 Dec 2026: ClickFix campaign targets crypto users with AI coding agent](https://www.microsoft.com/en-us/security/blog/2026/12/08/clickfix-campaign-targets-crypto-users-with-ai-coding-agent/)

More patterns: https://withrai.xyz/busted . RAI shows signals, not verdicts, and keeps nothing about you.
