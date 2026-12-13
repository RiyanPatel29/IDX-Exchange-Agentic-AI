// Week 8: write Week 5 market reports as markdown so the knowledge base can quote them.
//
//   npm run rag:market-docs                         top 10 cities by active listings
//   npm run rag:market-docs -- --cities "Irvine,Tustin"
//
// Output goes to data/knowledge-generated/ (gitignored: it's derived from MLS data).
// Only aggregates (counts, medians) are written, never individual listings.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { getMarketReport, type MarketReport } from "../market/marketStats.ts";
import { query, closePool } from "../db/pool.ts";
import { prettyType } from "../db/format.ts";

const money = (n: number | null) => (n == null ? "not available" : `$${Math.round(n).toLocaleString("en-US")}`);
const TYPES = ["Condominium", "SingleFamilyResidence", "Townhouse"];
const TEMP = { seller: "a seller's market", balanced: "a balanced market", buyer: "a buyer's market" };

function paragraph(r: MarketReport, what: string): string {
  const s = r.summary;
  const parts = [
    `${r.place} had ${s.soldCount.toLocaleString("en-US")} closed ${what} sales between ${s.firstClose} and ${s.lastClose}.`,
    `The median sale price was ${money(s.medianPrice)} (average ${money(s.avgPrice)}) and the median price per square foot was ${money(s.medianPpsf)}.`,
    `Homes took a median of ${s.medianDom ?? "an unknown number of"} days on market and sold at ${s.saleToListPct ?? "?"}% of list price on average, with ${s.pctOverAsking ?? "?"}% selling over asking.`,
  ];
  if (r.inventory.activeCount) {
    parts.push(`There are ${r.inventory.activeCount} active ${what} listings with a median list price of ${money(r.inventory.medianListPrice)}` +
      (r.monthsOfSupply != null ? `, about ${r.monthsOfSupply} months of supply, which is ${TEMP[r.temperature!]}.` : "."));
  }
  if (r.trendChangePct != null) parts.push(`The median price changed ${r.trendChangePct > 0 ? "+" : ""}${r.trendChangePct}% from ${r.trendFrom} to ${r.trendTo}.`);
  return parts.join(" ");
}

export function marketMarkdown(city: string, all: MarketReport, byType: MarketReport[], today = new Date()): string {
  const lines = [
    `# Market summary: ${city}`,
    "",
    `Generated ${today.toISOString().slice(0, 10)} from california_sold and rets_property (last ${all.months} months, data starts ${all.summary.dataStart ?? "March 2026"}).`,
    "",
    `## ${city} home market overall`,
    "",
    paragraph(all, "residential"),
  ];
  for (const r of byType) {
    if (r.summary.soldCount < 5) continue;
    const t = prettyType(r.type!).toLowerCase();
    lines.push("", `## ${city} ${t} market`, "", paragraph(r, t));
  }
  if (all.zips.length > 1) {
    lines.push("", `## ${city} busiest ZIP codes`, "");
    for (const z of all.zips) lines.push(`- ${z.zip}: ${z.sold} sales, average ${money(z.avgPrice)}, ${money(z.avgPpsf)} per square foot`);
  }
  return lines.join("\n") + "\n";
}

async function topCities(n: number): Promise<string[]> {
  const rows = await query<{ L_City: string }>(
    `SELECT L_City FROM rets_property WHERE (L_Status = 'Active' OR StandardStatus = 'Active') AND L_City IS NOT NULL AND L_City <> ''
     GROUP BY L_City ORDER BY COUNT(*) DESC LIMIT ${Math.min(50, Math.max(1, n))}`, []);
  return rows.map((r) => r.L_City);
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf("--cities");
  const n = args.includes("--top") ? Number(args[args.indexOf("--top") + 1]) : 10;
  const cities = i >= 0 ? args[i + 1].split(",").map((c) => c.trim()).filter(Boolean) : await topCities(n);
  const dir = path.resolve(process.env.KNOWLEDGE_GENERATED_DIR || "data/knowledge-generated");
  await mkdir(dir, { recursive: true });
  for (const city of cities) {
    const all = await getMarketReport(city, { months: 12 });
    if (!all.summary.soldCount) { console.log(`- ${city}: no sales, skipped`); continue; }
    const byType: MarketReport[] = [];
    for (const t of TYPES) byType.push(await getMarketReport(city, { months: 12, type: t }));
    const file = path.join(dir, `market-${city.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`);
    await writeFile(file, marketMarkdown(city, all, byType));
    console.log(`- ${city}: ${all.summary.soldCount} sales -> ${path.relative(process.cwd(), file)}`);
  }
  console.log("Done. Re-run npm run rag:index -- --embed if you use embeddings.");
}

if (process.argv[1]?.endsWith("marketDocs.ts")) {
  main().catch((e) => { console.error("Market docs failed:", String(e?.message || e)); process.exitCode = 1; }).finally(closePool);
}
