# RA(I) — AI Interaction Firewall

Ambient protection for every AI interaction. Zero data leaves your device.

## Architecture

Monorepo with three packages:

| Package | What | Status |
|---|---|---|
| `packages/core` | P0 regex scanner + P1 Claude API scanner | Extracted from NanoClaw, production-proven |
| `packages/p2-agent` | Multi-agent consensus (4 independent chains) + BS Council verifiability axis | BS Council fully implemented and wired into P1, tests confirm; legacy 4-agent consensus path scaffolded/unused |
| `packages/extension` | Chromium MV3 browser extension | MVP complete, builds, ready for CWS |

## Spec files

- `docs/19-rai-context.md` — product spec, threat model, integration points
- `docs/25-rai-extension-spec.md` — browser extension architecture
- `docs/26-rai-p2-spec.md` — P2 multi-agent consensus design
- `docs/28-rai-actiongate-spec.md` — L4 agent action firewall (lifts NanoClaw Write Gate into reusable policy engine)

## Threat Layer Schema

| Layer | Label | Coverage |
|---|---|---|
| L-2 | Infrastructure / supply chain | P0 + P1 |
| L-1 | Model poisoning / drift | P0 + P1 |
| L0 | Prompt injection + unintentional exposure (incl. credential lures, hidden instructions) | P0 + P1 |
| L1 | AI-provenance (non-human-generated content; misinformation is a downstream risk path) | P1 |
| L2 | Cascade risk | P2 |
| L3 | Systemic harm | P2/P3 |
| L4 | Agent action / unauthorized side-effect (incl. agent payments + mandates, agents creating agents or schedules) | ActionGate (live: shell, mcp, http adapters) |
| L5 | Synthetic identity (impersonation of a person or org: voice, face, sender) | P0 scam signals (telegram-bot), P1 |

Canonical source: `19-rai-context.md` in no5-context. Consumer scams: impersonation = L5, content that pushes you or your agent to act = L0. Pre-AI scams can be Busted content, never a benchmark for RAI.

## Key decisions

- P0 is local regex, runs everywhere (browser, NanoClaw, API). Zero cost.
- P1 defaults to Haiku, escalates to Sonnet on low confidence (<0.65).
- P2 = BS Council verifiability axis, wired into P1. The legacy 4-chain consensus path is scaffolded, unused.
- Extension is P0-only for Free tier. P1/P2 for Pro/Premium.
- Brand: R(AI) visually (since 2026-12-20, brackets around AI), RAI in text/URLs, pronounced "Ray". Logo kit: RAI Drive "RAI Brand/01 CI/Logo R(AI)".
- Constitution: signal not verdict, optionality not protection, core stays free, the company knows nothing about the user.

## Development

```bash
npm install          # Install all workspace deps
npm run build        # Build all packages
npm run test         # Test all packages
```

Extension dev:
```bash
cd packages/extension
npm run dev          # Vite HMR
npm run build        # Production build to dist/
npm run zip          # Package for CWS upload
```
