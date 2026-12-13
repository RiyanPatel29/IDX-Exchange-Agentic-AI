// Week 8: load the knowledge base for the live assistant.
// Uses the meaning index only if it was built and matches the current embedding provider;
// otherwise keyword search alone (always works, no API calls).
import { existsSync } from "node:fs";
import { KnowledgeBase, RAG_INDEX_DIR } from "./knowledgeBase.ts";
import { getProvider } from "../semantic/embeddings.ts";
import { VectorStore } from "../semantic/vectorStore.ts";

let cached: Promise<KnowledgeBase> | null = null;

export function loadKnowledgeBase(): Promise<KnowledgeBase> {
  cached ??= (async () => {
    const dir = RAG_INDEX_DIR();
    if (existsSync(dir) && VectorStore.exists(dir)) {
      try {
        const provider = getProvider();
        const store = await VectorStore.load(dir);
        if (store.meta.model === provider.model && store.meta.dims === provider.dims) {
          return KnowledgeBase.load(undefined, { store, provider });
        }
      } catch {
        // no key or broken index: fall back to keywords
      }
    }
    return KnowledgeBase.load();
  })();
  return cached;
}
