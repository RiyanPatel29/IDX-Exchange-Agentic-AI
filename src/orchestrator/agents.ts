// Week 9: the specialist agents and how to recognize each one's work.
// The orchestrator uses classify() to decide whether a message holds several jobs,
// and maps each reply back to the agent that produced it (for the trace and the eval).
import { parseRecIntent } from "../recommend/recIntent.ts";
import { isMarketQuestion } from "../market/parseMarketQuery.ts";
import { isKnowledgeQuestion } from "../rag/answer.ts";
import { parsePropertyQuery, activeFilters } from "../search/parsePropertyQuery.ts";
import { descriptiveTerms } from "../semantic/semanticSearch.ts";

export type AgentName = "search" | "market" | "recommend" | "knowledge" | "semantic" | "email" | "system" | "chitchat";

export interface AgentInfo { name: AgentName; label: string; emoji: string; does: string; examples: string[] }

export const AGENTS: AgentInfo[] = [
  { name: "search", label: "Listings", emoji: "🏠", does: "Finds active listings and remembers the search for follow-ups (Weeks 2-4)",
    examples: ["3 bed condos in Irvine under 1.5M", "only ones with a pool", "more", "tell me about #2"] },
  { name: "market", label: "Market", emoji: "📊", does: "Market stats from recent closed sales (Week 5)",
    examples: ["how's the Irvine condo market?", "compare Irvine vs Tustin"] },
  { name: "semantic", label: "Description search", emoji: "✨", does: "Matches the feel you describe to listing descriptions (Week 6)",
    examples: ["quiet cul-de-sac in Irvine with a big backyard"] },
  { name: "recommend", label: "Picks", emoji: "🎯", does: "Ranks the best value homes and learns from likes (Week 7)",
    examples: ["best deals in Irvine under 1.5M", "homes like #2", "I like #1"] },
  { name: "knowledge", label: "Knowledge", emoji: "📚", does: "Answers questions about real estate terms and the data from docs (Week 8)",
    examples: ["what does months of supply mean?", "which column has bedrooms?"] },
  { name: "email", label: "Email", emoji: "✉️", does: "Drafts emails you approve before they're sent (Week 11)",
    examples: ["email me my favorites", "draft an email to jane@example.com asking for a showing of #2"] },
];

export const agentInfo = (n: AgentName) => AGENTS.find((a) => a.name === n);

// Which agent produced a reply, from handleMessage's intent
export function agentForIntent(intent: string): AgentName {
  switch (intent) {
    case "market": case "need_market_city": return "market";
    case "recommend": case "similar": case "like": case "dislike": case "favorites": case "clear_taste": return "recommend";
    case "knowledge": return "knowledge";
    case "semantic": return "semantic";
    case "email_draft": case "email_sent": case "email_cancel": case "email_need": return "email";
    case "help": case "reset": case "rate_limited": case "blocked": return "system";
    case "none": return "chitchat";
    default: return "search"; // search, refine, page, details, need_city
  }
}

// A quick guess at which agent a piece of text is for, without touching any data.
// Used to decide whether a message really holds several jobs.
export function classify(text: string): AgentName {
  const t = text.trim();
  if (/\b(e-?mail|send (it|this|them|me)|draft)\b/i.test(t)) return "email";
  if (parseRecIntent(t)) return "recommend";
  if (isKnowledgeQuestion(t) && !parsePropertyQuery(t).city) return "knowledge";
  if (isMarketQuestion(t) || /\bmarket\b/i.test(t)) return "market";
  const f = activeFilters(parsePropertyQuery(t));
  const hasSearchWords = /\b(show|find|search|looking|homes?|houses?|condos?|townho\w+|listings?|properties|bed|beds|bedrooms?|bath|under|below|over)\b/i.test(t);
  if (Object.keys(f).length || hasSearchWords) {
    return descriptiveTerms(t, f.city).length ? "semantic" : "search";
  }
  return "chitchat";
}
