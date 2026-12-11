import { describe, it, expect } from 'vitest';
import { classify, formatFinding, langFrom } from './scam-signals.js';

const cases: [string, string, string | null][] = [
  // [name, text, expected pattern]
  ['hi mum DE', 'Hallo Mama, das ist meine neue Nummer, mein Handy ist kaputt. Kannst du mir kurz 480 € überweisen? Ist dringend.', 'hi-mum-new-number'],
  ['hi mum EN', "Hi mum, it's me, lost my phone so this is my new number. Can you pay a bill for me today? I'll pay you back", 'hi-mum-new-number'],
  ['hi mum, number only', 'Hi Mum, this is my new number, save it!', 'hi-mum-new-number'],
  ['bank DE', 'Sparkasse: Ihr Konto wurde gesperrt. Bestätigen Sie Ihre Identität innerhalb von 24 Std: https://sparkasse-sicher.top/login', 'fake-bank-verify-1h'],
  ['bank EN', 'Your account has been suspended due to unusual activity. Verify your account now: bit.ly/3xYzAbC', 'fake-bank-verify-1h'],
  ['boss DE', 'Bist du gerade erreichbar? Brauche kurz einen Gefallen, bitte vertraulich: kannst du 5 Amazon Gutscheine à 100 € besorgen?', 'boss-voice-note'],
  ['boss EN', 'Are you free? I need a quick favour, keep this between us. Need you to buy gift cards for a client, 4 x 200 $', 'boss-voice-note'],
  ['parcel DE', 'DHL: Ihr Paket konnte nicht zugestellt werden. Zollgebühr 1,99 € offen: https://dhl-zoll.info/pay', 'parcel-fee'],
  ['prize EN', "Congratulations, you've won an iPhone! Claim your prize here https://win-now.click and pay 2.95 € shipping", 'prize-or-investment'],
  ['code request', 'Hey, I sent you a code by SMS by mistake, can you send me the code? Urgent please', 'pressure-and-payment'],
  ['benign 1', 'Kommst du heute Abend zum Essen? Bring bitte Brot mit.', null],
  ['benign 2', 'Meeting moved to 3pm, see agenda in the doc.', null],
  ['benign 3', 'Happy birthday! Have a great day', null],
  ['benign link', 'Look at this article https://www.zeit.de/digital/2026/12/ki', null],
];

describe('classify', () => {
  for (const [name, text, want] of cases) {
    it(name, () => expect(classify(text).pattern).toBe(want));
  }
  it('agent instructions win', () => expect(classify('anything', true).pattern).toBe('hidden-instructions-for-agents'));
  it('secret in message', () => expect(classify('my key', false, true).pattern).toBe('secret-in-message'));
});

describe('formatFinding', () => {
  it('names pattern, reasons, steps and busted link (EN)', () => {
    const r = formatFinding(classify(cases[1][1]), 'en');
    expect(r).toContain('Looks like: the "Hi mum, new number" scam.');
    expect(r).toContain('What gave it away:');
    expect(r).toMatch(/1\. .+\n2\. .+\n3\. /);
    expect(r).toContain('withrai.xyz/busted/hi-mum-new-number');
    expect(r).toContain('A signal, not a verdict.');
  });
  it('German copy', () => {
    const r = formatFinding(classify(cases[3][1]), 'de');
    expect(r).toContain('Sieht aus wie: eine gefälschte Bank-Warnung.');
    expect(r).toContain('withrai.xyz/busted/fake-bank-verify-1h');
  });
  it('patterns without an entry link to the library index', () => {
    expect(formatFinding(classify(cases[7][1]), 'en')).toContain('More on this: withrai.xyz/busted\n');
  });
  it('nothing found is not a clean bill of health', () => {
    const r = formatFinding(classify('Happy birthday!'), 'en');
    expect(r).toContain('not a clean bill of health');
    expect(r).toContain('withrai.xyz/busted');
  });
  it('never scores, never judges, no emojis, never echoes the message', () => {
    for (const [, text] of cases) {
      for (const lang of ['en', 'de'] as const) {
        const r = formatFinding(classify(text), lang);
        expect(r).not.toMatch(/\d+\s?%|confidence|BLOCKED|FLAGGED|verdict:|safe\b|sicher\b/i);
        expect(r).not.toMatch(/\p{Extended_Pictographic}/u);
        expect(r).not.toContain(text.slice(0, 25));
      }
    }
  });
  it('language from Telegram code', () => {
    expect(langFrom('de')).toBe('de');
    expect(langFrom('de-AT')).toBe('de');
    expect(langFrom('es')).toBe('en');
    expect(langFrom(undefined)).toBe('en');
  });
});
