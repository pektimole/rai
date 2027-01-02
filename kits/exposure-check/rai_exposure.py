#!/usr/bin/env python3
"""RAI exposure check v0: is your own AI setup reachable by others?

Read-only and local-only by construction:
  - Looks at what listens on THIS machine (ss / lsof / docker ps), never scans other hosts.
  - Talks HTTP only to addresses that belong to this machine, and only with GET or HEAD.
  - Reads config files and text files under the paths you pass; never writes, never moves.
  - Sends nothing anywhere. No telemetry. Secrets are masked in every output.

It reports findings and suggests fixes. It never applies a fix: you decide, you run it.

Usage:
  python3 rai_exposure.py                 # listeners, docker, MCP configs, scan current dir
  python3 rai_exposure.py --scan ~/notes  # scan a different folder for tokens in plain text
  python3 rai_exposure.py --no-scan       # skip the file scan
  python3 rai_exposure.py --json          # machine-readable output

Exit code: 1 if any HIGH finding, else 0.
Python 3.8+, standard library only.
"""
from __future__ import annotations

import argparse
import http.client
import ipaddress
import json
import os
import re
import shutil
import socket
import subprocess
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path

VERSION = "0.2.0"
KNOWN_CVE_TABLE_DATE = "2026-12-10"

# ---------------------------------------------------------------------------
# Read-only guard. The only network function in this file. Do not add others.
# ---------------------------------------------------------------------------
ALLOWED_METHODS = frozenset({"GET", "HEAD"})
LOCAL_HOSTS: set[str] = {"127.0.0.1", "::1", "localhost"}


class GuardError(RuntimeError):
    pass


def _request(method: str, host: str, port: int, path: str = "/", timeout: float = 2.0):
    """GET/HEAD to an address of this machine. Anything else raises GuardError."""
    if method not in ALLOWED_METHODS:
        raise GuardError(f"method {method} not allowed (read-only check)")
    if host not in LOCAL_HOSTS:
        raise GuardError(f"host {host} is not an address of this machine")
    conn = http.client.HTTPConnection(host, port, timeout=timeout)
    try:
        conn.request(method, path, headers={"User-Agent": f"rai-exposure-check/{VERSION}"})
        resp = conn.getresponse()
        body = resp.read(65536) if method == "GET" else b""
        return resp.status, dict(resp.getheaders()), body
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Findings
# ---------------------------------------------------------------------------
SEVERITY_ORDER = {"high": 0, "medium": 1, "low": 2, "info": 3}


@dataclass
class Finding:
    severity: str
    area: str
    title: str
    detail: str = ""
    fix: str = ""


@dataclass
class Listener:
    addr: str
    port: int
    process: str = ""
    pid: str = ""
    scope: str = ""
    known: str = ""
    http: dict = field(default_factory=dict)


# ---------------------------------------------------------------------------
# Listeners
# ---------------------------------------------------------------------------
KNOWN_PORTS = {
    11434: "Ollama API",
    1234: "LM Studio server",
    3000: "Open WebUI / dev server",
    8080: "Open WebUI / web app",
    5678: "n8n",
    7860: "Gradio app",
    8188: "ComfyUI",
    6333: "Qdrant",
    8000: "web app / API (often FastAPI, vLLM)",
    9200: "Elasticsearch",
    6379: "Redis",
    5432: "PostgreSQL",
    27017: "MongoDB",
    3306: "MySQL",
    8888: "Jupyter",
    18789: "OpenClaw gateway",
}
NON_HTTP_PORTS = {22, 53, 3306, 5432, 6379, 27017}
WEB_PORTS = {80, 443}
# macOS / desktop system daemons: AirPlay receiver, Handoff, mDNS, VM DNS
SYSTEM_PROCESSES = {"ControlCe": "AirPlay receiver (macOS)", "rapportd": "Handoff/Continuity (macOS)",
                    "sharingd": "AirDrop/Sharing (macOS)", "mDNSRespo": "Bonjour (macOS)",
                    "limactl": "Lima/Colima VM", "launchd": "macOS launchd"}
# MCP tool servers and self-hosted agent servers, read from the process command line.
# Stable names only (package and launcher names), no guessing from ports.
MCP_SERVER_SCOPES = re.compile(r"@modelcontextprotocol/|@agent-infra/", re.I)
MCP_SERVER_NAME = re.compile(
    r"\bmcp[-_](?:server|proxy|http|gateway|remote)(?![a-z])"
    r"|\b[\w.]+(?:-[\w.]+)*[-_]mcp(?:[-_]server)?\b"
    r"|\bfastmcp\b|\bsupergateway\b",
    re.I)
# Programs that only start another program: the one they start is what listens.
LAUNCHER = re.compile(r"^(?:node|nodejs|bun|bunx|deno|npx|npm|pnpm|yarn|tsx|ts-node|nodemon|python[\d.]*|pypy[\d.]*"
                      r"|uv|uvx|pipx|uvicorn|gunicorn|hypercorn|java|dotnet|ruby|php|sudo|env|sh|bash)$", re.I)
LAUNCHER_VERB = {"run", "exec", "x", "dlx", "tool"}
VALUE_FLAGS = {"-r", "--require", "--import", "--loader", "--with", "--directory", "--project", "--python", "--env-file",
               "-W", "-X", "--host", "--port", "-w", "--workers", "-b", "--bind", "-k", "--worker-class"}
# Installed tools: only what follows says which program it is, the folder before it is just where it is used.
INSTALLED_UNDER = re.compile(r"^.*/(?:node_modules|site-packages|dist-packages|[^/]*env/bin)/", re.I)
SCRIPT_PATH = re.compile(r"/(?:(?! -| /).)*?\.(?:[cm]?[jt]s|py)(?=\s|$)")  # may contain spaces


def started_program(args: str) -> str:
    """The program a command line starts, without launchers, flags and later arguments."""
    venv_project = ""
    skip_value = False
    for m in re.finditer(r"\S+", args):
        tok = m.group()
        if skip_value:
            skip_value = False
            continue
        if tok.startswith("-"):
            skip_value = tok in VALUE_FLAGS
            continue
        if tok in LAUNCHER_VERB or re.match(r"[A-Za-z_]\w*=", tok):
            continue
        if LAUNCHER.match(tok.rsplit("/", 1)[-1]):
            venv = re.match(r"(.*/)[^/]*env/bin/", tok)
            venv_project = venv.group(1) if venv else venv_project
            continue
        script = SCRIPT_PATH.match(args, m.start())
        prog = script.group() if script else tok
        if venv_project and prog.endswith(".py") and not prog.startswith("/"):
            prog = venv_project + prog  # own script run with the project's own python
        return INSTALLED_UNDER.sub("", prog)
    return ""


def is_mcp_server(args: str) -> bool:
    # Only the started program counts: "vite --config /x/@modelcontextprotocol/y" is vite.
    prog = started_program(args)
    return bool(MCP_SERVER_SCOPES.search(prog) or MCP_SERVER_NAME.search(prog))


AGENT_SERVER_ARGS = re.compile(r"\beve\s+start\b")  # Vercel eve, self-hosted (GHSA-jhmh-wq24-gp3p)


def classify_addr(addr: str) -> str:
    a = addr.strip("[]")
    if a in ("*", "0.0.0.0", "::", ""):
        return "all-interfaces"
    if a.startswith("127.") or a == "::1" or a == "localhost":
        return "local-only"
    try:
        ip = ipaddress.ip_address(a.split("%")[0])
    except ValueError:
        return "unknown"
    if ip in ipaddress.ip_network("100.64.0.0/10"):
        return "private"  # Tailscale / CGNAT
    if ip.is_private or ip.is_link_local:
        return "private"
    return "public-ip"


def _split_hostport(s: str):
    s = s.strip()
    if s.startswith("["):
        host, _, port = s[1:].partition("]:")
        return host, port
    host, _, port = s.rpartition(":")
    return host, port


def parse_ss(text: str) -> list[Listener]:
    out = []
    for line in text.splitlines():
        parts = line.split()
        if len(parts) < 4 or parts[0] not in ("LISTEN",):
            continue
        host, port = _split_hostport(parts[3])
        if not port.isdigit():
            continue
        proc, pid = "", ""
        m = re.search(r'users:\(\("([^"]+)",pid=(\d+)', line)
        if m:
            proc, pid = m.group(1), m.group(2)
        out.append(Listener(addr=host.split("%")[0], port=int(port), process=proc, pid=pid))
    return out


def parse_lsof(text: str) -> list[Listener]:
    out = []
    for line in text.splitlines()[1:]:
        parts = line.split()
        if len(parts) < 9 or "(LISTEN)" not in line:
            continue
        name = parts[-2] if parts[-1] == "(LISTEN)" else parts[-1]
        host, port = _split_hostport(name)
        if not port.isdigit():
            continue
        out.append(Listener(addr=host, port=int(port), process=parts[0], pid=parts[1]))
    return out


def _run(cmd: list[str], timeout: float = 10.0) -> str:
    if not shutil.which(cmd[0]):
        return ""
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout
    except (subprocess.SubprocessError, OSError):
        return ""


def collect_listeners() -> list[Listener]:
    found = parse_ss(_run(["ss", "-tlnpH"])) or parse_lsof(_run(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN"]))
    seen, unique = set(), []
    for l in found:
        key = (l.addr, l.port)
        if key not in seen:
            seen.add(key)
            l.scope = classify_addr(l.addr)
            l.known = KNOWN_PORTS.get(l.port, "")
            unique.append(l)
    return sorted(unique, key=lambda l: (l.port, l.addr))


def process_args(pid: str) -> str:
    if not pid:
        return ""
    return _run(["ps", "-o", "args=", "-p", pid]).strip()


def probe_host_for(l: Listener) -> str | None:
    a = l.addr.strip("[]")
    if l.scope == "all-interfaces":
        return "::1" if a == "::" and ":" in a else "127.0.0.1"
    if a in LOCAL_HOSTS or l.scope in ("local-only", "private", "public-ip"):
        LOCAL_HOSTS.add(a)  # it is bound on this machine, so it is an address of this machine
        return a
    return None


def probe(l: Listener) -> dict:
    if l.port in NON_HTTP_PORTS:
        return {}
    host = probe_host_for(l)
    if not host:
        return {}
    try:
        status, headers, body = _request("GET", host, l.port, "/")
    except GuardError:
        raise
    except Exception:
        return {}
    info = {"status": status, "server": headers.get("Server", "")}
    text = body.decode("utf-8", "replace")
    m = re.search(r"<title>([^<]{0,80})</title>", text, re.I)
    if m:
        info["title"] = m.group(1).strip()
    if "Directory listing for" in text or headers.get("Server", "").startswith("SimpleHTTP"):
        info["directory_listing"] = True
    # service-specific read-only checks
    if l.port == 11434 or "ollama" in text.lower():
        try:
            st, _, b = _request("GET", host, l.port, "/api/tags")
            if st == 200:
                models = json.loads(b or b"{}").get("models", [])
                info["ollama_models_open"] = len(models)
        except Exception:
            pass
    if l.port == 5678 or "n8n" in text.lower():
        try:
            st, _, b = _request("GET", host, l.port, "/rest/settings")
            if st == 200:
                d = json.loads(b or b"{}")
                d = d.get("data", d)
                if d.get("versionCli"):
                    info["n8n_version"] = d["versionCli"]
        except Exception:
            pass
    return info


# ---------------------------------------------------------------------------
# Known vulnerable versions (small, dated table; not exhaustive)
# ---------------------------------------------------------------------------
def _ver(s: str) -> tuple:
    return tuple(int(x) for x in re.findall(r"\d+", s)[:3])


def n8n_advice(version: str) -> Finding | None:
    v = _ver(version)
    if not v:
        return None
    if v < (1, 121, 0):
        return Finding("high", "outdated app", f"n8n {version} has a critical unauthenticated flaw",
                       "CVE-2026-21858 (CVSS 10) lets attackers take over n8n without logging in; fixed in 1.121.0.",
                       "Update n8n now (back up the n8n data volume first).")
    patched = (v[:2] == (1, 123) and v >= (1, 123, 48)) or (v[:2] == (2, 21) and v >= (2, 21, 8)) or v >= (2, 22, 4)
    if not patched:
        return Finding("medium", "outdated app", f"n8n {version} misses a 2026 security fix",
                       "Git node local-path issue (authenticated users), fixed in 1.123.48, 2.21.8 and 2.22.4.",
                       "Update to the latest patch of your line (e.g. 2.21.8) or newer.")
    return None


# ---------------------------------------------------------------------------
# Listener findings
# ---------------------------------------------------------------------------
def listener_findings(listeners: list[Listener], do_probe: bool = True) -> list[Finding]:
    out = []
    for l in listeners:
        label = f"{l.known or l.process or 'service'} on port {l.port}"
        if do_probe and l.scope != "unknown":
            l.http = probe(l)
        args = process_args(l.pid)
        dev_server = "http.server" in args or l.http.get("directory_listing")
        if l.http.get("n8n_version"):
            f = n8n_advice(l.http["n8n_version"])
            if f:
                out.append(f)
        if l.scope == "local-only":
            continue
        if l.process in SYSTEM_PROCESSES:
            out.append(Finding("info", "listener", f"{SYSTEM_PROCESSES[l.process]} on port {l.port}",
                               "System service, normal on a desktop. Only matters on untrusted Wi-Fi.",
                               "Turn it off in system settings if you do not use it (e.g. AirPlay Receiver)."))
            continue
        reach = {"all-interfaces": "every network this machine is on",
                 "private": f"the private network {l.addr}",
                 "public-ip": f"the public address {l.addr}"}.get(l.scope, l.addr)
        status = l.http.get("status")
        if dev_server:
            out.append(Finding("high", "listener", f"Folder shared to {reach} (port {l.port})",
                               f"A simple file server ({args[:80] or 'directory listing'}) lets anyone who can reach it read the folder.",
                               f"Stop it, or restart it bound to this machine only: python3 -m http.server {l.port} --bind 127.0.0.1"))
            continue
        tool_server = "MCP server" if is_mcp_server(args) else ("Agent server" if AGENT_SERVER_ARGS.search(args) else "")
        if tool_server:
            sev = "medium" if l.scope == "private" else "high"
            out.append(Finding(sev, "listener", f"{tool_server} open to {reach} (port {l.port})",
                               f"{args[:120]}. Anyone who reaches port {l.port} can use its tools (commands, files, "
                               "workflows) with your rights. A version number does not prove the fix is in: "
                               "some fixes were merged but never published.",
                               "Start it without a port (stdio) or with --host 127.0.0.1. If it was reachable, "
                               "rotate the keys this user could read."))
            continue
        if l.http.get("ollama_models_open") is not None and l.scope != "private":
            out.append(Finding("high", "listener", f"Ollama API open to {reach}",
                               f"Anyone who reaches port {l.port} can use your {l.http['ollama_models_open']} models and pull new ones.",
                               "Set OLLAMA_HOST=127.0.0.1 and restart Ollama, or put it behind an authenticated proxy."))
            continue
        if l.port in WEB_PORTS and l.scope in ("all-interfaces", "public-ip"):
            out.append(Finding("info", "listener", f"Web server on port {l.port} reachable on {reach}",
                               f"GET / returned {status}." if status else "Not checked over HTTP (likely HTTPS).",
                               "Expected if you host a website here. Make sure every app behind it has its own login."))
            continue
        if status is not None and 300 <= status < 400 and l.scope in ("all-interfaces", "public-ip"):
            out.append(Finding("low", "listener", f"{label} redirects on {reach}",
                               f"GET / returned {status} (redirect). Follow it in a browser to see what is behind.",
                               "If it leads to a login, fine. If not, bind it to 127.0.0.1."))
            continue
        if status is not None and 200 <= status < 300 and l.scope in ("all-interfaces", "public-ip"):
            out.append(Finding("medium", "listener", f"{label} answers without login on {reach}",
                               f"GET / returned {status}{(' (' + l.http['title'] + ')') if l.http.get('title') else ''}. A login page also counts here: check that it is meant to be reachable.",
                               "Bind it to 127.0.0.1 and reach it through a tunnel or reverse proxy with authentication (e.g. Tailscale, Cloudflare Access)."))
        elif status in (401, 403):
            out.append(Finding("low", "listener", f"{label} asks for credentials on {reach}",
                               "Good, but it is still exposed: a leaked token or a login bug is enough.",
                               "If only you use it, bind it to 127.0.0.1 and use a tunnel."))
        elif l.scope in ("all-interfaces", "public-ip"):
            out.append(Finding("low" if l.port != 22 else "info", "listener", f"{label} listens on {reach}",
                               "Not checked over HTTP." if not status else f"GET / returned {status}.",
                               "Check that this service is meant to be reachable from other machines." if l.port != 22
                               else "SSH: keys only, no passwords."))
    return out


def parse_docker_ports(text: str) -> list[tuple[str, str]]:
    out = []
    for line in text.splitlines():
        name, _, ports = line.partition("\t")
        for m in re.finditer(r"(0\.0\.0\.0|\[::\]|::):(\d+)->", ports):
            out.append((name.strip(), m.group(2)))
    return out


def docker_findings() -> list[Finding]:
    text = _run(["docker", "ps", "--format", "{{.Names}}\t{{.Ports}}"])
    pubs = parse_docker_ports(text)
    if not pubs:
        return []
    names = sorted({f"{n}:{p}" for n, p in pubs})
    return [Finding("medium", "docker", f"{len(names)} container port(s) published on all interfaces",
                    ", ".join(names) + ". On Linux, Docker-published ports bypass ufw/iptables rules you may rely on.",
                    "Publish as -p 127.0.0.1:PORT:PORT (or the docker bridge IP if only other containers need it).")]


# ---------------------------------------------------------------------------
# MCP / agent configs
# ---------------------------------------------------------------------------
MCP_CONFIGS = [
    "~/Library/Application Support/Claude/claude_desktop_config.json",
    "~/.config/Claude/claude_desktop_config.json",
    "~/.cursor/mcp.json",
    "~/.codeium/windsurf/mcp_config.json",
    ".mcp.json",
]
SECRET_KEY_NAME = re.compile(r"(KEY|TOKEN|SECRET|PASS(?:WORD|WD|PHRASE)|PRIVATE|MNEMONIC"
                             r"|^SEED$|WALLET_?SEED|SEED_?(?:PHRASE|WORDS)|RECOVERY_?(?:PHRASE|WORDS|CODES?))", re.I)
# Wallet secrets: whoever reads them can move the money. RANDOM_SEED, SEED_DATA stay out.
# A WALLET name counts only when it ends in the secret itself: WALLET_KEY_ID, WALLET_SECRET_NAME do not.
WALLET_KEY_NAME = re.compile(r"MNEMONIC|WALLET_?SEED|SEED_?(?:PHRASE|WORDS)|RECOVERY_?(?:PHRASE|WORDS)|^KEYSTORE_?PASS"
                             r"|WALLET(?:_[A-Z0-9]+)*?_(?:PRIVATE_?KEY|SECRET_?KEY|KEY|SECRET|PASS(?:WORD|WD|PHRASE)?|SEED)$",
                             re.I)
# Public keys and pass or payment wallets (Google, Apple, Samsung) hold no money: never a wallet secret.
NOT_WALLET_NAME = re.compile(r"PUBLIC|(?:GOOGLE|APPLE|SAMSUNG)_?WALLET|WALLET_?CONNECT", re.I)
# SEED alone is mostly a random seed (SEED=42): a secret only when the value is a seed phrase or a chain key.
SEED_PHRASE_VALUE = re.compile(r"^(?:[a-z]+\s+){11,23}[a-z]+$")
# Access to a wallet service, not to the wallet itself.
SERVICE_KEY_NAME = re.compile(r"API_?(?:KEY|SECRET|TOKEN)|CLIENT_?SECRET|WEBHOOK", re.I)
# Private keys, passphrases and keystores are mostly not wallets (GitHub app, SSH, GPG, Android):
# they count only with a chain in the name, or a value in the format of a chain key.
KEY_MATERIAL_NAME = re.compile(r"PRIVATE_?KEY|PASSPHRASE|KEYSTORE", re.I)
CHAIN_NAME = re.compile(r"(?:^|_)(?:ETH|ETHEREUM|EVM|WEB3|METAMASK|SOL|SOLANA|PHANTOM|BTC|BITCOIN|BIP39|POLYGON|MATIC"
                        r"|ARBITRUM|BSC|BNB|AVAX|AVALANCHE|TRON|TRX|XRP|SUI|APTOS|COSMOS|CARDANO)(?:_|$)", re.I)
CHAIN_KEY_VALUE = re.compile(r"^(?:(?:0x)?[0-9a-fA-F]{64}|[1-9A-HJ-NP-Za-km-z]{86,88})$")  # EVM hex, Solana base58
# ${NAME}, ${env:NAME}, $env:NAME, $NAME. "$uperSecret1" is a password: bare references are upper case.
ENV_REFERENCE = re.compile(r"^(?:\$\{.*\}.*|\$env:\w+|\$[A-Z_][A-Z0-9_]*)$", re.S)
# Names that point to a secret or count tokens, but hold none: KEYSTORE_PATH, PRIVATE_KEY_FILE, MAX_TOKENS.
NOT_A_SECRET_NAME = re.compile(r"(?:_(?:PATH|FILE|DIR)$|^(?:MAX|MIN)_?TOKENS?$|_TOKENS?_?(?:LIMIT|COUNT)$)", re.I)


def is_wallet_secret(name: str, value: str) -> bool:
    name = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name).replace("-", "_")
    if NOT_WALLET_NAME.search(name):
        return False
    if name.upper() == "SEED":
        return bool(SEED_PHRASE_VALUE.match(value.strip()) or CHAIN_KEY_VALUE.match(value.strip()))
    if WALLET_KEY_NAME.search(name) and not SERVICE_KEY_NAME.search(name):
        return True
    return bool(KEY_MATERIAL_NAME.search(name) and (CHAIN_NAME.search(name) or CHAIN_KEY_VALUE.match(value.strip())))


def mcp_config_findings(paths=None) -> list[Finding]:
    out = []
    for p in paths or MCP_CONFIGS:
        path = Path(os.path.expanduser(p))
        if not path.is_file():
            continue
        try:
            servers = json.loads(path.read_text()).get("mcpServers", {})
        except (OSError, ValueError):
            continue
        for name, cfg in servers.items():
            env = cfg.get("env") or {}
            secrets = [k for k, v in env.items() if SECRET_KEY_NAME.search(k) and not NOT_A_SECRET_NAME.search(k) and isinstance(v, str) and v and not ENV_REFERENCE.match(v)
                       and (k.upper() != "SEED" or is_wallet_secret(k, v))]
            if secrets:
                wallet = [k for k in secrets if is_wallet_secret(k, env[k])]
                detail = f"{path}: env {', '.join(secrets)} stored as literal values."
                if wallet:
                    detail += f" {', '.join(wallet)} looks like a wallet secret: anyone who reads this file, or a bad update of this server, can move the money."
                out.append(Finding("high" if wallet else "medium", "mcp config", f"MCP server '{name}' keeps secrets in plain config",
                                   detail,
                                   "Move them to the OS keychain or a password manager and reference them; never put wallet keys here."
                                   + (" For a seed phrase or wallet password: move the funds to a new wallet if this file was ever shared or synced." if wallet else "")))
            args = " ".join(str(a) for a in cfg.get("args", []))
            if cfg.get("command") in ("npx", "bunx", "uvx") and args:
                pkg = next((a for a in cfg.get("args", []) if not str(a).startswith("-")), "")
                if pkg and ("@latest" in pkg or not re.search(r".@\d|==\d", pkg)):
                    out.append(Finding("low", "mcp config", f"MCP server '{name}' runs an unpinned package",
                                       f"{path}: '{pkg}' fetches whatever version is newest at start.",
                                       "Pin an exact version you reviewed (package==1.2.3 for uvx, package@1.2.3 for npx)."
                                       if cfg.get("command") == "uvx" else "Pin an exact version you reviewed (package@1.2.3)."))
    return out


# ---------------------------------------------------------------------------
# File scan: tokens in plain text
# ---------------------------------------------------------------------------
SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", ".next", ".cache"}
TEXT_EXT = {".md", ".txt", ".json", ".yml", ".yaml", ".toml", ".env", ".ini", ".cfg", ".conf", ".sh", ".py",
            ".js", ".ts", ".cjs", ".mjs", ".html", ".csv", ".log", ""}
PATTERNS = [
    ("token in a URL", re.compile(r"[?&](?:k|key|token|api_key|apikey|access_token|secret)=([A-Za-z0-9_\-]{12,})")),
    ("OpenAI-style key", re.compile(r"\b(sk-(?:proj-)?[A-Za-z0-9_\-]{20,})")),
    ("Anthropic key", re.compile(r"\b(sk-ant-[A-Za-z0-9_\-]{20,})")),
    ("GitHub token", re.compile(r"\b((?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})")),
    ("AWS access key", re.compile(r"\b(AKIA[0-9A-Z]{16})\b")),
    ("Slack token", re.compile(r"\b(xox[abps]-[A-Za-z0-9\-]{10,})")),
    ("Google API key", re.compile(r"\b(AIza[0-9A-Za-z_\-]{35})\b")),
]
BARE_IP_URL = re.compile(r"http://((?:\d{1,3}\.){3}\d{1,3})(?::\d+)?")
AGENT_FILES = {"AGENTS.md", "CLAUDE.md", ".cursorrules", ".windsurfrules", "GEMINI.md"}


def mask(value: str) -> str:
    return value[:4] + "…" + f"({len(value)} chars)"


def scan_text(text: str) -> list[tuple[int, str, str]]:
    hits = []
    for i, line in enumerate(text.splitlines(), 1):
        for label, rx in PATTERNS:
            for m in rx.finditer(line):
                hits.append((i, label, mask(m.group(1))))
        for m in BARE_IP_URL.finditer(line):
            try:
                ip = ipaddress.ip_address(m.group(1))
            except ValueError:
                continue
            if not (ip.is_private or ip.is_loopback or ip.is_unspecified):
                hits.append((i, "plain-HTTP link to a public IP", m.group(0)))
    return hits


def scan_paths(roots: list[str], max_files: int = 5000, max_bytes: int = 1_000_000) -> list[Finding]:
    out, counted, agent_files, env_ok = [], 0, [], []
    by_label: dict[str, list[str]] = {}
    for root in roots:
        root_path = Path(os.path.expanduser(root))
        if not root_path.exists():
            continue
        for dirpath, dirnames, filenames in os.walk(root_path):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
            depth = len(Path(dirpath).relative_to(root_path).parts)
            for fn in filenames:
                p = Path(dirpath) / fn
                if fn in AGENT_FILES and depth <= 1:
                    agent_files.append(str(p))
                if p.suffix.lower() not in TEXT_EXT and fn != ".env":
                    continue
                counted += 1
                if counted > max_files:
                    break
                try:
                    if p.stat().st_size > max_bytes:
                        continue
                    text = p.read_text("utf-8", "ignore")
                except OSError:
                    continue
                private_env = (fn == ".env" or fn.endswith(".env")) and (p.stat().st_mode & 0o077) == 0
                for line, label, shown in scan_text(text):
                    if private_env and not label.startswith("plain-HTTP"):
                        env_ok.append(f"{p}:{line} {shown}")
                        continue
                    by_label.setdefault(label, []).append(f"{p}:{line} {shown}")
    for label, where in sorted(by_label.items()):
        sev = "low" if label.startswith("plain-HTTP") else "medium"
        out.append(Finding(sev, "files", f"{label}: {len(where)} place(s)",
                           "; ".join(where[:5]) + (" …" if len(where) > 5 else ""),
                           "Rotate any real secret, then move it to an env file outside the folder or a password manager. Git history keeps old values."
                           if sev == "medium" else "Use HTTPS through a tunnel or proxy instead of plain HTTP to a raw IP."))
    if env_ok:
        out.append(Finding("info", "files", f"{len(env_ok)} secret(s) in owner-only env files",
                           "; ".join(env_ok[:5]),
                           "That is the right place. Keep these files out of git and synced folders."))
    if agent_files:
        out.append(Finding("info", "agent files", f"{len(agent_files)} agent instruction file(s) in the scanned folder",
                           ", ".join(agent_files[:5]),
                           "Coding agents follow these automatically. Read them before starting an agent here, especially in downloaded projects."))
    return out


# ---------------------------------------------------------------------------
# Report
# ---------------------------------------------------------------------------
def run(scan: list[str] | None, do_probe: bool = True) -> dict:
    listeners = collect_listeners()
    findings = listener_findings(listeners, do_probe) + docker_findings() + mcp_config_findings()
    if scan:
        findings += scan_paths(scan)
    seen, unique = set(), []
    for f in findings:
        key = (f.severity, f.title)
        if key not in seen:
            seen.add(key)
            unique.append(f)
    findings = sorted(unique, key=lambda f: SEVERITY_ORDER.get(f.severity, 9))
    return {
        "tool": "rai-exposure-check", "version": VERSION, "cve_table": KNOWN_CVE_TABLE_DATE,
        "host": socket.gethostname(),
        "listeners": [asdict(l) for l in listeners],
        "findings": [asdict(f) for f in findings],
        "promise": "Read-only. Only GET/HEAD to this machine. Nothing was sent anywhere.",
    }


def render(report: dict) -> str:
    lines = [f"RAI exposure check {report['version']} on {report['host']}", ""]
    open_n = sum(1 for l in report["listeners"] if l["scope"] != "local-only")
    lines.append(f"Listening services: {len(report['listeners'])} ({open_n} reachable from outside this machine)")
    if not report["findings"]:
        lines += ["", "No findings. Nothing obvious is exposed."]
    for f in report["findings"]:
        lines += ["", f"[{f['severity'].upper()}] {f['title']}"]
        if f["detail"]:
            lines.append(f"  what: {f['detail']}")
        if f["fix"]:
            lines.append(f"  fix:  {f['fix']}")
    lines += ["", report["promise"], f"Known-CVE table as of {report['cve_table']}, not exhaustive.",
              "These are signals, not a verdict. You decide what to change."]
    return "\n".join(lines)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Read-only, local-only exposure check for self-hosted AI setups.")
    ap.add_argument("--scan", action="append", help="folder to scan for tokens in plain text (repeatable, default: current folder)")
    ap.add_argument("--no-scan", action="store_true", help="skip the file scan")
    ap.add_argument("--no-probe", action="store_true", help="do not send GET requests to local services")
    ap.add_argument("--json", action="store_true", help="JSON output")
    a = ap.parse_args(argv)
    scan = None if a.no_scan else (a.scan or ["."])
    report = run(scan, do_probe=not a.no_probe)
    print(json.dumps(report, indent=2) if a.json else render(report))
    return 1 if any(f["severity"] == "high" for f in report["findings"]) else 0


if __name__ == "__main__":
    sys.exit(main())
