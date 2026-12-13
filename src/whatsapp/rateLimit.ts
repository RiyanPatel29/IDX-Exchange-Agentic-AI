// Week 10: per-user rate limit, so one chat (or a stuck loop) can't burn the model quota
// or hammer MySQL. Defaults: 15 messages a minute and 300 a day per sender.
//
// State lives in data/ratelimit/<hash>.json (hashed sender id, like sessions).
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface LimitConfig { perMinute: number; perDay: number }
export const DEFAULT_LIMITS: LimitConfig = {
  perMinute: Number(process.env.RATE_LIMIT_PER_MINUTE || 15),
  perDay: Number(process.env.RATE_LIMIT_PER_DAY || 300),
};

export interface LimitResult { ok: boolean; retryAfterSec: number; reason: "minute" | "day" | null }

interface State { recent: number[]; day: string; dayCount: number; warned: number }

export const hashUser = (userId: string) => createHash("sha256").update(String(userId || "me")).digest("hex").slice(0, 20);

// Pure check + update, so it's easy to test with a fake clock
export function checkLimit(st: State, now: number, cfg: LimitConfig): { result: LimitResult; next: State } {
  const day = new Date(now).toISOString().slice(0, 10);
  const next: State = {
    recent: st.recent.filter((t) => now - t < 60_000),
    day,
    dayCount: st.day === day ? st.dayCount : 0,
    warned: st.warned,
  };
  if (next.dayCount >= cfg.perDay) {
    const tomorrow = Date.parse(`${day}T00:00:00Z`) + 86_400_000;
    return { result: { ok: false, retryAfterSec: Math.ceil((tomorrow - now) / 1000), reason: "day" }, next };
  }
  if (next.recent.length >= cfg.perMinute) {
    const wait = 60_000 - (now - Math.min(...next.recent));
    return { result: { ok: false, retryAfterSec: Math.max(1, Math.ceil(wait / 1000)), reason: "minute" }, next };
  }
  next.recent.push(now);
  next.dayCount += 1;
  return { result: { ok: true, retryAfterSec: 0, reason: null }, next };
}

export function limitMessage(r: LimitResult): string {
  if (r.reason === "day") return "You've hit today's message limit for the IDX assistant. It resets at midnight UTC.";
  return `You're sending messages faster than I can keep up. Please wait ${r.retryAfterSec} seconds and try again.`;
}

export interface RateLimiter { hit(userId: string): Promise<LimitResult> }

export class MemoryRateLimiter implements RateLimiter {
  private map = new Map<string, State>();
  constructor(private cfg = DEFAULT_LIMITS, private clock = () => Date.now()) {}
  async hit(userId: string) {
    const k = hashUser(userId);
    const { result, next } = checkLimit(this.map.get(k) ?? { recent: [], day: "", dayCount: 0, warned: 0 }, this.clock(), this.cfg);
    this.map.set(k, next);
    return result;
  }
}

export class FileRateLimiter implements RateLimiter {
  constructor(private dir = path.resolve(process.env.RATE_LIMIT_DIR || "data/ratelimit"), private cfg = DEFAULT_LIMITS) {}
  async hit(userId: string) {
    const file = path.join(this.dir, `${hashUser(userId)}.json`);
    let st: State = { recent: [], day: "", dayCount: 0, warned: 0 };
    try { st = { ...st, ...JSON.parse(await readFile(file, "utf8")) }; } catch { /* first message */ }
    const { result, next } = checkLimit(st, Date.now(), this.cfg);
    await mkdir(this.dir, { recursive: true });
    await writeFile(file, JSON.stringify(next));
    return result;
  }
}
