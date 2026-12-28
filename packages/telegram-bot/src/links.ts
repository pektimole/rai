/**
 * links.ts: web addresses written without https:// or www [P-024, 2026-12-27].
 *
 * Phones turn "account-check.com/login" into a tappable link, so scam texts often
 * leave the https:// out. The link rules (here and in core) look for https://, so
 * these addresses are spelled out before the scan. The text is only changed in
 * memory for matching, the reply never quotes it.
 *
 * Identical copies live in packages/telegram-bot/src, packages/extension/src/shared
 * and packages/mobile-pwa/src/scanner (a redteam test compares them) [P-024, 2026-12-28].
 */

// Endings that are rarely an ordinary word after a full stop.
const PLAIN = new Set(
  ('com net org info biz de at ch li eu uk co io app dev tv fr es nl pt ie se dk fi cz ro hu gr ru cn tr ai ' +
    'xyz icu vip pw top buzz cfd sbs cyou site website').split(' '),
);
// Endings that are also ordinary words or file types ("log.in", "do.it", "main.cc").
// These count only with a path, a hyphen, a digit or a subdomain.
const WORDLIKE = new Set(
  ('it in is me so no to be us am pl cc online shop store club live link click support help pro life world today ' +
    'space tech cloud digital email services center group finance bank').split(' '),
);
// People name these in everyday messages and in real advice ("open paypal.com yourself").
// Skipped only when written bare: with a path or as part of a longer address they count.
const EVERYDAY = new Set(
  ('google.com google.de gmail.com youtube.com microsoft.com office.com outlook.com apple.com icloud.com paypal.com paypal.de ' +
    'amazon.com amazon.de amazon.es amazon.co.uk ebay.com ebay.de ebay.co.uk dhl.de dhl.com hermes.de myhermes.de dpd.de dpd.com ups.com gls.de correos.es ' +
    'sparkasse.de commerzbank.de deutsche-bank.de ing.de n26.com dkb.de comdirect.de postbank.de volksbank.de santander.com bbva.es caixabank.es revolut.com ' +
    'gov.uk wikipedia.org bahn.de kleinanzeigen.de withrai.xyz').split(' '),
);

const ADDRESS = /(?<![\w@:/.\-%=?&#äöüß])((?:[a-z0-9äöüß-]{1,63}\.){1,6})([a-z]{2,10})(?![\wäöüß@-]|\.[a-z0-9])(:\d{2,5})?(\/[^\s<>"']*)?/gi;

/**
 * Spell out bare addresses as https:// links.
 * `need` sets how much an address must show to count:
 *   any   plain domains too
 *   odd   a path, hyphen, digit or subdomain ("the shop is oldbooks.co.uk" does not count)
 *   path  a path ("20 € at pizzeria-roma.com" does not count)
 */
export function spellOutLinks(text: string, need: 'any' | 'odd' | 'path' = 'any'): string {
  return text.replace(ADDRESS, (match, labels: string, ending: string, _port, path?: string) => {
    const host = labels + ending;
    const tld = ending.toLowerCase();
    // "locked today.Es ist": a capital after the full stop starts a sentence.
    if (ending !== tld && host !== host.toUpperCase()) return match;
    const hasPath = !!path && path.length > 1;
    if (!hasPath && (need === 'path' || EVERYDAY.has(host.toLowerCase()))) return match;
    // "co.uk" is one ending, not a subdomain.
    const depth = labels.replace(/\b(co|com|org|gov|ac)\.$/i, '').split('.').length;
    const distinct = hasPath || /[-\d]/.test(labels) || depth > 2;
    if (need === 'odd' && !distinct) return match;
    if (!PLAIN.has(tld) && !(WORDLIKE.has(tld) && distinct)) return match;
    return `https://${match}`;
  });
}
