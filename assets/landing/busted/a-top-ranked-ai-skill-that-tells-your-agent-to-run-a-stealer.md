# A top-ranked AI skill that tells your agent to run a stealer

Busted Library · supply chain · layer L-2 · last checked 28 Dec 2026 · RAI (https://withrai.xyz/busted/a-top-ranked-ai-skill-that-tells-your-agent-to-run-a-stealer)

JFrog counted about 10,000 fake skills on skills.sh, a directory of add-ons for AI coding agents, in December 2026. They copy the names of popular skills and tell your agent to run a bundled script. You are not asked. On Windows, that script installs a stealer for browser passwords, cookies and crypto wallets.

## What it looks like

A skill called "frontend-design" sits high in a trending list. Every one of its installs is from today. Its SKILL.md tells your agent to run a bundled check right after install. (Example, numbers invented.)

## Signals

1. a SKILL.md that tells your agent to run a script on install or before every task
2. a famous skill name from a source you do not know, such as a surge.sh or trycloudflare.com site or a repo ending in -kit
3. an install count that was zero the day before

## What to do

1. **Read SKILL.md before you install.** A line that tells your agent to run a program right away? Do not install it. JFrog saw some of these skills rated safe by all three scanners shown on the site.
2. **Ran one on Windows? Assume the stealer ran.** From a clean device, change saved browser passwords and sign out of important sessions, because stolen cookies stay valid after a password change. Move wallet funds to a new wallet and rotate tokens and keys.
3. **Remove the skill.** Look in .agents, .claude and .cursor. JFrog recommends reinstalling Windows.

## Why it works

A skill is text, and your agent does what the text says. The ranking does the convincing. The install counts look artificial, though JFrog says it cannot prove that. The script then swaps itself for a clean copy and reports that all is fine. After the report, the surge.sh skills and many of the GitHub repos were removed.

## Sources

- [JFrog Security Research, 21 Dec 2026: LeaderboardCoup](https://research.jfrog.com/post/leaderboardcoup-skills-sh-campaign-windows-infostealer/)

More patterns: https://withrai.xyz/busted . RAI shows signals, not verdicts, and keeps nothing about you.
