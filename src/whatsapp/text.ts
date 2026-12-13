// Week 10: WhatsApp text in and out.
//   cleanInput   tidy what people type (invisible characters, smart quotes, huge pastes)
//   toWhatsApp   make our replies use WhatsApp's formatting (*bold*, _italic_), no markdown leftovers
//   splitMessage break long replies at natural boundaries so nothing gets cut mid-card

export const MAX_INPUT = 1000;      // characters we read from one message
export const MAX_PART = 3500;       // WhatsApp allows ~4096; leave room for "(1/2)"

export interface CleanInput { text: string; truncated: boolean; empty: boolean }

export function cleanInput(raw: unknown): CleanInput {
  let t = String(raw ?? "");
  t = t
    .normalize("NFKC")
    .replace(/[​-‏‪-‮⁠-⁤﻿]/g, "")   // zero-width and direction marks
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")   // control characters
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const truncated = t.length > MAX_INPUT;
  if (truncated) t = t.slice(0, MAX_INPUT).replace(/\s+\S*$/, "");
  return { text: t, truncated, empty: !/[\p{L}\p{N}#]/u.test(t) };
}

// Markdown -> WhatsApp formatting
export function toWhatsApp(text: string): string {
  return text
    .replace(/^#{1,6}\s+(.+)$/gm, "*$1*")              // headings -> bold line
    .replace(/\*\*([^*\n]+)\*\*/g, "*$1*")             // **bold** -> *bold*
    .replace(/__([^_\n]+)__/g, "_$1_")
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1 ($2)")  // links -> text (url)
    .replace(/`([^`\n]+)`/g, "$1")                      // inline code: WhatsApp shows backticks literally
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Split at the biggest natural break that fits: part separators, then blank lines, then lines.
export function splitMessage(text: string, max = MAX_PART): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    let cut = -1;
    for (const sep of ["\n\n━━━━━━━━━━\n\n", "\n\n", "\n", " "]) {
      const i = window.lastIndexOf(sep);
      if (i > max * 0.3) { cut = i; break; }
    }
    if (cut < 0) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).replace(/^\s*(━━━━━━━━━━)?\s*/, "");
  }
  if (rest.trim()) out.push(rest.trim());
  return out.length > 1 ? out.map((p, i) => `${p}\n\n(${i + 1}/${out.length})`) : out;
}
