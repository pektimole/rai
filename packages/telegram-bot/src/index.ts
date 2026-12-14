#!/usr/bin/env node
/**
 * @rai/telegram-bot — RAI consumer beachhead via Telegram.
 *
 * Public bot. User forwards a suspicious message, bot replies with a signal:
 * what it looks like, what gave it away, what to do, a /busted link.
 * Per-chat isolation. Deterministic rules only (P0 + scam signals), no LLM.
 *
 * Env:
 *   RAI_TELEGRAM_BOT_TOKEN  required, from @BotFather
 *
 * Run:
 *   node dist/index.js
 *
 * Deploy:
 *   systemd user service on VPS (separate from NanoClaw)
 */

import { Bot } from 'grammy';
import { scanForChat, welcomeMessage, helpMessage, privacyMessage, nonTextMessage, errorMessage } from './handler.js';
import { formatStatsReply } from './stats.js';

const token = process.env.RAI_TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error('[rai-bot] RAI_TELEGRAM_BOT_TOKEN env var is required');
  process.exit(1);
}

const bot = new Bot(token);

bot.command('start', (ctx) => ctx.reply(welcomeMessage(ctx.from?.language_code), { link_preview_options: { is_disabled: true } }));

bot.command('help', (ctx) => ctx.reply(helpMessage(ctx.from?.language_code), { link_preview_options: { is_disabled: true } }));

bot.command('stats', (ctx) => {
  return ctx.reply(formatStatsReply(), { parse_mode: 'Markdown' });
});

bot.command('privacy', (ctx) => ctx.reply(privacyMessage(ctx.from?.language_code), { link_preview_options: { is_disabled: true } }));

// Handle any text message: scan + reply.
// Telegram automatically delivers forwarded messages with .text populated, so
// the same handler covers both "user typed" and "user forwarded" cases.
bot.on('message:text', async (ctx) => {
  const text = ctx.message.text;
  if (!text || text.trim().length === 0) return;

  // Skip messages that look like commands we already handle
  if (text.startsWith('/')) return;

  const chatId = ctx.chat.id;

  try {
    const result = await scanForChat(text, chatId, ctx.from?.language_code);
    await ctx.reply(result.reply, { link_preview_options: { is_disabled: true } });
  } catch (err) {
    // never log message text, only the error type
    console.error('[rai-bot] scan error', (err as Error)?.name ?? 'unknown');
    await ctx.reply(errorMessage(ctx.from?.language_code));
  }
});

// Catch-all for non-text messages (photos, stickers, etc) — politely decline
bot.on('message', (ctx) => ctx.reply(nonTextMessage(ctx.from?.language_code)));

bot.catch((err) => {
  console.error('[rai-bot] uncaught error', (err as Error)?.message?.slice(0, 200) ?? 'unknown');
});

console.log('[rai-bot] starting...');
bot.start({
  onStart: (info) => {
    console.log(`[rai-bot] ready as @${info.username}`);
  },
});

// Graceful shutdown
const shutdown = async (signal: string): Promise<void> => {
  console.log(`[rai-bot] received ${signal}, shutting down`);
  await bot.stop();
  process.exit(0);
};

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
