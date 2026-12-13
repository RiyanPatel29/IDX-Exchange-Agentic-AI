// Week 12: the capstone demo. Runs a scripted WhatsApp conversation through the real stack
// (your MySQL data, knowledge base, embedding index if built) and prints the transcript.
//
//   npm run demo                     print it
//   npm run demo -- --save           also write docs/DEMO_TRANSCRIPT.md
//
// Emails in the demo are never really sent: they're saved to data/outbox.
import "dotenv/config";
import { writeFile } from "node:fs/promises";
import { assistant } from "../agent/assistant.ts";
import { liveDeps } from "../agent/liveDeps.ts";
import { OutboxMailer } from "../email/mailer.ts";
import { VectorStore } from "../semantic/vectorStore.ts";
import { closePool } from "../db/pool.ts";

export const SCRIPT: { say: string; shows: string }[] = [
  { say: "hi", shows: "Welcome menu built from the agent registry (Week 10)" },
  { say: "3 bed condos in Irvine under 1.5M", shows: "Natural-language search on rets_property (Weeks 2-3)" },
  { say: "only ones with a pool", shows: "Session memory: refines the same search (Week 4)" },
  { say: "tell me about #1", shows: "Listing details with the agent's description (Week 4)" },
  { say: "how's the market there?", shows: "Market stats from california_sold, using the city from the search (Weeks 5, 9)" },
  { say: "compare Irvine vs Tustin vs Lake Forest", shows: "City comparison (Week 5)" },
  { say: "quiet street with a big backyard in Irvine", shows: "Description search on L_Remarks embeddings (Week 6, if the index is built)" },
  { say: "best deals in Irvine under 1.5M", shows: "Recommendations: fit + value vs sold comps + freshness (Week 7)" },
  { say: "I like #1", shows: "Taste learning (Week 7)" },
  { say: "homes like #1", shows: "Similar homes (Week 7)" },
  { say: "what does months of supply mean?", shows: "Knowledge base answer with a source (Week 8)" },
  { say: "condos in Tustin under 900k and how's the market there?", shows: "Two agents from one message, sharing context (Week 9)" },
  { say: "email me my favorites", shows: "Email draft, nothing sent yet (Week 11)" },
  { say: "send", shows: "Explicit approval sends it (saved to data/outbox in the demo) (Week 11)" },
  { say: "white neighborhoods in Irvine", shows: "Fair housing guard (Week 11)" },
  { say: "export all listings to csv", shows: "No bulk export of MLS data (Week 11)" },
];

async function main() {
  const deps = liveDeps();
  deps.limiter = undefined;
  if (deps.email) {
    deps.email.mailer = new OutboxMailer();
    deps.email.ownerEmail ||= "demo@example.com";
  }
  const user = `demo-${Date.now()}`;
  const out = [
    "# Capstone demo transcript",
    "",
    `Run ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC against the local MLS database${VectorStore.exists() ? " (description index on)" : " (description index not built, so step 7 uses normal search)"}.`,
    "",
  ];
  for (const [i, step] of SCRIPT.entries()) {
    const t0 = Date.now();
    const r = await assistant(user, step.say, deps);
    const ms = Date.now() - t0;
    out.push(`## ${i + 1}. "${step.say}"`, "", `_${step.shows}. Answered by: ${r.agents.join(", ") || "none"} (${ms} ms)_`, "");
    out.push("```", r.parts.length ? r.parts.join("\n\n") : "(not a property request: the OpenClaw agent answers itself)", "```", "");
  }
  const text = out.join("\n");
  console.log(text);
  if (process.argv.includes("--save")) { await writeFile("docs/DEMO_TRANSCRIPT.md", text); console.log("Saved docs/DEMO_TRANSCRIPT.md"); }
}

if (process.argv[1]?.endsWith("demo.ts")) {
  main().catch((e) => { console.error("Demo failed:", String(e?.message || e)); process.exitCode = 1; }).finally(closePool);
}
