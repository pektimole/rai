#!/usr/bin/env node
/**
 * @rai/telegram-bot — RAI consumer beachhead via Telegram.
 *
 * Public bot. User forwards a suspicious message, bot replies with a signal:
 * what it looks like, what gave it away, what to do, a /busted link.
 * Per-chat isolation. Default: deterministic rules only (P0 + scam signals), no LLM.
 * Optional "Check with AI" button per message (ai-check.ts), off unless RAI_AI_CHECK_URL is set.
 *
 * Env:
 *   RAI_TELEGRAM_BOT_TOKEN  required, from @BotFather
 *   RAI_AI_CHECK_URL        optional, the explain relay (http://127.0.0.1:8787). Unset = no AI button
 *
 * Run:
 *   node dist/index.js
 *
 * Deploy:
 *   systemd user service on VPS (separate from NanoClaw)
 */

import { Bot, InlineKeyboard } from 'grammy';
import { scanForChat, welcomeMessage, helpMessage, privacyMessage, nonTextMessage, errorMessage } from './handler.js';
import { formatStatsReply, recordStart } from './stats.js';
import { langFrom } from './scam-signals.js';
import { AI_BUTTON, AI_COPY, aiCheck, aiGate, buttonData } from './ai-check.js';

const token = process.env.RAI_TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error('[rai-bot] RAI_TELEGRAM_BOT_TOKEN env var is required');
  process.exit(1);
}

const aiUrl = process.env.RAI_AI_CHECK_URL?.trim() || null;
const gate = aiGate();

const bot = new Bot(token);

bot.command('start', (ctx) => {
  try {
    recordStart(ctx.match);
  } catch {
    console.error('[rai-bot] start not counted'); // counting must never cost anyone the welcome
  }
  return ctx.reply(welcomeMessage(ctx.from?.language_code), { link_preview_options: { is_disabled: true } });
});

bot.command('help', (ctx) => ctx.reply(helpMessage(ctx.from?.language_code), { link_preview_options: { is_disabled: true } }));

bot.command('stats', (ctx) => {
  return ctx.reply(formatStatsReply(), { parse_mode: 'Markdown' });
});

bot.command('privacy', (ctx) => ctx.reply(privacyMessage(ctx.from?.language_code) + (aiUrl ? AI_COPY.privacy[langFrom(ctx.from?.language_code)] : ''), { link_preview_options: { is_disabled: true } }));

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
    if (!aiUrl) {
      await ctx.reply(result.reply, { link_preview_options: { is_disabled: true } });
      return;
    }
    const lang = langFrom(ctx.from?.language_code);
    // Sent as a reply, so the button can find the original later without the bot keeping it.
    await ctx.reply(`${result.reply}\n\n${AI_COPY.offer[lang]}`, {
      link_preview_options: { is_disabled: true },
      reply_parameters: { message_id: ctx.message.message_id, allow_sending_without_reply: true },
      reply_markup: new InlineKeyboard().text(AI_COPY.button[lang], buttonData(result.pattern !== null)),
    });
  } catch (err) {
    // never log message text, only the error type
    console.error('[rai-bot] scan error', (err as Error)?.name ?? 'unknown');
    await ctx.reply(errorMessage(ctx.from?.language_code));
  }
});

bot.callbackQuery(AI_BUTTON, async (ctx) => {
  const lang = langFrom(ctx.from.language_code);
  const shown = ctx.callbackQuery.message;
  const chatId = ctx.chat?.id;
  const original = shown && 'reply_to_message' in shown ? shown.reply_to_message : undefined;
  const text = original?.text;
  if (!aiUrl || !shown || chatId === undefined || !original || !text) {
    await ctx.answerCallbackQuery();
    await ctx.reply(AI_COPY.gone[lang]);
    return;
  }
  const may = gate.start(chatId);
  if (may === 'busy') {
    // A small note on the button, no message: fast tapping must not make the bot write a lot.
    await ctx.answerCallbackQuery({ text: AI_COPY.busy[lang] });
    return;
  }
  if (may !== 'go') {
    await ctx.answerCallbackQuery();
    await ctx.reply(AI_COPY[may][lang]);
    return;
  }
  // From here on the gate is taken: nothing before aiCheck may throw past it.
  await ctx.answerCallbackQuery({ text: AI_COPY.working[lang] }).catch(() => undefined);
  // One tap, one check.
  await ctx.editMessageReplyMarkup().catch(() => undefined);
  await ctx.replyWithChatAction('typing').catch(() => undefined);
  // Not awaited: grammY handles updates one by one, and a 10 second wait here
  // would hold up everyone else who writes to the bot.
  void aiCheck(text, lang, ctx.match[1] === '1', aiUrl)
    .then(async (answer) => {
      gate.done(chatId, answer.ok);
      await ctx.reply(answer.text, {
        link_preview_options: { is_disabled: true },
        reply_parameters: { message_id: original.message_id, allow_sending_without_reply: true },
      });
    })
    .catch((err) => console.error('[rai-bot] ai check error', (err as Error)?.name ?? 'unknown'));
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
