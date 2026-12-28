import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scanForChat } from './handler.js';

// The homepage shows this message with the bot's answer. If the bot's wording
// or rules change, this fails, so the site never shows an answer the bot no longer gives.
describe('homepage example', () => {
  it('matches what the bot really answers', async () => {
    const html = readFileSync(new URL('../../../assets/landing/index.html', import.meta.url), 'utf8');
    const card = html.slice(html.indexOf('<div class="lab">example message</div>'));
    const message = card.match(/<p class="q">(.*?)<\/p>/)![1];
    const { reply } = await scanForChat(message, 1, 'en');
    const end = card.indexOf('</section>');
    const shown = [...card.slice(0, end).matchAll(/<(?:li|b)>(.*?)<\/(?:li|b)>/g)].map((m) => m[1]);
    expect(shown).toHaveLength(9);
    for (const line of shown) expect(reply).toContain(line);
  });
});
