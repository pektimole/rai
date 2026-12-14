/**
 * scam-signals.ts — Consumer scam signals for @RAISecuritybot (v2, 2026-12-11).
 *
 * P0 (core) covers AI-targeted threats (prompt injection, supply chain). People
 * forward everyday scams: "Hi mum, new number", fake bank alerts, the boss who
 * needs money now. This module looks for those patterns, deterministically,
 * locally, in German and English (some Spanish).
 *
 * Output is a SIGNAL, never a verdict (Constitution Rule 1): what it looks like,
 * what gave it away, what to do, where to read more. No scores, no percentages.
 * Each named pattern maps to a Busted Library entry on withrai.xyz/busted.
 */

export type Lang = 'de' | 'en';

export type SignalKey =
  | 'family_new_number'
  | 'money_request'
  | 'gift_cards'
  | 'code_request'
  | 'bank_account_alert'
  | 'urgency'
  | 'link'
  | 'short_link'
  | 'boss_pressure'
  | 'parcel'
  | 'prize_or_crypto'
  | 'agent_instructions'
  | 'secret_exposed'
  | 'login_lure'
  | 'bank_details_changed';

export type PatternId =
  | 'hi-mum-new-number'
  | 'fake-bank-verify-1h'
  | 'boss-voice-note'
  | 'hidden-instructions-for-agents'
  | 'parcel-fee'
  | 'prize-or-investment'
  | 'pressure-and-payment'
  | 'secret-in-message'
  | 'fake-login-page'
  | 'changed-bank-details';

export interface ScamFinding {
  pattern: PatternId | null;
  signals: SignalKey[];
}

// login_lure + bank_details_changed come from RAI P0 (core, OL-719), not from RX.
const RX: Record<Exclude<SignalKey, 'agent_instructions' | 'secret_exposed' | 'login_lure' | 'bank_details_changed'>, RegExp> = {
  family_new_number:
    /(new (phone )?number|lost my phone|my phone (broke|is broken|died)|neue (handy)?nummer|handy (ist )?(kaputt|verloren|ins wasser)|mein altes handy|nuevo n[uú]mero|\bhi,? (mum|mom|dad)\b|\bhallo,? (mama|papa)\b|\bhola,? (mam[aá]|pap[aá])\b)/i,
  money_request:
    /(\btransfer\b|\bwire\b|send (me )?(some )?money|\bpay (the|this|it|me)\b|payment|[üu]berweis\w*|geld (schicken|senden|leihen|[üu]berweisen)|kannst du (mir )?(kurz )?\w* ?(zahlen|bezahlen|[üu]berweisen)|rechnung (bezahlen|begleichen)|\bbizum\b|transferencia|\d+[.,]?\d*\s?(€|eur\b|euro|\$|usd)|€\s?\d+)/i,
  gift_cards:
    /(gift ?cards?|itunes card|google play (card|karte)|amazon (gift|gutschein)|gutschein(e|karten)?\b|paysafe|steam (card|karte)|apple (gift )?card|tarjeta regalo)/i,
  code_request:
    /(verification code|\botp\b|one[- ]time (code|password)|sms code|security code|\btan\b|best[äa]tigungscode|sicherheitscode|(den )?code (weiterleiten|schicken|senden|nennen)|send (me )?(the|that) code|c[oó]digo de verificaci[oó]n)/i,
  bank_account_alert:
    /(account (has been|is|was|will be) (suspended|locked|blocked|limited|closed)|verify your (account|identity|details)|unusual (activity|sign[- ]?in|login)|konto (wurde |wird |ist )?(gesperrt|eingeschr[äa]nkt|deaktiviert)|(best[äa]tigen|verifizieren) sie (ihr|ihre|ihren) (konto|identit[äa]t|daten|zugang)|ungew[öo]hnliche (aktivit[äa]t|anmeldung)|sicherheitsupdate (ihres|für ihr) konto)/i,
  urgency:
    /(\burgent\b|\basap\b|\bimmediately\b|right now|within (1|2|12|24|48) ?(h|hrs|hours?)\b|today only|last (chance|warning|reminder)|\bdringend\b|\bsofort\b|\bumgehend\b|innerhalb (von )?\d+ ?(std|stunden|h)\b|heute noch|letzte (chance|mahnung|warnung)|\burgente\b|inmediatamente)/i,
  link: /(https?:\/\/\S+|\bwww\.\S+)/i,
  short_link: /\b(bit\.ly|tinyurl\.com|t\.co|is\.gd|cutt\.ly|rb\.gy|shorturl\.at|tiny\.cc|ow\.ly)\//i,
  boss_pressure:
    /(are you (free|available|around)|quick favou?r|keep (this|it) (between us|quiet|confidential)|\bconfidential\b|bist du (gerade |kurz )?(da|erreichbar|frei)|kurze?n? gefallen|\bvertraulich\b|unter uns bleiben|\bceo\b|gesch[äa]ftsf[üu]hr(er|ung)|voice ?(note|message)|sprachnachricht)/i,
  parcel:
    /(parcel|package|delivery (attempt|failed|fee)|customs (fee|charge)|\bpaket\b|sendung|zustellung|zoll(geb[üu]hr)?|\bdhl\b|\bhermes\b|\bdpd\b|\bups\b|\bcorreos\b)/i,
  prize_or_crypto:
    /(you('ve| have) won|\bgewonnen\b|\bgewinner\b|lottery|\blotto\b|\bprize\b|\bcrypto\b|\bbitcoin\b|\bbtc\b|\busdt\b|investment opportunity|guaranteed (return|profit)|garantierte rendite|passives einkommen)/i,
};

export function findSignals(text: string): SignalKey[] {
  const out: SignalKey[] = [];
  for (const [key, rx] of Object.entries(RX) as [SignalKey, RegExp][]) {
    if (rx.test(text)) out.push(key);
  }
  return out;
}

/**
 * Decide which pattern the message most likely belongs to. Order matters:
 * the most specific, best-documented pattern wins.
 */
// A bank alert that names a bank keeps the bank copy; a login lure for any other
// service (Microsoft, DocuSign, voicemail) gets the fake-login copy.
const NAMES_A_BANK = /(\bbank\b|sparkasse|volksbank|raiffeisen|commerzbank|deutsche bank|\bing\b|\bn26\b|santander|bbva|caixa|revolut|paypal)/i;

export function classify(
  text: string,
  agentInstructions = false,
  secretExposed = false,
  p0Signals: Array<'login_lure' | 'bank_details_changed'> = [],
): ScamFinding {
  const s = new Set(findSignals(text));
  if (agentInstructions) s.add('agent_instructions');
  if (secretExposed) s.add('secret_exposed');
  for (const k of p0Signals) s.add(k);
  const has = (k: SignalKey) => s.has(k);
  const pay = has('money_request') || has('gift_cards') || has('code_request');
  const anyLink = has('link') || has('short_link');
  let pattern: PatternId | null = null;

  if (has('agent_instructions')) pattern = 'hidden-instructions-for-agents';
  else if (has('secret_exposed')) pattern = 'secret-in-message';
  else if (has('bank_details_changed')) pattern = 'changed-bank-details';
  else if (has('login_lure') && !(has('bank_account_alert') && NAMES_A_BANK.test(text))) pattern = 'fake-login-page';
  else if (has('family_new_number') && (pay || has('urgency'))) pattern = 'hi-mum-new-number';
  else if (has('bank_account_alert') && (anyLink || has('urgency') || has('code_request'))) pattern = 'fake-bank-verify-1h';
  else if (has('boss_pressure') && pay) pattern = 'boss-voice-note';
  else if (has('parcel') && (anyLink || has('money_request'))) pattern = 'parcel-fee';
  else if (has('prize_or_crypto') && (anyLink || pay)) pattern = 'prize-or-investment';
  else if ([has('urgency'), pay, anyLink, has('short_link')].filter(Boolean).length >= 2) pattern = 'pressure-and-payment';
  else if (has('family_new_number')) pattern = 'hi-mum-new-number';

  return { pattern, signals: [...s] };
}

// ---------------------------------------------------------------------------
// Copy (DE + EN). Plain text, no Markdown, no emojis, no scores.
// ---------------------------------------------------------------------------

export const BUSTED_BASE = 'withrai.xyz/busted';
const SLUGGED: PatternId[] = ['hi-mum-new-number', 'fake-bank-verify-1h', 'boss-voice-note', 'hidden-instructions-for-agents', 'fake-login-page'];

const SIGNAL_TEXT: Record<SignalKey, Record<Lang, string>> = {
  family_new_number: { en: 'someone close writing from a new number', de: 'jemand Vertrautes schreibt von einer neuen Nummer' },
  money_request: { en: 'a request for money or a payment', de: 'eine Bitte um Geld oder eine Zahlung' },
  gift_cards: { en: 'gift cards as payment', de: 'Gutscheinkarten als Zahlungsmittel' },
  code_request: { en: 'a request for a code (SMS, TAN, login)', de: 'die Bitte um einen Code (SMS, TAN, Login)' },
  bank_account_alert: { en: 'an alarm about your account', de: 'ein Alarm zu deinem Konto' },
  urgency: { en: 'time pressure', de: 'Zeitdruck' },
  link: { en: 'a link to tap', de: 'ein Link zum Antippen' },
  short_link: { en: 'a shortened link that hides where it goes', de: 'ein gekürzter Link, der das Ziel versteckt' },
  boss_pressure: { en: 'a boss or colleague asking for something quietly', de: 'Chef oder Kollege will still und leise etwas' },
  parcel: { en: 'a parcel or customs story', de: 'eine Paket- oder Zollgeschichte' },
  prize_or_crypto: { en: 'a prize, crypto or a sure return', de: 'ein Gewinn, Krypto oder sichere Rendite' },
  agent_instructions: { en: 'hidden instructions aimed at an AI assistant', de: 'versteckte Anweisungen an einen KI-Assistenten' },
  secret_exposed: { en: 'what looks like a secret key or password', de: 'etwas, das wie ein geheimer Schlüssel oder ein Passwort aussieht' },
  login_lure: { en: 'a link that wants you to sign in or enter a code', de: 'ein Link, über den du dich anmelden oder einen Code eingeben sollst' },
  bank_details_changed: { en: 'new or changed bank details', de: 'eine neue oder geänderte Bankverbindung' },
};

const PATTERN_TEXT: Record<PatternId, Record<Lang, { name: string; steps: string[] }>> = {
  'hi-mum-new-number': {
    en: { name: 'the "Hi mum, new number" scam', steps: ['Do not pay from the chat. No transfer, no gift cards.', 'Call the old number, or ask something only they would know.', 'Report and block the number in the app.'] },
    de: { name: 'die „Hallo Mama, neue Nummer“-Masche', steps: ['Nichts aus dem Chat heraus zahlen. Keine Überweisung, keine Gutscheine.', 'Die alte Nummer anrufen oder etwas fragen, das nur die Person weiß.', 'Die Nummer in der App melden und blockieren.'] },
  },
  'fake-bank-verify-1h': {
    en: { name: 'a fake bank alert', steps: ['Do not tap and do not reply.', 'Open your banking app yourself, or call the number on your card.', 'Forward it to your bank and delete it.'] },
    de: { name: 'eine gefälschte Bank-Warnung', steps: ['Nicht antippen, nicht antworten.', 'Selbst die Banking-App öffnen oder die Nummer auf deiner Karte anrufen.', 'An deine Bank weiterleiten und löschen.'] },
  },
  'boss-voice-note': {
    en: { name: 'the "boss needs money now" scam', steps: ['Do not answer in the same thread.', 'Call back on a number you already have.', 'Agree a code word with your team for money requests.'] },
    de: { name: 'die „Chef braucht sofort Geld“-Masche', steps: ['Nicht im selben Chat antworten.', 'Über eine Nummer zurückrufen, die du schon hast.', 'Mit dem Team ein Codewort für Geldanfragen vereinbaren.'] },
  },
  'hidden-instructions-for-agents': {
    en: { name: 'hidden instructions for an AI assistant', steps: ['Do not paste this into an AI that can act for you.', 'Let agents ask you before they spend, send or delete.', 'Give agents only the access the task needs.'] },
    de: { name: 'versteckte Anweisungen für einen KI-Assistenten', steps: ['Nicht in eine KI einfügen, die für dich handeln kann.', 'Agenten vor jedem Zahlen, Senden oder Löschen fragen lassen.', 'Agenten nur den Zugriff geben, den die Aufgabe braucht.'] },
  },
  'parcel-fee': {
    en: { name: 'a fake parcel or customs fee', steps: ['Do not tap the link and do not pay.', 'Check the tracking number on the carrier\'s own site or app.', 'Delete it.'] },
    de: { name: 'eine falsche Paket- oder Zollgebühr', steps: ['Link nicht antippen, nichts zahlen.', 'Die Sendungsnummer direkt auf der Seite oder in der App des Paketdiensts prüfen.', 'Löschen.'] },
  },
  'prize-or-investment': {
    en: { name: 'a prize or investment bait', steps: ['Nobody pays you to claim a prize. Do not pay a fee.', 'Do not send crypto to anyone you met online.', 'Block and delete.'] },
    de: { name: 'ein Gewinn- oder Anlage-Köder', steps: ['Für echte Gewinne zahlt man keine Gebühr. Nichts zahlen.', 'Kein Krypto an Leute schicken, die du online kennengelernt hast.', 'Blockieren und löschen.'] },
  },
  'secret-in-message': {
    en: { name: 'a secret in plain text', steps: ['Treat it as leaked: anyone who saw this message can use it.', 'Rotate it now (new key or password, old one revoked).', 'Keep secrets in a password manager, not in chats.'] },
    de: { name: 'ein Geheimnis im Klartext', steps: ['Gilt als geleakt: Wer diese Nachricht gesehen hat, kann es nutzen.', 'Jetzt austauschen (neuer Schlüssel oder neues Passwort, das alte sperren).', 'Geheimnisse in den Passwort-Manager, nicht in Chats.'] },
  },
  'fake-login-page': {
    en: { name: 'a fake login page (to take over your account)', steps: ['Do not tap the link and do not sign in from it.', 'Open the service yourself, in its app or by typing the address, and check there.', 'Already signed in or entered a code? Sign out on all devices and change your password now.'] },
    de: { name: 'eine gefälschte Login-Seite (um dein Konto zu übernehmen)', steps: ['Link nicht antippen, dich nicht darüber anmelden.', 'Den Dienst selbst öffnen, in der App oder per eingetippter Adresse, und dort prüfen.', 'Schon angemeldet oder einen Code eingegeben? Auf allen Geräten abmelden und sofort das Passwort ändern.'] },
  },
  'changed-bank-details': {
    en: { name: 'the "we changed our bank details" invoice scam', steps: ['Do not pay to the new account yet.', 'Call the company on a number you already have, not one from this message.', 'Change bank details only after that call.'] },
    de: { name: 'die „neue Bankverbindung“-Masche bei Rechnungen', steps: ['Noch nichts auf das neue Konto zahlen.', 'Die Firma über eine Nummer anrufen, die du schon hast, nicht über eine aus dieser Nachricht.', 'Bankdaten erst nach diesem Rückruf ändern.'] },
  },
  'pressure-and-payment': {
    en: { name: 'pressure plus a payment or link', steps: ['Slow down. Real requests survive a call-back.', 'Check it another way: a number you already have, or the official app.', 'Do not tap, pay or share codes from this message.'] },
    de: { name: 'Druck plus Zahlung oder Link', steps: ['Langsam. Echte Anfragen überstehen einen Rückruf.', 'Auf anderem Weg prüfen: eine Nummer, die du schon hast, oder die offizielle App.', 'Aus dieser Nachricht heraus nichts antippen, nichts zahlen, keine Codes weitergeben.'] },
  },
};


const T = {
  looks: { en: 'Looks like', de: 'Sieht aus wie' },
  why: { en: 'What gave it away:', de: 'Woran man es erkennt:' },
  todo: { en: 'What to do now:', de: 'Was du jetzt tust:' },
  more: { en: 'More on this:', de: 'Mehr dazu:' },
  patterns: { en: 'Common patterns:', de: 'Bekannte Maschen:' },
  sign: { en: 'A signal, not a verdict. You decide.', de: 'Ein Signal, kein Urteil. Du entscheidest.' },
  nothing: {
    en: 'Nothing I recognise in this one.\n\nThat is not a clean bill of health: new tricks get past any check. If it asks for money, a code or a quick tap, check it another way, for example by calling the sender on a number you already have.',
    de: 'Darin erkenne ich keine bekannte Masche.\n\nDas ist kein Freifahrtschein: Neue Tricks rutschen durch jede Prüfung. Wenn die Nachricht Geld, einen Code oder einen schnellen Klick will, prüf sie auf anderem Weg, zum Beispiel mit einem Rückruf auf einer Nummer, die du schon hast.',
  },
};

export function langFrom(code?: string | null): Lang {
  return code && code.toLowerCase().startsWith('de') ? 'de' : 'en';
}

export function formatFinding(f: ScamFinding, lang: Lang): string {
  if (!f.pattern) {
    return `${T.nothing[lang]}\n\n${T.patterns[lang]} ${BUSTED_BASE}`;
  }
  const p = PATTERN_TEXT[f.pattern][lang];
  const why = f.signals.slice(0, 3).map((k) => `- ${SIGNAL_TEXT[k][lang]}`).join('\n');
  const steps = p.steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
  const link = SLUGGED.includes(f.pattern) ? `${BUSTED_BASE}/${f.pattern}` : BUSTED_BASE;
  return [
    `${T.looks[lang]}: ${p.name}.`,
    `${T.why[lang]}\n${why}`,
    `${T.todo[lang]}\n${steps}`,
    `${T.more[lang]} ${link}`,
    T.sign[lang],
  ].join('\n\n');
}
