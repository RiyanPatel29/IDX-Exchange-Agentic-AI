// Week 9: split a message that asks for several things into separate jobs.
//
//   "show me condos in Irvine under 1M and how's the market there?"
//     -> ["show me condos in Irvine under 1M", "how's the market there?"]
//   "what does DOM mean? also best deals in Tustin"
//     -> ["what does DOM mean?", "best deals in Tustin"]
//   "3 bed condos in Irvine and Tustin"   -> one job (the "and" joins two cities)
//   "compare Irvine and Tustin"           -> one job
import { classify, type AgentName } from "./agents.ts";

export const MAX_JOBS = 3;

// Words that start a new request after "and" / "also" / a sentence break
const STARTERS = String.raw`(?:how|how's|hows|what|what's|whats|which|show|find|search|give|get|list|recommend|suggest|tell|explain|compare|is|are|any|also|then|and|plus|i\s+(?:like|want|love)|best|top|email|draft|send|define)`;

const BREAKS = [
  // sentence ends: "...under 1M. How's the market?" / "...mean? Also show..."
  new RegExp(String.raw`(?<=[.?!])\s+(?=${STARTERS}\b)`, "i"),
  // "..., also ..." / "...; then ..."
  new RegExp(String.raw`\s*[,;]\s*(?=(?:also|then|plus|and\s+also|and\s+then)\b)`, "i"),
  // "... and how's the market" / "... and also recommend ..." / "... and what does DOM mean"
  new RegExp(String.raw`\s+(?:and\s+also|and\s+then|and|also|plus)\s+(?=(?:how|how's|hows|what|what's|whats|which|show|find|recommend|suggest|tell|explain|compare|is|are|email|draft|send|give|list|define)\b)`, "i"),
];

function cutAll(text: string): string[] {
  let parts = [text];
  for (const re of BREAKS) {
    parts = parts.flatMap((p) => p.split(new RegExp(re.source, "gi")));
  }
  return parts
    .map((p) => p.replace(/^\s*(?:and\s+also|and\s+then|also|then|plus|and)\b[\s,]*/i, "").trim())
    .filter((p) => p.length > 1);
}

export interface Job { text: string; agent: AgentName }

// Only split when every piece is a real request on its own and they're not all the same kind
// of request for the same agent (that's usually one request phrased in two halves).
export function splitJobs(text: string): Job[] {
  const whole: Job[] = [{ text: text.trim(), agent: classify(text) }];
  const parts = cutAll(text.trim());
  if (parts.length < 2) return whole;
  const jobs = parts.map((p) => ({ text: p, agent: classify(p) }));
  if (jobs.some((j) => j.agent === "chitchat")) return whole;
  if (new Set(jobs.map((j) => j.agent)).size === 1 && jobs[0].agent !== "knowledge") return whole;
  return jobs.slice(0, MAX_JOBS);
}
