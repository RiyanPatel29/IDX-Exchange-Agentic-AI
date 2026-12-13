// Week 8: knowledge base / RAG (no database, no API key).
import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkMarkdown, chunkLabel } from "../src/rag/chunk.ts";
import { Bm25, tokenize, stem } from "../src/rag/bm25.ts";
import { KnowledgeBase } from "../src/rag/knowledgeBase.ts";
import { answerQuestion, isKnowledgeQuestion, extract } from "../src/rag/answer.ts";
import { marketMarkdown } from "../src/rag/marketDocs.ts";
import { deriveReport, type MarketSummary } from "../src/market/marketStats.ts";
import { FakeProvider } from "../src/semantic/embeddings.ts";
import { VectorStore } from "../src/semantic/vectorStore.ts";
import { handleMessage, type Deps } from "../src/agent/handleMessage.ts";
import { MemorySessionStore } from "../src/session/sessionStore.ts";

const DOC = `# Test primer

Intro line about the primer.

## Months of supply

Active listings divided by homes sold per month. Under 3 months is a seller's market.

## Escrow

Escrow is a neutral third party that holds money until closing.

### Contingencies

Conditions that let a buyer cancel.
`;

// ---------- chunking ----------

test("chunks keep their heading path and doc title", () => {
  const cs = chunkMarkdown("primer", DOC);
  assert.deepEqual(cs.map((c) => c.section), ["", "Months of supply", "Escrow", "Escrow › Contingencies"]);
  assert.equal(cs[0].docTitle, "Test primer");
  assert.equal(chunkLabel(cs[3]), "Test primer › Escrow › Contingencies");
  assert.equal(cs[1].id, "primer#1");
});

test("long sections split on paragraphs, long lists split between bullets", () => {
  const para = "Word ".repeat(150).trim() + ".";
  const long = `# T\n\n## S\n\n${para}\n\n${para}`;
  const cs = chunkMarkdown("t", long);
  assert.equal(cs.length, 2);
  const list = `# T\n\n## L\n\n${Array.from({ length: 30 }, (_, i) => `- **Field${i}**: some description of field ${i} that is long enough`).join("\n")}`;
  const lc = chunkMarkdown("t", list);
  assert.ok(lc.length >= 2);
  for (const c of lc) {
    assert.ok(c.text.length <= 900);
    assert.ok(c.text.split("\n").every((l) => l.startsWith("- ")), "bullets stay whole");
  }
  assert.ok(!lc[0].text.includes("**"), "markdown bold stripped");
});

// ---------- keyword search ----------

test("stemming matches singular and plural", () => {
  assert.equal(stem("tables"), stem("table"));
  assert.equal(stem("listings"), stem("listing"));
  assert.equal(stem("properties"), "property");
  assert.equal(stem("address"), "address");
});

test("tokenize drops stop words and expands short forms", () => {
  assert.deepEqual(tokenize("What does DOM mean?"), ["day", "market"]);
  assert.ok(tokenize("HOA fee").includes("association"));
});

test("BM25 ranks the right section first", () => {
  const cs = chunkMarkdown("primer", DOC);
  const bm = new Bm25(cs.map((c) => `${c.section} ${c.text}`));
  assert.equal(cs[bm.search("months of supply")[0].index].section, "Months of supply");
  assert.equal(cs[bm.search("what is escrow")[0].index].section, "Escrow");
  assert.deepEqual(bm.search("the of and"), []);
  assert.equal(bm.coverage("capital of france"), 0);
});

// ---------- answers ----------

test("answers are quoted from the docs with a source", async () => {
  const kb = KnowledgeBase.fromDocs([{ name: "primer", markdown: DOC }]);
  const a = await answerQuestion(kb, "what does months of supply mean?");
  assert.ok(a.confident);
  assert.match(a.text, /^Active listings divided by homes sold per month\./);
  assert.match(a.text, /📚 Source: Test primer › Months of supply/);
  assert.deepEqual(a.sources, ["Test primer › Months of supply"]);
});

test("off-topic questions are not answered", async () => {
  const kb = KnowledgeBase.fromDocs([{ name: "primer", markdown: DOC }]);
  const a = await answerQuestion(kb, "what is the capital of France?");
  assert.equal(a.confident, false);
  assert.equal(a.text, "");
});

test("the real knowledge folder answers the core questions", async () => {
  const kb = await KnowledgeBase.load(["knowledge"]);
  const cases: [string, RegExp, RegExp][] = [
    ["what does DOM mean?", /^How long a home was listed/, /Days on market/],
    ["which column has the number of bedrooms?", /L_Keyword2: number of bedrooms/, /rets_property/],
    ["why is CloseDate a problem?", /stored as TEXT/, /california_sold/],
    ["what is Trestle?", /CoreLogic/, /Trestle/],
    ["how do i join the two tables?", /CAST\(r\.L_ListingID AS UNSIGNED\) = cs\.ListingKey/, /Joining the two tables/],
    ["how do you calculate the value score?", /Value, 35 points/, /How recommendations are scored/],
    ["what can you do?", /search active California listings/, /What the assistant can do/],
  ];
  for (const [q, body, src] of cases) {
    const a = await answerQuestion(kb, q);
    assert.ok(a.confident, q);
    assert.match(a.text, body, q);
    assert.match(a.sources.join(" | "), src, q);
    assert.ok(a.text.length < 1100, `${q} stays short`);
  }
});

test("extract keeps answers short and skips weak runner-ups", async () => {
  const kb = await KnowledgeBase.load(["knowledge"]);
  const hits = await kb.search("what is escrow", 4);
  const { parts, used } = extract("what is escrow", hits);
  assert.equal(used.length, 1);
  assert.ok(parts.join(" ").length <= 800);
});

test("meaning search joins in when an index exists, and survives API failure", async () => {
  const provider = new FakeProvider(64);
  const docs = [{ name: "primer", markdown: DOC }];
  const plain = KnowledgeBase.fromDocs(docs);
  const store = new VectorStore("/tmp/unused-rag", provider.name, provider.model, provider.dims);
  const vecs = await provider.embedDocuments(plain.chunks.map((c) => `${chunkLabel(c)}\n${c.text}`));
  store.upsert(plain.chunks.map((c, i) => ({ id: c.id, vector: vecs[i], hash: "h" })));
  const kb = KnowledgeBase.fromDocs(docs, { store, provider });
  const hits = await kb.search("neutral third party holding money", 2);
  assert.equal(hits[0].chunk.section, "Escrow");
  assert.ok(hits[0].meaning != null && hits[0].keyword != null);

  const broken = KnowledgeBase.fromDocs(docs, { store, provider: { ...provider, embedQuery: async () => { throw new Error("429"); } } as any });
  const h2 = await broken.search("escrow", 1);
  assert.equal(h2[0].chunk.section, "Escrow", "keyword search still works");
});

// ---------- routing ----------

test("knowledge questions vs everything else", () => {
  for (const t of ["what does DOM mean?", "what is escrow?", "which column has bedrooms", "what is Trestle?",
    "how do i join the two tables", "what can you do?", "explain sale to list ratio", "what does HOA stand for"]) {
    assert.ok(isKnowledgeQuestion(t), t);
  }
  for (const t of ["3 bed condos in Irvine", "how's the Irvine market?", "what about Tustin", "more", "tell me about #2",
    "what is the capital of France?", "I like #2"]) {
    assert.ok(!isKnowledgeQuestion(t), t);
  }
});

// ---------- generated market docs ----------

test("market summaries become quotable markdown (aggregates only)", () => {
  const s: MarketSummary = { soldCount: 40, medianPrice: 1_180_000, avgPrice: 1_240_000, medianPpsf: 812, medianDom: 14, avgDom: 19,
    saleToListPct: 99.2, pctOverAsking: 38, firstClose: "2026-03-20", lastClose: "2026-11-03", dataStart: "2026-03-08" };
  const inv = { activeCount: 30, medianListPrice: 1_250_000, medianActiveDom: 20 };
  const today = new Date("2026-11-06T12:00:00Z");
  const all = deriveReport("Irvine", {}, 12, s, [], [{ zip: "92618", sold: 20, avgPrice: 1_300_000, avgPpsf: 850 }, { zip: "92620", sold: 10, avgPrice: 1_100_000, avgPpsf: 790 }], inv, today);
  const condo = deriveReport("Irvine", { type: "Condominium" }, 12, { ...s, soldCount: 12 }, [], [], inv, today);
  const thin = deriveReport("Irvine", { type: "Townhouse" }, 12, { ...s, soldCount: 2 }, [], [], inv, today);
  const md = marketMarkdown("Irvine", all, [condo, thin], today);
  assert.match(md, /^# Market summary: Irvine/);
  assert.match(md, /## Irvine home market overall/);
  assert.match(md, /median sale price was \$1,180,000/);
  assert.match(md, /## Irvine condominium market/);
  assert.ok(!md.includes("townhouse market"), "types with under 5 sales are skipped");
  assert.match(md, /- 92618: 20 sales/);
  assert.ok(!/Test Ln|Sold St/.test(md), "no individual addresses");
  const cs = chunkMarkdown("market-irvine", md);
  assert.ok(cs.some((c) => c.section === "Irvine condominium market"));
});

// ---------- in a conversation ----------

test("chat answers knowledge questions and leaves the rest alone", async () => {
  const kb = KnowledgeBase.fromDocs([{ name: "primer", markdown: DOC }]);
  const deps: Deps = {
    store: new MemorySessionStore(),
    async search() { return { listings: [], total: 0, page: 1, limit: 5, totalPages: 1 }; },
    async getListing() { return null; },
    kb: async () => kb,
  };
  let r = await handleMessage("u", "what does months of supply mean?", deps);
  assert.equal(r.intent, "knowledge");
  assert.match(r.text!, /Source: Test primer › Months of supply/);
  r = await handleMessage("u", "what is the capital of France?", deps);
  assert.equal(r.text, null, "not in the docs: the agent answers itself");
  r = await handleMessage("u", "condos in Irvine", deps);
  assert.equal(r.intent, "search");
});
