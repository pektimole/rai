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
        hits = rx.scan_text("audio: http://204.168.133.21:8882/generate?k=3ca73956175d9047abcd\nlocal http://127.0.0.1:3000 ok\nkey sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAA")
        labels = {h[1] for h in hits}
        self.assertIn("token in a URL", labels)
        self.assertIn("plain-HTTP link to a public IP", labels)
        self.assertIn("Anthropic key", labels)
        joined = json.dumps(hits)
        self.assertNotIn("3ca73956175d9047abcd", joined)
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


if __name__ == "__main__":
    unittest.main()
