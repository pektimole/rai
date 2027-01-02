import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import rai_exposure as rx  # noqa: E402

SRC = (Path(__file__).resolve().parents[1] / "rai_exposure.py").read_text()

SS = """LISTEN 0 128 127.0.0.1:9877 0.0.0.0:*
LISTEN 0 4096 0.0.0.0:5678 0.0.0.0:* users:(("docker-proxy",pid=4242,fd=4))
LISTEN 0 511 *:3848 *:*
LISTEN 0 4096 [::]:8882 [::]:*
LISTEN 0 511 172.17.0.1:3001 0.0.0.0:*
LISTEN 0 4096 127.0.0.53%lo:53 0.0.0.0:*
"""
LSOF = """COMMAND   PID USER   FD   TYPE DEVICE SIZE/OFF NODE NAME
Python   9466  ich    3u  IPv6 0xabc      0t0  TCP *:8743 (LISTEN)
node     1200  ich   20u  IPv4 0xdef      0t0  TCP 127.0.0.1:3002 (LISTEN)
node     1201  ich   21u  IPv6 0xdef      0t0  TCP [::1]:9877 (LISTEN)
"""


class ReadOnlyGuard(unittest.TestCase):
    def test_post_refused(self):
        with self.assertRaises(rx.GuardError):
            rx._request("POST", "127.0.0.1", 1)

    def test_remote_host_refused(self):
        with self.assertRaises(rx.GuardError):
            rx._request("GET", "93.184.216.34", 80)

    def test_only_one_network_call_site(self):
        # every HTTP request goes through _request; no other client, no write verbs anywhere
        self.assertEqual(SRC.count("HTTPConnection("), 1)
        for banned in ("urllib.request", "requests.", "socket.create_connection", '"POST"', '"PUT"', '"DELETE"', '"PATCH"'):
            self.assertNotIn(banned, SRC.replace('raise GuardError(f"method', ""), banned)
        calls = re.findall(r'_request\("([A-Z]+)"', SRC)
        self.assertTrue(calls and set(calls) <= {"GET", "HEAD"})

    def test_no_file_writes(self):
        self.assertNotRegex(SRC, r"\.write_text\(|open\([^)]*['\"][wa]['\"]|\.unlink\(|shutil\.(rmtree|move|copy)|os\.remove")


class Parsing(unittest.TestCase):
    def test_parse_ss(self):
        ls = rx.parse_ss(SS)
        self.assertEqual([l.port for l in ls], [9877, 5678, 3848, 8882, 3001, 53])
        self.assertEqual(ls[1].process, "docker-proxy")
        self.assertEqual(ls[3].addr, "::")
        self.assertEqual(ls[5].addr, "127.0.0.53")

    def test_parse_lsof(self):
        ls = rx.parse_lsof(LSOF)
        self.assertEqual([(l.addr, l.port) for l in ls], [("*", 8743), ("127.0.0.1", 3002), ("::1", 9877)])

    def test_classify(self):
        c = rx.classify_addr
        self.assertEqual(c("*"), "all-interfaces")
        self.assertEqual(c("::"), "all-interfaces")
        self.assertEqual(c("0.0.0.0"), "all-interfaces")
        self.assertEqual(c("127.0.0.1"), "local-only")
        self.assertEqual(c("::1"), "local-only")
        self.assertEqual(c("172.17.0.1"), "private")
        self.assertEqual(c("100.101.2.3"), "private")
        self.assertEqual(c("204.168.133.21"), "public-ip")

    def test_docker_ports(self):
        t = "n8n\t0.0.0.0:5678->5678/tcp, [::]:5678->5678/tcp\nr2\t172.17.0.1:8881->8881/tcp\napp\t127.0.0.1:3010->3000/tcp"
        self.assertEqual(sorted(set(rx.parse_docker_ports(t))), [("n8n", "5678")])


class Versions(unittest.TestCase):
    def test_n8n(self):
        self.assertEqual(rx.n8n_advice("1.110.0").severity, "high")
        self.assertEqual(rx.n8n_advice("2.21.7").severity, "medium")
        self.assertIsNone(rx.n8n_advice("2.21.8"))
        self.assertIsNone(rx.n8n_advice("2.29.11"))
        self.assertIsNone(rx.n8n_advice("1.123.48"))
        self.assertEqual(rx.n8n_advice("2.22.3").severity, "medium")


class Secrets(unittest.TestCase):
    def test_scan_text_masks(self):
        hits = rx.scan_text("audio: http://204.168.133.21:8882/generate?k=0123456789abcdef0123\nlocal http://127.0.0.1:3000 ok\nkey sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAA")
        labels = {h[1] for h in hits}
        self.assertIn("token in a URL", labels)
        self.assertIn("plain-HTTP link to a public IP", labels)
        self.assertIn("Anthropic key", labels)
        joined = json.dumps(hits)
        self.assertNotIn("0123456789abcdef0123", joined)
        self.assertNotIn("AAAAAAAAAAAAAAAAAAAAAAAA", joined)
        self.assertFalse(any("127.0.0.1" in h[2] for h in hits))

    def test_scan_paths(self):
        with tempfile.TemporaryDirectory() as d:
            Path(d, "notes.md").write_text("tts http://8.8.8.8:8882/?k=abcdefghijklmnop\n")
            Path(d, "AGENTS.md").write_text("do things")
            Path(d, "node_modules").mkdir()
            Path(d, "node_modules", "x.md").write_text("?token=zzzzzzzzzzzzzzzzzzzz")
            fs = rx.scan_paths([d])
            titles = " | ".join(f.title for f in fs)
            self.assertIn("token in a URL: 1 place", titles)
            self.assertIn("agent instruction file", titles)
            self.assertNotIn("zzzzzzzz", json.dumps([f.__dict__ for f in fs]))


class McpConfig(unittest.TestCase):
    def test_secrets_and_unpinned(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d, "mcp.json")
            p.write_text(json.dumps({"mcpServers": {
                "wallet": {"command": "npx", "args": ["-y", "some-wallet-mcp"], "env": {"WALLET_PRIVATE_KEY": "0xabc"}},
                "pinned": {"command": "npx", "args": ["-y", "tool-mcp@1.2.4"], "env": {"API_KEY": "${API_KEY}"}},
            }}))
            fs = rx.mcp_config_findings([str(p)])
            titles = [f.title for f in fs]
            self.assertIn("MCP server 'wallet' keeps secrets in plain config", titles)
            self.assertIn("MCP server 'wallet' runs an unpinned package", titles)
            self.assertFalse(any("'pinned'" in t for t in titles))
            self.assertNotIn("0xabc", json.dumps([f.__dict__ for f in fs]))


class Findings(unittest.TestCase):
    def test_dev_server_is_high(self):
        l = rx.Listener(addr="*", port=8743, process="Python", scope="all-interfaces",
                        http={"status": 200, "directory_listing": True})
        orig = rx.probe
        rx.probe = lambda _l: _l.http
        try:
            fs = rx.listener_findings([l])
        finally:
            rx.probe = orig
        self.assertEqual(fs[0].severity, "high")
        self.assertIn("--bind 127.0.0.1", fs[0].fix)

    def test_local_only_quiet_but_n8n_version_reported(self):
        l = rx.Listener(addr="127.0.0.1", port=5678, scope="local-only", http={"status": 200, "n8n_version": "2.21.7"})
        orig = rx.probe
        rx.probe = lambda _l: _l.http
        try:
            fs = rx.listener_findings([l])
        finally:
            rx.probe = orig
        self.assertEqual([f.area for f in fs], ["outdated app"])


class NoiseControl(unittest.TestCase):
    def _run(self, listeners):
        orig = rx.probe
        rx.probe = lambda _l: _l.http
        try:
            return rx.listener_findings(listeners)
        finally:
            rx.probe = orig

    def test_macos_system_is_info(self):
        fs = self._run([rx.Listener(addr="*", port=7000, process="ControlCe", scope="all-interfaces", http={"status": 403})])
        self.assertEqual(fs[0].severity, "info")

    def test_redirect_and_web_ports(self):
        fs = self._run([rx.Listener(addr="0.0.0.0", port=80, scope="all-interfaces", http={"status": 308}),
                        rx.Listener(addr="0.0.0.0", port=9000, scope="all-interfaces", http={"status": 302})])
        self.assertEqual([f.severity for f in fs], ["info", "low"])

    def test_private_env_is_info(self):
        import os
        with tempfile.TemporaryDirectory() as d:
            e = Path(d, "svc.env"); e.write_text("OPENAI_API_KEY=sk-proj-" + "A" * 40 + "\n"); os.chmod(e, 0o600)
            w = Path(d, "world.env"); w.write_text("OPENAI_API_KEY=sk-proj-" + "B" * 40 + "\n"); os.chmod(w, 0o644)
            fs = rx.scan_paths([d])
            sev = {f.severity for f in fs if "OpenAI" in f.title}
            self.assertEqual(sev, {"medium"})
            self.assertTrue(any(f.severity == "info" and "owner-only" in f.title for f in fs))
            self.assertIn("world.env", json.dumps([f.__dict__ for f in fs if f.severity == "medium"]))


SET = json.loads((Path(__file__).resolve().parent / "sets" / "fresh-2027-01-02.json").read_text())


def _listener_findings(addr, port, args, process="node"):
    l = rx.Listener(addr=addr, port=port, process=process, pid="1", scope=rx.classify_addr(addr))
    orig_probe, orig_args = rx.probe, rx.process_args
    rx.probe = lambda _l: _l.http
    rx.process_args = lambda _pid: args
    try:
        return rx.listener_findings([l])
    finally:
        rx.probe, rx.process_args = orig_probe, orig_args


def _tool_server(fs):
    return [f for f in fs if f.title.startswith(("MCP server open", "Agent server open"))]


def _env_findings(env, command="node", args=("x.js",)):
    with tempfile.TemporaryDirectory() as d:
        p = Path(d, "mcp.json")
        p.write_text(json.dumps({"mcpServers": {"s": {"command": command, "args": list(args), "env": env}}}))
        return rx.mcp_config_findings([str(p)])


class ToolServers(unittest.TestCase):
    """P-038: MCP and agent servers on every network are their own finding (UI-TARS, eve cards)."""

    def test_mcp_server_with_port_on_all_interfaces_is_high(self):
        for addr, port, args in [
            ("*", 8089, "node /home/user/.npm/_npx/1/node_modules/@agent-infra/mcp-server-commands/dist/index.js --port 8089"),
            ("::", 8090, "node mcp-server-filesystem --port 8090 /home/user"),
            ("0.0.0.0", 8000, "python3 -m mcp_server_fetch --transport sse --port 8000"),
        ]:
            fs = _tool_server(_listener_findings(addr, port, args))
            self.assertEqual([f.severity for f in fs], ["high"], args)
            self.assertIn("127.0.0.1", fs[0].fix)

    def test_public_ip_high_private_medium(self):
        args = "node /opt/tools/notes-mcp-server/build/index.js --http --port 7001"
        self.assertEqual(_tool_server(_listener_findings("204.168.133.21", 7001, args))[0].severity, "high")
        self.assertEqual(_tool_server(_listener_findings("192.168.1.20", 7001, args))[0].severity, "medium")

    def test_eve_start_is_agent_server(self):
        fs = _tool_server(_listener_findings("*", 3000, "node /srv/app/node_modules/.bin/eve start"))
        self.assertEqual(fs[0].title, "Agent server open to every network this machine is on (port 3000)")

    def test_quiet_cases(self):
        args = "node /home/user/.npm/_npx/1/node_modules/@agent-infra/mcp-server-commands/dist/index.js --port 8089"
        self.assertEqual(_listener_findings("127.0.0.1", 8089, args), [])
        for a in ["node server.js", "node /home/user/projects/steve/server.js", "python3 /opt/simcpack/bin/simcpack-web",
                  "node /srv/event-relay/dist/index.js", "node node_modules/.bin/docusaurus start --host 0.0.0.0"]:
            fs = _listener_findings("*", 3000, a)
            self.assertEqual(_tool_server(fs), [], a)
            self.assertEqual([f.severity for f in fs], ["low"], a)

    def test_folder_name_alone_is_not_an_mcp_server(self):
        for a in ["node /home/dev/projects/notes-mcp/node_modules/.bin/vite --host",
                  "node /home/dev/projects/notes-mcp/node_modules/vite/bin/vite.js --host",
                  "node /home/dev/notes-mcp/node_modules/.pnpm/next@15.0.0/node_modules/next/dist/bin/next dev",
                  "node /usr/lib/node_modules/vite/bin/vite.js --config /home/dev/notes-mcp/vite.config.js --host",
                  "/home/dev/notes-mcp/.venv/bin/python3 /home/dev/notes-mcp/.venv/bin/uvicorn app:app --host 0.0.0.0",
                  "/home/dev/notes-mcp/.venv/bin/python3 -m jupyter lab --ip=0.0.0.0",
                  "/usr/bin/code-server /home/dev/mcp-server-notes"]:
            fs = _listener_findings("*", 5173, a)
            self.assertEqual(_tool_server(fs), [], a)
            self.assertEqual([f.severity for f in fs], ["low"], a)

    def test_program_that_is_an_mcp_server_still_flags(self):
        for a in ["node /home/dev/projects/shop/node_modules/.bin/notes-mcp --port 8000",
                  "node /home/dev/notes-mcp/bin/server.js --port 8000",
                  "node --require ./tracing.js /home/dev/notes-mcp/dist/index.js",
                  "node /Users/dev/My Projects/notes-mcp/dist/index.js --port 8000",
                  "node /home/dev/app/node_modules/.bin/tsx /home/dev/notes-mcp/src/server.ts",
                  "/home/dev/notes-mcp/.venv/bin/python3 server.py --transport sse",
                  "/home/dev/app/.venv/bin/python3 /home/dev/app/.venv/bin/uvicorn --host 0.0.0.0 notes_mcp.server:app",
                  "/usr/local/bin/mcp-server-notes --port 8000",
                  "npm exec @acme/notes-mcp@1.2.3 --port 8000"]:
            self.assertEqual([f.severity for f in _tool_server(_listener_findings("*", 8000, a))], ["high"], a)

    def test_scope_in_a_later_argument_is_not_an_mcp_server(self):
        # Merge-Call note 2027-01-02 (first line) + two of our own: only the started program counts.
        for a in ["vite --config /x/@modelcontextprotocol/y",
                  "node /usr/lib/node_modules/webpack/bin/webpack.js serve --config /home/dev/@agent-infra/web.config.js --host 0.0.0.0",
                  "python3 -m http_relay --plugins /opt/@modelcontextprotocol/plugins --host 0.0.0.0"]:
            self.assertEqual(_tool_server(_listener_findings("*", 5173, a)), [], a)

    def test_scoped_program_still_flags(self):
        for a in ["npx -y @modelcontextprotocol/server-everything streamableHttp --port 3001",
                  "node /home/dev/.npm/_npx/9/node_modules/@modelcontextprotocol/server-memory/dist/index.js --port 3001"]:
            self.assertEqual([f.severity for f in _tool_server(_listener_findings("*", 3001, a))], ["high"], a)

    def test_fresh_set_floor(self):
        caught = false = 0
        for it in SET["listeners"]:
            hit = bool(_tool_server(_listener_findings(it["addr"], it["port"], it["args"], it["process"])))
            if it["expect"] == "flag":
                caught += hit
            else:
                false += hit
        # 2027-01-02: 12/14 caught (l07, l13 = invented agent frameworks, no stable name), 0/14 false
        self.assertGreaterEqual(caught, 12)
        self.assertEqual(false, 0)


class WalletSecrets(unittest.TestCase):
    """P-038: wallet secret names in MCP env (IronWallet card)."""

    def test_passphrase_and_mnemonic_are_high(self):
        for env in [{"IW_WALLET_PASSPHRASE": "fake-pass"}, {"IW_MNEMONIC": "abandon ability able"},
                    {"IW_SEED_PHRASE": "zoo zoo zoo"}, {"RECOVERY_PHRASE": "able about above"}]:
            fs = [f for f in _env_findings(env) if "secrets" in f.title]
            self.assertEqual([f.severity for f in fs], ["high"], env)
            self.assertIn("move the funds", fs[0].fix)
            self.assertNotIn(list(env.values())[0], json.dumps([f.__dict__ for f in fs]))

    def test_ordinary_secret_stays_medium(self):
        fs = [f for f in _env_findings({"IW_RELAY_API_KEY": "rk_fake_000"}) if "secrets" in f.title]
        self.assertEqual([f.severity for f in fs], ["medium"])

    def test_ordinary_keys_are_not_wallet_secrets(self):
        pem = "-----BEGIN RSA PRIVATE KEY-----\nfake\n-----END RSA PRIVATE KEY-----"
        for env in [{"GITHUB_APP_PRIVATE_KEY": pem}, {"PRIVATE_KEY": pem}, {"SSH_PASSPHRASE": "fake-pass"},
                    {"GPG_PASSPHRASE": "fake-pass"}, {"RECOVERY_CODES": "1111-2222 3333-4444"},
                    {"WALLETCONNECT_API_KEY": "wc_fake"}, {"WALLET_CONNECT_SECRET": "wc_fake"},
                    {"WALLET_API_KEY": "wk_fake"}, {"ANDROID_KEYSTORE_PASSWORD": "fake-pass"}]:
            fs = _env_findings(env)
            self.assertEqual([f.severity for f in fs], ["medium"], env)
            self.assertNotIn("wallet secret", fs[0].detail)
            self.assertNotIn("move the funds", fs[0].fix)

    def test_wallet_keys_stay_high(self):
        for env in [{"ETH_PRIVATE_KEY": "fake"}, {"DEPLOYER_PRIVATE_KEY": "0x" + "ab" * 32}, {"PRIVATE_KEY": "ab" * 32},
                    {"WALLET_PRIVATE_KEY": "fake"}, {"walletPassphrase": "fake"}, {"SOLANA_KEYSTORE_PASSWORD": "fake"},
                    {"BIP39_PASSPHRASE": "fake"}, {"AGENT_WALLET_KEY": "fake"}]:
            self.assertEqual([f.severity for f in _env_findings(env)], ["high"], env)

    def test_random_seed_is_not_a_wallet(self):
        # Merge-Call note 2027-01-02: SEED=42 is quiet on main. Two of our own: other plain seeds.
        for v in ["42", "1234567", "2027-01-02"]:
            self.assertEqual(_env_findings({"SEED": v}), [], v)

    def test_seed_with_a_seed_phrase_stays_high(self):
        for v in ["legal winner thank year wave sausage worth useful legal winner thank yellow",
                  "0x" + "cd" * 32]:
            fs = _env_findings({"SEED": v})
            self.assertEqual([f.severity for f in fs], ["high"], v)
            self.assertNotIn(v, json.dumps([f.__dict__ for f in fs]))

    def test_public_keys_and_key_names_are_not_wallet_secrets(self):
        # Merge-Call note 2027-01-02 (first five) + two of our own (last two). Same as main: medium, never high.
        for env in [{"WALLET_PUBLIC_KEY": "0x04ab"}, {"WALLET_KEY_ID": "k-1"}, {"WALLET_SECRET_NAME": "prod/wallet"},
                    {"GOOGLE_WALLET_ISSUER_KEY": "gwk_fake"}, {"SOL_WALLET_PUBLIC_KEY": "Fake1111"},
                    {"APPLE_WALLET_PASS_CERT_PASSWORD": "fake-pass"}, {"WALLET_PUBKEY": "0x04cd"}]:
            fs = _env_findings(env)
            self.assertEqual([f.severity for f in fs], ["medium"], env)
            self.assertNotIn("move the funds", fs[0].fix)

    def test_wallet_name_ending_in_the_secret_stays_high(self):
        for env in [{"TREASURY_WALLET_SECRET_KEY": "fake"}, {"HOT_WALLET_PASSWORD": "fake"}]:
            self.assertEqual([f.severity for f in _env_findings(env)], ["high"], env)

    def test_only_the_wallet_secret_is_named_as_one(self):
        fs = _env_findings({"GITHUB_APP_PRIVATE_KEY": "fake", "MNEMONIC": "zoo zoo zoo"})
        self.assertEqual([f.severity for f in fs], ["high"])
        self.assertIn(" MNEMONIC looks like a wallet secret", fs[0].detail)

    def test_password_starting_with_dollar_is_a_secret(self):
        for v in ["$uperSecret1", "$ecret", "$UPER-Secret!", "$A1b2$C3", "$2b$10$fakefakefake", "${unclosed"]:
            fs = _env_findings({"DB_PASSWORD": v})
            self.assertEqual([f.severity for f in fs], ["medium"], v)
            self.assertNotIn(v, json.dumps([f.__dict__ for f in fs]))

    def test_references_stay_quiet(self):
        for v in ["$DB_PASSWORD", "$PASS2", "${DB_PASSWORD}", "${env:DB_PASSWORD}", "${input:db-password}", "$env:DB_PASSWORD"]:
            self.assertEqual(_env_findings({"DB_PASSWORD": v}), [], v)

    def test_not_secrets(self):
        for env in [{"IW_NETWORK": "mainnet"}, {"WALLET_SEED_FILE": "${SEED_PATH}"}, {"MNEMONIC": "$MNEMONIC"},
                    {"RANDOM_SEED": "42"}, {"SEED_DATA": "./seed.json"}, {"KEYSTORE_PATH": "/home/user/.keystore"},
                    {"MAX_TOKENS": "4096"}, {"PRIVATE_KEY_FILE": "/home/user/key.json"}]:
            self.assertEqual(_env_findings(env), [], env)

    def test_fresh_set_floor(self):
        caught = false = high = 0
        for it in SET["mcp_env"]:
            fs = [f for f in _env_findings({it["name"]: it["value"]}) if "secrets" in f.title]
            if it["expect"] == "flag":
                caught += bool(fs)
                high += bool(fs) and it["wallet"] and fs[0].severity == "high"
            else:
                false += bool(fs)
        # 2027-01-02: 14/14 caught, wallet ones high 10/11 (SOLANA_SECRET medium), 0/14 false
        self.assertEqual(caught, 14)
        self.assertGreaterEqual(high, 10)
        self.assertEqual(false, 0)


class UvxPins(unittest.TestCase):
    def test_uvx_double_equals_is_pinned(self):
        self.assertEqual(_env_findings({}, command="uvx", args=["mcp-server-fetch==2025.4.7"]), [])
        fs = _env_findings({}, command="uvx", args=["mcp-server-fetch"])
        self.assertEqual([f.severity for f in fs], ["low"])
        self.assertIn("package==1.2.3", fs[0].fix)


if __name__ == "__main__":
    unittest.main()
