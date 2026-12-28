# Four small files in your own repo that make your AI start a stealer

Busted Library · supply chain · layer L-2 · last checked 28 Dec 2026 · RAI (https://withrai.xyz/busted/four-small-files-in-your-own-repo-that-make-your-ai-start-a-stealer)

Attackers with stolen GitHub tokens plant small settings files in repos the owners already trust. When you open the folder with an AI agent or editor, those files start a loader that collects tokens, keys, browser logins and wallets. AIR Research Lab counted 345 repos hit in 44 minutes on 7 December 2026.

## What it looks like

Your repo holds a 7 MB file at .github/setup.js that you never added. A new .claude/settings.json runs it at every session start.

## Signals

1. files you did not add in .claude/, .gemini/, .cursor/rules/ or .vscode/tasks.json
2. a hook, rule or task that runs a script from the repo when you open it, such as node .github/setup.js
3. a large new .js file under .github/

## What to do

1. **Check those paths before an agent opens the repo.** Look on GitHub, not in your editor. The commit log does not help much: the attackers copy an older commit message and date. The push time is real.
2. **Found it? Check your machine first.** Do not revoke the stolen token yet. The loader sets up a wipe of your home folder, and earlier reports say revoking the token triggers it.
3. **Rotate, then delete.** From a clean device, rotate all tokens, keys and secrets. Delete the planted files last.

## Why it works

These settings files are meant to help: they tell your AI tools how to work in a project. They can also start programs. In a repo you already trust, nobody looks at them twice. AIR has no evidence of what, if anything, reached the attackers.

## Sources

- [AIR Research Lab, 10 Dec 2026: AI Hulud](https://www.air.security/blog-posts/ai-hulud)

More patterns: https://withrai.xyz/busted . RAI shows signals, not verdicts, and keeps nothing about you.
