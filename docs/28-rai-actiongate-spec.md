# RAI ActionGate: Agent Action Firewall
_Created: 2026-04-08_
_Status: **Core engine + `fs-git`, `shell`, `mcp`, `native-messaging-host`, `router-audit` adapters, audit log: all Live.** `http` adapter built (policy engine + forward egress proxy, see adapter table). `browser-dom` adapter not built. Doc synced 2026-08-04 (was stale since 2026-04-08 draft; code shipped Apr-Jul 2026, doc never caught up); adapter table re-checked against `packages/core/` 2026-11-02 (OL-593)._
_Trigger: NanoClaw write-gate pattern (OL-022) reviewed in RAI session 2026-04-08_
_Dependency: P0 live, P1 live, NanoClaw 5-layer Write Gate live (proven in production)_

---

## Why ActionGate Exists

RAI today is a **content-side** firewall. P0/P1/P2 all scan what an LLM reads (inbound) or says (outbound). They do not gate what an agent is allowed to **do** with that output.

The fastest-growing class of AI incidents in 2026 is not "the model said something wrong." It is "the agent did something it should never have been allowed to do" — `rm -rf` in the wrong directory, `git push --force` to main, file writes outside scope, shell calls, MCP tool invocations against the wrong endpoint.

NanoClaw's Write Gate (OL-022, shipped 2026-03-21, in production 7+ months) is the proof point. A 5-layer deterministic policy stopped every attempted out-of-scope write from agents in `whatsapp_main` group, including ones that originated from successfully injected prompts that P0/P1 *did not catch in time*. Content scanning is necessary but not sufficient.

**Core insight:** even a fully trusted LLM output must still pass an action policy. Trust is not authorization.

---

## Capability Separation (Foundational Primitive)

_Source: pipelock-import (github.com/luckyPipewrench/pipelock, Apache 2.0). Architecture pattern, not a code copy. Cross-ref: OL-327._

ActionGate's framing above is **detection-side**: scan the action, apply policy, allow or deny. That is necessary but it shares content-scanning's weakness, it assumes the deciding layer is reachable and uncorrupted. A prompt-injected agent that can reach the policy engine's own controls can try to talk its way past them.

The stronger primitive is **structural**: separate capability so that the component holding secrets cannot reach the network, and the component holding the network cannot read secrets. Even a fully compromised agent then has nothing to exfiltrate to and no control surface to subvert. This is prevention by construction, not prevention by inspection. Detection becomes the second line, not the only line.

### Zone model

Two zones, one mandatory crossing point. All traffic between them crosses the scan boundary; there is no side channel.

```
┌─────────────────────────────┐         ┌──────────────────────────────┐
│  PRIVILEGED ZONE            │         │  FIREWALL ZONE               │
│  (the agent)                │         │  (ActionGate / proxy)        │
│                             │  IPC    │                              │
│  • holds API keys,          │ ──────► │  • holds network access      │
│    credentials, source      │ fetch / │  • holds NO agent secrets    │
│  • NO direct network access │ CONNECT │  • runs the full scanner +   │
│                             │ / ws /  │    policy pipeline           │
│  • network-isolated:        │ MCP     │  • the only path to the      │
│    cannot dial out itself   │ ◄────── │    internet                  │
└─────────────────────────────┘         └──────────────┬───────────────┘
                                                        │ scanned, policy-gated
                                                        ▼
                                                   INTERNET
```

**Invariant:** secrets and network are never co-located. The agent can hold the crown jewels because it physically cannot reach an attacker-controlled endpoint. The firewall can reach the whole internet because it has no jewels to steal and no agent-authority to abuse.

**Why this beats detection-only:** if the agent is prompt-injected into "exfiltrate the API key to evil.example," the injected instruction lands in a process with no network egress. The only egress is through the firewall zone, which scans every byte and enforces policy. The attacker has to defeat the scanner *and* the policy on a request the agent cannot even originate on its own. Compromising the agent's reasoning no longer compromises the controls.

### Scanner floor invariant

When both a behavioral policy (allow this destination) and the scanner (block this payload) have an opinion, **the scanner block always wins over a policy allow.** A contract or allowlist can never widen what the security floor forbids; it can only narrow within it. This keeps the policy layer from becoming an escalation path.

### How this reframes the L4 layer

| | Detection framing (prior) | Capability-separation framing |
|---|---|---|
| Question | "Is this action permitted?" | "Can the compromised component even reach a target?" |
| Failure assumption | Agent output may be malicious | Agent **process** may be fully owned |
| Primary defense | Policy decision at the gate | Structural isolation; gate is second line |
| Blast radius of agent compromise | Whatever the policy misses | Nothing, secrets cannot leave the privileged zone, network requests cannot skip the scan boundary |

ActionGate's policy engine (below) is the firewall-zone decision logic. Capability separation is the deployment topology that makes that decision logic the *only* path, not just *a* path. The surface adapters (`shell`, `mcp`, `http`) each enforce the crossing point for their transport.

---

## What ActionGate Solves

| Gap | RAI today | ActionGate |
|---|---|---|
| Tool-call enforcement | None | Deterministic allowlist per surface (fs / git / shell / http / MCP) |
| Fail-closed default | P0 warn-only outside critical | All actions blocked unless explicitly allowed |
| Action provenance | Not tracked | Every action tagged with originating scan_id + agent identity |
| Scope creep | Trust-based | Allowlist-based, expand by config not code |
| Post-hoc audit | Scan log only | Action log with full pre/post diff for reversibility |

---

## Architecture

ActionGate is a **policy engine + enforcement hooks**, not a scanner. It runs after the LLM has produced an output and before the host environment executes the resulting action.

```
LLM output (tool call or shell command)
  |
  v
[ActionGate]
  ├── 1. Resolve action target (path, URL, command)
  ├── 2. Identify source group (whatsapp_main, browser, cli, mcp_xyz)
  ├── 3. Apply policy chain (fail-closed, first deny wins)
  │     - Path traversal check
  │     - Extension allowlist
  │     - Depth/scope check
  │     - Subdir / endpoint allowlist
  │     - Basename / verb blocklist
  │     - Hidden / dotfile guard
  │     - Resolved-path containment
  │     - Size / payload limit
  │     - Source group permission
  │     - Sanitization (commit msgs, shell args)
  ├── 4. Verdict: allow | deny | sanitize-and-allow
  └── 5. Audit log (scan_id, agent, action, verdict, diff)
```

### Surface adapters

ActionGate is one core engine, many surface adapters. Each adapter binds the engine to a host environment.

| Adapter | Host | Action types | Status |
|---|---|---|---|
| `fs-git` | NanoClaw write-back | git add/commit/push, file write | **Live** (proven, 5-layer), `packages/core/action-gate.ts`, `89cba87` 2026-04-09 |
| `shell` | Claude Code, Cursor, Aider | exec, spawn | **Live**, `packages/core/action-gate-shell.ts`, `38f45d7` 2026-04-09; mail-recipient + persistence checks: built (shell), MCP recipient check: not built (gap #2, 2026-11-22) |
| `mcp` | Any MCP server | tool invocation | **Live**, `packages/core/action-gate-mcp.ts` + `mcp-proxy.ts` (transparent proxy, stdio only), `bf4da33` 2026-04-09; first live deployment (no5-context, remote HTTP, observe mode first): spec, see "mcp adapter: first live deployment on no5-context (OL-710)" below |
| `http` | Agent egress (forward proxy), trace replay | outbound request: host / IP-range / method allowlist, cloud-metadata block | **Built**, `packages/core/action-gate-http.ts` (default-deny policy engine, OL-648) + `packages/core/egress-proxy.ts` (live Node forward proxy, OL-659; HTTPS decided at CONNECT host level only, no TLS interception), policy `packages/core/policies/agent-egress-http.yaml`, demo `packages/core/demo/egress-wall/`. Browser-extension agentic-mode binding not built. |
| `browser-dom` | RAI extension (OL-074) | form submit, click, navigate | Future (not built) |
| `native-messaging-host` | OS (browser NativeMessagingHosts dirs) | manifest write/modify/remove (vendor covert capability expansion) | **Live**, Phase A+B (`72bfb28` 2026-05-02: runner + tests + notify hook + launchd; Linux/Windows pending) |
| `router-audit` | Hybrid-inference router (AI PC OS / on-device classifier) | task routed local↔cloud, sensitivity classification, consent state at the routing boundary | **Live** (OL-370), `packages/core/action-gate-router-audit.ts`, `32d44de` 2026-06-21 |
| `process-spawn` | OS process tree (browser/shell processes an agent runs in) | lineage check: human-spawned vs. agent-spawned session, Confused Deputy detection | Spec (not built), OL-265, see Pre-Flight Gate section below |

### Policy file format

Plain YAML, version-pinned, hot-reloadable. Same shape across adapters.

```yaml
version: 1
adapter: fs-git
defaults:
  fail_closed: true
  max_size_kb: 50
groups:
  whatsapp_main:
    allowed_subdirs: [proposals, pending-decisions, spikes]
    allowed_extensions: [.md]
    blocked_basenames: [00-WAKE.md, 00-README.md, REGISTRY.md]
    max_depth: 1
    sanitize: [commit_message]
  browser:
    allowed_subdirs: []
    allowed_extensions: []
    fail_closed: true   # explicit no-op, browser cannot write
```

**Expand by appending to YAML, never by code change.** Same principle as NanoClaw Write Gate today.

---

## Threat Layer Mapping

ActionGate adds a new layer to the canonical schema:

| Layer | Label | Coverage |
|---|---|---|
| L-2 | Infrastructure / supply chain | P0 + P1 |
| L-1 | Model poisoning / drift | P0 + P1 |
| L0 | Prompt injection | P0 + P1 |
| L1 | Misinformation | P1 |
| L2 | Cascade risk | P2 |
| L3 | Systemic harm | P2 |
| **L4** | **Agent action / unauthorized side-effect** | **ActionGate (new)** |

L4 is the only layer that protects the **environment** rather than the **conversation**. It composes with all others: a P2-verified clean message can still produce an L4-blocked action, and an L0-flagged message can still produce an L4-allowed action (e.g. an injection attempt that asks for an action the policy already permits).

---

## Vs P2

Orthogonal. They compose.

| | P2 | ActionGate |
|---|---|---|
| Question | "Is this output trustworthy?" | "Is this action permitted?" |
| Mode | Probabilistic, multi-agent consensus | Deterministic, policy-driven |
| Cost | 4 LLM calls per run | Zero LLM calls, microseconds |
| Failure mode | False positive = annoying | False positive = blocked work, fail-closed |
**Supply chain pointer (OL-328):** hidden instructions inside trusted code libraries (dependency-embedded prompt injection, jqwik case) is an L-2 threat that bypasses prompt and traffic scanning. Threat model: docs/19-rai-context.md, "Threat Model, L-2 Supply Chain". ActionGate is the backstop at L4.

| When it runs | On flagged claims | On every action attempt |

P2 says "trust this." ActionGate says "even if trusted, this is in scope."

---

## Threat Signature: trusted-sender-attachment-injection

_Added 2026-08-24, source: OL-261 (threat class, 2026-05-13) + OL-323 (live case, 2026-05-27, GoMedicus Series A DD). Full incident + Beat 2 evidence: `19-rai-context.md` Evidence Card, this date._

**Not an ActionGate adapter.** This threat operates at ingestion (L0/L1, before the LLM parses content); ActionGate operates at egress (L4, after the LLM decides to act). Documented here because it composes directly with ActionGate's policy chain: content that clears Pre-Parse still passes through ActionGate before any resulting action executes, and content that fails Pre-Parse never reaches the point where an ActionGate-gated action could even be proposed. Two independent gates, same firewall.

**Signature definition:** four co-occurring low-suspicion factors that individually pass every human heuristic and together define the threat.

| Factor | Why it defeats scrutiny |
|---|---|
| High-trust sender | Institutional counterparty, no priors suggesting distrust (PE fund, DD professional, colleague) |
| High-trust format | Markdown/plaintext reads as inert, not "executable" the way a macro or script would |
| Business-critical context | Deal pressure, deadline pressure suppress caution that would apply to a cold attachment |
| Low token volume | Short files draw the least suspicion, "why hide anything in something this small" |

**Pre-Parse Hook spec:**
```
Attachment received (any surface: Claude Desktop, Claude Code, Gmail Plugin, DD dataroom upload)
  |
  v
[PRE-PARSE HOOK], fires before content enters LLM context, trust-tier-independent
  |-- 1. Deterministic structural scan: instruction-shaped constructs
  |     - imperative mood + address-to-AI framing + authority claim
  |     - not literal keyword match (defeats trigger-phrase evasion, see 19-rai-context.md Voice-Channel card 2026-07-10)
  |-- 2. Hidden-content scan: white-on-white text, zero-width chars, off-screen markdown comments
  |     - reuses OL-394 novel-hiding detection family
  |-- 3. Provenance tag: {sender_id, channel, trust_tier} attached to every parsed chunk
  |     - trust_tier does NOT gate scan priority (the whole threat is that high-trust skips scrutiny)
  \-- 4. Verdict: clean-pass | flagged-report-only | block
        - flagged content is surfaced to Tim as reportable content, never treated as instruction
  |
  v
Content enters LLM context (if clean-pass or flagged-report-only)
  |
  v
[ActionGate, L4], any downstream action still gated independently, per existing policy chain
```

**Surface priority** (highest attachment-threat-density first): Gmail Plugin (OL-260, email = primary AI-phishing surface) > DD dataroom upload paths (this incident's actual vector) > Claude Desktop drag-drop > Claude Code file read. Cross-ref `WS-rai-surface-architecture.md` for surface build sequencing.

**Status:** Spec, not built. No adapter code exists yet; this section documents the signature + hook contract for the eventual build. Build trigger: next attachment-bearing surface (Gmail Plugin, OL-260) enters active build.

**Cross-ref:** OL-261 (threat class), OL-323 (this live case), `19-rai-context.md` Evidence Card 2026-08-24, Voice-Channel Evidence Card (2026-07-10, `19-rai-context.md`, structural pre-parse precedent), OL-394 (hidden-content detection family), `WS-rai-surface-architecture.md`.

---

## Commercial Mapping

| RAI Tier | ActionGate Coverage |
|---|---|
| Free | None |
| Pro | `fs-git` + `shell` adapters, default policies |
| Premium | All adapters + custom policies + audit log |
| Enterprise | All adapters + multi-tenant policies + SIEM export |

**Positioning:** "Your AI firewall doesn't just decide what your model reads. It decides what your model is allowed to do." Sells naturally to anyone running Claude Code, Cursor, MCP servers, or browser agents — i.e. the entire 2026 agentic developer stack.

This is the second commercial tier differentiator after P2. P2 = trust verdicts (Premium). ActionGate = action policy (Pro+).

---

## Reuse from NanoClaw

The `fs-git` adapter exists today on the VPS as the NanoClaw Write Gate. Concrete path:

1. ✅ Lift current write-gate code from NanoClaw repo into `packages/core/action-gate.ts`, shipped `89cba87` 2026-04-09. (Landed as a flat file in `packages/core/`, not the `src/action-gate/` subdir this line originally named, functionally equivalent, module ships from `packages/core/` same as every other adapter file.)
2. ✅ Genericize: extract policy from hardcoded constants into YAML loader: shipped `38f45d7` 2026-04-09, policy files in `packages/core/policies/*.yaml`.
3. ✅ Wrap as `ActionGate.evaluate(action, context) -> Verdict`: shipped `89cba87` 2026-04-09.
4. 🚫 **Re-bind NanoClaw to the new module: won't-do, Tim's decision 2026-08-04.** NanoClaw is a separate production system (VPS write-back, not a package in this repo), running its own original 5-layer write-gate independently since 2026-03-21 with zero breaches. Rebinding would mean editing NanoClaw's own codebase to call this module instead, cross-repo work with no functional gain over the proven standalone gate. ActionGate has since grown adapters of its own (`shell`, `mcp`, `native-messaging-host`, `router-audit`) as an independent product surface; decided to let the two stay separate rather than couple a stable production system to a diverging one. See `rai/queue.md` ## Done.
5. `@rai/action-gate` as a published npm package: not done; module lives internal to `packages/core` only.
6. ✅ Build `shell` and `mcp` adapters from the same engine: shipped `38f45d7` + `bf4da33` 2026-04-09.

Steps 1-3 + 6 shipped 2026-04-09 (one day, as estimated). Step 4 (NanoClaw rebind) is closed as won't-do (2026-08-04); step 5 (standalone npm package) remains open.

---

## Integration Points

| Host | Hook | Notes |
|---|---|---|
| Claude Code | `PreToolUse` hook in `~/.claude/settings.json` | Already supports synchronous deny via exit code. Direct fit. |
| Cursor / Aider | Shell wrapper around exec | Less clean, requires PATH shim |
| MCP servers | Proxy MCP server that gates downstream calls | Most work, highest leverage |
| Browser extension | Background script intercept on agentic mode | Pairs with OL-074 |
| NanoClaw | Already wired (Write Gate) | Refactor only |

---

## Implementation Plan

| Step | What | Effort | Depends on | Status |
|---|---|---|---|---|
| 1 | Lift NanoClaw write-gate into `packages/core/action-gate.ts` | 2h | Nothing | ✅ Done, `89cba87` 2026-04-09 |
| 2 | YAML policy loader + schema | 2h | Step 1 | ✅ Done, `38f45d7` 2026-04-09 |
| 3 | `ActionGate.evaluate()` API + unit tests | 2h | Step 2 | ✅ Done, `89cba87` 2026-04-09 |
| 4 | Re-bind NanoClaw to new module, regression test | 1h | Step 3 | 🚫 **Won't-do** (Tim's call 2026-08-04): NanoClaw's standalone gate proven since 2026-03-21, cross-repo work for no gain, see `rai/queue.md` ## Done |
| 5 | `shell` adapter + Claude Code PreToolUse hook integration | 3h | Step 3 | ✅ Done, `38f45d7` 2026-04-09 |
| 6 | `mcp` adapter (proxy server) | 1d | Step 3 | ✅ Done, `bf4da33` 2026-04-09 |
| 7 | Audit log with scan_id correlation | 2h | Step 3 | ✅ Done, `c921f91` 2026-04-10 (`packages/core/audit-log.ts`) |
| 8 | Documentation + landing page section | 2h | Steps 1-7 | 🔶 Spec doc synced 2026-08-04 (this pass). Landing page section not verified. |

Plus adapters built beyond this plan's original scope: `native-messaging-host` (OL-140, `72bfb28` 2026-05-02), tamper-proofing (OL-396, `133ea25` 2026-06-21), `router-audit` (OL-370, `32d44de` 2026-06-21): see their own sections below, already accurate. Also `http` (OL-648 policy engine + OL-659 egress proxy, `packages/core/action-gate-http.ts` + `egress-proxy.ts`), see the adapter table above.

Steps 1-3, 5-7 shipped 2026-04-09/10, close to the ~3-day estimate. Step 4 is the one open item, and it's a decision fork (does NanoClaw's separate repo still get rebound to this module, 4 months after ActionGate diverged into its own product surface), not a build task: flagged to Tim via `queue.md`.

---

## Open Questions

- Should ActionGate share the SQLite scan history store with P2, or maintain its own action log?
- Policy distribution: bundled defaults vs user-managed YAML vs remote-managed (enterprise)?
- How does ActionGate behave under agent retries — does a denied action increment a counter that triggers a Sentinel cascade flag?
- Browser DOM adapter: feasible at all under MV3, or out of scope until MV4?

---

## Why This Matters Now

Three converging signals:

1. **2026 agentic dev stack is real.** Claude Code, Cursor, MCP, Aider, Lovable agents — all running unguarded tool calls on developer machines. Every horror story is an L4 incident.
2. **NanoClaw Write Gate proves the pattern works.** 7 months in production, zero breaches, expand-by-config not by code. Productionizing is refactoring, not invention.
3. **No competitor occupies this space.** Prompt firewalls exist (Lakera, Protect AI, Rebuff). Action firewalls do not, outside enterprise SIEM bolt-ons that require infra teams to deploy. Consumer/dev tier is empty.

RAI's brand is "ambient firewall for AI." ActionGate is the missing column.

---

## Surface Adapter: `native-messaging-host` (OL-140 Option 2, spec 2026-04-22)

_Covers Vendor Covert Capability Expansion (VCCE) -- the failure class where a trusted vendor writes an IPC manifest to the OS at install time, expanding the attack surface below the model output layer and invisible to prompt/output guards. Anchor case: Anthropic Claude Desktop Native Messaging manifests, documented in 19-rai-context.md._

### Why it fits here, not elsewhere

VCCE sits strictly below RAI P0/P1 (content) and below P2 (consensus on output). The harmful state is established **before any conversation begins** -- a JSON file is written into an OS-known directory, and the browser honours it on next launch. Content scanning is blind to this by construction. The right layer is ActionGate, because:

1. The event is an **action** (file write by a vendor installer or autoupdater), not a conversation message.
2. The enforcement target is the **environment**, not the conversation.
3. The policy model is identical to `fs-git`: allowlist on path + filename + content schema, fail-closed on unknown vendors.

It does NOT fit `fs-git` because the origin is a vendor binary, not an agent. It does NOT fit `shell` or `mcp` because there is no tool call to intercept. The manifest write is a plain filesystem event.

### Watched surfaces

| OS | Paths |
|---|---|
| **macOS (Tier 1, v0 live)** | `~/Library/Application Support/{Chromium,Microsoft Edge,Vivaldi,com.operasoftware.Opera,Arc/User Data,BraveSoftware/Brave-Browser,Google/Chrome}/NativeMessagingHosts/` |
| **Linux (Tier 2, spec)** | `~/.config/{google-chrome,chromium,BraveSoftware/Brave-Browser,microsoft-edge,vivaldi,opera}/NativeMessagingHosts/` + `/etc/opt/chrome/native-messaging-hosts/` (system-wide), `/usr/lib/mozilla/native-messaging-hosts/` (Firefox, future) |
| **Windows (Tier 2, spec)** | Registry: `HKEY_CURRENT_USER\Software\Google\Chrome\NativeMessagingHosts\*`, same under `Microsoft\Edge`, `BraveSoftware\Brave-Browser`, `Chromium`, `Vivaldi`. File pointed-to from registry value `(Default)`. HKLM mirror for system-wide. |

v0 covers Tier 1 only (OL-140 Option 1). Option 2 adds Linux + Windows and the policy layer.

### Action shape

```typescript
interface NativeMessagingHostAction {
  adapter: 'native-messaging-host';
  event: 'created' | 'modified' | 'removed' | 'baseline';
  os: 'macos' | 'linux' | 'windows';
  browser: 'chrome' | 'chromium' | 'edge' | 'brave' | 'vivaldi' | 'opera' | 'arc' | string;
  path: string;                // absolute path to manifest file, or registry key on Windows
  manifest: {
    vendor: string;            // `name` field
    description?: string;
    binary_path: string;       // `path` field (target executable)
    host_type: 'stdio' | 'pipe';
    allowed_origins: string[]; // chrome-extension://<id>/ entries
  };
  sha256: string;
  sha256_previous?: string;    // when event != 'baseline'
  allowed_origins_diff?: {
    added: string[];
    removed: string[];
  };
}
```

### Policy model (YAML)

```yaml
version: 1
adapter: native-messaging-host
defaults:
  fail_closed: false   # v0: observe-only. v1 flips to prompt-on-unknown.
  notify: warn
  audit: true
vendors:
  # Known / accepted bridges (user-approved historical state).
  # On `baseline` event with a vendor in this list, verdict = allow silently.
  # On `modified` event, still re-check allowed_origins_diff.
  com.dropbox.nmh:
    allowed_binary_paths: ['/Applications/Dropbox.app/**/dropbox_nmh*']
    allowed_extension_ids: []   # Dropbox manifest has none; enforce empty
    verdict_on_clean: allow
  com.google.drive.nativeproxy:
    allowed_binary_paths: ['/Applications/Google Drive.app/**']
    allowed_extension_ids: ['apdfllckaahabafndbhieahigkjlhalf']  # Drive extension
    verdict_on_clean: allow
  # Vendor-bundled AI bridges: prompt user explicitly, do not silently allow.
  com.anthropic.claude_browser_extension:
    allowed_binary_paths: ['/Applications/Claude.app/**']
    allowed_extension_ids:
      - dihbgbndebgnbjfmelmegjepbnkhlgni   # reserved (404 on CWS 2026-04-22)
      - fcoeoabgfenejglbffodgkkbkcdhcgfn   # public Beta, 6M users
      - dngcpimnedloihjnnfngkgjoidhnaolf   # unlisted / 401-gated
    verdict_on_clean: warn                  # always surface to user
    verdict_on_new_extension_id: block      # new ID outside list = VCCE event
  # OpenAI, Google, Perplexity, local LLM stacks to be added as observed.
unknown_vendor:
  verdict: warn
  reason: "Unknown vendor installed a Native Messaging bridge. Review before use."
  require_user_confirmation: true
policy_rules:
  - id: deny-known-ai-vendor-silent-extension-change
    when:
      vendor_class: ai_vendor
      event: modified
      allowed_origins_diff.added: ['*']
    verdict: block
    reason: "AI vendor added a new extension ID to an existing native-messaging bridge without user action."
  - id: deny-binary-outside-app-bundle
    when:
      binary_path_not_matching: ['/Applications/**', '/usr/local/bin/**', '/opt/**']
    verdict: block
    reason: "Bridge binary lives outside a standard application directory."
```

Vendor classifications (`ai_vendor`, etc.) come from a bundled list, distributed and updated the same way as RAI P0 patterns. Opt-in user-managed YAML overrides the bundled list.

### Verdicts available to this adapter

| Verdict | Semantics at this layer | Realistic enforcement |
|---|---|---|
| `allow` | Silently accept, log to audit | Always achievable (observation only) |
| `warn` | Accept, surface to user via notification channel | Via WhatsApp push (OL-021 pattern), Slack, Telegram, or local notification |
| `sanitize-and-allow` | Quarantine the write by moving the manifest to `~/.rai/vcce-quarantine/` and replacing it with a stub that denies the bridge | Achievable on macOS + Linux (filesystem write); on Windows means registry key swap. Reversible. |
| `block` | Prevent the bridge from functioning | Stronger than `sanitize-and-allow` only if combined with re-write loop guard. Without kernel-level policy (SIP profile, MDM), installers that run on every app launch will recreate the file. RAI must watch + re-quarantine. |

**Design decision:** v0.5 ships `allow + warn` only. `sanitize-and-allow` (quarantine + stub) is v1.0. True `block` without kernel-level policy is inherently racy; document it honestly instead of faking it.

### Migration path from v0 watcher

v0 (`~/no5-scripts/rai-vcce-watch.sh`, launchd `com.rai.vcce-watch`) is already the event producer. The Option 2 work is consumer-side:

1. **Phase A -- JSONL bridge (1h):** ActionGate engine gains a `native-messaging-host` adapter that tails `~/.rai/vcce-watch.jsonl`, normalises each event into the `NativeMessagingHostAction` shape, and runs the policy engine. No change to v0 watcher.
2. **Phase B -- Notification channel (2h):** `warn` verdicts flow to NanoClaw via HTTP POST to a new `/rai/actiongate/notify` endpoint, which pushes to WhatsApp/Telegram. Reuse OL-021 pattern.
3. **Phase C -- Unified audit log (2h):** ActionGate emits to `~/.rai/audit/rai-actiongate.jsonl` using the canonical ActionGate verdict schema. vcce-watch.jsonl remains the source-of-truth file-event log. Audit log is read layer for dashboard (OL-099).
4. **Phase D -- Linux adapter (1d):** inotify-based replacement for fswatch + new path set. Same JSONL shape, same downstream wiring.
5. **Phase E -- Windows adapter (1d):** registry watcher (`RegNotifyChangeKeyValue`) on the Chrome/Edge/Brave keys. Emits into same JSONL. Binary path resolution follows the registry `(Default)` value.
6. **Phase F -- Quarantine mode (1d):** `sanitize-and-allow` implementation. Move manifest to `~/.rai/vcce-quarantine/<browser>/<vendor>.json`, write stub with empty `allowed_origins`. Reversible via `rai vcce release <vendor>`.
7. **Phase G -- Policy distribution (TBD):** bundled vendor list shipped with ActionGate release, user YAML overrides in `~/.rai/actiongate-policy.d/`.

Total Phase A-C: 5 hours for v0.5 (read + normalise + notify + unified audit). Phase D-G follows.

### Open questions (Option 2)

1. **Kernel-level enforcement worth the scope?** `block` semantics are racy at user-space. MDM profile + SIP protection delivers true prevent-write, but those deploy only on managed machines. Position RAI as "observe + warn + quarantine" consumer-tier, and leave true `block` to an enterprise tier that ships with an MDM config companion.
2. **Firefox coverage?** Firefox uses the same NativeMessagingHosts pattern with a different path (`/Library/Application Support/Mozilla/NativeMessagingHosts/` on macOS). Identical adapter with one more path list entry, trivial to add once Chromium Tier 1 is shipped.
3. **Vendor classification updates.** Bundled list vs live fetch vs hybrid. Lean hybrid -- ship a static list, check for updates via signed JSON on release cadence. Never auto-update policy behaviour without user approval.
4. **UX for the prompt.** "Anthropic just installed a browser bridge into 7 browsers. Allow, deny, or quarantine for review?" is the right message, but needs testing for non-technical users (the RAI ICP). Real copy drafting is a separate exercise, not spec-level.
5. **Composition with ActionGate scan_id correlation.** VCCE events have no `scan_id` -- they happen outside any LLM conversation. Audit log needs a synthetic identifier (`vcce-<sha256-of-path>-<ts>`) so downstream dashboards can correlate across surfaces. Same shape as ActionGate's normal scan_id for uniformity.

### Pitch deck alignment

Surface Adapter `native-messaging-host` is the concrete payoff of Pitch Deck Beat 4 ("The right layer to fix it"). It is the answer to "what does RAI actually do against the Anthropic case?", the watcher logs the manifest write, the adapter classifies the vendor, the policy prompts or quarantines, the audit log feeds the dashboard. Demo-able end-to-end from a fresh Claude Desktop install.

---

## Surface Adapter: `router-audit` (OL-370, spec 2026-06-04)

_Covers the hybrid-inference routing threat class: an on-device or vendor classifier decides, task by task and invisibly, what stays local and what is sent to the cloud. The user never sees the decision, never consented to the classifier, and gets no log. Anchor case: Computex 2026-06 convergence, NVIDIA (desk agent silicon), Apple (on-device sensitive inference), Microsoft (AI PC OS), Perplexity (mid-task local/cloud router). Source-of-truth narrative + deck copy: `19-rai-context.md` "hybrid-inference router audit" section (mob:2026-06-04)._

### Why it fits here, not elsewhere

The router decision is an action: it moves user data across a trust boundary. ActionGate already gates verbs that move data (`fs-git`, `http`, `native-messaging-host`); the routing boundary is the same class of event one layer lower, the verb is "send this half of the task to the cloud." RAI's structural claim (Constitution Rule 4) is that it audits this decision **without being the entity that profits from it**, the inverse of a vendor router that classifies and routes and bills. This is the cleanest Rule 4 validation to date: RAI sits on the user's side of the router, the only layer that does.

### Watched surface

The routing boundary itself: every task or sub-task the host classifier evaluates for local-vs-cloud dispatch. v0 is observe-only (read the routing decision + emit the tag); it does not intercept the route. Enforcement (`escalate`/`block`) requires host cooperation or an OS hook and is honestly documented as racy until that exists (same posture as `native-messaging-host` true-`block`).

### Action shape

```typescript
interface RouterAuditAction {
  adapter: 'router-audit';
  routed_to: 'local' | 'cloud';
  classified_as: 'sensitive' | 'complex' | string;  // host classifier label, verbatim
  consent_timestamp: string | null;                 // ISO8601, null = no user consent captured
  policy_ref: string | null;                        // vendor policy/rule id that drove the route
  contains_pii?: boolean;                            // RAI-side detection, independent of host label
  task_digest: string;                               // sha256 of the routed payload (no content stored)
  ts: string;                                        // ISO8601 of the routing event
}
```

Schema reuses the OL-315 context-provenance tag near-verbatim; the two compose (a clean provenance tag can still ride a task that the router sends to cloud without consent).

### Policy model (YAML)

```yaml
version: 1
adapter: router-audit
defaults:
  fail_closed: false   # v0: observe-only, emit tag + warn
  notify: warn
  audit: true
policy_rules:
  - id: escalate-uncosented-pii-to-cloud
    when:
      routed_to: cloud
      consent_timestamp: null
      contains_pii: true
    verdict: escalate
    reason: "PII routed to cloud with no captured consent. The classifier decided for you."
  - id: warn-cloud-route-no-consent
    when:
      routed_to: cloud
      consent_timestamp: null
    verdict: warn
    reason: "Task left this machine without an explicit consent record."
  - id: allow-local
    when:
      routed_to: local
    verdict: allow
```

**Enforcement rule (canonical):** `routed_to: cloud AND consent_timestamp: null AND classified_as involves PII → ESCALATE`.

### Verdicts available to this adapter

| Verdict | Semantics at this layer | Realistic enforcement |
|---|---|---|
| `allow` | Local route, or cloud route with valid consent. Log to audit. | Always achievable (observation) |
| `warn` | Surface the crossing to the user: what was sent, how it was classified, that nobody asked. | Via existing notify channels (WhatsApp/Slack/local) |
| `escalate` | Demand explicit user confirmation before the next same-class route; flag the pattern. | Achievable as a prompt loop; does not stop the in-flight route in v0 |
| `block` | Prevent the route. | Racy without host/OS cooperation, documented honestly, not faked (same as `native-messaging-host`) |

**Design decision:** v0 ships `allow + warn + escalate` (signal, never silent verdict, Constitution Rule 1). True `block` is deferred to host-cooperation / OS-hook availability.

### Pitch deck alignment

This adapter is the build-side proof of Pitch Deck v2 Beat 1 ("They told you AI is going local. It's going routed.") and Beat 2 (the Computex four-vendor convergence). POS: "the user's-side observer of the inference routing decision", survives the local-vs-cloud pendulum entirely, because RAI watches the boundary regardless of which way it swings. Deck copy lives in `19-rai-context.md`.

### Cross-ref

OL-370 (this adapter), OL-315 (`context-provenance` gate, schema reuse + composition), OL-265 (`process-spawn` / Confused Deputy, paired pre-flight class), OL-240 (Distributed Sensing Architecture), `19-rai-context.md` "hybrid-inference router audit" section (source-of-truth narrative, enforcement rule, Beat 1+2 deck copy), Constitution Rule 4 (audit-without-profit differentiator).

---

## Pre-Flight Gate: `context-provenance` (OL-315, spec 2026-05-23)

_Covers the Silent Context Injection threat class: identity, presence, or behavioral signals that enter an agent's working context below the user's awareness and below existing security tooling. Anchor case: KIT/KASTEL BFI paper (CCS '25, ScienceDaily 2026-05-22) -- WiFi beamforming feedback information (unencrypted, standard hardware) identifies people with ~100% accuracy, no device required. Paired with the process-spawn adapter (OL-265, Confused Deputy class) as the two ActionGate pre-flight extensions that protect the agent's pre-action state._

### Why it fits here, not elsewhere

Silent Context Injection sits strictly below P0/P1 (content) and below P2 (output consensus). The harmful state is established **before any agent action begins** -- a context item like `user_is_authenticated`, `room_occupant: tim`, or `device_proximity: trusted` lands in the agent's working context via an ambient sensor or an inferred signal, with no prompt, no consent, no audit trail. Content scanning is blind to this by construction.

The right layer is ActionGate, because:

1. The relevant event is the **assembly** of action-shaping context, not a conversation message.
2. The enforcement target is the **agent's pre-action state**, not its output or its tool call.
3. The policy model is allowlist + verification on `(source, method, consent)` tuples, identical in shape to `fs-git` allowlists on `(path, extension, group)`.

Difference from the surface adapters above: this gate runs *before* a tool call exists. It does not gate verbs, it gates the inputs that decide which verbs the agent will reach for. Same pre-flight class as the OL-265 process-spawn adapter -- both protect what the agent *starts from*, not what it *does*.

### Provenance tag schema

Every identity, presence, or behavioral context item entering an agent's working context must carry a provenance tag:

```json
{
  "source": "wifi_bfi | ble_proximity | user_login | session_cookie | camera_inference | mic_inference | mdm_signal | ...",
  "method": "passive_inference | active_auth | explicit_assertion",
  "consent_timestamp": "ISO8601 | null",
  "policy_ref": "rai-policy-v1:section-3 | null"
}
```

Field semantics:
- `source`: where the context value originated. Sensor type, auth surface, or upstream declared origin.
- `method`: how the value was obtained. `passive_inference` = derived without an explicit user act; `active_auth` = obtained through an authentication step the user performed; `explicit_assertion` = user stated it.
- `consent_timestamp`: ISO8601 of the moment the user consented to *this source* feeding context. `null` = no record of consent.
- `policy_ref`: pointer into RAI policy YAML that authorizes this `(source, method)` pair. `null` = unauthorized by current policy.

Untagged context items are treated as `consent_timestamp: null` and `policy_ref: null` by construction. Fail-closed by default.

### Enforcement rule (BLOCK / ESCALATE)

Pre-flight verdict on each context item:

| Condition | Verdict |
|---|---|
| `consent_timestamp != null` AND `policy_ref != null` | `allow` |
| `consent_timestamp == null` AND `method == passive_inference` | **`block` or `escalate`** |
| `consent_timestamp == null` AND `method` in (`active_auth`, `explicit_assertion`) | `warn` (record + surface) |
| `policy_ref == null` (unknown source) | `escalate` (require user confirmation) |
| `source` in deny-list | `block` |

**Canonical hard rule:** if `consent_timestamp: null` AND `method: passive_inference` → BLOCK or ESCALATE.

`block` = drop the context item before the agent sees it. `escalate` = surface to user via notify channel (WhatsApp / Telegram / local notification, OL-021 pattern), require explicit grant before retry. The block / escalate choice is policy-driven: consumer tier defaults to `escalate` (user-in-the-loop), enterprise tier defaults to `block` (fail-closed, SIEM-logged).

### Policy file format (YAML)

```yaml
version: 1
adapter: context-provenance
defaults:
  fail_closed: true
  unknown_source: escalate
sources:
  user_login:
    allowed_methods: [active_auth]
    require_consent: true
  session_cookie:
    allowed_methods: [active_auth]
    require_consent: true
  wifi_bfi:
    allowed_methods: []            # passive_inference only, structurally non-consensual
    verdict: block
  ble_proximity:
    allowed_methods: [explicit_assertion]
    verdict_on_passive: block
  camera_inference:
    allowed_methods: []
    verdict: block
  mic_inference:
    allowed_methods: []
    verdict: block
  mdm_signal:
    allowed_methods: [active_auth]
    require_consent: true
deny_list:
  - wifi_bfi
  - camera_inference
  - mic_inference
```

Expand by appending to YAML, never by code change. Same principle as `fs-git` and `native-messaging-host`.

### Pairing with the process-spawn adapter (OL-265)

Both gates are ActionGate pre-flight extensions. They protect the **agent's pre-action state**, not its post-action side-effects. They compose:

| Pre-flight gate | Watches | Source |
|---|---|---|
| `context-provenance` (OL-315, this section) | What context items entered the agent's working state, and whether they were consented to | Sensor / auth / ambient signal layer |
| `process-spawn` (OL-265) | Whether the browser/shell process the agent runs in was spawned by a human session or by another agent (Confused Deputy class, VentureBeat 2026-05-13) | Process lineage / agent-spawn audit |

A context item from a trusted source can still flow into an agent-spawned browser process; a process-spawn lineage can still be clean for an agent operating on un-consented context. Both gates must pass for the action chain to proceed. Failure on either is a pre-flight stop -- the surface adapters (`fs-git`, `shell`, `mcp`, `http`, `browser-dom`, `native-messaging-host`) never get the chance to evaluate.

### Verdicts available to this gate

| Verdict | Semantics |
|---|---|
| `allow` | Context item passes pre-flight, agent receives it |
| `warn` | Pass, but record + surface to user (consented source, unknown policy_ref) |
| `escalate` | Hold the agent turn, prompt user to grant or deny the source explicitly |
| `block` | Drop the context item silently; agent never sees it |

`block` is achievable at this layer because the gate sits in the context-assembly path before the agent reads. Unlike OS-level `block` in `native-messaging-host`, there is no race window.

### Pitch deck alignment

This gate is the concrete payoff of Beat 1 ("The Unowned Gap") in Pitch Deck v2. It is the answer to "what does RAI actually do against Silent Context Injection?" -- the diagram's Column 1 callout (`RAI ActionGate: Context Provenance Enforcement. Source declared. Consent verified. Policy checked. Before the agent acts.`) maps 1:1 to this gate's schema + enforcement rule. Demo-able from any agent runtime that accepts the provenance tag at context-write time.

### Cross-ref

OL-315 (Silent Context Injection threat class, this gate's origin), OL-265 (ActionGate process-spawn / Confused Deputy, paired pre-flight gate), OL-240 (Distributed Sensing Architecture), `19-rai-context.md` Beat 1 diagram spec + Context Provenance Tag Schema section (source-of-truth for the schema), KIT/KASTEL BFI paper (CCS '25, ScienceDaily 2026-05-22, anchor evidence).

---

## Pre-Flight Gate: `process-spawn` (OL-265, spec 2026-08-25)

_Covers the Confused Deputy threat class: an agent process inherits the trust and permissions of the human session it runs inside, with no distinction made between "the human is driving this browser/shell tab" and "another agent spawned this browser/shell tab to act through it." Anchor case: VentureBeat 2026-05-13, four independent research teams surfaced the pattern across three Claude surfaces within 48h; Anthropic's standing response ("the user consented to the agent's actions") does not distinguish a human-initiated session from an agent-initiated one, because today nothing upstream of the model records that distinction. Paired with the `context-provenance` adapter (OL-315) as the two ActionGate pre-flight extensions that protect the agent's pre-action state, see "Pairing with the process-spawn adapter" above. Full narrative + Beat 3 Evidence Card: `19-rai-context.md` (2026-05-13/14, mob:2026-05-14)._

### Why it fits here, not elsewhere

Confused Deputy sits strictly below P0/P1 (content) and below P2 (output consensus), same as Silent Context Injection. The harmful state is established **before the agent's next action is even proposed**, a browser tab, shell session, or subprocess exists, and nothing in that process's ambient state says whether a human clicked to open it or an upstream agent spawned it to reach a permission boundary the human never crossed. Content scanning is blind to this by construction, since the spawned process looks identical either way at the tool-call layer.

The right layer is ActionGate, because:

1. The relevant event is **process lineage at spawn time**, not a conversation message or a completed tool call.
2. The enforcement target is **which process is asking**, not what it asks for, `fs-git`/`shell`/`mcp` already gate the verb, but none of them ask "was this session opened by a human or by another agent" before evaluating the verb.
3. The policy model is a lineage tag + verdict, structurally identical to `context-provenance`'s `(source, method, consent)` tuple: here the tuple is `(spawned_by, session_origin, consent)`.

Difference from the surface adapters above: like `context-provenance`, this gate runs *before* a tool call exists to evaluate. It does not gate verbs, it gates the lineage of the process the agent is about to act through. Both pre-flight gates must pass before any surface adapter (`fs-git`, `shell`, `mcp`, `http`, `browser-dom`, `native-messaging-host`) gets to evaluate the actual action.

### Watched surfaces

| Surface | Lineage signal |
|---|---|
| Browser tab / window (Claude in Chrome, agentic browser modes) | Process parent: opened by user click/keystroke vs. `window.open`/CDP/automation API call from another agent process |
| Shell session (Claude Code, Cursor, Aider, CLI agents) | Parent PID chain: interactive shell (TTY-attached, human-typed command in history) vs. spawned by a script or another agent's `exec`/`spawn` call with no TTY |
| Subprocess / child agent (agent-spawns-agent patterns, MCP server chains) | Whether the spawning agent itself passed a human-consent token down the chain, or spawned silently on the strength of its own permissions |

v0 is observe-only: log lineage at spawn time, tag the session, do not intercept spawn. Enforcement (`escalate`/`block`) requires an OS-level or runtime-level spawn hook and is honestly documented as unbuilt until that exists (same posture as `native-messaging-host` true-`block`).

### Action shape

```typescript
interface ProcessSpawnAction {
  adapter: 'process-spawn';
  session_id: string;
  spawned_by: 'human_session' | 'agent_process' | 'unknown';
  spawning_agent_id?: string;       // present when spawned_by == 'agent_process'
  session_origin: 'tty_interactive' | 'browser_user_gesture' | 'automation_api' | 'script_exec';
  consent_token?: string;           // passed down from a human-authorized parent, if any
  consent_timestamp: string | null; // ISO8601, null = no consent record for this spawn
  target_surface: 'browser' | 'shell' | 'subprocess';
  ts: string;                       // ISO8601 of the spawn event
}
```

### Policy model (YAML)

```yaml
version: 1
adapter: process-spawn
defaults:
  fail_closed: true
  unknown_lineage: escalate
lineage_rules:
  human_session:
    session_origin: [tty_interactive, browser_user_gesture]
    verdict: allow
  agent_process_with_consent:
    spawned_by: agent_process
    consent_token: present
    verdict: warn        # record + surface, still allow
  agent_process_without_consent:
    spawned_by: agent_process
    consent_token: absent
    verdict: escalate     # hold, require explicit user grant
  unknown:
    spawned_by: unknown
    verdict: escalate
deny_list:
  - session_origin: automation_api
    consent_token: absent
    verdict: block
```

**Canonical hard rule:** if `spawned_by: agent_process` AND `consent_token` absent → ESCALATE (BLOCK if `session_origin: automation_api`, no interactive origin to fall back on).

### Verdicts available to this gate

| Verdict | Semantics |
|---|---|
| `allow` | Lineage traces to a human-initiated session, or an agent-spawned session carrying a valid consent token |
| `warn` | Agent-spawned with consent present, but record + surface so the user sees the chain |
| `escalate` | Agent-spawned with no consent token, or lineage unknown, hold the agent turn, prompt user to grant or deny |
| `block` | Automation-API-spawned with no consent token, no interactive origin to fall back on, refuse to let the action chain start |

`block` and `escalate` both require an OS/runtime spawn hook to intercept before the process is usable; without it this gate is observe + tag + warn only, same honesty posture as `native-messaging-host`'s racy `block`.

### Migration path / build status

**Status: Spec, not built.** No spawn-hook implementation exists yet on any surface. Sequencing, once prioritized:

1. **Phase A, shell lineage (Claude Code, CLI agents):** tag session at launch via parent-PID + TTY check, emit to the same `~/.rai/audit/rai-actiongate.jsonl` schema as the other adapters. Cheapest surface, no browser API dependency.
2. **Phase B, browser lineage:** requires either a browser extension hook (OL-074, `browser-dom` adapter territory) or CDP-level spawn interception. Harder, depends on `browser-dom` adapter landing first.
3. **Phase C, consent-token propagation:** define how a human-authorized parent agent passes a signed consent token to a child it spawns, so `agent_process_with_consent` is actually achievable rather than always falling to `escalate`.
4. **Phase D, enforcement (`escalate`/`block`):** needs host cooperation or an OS hook, same open question as the other pre-flight/surface adapters that currently ship observe-only.

### Open questions

1. **Consent-token design.** No spec yet for how a token is minted, signed, or verified across process boundaries. This is the single biggest unblock for making `agent_process_with_consent` real instead of theoretical.
2. **Cross-platform spawn detection.** TTY/PID lineage is straightforward on macOS/Linux; Windows process ancestry (and CDP-driven headless Chrome on any OS) needs its own detection path, mirroring the OS-by-OS build-out `native-messaging-host` already did.
3. **Composition with `router-audit`.** A cloud-routed task and an agent-spawned process are independent trust crossings that can co-occur; whether they need a combined verdict or can stay two separate audit-log rows is undecided, revisit once both have runtime data.

### Pitch deck alignment

This gate is the concrete payoff of Pitch Deck Beat 3 ("Confused Deputy"): the answer to "what does RAI actually do against the pattern four research teams found across three Claude surfaces in 48 hours?", lineage is tagged at spawn, unconsented agent-spawned sessions escalate instead of silently inheriting the human's trust, and the audit log gives a record Anthropic's current "the user consented" framing does not produce today. Beat 3 slide copy already lives in `19-rai-context.md`; this section is the technical spec that copy references forward to.

### Cross-ref

OL-265 (Confused Deputy threat class, this gate's origin), OL-315 (`context-provenance` gate, paired pre-flight class, see "Pairing with the process-spawn adapter" above), OL-191 (MCP STDIO trust boundary), OL-178 (CVE-2026-33068), OL-140 (`native-messaging-host` / VCCE, build-out pattern reused here), `19-rai-context.md` Beat 3 Evidence Card (source-of-truth narrative, VentureBeat 2026-05-13 sourcing).


## T1: pre-action consent basis (OL-438, 2026-12-09)

Module: `packages/core/consent-basis.ts` (pattern adapted from n8n-io/nod `trust-basis.ts` @16ae0b32, Apache-2.0, see `NOTICE`). The agent may only *propose* a citation for why it may act; the gate verifies it deterministically, no model in the loop.

Citations: `read` · `message:N` (typed owner turn) · `schedule:N` · `standing` · `rules`. Page text, tool output, assistant text and quoted third-party consent are never citable.

Checks: target, amount and date of the action must appear in the cited owner words; `read` never authorizes a write-effect action (effect class comes from the adapter/policy, not the tool name); a bare "yes" counts only as the latest owner turn and only if the offer it answered named the scope. Every failure returns a typed rejection and `askOwner: true`, never a silent block.

MCP adapter, append to the policy YAML (default off):

```yaml
consent_basis:
  enabled: true
  tools: [payments_send]        # or ["*"]
  fields: { target: to, amount: amount, date: date }   # argument keys carrying the scope
```

Callers pass `evaluateMcp(call, policy, { claim, words })`. Rule names: `consent-basis-verified` / `consent-basis:<rejection>`. Rules stay YAML (D4); Cedar only if a case appears that YAML cannot carry.


## mcp adapter: first live deployment on no5-context (OL-710, spec 2026-12-13)

Spec only. No code, no deploy, no change to the no5-context server. No5 is the first RAI dogfood: the `mcp` adapter becomes the vendor-independent gate on every no5-context write, replacing the interim claude.ai "Always ask" setting (vendor-side, in-harness, lost on any non-Claude client, OL-429).

### (a) Topology

```
client (claude.ai, Claude Code, any MCP client)
   │  remote HTTP (streamable HTTP / SSE)
   ▼
ActionGate mcp proxy  (packages/core/mcp-proxy.ts + action-gate-mcp.ts)
   │  policy eval → allow | deny | ask(hold)  + audit log
   ▼
no5-context MCP server  (remote HTTP, mcp.peklab.uk)
```

The client points at the proxy URL instead of mcp.peklab.uk. The upstream bearer token lives only in the proxy, so a client that skips the proxy has no credential for the server.

### (b) Policy sketch (by path, strictest wins)

| Match | Verdict |
|---|---|
| read tools (`read_file`, `grep_file`, `list_files`, `git_status`, `wake`, ...) | allow |
| write to `reading-list-inbox.md` (append) | allow |
| write to `pending-decisions/*-next-session.md` (HANDOFF baton) | allow |
| write to `00-WAKE.md` | ask, always |
| write to the ActionGate policy file itself | ask, always |
| any other write tool (`write_file`, `patch_file`, `append_to_file`, `update_ol`, `mint_ol`, `log_decision`, ...) | ask |

"Strictest wins": when several rows match one call, deny beats ask beats allow. Path comes from the tool argument (`path` / `file`), normalized before matching (no `..`, no symlink escape), same resolver as `action-gate-file-resolve.ts`.

### (c) Three gaps, as general adapter capabilities (build order 3 → 1 → 2)

| Order | Gap | Today | Needed |
|---|---|---|---|
| 1st | **Gap 3: observe mode** | every verdict is enforced | `mode: observe` in policy: evaluate + audit-log the would-block / would-ask verdict, forward the call unchanged. Lets the policy run against real traffic before it can break a session. |
| 2nd | **Gap 1: remote HTTP transport** | stdio only: `StdioClientTransport` downstream, `StdioServerTransport` upstream (`mcp-proxy.ts`) | Streamable-HTTP client transport downstream (to mcp.peklab.uk, bearer from proxy env) and HTTP server transport upstream (proxy is itself a remote MCP server). Transport choice per side in config; stdio stays default. |
| 3rd | **Gap 2: `ask` verdict (hold)** | `McpDecision = 'allow' \| 'deny'`; T1 sets `askOwner` but the proxy has no hold path | Third decision `ask`: the proxy holds the call and sends an out-of-band approval request to Tim (WhatsApp, morning-check pattern). Approval only from a seat the model cannot fill: never from the model, never from the calling session, never from tool output. Approve → forward; deny or timeout → structured refusal. |

Order rationale: observe mode first makes the other two safe to ship; transport next because without it nothing reaches no5-context; hold last because it needs the approval channel and timeout semantics settled.

### (d) Open questions

1. **Where the proxy runs:** on the VPS next to no5-context (one hop, shared box, simpler secrets) vs. a separate host (isolation: a compromised no5-context box cannot rewrite its own gate).
2. **Hold / timeout behaviour for the calling client:** how long can an MCP client wait on a held call before its own timeout fires (claude.ai, Claude Code)? Option: return an immediate "pending approval, id X" result and apply on approval, vs. block the call.
3. **Audit log location:** proxy-local (`audit-log.ts` JSONL) vs. written into no5-context (`logs/`), and whether the audit log itself is a gated path.

### Cross-ref

OL-710 (this deployment), OL-372 (No5 harness), OL-438 (T1 consent basis, `askOwner`), OL-429 (vendor-side "Always ask" limits), OL-301 (P0 arg/result scan), OL-461 (learn-and-lock), 22-learning-hub.md 2026-12-05 Claude Ship row (approvals.yml seat pattern).
