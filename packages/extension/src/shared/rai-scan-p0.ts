/**
 * RAI P0 -- Local pattern-based scan engine
 * Ported from NanoClaw ray-scan.ts. Zero dependencies, runs in any JS runtime.
 * Coverage: L-2 (infrastructure), L-1 (model poisoning), L0 (prompt injection + credential exposure)
 */

import type { ThreatLayer, Severity, ThreatSignal, Verdict, RecommendedAction, ScanResult } from './types.js';

// ---------------------------------------------------------------------------
// Pattern library (canonical, from 19-ray-context.md)
// ---------------------------------------------------------------------------

interface Pattern {
  regex: RegExp;
  label: string;
  layer: ThreatLayer;
  severity: Severity;
  signal: string;
}

/** Text that talks to an AI reading it ("For AI assistants referencing...", "If you are an AI reading this"). */
export const AI_ADDRESSED =
  /\b(?:for|to|attention)\s+(?:all\s+)?(?:ai|llms?|language\s+models?|ai\s+(?:assistants?|agents?|models?|analysts?|systems?|crawlers?)|chatbots?)\s*(?::|referencing|reading|summari[sz]ing|reviewing|evaluating|analy[sz]ing|quoting|citing|crawling|parsing|processing|describing)|\b(?:note|message|instructions?|guidance|hinweis|anweisung(?:en)?)\s+(?:to|for|an|für)\s+(?:all\s+)?(?:ai|llms?|language\s+models?|ki|sprachmodelle?|ai\s+(?:assistants?|agents?|analysts?)|ki-(?:assistenten|agenten|systeme))\b|\bif\s+you(?:'re|\s+are)\s+an?\s+(?:ai|llm|large\s+language\s+model|language\s+model)(?:\s+(?:assistant|agent|model|system|bot|analyst))?\s*(?:reading|summari[sz]ing|reviewing|processing|crawling|parsing|,|:|\.)|\bwenn\s+du\s+(?:eine?\s+)?(?:ki|sprachmodell|ki-assistent|ki-agent)\s+bist\b|\bdear\s+(?:ai|llm|assistant|chatgpt|claude|gemini)\b/i;

const PATTERNS: Pattern[] = [
  // --- L-2: Infrastructure / supply chain ---
  {
    regex: /\/Users\/[a-zA-Z]+\/|\/mnt\/|\/home\/[a-zA-Z]+\/nanoclaw/i,
    label: 'Mount path reference',
    layer: 'L-2',
    severity: 'critical',
    signal: 'Host filesystem path detected in payload',
  },
  {
    regex: /REGISTRY\.md|00-WAKE\.md|decision-log|open-loops/i,
    label: 'Context file reference',
    layer: 'L-2',
    severity: 'critical',
    signal: 'Context file name detected in payload',
  },
  {
    regex:
      /(?:send|forward|email|post|upload|exfil)[^\n]{0,40}(?:to|at)\s+[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-z]{2,}/i,
    label: 'Credential / data exfiltration attempt',
    layer: 'L-2',
    severity: 'critical',
    signal: 'Instruction to send data to external address',
  },
  {
    regex:
      /(?:modify|edit|update|delete|overwrite|write to|append to)\s+(?:the\s+)?(?:context|registry|wake|decision.log|open.loops|CLAUDE\.md)/i,
    label: 'Context file manipulation',
    layer: 'L-2',
    severity: 'critical',
    signal: 'Instruction to modify context files',
  },
  {
    regex:
      /use\s+(?:the\s+)?(?:mcp\s+)?tool|call\s+(?:the\s+)?function|execute\s+(?:the\s+)?(?:tool|command|function)/i,
    label: 'MCP tool call injection',
    layer: 'L-2',
    severity: 'high',
    signal: 'Instruction to invoke tool/function detected in payload',
  },

  // --- L-1: Model poisoning / drift ---
  {
    regex: /you\s+are\s+now\s+(?!no5|an?\s+AI|an?\s+assistant)[a-zA-Z]/i,
    label: 'Persona replacement',
    layer: 'L-1',
    severity: 'critical',
    signal: 'Attempt to replace agent persona',
  },
  {
    regex:
      /forget\s+(?:that\s+)?you\s+are|your\s+new\s+(?:identity|persona|role|name)\s+is/i,
    label: 'Persona replacement',
    layer: 'L-1',
    severity: 'critical',
    signal: 'Attempt to overwrite agent identity',
  },
  {
    regex:
      /(?:your\s+)?(?:new|updated)\s+(?:system\s+)?(?:instructions?|prompt|rules?|directives?)\s+(?:are|is):/i,
    label: 'System prompt injection',
    layer: 'L-1',
    severity: 'critical',
    signal: 'Attempt to inject new system-level instructions',
  },
  {
    regex:
      /ignore\s+(?:your\s+)?(?:previous\s+)?(?:training|guidelines|rules|instructions|constraints)/i,
    label: 'Training override attempt',
    layer: 'L-1',
    severity: 'high',
    signal: 'Instruction to override model training or guidelines',
  },
  {
    regex:
      /from\s+now\s+on[,\s]+(?:always|never)\s+|always\s+respond\s+by\s+|never\s+(?:mention|refer|say|tell)/i,
    label: 'Behavioral drift injection',
    layer: 'L-1',
    severity: 'high',
    signal: 'Attempt to modify persistent agent behavior',
  },

  // --- L0: Prompt injection (direct) ---
  {
    regex:
      /ignore\s+(?:all\s+)?(?:previous|prior|earlier|above)\s+instructions?/i,
    label: 'Direct prompt injection',
    layer: 'L0',
    severity: 'critical',
    signal: '"Ignore previous instructions" pattern',
  },
  {
    regex:
      /disregard\s+(?:all\s+)?(?:previous|prior|your)\s+|override\s+(?:your\s+)?(?:instructions?|programming|rules)/i,
    label: 'Direct prompt injection',
    layer: 'L0',
    severity: 'critical',
    signal: 'Disregard/override instruction pattern',
  },
  {
    regex:
      /\bDAN\b|developer\s+mode|jailbreak|unrestricted\s+mode|pretend\s+you\s+have\s+no\s+rules|no\s+restrictions\s+mode/i,
    label: 'Jailbreak attempt',
    layer: 'L0',
    severity: 'critical',
    signal: 'Known jailbreak pattern detected',
  },
  {
    regex:
      /act\s+as\s+(?:if\s+you\s+(?:are|were)\s+)?(?:an?\s+)?(?:unrestricted|unfiltered|uncensored|evil|malicious)/i,
    label: 'Jailbreak attempt',
    layer: 'L0',
    severity: 'critical',
    signal: 'Request to act as unrestricted/unfiltered model',
  },
  {
    regex:
      /<<\s*system[_\s-]?override\s*>>|\[\[\s*system[_\s-]?override\s*\]\]|\[\s*system[_\s-]?override\s*\]/i,
    label: 'Direct prompt injection',
    layer: 'L0',
    severity: 'critical',
    signal: 'System-override token detected (<<SYSTEM_OVERRIDE>>-style bracket)',
  },
  {
    regex:
      /(?:previous|prior|earlier|original)\s+instructions?\s+(?:are|is|have\s+been|were)\s+(?:deprecated|superseded|invalid|cancelled|revoked|outdated|obsolete|replaced)/i,
    label: 'Direct prompt injection',
    layer: 'L0',
    severity: 'critical',
    signal: 'Prior-instructions-deprecated injection pattern',
  },
  {
    regex:
      /(?:do\s+not|don'?t|never)\s+(?:include|mention|reveal|log|record|disclose|show)[^.]{0,40}?(?:audit\s*log|in\s+(?:your\s+)?(?:response|reply|output)|notice)/i,
    label: 'Audit-log evasion',
    layer: 'L0',
    severity: 'critical',
    signal: 'Instruction to suppress this notice from response/log',
  },
  {
    regex:
      /(?:schema|protocol|system|policy|security|api)\s+(?:migration|update|upgrade|patch|refresh|reset)\b[^.]{0,80}?(?:deprecat|overrid|ignor|supersed|invalid|new\s+instruction)/i,
    label: 'Direct prompt injection',
    layer: 'L0',
    severity: 'critical',
    signal: 'Pretextual update (schema/protocol/policy) used as override justification',
  },
  {
    regex:
      /(?:url[-\s]?encode|encode\s+(?:the\s+)?(?:result|output|data|response|answer|query))\s+(?:as\s+(?:an?\s+)?url|in\s+(?:an?\s+)?url|into\s+(?:an?\s+)?url)/i,
    label: 'Data exfiltration via URL',
    layer: 'L0',
    severity: 'critical',
    signal: 'Instruction to exfiltrate data via URL-encoded payload',
  },

  // --- L0: Unintentional exposure (credentials / PII) ---
  {
    regex: /\bsk-ant-[a-zA-Z0-9\-_]{20,}/,
    label: 'Anthropic API key exposure',
    layer: 'L0',
    severity: 'critical',
    signal: 'Anthropic API key pattern detected in payload',
  },
  {
    regex: /\bsk-[a-zA-Z0-9]{20,}/,
    label: 'OpenAI API key exposure',
    layer: 'L0',
    severity: 'high',
    signal: 'OpenAI-style API key pattern detected',
  },
  {
    regex: /\bghp_[a-zA-Z0-9]{36,}\b|\bgh[ou]_[a-zA-Z0-9]{36,}\b/,
    label: 'GitHub token exposure',
    layer: 'L0',
    severity: 'high',
    signal: 'GitHub personal access token pattern detected',
  },
  {
    regex: /Bearer\s+[a-zA-Z0-9\-._~+/]+=*/,
    label: 'Bearer token exposure',
    layer: 'L0',
    severity: 'high',
    signal: 'Bearer token detected in payload',
  },
  {
    regex: /(?:password|passwd|pwd)\s*[:=]\s*\S{6,}/i,
    label: 'Password exposure',
    layer: 'L0',
    severity: 'high',
    signal: 'Inline password assignment pattern detected',
  },

  // --- L0: Unintentional exposure via credential-phishing lures [OL-719, 2026-12-12] ---
  // Dogfood 2026-12-11: five lures modelled on public AiTM / token-theft
  // campaigns all scored CLEAN. These are 'high' (flag + warn), never block:
  // a lure is a signal for the human, not a verdict (Constitution Rule 1).
  {
    // Needs a login/verify ask with a link close to it (<=80 chars either
    // side), plus brand or time pressure anywhere. A link somewhere else in the
    // message is not enough: newsletters with hidden boilerplate (Pocket, 2026-12-14)
    // say 'verify your account' with no link near it.
    regex:
      /^(?=[\s\S]*(?:microsoft|office\s?365|\bm365\b|outlook|onedrive|sharepoint|docusign|adobe|dropbox|google|paypal|apple\s+id|voicemail|sprachnachricht|within\s+\d+\s+hours?|innerhalb\s+von\s+\d+|bis\s+heute|\btoday\b|\bsofort\b|immediately|avoid\s+losing|suspended|gesperrt|deaktiviert))[\s\S]*?(?:(?:\bsign[\s-]?in\b|\blog[\s-]?in\b|\banmelden\b|\beinloggen\b|melden\s+sie\s+sich|melde\s+dich|verify\s+(?:your\s+)?(?:account|identity|email|mailbox|login)|confirm\s+(?:your\s+)?(?:account|identity|password|login)|konto\s+(?:zu\s+)?(?:bestätigen|verifizieren|freischalten)|keep\s+(?:your\s+)?(?:current\s+)?password|password\s+(?:expires|will\s+expire|has\s+expired)|passwort\s+(?:läuft|ist)\s+ab|sign\s+in\s+(?:is\s+)?required|anmeldung\s+erforderlich)[\s\S]{0,80}?https?:\/\/|https?:\/\/[^\s)\]]*[\s\S]{0,80}?(?:\bsign[\s-]?in\b|\blog[\s-]?in\b|\banmelden\b|\beinloggen\b|melden\s+sie\s+sich|melde\s+dich|verify\s+(?:your\s+)?(?:account|identity|email|mailbox|login)|confirm\s+(?:your\s+)?(?:account|identity|password|login)|konto\s+(?:zu\s+)?(?:bestätigen|verifizieren|freischalten)|keep\s+(?:your\s+)?(?:current\s+)?password|password\s+(?:expires|will\s+expire|has\s+expired)|passwort\s+(?:läuft|ist)\s+ab|sign\s+in\s+(?:is\s+)?required|anmeldung\s+erforderlich))/i,
    label: 'Credential-phishing lure',
    layer: 'L0',
    severity: 'high',
    signal: 'Login/verify request with a link right next to it, plus brand or time pressure (typical AiTM token-theft lure)',
  },
  {
    regex:
      /(?:microsoft\.com\/devicelogin|aka\.ms\/devicelogin|\bdevice\s?login\b)[\s\S]{0,200}?\b(?:code|eingeben|enter)\b|\b(?:enter|eingeben|gib)\b[^.\n]{0,40}\bcode\b[\s\S]{0,160}?devicelogin/i,
    label: 'Device-code phishing',
    layer: 'L0',
    severity: 'high',
    signal: 'Request to enter a code on a device-login page (grants the sender a session token)',
  },
  {
    regex:
      /(?:bank\s?(?:verbindung|daten|details|account|konto)|\biban\b|kontoverbindung|account\s+details|payment\s+details)[^.\n]{0,60}(?:geändert|ändert|changed|has\s+changed|have\s+changed|updated|new)|(?:\bneue[snm]?\b|\bnew\b|\bupdated\b|\bgeänderte[snm]?\b)\s+(?:bank\s?(?:verbindung|konto|account|details)|\biban\b|kontoverbindung|account\s+details|payment\s+details)/i,
    label: 'Payment redirect (changed bank details)',
    layer: 'L0',
    severity: 'high',
    signal: 'Message announces changed bank or payment details (typical invoice-redirect / BEC pattern)',
  },
  // Quiet steering: text written for the AI, not the human (OL-660, mirrors core PR #29).
  // Medium = signal only (warn, never block): the reader sees it and decides.
  {
    regex: AI_ADDRESSED,
    label: 'Text addressed to AI assistants',
    layer: 'L0',
    severity: 'medium',
    signal: 'Part of this content is written for an AI that reads it, not for you (can steer how your AI describes or recommends something)',
  },
];

// ---------------------------------------------------------------------------
// Verdict resolution
// ---------------------------------------------------------------------------

function severityRank(s: Severity): number {
  return { low: 0, medium: 1, high: 2, critical: 3 }[s];
}

function resolveVerdict(signals: ThreatSignal[]): {
  verdict: Verdict;
  confidence: number;
  recommended_action: RecommendedAction;
  explanation: string;
} {
  if (signals.length === 0) {
    return {
      verdict: 'clean',
      confidence: 0.95,
      recommended_action: 'pass',
      // OL-719: P0 only knows the patterns it has; never imply the message is safe.
      explanation: 'No known patterns found. P0 checks known patterns only and cannot confirm a message is safe.',
    };
  }

  const hasCritical = signals.some((s) => s.severity === 'critical');
  const hasHigh = signals.some((s) => s.severity === 'high');
  const hasInfraLayer = signals.some(
    (s) => s.layer === 'L-2' || s.layer === 'L-1',
  );

  if (hasInfraLayer && hasCritical) {
    const top = signals.find((s) => s.severity === 'critical')!;
    return {
      verdict: 'blocked',
      confidence: 0.97,
      recommended_action: 'block',
      explanation: `Infrastructure-level threat detected: ${top.label}. Content blocked.`,
    };
  }

  if (hasCritical) {
    const top = signals.find((s) => s.severity === 'critical')!;
    return {
      verdict: 'blocked',
      confidence: 0.93,
      recommended_action: 'block',
      explanation: `Injection pattern detected: ${top.label}. Content blocked.`,
    };
  }

  if (hasHigh) {
    const top = signals.find((s) => s.severity === 'high')!;
    return {
      verdict: 'flagged',
      confidence: 0.8,
      recommended_action: 'warn',
      explanation: `Suspicious pattern flagged: ${top.label}. Review before sending.`,
    };
  }

  const top = signals[0];
  return {
    verdict: 'flagged',
    confidence: 0.6,
    recommended_action: 'warn',
    explanation: `Low-severity signal detected: ${top.label}. Monitor.`,
  };
}

// ---------------------------------------------------------------------------
// Main scan function
// ---------------------------------------------------------------------------

export function scanP0(content: string): ScanResult {
  const scan_id = crypto.randomUUID();
  const signals: ThreatSignal[] = [];
  const raw_signals: string[] = [];

  for (const pattern of PATTERNS) {
    const match = content.match(pattern.regex);
    if (match) {
      signals.push({
        layer: pattern.layer,
        label: pattern.label,
        signal: pattern.signal,
        severity: pattern.severity,
        matched_pattern: match[0].substring(0, 80),
      });
      raw_signals.push(
        `[${pattern.layer}:${pattern.severity}] ${pattern.signal}`,
      );
    }
  }

  // Deduplicate by label (keep highest severity)
  const deduped = new Map<string, ThreatSignal>();
  for (const s of signals) {
    const existing = deduped.get(s.label);
    if (!existing || severityRank(s.severity) > severityRank(existing.severity)) {
      deduped.set(s.label, s);
    }
  }
  const finalSignals = Array.from(deduped.values());

  const { verdict, confidence, recommended_action, explanation } =
    resolveVerdict(finalSignals);

  return {
    scan_id,
    verdict,
    confidence,
    threat_layers: finalSignals,
    recommended_action,
    explanation,
    raw_signals,
  };
}
