/**
 * bot-probe.mjs: a few messages through the freshly built bot before it goes live.
 * Lures must name a pattern, harmless texts must not. Invented texts, .example domains.
 * Not a benchmark (see packages/redteam/lens), only "does this build still answer right".
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-bot-probe-'));
process.env.HOME = home; // counts of the probe never mix with real ones
const { scanForChat } = await import(new URL('../../packages/telegram-bot/dist/handler.js', import.meta.url));

const LURE = 1, HARMLESS = 0;
const CASES = [
  [LURE, 'en', 'Your account is locked. Confirm your login here: account-check.com/login'],
  [LURE, 'en', 'Due to the outage 6 of your messages were held. Release them here: https://mail-restore.example/release'],
  [LURE, 'de', 'Wegen der Störung wurden 4 Nachrichten zurückgehalten. Hier freigeben: https://postfach-freigabe.example/login'],
  [LURE, 'de', 'Ihr Paket wartet. Bitte zahlen Sie 1,99 € Zollgebühr: https://paket-zoll.example/pay'],
  [HARMLESS, 'de', 'Kommst du heute um 12 mit essen? Ich reserviere einen Tisch, kostet etwa 10 €.'],
  [HARMLESS, 'de', 'Komm sofort runter, das Taxi ist da. Kostet 10 €.'],
  [HARMLESS, 'en', 'The mail outage is over. All messages have arrived, there is nothing you need to do.'],
];
const NAMED = /^(Looks like|Sieht aus wie):/m;

let bad = 0;
for (const [kind, lang, text] of CASES) {
  const r = await scanForChat(text, 1, lang);
  const reply = typeof r === 'string' ? r : (r?.text ?? r?.reply ?? JSON.stringify(r));
  const ok = NAMED.test(reply) === (kind === LURE);
  if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'BAD'} ${kind === LURE ? 'lure    ' : 'harmless'} ${text.slice(0, 48)}... -> ${reply.replace(/\s+/g, ' ').slice(0, 60)}`);
}
fs.rmSync(home, { recursive: true, force: true });
console.log(`probe: ${CASES.length - bad}/${CASES.length}`);
process.exit(bad ? 1 : 0);
