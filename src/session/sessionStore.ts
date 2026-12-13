// Week 4: per-user session memory.
// Remembers each user's last search (filters, page, sort, which listings were shown)
// so follow-ups like "more", "only ones with a pool" or "tell me about #2" work.
//
// Sessions live in data/sessions/ as small JSON files (data/ is gitignored).
// File names are a hash of the user id, so phone numbers never show up on disk as names.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import type { PropertyFilters } from "../search/parsePropertyQuery.ts";
import type { SortKey } from "../db/queries.ts";

export interface ShownStats {
  minPrice: number | null;
  maxPrice: number | null;
  medianSqft: number | null;
}

export interface SessionState {
  userId: string;
  // Last search
  mode: "structured" | "semantic" | "recommend"; // semantic = Week 6, recommend = Week 7
  semanticText: string | null;       // the descriptive part of a semantic search
  filters: Partial<PropertyFilters>;
  sort: SortKey;
  page: number;
  limit: number;
  lastResultIds: string[];           // listing IDs shown on the current page, in order
  lastResultStart: number;           // card number of lastResultIds[0] (1 on page 1, 6 on page 2...)
  totalPages: number;
  shown: ShownStats;
  // Week 5: last market question, so "what about Tustin" can compare markets too
  lastMarket: { cities: string[]; months: number; type: string | null; beds: number | null } | null;
  // Week 7: recommendations and taste
  recRanked: { id: string; score: number; reasons: string[] }[]; // ranked picks (max 50) for paging
  recPoolSize: number;
  recAnchor: { id: string; label: string } | null;  // set for "homes like #2"
  liked: string[];                   // listing ids they liked (max 30)
  disliked: string[];                // listing ids they passed on (max 50)
  lastDetailId: string | null;       // last "tell me about #N", so "homes like this" works
  // Week 11: email draft waiting for "send", and today's send count
  pendingEmail: import("../email/emailAgent.ts").PendingEmail | null;
  emailDay: string;
  emailCount: number;
  lastIntent: string | null;
  history: { at: string; text: string; intent: string }[]; // last 10 messages, for debugging
  updatedAt: number;
}

export function newSession(userId: string): SessionState {
  return {
    userId, mode: "structured", semanticText: null, filters: {}, sort: "price_asc",
    page: 1, limit: 5, lastResultIds: [], lastResultStart: 1, totalPages: 0,
    shown: { minPrice: null, maxPrice: null, medianSqft: null },
    lastMarket: null, recRanked: [], recPoolSize: 0, recAnchor: null, liked: [], disliked: [],
    lastDetailId: null, pendingEmail: null, emailDay: "", emailCount: 0,
    lastIntent: null, history: [], updatedAt: Date.now(),
  };
}

export function hasSearch(s: SessionState): boolean {
  return s.lastIntent != null && (Object.keys(s.filters).length > 0 || Boolean(s.semanticText) || s.totalPages > 0);
}

export interface SessionStore {
  get(userId: string): Promise<SessionState>;
  save(s: SessionState): Promise<void>;
  clear(userId: string): Promise<void>;
}

const DEFAULT_TTL_MIN = Number(process.env.SESSION_TTL_MINUTES || 120);

function expired(s: SessionState, ttlMin: number): boolean {
  return Date.now() - s.updatedAt > ttlMin * 60_000;
}

// When a session expires the search is forgotten, but likes/dislikes are kept (Week 7)
function expiredKeepTaste(old: SessionState, id: string): SessionState {
  return { ...newSession(id), liked: old.liked ?? [], disliked: old.disliked ?? [],
    emailDay: old.emailDay ?? "", emailCount: old.emailCount ?? 0 }; // the daily email cap survives too
}

function cleanId(userId: string): string {
  return String(userId || "me").trim() || "me";
}

// In-memory store, used by tests
export class MemorySessionStore implements SessionStore {
  private map = new Map<string, SessionState>();
  constructor(private ttlMin = DEFAULT_TTL_MIN) {}
  async get(userId: string) {
    const id = cleanId(userId);
    const s = this.map.get(id);
    if (!s) return newSession(id);
    return expired(s, this.ttlMin) ? expiredKeepTaste(s, id) : structuredClone(s);
  }
  async save(s: SessionState) { this.map.set(s.userId, structuredClone({ ...s, updatedAt: Date.now() })); }
  async clear(userId: string) { this.map.delete(cleanId(userId)); }
}

// File store, used by the CLI / WhatsApp
export class FileSessionStore implements SessionStore {
  constructor(
    private dir = path.resolve(process.env.SESSION_DIR || "data/sessions"),
    private ttlMin = DEFAULT_TTL_MIN,
  ) {}

  private file(userId: string) {
    const h = createHash("sha256").update(cleanId(userId)).digest("hex").slice(0, 20);
    return path.join(this.dir, `${h}.json`);
  }

  async get(userId: string): Promise<SessionState> {
    const id = cleanId(userId);
    try {
      const s = JSON.parse(await readFile(this.file(id), "utf8")) as SessionState;
      if (expired(s, this.ttlMin)) return expiredKeepTaste(s, id);
      return { ...newSession(id), ...s, userId: id }; // fill in fields added later
    } catch {
      return newSession(id); // no file yet, or unreadable: start fresh
    }
  }

  async save(s: SessionState): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const out = { ...s, history: s.history.slice(-10), updatedAt: Date.now() };
    await writeFile(this.file(s.userId), JSON.stringify(out, null, 2));
  }

  async clear(userId: string): Promise<void> {
    await rm(this.file(userId), { force: true });
  }
}
