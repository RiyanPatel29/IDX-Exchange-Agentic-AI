// Week 9: orchestrator (no database needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { splitJobs, MAX_JOBS } from "../src/orchestrator/split.ts";
import { classify, agentForIntent, AGENTS } from "../src/orchestrator/agents.ts";
import { orchestrate, friendlyError, SEPARATOR } from "../src/orchestrator/orchestrate.ts";
import type { Deps } from "../src/agent/handleMessage.ts";
import { MemorySessionStore } from "../src/session/sessionStore.ts";
import { KnowledgeBase } from "../src/rag/knowledgeBase.ts";
import { deriveReport } from "../src/market/marketStats.ts";
import type { ListingRow } from "../src/db/listings.ts";

// ---------- classify ----------

test("classify picks the right agent", () => {
  const cases: [string, string][] = [
    ["3 bed condos in Irvine under 1.5M", "search"],
    ["show me homes in Tustin", "search"],
    ["how's the Irvine condo market?", "market"],
    ["compare Irvine vs Tustin", "market"],
    ["best deals in Irvine", "recommend"],
    ["homes like #2", "recommend"],
    ["I like #3", "recommend"],
    ["what does months of supply mean?", "knowledge"],
    ["which column has bedrooms?", "knowledge"],
    ["quiet cul-de-sac in Irvine with a big backyard", "semantic"],
    ["email me my favorites", "email"],
    ["thanks!", "chitchat"],
  ];
  for (const [t, want] of cases) assert.equal(classify(t), want, t);
});

test("agentForIntent maps every handler intent", () => {
  assert.equal(agentForIntent("refine"), "search");
  assert.equal(agentForIntent("page"), "search");
  assert.equal(agentForIntent("need_market_city"), "market");
  assert.equal(agentForIntent("similar"), "recommend");
  assert.equal(agentForIntent("knowledge"), "knowledge");
  assert.equal(agentForIntent("none"), "chitchat");
  assert.ok(AGENTS.every((a) => a.examples.length > 0));
});

// ---------- split ----------

test("mixed messages split into jobs", () => {
  const j = (t: string) => splitJobs(t).map((x) => [x.text, x.agent]);
  assert.deepEqual(j("show me condos in Irvine under 1M and how's the market there?"),
    [["show me condos in Irvine under 1M", "search"], ["how's the market there?", "market"]]);
  assert.deepEqual(j("what does DOM mean? also best deals in Tustin"),
    [["what does DOM mean?", "knowledge"], ["best deals in Tustin", "recommend"]]);
  assert.deepEqual(j("find 3 bed homes in Irvine, also recommend some in Tustin"),
    [["find 3 bed homes in Irvine", "search"], ["recommend some in Tustin", "recommend"]]);
  assert.deepEqual(j("what is escrow and what is a contingency"),
    [["what is escrow", "knowledge"], ["what is a contingency", "knowledge"]]);
});

test("one request with 'and' in it stays one job", () => {
  for (const t of ["3 bed condos in Irvine and Tustin", "compare Irvine and Tustin", "I like #2 and #4",
    "homes in Irvine with a pool and a view", "more", "thanks! and what can you do?"]) {
    assert.equal(splitJobs(t).length, 1, t);
  }
});

test("at most 3 jobs", () => {
  const t = "what is escrow? what is DOM? what is an HOA? what is a comp?";
  assert.equal(splitJobs(t).length, MAX_JOBS);
});

// ---------- orchestrate ----------

const LISTING: ListingRow = {
  L_ListingID: "1", L_DisplayId: "MLS1", L_Address: "1 Main St", L_City: "Irvine", L_Zip: "92618", price: 900_000,
  beds: 2, baths: 2, sqft: 1000, type: "Condominium", status: "Active", lat: null, lng: null, YearBuilt: 2010,
  AssociationFee: 300, DaysOnMarket: 3, PoolPrivateYN: "False", ViewYN: "False", FireplaceYN: "False", PhotoCount: 5,
  LA1_UserFirstName: null, LA1_UserLastName: null, LO1_OrganizationName: null,
};
const KB = KnowledgeBase.fromDocs([{ name: "p", markdown: [
  "# Primer",
  "## Days on market (DOM)", "How long a home was listed before going under contract.",
  "## Escrow", "A neutral third party that holds money until closing.",
  "## HOA fee", "A monthly fee for shared costs in condos and townhomes.",
  "## Price per square foot", "Price divided by living area.",
].join("\n\n") }]);

function deps(over: Partial<Deps> = {}) {
  const calls: string[] = [];
  const d: Deps = {
    store: new MemorySessionStore(),
    async search(f) { calls.push(`search:${f.city}`); return { listings: [LISTING], total: 1, page: 1, limit: 5, totalPages: 1 }; },
    async getListing() { return null; },
    async market(place, opts) {
      calls.push(`market:${place}:${opts.type ?? "-"}`);
      return deriveReport(place, opts, 12, { soldCount: 10, medianPrice: 1e6, avgPrice: 1e6, medianPpsf: 800, medianDom: 10, avgDom: 12,
        saleToListPct: 100, pctOverAsking: 30, firstClose: "2026-04-01", lastClose: "2026-11-01", dataStart: "2026-03-08" }, [], [],
        { activeCount: 5, medianListPrice: 1e6, medianActiveDom: 10 });
    },
    kb: async () => KB,
    ...over,
  };
  return { d, calls };
}

test("a mixed message runs both agents and shares context ('there' = Irvine)", async () => {
  const { d, calls } = deps();
  const r = await orchestrate("u", "show me condos in Irvine under 1M and how's the market there?", d);
  assert.equal(r.intent, "multi");
  assert.deepEqual(r.agents, ["search", "market"]);
  assert.deepEqual(calls, ["search:Irvine", "market:Irvine:Condominium"]);
  const [a, b] = r.text!.split(SEPARATOR);
  assert.match(a, /^🏠 \*Listings\* · "show me condos in Irvine under 1M"/);
  assert.match(b, /^📊 \*Market\* · "how's the market there"/);
  assert.match(b, /Irvine condominium market/);
  assert.equal(r.trace.length, 2);
  assert.ok(r.trace.every((t) => t.ok && t.ms >= 0));
});

test("a single job is passed straight through", async () => {
  const { d } = deps();
  const r = await orchestrate("u", "what does DOM mean?", d);
  assert.equal(r.intent, "knowledge");
  assert.ok(!r.text!.includes("*Knowledge*"), "no multi-part header");
  assert.deepEqual(r.agents, ["knowledge"]);
  const none = await orchestrate("u", "thanks!", d);
  assert.equal(none.text, null);
  assert.deepEqual(none.agents, []);
});

test("one failing agent doesn't take down the others", async () => {
  const { d } = deps({ async market() { throw new Error("connect ECONNREFUSED 127.0.0.1:3306"); } });
  const r = await orchestrate("u", "show me condos in Irvine and how's the market there?", d);
  const [a, b] = r.text!.split(SEPARATOR);
  assert.match(a, /Found 1 active listing/);
  assert.match(b, /can't reach the MLS database/);
  assert.equal(r.trace[1].ok, false);
  assert.match(r.trace[1].error!, /ECONNREFUSED/);
  assert.ok(!r.text!.includes("127.0.0.1"), "no internals leak to the user");
});

test("a failing single job gets a friendly message too", async () => {
  const { d } = deps({ async search() { throw new Error("Embedding API 429: quota"); } });
  const r = await orchestrate("u", "condos in Irvine", d);
  assert.equal(r.intent, "error");
  assert.match(r.text!, /over its usage limit/);
});

test("friendlyError wording", () => {
  assert.match(friendlyError("market", new Error("ER_ACCESS_DENIED_ERROR")), /can't reach the MLS database/);
  assert.match(friendlyError("knowledge", new Error("RESOURCE_EXHAUSTED")), /knowledge service is over its usage limit/);
  assert.match(friendlyError("search", new Error("boom")), /Something went wrong getting listings results/);
});

test("if only one part is for us, it's shown without headers", async () => {
  const { d } = deps();
  const r = await orchestrate("u", "what does DOM mean? also what is the capital of France?", d);
  assert.equal(r.agents.length, 1);
  assert.match(r.text!, /^How long a home was listed/);
});
