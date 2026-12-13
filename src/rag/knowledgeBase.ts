// Week 8: the knowledge base. Loads markdown docs, chunks them, and retrieves the best
// chunks for a question with BM25 keywords, plus embeddings when an index has been built
// (npm run rag:index). Results from both are merged with reciprocal rank fusion (RRF).
//
// Sources:
//   knowledge/                     docs in the repo (schema notes, RESO/Trestle, primer, guide)
//   data/knowledge-generated/      market summaries made from the DB (npm run rag:market-docs)
import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { chunkMarkdown, type Chunk } from "./chunk.ts";
import { Bm25, tokenize } from "./bm25.ts";
import type { EmbeddingProvider } from "../semantic/embeddings.ts";
import { VectorStore } from "../semantic/vectorStore.ts";

export interface KbHit {
  chunk: Chunk;
  score: number;                         // fused score (higher is better)
  keyword: number | null;                // BM25 score, if it matched
  meaning: number | null;                // cosine similarity, if embeddings were used
}

export const KNOWLEDGE_DIRS = () => [
  path.resolve(process.env.KNOWLEDGE_DIR || "knowledge"),
  path.resolve(process.env.KNOWLEDGE_GENERATED_DIR || "data/knowledge-generated"),
];
export const RAG_INDEX_DIR = () => path.resolve(process.env.RAG_INDEX_DIR || "data/rag");

// Below these the question isn't really covered by the docs
const MIN_BM25 = 2.0;
const MIN_COVERAGE = 0.5;
const MIN_COSINE = 0.6;

export class KnowledgeBase {
  readonly chunks: Chunk[];
  private bm25: Bm25;
  private byId: Map<string, number>;

  constructor(chunks: Chunk[], private vectors?: { store: VectorStore; provider: EmbeddingProvider }) {
    this.chunks = chunks;
    this.bm25 = new Bm25(chunks.map((c) => `${c.docTitle} ${c.section} ${c.section} ${c.text}`));
    this.byId = new Map(chunks.map((c, i) => [c.id, i]));
  }

  static fromDocs(docs: { name: string; markdown: string }[], vectors?: { store: VectorStore; provider: EmbeddingProvider }) {
    return new KnowledgeBase(docs.flatMap((d) => chunkMarkdown(d.name, d.markdown)), vectors);
  }

  static async load(dirs = KNOWLEDGE_DIRS(), vectors?: { store: VectorStore; provider: EmbeddingProvider }) {
    return KnowledgeBase.fromDocs(await readDocs(dirs), vectors);
  }

  get hasVectors() { return Boolean(this.vectors); }
  get docNames() { return [...new Set(this.chunks.map((c) => c.doc))]; }

  async search(query: string, k = 4): Promise<KbHit[]> {
    const kw = this.bm25.search(query, 20);
    const rank = new Map<number, number>();
    const kwScore = new Map<number, number>();
    kw.forEach((h, r) => { rank.set(h.index, 1 / (60 + r)); kwScore.set(h.index, h.score); });

    const meaning = new Map<number, number>();
    if (this.vectors) {
      try {
        const qv = await this.vectors.provider.embedQuery(query);
        const hits = this.vectors.store.search(qv, 20);
        hits.forEach((h, r) => {
          const i = this.byId.get(h.id);
          if (i == null) return;
          meaning.set(i, h.score);
          rank.set(i, (rank.get(i) ?? 0) + 1 / (60 + r));
        });
      } catch {
        // quota / network trouble: keyword search alone still answers
      }
    }

    return [...rank.entries()]
      .map(([i, score]) => ({ chunk: this.chunks[i], score, keyword: kwScore.get(i) ?? null, meaning: meaning.get(i) ?? null }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }

  // Is the best hit good enough to answer from?
  confident(query: string, hits: KbHit[]): boolean {
    const top = hits[0];
    if (!top) return false;
    if (top.meaning != null && top.meaning >= MIN_COSINE) return true;
    return (top.keyword ?? 0) >= MIN_BM25 && this.bm25.coverage(query) >= MIN_COVERAGE;
  }

  queryTerms(query: string) { return tokenize(query); }
}

export async function readDocs(dirs: string[]): Promise<{ name: string; markdown: string }[]> {
  const out: { name: string; markdown: string }[] = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of (await readdir(dir)).sort()) {
      if (!f.endsWith(".md")) continue;
      out.push({ name: f.replace(/\.md$/, ""), markdown: await readFile(path.join(dir, f), "utf8") });
    }
  }
  return out;
}
