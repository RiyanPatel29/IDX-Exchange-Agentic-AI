// Week 10: built-in commands and the help menu.
//   hi / hello / help / menu / /help / ? -> welcome + what I can do
//   /reset   -> start over        /likes -> my favorites
//   /about   -> data sources and limits
import { AGENTS } from "../orchestrator/agents.ts";

export type Command = { kind: "help"; greeting: boolean } | { kind: "rewrite"; to: string } | { kind: "about" };

export function parseCommand(text: string): Command | null {
  const t = text.trim().toLowerCase().replace(/[!.?]+$/, "");
  if (/^(hi|hello|hey|hiya|yo|good (morning|afternoon|evening)|start|get started)$/.test(t)) return { kind: "help", greeting: true };
  if (/^(\/?help|\/?menu|\?|commands|what can i (say|ask|do)|options)$/.test(t)) return { kind: "help", greeting: false };
  if (/^\/(reset|restart|new search|clear)$/.test(t)) return { kind: "rewrite", to: "start over" };
  if (/^\/(likes|favorites|favourites|saved)$/.test(t)) return { kind: "rewrite", to: "my favorites" };
  if (/^\/(about|data|sources)$/.test(t)) return { kind: "about" };
  return null;
}

export function helpText(greeting: boolean): string {
  const lines = [
    greeting ? "👋 Hi! I'm the IDX real estate assistant for California listings." : "📋 *Here's what I can do*",
    "",
  ];
  for (const a of AGENTS) {
    lines.push(`${a.emoji} *${a.label}*: ${a.does.replace(/\s*\(Weeks? [\d-]+\)$/, "")}`);
    lines.push(`   e.g. "${a.examples[0]}"`);
  }
  lines.push(
    "",
    "You can ask for more than one thing at once, like \"condos in Irvine under 1M and how's the market there?\"",
    "",
    "Shortcuts: /reset (new search) · /likes (your favorites) · /about (where the data comes from) · help",
  );
  return lines.join("\n");
}

export function aboutText(): string {
  return [
    "ℹ️ *About the data*",
    "",
    "• Listings: a snapshot of active California MLS listings (not live, so a home may already be sold). Always confirm with the listing agent.",
    "• Sales: closed sales from March 2026 on, used for market stats and value scores.",
    "• I show at most 5 homes at a time and never export the database.",
    "• Your search is saved under a hashed ID (not your number) and forgotten after 2 hours. Likes are kept until you say \"clear my likes\".",
    "• I don't give financial or legal advice, and I don't filter by who lives in an area (fair housing).",
  ].join("\n");
}
