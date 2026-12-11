---
name: rai-exposure-check
description: Check whether the user's own AI setup (laptop, home server, VPS with Ollama, Open WebUI, n8n, MCP servers) is reachable by others or leaks tokens, using RAI's read-only exposure check. Use when the user asks "is my setup exposed", "check my server", "is my AI safe to run".
---

# RAI exposure check

## Run

1. Run `python3 rai_exposure.py --json` on the machine the user wants checked (add `--scan <folder>` for their notes or project folder; `--no-scan` if they do not want files read).
2. Do not run any other network command against their services. No curl POSTs, no port scans of other hosts, no "quick test" writes. The script is the check.

## Explain

3. Lead with the HIGH findings, in plain language: what is open, who can reach it, what they could do with it.
4. Then MEDIUM, then a one-line summary of LOW/INFO.
5. Never print a secret, even partially beyond what the script already masked.
6. Say what the check cannot see: a firewall or router in front of the machine. Offer to explain how to test from outside.

## Fix

7. For each finding, propose the exact fix (command or config line) and what it might break (who or what still calls that service).
8. Apply nothing yourself unless the user says go for that specific change. One go covers one change.
9. Before any fix that restarts or recreates a service, check that its files and settings survive the restart (mounted files that no longer exist on disk, env vars set only at start). Back up data volumes first.
10. After fixes, run the check again and show before/after.

These are signals, not a verdict. The user decides.
