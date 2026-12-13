// Week 8: split markdown knowledge docs into small, titled chunks for retrieval.
// Each chunk keeps its heading path ("Real estate data primer › Months of supply")
// so answers can cite exactly where they came from.

export interface Chunk {
  id: string;          // "real-estate-primer#3"
  doc: string;         // file stem, e.g. "real-estate-primer"
  docTitle: string;    // the doc's # heading
  section: string;     // the ## / ### heading path under it ("" for the intro)
  text: string;        // plain text of the chunk
}

const MAX_CHARS = 900;

function stripMd(s: string): string {
  return s
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*\n?/g, ""))   // keep code, drop fences
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "- ")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

// Paragraph-aware split: never cut a paragraph unless it alone is too long
function splitLong(text: string, max = MAX_CHARS): string[] {
  const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const p of paras) {
    if (p.length > max && /\n- /.test(p)) {
      // a long list: split between bullets, keeping each bullet whole
      if (cur) { out.push(cur); cur = ""; }
      let s = "";
      for (const line of p.split("\n")) {
        if (s && s.length + line.length + 1 > max) { out.push(s); s = ""; }
        s = s ? `${s}\n${line}` : line;
      }
      if (s) out.push(s);
      continue;
    }
    if (p.length > max) {
      if (cur) { out.push(cur); cur = ""; }
      const sentences = p.split(/(?<=[.!?])\s+/);
      let s = "";
      for (const sen of sentences) {
        if ((s + " " + sen).trim().length > max && s) { out.push(s.trim()); s = ""; }
        s = `${s} ${sen}`;
      }
      if (s.trim()) out.push(s.trim());
      continue;
    }
    if ((cur ? cur.length + 2 : 0) + p.length > max) { out.push(cur); cur = p; }
    else cur = cur ? `${cur}\n\n${p}` : p;
  }
  if (cur) out.push(cur);
  return out;
}

export function chunkMarkdown(doc: string, markdown: string): Chunk[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let docTitle = doc;
  const path: string[] = [];          // [h2, h3]
  const sections: { section: string; body: string[] }[] = [{ section: "", body: [] }];

  for (const line of lines) {
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const level = h[1].length, title = stripMd(h[2]);
      if (level === 1) { docTitle = title; continue; }
      path.length = Math.max(0, level - 2);
      path[level - 2] = title;
      sections.push({ section: path.filter(Boolean).join(" › "), body: [] });
      continue;
    }
    sections[sections.length - 1].body.push(line);
  }

  const chunks: Chunk[] = [];
  for (const s of sections) {
    const body = stripMd(s.body.join("\n"));
    if (!body) continue;
    for (const piece of splitLong(body)) {
      chunks.push({ id: `${doc}#${chunks.length}`, doc, docTitle, section: s.section, text: piece });
    }
  }
  return chunks;
}

export function chunkLabel(c: Chunk): string {
  return c.section ? `${c.docTitle} › ${c.section}` : c.docTitle;
}
