// Week 8: turn retrieved chunks into a short, cited WhatsApp answer.
// Extractive on purpose: every sentence comes from the docs, so it can't make things up,
// and it needs no LLM call (no quota). The OpenClaw agent may rephrase it, but only from
// these sources (see the skill).
import { chunkLabel } from "./chunk.ts";
import { tokenize } from "./bm25.ts";
import type { KbHit, KnowledgeBase } from "./knowledgeBase.ts";

export interface KbAnswer { text: string; sources: string[]; confident: boolean }

const MAX_CHARS = 700;

function units(text: string): string[] {
  // bullets and sentences are the units we quote
  return text
    .split(/\n+/)
    .flatMap((line) => (line.startsWith("- ") ? [line] : line.split(/(?<=[.!?])\s+(?=[A-Z0-9`"(])/)))
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
}

function overlap(unit: string, q: Set<string>): number {
  const t = new Set(tokenize(unit));
  let n = 0;
  for (const w of q) if (t.has(w)) n++;
  return n;
}

// Pick the most relevant sentences from the top chunks, in reading order per chunk
const DEFINITIONAL = /^\s*(what('?s| is| are| does| do)|whats|define|explain|meaning|tell me (about|what))\b|\b(mean|stand for)\b/i;

export function extract(query: string, hits: KbHit[], maxChars = MAX_CHARS) {
  const q = new Set(tokenize(query));
  const definitional = DEFINITIONAL.test(query);
  const used: KbHit[] = [];
  const parts: string[] = [];
  let len = 0;

  const top = hits[0];
  for (const [rank, h] of hits.slice(0, 2).entries()) {
    // a runner-up only when it's nearly as strong a keyword match and from another doc
    if (rank > 0) {
      if (h.chunk.doc === top.chunk.doc) continue;
      if ((h.keyword ?? 0) < (top.keyword ?? 0) * 0.85 && (h.meaning ?? 0) < (top.meaning ?? 1) * 0.97) continue;
    }
    const us = units(h.chunk.text);
    const scored = us.map((u, i) => ({ u, i, s: overlap(u, q) }));
    const best = Math.max(0, ...scored.map((x) => x.s));
    // the whole chunk is about the question when its heading matches: quote it from the top
    const headingHit = h.chunk.section !== "" && overlap(h.chunk.section, q) > 0;
    if (rank > 0 && best < 2) continue;
    const picked = headingHit && (best <= 1 || definitional)
      ? scored.slice(0, 3)
      : scored.filter((x) => x.s > 0 && x.s >= best * 0.6).sort((a, b) => b.s - a.s).slice(0, 3).sort((a, b) => a.i - b.i);
    const keep: string[] = [];
    for (const p of picked) {
      if (len + p.u.length > maxChars && (parts.length || keep.length)) break;
      keep.push(p.u);
      len += p.u.length + 1;
    }
    if (keep.length) { parts.push(keep.join(keep.some((k) => k.startsWith("- ")) ? "\n" : " ")); used.push(h); }
    if (len >= maxChars) break;
  }
  return { parts, used };
}

export async function answerQuestion(kb: KnowledgeBase, question: string): Promise<KbAnswer> {
  // "what can you do?" is all stop words: ask the guide directly
  if (/\b(what can you do|how do i use (you|this)|what do you do)\b/i.test(question)) {
    const c = kb.chunks.find((x) => /what the assistant can do/i.test(x.section));
    if (c) return { text: `${c.text}\n\n📚 Source: ${chunkLabel(c)}`, sources: [chunkLabel(c)], confident: true };
  }
  const hits = await kb.search(question, 4);
  if (!kb.confident(question, hits)) {
    return { text: "", sources: [], confident: false };
  }
  const { parts, used } = extract(question, hits);
  const sources = [...new Set(used.map((h) => chunkLabel(h.chunk)))];
  const body = parts.map((p, i) => (used.length > 1 ? `${p} [${i + 1}]` : p)).join("\n\n");
  const cite = sources.length === 1 ? `📚 Source: ${sources[0]}` : `📚 Sources:\n${sources.map((s, i) => `[${i + 1}] ${s}`).join("\n")}`;
  return { text: `${body}\n\n${cite}`, sources, confident: true };
}

// ---------- spotting knowledge questions ----------

const ASKS = /^\s*(what('?s| is| are| does| do)|whats|how (do|does|is|are|can|should|to)|why|explain|define|definition|meaning|tell me (about|what)|can you explain|is there|where does|which (column|field|table)|help\b|faq\b)/i;
const KB_WORDS = /\b(mean|means|meaning|stand for|definition|define|columns?|fields?|tables?|join|schema|database|data come|data from|reso|trestle|rets|idx rules?|median|average|sale[- ]to[- ]list|months? of supply|inventory|days on market|\bdom\b|hoa|escrow|contingen\w*|pre-?approv\w*|comps?\b|comparable|price per (sq|square)|\$\/sq|fair housing|listingkey|l_\w+|closedate|closeprice|how (do|does) (you|it|this) (work|calculate|score|rank|pick)|scor\w+|value score|commands?|features?|favou?rites work|how do i (search|save|like|email|reset|start over|use)|what can you do|how do i use|privacy|my data)\b/i;

// "what does DOM mean?" yes. "what about Tustin?" / "how's the Irvine market?" no (those are other agents).
export function isKnowledgeQuestion(text: string): boolean {
  const t = text.trim();
  if (/^\s*(what|how)\s+about\b/i.test(t)) return false;
  if (/\bhow'?s\b|\bhow is the\b.*\bmarket\b/i.test(t)) return false;
  return KB_WORDS.test(t) && (ASKS.test(t) || /\?\s*$/.test(t) || /\b(mean|stand for)\b/i.test(t));
}
