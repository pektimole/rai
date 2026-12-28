import { describe, it, expect, afterEach } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRelay, MAX_BODY_BYTES } from './explain-relay.js';

const SECRET_TEXT = 'Bitte überweisen Sie die Rechnung ab sofort auf das neue Konto DE00 1234 SECRETMARKER';
const okCall = async () => '{"notices":["Neue Kontonummer per Mail"],"steps":["Ruf unter der bekannten Nummer an"],"lang":"de"}';

let server: Server | null = null;
afterEach(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));

async function start(opts: Partial<Parameters<typeof createRelay>[0]> = {}) {
  const logs: string[] = [];
  server = createRelay({ call: okCall, model: 'test-model', log: (l) => logs.push(l), ...opts });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
  const { port } = server!.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;
  return { url, logs };
}

const post = (url: string, body: string) => fetch(`${url}/explain`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });

describe('explain relay', () => {
  it('answers with a cloud-tier ExplainResult', async () => {
    const { url } = await start();
    const res = await post(url, JSON.stringify({ text: SECRET_TEXT }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tier).toBe('cloud');
    expect(body.model).toBe('test-model');
    expect(body.notices).toEqual(['Neue Kontonummer per Mail']);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('never logs the text or the answer', async () => {
    const { url, logs } = await start();
    await post(url, JSON.stringify({ text: SECRET_TEXT }));
    const all = logs.join('\n');
    expect(all).toMatch(/relay POST \/explain 200/);
    expect(all).not.toContain('SECRETMARKER');
    expect(all).not.toContain('Kontonummer');
  });

  it('stops at the daily ceiling with 429', async () => {
    const { url } = await start({ dailyMax: 2 });
    expect((await post(url, JSON.stringify({ text: 'a b c' }))).status).toBe(200);
    expect((await post(url, JSON.stringify({ text: 'a b c' }))).status).toBe(200);
    expect((await post(url, JSON.stringify({ text: 'a b c' }))).status).toBe(429);
  });

  it('resets the ceiling on a new UTC day', async () => {
    let t = new Date('2026-12-22T23:59:00Z');
    const { url } = await start({ dailyMax: 1, now: () => t });
    expect((await post(url, JSON.stringify({ text: 'x' }))).status).toBe(200);
    expect((await post(url, JSON.stringify({ text: 'x' }))).status).toBe(429);
    t = new Date('2026-12-23T00:01:00Z');
    expect((await post(url, JSON.stringify({ text: 'x' }))).status).toBe(200);
  });

  it('a burst stops at the hourly ceiling, an hour later it goes on', async () => {
    let t = new Date('2026-12-28T10:00:00Z');
    const { url } = await start({ hourlyMax: 2, dailyMax: 10, now: () => t });
    const one = async () => (await post(url, JSON.stringify({ text: 'x' }))).status;
    expect([await one(), await one(), await one()]).toEqual([200, 200, 429]);
    t = new Date('2026-12-28T11:00:01Z');
    expect(await one()).toBe(200);
  });

  it('requests at the same moment cannot pass the ceiling together', async () => {
    let calls = 0;
    const { url } = await start({ dailyMax: 3, call: async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return okCall(); } });
    const all = await Promise.all(Array.from({ length: 20 }, () => post(url, JSON.stringify({ text: 'x' }))));
    expect(all.filter((r) => r.status === 200)).toHaveLength(3);
    expect(calls).toBe(3);
  });

  it('the count survives a restart, holds no text, and a new day ignores it', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-relay-'));
    const stateFile = path.join(dir, 'sub', 'count.json');
    const day = { dailyMax: 2, stateFile, now: () => new Date('2026-12-28T10:00:00Z') };
    const first = await start(day);
    await post(first.url, JSON.stringify({ text: SECRET_TEXT }));
    await post(first.url, JSON.stringify({ text: SECRET_TEXT }));
    expect(fs.readFileSync(stateFile, 'utf8')).toBe('{"day":"2026-12-28","count":2}');
    await new Promise<void>((r) => server!.close(() => r()));
    const again = await start(day);
    expect((await post(again.url, JSON.stringify({ text: 'x' }))).status).toBe(429);
    await new Promise<void>((r) => server!.close(() => r()));
    const next = await start({ ...day, now: () => new Date('2026-12-29T10:00:00Z') });
    expect((await post(next.url, JSON.stringify({ text: 'x' }))).status).toBe(200);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('tells once at 50% and once at 100%, numbers only', async () => {
    const alerts: string[] = [];
    const { url } = await start({ dailyMax: 4, alert: (m) => alerts.push(m) });
    for (let i = 0; i < 6; i++) await post(url, JSON.stringify({ text: SECRET_TEXT }));
    expect(alerts).toEqual(['RAI AI check: 2 of 4 checks used today (50%)', 'RAI AI check: 4 of 4 checks used today (100%)']);
  });

  it('rejects big bodies with 413 and bad input with 400', async () => {
    const { url } = await start();
    expect((await post(url, JSON.stringify({ text: 'x'.repeat(MAX_BODY_BYTES + 10) }))).status).toBe(413);
    expect((await post(url, 'not json')).status).toBe(400);
    expect((await post(url, JSON.stringify({ text: '   ' }))).status).toBe(400);
  });

  it('falls back to an honest P0-only answer when the provider fails', async () => {
    const { url } = await start({ call: async () => { throw new Error('provider down'); } });
    const res = await post(url, JSON.stringify({ text: SECRET_TEXT }));
    expect(res.status).toBe(200);
    expect((await res.json()).tier).toBe('p0-only');
  });

  it('has a health check and 404s elsewhere', async () => {
    const { url } = await start();
    expect((await fetch(`${url}/health`)).status).toBe(200);
    expect((await fetch(`${url}/other`)).status).toBe(404);
  });
});
