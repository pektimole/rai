# Install lines that point at names anyone can claim

Busted Library · supply chain · layer L-2 · last checked 28 Dec 2026 · RAI (https://withrai.xyz/busted/install-lines-that-point-at-names-anyone-can-claim)

AI skills, plugins and MCP configs often tell your agent to run a line like "npx some-package". Sometimes nobody owns that name yet. In December 2026, AIR Security found 784 such npm names registered by someone other than the add-on's author, with nearly 1,700 add-ons affected. It found no harmful code in the current versions.

## What it looks like

An MCP config tells your agent to run "npx some-package" without a version. On npm, the publisher is not the author of the add-on, and the package is two days old. (Example, invented.)

## Signals

1. the package publisher is not the author of the add-on
2. the package is brand new or has no repository link
3. the add-on runs the line without a pinned version

## What to do

1. **List the install lines.** Open the skill or MCP config and look for every npx, npm install, pip install and uvx line.
2. **Look each name up.** Does it exist on its registry, who publishes it, and since when?
3. **No match? Fix the line.** Point it to the package the author meant, pin a version, or remove it. Check again later: a free name can be taken tomorrow.

## Why it works

The add-on does not change, but the thing it installs gets a new owner. 760 of the 784 names went to one account in under two days. AIR says it belongs to a security firm and the packages are empty placeholders. The other 24 went to three anonymous accounts.

## Sources

- [AIR Security, 15 Dec 2026: Finders Keepers](https://www.air.security/blog-posts/finders-keepers)

More patterns: https://withrai.xyz/busted . RAI shows signals, not verdicts, and keeps nothing about you.
