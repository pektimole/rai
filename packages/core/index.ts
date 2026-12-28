/**
 * @rai/core barrel — public API of the RAI core package.
 *
 * Scanners:
 *   rayScan / rayCheck     - P0 regex scanner (sync, local)
 *   scanP1 / runP1Async    - P1 Claude API scanner
 *   shouldEscalateToP1     - P0 → P1 trigger logic
 *
 * Adaptive threat model (Phantom):
 *   threat-weights         - JSON weight loader
 *   scan-log               - Verdict JSONL logger
 *   phantom                - 6-step retrain loop
 *   corrections            - Cross-tier + user override detection
 *
 * ActionGate:
 *   action-gate, action-gate-shell, action-gate-mcp, policy-loader, audit-log, mcp-proxy
 */

export * from './rai-scan-p0.js';
export {
  scanP1,
  runP1Async,
  shouldEscalateToP1,
  type ScanInput,
  type ScanOutput,
  type ThreatLayerResult,
} from './rai-scan-p1.js';
export * from './threat-weights.js';
export * from './scan-log.js';
export * from './phantom.js';
export * from './corrections.js';

// ActionGate — L4 action firewall (MCP adapter for inbound connector)
export * from './action-gate-mcp.js';
export * from './consent-basis.js';

// Network Architecture — Phase 1: Private Layer
export * from './threat-signature.js';
export * from './private-layer.js';
export { runDreamPhase, distillScanLog, type DreamPhaseResult, type DreamPhaseOptions } from './dream-phase.js';
export { createIngestServer } from './ingest-server.js';

// L1 hot-reload — signed, versioned pattern manifests (OL-300)
export * from './l1-manifest.js';
export * from './l1-registry.js';
export * from './l1-store.js';
export * from './l1-controller.js';

// Learn-and-lock — policy generation pipeline (OL-461)
// Phase 1: observe (hash-chained flight recorder)
export * from './contract-recorder.js';
// Phase 2: compile (behavioral-contract inference + signing)
export * from './contract-compile.js';
// Phase 2a: live capture (fail-open bridge from the gate seams to the recorder)
export * from './contract-capture.js';
// Phase 3: shadow (dry-run replay of a candidate contract, would-block deltas)
export * from './contract-shadow.js';
// Phase 4: activate (ratify stable rules → enforce, promote via signed CAS swap)
export * from './contract-ratify.js';

// ActionGate http adapter + agent trace replay (OL-648)
export * from './action-gate-http.js';
export * from './action-gate-trace.js';

// ActionGate live egress: forward proxy in front of the http adapter (OL-659)
export * from './egress-proxy.js';

// Repo/URL pre-ingest scan -- L1 authenticity + L2 static hidden-channel scan (OL-453)
export * from './repo-scan.js';
export * from './explain.js';
