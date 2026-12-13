// Week 8: BM25 keyword search. Always available: no API key, no quota, works offline.
// Embeddings (when built) are combined with it in knowledgeBase.ts.

const STOP = new Set(`a an the and or but of in on at to for from by with without is are was were be been
  it its this that these those what whats how why when where which who whom do does did can could should would
  i me my we our you your they them their there here about into over under than then so if as not no
  please tell explain mean means meaning define definition any some all more most much many just also`.split(/\s+/).filter(Boolean));

// Light stemming so "sales"/"sale", "listing"/"listed" match
export function stem(w: string): string {
  if (w.length <= 3 || /\d/.test(w)) return w;
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (/(ss|us|is)$/.test(w)) return w;
  if (/(sses|xes|zes|ches|shes)$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith("s")) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  return w.replace(/(.)\1$/, "$1").replace(/e$/, "");
}

// Common short forms people type
const ALIASES: Record<string, string> = {
  dom: "days market", hoa: "hoa association fee", sqft: "square feet", ppsf: "price per square feet",
  mos: "months supply", comps: "comparable sales comps", mls: "mls listing", reso: "reso data dictionary",
  sfr: "single family", "$/sqft": "price per square feet",
};

export function tokenize(text: string): string[] {
  const t = text.toLowerCase().replace(/\$\/sq\s*ft/g, " $/sqft ");
  const raw = t.match(/\$\/sqft|[a-z0-9_]+/g) ?? [];
  const out: string[] = [];
  for (const w of raw) {
    const expanded = ALIASES[w] ? ALIASES[w].split(" ") : [w];
    for (const e of expanded) if (!STOP.has(e) && e.length > 1) out.push(stem(e));
  }
  return out;
}

export interface Bm25Hit { index: number; score: number }

export class Bm25 {
  private docs: string[][] = [];
  private df = new Map<string, number>();
  private avgLen = 0;
  constructor(texts: string[], private k1 = 1.4, private b = 0.75) {
    this.docs = texts.map(tokenize);
    for (const d of this.docs) for (const t of new Set(d)) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    this.avgLen = this.docs.reduce((n, d) => n + d.length, 0) / Math.max(1, this.docs.length);
  }
  idf(term: string): number {
    const n = this.docs.length, df = this.df.get(term) ?? 0;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }
  search(query: string, k = 5): Bm25Hit[] {
    const q = [...new Set(tokenize(query))];
    if (!q.length) return [];
    const hits: Bm25Hit[] = [];
    this.docs.forEach((d, i) => {
      const tf = new Map<string, number>();
      for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);
      let score = 0;
      for (const term of q) {
        const f = tf.get(term) ?? 0;
        if (!f) continue;
        score += this.idf(term) * (f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + this.b * d.length / this.avgLen));
      }
      if (score > 0) hits.push({ index: i, score });
    });
    return hits.sort((a, b) => b.score - a.score).slice(0, k);
  }
  // How many of the query's terms appear anywhere in the corpus (used to tell "no match")
  coverage(query: string): number {
    const q = [...new Set(tokenize(query))];
    if (!q.length) return 0;
    return q.filter((t) => this.df.has(t)).length / q.length;
  }
}
