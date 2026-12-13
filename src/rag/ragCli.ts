// Week 8: knowledge base commands.
//
//   npm run -s ask -- "what does months of supply mean?"
//   npm run -s ask -- "which column has bedrooms?" --hits      (show retrieved chunks + scores)
//   npm run rag:index                  list docs and chunks (keyword search needs no index)
//   npm run rag:index -- --embed       also embed every chunk (Gemini/OpenAI) for meaning search
import { rm } from "node:fs/promises";
import { KnowledgeBase, RAG_INDEX_DIR, KNOWLEDGE_DIRS } from "./knowledgeBase.ts";
import { answerQuestion } from "./answer.ts";
import { chunkLabel } from "./chunk.ts";
import { loadKnowledgeBase } from "./ragDeps.ts";
import { getProvider } from "../semantic/embeddings.ts";
import { VectorStore } from "../semantic/vectorStore.ts";
import { textHash } from "../semantic/semanticSearch.ts";

async function index(embed: boolean) {
  const kb = await KnowledgeBase.load();
  console.log(`Docs from ${KNOWLEDGE_DIRS().join(", ")}`);
  for (const d of kb.docNames) console.log(`- ${d}: ${kb.chunks.filter((c) => c.doc === d).length} chunks`);
  console.log(`${kb.chunks.length} chunks total. Keyword search is ready.`);
  if (!embed) { console.log("Add --embed to also build the meaning index (uses your embedding API)."); return; }

  const provider = getProvider();
  const dir = RAG_INDEX_DIR();
  await rm(dir, { recursive: true, force: true }); // small: always rebuild so deleted docs disappear
  const store = new VectorStore(dir, provider.name, provider.model, provider.dims);
  const texts = kb.chunks.map((c) => `${chunkLabel(c)}\n${c.text}`);
  const vecs = await provider.embedDocuments(texts);
  store.upsert(kb.chunks.map((c, i) => ({ id: c.id, vector: vecs[i], hash: textHash(texts[i]) })));
  await store.save();
  console.log(`Embedded ${kb.chunks.length} chunks with ${provider.name}/${provider.model} -> ${dir}`);
}

async function ask(question: string, showHits: boolean) {
  const kb = await loadKnowledgeBase();
  if (showHits) {
    for (const h of await kb.search(question, 5)) {
      console.log(`${h.score.toFixed(4)}  kw=${h.keyword?.toFixed(2) ?? "-"}  cos=${h.meaning?.toFixed(3) ?? "-"}  ${chunkLabel(h.chunk)}`);
    }
    console.log(`(meaning search: ${kb.hasVectors ? "on" : "off"})\n`);
  }
  const a = await answerQuestion(kb, question);
  console.log(a.confident ? a.text : "NO_KNOWLEDGE_MATCH");
}

const args = process.argv.slice(2);
const mode = args[0];
const rest = args.slice(1).filter((a) => !a.startsWith("--")).join(" ").trim();
const run = mode === "index" ? index(args.includes("--embed"))
  : mode === "ask" && rest ? ask(rest, args.includes("--hits"))
  : Promise.reject(new Error('Usage: npm run -s ask -- "<question>" | npm run rag:index [-- --embed]'));
run.catch((e) => { console.error(String(e?.message || e)); process.exitCode = 1; });
