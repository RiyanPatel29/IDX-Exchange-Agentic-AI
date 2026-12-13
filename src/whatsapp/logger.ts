// Week 10: privacy-safe request log, one JSON line per message in data/logs/YYYY-MM-DD.jsonl.
// Records which agents ran, how long it took and whether anything failed, so you can
// debug "why didn't it reply?". It does NOT record phone numbers (hashed) or message
// text (only lengths), unless LOG_MESSAGES=true is set for local debugging.
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { hashUser } from "./rateLimit.ts";

export interface LogEntry {
  ts: string;
  user: string;          // hashed
  intent: string;
  agents: string[];
  steps: { agent: string; intent: string; ms: number; ok: boolean; error?: string }[];
  ms: number;
  inChars: number;
  outChars: number;
  parts: number;
  text?: string;         // only with LOG_MESSAGES=true
}

export interface Logger { log(e: LogEntry): Promise<void> }

export function makeEntry(userId: string, input: string, fields: Omit<LogEntry, "ts" | "user" | "inChars" | "text">): LogEntry {
  const e: LogEntry = { ts: new Date().toISOString(), user: hashUser(userId).slice(0, 12), inChars: input.length, ...fields };
  if (process.env.LOG_MESSAGES === "true") e.text = input;
  // errors can carry hosts or SQL; keep only the first line, no IPs
  e.steps = e.steps.map((s) => (s.error ? { ...s, error: s.error.split("\n")[0].replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b/g, "<host>").slice(0, 160) } : s));
  return e;
}

export class FileLogger implements Logger {
  constructor(private dir = path.resolve(process.env.LOG_DIR || "data/logs")) {}
  async log(e: LogEntry) {
    try {
      await mkdir(this.dir, { recursive: true });
      await appendFile(path.join(this.dir, `${e.ts.slice(0, 10)}.jsonl`), JSON.stringify(e) + "\n");
    } catch {
      // logging must never break a reply
    }
  }
}

export class MemoryLogger implements Logger {
  entries: LogEntry[] = [];
  async log(e: LogEntry) { this.entries.push(e); }
}
