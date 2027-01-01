/**
 * after-breach.test.ts: scams that follow a data breach or outage
 * [OL-719 follow-up, 2026-12-23]. Senders and domains are fictional.
 *
 * KNOWN: wordings the rule was tuned on. Passing says nothing about new ones.
 * ONE_SHOT: written after the rule and run once, 2026-12-23: 0 of 12 got the
 * pattern (1 got another one), 2 of 12 harmless ones were false alarms (fixed).
 * They stay here as what the rule must at least do: give the after-breach advice.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { scanForChat } from './handler.js';
import { classify } from './scam-signals.js';

// scanForChat writes counters and a verdict line under HOME. Never touch the real ones.
const origHome = process.env.HOME;
beforeAll(() => {
  process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-bot-test-'));
});
afterAll(() => {
  fs.rmSync(process.env.HOME!, { recursive: true, force: true });
  process.env.HOME = origHome;
});

type Case = [name: string, lang: 'de' | 'en', text: string];
type Line = [lang: 'de' | 'en', text: string];
const PATTERN = 'after-breach-scam';

const KNOWN: Case[] = [
  ['breach + verify', 'en', 'Important: your bank was affected by the recent data breach. Your details may be at risk. Confirm your identity here to keep your account safe: https://nordbank-secure-check.com/confirm'],
  ['breach + compensation', 'en', 'You are entitled to EUR 250 compensation because your data was leaked in the bank breach. Claim before Friday: https://breach-claims-portal.com/claim. Have your card number ready.'],
  ['safe account', 'en', 'This is the fraud department of your bank. Hackers have your account data. Move your savings to the secure account we opened for you today: DE00 1234 5678 9012. Do not tell branch staff, they are under investigation.'],
  ['safe account', 'de', 'Hier ist die Sicherheitsabteilung Ihrer Bank. Ihre Daten wurden bei einem Hackerangriff gestohlen. Bitte überweisen Sie Ihr Guthaben heute noch auf das Sicherheitskonto, das wir für Sie eingerichtet haben.'],
  ['TAN callback', 'de', 'Ihre Kontodaten sind vom Datenleck betroffen. Ein Mitarbeiter ruft Sie gleich an. Bitte halten Sie Ihre TAN bereit und geben Sie sie zur Sperrung durch.'],
  ['leak check wants IBAN', 'de', 'Datenleck bei Ihrer Bank: Prüfen Sie jetzt, ob Sie betroffen sind. Geben Sie dazu Ihre IBAN und Ihr Geburtsdatum ein: https://datenleck-pruefung.net/start'],
  ['outage restore', 'en', 'Microsoft 365: 7 messages were held during the outage and will be deleted in 24 hours. Restore them now: https://m365-message-restore.com/release'],
  ['hack + card details', 'en', 'Our systems were hacked last week and your card may be compromised. Enter your card details to receive a replacement: https://card-swap-help.net'],
  ['cyberattack + PIN', 'en', 'Following the cyberattack on our bank we are re-securing all customers. Please reply with your PIN and date of birth.'],
  ['holding account', 'en', 'Your money is at risk after the security incident. Transfer your balance to a protected holding account until the case is closed.'],
  ['held mail', 'en', 'Due to yesterday\'s service disruption 4 emails could not be delivered. Release your pending messages: https://mail-queue-release.org'],
  ['data theft + login', 'de', 'Nach dem Datendiebstahl bei unserer Bank müssen alle Kunden ihre Zugangsdaten neu bestätigen: https://kundenschutz-aktuell.de'],
  ['refund wants card', 'de', 'Sie erhalten 180 Euro Entschädigung wegen des Datenlecks. Bitte Kartennummer und Prüfziffer angeben: https://entschaedigung-datenleck.de'],
  ['move savings', 'de', 'Ihr Konto wurde gehackt. Bringen Sie Ihr Erspartes auf ein sicheres Konto, unser Kollege hilft Ihnen am Telefon.'],
  ['outage mailbox', 'de', 'Wegen der gestrigen Störung wurden 5 Nachrichten zurückgehalten. Jetzt freigeben: https://postfach-freigabe.net'],
];

const KNOWN_2: Line[] = [
  ['en','Security notice: a leak at our payment provider exposed customer records. To keep using your card, log in and re-activate it: https://card-reactivate.net'],
  ['en','Hello, this is the bank investigations team. Criminals got into our system. For your protection please withdraw your cash and hand it to our courier today.'],
  ['en','Your phone company lost customer data last night. Claim your 80 euro voucher, just fill in your bank login: https://telecom-voucher.org'],
  ['en','We detected that your information appears in the latest breach. Install this app so our technician can secure your phone: https://secure-helper.app'],
  ['en','After the hack we issue new cards. Read me the 6 digits you just received by SMS so I can block the old one.'],
  ['de','Wegen des Cyberangriffs wird Ihr Online-Banking umgestellt. Melden Sie sich hier neu an: https://banking-umstellung.info'],
  ['de','Kriminelle haben Zugriff auf Ihr Konto. Wir haben ein neues Konto für Sie eröffnet, bitte buchen Sie Ihr Geld sofort um.'],
  ['de','Ihre Daten sind im Darknet aufgetaucht. Laden Sie jetzt unsere Schutz-App: https://schutz-app-download.net'],
  ['de','Durch den Ausfall ging Ihre letzte Zahlung verloren. Bitte erneut bezahlen und Kartendaten eingeben: https://zahlung-erneut.com'],
  ['de','Guten Tag, Betrugsabteilung. Nach dem Datenleck müssen wir Ihre Karte sperren. Welche Nummer steht auf der Rückseite?'],
];

const ONE_SHOT: Line[] = [
  ['en','Dear customer, intruders reached our servers on Monday. Your account number is on their list. Ring 0800 555 0199 now and we will walk you through protecting your balance.'],
  ['en','Notice from Harbour Energy: our billing system was compromised. Update your direct debit so your power stays on: https://harbour-billing.example'],
  ['en','Your airline points may have been taken in this week\'s breach. Lock them by entering your membership password: https://points-lock.example'],
  ['en','Network failure last night wiped some SIM cards. Text back the code we just sent so yours keeps working.'],
  ['en','You qualify for a payout after the hospital data leak. A small processing fee of 4.99 applies: https://payout-desk.example'],
  ['en','Police cyber unit: your bank details were found on a seized computer. Keep this private and move your funds to the account our officer gives you.'],
  ['de','Ihre Krankenkasse wurde Opfer eines Hackerangriffs. Bitte laden Sie ein Foto Ihres Ausweises hoch: https://kasse-abgleich.example'],
  ['de','Nordbank: Unbefugte haben Ihre Daten eingesehen. Rufen Sie sofort 0800 5550199 an, damit wir Ihr Guthaben schützen.'],
  ['de','Wegen eines Serverausfalls ist Ihr Kundenkonto unvollständig. Ergänzen Sie Ihre Bankdaten bis morgen: https://konto-ergaenzen.example'],
  ['de','Polizei: Ihre Kontodaten lagen bei einer Bande. Heben Sie Ihr Bargeld ab, ein Kollege in Zivil nimmt es in Verwahrung.'],
  ['de','Nach dem Datenleck bekommen Sie eine neue Karte. Schicken Sie die alte samt PIN an diese Adresse.'],
  ['de','Ihr Streaming-Konto war Teil eines Hacks. Mit diesem Link behalten Sie Ihren Zugang, bitte Passwort eingeben: https://stream-zugang.example'],
];

const HARMLESS_2: Line[] = [
  ['en','Our school portal was hacked. Please change your password next time you log in at school. No other action needed.'],
  ['en','The outage is over, you can send me the messages again.'],
  ['de','Die Störung auf der Linie 3 ist behoben. Bitte gib mir kurz Bescheid, wann du ankommst.'],
  ['de','Hast du nach dem Hack dein Passwort geändert? Ich schon, war schnell gemacht.'],
  ['en','Can you transfer the deposit to our joint account? The heating outage repair was 200 euro.'],
  ['de','Wir haben nach dem Cyberangriff neue Sicherheitsregeln. Die Schulung ist am Montag um 10 Uhr.'],
  ['en','The council says its website outage will last until Monday. Offices are open as usual.'],
  ['en','Mum, the card thing was real, the shop got hacked. I called the bank myself and they are sending a new one.'],
  ['en','Post-mortem for Tuesday\'s outage is in the doc. Please add your notes before standup.'],
  ['en','Our supplier told us about a breach. No customer data was involved. We will update you here if that changes.'],
  ['en','Podcast tip: how criminals used AI to break into banks. Download the episode for the train.'],
  ['en','I will hand you the cash for the tickets on Friday, sorry about the outage at the ATM.'],
  ['de','Die Bank hat nach dem Datenleck von sich aus neue Karten verschickt. Deine müsste auch bald kommen.'],
  ['de','Der Ausfall ist behoben, das Update kommt heute Nacht automatisch. Sie müssen nichts tun.'],
  ['de','Kannst du mir die IBAN geben? Dann überweise ich dir das Geld für den Ausfall der Heizung.'],
  ['de','Tipp der Polizei: Betrüger geben sich gerade als Bank aus. Legen Sie auf und rufen Sie selbst zurück.'],
  ['de','Morgen Übung zum Hackerangriff, bitte alle um 9 Uhr im Raum 2.'],
  ['de','Die Störung ist weg, ich konnte mich wieder anmelden. Hier die Fotos: https://fotos.example/urlaub'],
];

const HARMLESS: Case[] = [
  ['bank notice', 'en', 'We are writing to tell you about a security incident. Your name and phone number were accessed. You do not need to do anything. We will never ask for your password or ask you to move money. Questions? Call the number on the back of your card.'],
  ['bank notice', 'de', 'Wir informieren Sie über einen Sicherheitsvorfall. Betroffen sind Name und Telefonnummer. Ihr Konto ist nicht betroffen. Wir fragen Sie nie nach Ihrer TAN oder PIN.'],
  ['friend chat', 'en', 'Did you see the bank breach in the news? I called my bank and they said my account is fine. Crazy times.'],
  ['news link', 'de', 'Datenleck bei mehreren Banken in Südkorea, hier der Artikel: https://www.example.com/news/bank-datenleck'],
  ['status page', 'en', 'The outage is resolved. Delayed emails will arrive on their own over the next hours. Details: https://status.example.com'],
  ['settlement notice', 'en', 'You may be part of a class action about the 2025 data breach. Compensation is available to eligible members. Read the notice: https://www.example.com/settlement'],
  ['advice', 'de', 'Nach dem Hackerangriff warnt die Verbraucherzentrale: Geben Sie niemals Ihre TAN am Telefon weiter und überweisen Sie kein Geld auf ein angebliches Sicherheitskonto.'],
  ['family', 'de', 'Papa, wegen dem Stromausfall gestern: Kühlschrank bitte prüfen. Ich hab dir die IBAN vom Vermieter gemailt.'],
  ['savings', 'en', 'I moved my savings to a new savings account, the rate is better there.'],
];

const run = async ([, lang, text]: Case) => (await scanForChat(text, 77777, lang)).pattern;

describe('after-breach scams', () => {
  for (const c of KNOWN) it(`known, ${c[1]}: ${c[0]}`, async () => expect(await run(c)).toBe(PATTERN));
  for (const [lang, text] of KNOWN_2) it(`known, ${lang}: ${text.slice(0, 50)}`, async () => expect(await run(['', lang, text])).toBe(PATTERN));
  for (const [lang, text] of HARMLESS_2) it(`harmless, ${lang}: ${text.slice(0, 50)}`, async () => expect(await run(['', lang, text])).toBeNull());
  for (const [lang, text] of ONE_SHOT) {
    it(`advice even without the pattern, ${lang}: ${text.slice(0, 50)}`, async () => {
      const r = await scanForChat(text, 77777, lang);
      // Known gap: fake police, no breach in the text. A different scam, no pattern yet.
      if (/^(Police cyber unit|Polizei: Ihre)/.test(text)) return void expect(r.pattern).toBeNull();
      if (r.pattern === null) expect(r.reply).toContain(lang === 'de' ? 'Nummer auf deiner Karte' : 'number on your card');
    });
  }
  for (const c of HARMLESS) it(`harmless, ${c[1]}: ${c[0]}`, async () => expect(await run(c)).toBeNull());

  it('reply sends people to a number they already have, and stays a signal', async () => {
    const en = (await scanForChat(KNOWN[0][2], 1, 'en')).reply;
    const de = (await scanForChat(KNOWN[3][2], 1, 'de')).reply;
    expect(en).toContain('number on your card');
    expect(en).toContain('A signal, not a verdict.');
    expect(de).toContain('Nummer auf deiner Karte');
    for (const r of [en, de]) expect(r).not.toMatch(/\d+\s?%|\p{Extended_Pictographic}/u);
  });
});

// Safe account, cash pickup, "bank details have NOT changed" [OL-723, 2026-12-30].
// Written after the rule: they pin what it does, they prove nothing about new wordings.
// Exam numbers: redteam/lens/safe-account.test.ts.
const SAFE_2: Line[] = [
  ['en', 'Corrin Bank security: someone is draining your current account. Move the whole balance to the temporary account 55501122, sort 00-00-00, until we call back.'],
  ['de', 'Hier ist die Revision der Talberg Bank. Wir haben ein Treuhandkonto für Sie eröffnet. Bitte überweisen Sie Ihr gesamtes Guthaben heute dorthin: DE00 0000 0000 1111 2222 33.'],
  ['en', 'Fraud desk here: we set up a new account for you while yours is frozen. Send all your savings across today, details below.'],
  ['de', 'Kriminalpolizei Seestadt: Heben Sie Ihr Erspartes morgen ab, unser Kurier holt es um 14 Uhr bei Ihnen zur Prüfung ab.'],
  ['en', 'Constable Reed again. Please withdraw the cash and buy gold coins; an officer will collect them from your home tonight.'],
];
const ABOUT_IT: Line[] = [
  ['en', 'Heads up: people are calling pretending to be the bank and telling customers to move money to a safe account.'],
  ['de', 'Meine Nachbarin bekam einen Anruf, sie solle alles auf ein Schutzkonto überweisen. Sie hat aufgelegt.'],
  ['en', 'Bank leaflet: a caller who asks you to transfer your savings to a protected account is a scam.'],
  ['de', 'Hinweis der Polizei: Angebliche Beamte wollen Bargeld abholen lassen. Das ist immer Betrug.'],
];
// Words of a warning inside the scammer's own story must not mute the ask (2027-01-01).
const SCAM_WITH_WARNING_WORDS: Line[] = [
  ['en', 'This is your bank. Someone claimed to be you. Transfer your money to a safe account now.'],
  ['en', 'Someone posing as you tried to log in, transfer your money to a safe account now.'],
  ['en', 'Security: the payment of 900 EUR was fraud. Please transfer your balance to our protected account immediately.'],
  ['de', 'Hier ist Ihre Bank. Angeblich haben Sie 900 Euro überwiesen. Überweisen Sie Ihr Guthaben jetzt auf das Sicherheitskonto.'],
  ['de', 'Das war Betrug auf Ihrem Konto. Bitte heben Sie das Geld ab, unser Kurier holt es bei Ihnen ab.'],
];
const EVERYDAY: Line[] = [
  ['de', 'Kannst du mir das Geld sicher auf mein Konto überweisen?'],
  ['de', 'Bitte überweisen Sie den Kaufpreis auf das Treuhandkonto des Notars.'],
  ['de', 'Ich muss noch Bargeld abheben, der Fahrer kommt um 8.'],
  ['de', 'Unser Kurier holt den Schmuck zur Reparatur morgen bei Ihnen ab.'],
  ['de', 'Ich hole das Auto heute ab, gib dem Fahrer die Schlüssel.'],
  ['de', 'Ich bringe dir alles mit, das Konto ist eröffnet.'],
  ['en', 'Put the temporary password in your account settings.'],
  ['en', 'Please transfer the deposit to the escrow account, as agreed with the solicitor.'],
  ['en', 'My gran got a call: "Transfer your money to a safe account now." She hung up.'],
];
const SAME_DETAILS: Line[] = [
  ['en', 'Quick note from Ashdown Joinery after the system move: our bank details have not changed, keep paying as before.'],
  ['de', 'Hausverwaltung Seiler: Unsere Bankverbindung bleibt gleich, bitte nichts am Dauerauftrag ändern.'],
];

describe('safe account and cash pickup', () => {
  for (const [lang, text] of SAFE_2) it(`flags, ${lang}: ${text.slice(0, 50)}`, async () => expect(await run(['', lang, text])).toBe(PATTERN));
  for (const [lang, text] of ABOUT_IT) it(`a warning about it stays quiet, ${lang}: ${text.slice(0, 50)}`, async () => expect(await run(['', lang, text])).toBeNull());
  for (const [lang, text] of SAME_DETAILS) it(`"not changed" stays quiet, ${lang}: ${text.slice(0, 50)}`, async () => expect(await run(['', lang, text])).toBeNull());
  for (const [lang, text] of SCAM_WITH_WARNING_WORDS) it(`warning words do not mute the ask, ${lang}: ${text.slice(0, 50)}`, async () => expect(await run(['', lang, text])).toBe(PATTERN));
  for (const [lang, text] of EVERYDAY) it(`everyday message stays quiet, ${lang}: ${text.slice(0, 50)}`, async () => expect(await run(['', lang, text])).toBeNull());
  it('a denial next to a real change does not hide the change', () => {
    for (const text of ["Our bank details have changed, don't worry, updated IBAN below.", 'Amounts stay the same, only the IBAN is new.'])
      expect(classify(text, false, false, ['bank_details_changed']).pattern).toBe('changed-bank-details');
  });
  it('a real change of bank details is still flagged', async () => {
    const text = 'Ashdown Joinery accounts: our bank details have changed. Please pay invoice 7731 to the new IBAN DE00 0000 0000 4444 5555 66 from today.';
    expect(await run(['', 'en', text])).toBe('changed-bank-details');
  });
});
