/**
 * ai-check.ts: "Check with AI" button under a reply [Sprint 2 D8, 2026-12-28].
 *
 * Off unless RAI_AI_CHECK_URL is set (the relay, packages/core/explain-relay.ts).
 *
 * The default check stays rules only. Tapping the button is the consent, for that one
 * message: the line above the button says where the text goes. The bot keeps no text,
 * it reads the original from Telegram's own reply link at the moment of the tap.
 */
import { renderExplain, type ExplainResult } from '@rai/core';
import type { Lang } from './scam-signals.js';

export const AI_BUTTON = /^ai:([01])$/;
/** The button remembers one bit: did the fixed rules see something? */
export const buttonData = (rulesSawSomething: boolean) => `ai:${rulesSawSomething ? 1 : 0}`;

/** Free checks per chat and day (D4). */
export const DAILY_FREE = 10;
/** Tries per chat and day, answered or not. Without it a chat whose messages make the
 *  model fail could use up everyone's checks: failed ones are free for the chat, not for us. */
export const DAILY_TRIES = 20;
/** Pause between two checks in one chat. */
export const PAUSE_MS = 10_000;
/** Checks running at the same moment, all chats together. */
export const MAX_RUNNING = 5;
const RELAY_TIMEOUT_MS = 40_000;

export const AI_COPY = {
  offer: {
    en: 'Want a closer look? The AI check sends this one message to a DeepSeek model that runs in the EU, at Doubleword, through OpenRouter. Not to DeepSeek itself. Only if you tap.',
    de: 'Genauer hinschauen? Die KI-Prüfung schickt diese eine Nachricht an ein DeepSeek-Modell, das in der EU läuft, bei Doubleword, über OpenRouter. Nicht an DeepSeek selbst. Nur wenn du tippst.',
  },
  button: { en: 'Check with AI', de: 'Mit KI prüfen' },
  working: { en: 'Checking, about 10 seconds.', de: 'Ich prüfe, das dauert etwa 10 Sekunden.' },
  gone: {
    en: 'I cannot see that message any more. Forward it again and tap the button there.',
    de: 'Ich sehe die Nachricht nicht mehr. Leite sie noch einmal weiter und tippe dort auf den Button.',
  },
  limit: {
    en: `That was your ${DAILY_FREE} AI checks for today. The normal check keeps working, and tomorrow there are new ones.`,
    de: `Das waren deine ${DAILY_FREE} KI-Prüfungen für heute. Die normale Prüfung läuft weiter, morgen gibt es neue.`,
  },
  busy: {
    en: 'One AI check at a time, please. Tap again in a few seconds.',
    de: 'Bitte eine KI-Prüfung nach der anderen. Tippe in ein paar Sekunden noch einmal.',
  },
  full: {
    en: 'The AI checks are used up for the moment, for everyone. That says nothing about the message. The normal check keeps working. If it asks for money, a code or a quick tap, check it with someone on a number you already have.',
    de: 'Die KI-Prüfungen sind im Moment für alle aufgebraucht. Das sagt nichts über die Nachricht. Die normale Prüfung läuft weiter. Will sie Geld, einen Code oder einen schnellen Klick, frag über eine Nummer nach, die du schon hast.',
  },
  failed: {
    en: 'The AI check did not answer. That says nothing about the message. If it asks for money, a code or a quick tap, check it with someone on a number you already have.',
    de: 'Die KI-Prüfung hat nicht geantwortet. Das sagt nichts über die Nachricht. Will sie Geld, einen Code oder einen schnellen Klick, frag über eine Nummer nach, die du schon hast.',
  },
  disagree: {
    en: 'My fixed rules did see something in this message. When the two disagree, check it another way before you act.',
    de: 'Meine festen Regeln haben in der Nachricht etwas gesehen. Wenn beide sich widersprechen, prüf auf einem anderen Weg, bevor du etwas tust.',
  },
  privacy: {
    en: '\n\nAI check, only when you tap the button\n\n- That one message goes to DeepSeek V4.1 Flash, an open AI model. It runs at Doubleword in the EU, not at DeepSeek, and is reached through OpenRouter. Nothing else about you goes along.\n- RAI only uses AI providers listed as neither storing messages nor training on them.\n- I do not store the message or the answer.\n- I keep a count per chat in memory for the daily limit. It is gone after a day or a restart.',
    de: '\n\nKI-Prüfung, nur wenn du auf den Button tippst\n\n- Diese eine Nachricht geht an DeepSeek V4.1 Flash, ein offenes KI-Modell. Es läuft bei Doubleword in der EU, nicht bei DeepSeek, und wird über OpenRouter erreicht. Sonst geht nichts über dich mit.\n- RAI nutzt nur KI-Anbieter, die laut Liste keine Nachrichten speichern und nicht damit trainieren.\n- Ich speichere weder die Nachricht noch die Antwort.\n- Für das Tageslimit zähle ich pro Chat im Arbeitsspeicher mit. Das ist nach einem Tag oder einem Neustart weg.',
  },
} satisfies Record<string, Record<Lang, string>>;

const CHECKED: Record<ExplainResult['lang'], string> = {
  en: 'Checked with AI (DeepSeek model, run in the EU). I stored nothing. A signal, not a verdict. You decide.',
  de: 'Mit KI geprüft (DeepSeek-Modell, läuft in der EU). Ich habe nichts gespeichert. Ein Signal, kein Urteil. Du entscheidest.',
  es: 'Revisado con IA (modelo DeepSeek, en la UE). No he guardado nada. Una señal, no un veredicto. Tú decides.',
};

export type Gate = 'go' | 'limit' | 'busy' | 'full';

/**
 * Who may start a check now. Counts per chat, in memory only, a new day starts empty.
 * Every 'go' must be followed by exactly one done().
 */
export function aiGate(o: { free?: number; tries?: number; pauseMs?: number; maxRunning?: number; now?: () => number } = {}) {
  const { free = DAILY_FREE, tries = DAILY_TRIES, pauseMs = PAUSE_MS, maxRunning = MAX_RUNNING, now = Date.now } = o;
  const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
  let day = dayOf(now());
  let running = 0;
  const chats = new Map<number, { answered: number; tried: number; running: boolean; last: number }>();
  return {
    start(chatId: number): Gate {
      const t = now();
      if (day !== dayOf(t)) {
        day = dayOf(t);
        // A check that is still running keeps its lock over midnight.
        for (const [id, c] of chats) if (c.running) Object.assign(c, { answered: 0, tried: 0 }); else chats.delete(id);
      }
      const c = chats.get(chatId) ?? { answered: 0, tried: 0, running: false, last: -Infinity };
      if (c.running || t - c.last < pauseMs) return 'busy';
      if (c.answered >= free || c.tried >= tries) return 'limit';
      if (running >= maxRunning) return 'full';
      running++;
      chats.set(chatId, { ...c, tried: c.tried + 1, running: true });
      return 'go';
    },
    /** answered = the person got an AI answer. Only those count against the free checks. */
    done(chatId: number, answered: boolean): void {
      const c = chats.get(chatId);
      if (!c?.running) return;
      running--;
      c.running = false;
      c.last = now();
      if (answered) c.answered++;
    },
  };
}

export type AiAnswer = { ok: boolean; text: string };

/** Ask the relay. Never throws, never logs the text. */
export async function aiCheck(text: string, lang: Lang, rulesSawSomething: boolean, url: string, fetchFn: typeof fetch = fetch): Promise<AiAnswer> {
  try {
    const res = await fetchFn(`${url.replace(/\/$/, '')}/explain`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
    });
    if (res.status === 429) return { ok: false, text: AI_COPY.full[lang] };
    if (!res.ok) return { ok: false, text: AI_COPY.failed[lang] };
    const r = (await res.json()) as ExplainResult;
    // p0-only = no model answered. Showing that as an AI answer would be a lie.
    if (r.tier === 'p0-only' || !Array.isArray(r.notices) || r.notices.length === 0) return { ok: false, text: AI_COPY.failed[lang] };
    const out = renderExplain({ ...r, note: CHECKED[r.lang] ?? CHECKED.en });
    return { ok: true, text: rulesSawSomething && r.stands_out === false ? `${out}\n\n${AI_COPY.disagree[lang]}` : out };
  } catch {
    return { ok: false, text: AI_COPY.failed[lang] };
  }
}
