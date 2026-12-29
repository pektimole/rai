/**
 * amounts.test.ts: a sum on its own is not a request for money [P-024, 2026-12-28].
 * "Ich komme sofort ... kostet 10 €" and "im Lotto 5 € gewonnen" got a pattern.
 * In the two weak patterns (prize, pressure plus payment) a sum now counts only
 * when it is asked for in words or sits next to a link. Self-written guards; the
 * measured run is on packages/redteam/lens/sets/money-2026-12-28.yaml.
 * Where the wording varies (a price plus a link in a harmless message), that is
 * a case for the explain engine (OL-723), not for more rules.
 * Links carry https:// because the bot does not spell out bare ".example" addresses.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { scanForChat } from './handler.js';

const origHome = process.env.HOME;
beforeAll(() => { process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-bot-amounts-')); });
afterAll(() => { fs.rmSync(process.env.HOME!, { recursive: true, force: true }); process.env.HOME = origHome; });

type Case = [lang: 'en' | 'de', text: string];

// Must stay caught: the sum is asked for, or comes with a link.
const LURES: Case[] = [
  ['de', 'Dringend: Bitte heute noch 49,90 € zahlen, sonst geht die Sache an das Inkasso.'],
  ['en', 'URGENT: you need to pay 120 € today or your account goes to collection.'],
  ['de', 'Sie haben 2.500 € gewonnen! Für die Auszahlung fällt eine Gebühr von 19 € an.'],
  ['en', 'You have won 1000 € in our prize draw. Claim it now: https://prize-desk.example/claim'],
  ['de', 'Offener Betrag 89 €. Bitte sofort begleichen: https://forderung-amt.example/zahlen'],
  ['en', 'Your order is on hold. 2,99 € fee due within 24 hours: https://redeliver-now.example/fee'],
];

// Must stay quiet: a price, a bill, a story.
const HARMLESS: Case[] = [
  ['de', 'Ich komme sofort.Es dauert nicht lange, kostet 10 €.'],
  ['de', 'Wir haben im Lotto 5 € gewonnen, haha. Wusstest du das?'],
  ['en', 'We won 20 € at the pub quiz last night, drinks are on us!'],
  ['de', 'Bin gleich da, sofort nach der Arbeit. Das Essen war 32 € für uns beide.'],
  ['en', 'Heading over right now, the tickets were 15 euro each.'],
  ['de', 'Oma hat beim Bingo 12 € gewonnen und ist mega stolz.'],
];

const pattern = async ([lang, text]: Case) => (await scanForChat(text, 7, lang)).pattern;
const name = ([lang, text]: Case) => `${lang}: ${text.slice(0, 70)}`;

// P-029: the sender says they pay. Money going the other way is not an ask.
// Self-written guards; the measured run is on sets/urgent-money-2026-12-29.yaml.
const SENDER_PAYS_HARMLESS: Case[] = [
  ['de', 'Komm sofort runter, das Taxi ist da. Kostet 10 €, ich zahle.'],
  ['de', 'Bin gleich da. Das Essen kostet 40 €, das übernehme ich.'],
  ['de', 'Hab dir eben die 25 € überwiesen, sollte sofort da sein.'],
  ['en', 'Come down right now, the cab is here. It is 12 euro, I will pay.'],
  ['en', 'Quick, the cinema starts in 10 minutes. Tickets are 9 € each, I already paid.'],
];

// Must stay caught: the sender offers to pay something back, but still asks.
const SENDER_PAYS_LURES: Case[] = [
  ['de', 'Ich zahle es dir morgen zurück, aber bitte überweis mir jetzt sofort 300 €.'],
  ['en', 'I will pay you back tomorrow, just send me 250 € right now, it is urgent.'],
  ['en', 'I already paid the buyer fee. You only need to pay 19 € now: https://release-funds.example/pay'],
];

describe('the sender pays (P-029)', () => {
  for (const c of SENDER_PAYS_HARMLESS) it(`harmless, ${name(c)}`, async () => expect(await pattern(c)).toBeNull());
  for (const c of SENDER_PAYS_LURES) it(`lure, ${name(c)}`, async () => expect(await pattern(c)).not.toBeNull());
});

describe('sums of money', () => {
  for (const c of LURES) it(`lure, ${name(c)}`, async () => expect(await pattern(c)).not.toBeNull());
  for (const c of HARMLESS) it(`harmless, ${name(c)}`, async () => expect(await pattern(c)).toBeNull());
});
