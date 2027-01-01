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

import { spellOutLinks } from './links.js';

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
  | 'bank_details_changed'
  | 'breach_story'
  | 'breach_ask'
  | 'safe_account'
  | 'cash_pickup';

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
  | 'changed-bank-details'
  | 'after-breach-scam';

export interface ScamFinding {
  pattern: PatternId | null;
  signals: SignalKey[];
}

// A request for money in words. A sum on its own is not one (see AMOUNT below).
const MONEY_ASK =
  /(\btransfer\b|\bwire\b|send (me )?(some )?money|\bpay (the|this|it|me)\b|payment|[üu]berweis\w*|geld (schicken|senden|leihen|[üu]berweisen)|kannst du (mir )?(kurz )?\w* ?(zahlen|bezahlen|[üu]berweisen)|rechnung (bezahlen|begleichen)|\bbizum\b|transferencia)/i;
const AMOUNT = String.raw`(\d+[.,]?\d*\s?(€|eur\b|euro|\$|usd)|€\s?\d+)`;
// A sum next to a word that asks for it: "50 € zahlen", "fee of $30", "brauche 200 €".
const ASK_WORD = String.raw`(zahl|bezahl|[üu]berweis|schick|\bsend|\bpay|\bwire|transfer|brauch|\bneed|leih|\blend|borrow|\bclaim|abhol|auszahl|geb[üu]hr|\bfees?\b|deposit|kaution|vorkasse)`;
const SUM_ASKED = new RegExp(`${ASK_WORD}[^.!?\\n]{0,25}${AMOUNT}|${AMOUNT}[^.!?\\n]{0,25}${ASK_WORD}`, 'i');

// P-029: "Kostet 10 €, ich zahle" was read as an ask. When the sender says they
// pay, that money goes the other way: "ich zahle", "das übernehme ich", "hab dir
// 20 € überwiesen", "I'll pay", "I've paid", "my treat". Such phrases are blanked
// (same length, so the distance windows above stay the same) before the weak
// patterns look for an ask. Any other ask in the message still counts:
// "Ich zahle es dir morgen zurück, überweis mir jetzt 300 €" stays a request.
const SENDER_PAYS = new RegExp(
  [
    String.raw`\bich (zahl|bezahl|[üu]bernehm|[üu]berweis|spendier|leg)\w*`,
    String.raw`(?<![a-zäöüß])(zahl|bezahl|[üu]bernehm|[üu]berweis|spendier)\w* ich\b`,
    String.raw`\b(ich )?hab(e)?\b[^.!?\n]{0,40}(?<![a-zäöüß])([üu]berwiesen|bezahlt|ausgelegt|gezahlt)\b`,
    String.raw`\b(geht|gehen|ist) auf mich\b`,
    String.raw`\bI(?:'ll|'m| will| am| can)? (?:just |already )?(?:pay|paying|cover|covering)\b`,
    String.raw`\bI(?:'ve| have)? (?:just |already )?(?:paid|covered|transferred)\b`,
    String.raw`\b(?:my treat|(?:is|are|it's|'s) on me)\b`,
  ].join('|'),
  'gi',
);
const blankSenderPays = (text: string) => text.replace(SENDER_PAYS, (m) => ' '.repeat(m.length));

// login_lure + bank_details_changed come from RAI P0 (core, OL-719), not from RX.
const RX: Record<Exclude<SignalKey, 'agent_instructions' | 'secret_exposed' | 'login_lure' | 'bank_details_changed' | 'breach_story' | 'breach_ask' | 'safe_account' | 'cash_pickup'>, RegExp> = {
  family_new_number:
    /(new (phone )?number|lost my phone|my phone (broke|is broken|died)|neue (handy)?nummer|handy (ist )?(kaputt|verloren|ins wasser)|mein altes handy|nuevo n[uú]mero|\bhi,? (mum|mom|dad)\b|\bhallo,? (mama|papa)\b|\bhola,? (mam[aá]|pap[aá])\b)/i,
  // Shown as "a request for money"; the weak patterns below also need MONEY_ASK or SUM_ASKED.
  money_request: new RegExp(`${MONEY_ASK.source}|${AMOUNT}`, 'i'),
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

// After-breach scams [OL-719 follow-up, 2026-12-23]: a real breach or outage is
// the story, the ask is the scam. Story + ask = named pattern. Story alone (news,
// real notices, or a wording we miss) = no pattern, but the reply adds the advice
// for this situation. The ask list only covers known wordings: a one-shot set on
// 2026-12-23 named 0 of 12, so the advice must not depend on it.
const BREACH_STORY =
  /(data (breach|leak|theft)|\bbreach(ed)?\b|\ba leak\b|lost (customer|your) data|\b(criminals|fraudsters|intruders)\b|\bcompromised\b|\bdata leak\b|network failure|dark ?(net|web)|\b(kriminelle|betr[üu]ger|unbefugte)\b|serverausfall|\bhacks\b|(details|data|information) (was|were|has been|have been) (leaked|stolen|exposed)|\bhack(ed|ers?)\b|cyber ?-?attack|security incident|\boutage\b|service disruption|datenleck|datenpanne|datendiebstahl|hackerangriff|cyberangriff|\bhack\b|\bgehackt\b|sicherheitsvorfall|(daten|kontodaten) (wurden|sind) [^.!?]{0,40}(gestohlen|geleakt|abgeflossen)|\bst[öo]rung\b|\bausfall\b)/i;
const BREACH_ASK = new RegExp(
  [
    // confirm who you are, or hand over data
    String.raw`(confirm|verify|re-?confirm) your (identity|details|account|data|login)`,
    String.raw`(enter|provide|reply with|send|submit|have)\b[^.!?]{0,30}\b(card (number|details)|\bpin\b|\btan\b|\biban\b|date of birth|password|passcode)`,
    String.raw`(zugangsdaten|identit[äa]t|daten|konto)\b[^.!?]{0,20}\b(best[äa]tigen|verifizieren)`,
    String.raw`(geben|gib|halten|halte|nennen|nenne|senden|sende)\b[^.!?]{0,30}\b(tan|pin|iban|kartennummer|geburtsdatum|passwort)\b`,
    String.raw`\b(tan|pin|iban|kartennummer|pr[üu]fziffer|geburtsdatum|passwort)\b[^.!?]{0,30}\b(angeben|eingeben|nennen|bereithalten|durchgeben)`,
    // sign in again, install something, pay again
    String.raw`\b(log ?in|sign ?in|re-?activate|register again)\b[\s\S]{0,80}https?:`,
    String.raw`(melden sie sich|melde dich|(bitte|jetzt|hier|neu) (anmelden|einloggen)|zugang (erneuern|aktualisieren))[\s\S]{0,80}https?:`,
    String.raw`\b(install|download)\b[^.!?]{0,40}\b(app|software|tool|update)\b`,
    String.raw`(laden sie|lade|installieren sie|installiere)\b[^.!?]{0,40}(app|software|programm|update)`,
    String.raw`(bank login|pay again|erneut (be)?zahlen|kartendaten)`,
    // read out a code or the card, hand over cash
    String.raw`(read|tell|give) (me|us)\b[^.!?]{0,30}\b(digits|code|number)`,
    String.raw`(welche nummer|code|ziffern)\b[^.!?]{0,40}(r[üu]ckseite|karte|sms|vorlesen|durchgeben)`,
    String.raw`(withdraw your|hand (it|your)|give (it|your))\b[^.!?]{0,40}\b(cash|courier)`,
    String.raw`(bargeld|geld)\b[^.!?]{0,40}(abheben|[üu]bergeben|abholen|umbuchen)`,
    String.raw`buchen sie\b[^.!?]{0,40}\bum\b`,
    // messages "held" by the outage
    String.raw`(restore|release|recover)\b[^.!?]{0,30}(message|e-?mail|\bthem\b)`,
    String.raw`(nachricht|e-?mail)[\s\S]{0,60}(freigeben|wiederherstellen)`,
  ].join('|'),
  'i',
);
// Safe-account scams [OL-723, 2026-12-30]: "move your money to an account we set up
// for you". The stable core is the account itself (safe, holding, temporary, trust,
// evidence; Schutz-, Treuhand-, Ausweich-, Ermittlungskonto; "das Konto, das er dir
// schickt") plus a verb that moves money. A fresh set of 20 + 20 caught 5 and
// alarmed on 6 before this (sets/safe-account-2026-12-30.yaml).
const MOVE = String.raw`(\b(move[ds]?|moving|transfer\w*|send|park|put|shift)\b|[üu]berweis\w*|[üu]bertrag\w*|\bbring\w*|verschieb\w*|\bschieb\w*|transferier\w*|umzieh\w*|umbuch\w*)`;
// Adjective and account belong together: "das Geld sicher auf mein Konto" is no "sicheres Konto".
const ODD_ACCOUNT = String.raw`(\b(safe|secured?|protected|holding|safeguarding|evidence|protection) ((new|personal|client|trust|bank|investment|holding|evidence|savings) ){0,2}(acct|account)\b|(sicherheits|schutz|ausweich|ermittlungs|[üu]bergangs|beweis|sicherungs)konto|\b(sicher|gesch[üu]tzt|gesichert)(e|en|es|er|em) ([\wäöüß]+ )?[\wäöüß]*konto\b)`;
// These exist in ordinary life too (notary, house purchase): they only count next to "your money, all of it".
const MAYBE_ODD = String.raw`(\b(temp|temporary|trust|escrow) ((new|personal|client|bank|safeguarding|holding) ){0,2}(acct|account)\b|(treuhand|verwahr)konto)`;
// An account someone else made or will send: "set up a new account for you", "das Konto, das er dir gleich schickt".
const MADE_FOR_YOU = String.raw`((opened|set up|created) (a |an )?(new )?(account|acct) (for you|in your name)|(account|acct) (we|they|he|she) (have )?(opened|set up|created|gave|will send)|\bf[üu]r (sie|dich)\b[^.!?]{0,40}konto\b[^.!?]{0,20}\b(eingerichtet|angelegt|er[öo]ffnet)|konto\b[^.!?]{0,10}\b(f[üu]r (sie|dich)|(in|auf) (ihrem|deinem|ihren|deinen) namen)\b[^.!?]{0,20}\b(eingerichtet|angelegt|er[öo]ffnet)|konto, (das|den) (er|sie|wir) (dir|ihnen) (gleich |dann )?(schick|geb|nenn|send))`;
const YOUR_MONEY = String.raw`((full|entire|whole) balance|\byour (\w+ )?(savings|funds|money|balance|holdings)|\b(ihr|dein)e?s? (gesamtes? )?(guthaben|erspartes|geld)|\bden erl[öo]s)`;
const ALL_MONEY = String.raw`(${YOUR_MONEY}|\b(all|everything|alles|the balance)\b)`;
const near = (x: string, y: string, n: number) => `${x}[^.!?]{0,${n}}${y}|${y}[^.!?]{0,${n}}${x}`;
const SAFE_ACCOUNT = new RegExp(near(MOVE, ODD_ACCOUNT, 80), 'i');
const ANY_ODD = new RegExp(`${ODD_ACCOUNT}|${MAYBE_ODD}|${MADE_FOR_YOU}`, 'i');
const MAYBE = new RegExp(MAYBE_ODD, 'i');
const MADE = new RegExp(MADE_FOR_YOU, 'i');
const MOVE_ALL = new RegExp(near(MOVE, ALL_MONEY, 40), 'i');
const MOVE_FUNDS = new RegExp(near(MOVE, String.raw`(${YOUR_MONEY}|\b(the balance|all (\w+ )?(funds|savings|money))\b)`, 40), 'i');
const MOVE_YOURS = new RegExp(near(MOVE, YOUR_MONEY, 40), 'i');
// Someone comes to the door for the cash or gold you were told to fetch.
const CASH =
  /(\bwithdraw (the|your|all|as much)\b|\bheb\w* (sie|dir|dein|ihr|das|alles)\b(?! (telefon|handy))([^.!?]|\.(?=\d)){0,60}\bab\b|\bhol\w*\b[^.!?]{0,30}\b(bargeld|geld|scheine|gold\w*)\b[^.!?]{0,40}\bab\b|\bbuy\b[^.!?]{0,20}\bgold\b|kauf\w*[^.!?]{0,40}(goldbarren|barren|goldm[üu]nzen)|(bargeld|gold\w*|schmuck|wertsachen|\bcash|jewell?e?ry|valuables)\b[^.!?]{0,40}(zur (sicheren )?verwahrung|for safe ?keeping))/i;
const PICKUP =
  /(\b(courier|kurier|abholer|bote|officer|beamte?r?|kollege|colleague|mitarbeiter\w*|employee|driver|fahrer)\b[^.!?]{0,60}\b(collect\w*|pick\w*|abholen|holt)\b[^.!?]{0,60}\b(from (you|your (home|house|door))|(bei|von) (ihnen|dir))\b|\b(kollege|beamter?|mitarbeiter\w*|kurier|bote)\b[^.!?]{0,60}\bnimmt\b[^.!?]{0,60}\bmit\b|(?<![a-zäöüß])(geben|gib|[üu]bergeben|[üu]bergib|hand|give)\b[^.!?]{0,60}\b(courier|kurier|abholer|boten?|officer|beamten|kollegen|colleague|mitarbeiter\w*|driver|fahrer)\b)/i;
// A warning or a story ABOUT the trick is not the trick: "callers pretend to be the bank",
// "Betrüger geben sich als ... aus", "that is always a scam", "sie hat aufgelegt".
// "Someone claimed to be you" is the scammer's own story, not a warning.
const ABOUT_THE_TRICK =
  /((pretend|claim)\w* to be (?!you\b)|\b(scammers|fraudsters|criminals) (say|tell|ask|call|claim)\b|\b(betr[üu]ger|kriminelle) (sagen|rufen|fordern|bitten)\b|posing as (?!you\b)|geben sich\b[^.!?]{0,60}\baus\b|\bangeblich|\bbehaupte\w*|falsche[rn]? (polizist|bankmitarbeiter|beamt)\w*|\b(is|was|that's) (always |definitely )?(a )?(scam|fraud)\b|\b(ist|war) (immer |das )?betrug\b|betrugsmasche|\bmasche\b|no (genuine|real) (bank|police)|real banks never|keine echte (bank|beh[öo]rde)|\baufgelegt\b|\bhung up\b)/i;
// A scam tells YOU to do it. Such a sentence counts even when another sentence sounds like
// a warning ("Yesterday's payment was fraud. Transfer your money to a safe account now.").
const TELLS_YOU =
  /((^|[,:;]\s*|\b(please|now|and|then|just|immediately|must|need(ed)? (you )?to|should|have to)\s+)(move|transfer|send|park|put|shift|withdraw|hand|give|buy)\b|(?<![a-zäöüß])([üu]berweisen|[üu]bertragen|bringen|verschieben|schieben|transferieren|heben|holen|geben|kaufen) sie\b|(^|[,:;]\s*|\b(bitte|und|jetzt|dann)\s+)([üu]berweis|[üu]bertrag|bring|verschieb|schieb|heb|hol|gib)e?\b|\b(sie|du) (m[üu]ssen|musst|sollten|solltest)\b)/i;
const unquoted = (text: string) => text.replace(/["“„«»][^"“”„«»]*["”“«»]/g, ' ');
// "We never ask for your TAN" is advice, not an ask: drop such sentences first.
const NEGATED = /\b(never|do not|don't|will not|won't|no need|nie|niemals|nicht|kein(e|en)?)\b/i;
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/);

function afterBreachSignals(text: string): SignalKey[] {
  const kept = sentences(text).filter((x) => !NEGATED.test(x));
  const asks = kept.join(' ');
  const out: SignalKey[] = [];
  if (BREACH_STORY.test(text)) out.push('breach_story');
  if (BREACH_ASK.test(asks)) out.push('breach_ask');
  // In a text that sounds like a warning or a story, only sentences that tell the reader
  // to do it count, never the sentence that carries the warning, never quoted words.
  const told = ABOUT_THE_TRICK.test(text)
    ? sentences(unquoted(text)).filter((x) => !NEGATED.test(x) && !ABOUT_THE_TRICK.test(x) && TELLS_YOU.test(x.trim()))
    : kept;
  const toldText = told.join(' ');
  if (
    told.some((x) => SAFE_ACCOUNT.test(x) || (MADE.test(x) && MOVE_ALL.test(x)) || (MAYBE.test(x) && MOVE_FUNDS.test(x))) ||
    (ANY_ODD.test(asks) && told.some((x) => MOVE_YOURS.test(x)))
  )
    out.push('safe_account');
  if (CASH.test(toldText) && PICKUP.test(told === kept ? asks : unquoted(asks))) out.push('cash_pickup');
  // The ask only means something next to the story.
  return ['breach_story', 'safe_account', 'cash_pickup'].some((k) => out.includes(k as SignalKey)) ? out : [];
}

export function findSignals(text: string): SignalKey[] {
  const out: SignalKey[] = afterBreachSignals(text);
  for (const [key, rx] of Object.entries(RX) as [SignalKey, RegExp][]) {
    if (rx.test(text)) out.push(key);
  }
  return out;
}

/**
 * Decide which pattern the message most likely belongs to. Order matters:
 * the most specific, best-documented pattern wins.
 */
// "Our bank details have NOT changed" is the advice, not the scam [OL-723, 2026-12-30]:
// P0 (core) reads the change words; the bot drops that signal when every sentence about
// bank details denies a change. Any sentence that announces one keeps it.
const BANK_TALK = /(bank ?(details|account)|account (details|number)|\biban\b|kontodaten|kontonummer|bankverbindung\w*|bankdaten|payment details|zahlungsdaten|sort code)/i;
const NO_CHANGE =
  /((have|has|did|will|do|does) not|haven't|hasn't|didn't|won't|don't|doesn't|never)\b[^.!?,;]{0,20}\b(chang|updat)|\b(nicht|nie|niemals|keine?n?)\b[^.!?,;]{0,30}(ge[äa]ndert|[äa]ndern|neuen? bankverbindung)|\b(remains?|stays?) the same|\bunchanged\b|unver[äa]ndert|bleib\w* gleich/i;
// What is left of the sentence must not announce a change after all: "our bank details
// have changed, never use the old ones", "amounts stay the same, only the IBAN is new".
const STILL_CHANGES = /(\bchang|\bupdat|\bnew\b|\bdifferent\b|ge[äa]ndert|\bneue?[nmrs]?\b|\bandere?)/i;
function bankDetailsDenied(text: string): boolean {
  const about = sentences(text).filter((x) => BANK_TALK.test(x));
  return about.length > 0 && about.every((x) => NO_CHANGE.test(x) && !STILL_CHANGES.test(x.replace(NO_CHANGE, ' ')));
}

// A bank alert that names a bank keeps the bank copy; a login lure for any other
// service (Microsoft, DocuSign, voicemail) gets the fake-login copy.
const NAMES_A_BANK = /(\bbank\b|sparkasse|volksbank|raiffeisen|commerzbank|deutsche bank|\bing\b|\bn26\b|santander|bbva|caixa|revolut|paypal)/i;

export function classify(
  text: string,
  agentInstructions = false,
  secretExposed = false,
  p0Signals: Array<'login_lure' | 'bank_details_changed'> = [],
): ScamFinding {
  const s = new Set(findSignals(spellOutLinks(text)));
  if (agentInstructions) s.add('agent_instructions');
  if (secretExposed) s.add('secret_exposed');
  for (const k of p0Signals) if (k !== 'bank_details_changed' || !bankDetailsDenied(text)) s.add(k);
  const has = (k: SignalKey) => s.has(k);
  const pay = has('money_request') || has('gift_cards') || has('code_request');
  const anyLink = has('link') || has('short_link');
  // The catch-all below has no story to lean on, so a plain domain is not enough there.
  const clearLink = RX.link.test(spellOutLinks(text, 'path')) || has('short_link');
  // Parcels and prizes are everyday topics too: an ordinary shop name is not a link to worry about.
  const oddLink = RX.link.test(spellOutLinks(text, 'odd')) || has('short_link');
  // P-024: "Ich komme sofort ... kostet 10 €" and "im Lotto 5 € gewonnen" were flagged.
  // In the two weak patterns a sum alone is a price or a story: it counts as an ask
  // only in words ("50 € zahlen", "fee of $30") or next to a link. The stronger
  // stories above (new number, boss, parcel) keep counting any sum.
  // P-029: money the sender pays is not an ask (see SENDER_PAYS).
  const askText = blankSenderPays(text);
  const asked = MONEY_ASK.test(askText) || SUM_ASKED.test(askText) || has('gift_cards') || has('code_request');
  const weakPay = asked || (has('money_request') && clearLink);
  let pattern: PatternId | null = null;

  if (has('agent_instructions')) pattern = 'hidden-instructions-for-agents';
  else if (has('secret_exposed')) pattern = 'secret-in-message';
  else if (has('bank_details_changed')) pattern = 'changed-bank-details';
  else if (has('safe_account') || has('cash_pickup') || (has('breach_story') && has('breach_ask'))) pattern = 'after-breach-scam';
  else if (has('login_lure') && !(has('bank_account_alert') && NAMES_A_BANK.test(text))) pattern = 'fake-login-page';
  else if (has('family_new_number') && (pay || has('urgency'))) pattern = 'hi-mum-new-number';
  else if (has('bank_account_alert') && (anyLink || has('urgency') || has('code_request'))) pattern = 'fake-bank-verify-1h';
  else if (has('boss_pressure') && pay) pattern = 'boss-voice-note';
  else if (has('parcel') && (oddLink || has('money_request'))) pattern = 'parcel-fee';
  else if (has('prize_or_crypto') && (oddLink || asked)) pattern = 'prize-or-investment';
  else if ([has('urgency'), weakPay, clearLink, has('short_link')].filter(Boolean).length >= 2) pattern = 'pressure-and-payment';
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
  breach_story: { en: 'a data breach, hack or outage as the reason', de: 'ein Datenleck, Hack oder Ausfall als Grund' },
  breach_ask: { en: 'a request to confirm data, give a code or release messages', de: 'die Aufforderung, Daten zu bestätigen, einen Code zu nennen oder Nachrichten freizugeben' },
  safe_account: { en: 'a request to move your money to a "safe" account', de: 'die Aufforderung, dein Geld auf ein „sicheres“ Konto zu bringen' },
  cash_pickup: { en: 'someone coming to collect your cash or valuables', de: 'jemand will Bargeld oder Wertsachen bei dir abholen' },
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
  'after-breach-scam': {
    en: { name: 'a scam that rides on a data breach or outage', steps: ['Do not use the link or phone number in this message.', 'Call your bank on the number on your card, or open the official app yourself.', 'Never move money or give out a code because of a message or call like this.'] },
    de: { name: 'eine Masche, die ein Datenleck oder einen Ausfall ausnutzt', steps: ['Link und Telefonnummer aus dieser Nachricht nicht benutzen.', 'Deine Bank über die Nummer auf deiner Karte anrufen oder selbst die offizielle App öffnen.', 'Wegen so einer Nachricht oder so einem Anruf nie Geld verschieben und nie einen Code nennen.'] },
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

const AFTER_BREACH_HINT: Record<Lang, string> = {
  en: 'This message mentions a breach, hack or outage. Fake messages often follow real ones. If it wants something from you, do not use its link or number: call the number on your card, or open the official app yourself.',
  de: 'In der Nachricht geht es um ein Datenleck, einen Hack oder einen Ausfall. Auf echte Vorfälle folgen oft falsche Nachrichten. Will sie etwas von dir, nimm nicht ihren Link oder ihre Nummer: Ruf die Nummer auf deiner Karte an oder öffne selbst die offizielle App.',
};

export function langFrom(code?: string | null): Lang {
  return code && code.toLowerCase().startsWith('de') ? 'de' : 'en';
}

export function formatFinding(f: ScamFinding, lang: Lang): string {
  if (!f.pattern) {
    const hint = f.signals.includes('breach_story') ? `${AFTER_BREACH_HINT[lang]}\n\n` : '';
    return `${T.nothing[lang]}\n\n${hint}${T.patterns[lang]} ${BUSTED_BASE}`;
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
