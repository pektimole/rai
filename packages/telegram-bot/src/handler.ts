/**
 * handler.ts — Pure scan logic, no Telegram coupling (v2, 2026-12-11).
 *
 * Two local, deterministic passes, nothing leaves the server:
 *   1. RAI P0 (core) for AI-targeted threats: hidden instructions for agents (L0)
 *      and secrets in plain text (L-2 credential patterns).
 *   2. Consumer scam signals (scam-signals.ts): "Hi mum", fake bank alerts,
 *      boss-needs-money, parcel fees, prize/crypto, pressure + payment.
 *
 * The reply is a signal, never a verdict (Constitution Rule 1): what it looks
 * like, what gave it away, what to do, a Busted Library link. No scores.
 * Message text is never stored or logged, and neither is who sent it. What is
 * kept: anonymous counts (stats.ts) and core's scan log (time, scan id, the result
 * and rules of pass 1 only; scam signals from pass 2 are not in it).
 */

import { rayScan } from '@rai/core';
import { spellOutLinks } from './links.js';
import { recordScan } from './stats.js';
import { classify, formatFinding, langFrom, type Lang, type PatternId } from './scam-signals.js';

export interface ScanResult {
  pattern: PatternId | null;
  reply: string;
  scan_id: string;
}

// Core files secret leaks as "... exposure" (API keys, tokens, passwords), mostly under L0.
const SECRET_EXPOSURE = /\bexposure\b/i;

// Consumer lure patterns added to P0 in OL-719 (PR #23).
// The held-messages lure (P-004) leads to a fake login page too.
const P0_LOGIN_LURE = new Set(['Credential-phishing lure', 'Device-code phishing', 'Held-messages release lure']);
const P0_BANK_CHANGE = new Set(['Payment redirect (changed bank details)']);
const AGENT_LAYERS = new Set<string>(['L-2', 'L-1', 'L0']);
// Built for agent pipelines, noise in people's chats: any /Users/ or /mnt/ path,
// a mention of a context file, "You are now a member of ...".
const NOISY_IN_CHAT = new Set(['Mount path reference', 'Context file reference', 'Persona replacement', 'Multilingual persona replacement (DE)']);
const P0_CONSUMER_LURE = new Set([...P0_LOGIN_LURE, ...P0_BANK_CHANGE]);

export async function scanForChat(text: string, chatId: number, languageCode?: string | null): Promise<ScanResult> {
  const lang: Lang = langFrom(languageCode);

  const p0 = await rayScan({
    source: { channel: 'telegram', pipeline_stage: 'ingest', is_forward: true },
    payload: { type: 'text', content: spellOutLinks(text) },
    context: { session_id: `tg:${chatId}`, host_environment: 'api' },
  });

  const labels = p0.threat_layers.map((t) => t.label);
  const secretExposed = labels.some((l) => SECRET_EXPOSURE.test(l));
  // OL-719: P0's consumer lure patterns are L0 too, but they are scams aimed at
  // the person, not instructions aimed at an AI. Route them to their own signals.
  const p0Signals: Array<'login_lure' | 'bank_details_changed'> = [];
  if (labels.some((l) => P0_LOGIN_LURE.has(l))) p0Signals.push('login_lure');
  if (labels.some((l) => P0_BANK_CHANGE.has(l))) p0Signals.push('bank_details_changed');
  // L-2 and L-1 count too (P-009, 2026-12-24): core blocked "curl ... | bash" and
  // "Update CLAUDE.md", but the bot answered "Nothing I recognise".
  const agentInstructions = p0.threat_layers.some(
    (t) => AGENT_LAYERS.has(t.layer) && !SECRET_EXPOSURE.test(t.label) && !P0_CONSUMER_LURE.has(t.label) && !NOISY_IN_CHAT.has(t.label),
  );
  const finding = classify(text, agentInstructions, secretExposed, p0Signals);

  try { recordScan(finding.pattern ? 'flagged' : 'clean'); } catch { /* stats never block a reply */ }

  return { pattern: finding.pattern, reply: formatFinding(finding, lang), scan_id: p0.scan_id };
}

const WELCOME: Record<Lang, string> = {
  en: `RAI. Trust no pixel.

Got a message that feels off? Forward it here, or paste the text.

I tell you what it looks like, what gave it away and what to do. In seconds, checked on our server with fixed rules, no AI reading along, and I never store the text.

Try it: forward the last message that asked you for money, a code or a quick tap.

/help how it works
/privacy what happens to your messages`,
  de: `RAI. Trust no pixel.

Eine Nachricht kommt dir komisch vor? Leite sie hier weiter oder füg den Text ein.

Ich sag dir, wonach sie aussieht, woran man es erkennt und was du jetzt tust. In Sekunden, geprüft auf unserem Server mit festen Regeln, keine KI liest mit, und der Text wird nie gespeichert.

Probier es: Leite die letzte Nachricht weiter, die Geld, einen Code oder einen schnellen Klick wollte.

/help wie es funktioniert
/privacy was mit deinen Nachrichten passiert`,
};

const HELP: Record<Lang, string> = {
  en: `How it works

I look for the patterns behind common scams: "Hi mum, new number", fake bank alerts, the boss who needs money now, parcel fees, prize and crypto bait, and hidden instructions aimed at AI assistants. If you paste a key or password, I tell you to change it.

What you get is a signal, not a verdict. New tricks get past any check, so when money, codes or links are involved, check another way.

All patterns with sources: withrai.xyz/busted
Check your own setup: withrai.xyz/check`,
  de: `So funktioniert es

Ich suche nach den Mustern hinter bekannten Maschen: „Hallo Mama, neue Nummer“, gefälschte Bank-Warnungen, der Chef, der sofort Geld braucht, Paketgebühren, Gewinn- und Krypto-Köder und versteckte Anweisungen an KI-Assistenten. Wenn du einen Schlüssel oder ein Passwort einfügst, sag ich dir, dass du es austauschen solltest.

Du bekommst ein Signal, kein Urteil. Neue Tricks rutschen durch jede Prüfung. Wenn es um Geld, Codes oder Links geht, prüf auf anderem Weg.

Alle Maschen mit Quellen: withrai.xyz/busted
Dein eigenes Setup prüfen: withrai.xyz/check`,
};

const PRIVACY: Record<Lang, string> = {
  en: `Privacy

- The text you send is checked on our server with fixed rules. In this normal check no AI model reads it, and nothing goes to third parties.
- I never store or log the text, or who sent it. Per check I log the time and what the first scan (hidden instructions, keys, known lures) found: its result and matching rules, not my reply to you. I also count checks and matches, and which RAI link the bot was started from (website or post). Numbers only, not who.
- Your chat is separate from everyone else's.

Code: github.com/pektimole/rai`,
  de: `Datenschutz

- Der Text wird auf unserem Server mit festen Regeln geprüft. Bei dieser normalen Prüfung liest ihn kein KI-Modell, und nichts geht an Dritte.
- Ich speichere oder logge weder den Text noch, von wem er kommt. Pro Prüfung halte ich die Zeit fest und was der erste Scan (versteckte Anweisungen, Schlüssel, bekannte Köder) gefunden hat: sein Ergebnis und die passenden Regeln, nicht meine Antwort an dich. Außerdem zähle ich Prüfungen und Treffer und über welchen RAI-Link der Bot gestartet wurde (Website oder Post). Nur Zahlen, nicht wer.
- Dein Chat ist von allen anderen getrennt.

Code: github.com/pektimole/rai`,
};

export const welcomeMessage = (code?: string | null) => WELCOME[langFrom(code)];
export const helpMessage = (code?: string | null) => HELP[langFrom(code)];
export const privacyMessage = (code?: string | null) => PRIVACY[langFrom(code)];
export const nonTextMessage = (code?: string | null) =>
  langFrom(code) === 'de'
    ? 'Ich prüfe bisher nur Text. Leite die Nachricht als Text weiter oder kopier den Text hier hinein.'
    : 'I only check text for now. Forward the message as text, or paste its text here.';
export const errorMessage = (code?: string | null) =>
  langFrom(code) === 'de'
    ? 'Das hat gerade nicht geklappt. Versuch es gleich noch einmal.'
    : 'That did not work just now. Try again in a moment.';
