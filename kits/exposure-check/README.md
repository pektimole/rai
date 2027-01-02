# RAI exposure check (v0)

Is your own AI setup reachable by people who should not reach it?

One Python file, standard library only. Run it on the machine you want to check (laptop, home server, VPS).

```bash
python3 rai_exposure.py                  # listening services, Docker, MCP configs, scan this folder
python3 rai_exposure.py --scan ~/notes   # scan another folder for tokens in plain text
python3 rai_exposure.py --no-scan --json # only services, machine-readable
```

Exit code 1 if anything is rated HIGH.

## What it checks

| Area | Example finding |
|---|---|
| Listening services | A service bound to every network (0.0.0.0, `*`) instead of 127.0.0.1 |
| Open without login | `GET /` answers 200 on an exposed port |
| Shared folders | `python3 -m http.server` serving a folder to the Wi-Fi |
| Ollama | Model API reachable from other machines |
| MCP and agent servers | An MCP tool server or a self-hosted agent server (e.g. `eve start`) on every network: anyone who reaches it can use its tools. Rated high, because a version number does not prove the fix is in |
| Outdated apps | n8n versions with known 2026 security fixes (small, dated table) |
| Docker | Ports published on all interfaces (on Linux they bypass ufw) |
| MCP configs | Secrets stored as literal values (wallet seed phrases, mnemonics and passphrases rated high), unpinned `npx` / `uvx` packages |
| Files | Tokens in URLs, API keys, plain-HTTP links to public IPs (values masked) |
| Agent files | AGENTS.md, CLAUDE.md, .cursorrules that agents follow automatically |

## What it never does

- Never scans another machine. It only looks at what listens on this one.
- Never sends anything except GET or HEAD, and only to addresses of this machine. Enforced in code (`_request`) and by tests.
- Never writes, moves or deletes files. Never changes settings.
- Never sends data anywhere. No telemetry. Secrets are masked in the output.
- Never applies a fix. Each finding comes with a suggested fix; you decide and you run it.

Why so strict: we built this after scanning our own setup. Our first probe used POST and wrote a file into a public bucket, and one of our own fixes deleted the only copy of a script. A checker is an agent with side effects. This one is not allowed to have any.

## Limits

- It sees the inside view. A firewall or router in front of the machine may block what looks exposed here. For the outside view, test from another network.
- The known-vulnerability table is small and dated. It is a signal, not an audit.
- macOS and Linux. Needs `ss` or `lsof`; Docker checks only if `docker` is installed.

## Tests

```bash
python3 -m unittest discover -s tests
```
