/**
 * stats.ts — Anonymous counters for @RAISecuritybot.
 *
 * Persists to ~/.rai/telegram-stats.json (same dir as scan-log).
 * Counts checks and matches, in total and per day. Nothing about who sent a
 * message: no chat id, no user count. Files written by older versions did
 * hold chat ids; loadStats() drops them, so the next save removes them.
 */

import * as fs from 'fs';
import * as path from 'path';

export interface DayStats {
  scans: number;
  threats: number;
}

export interface GlobalStats {
  total_scans: number;
  total_threats: number;
  first_scan: string;
  last_scan: string;
}

export interface StatsData {
  global: GlobalStats;
  daily: Record<string, DayStats>;
}

function statsPath(): string {
  const home = process.env.HOME || '/tmp';
  return path.join(home, '.rai', 'telegram-stats.json');
}

function emptyStats(): StatsData {
  return {
    global: { total_scans: 0, total_threats: 0, first_scan: '', last_scan: '' },
    daily: {},
  };
}

/** Copy only the known counters, so ids from an older file never survive. */
function countersOnly(raw: Partial<StatsData>): StatsData {
  const out = emptyStats();
  const g = raw.global;
  if (g) {
    out.global = {
      total_scans: g.total_scans ?? 0,
      total_threats: g.total_threats ?? 0,
      first_scan: g.first_scan ?? '',
      last_scan: g.last_scan ?? '',
    };
  }
  for (const [day, d] of Object.entries(raw.daily ?? {})) {
    if (!d || typeof d !== 'object') continue; // one damaged day must not reset the totals
    out.daily[day] = { scans: d.scans ?? 0, threats: d.threats ?? 0 };
  }
  return out;
}

export function loadStats(): StatsData {
  const p = statsPath();
  if (!fs.existsSync(p)) return emptyStats();
  try {
    return countersOnly(JSON.parse(fs.readFileSync(p, 'utf-8')) as Partial<StatsData>);
  } catch {
    return emptyStats();
  }
}

function saveStats(data: StatsData): void {
  const p = statsPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Record a scan. Call after every scanForChat(). Takes no user or chat id on purpose.
 */
export function recordScan(verdict: string): void {
  const data = loadStats();
  const now = new Date().toISOString();
  const isThreat = verdict === 'blocked' || verdict === 'flagged';

  data.global.total_scans += 1;
  if (isThreat) data.global.total_threats += 1;
  if (!data.global.first_scan) data.global.first_scan = now;
  data.global.last_scan = now;

  const day = (data.daily[today()] ??= { scans: 0, threats: 0 });
  day.scans += 1;
  if (isThreat) day.threats += 1;

  saveStats(data);
}

/**
 * Format global stats as Telegram-Markdown reply for /stats command.
 */
export function formatStatsReply(): string {
  const data = loadStats();
  const g = data.global;
  const day = data.daily[today()];

  if (g.total_scans === 0) {
    return `*RAI Stats*\n\nNo scans yet. Forward a message to get started.`;
  }

  const lines = [
    `*RAI Stats*`,
    ``,
    `*All time:*`,
    `• Scans: ${g.total_scans}`,
    `• Threats detected: ${g.total_threats}`,
    `• Detection rate: ${g.total_scans > 0 ? ((g.total_threats / g.total_scans) * 100).toFixed(1) : '0'}%`,
  ];

  if (day) {
    lines.push(
      ``,
      `*Today:*`,
      `• Scans: ${day.scans}`,
      `• Threats: ${day.threats}`,
    );
  }

  lines.push(``, `_Updated: ${g.last_scan.slice(0, 16).replace('T', ' ')} UTC_`);
  return lines.join('\n');
}
