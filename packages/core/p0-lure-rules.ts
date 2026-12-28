/**
 * Credential-phishing and payment-redirect rules, built from named parts.
 *
 * Identical copies live in packages/core, packages/extension/src/shared and
 * packages/mobile-pwa/src/scanner (a core test compares them).
 *
 * Two rules for editing this file:
 * - No reassurance exceptions. Phrases such as "have not changed", "ignore this
 *   email" or "if this was you" must never switch a signal off: an attacker can
 *   type them too.
 * - Keep the syntax portable to Python `re` (no lookbehind, no named groups):
 *   the patterns are exported to the Open WebUI function.
 */

const any = (...parts: RegExp[]): string => `(?:${parts.map((p) => p.source).join('|')})`;

// ---------------------------------------------------------------------------
// Login lure
// ---------------------------------------------------------------------------

// A brand counts when the text names it, not when it is only the real domain of
// a link (docs.google.com). Lookalikes such as google.com.evil.net still count.
const BRAND = `${any(
  /microsoft/, /office\s?365/, /\bm365\b/, /outlook/, /onedrive/, /sharepoint/, /docusign/,
  /adobe/, /dropbox/, /google/, /paypal/, /apple\s+id/,
)}(?!\\.(?:com|de|net)(?![\\w@:-]|\\.\\w|\\/(?:url|amp)\\b))`;

// "today" alone is not pressure ("the site is up today"). It needs a deadline or
// a direct ask next to it. "ab sofort" means "from now on" ("Ihre Rechnung steht ab
// sofort bereit"), not a deadline, so "sofort" counts only after another word or
// at the start of a sentence [P-024, 2026-12-28].
const SOFORT = /(?:^|[^\wäöüß\s])\s*sofort\b|(?:^|[^\wäöüß])(?!ab\s)[\wäöüß]+\s+sofort\b/;
const PRESSURE = any(
  /voicemail/, /sprachnachricht/, /within\s+\d+\s+hours?/, /innerhalb\s+von\s+\d+/,
  /bis\s+heute/, SOFORT, /immediately/, /avoid\s+losing/, /suspended/, /gesperrt/, /deaktiviert/,
  /\b(?:by|until|before|expir\w+|ends?|due|only|act|must|required?|sign[\s-]?in|log[\s-]?in|verify|confirm)\b[^.!?\n]{0,30}\btoday\b/,
  /\btoday\b[^.!?\n]{0,30}\b(?:only|or|to\s+(?:keep|avoid|restore|prevent))\b/,
);

// Always about an account.
const LOGIN_ASK = any(
  /\bsign[\s-]?in\b/, /\blog[\s-]?in\b/, /\beinloggen\b/,
  /verify\s+(?:your\s+)?(?:account|identity|email|mailbox|login)/,
  /confirm\s+(?:your\s+)?(?:account|identity|password|login)/,
  /konto\s+(?:zu\s+)?(?:bestätigen|verifizieren|freischalten)/,
  /keep\s+(?:your\s+)?(?:current\s+)?password/,
  /password\s+(?:expires|will\s+expire|has\s+expired)/,
  /passwort\s+(?:läuft|ist)\s+ab/,
);

// German "anmelden" also means signing up for an event, and "melde dich" without
// the closing "an" just means "get in touch". So "an" has to end the clause, and
// the message has to be about an account (ACCOUNT_CONTEXT).
const ANMELDEN_ASK = any(
  /\banmelden\b/, /anmeldung\s+erforderlich/,
  /(?:melden\s+sie\s+sich|melde\s+dich)(?=(?:[^.!?\n]|[.!?](?=\S)|\n(?!\s*\n)){0,120}?\san(?:\s*(?:[.,:;!?)\u2013-]|$)|\s+(?:und|um|unter|hier|https?:)))/,
);
const ACCOUNT_CONTEXT = `(?:${any(
  /konto/, /account/, /passwor[td]/, /kennwort/, /postfach/, /mailbox/, /zugang/, /zugriff/, /\blog[\s-]?in\b/,
  /gesperrt/, /sperrung/, /deaktiviert/, /identität/, /anmeldedaten/, /online-?banking/, /verifizier/,
)}|${BRAND})`;

// Sign-in hosts run by the brands themselves. An allowlist on purpose: hosts where
// anyone can publish (docs/forms/sites.google.com, *.sharepoint.com, Dropbox shares)
// and redirectors (google.com/url) are not on it.
const GENUINE_SITE = `${any(
  /(?:(?:www|accounts|myaccount|mail|calendar|analytics|ads|meet|admin|support)\.)?google\.com/,
  /(?:(?:www|login|account|myaccount|support|admin|teams)\.)?microsoft\.com/,
  /login\.microsoftonline\.com/, /(?:(?:www|portal|outlook)\.)?office\.com/, /(?:login|account|outlook)\.live\.com/,
  /(?:www\.)?outlook\.com/, /(?:(?:www|appleid|account|support)\.)?apple\.com/, /(?:www\.)?icloud\.com/,
  /(?:www\.)?paypal\.(?:com|de)/, /(?:(?:www|account|app)\.)?docusign\.(?:com|net)/,
  /(?:(?:www|account)\.)?adobe\.com/, /(?:www\.)?dropbox\.com(?!\/(?:s|sh|scl|t|l)\/)/,
)}(?![\\w@:-]|\\.\\w|\\/(?:url|amp)\\b)`;
const OTHER_LINK = `(?:http:\\/\\/|https:\\/\\/(?!${GENUINE_SITE}))`;

// The ask has to sit next to a link (<=80 chars either side). Newsletters with
// hidden boilerplate say 'verify your account' with no link near it.
const nearLink = (ask: string): string =>
  `(?:${ask}[\\s\\S]{0,80}?https?:\\/\\/|https?:\\/\\/[^\\s)\\]]*[\\s\\S]{0,80}?${ask})`;
const has = (part: string): string => `(?=[\\s\\S]*${part})`;

/**
 * Flags an account login ask next to a link when the message also has
 * (a) time or loss pressure, or (b) a brand name plus any link that is not that
 * brand's own site. For (b) the link may be anywhere, so a genuine link next to
 * the ask cannot hide a fake one further down.
 */
export const CREDENTIAL_LURE = new RegExp(
  // Cheapest check first: no link, no lure. PRESSURE is tested once for both of its branches.
  `^(?=[\\s\\S]*https?:\\/\\/)(?:${has(PRESSURE)}(?:[\\s\\S]*?${nearLink(LOGIN_ASK)}` +
    `|${has(ACCOUNT_CONTEXT)}[\\s\\S]*?${nearLink(ANMELDEN_ASK)})` +
    `|${has(BRAND)}${has(OTHER_LINK)}[\\s\\S]*?${nearLink(`(?:${LOGIN_ASK}|${ANMELDEN_ASK})`)})`,
  'i',
);

// ---------------------------------------------------------------------------
// Changed bank details
// ---------------------------------------------------------------------------

const DETAILS = any(
  /bank\s?(?:verbindung|daten|details)/, /\biban\b/, /kontoverbindung/, /account\s+details/, /payment\s+details/,
);
const BANK_ACCOUNT = /bank\s?(?:account|konto)/.source;
const CHANGED = any(/geändert/, /ändert/, /changed/, /updated/);
const NEW = any(/\bneue[snm]?\b/, /\bnew\b/, /\bupdated\b/, /\bgeänderte[snm]?\b/);
const OUR_OR_YOUR = any(/\bour\b/, /\byour\b/, /\bunser\w*/, /\bihr\w*/);
const PAYMENT_CONTEXT = any(
  /\bpay(?:ments?|ing|able|roll)?\b/, /\btransfer/, /\bsend\b/, /\bremit/, /\bwire\b/, /\binvoice/, /\bdeposit/,
  /\bsalary\b/, /\brent\b/, /überweis/, /\bzahl(?:e|en|t|ung|ungen)\b/, /rechnung/, /\bgehalt/, /\bmiete\b/,
);

/**
 * New or changed payment DETAILS always flag. A new bank ACCOUNT flags only when it
 * is "our/your" account or the message is about paying: someone telling you they
 * opened an account is not redirecting a payment.
 */
export const PAYMENT_REDIRECT = new RegExp(
  `(?:${DETAILS}|${BANK_ACCOUNT})[^.\\n]{0,60}${CHANGED}` +
    `|${DETAILS}[^.!?\\n]{0,60}\\bnew\\b` +
    `|${NEW}\\s+${DETAILS}` +
    `|${OUR_OR_YOUR}\\s+${NEW}\\s+${BANK_ACCOUNT}` +
    `|^${has(BANK_ACCOUNT)}${has(PAYMENT_CONTEXT)}[\\s\\S]*?(?:${NEW}\\s+${BANK_ACCOUNT}|${BANK_ACCOUNT}[^.!?\\n]{0,60}\\bnew\\b)`,
  'i',
);

// ---------------------------------------------------------------------------
// Held messages, release via link [P-004, OL-723 follow-up, 2026-12-26]
// ---------------------------------------------------------------------------

// A long-running, stable template: "N messages were held / could not be
// delivered, release them here". It rides on real outages (M365, 2026-11).
// Other after-breach wordings vary too much for a rule: case for the explain
// engine (OL-723).
const MAIL = any(/\bmessages?\b/, /\be-?mails?\b/, /\bmails?\b/, /nachrichten/);
const HELD = any(
  /\bheld\b/, /\bon\s+hold\b/, /\bpending\b/, /\bqueued\b/, /holding\s+queue/, /\bquarantin\w*/,
  /\bundelivered\b/, /(?:could|can)\s*not\s+be\s+delivered/, /not\s+(?:been\s+)?delivered/,
  /zurückgehalten/, /angehalten/, /in\s+quarantäne/, /nicht\s+zugestellt/,
);
// "restored" (the service is restored) is a status, not an ask: whole words only.
const RELEASE_ASK = any(
  /\brelease\b/, /\brestore\b/, /\brecover\b/, /\bretrieve\b/,
  /freigeben/, /wiederherstellen/, /\bwieder\s+her\b/, /\babrufen\b/,
);
// Microsoft's own quarantine portal sends genuine release mails.
const QUARANTINE_SITE = /security\.microsoft\.com(?![\w@:-]|\.\w)/.source;
const OTHER_MAIL_LINK = `https?:\\/\\/(?!${GENUINE_SITE}|${QUARANTINE_SITE})`;

/**
 * Flags mail that says messages are held or undelivered (within 60 chars of the
 * word message/mail, same sentence) and asks to release or restore them with a
 * link right next to the ask, when the message has a link that is not the
 * brand's own site. "Delayed mail will arrive automatically" stays clean.
 */
export const HELD_MESSAGES_LURE = new RegExp(
  `^(?=[\\s\\S]*https?:\\/\\/)${has(OTHER_MAIL_LINK)}` +
    `${has(`(?:${MAIL}[^.!?\\n]{0,60}${HELD}|${HELD}[^.!?\\n]{0,30}${MAIL})`)}` +
    `[\\s\\S]*?${nearLink(RELEASE_ASK)}`,
  'i',
);
