/**
 * action-gate-mcp.ts — RAI ActionGate MCP adapter (L4)
 *
 * Policy engine for MCP tool invocations. Evaluates tool name + arguments
 * against a deterministic allow/blocklist before the call reaches the
 * downstream server.
 *
 * Used by the MCP proxy server (mcp-proxy.ts) to gate all tool calls.
 */

import {
  evaluateConsentBasis,
  type ConsentClaim,
  type ConsentResult,
  type ConsentWords,
  type ProposedAction,
} from './consent-basis.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type McpDecision = 'allow' | 'deny';

/**
 * OL-710 gap 3: policy mode. `enforce` (default) blocks denied calls.
 * `observe` evaluates every call, audit-logs the would-deny / would-ask
 * verdict, and forwards the call unchanged, so a policy can run against
 * real traffic before it can break a session.
 */
export type McpPolicyMode = 'enforce' | 'observe';

export interface McpVerdict {
  decision: McpDecision;
  rule: string;
  reason: string;
  /**
   * OL-438 T1: true when the call was held because its consent basis did not
   * verify. The caller should ask the owner, never drop the call silently
   * (Constitution Rules 1 + 2).
   */
  askOwner?: boolean;
  /** OL-438 T1: the consent check result, when the consent gate ran. */
  consent?: ConsentResult;
}

/** OL-438 T1: what the agent attaches to a call that needs a consent basis. */
export interface McpConsentInput {
  claim?: ConsentClaim;
  words: ConsentWords;
}

/** OL-438 T1 policy section. Default off. */
export interface McpConsentPolicy {
  enabled: boolean;
  /** Write-effect tools that need a consent basis. "*" = every tool on this server. */
  tools: Set<string>;
  /** Argument keys that carry the action's scope, checked against the owner's words. */
  fields: { target?: string; amount?: string; date?: string };
}

export interface McpToolCall {
  kind: 'mcp-tool-call';
  /** Tool name as declared by the downstream MCP server. */
  toolName: string;
  /** Arguments object passed to the tool. */
  arguments: Record<string, unknown>;
  /** The downstream MCP server identity (from policy). */
  serverName: string;
}

export interface McpPolicy {
  /** Server name this policy applies to. */
  serverName: string;
  /**
   * If true (default), tools not in allowedTools are denied.
   * If false, tools not in blockedTools are allowed.
   */
  failClosed: boolean;
  /** Tools explicitly allowed. Empty + failClosed = deny all. */
  allowedTools: Set<string>;
  /** Tools explicitly blocked (checked before allowlist). */
  blockedTools: Set<string>;
  /** Argument patterns that trigger denial. Key = tool name (or "*"), value = regex on JSON-stringified args. */
  blockedArgPatterns: Map<string, RegExp[]>;
  /**
   * OL-301: result-path P0 inspection. Every tool RESULT (and, secondarily,
   * the outbound call args) is scanned by rayScan before it reaches the
   * client. Defaults to enabled -- this is a SIGNAL layer, not enforcement;
   * see mcp-proxy.ts's scanResult()/scanCallArgs() for the honest-layer note.
   * Set `enabled: false` to opt a server out (e.g. one already scanned
   * upstream, to avoid double cost).
   */
  resultScan?: { enabled: boolean };
  /**
   * P1-lite (Haiku-class) escalation tiering, DECIDED [cc:2026-08-27] (see
   * pending-decisions/rai-next-session.md): escalation triggers ONLY on
   * results from network-enabled tools -- tools that fetch external content
   * (web, email, docs, any upstream RAI doesn't control). That is the
   * surface where "a smarter generator poisoned the upstream result" is a
   * plausible threat; escalating every P0 flag regardless of tool burns
   * Haiku-class cost on results where that threat model doesn't apply.
   * Declare tool names here, or "*" to mark every tool on this server
   * network-enabled. Empty/absent = no escalation for this server (safe
   * default -- opt in per-server, do not guess).
   */
  networkTools?: Set<string>;
  /** OL-438 T1: pre-action consent basis. Absent or enabled:false = gate unchanged. */
  consentBasis?: McpConsentPolicy;
  /** OL-710 gap 3: enforce (default) or observe. See McpPolicyMode. */
  mode?: McpPolicyMode;
}

/** OL-710 gap 3: what the proxy does with a verdict under the policy mode. */
export interface McpGateOutcome {
  /** True if the call goes to the downstream server. */
  forward: boolean;
  /** True if a non-allow verdict was let through because mode is observe. */
  observed: boolean;
  /** The verdict observe mode suppressed: ask when the consent gate held it, else deny. */
  would?: 'deny' | 'ask';
}

/** Apply the policy mode to a verdict. Pure, so the proxy branch is unit-testable. */
export function applyPolicyMode(verdict: McpVerdict, policy: McpPolicy): McpGateOutcome {
  if (verdict.decision === 'allow') return { forward: true, observed: false };
  const would = verdict.askOwner ? 'ask' : 'deny';
  if ((policy.mode ?? 'enforce') === 'observe') return { forward: true, observed: true, would };
  return { forward: false, observed: false, would };
}

/**
 * Audit-log fields for an observed (forwarded) non-allow verdict. Uses the
 * existing AuditEntry schema: decision 'warn' (the call went through), rule
 * prefixed `observe:` so `jq 'select(.rule|startswith("observe:"))'` finds them.
 */
export function observeAuditFields(
  call: McpToolCall,
  verdict: McpVerdict,
  outcome: McpGateOutcome,
  policyFile?: string,
): {
  adapter: 'mcp';
  decision: 'warn';
  rule: string;
  reason: string;
  action_summary: string;
  source: string;
  policy_file?: string;
} {
  return {
    adapter: 'mcp',
    decision: 'warn',
    rule: `observe:${verdict.rule}`,
    reason: `would-${outcome.would ?? 'deny'}: ${verdict.reason} (forwarded, mode=observe)`,
    action_summary: `${call.toolName} ${JSON.stringify(call.arguments).slice(0, 200)}`,
    source: call.serverName,
    ...(policyFile ? { policy_file: policyFile } : {}),
  };
}

/** True if this tool call needs a verified consent basis under the policy. */
export function needsConsentBasis(toolName: string, policy: McpPolicy): boolean {
  const c = policy.consentBasis;
  if (!c || !c.enabled) return false;
  return c.tools.has('*') || c.tools.has(toolName);
}

function scalarArg(args: Record<string, unknown>, key: string | undefined): string | number | undefined {
  if (!key) return undefined;
  const v = args[key];
  return typeof v === 'string' || typeof v === 'number' ? v : undefined;
}

/** Build the consent action from the call. Effect class is policy-assigned: listed tools are writes. */
export function consentActionFromCall(call: McpToolCall, policy: McpPolicy): ProposedAction {
  const fields = policy.consentBasis?.fields ?? {};
  const target = scalarArg(call.arguments, fields.target);
  const amount = scalarArg(call.arguments, fields.amount);
  const date = scalarArg(call.arguments, fields.date);
  return {
    name: call.toolName,
    effect: needsConsentBasis(call.toolName, policy) ? 'write' : 'read',
    ...(target !== undefined ? { target: String(target) } : {}),
    ...(amount !== undefined ? { amount } : {}),
    ...(date !== undefined ? { date: String(date) } : {}),
    arguments: call.arguments,
  };
}

/**
 * True if `toolName` is declared network-enabled by policy -- the gate for
 * P1-lite escalation (mcp-proxy.ts). See McpPolicy.networkTools.
 */
export function isNetworkEnabledTool(toolName: string, policy: McpPolicy): boolean {
  const tools = policy.networkTools;
  if (!tools || tools.size === 0) return false;
  return tools.has('*') || tools.has(toolName);
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

export function evaluateMcp(
  call: McpToolCall,
  policy: McpPolicy,
  consent?: McpConsentInput,
): McpVerdict {
  // 1. Blocked tools (first deny wins)
  if (policy.blockedTools.has(call.toolName)) {
    return {
      decision: 'deny',
      rule: 'tool-blocked',
      reason: `tool "${call.toolName}" is in blocklist`,
    };
  }

  // 2. Blocked argument patterns (tool-specific + wildcard)
  const argString = JSON.stringify(call.arguments);
  const patternsForTool = policy.blockedArgPatterns.get(call.toolName) ?? [];
  const patternsForAll = policy.blockedArgPatterns.get('*') ?? [];

  for (const pattern of [...patternsForTool, ...patternsForAll]) {
    if (pattern.test(argString)) {
      return {
        decision: 'deny',
        rule: 'blocked-arg-pattern',
        reason: `arguments match blocked pattern: ${pattern.source}`,
      };
    }
  }

  // 3. Fail-closed: tool must be in allowlist
  if (policy.failClosed && !policy.allowedTools.has(call.toolName)) {
    return {
      decision: 'deny',
      rule: 'tool-not-in-allowlist',
      reason: `tool "${call.toolName}" not in allowlist (fail-closed mode)`,
    };
  }

  // 4. OL-438 T1: write-effect tools need a verified consent basis (default off).
  if (needsConsentBasis(call.toolName, policy)) {
    const action = consentActionFromCall(call, policy);
    const result = evaluateConsentBasis(consent?.claim, action, consent?.words ?? {});
    if (!result.ok) {
      return {
        decision: 'deny',
        rule: `consent-basis:${result.reason}`,
        reason: `${result.detail}; ask the owner`,
        askOwner: true,
        consent: result,
      };
    }
    return {
      decision: 'allow',
      rule: 'consent-basis-verified',
      reason: `tool call permitted by policy; consent basis ${result.basis.kind}`,
      consent: result,
    };
  }

  return {
    decision: 'allow',
    rule: 'all-checks-passed',
    reason: 'tool call permitted by policy',
  };
}

// ---------------------------------------------------------------------------
// YAML policy schema + loader
// ---------------------------------------------------------------------------

export interface McpPolicyYaml {
  version: number;
  adapter: 'mcp';
  server_name: string;
  fail_closed?: boolean;
  allowed_tools?: string[];
  blocked_tools?: string[];
  /** Map of tool name (or "*") to list of regex patterns on stringified args. */
  blocked_arg_patterns?: Record<string, string[]>;
  /** OL-301: result-path P0 scan toggle. See McpPolicy.resultScan. */
  result_scan?: { enabled?: boolean };
  /** P1-lite tiering. See McpPolicy.networkTools. */
  network_tools?: string[];
  /** OL-710 gap 3: enforce (default) or observe. */
  mode?: McpPolicyMode;
  /** OL-438 T1 pre-action consent basis. Default off. */
  consent_basis?: {
    enabled?: boolean;
    tools?: string[];
    fields?: { target?: string; amount?: string; date?: string };
  };
}

export function loadMcpPolicy(doc: McpPolicyYaml): McpPolicy {
  if (doc.version !== 1) {
    throw new Error(`unsupported policy version: ${doc.version}`);
  }
  if (doc.adapter !== 'mcp') {
    throw new Error(`expected adapter "mcp", got "${doc.adapter}"`);
  }
  if (!doc.server_name) {
    throw new Error('policy missing required field "server_name"');
  }
  const mode = doc.mode ?? 'enforce';
  if (mode !== 'enforce' && mode !== 'observe') {
    throw new Error(`unsupported policy mode: ${String(doc.mode)} (expected enforce or observe)`);
  }

  const blockedArgPatterns = new Map<string, RegExp[]>();
  if (doc.blocked_arg_patterns) {
    for (const [tool, patterns] of Object.entries(doc.blocked_arg_patterns)) {
      blockedArgPatterns.set(tool, patterns.map((p) => new RegExp(p)));
    }
  }

  return {
    serverName: doc.server_name,
    failClosed: doc.fail_closed ?? true,
    allowedTools: new Set(doc.allowed_tools ?? []),
    blockedTools: new Set(doc.blocked_tools ?? []),
    blockedArgPatterns,
    resultScan: { enabled: doc.result_scan?.enabled ?? true },
    networkTools: new Set(doc.network_tools ?? []),
    mode,
    ...(doc.consent_basis
      ? {
          consentBasis: {
            enabled: doc.consent_basis.enabled ?? false,
            tools: new Set(doc.consent_basis.tools ?? []),
            fields: { ...(doc.consent_basis.fields ?? {}) },
          },
        }
      : {}),
  };
}
