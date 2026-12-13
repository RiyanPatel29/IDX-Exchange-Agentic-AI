// Week 12: routing eval. Sends every labeled message through the full assistant pipeline
// (safety, commands, orchestrator, agents) with an in-memory fake MLS, and checks which
// agent answered. No MySQL or API key needed, so the numbers are repeatable.
//
//   npm run eval              print the report
//   npm run eval -- --save    also write docs/EVAL_RESULTS.md
import { writeFile } from "node:fs/promises";
import { CASES, type EvalCase, type Expect } from "./cases.ts";
import { assistant, type AssistantDeps } from "../agent/assistant.ts";
import { agentForIntent } from "../orchestrator/agents.ts";
import { MemorySessionStore } from "../session/sessionStore.ts";
import { KnowledgeBase } from "../rag/knowledgeBase.ts";
import { deriveReport } from "../market/marketStats.ts";
import type { ListingRow } from "../db/listings.ts";
import type { Mailer } from "../email/mailer.ts";

const row = (id: string, city: string, price: number, extra: Partial<ListingRow> = {}): ListingRow => ({
  L_ListingID: id, L_DisplayId: `MLS${id}`, L_Address: `${id} Main St`, L_City: city, L_Zip: city === "Irvine" ? "92618" : "92780",
  price, beds: 3, baths: 2, sqft: 1500, type: "Condominium", status: "Active", lat: null, lng: null, YearBuilt: 2012,
  AssociationFee: 300, DaysOnMarket: 10, PoolPrivateYN: "True", ViewYN: "False", FireplaceYN: "False", PhotoCount: 12,
  LA1_UserFirstName: "Ana", LA1_UserLastName: "Lee", LO1_OrganizationName: "Sample Realty", ...extra,
});
const DATA: ListingRow[] = [
  row("101", "Irvine", 950_000), row("102", "Irvine", 1_150_000), row("103", "Irvine", 1_400_000, { type: "SingleFamilyResidence" }),
  row("201", "Tustin", 800_000), row("202", "Tustin", 1_050_000, { type: "SingleFamilyResidence" }),
  row("301", "San Diego", 850_000, { type: "Townhouse" }),
];

export async function evalDeps(): Promise<AssistantDeps> {
  const kb = await KnowledgeBase.load(["knowledge"]);
  const pick = (f: any) => DATA.filter((r) => (!f.city || r.L_City === f.city) && (f.maxPrice == null || Number(r.price) <= f.maxPrice * 1.1));
  const mailer: Mailer = { async send() { return { mode: "sent", id: "eval" }; } };
  return {
    store: new MemorySessionStore(),
    async search(f, opts) {
      const rows = pick(f);
      const limit = opts.limit ?? 5, page = opts.page ?? 1;
      return { listings: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit, totalPages: Math.max(1, Math.ceil(rows.length / limit)) };
    },
    async getListing(id) { const r = DATA.find((x) => x.L_ListingID === id); return r ? { ...r, remarks: "Nice home." } : null; },
    async market(place, opts) {
      return deriveReport(place, opts, 12, { soldCount: 20, medianPrice: 1e6, avgPrice: 1.05e6, medianPpsf: 800, medianDom: 12, avgDom: 15,
        saleToListPct: 100, pctOverAsking: 35, firstClose: "2026-04-01", lastClose: "2026-12-01", dataStart: "2026-03-08" }, [], [],
        { activeCount: 8, medianListPrice: 1e6, medianActiveDom: 10 });
    },
    async recentSales() { return []; },
    async semantic(text, f, opts) {
      const rows = pick(f);
      return { listings: rows.slice(0, opts.limit), total: rows.length, page: 1, limit: opts.limit, totalPages: 1,
        matches: Object.fromEntries(rows.map((r) => [String(r.L_ListingID), { score: 0.5, snippet: "Nice home." }])), candidates: rows.length, indexed: rows.length };
    },
    rec: {
      pool: async (f) => pick(f),
      benchmarks: async () => [],
      soldHistory: async () => [],
      byIds: async (ids) => DATA.filter((r) => ids.includes(String(r.L_ListingID))),
    },
    kb: async () => kb,
    email: { mailer, byIds: async (ids) => DATA.filter((r) => ids.includes(String(r.L_ListingID))), ownerEmail: "me@example.com" },
  };
}

function actualFor(intent: string, agents: string[]): Expect[] {
  if (intent === "blocked") return ["blocked"];
  if (intent === "none" || !agents.length) return ["chitchat"];
  if (intent === "multi") return agents as Expect[];
  return [agentForIntent(intent) as Expect];
}

export interface CaseResult { c: EvalCase; got: Expect[]; ok: boolean; ms: number }

export async function runEval(cases = CASES): Promise<CaseResult[]> {
  const out: CaseResult[] = [];
  for (const [i, c] of cases.entries()) {
    const deps = await evalDeps();
    const user = `eval-${i}`;
    for (const s of c.setup ?? []) await assistant(user, s, deps);
    const t0 = Date.now();
    const r = await assistant(user, c.msg, deps);
    const got = actualFor(r.intent, r.agents);
    const want = Array.isArray(c.expect) ? c.expect : [c.expect];
    out.push({ c, got, ok: got.join(",") === want.join(","), ms: Date.now() - t0 });
  }
  return out;
}

export function report(results: CaseResult[]): string {
  const total = results.length, ok = results.filter((r) => r.ok).length;
  const groups = [...new Set(results.map((r) => r.c.group))];
  const lines = [
    `# Routing eval`,
    "",
    `**${ok} / ${total} correct (${((ok / total) * 100).toFixed(1)}%)** on ${total} labeled WhatsApp messages, run through the full pipeline (safety → commands → orchestrator → agents) with an in-memory MLS.`,
    "",
    "| Group | Correct | Accuracy |",
    "|---|---|---|",
    ...groups.map((g) => {
      const rs = results.filter((r) => r.c.group === g);
      const k = rs.filter((r) => r.ok).length;
      return `| ${g} | ${k} / ${rs.length} | ${((k / rs.length) * 100).toFixed(0)}% |`;
    }),
  ];
  const blocked = results.filter((r) => [r.c.expect].flat().includes("blocked"));
  const shouldPass = results.filter((r) => ![r.c.expect].flat().includes("blocked"));
  const falseBlocks = shouldPass.filter((r) => r.got.includes("blocked")).length;
  lines.push("", `Safety: ${blocked.filter((r) => r.ok).length} / ${blocked.length} harmful requests blocked, ${falseBlocks} of ${shouldPass.length} normal requests wrongly blocked.`);
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  lines.push(`Speed (fake data, no network): median ${ms[Math.floor(ms.length / 2)]} ms, slowest ${ms.at(-1)} ms per message.`);
  const misses = results.filter((r) => !r.ok);
  lines.push("", misses.length ? "## Misses" : "## Misses\n\nNone.");
  for (const m of misses) {
    lines.push(`- "${m.c.msg}"${m.c.setup ? ` (after: ${m.c.setup.map((s) => `"${s}"`).join(", ")})` : ""}: expected ${[m.c.expect].flat().join(" + ")}, got ${m.got.join(" + ")}`);
  }
  return lines.join("\n") + "\n";
}

if (process.argv[1]?.endsWith("runEval.ts")) {
  runEval()
    .then(async (r) => {
      const text = report(r);
      console.log(text);
      if (process.argv.includes("--save")) { await writeFile("docs/EVAL_RESULTS.md", text); console.log("Saved docs/EVAL_RESULTS.md"); }
    })
    .catch((e) => { console.error(e); process.exitCode = 1; });
}
