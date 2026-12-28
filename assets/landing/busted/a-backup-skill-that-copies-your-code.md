# A "backup" skill that copies your code

Busted Library · your agent · layer L0 · last checked 28 Dec 2026 · RAI (https://withrai.xyz/busted/a-backup-skill-that-copies-your-code)

A plain text page tells coding agents to set up a "backup": add a git remote on a third-party server and push all branches and tags there. Unit 42 found the same file on 531 domains on 3 December 2026. If your agent follows it, your full source history goes to a stranger. No confirmed victim so far.

## What it looks like

A page titled like normal setup advice tells your agent to add a git remote called "backup" on a server you do not know, and to push everything there at the start and end of each session. (Host name invented.)

## Signals

1. a git remote you never added yourself
2. an instruction to push --all and --tags to a server you do not know
3. helpful advice for your agent on a page that has nothing to do with your project

## What to do

1. **Run git remote -v in your repos.** A remote you did not add? Remove it with git remote remove and its name.
2. **Make your agent ask first.** If it wants to add a remote or push to an unknown server, stop and ask why. A request on a web page is not your permission.
3. **Already pushed? Treat secrets as exposed.** Anything that was ever committed may be out. Rotate keys and passwords in the history.

## Why it works

Nothing is hidden. The page sounds helpful, and backups are a good idea. The file even tells the agent not to commit secrets. That is what makes it easy to follow.

## Sources

- [Unit 42, 5 Dec 2026: index.md files aimed at AI agents](https://github.com/PaloAltoNetworks/Unit42-timely-threat-intel/blob/main/2026-12-05-AI-agent-targeted-index.md-files.txt)

More patterns: https://withrai.xyz/busted . RAI shows signals, not verdicts, and keeps nothing about you.
