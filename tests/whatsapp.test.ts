// Week 10: WhatsApp layer (no database needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanInput, toWhatsApp, splitMessage, MAX_INPUT } from "../src/whatsapp/text.ts";
import { checkLimit, MemoryRateLimiter, limitMessage, hashUser } from "../src/whatsapp/rateLimit.ts";
import { parseCommand, helpText, aboutText } from "../src/whatsapp/commands.ts";
import { makeEntry, MemoryLogger } from "../src/whatsapp/logger.ts";
import { formatChecks } from "../src/whatsapp/health.ts";
import { assistant, type AssistantDeps } from "../src/agent/assistant.ts";
import { MemorySessionStore } from "../src/session/sessionStore.ts";
import type { ListingRow } from "../src/db/listings.ts";

// ---------- input ----------

test("cleanInput strips invisible characters and normalizes quotes", () => {
  const c = cleanInput("  what​'s   “escrow”?\u0007  ");
  assert.equal(c.text, `what's "escrow"?`);
  assert.equal(c.empty, false);
  assert.equal(c.truncated, false);
});

test("cleanInput flags empty and over-long messages", () => {
  assert.ok(cleanInput("   ").empty);
  assert.ok(cleanInput("👍").empty);
  assert.ok(!cleanInput("👍 #2").empty);
  assert.ok(cleanInput(null).empty);
  const long = cleanInput("word ".repeat(400));
  assert.ok(long.truncated);
  assert.ok(long.text.length <= MAX_INPUT);
  assert.ok(!long.text.endsWith(" "));
});

// ---------- output ----------

test("toWhatsApp converts markdown to WhatsApp formatting", () => {
  assert.equal(toWhatsApp("## Title\n**bold** and `code`\n\n\n\n[docs](https://x.io)"), "*Title*\n*bold* and code\n\ndocs (https://x.io)");
  assert.equal(toWhatsApp("*already bold*"), "*already bold*");
});

test("splitMessage keeps short messages whole and splits long ones at blank lines", () => {
  assert.deepEqual(splitMessage("short"), ["short"]);
  const card = (i: number) => `${i}. 🏠 *${i} Main St*\n💰 $1,000,000 | 🛏 3 bd\n📅 5 days on market`;
  const text = Array.from({ length: 60 }, (_, i) => card(i + 1)).join("\n\n");
  const parts = splitMessage(text, 1000);
  assert.ok(parts.length > 1);
  parts.forEach((p, i) => {
    assert.ok(p.length <= 1000 + 12);
    assert.ok(p.endsWith(`(${i + 1}/${parts.length})`));
    assert.match(p, /^\d+\. 🏠/, "every part starts at a card");
  });
  assert.equal(parts.join("").match(/🏠/g)!.length, 60, "nothing lost");
});

test("splitMessage prefers the multi-part separator", () => {
  const a = "A".repeat(600), b = "B".repeat(600);
  const parts = splitMessage(`${a}\n\n━━━━━━━━━━\n\n${b}`, 1000);
  assert.equal(parts.length, 2);
  assert.ok(parts[0].startsWith("AAA") && !parts[0].includes("B"));
  assert.ok(parts[1].startsWith("BBB"));
});

// ---------- rate limit ----------

test("rate limit: per minute and per day, with a fake clock", () => {
  const cfg = { perMinute: 3, perDay: 5 };
  let st = { recent: [] as number[], day: "", dayCount: 0, warned: 0 };
  const t0 = Date.parse("2026-12-13T10:00:00Z");
  const hit = (t: number) => { const r = checkLimit(st, t, cfg); st = r.next; return r.result; };
  assert.ok(hit(t0).ok && hit(t0 + 1000).ok && hit(t0 + 2000).ok);
  const blocked = hit(t0 + 3000);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "minute");
  assert.equal(blocked.retryAfterSec, 57);
  assert.ok(hit(t0 + 61_000).ok, "window slides");
  assert.ok(hit(t0 + 62_000).ok);
  const day = hit(t0 + 63_000);
  assert.equal(day.reason, "day");
  assert.ok(hit(Date.parse("2026-12-14T00:00:01Z")).ok, "new day resets");
  assert.match(limitMessage(blocked), /wait 57 seconds/);
  assert.match(limitMessage(day), /today's message limit/);
});

test("rate limits are per user", async () => {
  const lim = new MemoryRateLimiter({ perMinute: 1, perDay: 10 }, () => 1_000_000);
  assert.ok((await lim.hit("alice")).ok);
  assert.equal((await lim.hit("alice")).ok, false);
  assert.ok((await lim.hit("bob")).ok);
  assert.notEqual(hashUser("alice"), hashUser("bob"));
  assert.ok(!hashUser("+15551234567").includes("5551234567"));
});

// ---------- commands ----------

test("commands", () => {
  assert.deepEqual(parseCommand("hi"), { kind: "help", greeting: true });
  assert.deepEqual(parseCommand("Hello!"), { kind: "help", greeting: true });
  assert.deepEqual(parseCommand("help"), { kind: "help", greeting: false });
  assert.deepEqual(parseCommand("/menu"), { kind: "help", greeting: false });
  assert.deepEqual(parseCommand("/reset"), { kind: "rewrite", to: "start over" });
  assert.deepEqual(parseCommand("/likes"), { kind: "rewrite", to: "my favorites" });
  assert.deepEqual(parseCommand("/about"), { kind: "about" });
  for (const t of ["hi, show me condos in Irvine", "start over", "help me find a condo", "more"]) assert.equal(parseCommand(t), null, t);
  assert.match(helpText(true), /^👋 Hi!/);
  assert.match(helpText(false), /🎯 \*Picks\*/);
  assert.ok(!/\(Week/.test(helpText(false)), "no internal week numbers");
  assert.match(aboutText(), /fair housing/);
});

// ---------- logging ----------

test("log entries are privacy-safe", () => {
  delete process.env.LOG_MESSAGES;
  const e = makeEntry("+15551234567", "3 bed condos in Irvine", {
    intent: "search", agents: ["search"], ms: 40, outChars: 300, parts: 1,
    steps: [{ agent: "market", intent: "error", ms: 5, ok: false, error: "connect ECONNREFUSED 10.0.0.5:3306\nat stack" }],
  });
  const json = JSON.stringify(e);
  assert.ok(!json.includes("5551234567"));
  assert.ok(!json.includes("Irvine"), "no message text by default");
  assert.equal(e.inChars, 22);
  assert.equal(e.steps[0].error, "connect ECONNREFUSED <host>");
  process.env.LOG_MESSAGES = "true";
  assert.equal(makeEntry("x", "hello", { intent: "none", agents: [], steps: [], ms: 1, outChars: 0, parts: 0 }).text, "hello");
  delete process.env.LOG_MESSAGES;
});

// ---------- health output ----------

test("health report shows fixes and a summary", () => {
  const out = formatChecks([
    { name: "MySQL", status: "fail", detail: "connect ECONNREFUSED", fix: "sudo systemctl start mysql" },
    { name: "Skill", status: "ok", detail: "installed" },
    { name: "Email", status: "warn", detail: "not set" },
  ]);
  assert.match(out, /❌ MySQL: connect ECONNREFUSED\n     → sudo systemctl start mysql/);
  assert.match(out, /1 problem\(s\) to fix/);
  assert.match(formatChecks([{ name: "A", status: "ok", detail: "fine" }]), /Everything looks good/);
});

// ---------- the whole pipeline ----------

const L: ListingRow = {
  L_ListingID: "1", L_DisplayId: "MLS1", L_Address: "1 Main St", L_City: "Irvine", L_Zip: "92618", price: 900_000,
  beds: 2, baths: 2, sqft: 1000, type: "Condominium", status: "Active", lat: null, lng: null, YearBuilt: 2010,
  AssociationFee: 300, DaysOnMarket: 3, PoolPrivateYN: "False", ViewYN: "False", FireplaceYN: "False", PhotoCount: 5,
  LA1_UserFirstName: null, LA1_UserLastName: null, LO1_OrganizationName: null,
};

function deps(limit = { perMinute: 100, perDay: 100 }) {
  const logger = new MemoryLogger();
  const d: AssistantDeps = {
    store: new MemorySessionStore(),
    async search() { return { listings: [L], total: 1, page: 1, limit: 5, totalPages: 1 }; },
    async getListing() { return null; },
    limiter: new MemoryRateLimiter(limit),
    logger,
  };
  return { d, logger };
}

test("pipeline: greeting, search, shortcuts, chit-chat, logging", async () => {
  const { d, logger } = deps();
  let r = await assistant("u", "hi", d);
  assert.equal(r.intent, "help");
  assert.equal(r.parts.length, 1);
  r = await assistant("u", "condos in Irvine", d);
  assert.equal(r.intent, "search");
  assert.match(r.parts[0], /Found 1 active listing/);
  r = await assistant("u", "/reset", d);
  assert.equal(r.intent, "reset");
  r = await assistant("u", "thanks!", d);
  assert.deepEqual(r.parts, []);
  r = await assistant("u", "​  ", d);
  assert.deepEqual(r.parts, []);
  assert.equal(logger.entries.length, 5);
  assert.deepEqual(logger.entries.map((e) => e.intent), ["help", "search", "reset", "none", "none"]);
});

test("pipeline: rate limited users get one clear message and nothing runs", async () => {
  const { d } = deps({ perMinute: 2, perDay: 100 });
  let calls = 0;
  d.search = async () => { calls++; return { listings: [L], total: 1, page: 1, limit: 5, totalPages: 1 }; };
  await assistant("u", "condos in Irvine", d);
  await assistant("u", "condos in Irvine", d);
  const r = await assistant("u", "condos in Irvine", d);
  assert.equal(r.intent, "rate_limited");
  assert.match(r.parts[0], /Please wait \d+ seconds/);
  assert.equal(calls, 2);
});

test("pipeline: very long messages are read in part, with a note", async () => {
  const { d } = deps();
  const r = await assistant("u", "condos in Irvine " + "please ".repeat(300), d);
  assert.match(r.parts[0], /^_\(Your message was long/);
});
