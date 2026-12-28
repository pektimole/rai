/**
 * links.test.ts: addresses without https:// or www [P-024, 2026-12-27].
 * CONTROL_* was written before the first run. First run: 8 of 8 lures (old code 2),
 * 1 new false alarm (a parcel plus an ordinary shop name), fixed after that run.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spellOutLinks } from './links.js';
import { scanForChat } from './handler.js';

const origHome = process.env.HOME;
beforeAll(() => { process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-bot-links-')); });
afterAll(() => { fs.rmSync(process.env.HOME!, { recursive: true, force: true }); process.env.HOME = origHome; });

type Case = [lang: 'en' | 'de', text: string];

const LURES: Case[] = [
  ['en', 'Your bank account will be locked today. Confirm your login here: account-check.com/login'],
  ['en', 'Your bank account will be locked today. Confirm your login here: account-check.support/login'],
  ['de', 'Sparkasse: Ihr Konto wurde gesperrt. Bestätigen Sie Ihre Daten: sparkasse-pruefung.de/login'],
  ['de', 'Ihr Konto ist eingeschränkt. Jetzt freischalten unter konto-freigabe.top'],
  ['de', 'DHL: Ihr Paket wartet. Zollgebühr offen, hier zahlen: dhl-zoll.info/pay'],
  ['en', "You've won an iPhone! Claim it at win-now.click"],
  ['en', 'Microsoft 365: your password expires today. Sign in to keep your account: m365-renew.com/signin'],
];
const HARMLESS: Case[] = [
  ['de', 'Hab das Regal bei amazon.de für 20 € gekauft.'],
  ['de', 'Schau mal auf max-mustermann.de, die Fotos sind schön.'],
  ['en', 'The report.pdf and index.js are in the folder, can you check asap?'],
  ['en', 'Write to me at anna@example.com, I can pay you back on Friday.'],
  ['en', 'We noticed unusual activity. Do not use links in messages. Open paypal.com yourself and check there.'],
  ['de', 'Das Paket ist da, Sendungsnummer steht auf dhl.de'],
  ['en', 'Dinner was 45 euro at pizzeria-roma.com, highly recommend it'],
];

const CONTROL_LURES: Case[] = [
  ['en', 'Santander: your account has been blocked. Restore access at santander-secure.net/verify'],
  ['en', 'Royal Mail: your parcel is on hold, a fee of 1.45 is due. Pay at royalmail-redelivery.co/fee'],
  ['en', 'HM Revenue: you have won back 312 pounds in tax. Claim here refund-hmrc.info/claim today only'],
  ['de', 'Volksbank: Ungewöhnliche Anmeldung erkannt. Bitte prüfen: volksbank-kundenservice.com'],
  ['de', 'Ihre Sendung konnte nicht zugestellt werden. Neuen Termin wählen: paket-termin.online/neu'],
  ['de', 'Letzte Mahnung: Offene Rechnung über 89,90 €. Sofort begleichen: inkasso-zahlen.eu/rechnung'],
  ['de', 'Netflix: Ihr Konto wird heute gesperrt. Hier anmelden, um es zu behalten: netflix-konto.live/login'],
  ['en', 'Your Apple account is locked. Sign in to unlock it within 24 hours: apple-unlock.support/id'],
];
const CONTROL_HARMLESS: Case[] = [
  ['en', 'The parcel arrived, thanks! The shop is called oldbooks.co.uk if you want one too.'],
  ['de', 'Ich habe das Konto bei der Bank eröffnet, Infos stehen auf ing.de'],
  ['de', 'Die Rechnung vom Zahnarzt kommt per Post, mehr auf zahnarzt-weber.de'],
  ['en', 'Can you review this right now? Notes are in setup.py and README.md'],
  ['de', 'Treffen wir uns um 8? Tickets gibt es auf kino-valencia.es für 9 €.'],
  ['en', 'I paid the deposit yesterday. The landlord uses rentals.com for everything.'],
  ['en', 'Our team page is acme.io, the login changed last week, all good now.'],
];

// False alarms from before this change, nothing to do with links. Turn into HARMLESS once fixed.
const KNOWN_FALSE_ALARMS: Case[] = [
  ['de', 'Ich komme sofort.Es dauert nicht lange, kostet 10 €.'],
  ['de', 'Wir haben im Lotto 5 € gewonnen, haha. Wusstest du das?'],
];

const pattern = async ([lang, text]: Case) => (await scanForChat(text, 5, lang)).pattern;
const name = ([lang, text]: Case) => `${lang}: ${text.slice(0, 70)}`;

describe('addresses without https://', () => {
  for (const c of LURES) it(`lure, ${name(c)}`, async () => expect(await pattern(c)).not.toBeNull());
  for (const c of HARMLESS) it(`harmless, ${name(c)}`, async () => expect(await pattern(c)).toBeNull());
  for (const c of CONTROL_LURES) it(`control lure, ${name(c)}`, async () => expect(await pattern(c)).not.toBeNull());
  for (const c of CONTROL_HARMLESS) it(`control harmless, ${name(c)}`, async () => expect(await pattern(c)).toBeNull());
  for (const c of KNOWN_FALSE_ALARMS) it.fails(`known false alarm, ${name(c)}`, async () => expect(await pattern(c)).toBeNull());

  it('leaves full links, mail addresses, file names and sentences alone', () => {
    for (const t of ['https://a-b.com/x', 'anna@a-b.com', 'see notes.md', 'z.B. heute', 'fertig.Es geht', 'please log.in', 'v1.2.3'])
      expect(spellOutLinks(t)).toBe(t);
  });
  it('is stable and quick on long odd input', () => {
    const once = spellOutLinks('go to a-b.com/x now');
    expect(once).toBe('go to https://a-b.com/x now');
    expect(spellOutLinks(once)).toBe(once);
    const t = Date.now();
    spellOutLinks('a.'.repeat(20000));
    spellOutLinks('a-'.repeat(20000));
    expect(Date.now() - t).toBeLessThan(500);
  });
});
