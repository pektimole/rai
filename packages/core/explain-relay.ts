/**
 * explain-relay.ts: stateless cloud tier for surfaces that cannot run a local
 * model (Telegram bot button, phone app fallback). Sprint 2, decision D7.
 *
 *   POST /explain {"text": "...", "kind"?: "..."}  ->  ExplainResult JSON
 *   GET  /health                                    ->  {"ok": true}
 *
 * Privacy (Constitution Rule 4): request bodies and results are never logged
 * or stored. The log line per request holds only method, path, status and
 * duration. The text goes to the model provider (OpenRouter EU endpoint) and
 * nowhere else; callers must say so to the user before sending.
 *
 * Env: OPENROUTER_API_KEY (required), RAI_CLOUD_MODEL (default
 * deepseek/deepseek-v4.1-flash-1214), RAI_CLOUD_PROVIDER (default
 * doubleword/fp8/eu; the bot names this host to people), RAI_RELAY_DAILY_MAX (default 500, global ceiling,
 * resets at UTC midnight), RAI_RELAY_HOURLY_MAX (default 100, so a burst cannot use up
 * the whole day), RAI_RELAY_STATE (file that keeps today's number over a restart, default
 * ~/.rai/relay-count.json: a day and a count, nothing about anyone), RAI_ALERT_WEBHOOK
 * (optional, Slack-style incoming webhook, told once at 50% and once at 100% of the day),
 * RAI_RELAY_PORT (default 8787).
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { explain, openRouterCall, type ModelCall } from './explain.js';

/** A full Telegram message (4096 characters) fits in any script. */
export const MAX_BODY_BYTES = 20 * 1024;

export interface RelayOptions {
  /** Model call for the cloud tier. Injected in tests. */
  call: ModelCall;
  model: string;
  dailyMax?: number;
  /** Ceiling for any 60 minutes. Default: no extra limit. */
  hourlyMax?: number;
  /** Where today's count survives a restart. Unset = memory only. */
  stateFile?: string;
  /** Told once a day at 50% and once at 100%. Numbers only, never text. */
  alert?: (message: string) => void;
  /** Log sink. Receives metadata only, never text. */
  log?: (line: string) => void;
  now?: () => Date;
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    let tooBig = false;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        tooBig = true;
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(tooBig ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createRelay(opts: RelayOptions): Server {
  const dailyMax = opts.dailyMax ?? 500;
  const log = opts.log ?? ((l: string) => console.log(l));
  const now = opts.now ?? (() => new Date());
  let day = now().toISOString().slice(0, 10);
  let count = 0;
  const hourlyMax = opts.hourlyMax ?? Infinity;
  let recent: number[] = [];
  const told = new Set<number>();
  if (opts.stateFile) {
    try {
      const s = JSON.parse(fs.readFileSync(opts.stateFile, 'utf8')) as { day?: unknown; count?: unknown };
      if (s.day === day && Number.isSafeInteger(s.count) && (s.count as number) > 0) count = s.count as number;
    } catch {
      // No file yet or unreadable: start at zero, the spending limit on the key still holds.
    }
    for (const part of [0.5, 1]) if (count >= dailyMax * part) told.add(part);
  }
  const countOne = () => {
    count++;
    recent.push(now().getTime());
    if (opts.stateFile) {
      try {
        fs.mkdirSync(path.dirname(opts.stateFile), { recursive: true });
        fs.writeFileSync(opts.stateFile, JSON.stringify({ day, count }));
      } catch {
        log('relay count not saved');
      }
    }
    for (const part of [0.5, 1]) {
      if (count < dailyMax * part || told.has(part)) continue;
      told.add(part);
      const line = `RAI AI check: ${count} of ${dailyMax} checks used today (${part * 100}%)`;
      log(line);
      opts.alert?.(line);
    }
  };

  return createServer(async (req, res) => {
    const started = Date.now();
    let status = 500;
    try {
      const path = (req.url ?? '/').split('?')[0];
      if (req.method === 'GET' && path === '/health') {
        status = 200;
        return send(res, status, { ok: true });
      }
      if (req.method !== 'POST' || path !== '/explain') {
        status = 404;
        return send(res, status, { error: 'not_found' });
      }
      const today = now().toISOString().slice(0, 10);
      if (today !== day) {
        day = today;
        count = 0;
        told.clear();
      }
      const hourAgo = now().getTime() - 3_600_000;
      recent = recent.filter((t) => t > hourAgo);
      if (recent.length >= hourlyMax) {
        status = 429;
        return send(res, status, { error: 'hourly_limit' });
      }
      if (count >= dailyMax) {
        status = 429;
        return send(res, status, { error: 'daily_limit' });
      }
      const raw = await readBody(req);
      if (raw === null) {
        status = 413;
        return send(res, status, { error: 'too_large' });
      }
      let parsed: { text?: unknown; kind?: unknown };
      try {
        parsed = JSON.parse(raw);
      } catch {
        status = 400;
        return send(res, status, { error: 'bad_json' });
      }
      if (typeof parsed.text !== 'string' || parsed.text.trim() === '') {
        status = 400;
        return send(res, status, { error: 'text_required' });
      }
      // Reading the body took a moment: others may have taken the last places meanwhile.
      if (count >= dailyMax || recent.length >= hourlyMax) {
        status = 429;
        return send(res, status, { error: 'daily_limit' });
      }
      countOne();
      const result = await explain(
        { content: parsed.text, kind: typeof parsed.kind === 'string' ? parsed.kind : undefined },
        { tiers: [{ tier: 'cloud', model: opts.model, call: opts.call }] },
      );
      status = 200;
      return send(res, status, result);
    } catch {
      status = 500;
      return send(res, status, { error: 'internal' });
    } finally {
      log(`relay ${req.method} ${(req.url ?? '').split('?')[0]} ${status} ${Date.now() - started}ms`);
    }
  });
}

// Run as a service: node/tsx explain-relay.ts
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) {
    console.error('explain-relay: OPENROUTER_API_KEY is not set');
    process.exit(2);
  }
  const model = process.env.RAI_CLOUD_MODEL || 'deepseek/deepseek-v4.1-flash-1214';
  const provider = process.env.RAI_CLOUD_PROVIDER || 'doubleword/fp8/eu';
  const port = Number(process.env.RAI_RELAY_PORT || 8787);
  // A typo in the env must not switch a limit off (NaN compares false with everything).
  const limit = (name: string, fallback: number) => {
    const n = Number(process.env[name] || fallback);
    if (Number.isSafeInteger(n) && n > 0) return n;
    console.error(`explain-relay: ${name} is not a positive whole number`);
    process.exit(2);
  };
  const hook = process.env.RAI_ALERT_WEBHOOK;
  createRelay({
    call: openRouterCall(model, key, undefined, [provider]),
    model,
    dailyMax: limit('RAI_RELAY_DAILY_MAX', 500),
    hourlyMax: limit('RAI_RELAY_HOURLY_MAX', 100),
    stateFile: process.env.RAI_RELAY_STATE || path.join(os.homedir(), '.rai', 'relay-count.json'),
    alert: hook
      ? (text) => void fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(10_000) })
          .then((r) => { if (!r.ok) console.error(`relay alert not delivered (${r.status})`); })
          .catch(() => console.error('relay alert not delivered'))
      : undefined,
  }).listen(port, '127.0.0.1', () => console.log(`explain-relay on 127.0.0.1:${port}, model ${model}`));
}
