import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { loadStats, recordScan, recordStart, formatStatsReply } from './stats.js';

const origHome = process.env.HOME;

describe('stats', () => {
  beforeEach(() => {
    process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-stats-'));
  });

  afterEach(() => {
    process.env.HOME = origHome;
  });

  it('starts empty', () => {
    const s = loadStats();
    expect(s.global.total_scans).toBe(0);
  });

  it('records a clean scan', () => {
    recordScan('clean');
    const s = loadStats();
    expect(s.global.total_scans).toBe(1);
    expect(s.global.total_threats).toBe(0);
  });

  it('records a threat (blocked)', () => {
    recordScan('blocked');
    const s = loadStats();
    expect(s.global.total_threats).toBe(1);
  });

  it('records a threat (flagged)', () => {
    recordScan('flagged');
    const s = loadStats();
    expect(s.global.total_threats).toBe(1);
  });

  it('drops chat ids and user counts from a file written by an older version', () => {
    const file = path.join(process.env.HOME!, '.rai', 'telegram-stats.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
      global: { total_users: 1, total_scans: 5, total_threats: 2, first_scan: 'a', last_scan: 'b' },
      daily: { '2026-01-01': { scans: 5, threats: 2, unique_users: 1, user_ids: [987654321] } },
      users: { '987654321': { scans: 5, threats: 2, first_seen: 'a', last_seen: 'b' } },
    }));
    recordScan('clean');
    const saved = fs.readFileSync(file, 'utf-8');
    expect(saved).not.toMatch(/987654321|user/);
    const s = loadStats();
    expect(s.global).toMatchObject({ total_scans: 6, total_threats: 2, first_scan: 'a' });
    expect(s.daily['2026-01-01']).toEqual({ scans: 5, threats: 2 });
  });

  it('counts starts per known label, and never keeps what else a link carries', () => {
    for (const p of ['home', 'home', '', undefined, 'tim_pek_4711', '__proto__']) recordStart(p);
    const file = path.join(process.env.HOME!, '.rai', 'telegram-stats.json');
    expect(fs.readFileSync(file, 'utf-8')).not.toMatch(/tim_pek|proto/);
    expect(Object.values(loadStats().starts)).toEqual([{ home: 2, none: 2, other: 2 }]);
    recordScan('clean');
    expect(Object.values(loadStats().starts)).toEqual([{ home: 2, none: 2, other: 2 }]);
  });

  it('does not show where people came from in the public /stats', () => {
    recordStart('ig');
    recordScan('clean');
    expect(formatStatsReply()).not.toMatch(/ig\b|start/i);
  });

  it('keeps the totals when one day entry is damaged', () => {
    recordScan('clean');
    const file = path.join(process.env.HOME!, '.rai', 'telegram-stats.json');
    fs.writeFileSync(file, JSON.stringify({
      global: { total_scans: 500, total_threats: 9 },
      daily: { '2026-01-01': null, '2026-01-02': { scans: 3, threats: 1 } },
    }));
    recordScan('clean');
    const s = loadStats();
    expect(s.global).toMatchObject({ total_scans: 501, total_threats: 9 });
    expect(s.daily['2026-01-02']).toEqual({ scans: 3, threats: 1 });
  });

  it('tracks daily breakdown', () => {
    recordScan('clean');
    recordScan('blocked');
    const s = loadStats();
    const today = new Date().toISOString().slice(0, 10);
    expect(s.daily[today].scans).toBe(2);
    expect(s.daily[today].threats).toBe(1);
  });

  it('formats stats reply with data', () => {
    recordScan('clean');
    recordScan('blocked');
    recordScan('flagged');
    const reply = formatStatsReply();
    expect(reply).not.toMatch(/users/i);
    expect(reply).toContain('Scans: 3');
    expect(reply).toContain('Threats detected: 2');
  });

  it('formats stats reply when empty', () => {
    const reply = formatStatsReply();
    expect(reply).toContain('No scans yet');
  });

  it('persists across reloads', () => {
    recordScan('blocked');
    const s1 = loadStats();
    const s2 = loadStats();
    expect(s1.global.total_scans).toBe(s2.global.total_scans);
    expect(s1.global.total_threats).toBe(1);
  });
});
