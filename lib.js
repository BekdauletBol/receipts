// Pure helpers: no network, no DOM. Tested with `node test.js`.

export function stripHtml(html) {
  return String(html || "")
    .replace(/<p>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x2F;/g, "/")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/\s+/g, " ")
    .trim();
}

export const MIN_QUOTE = 25;

// A receipt is kept only if its quote appears word for word in the source text.
export function verifyQuote(quote, sourceText) {
  const q = normalize(quote).replace(/^["']|["']$/g, "");
  if (q.length < MIN_QUOTE) return { ok: false, reason: "too short" };
  if (!normalize(sourceText).includes(q)) return { ok: false, reason: "not in source" };
  return { ok: true };
}

export function verifyPains(pains, docsById) {
  const kept = [];
  const dropped = [];
  for (const p of pains || []) {
    const doc = docsById[p.doc];
    const check = doc ? verifyQuote(p.quote, doc.text) : { ok: false, reason: "unknown source" };
    (check.ok ? kept : dropped).push({ ...p, reason: check.reason });
  }
  return { kept, dropped };
}

// Each receipt may belong to one theme; unknown ids are removed; themes need 2+ receipts.
export function cleanThemes(themes, receiptIds) {
  const known = new Set(receiptIds);
  const used = new Set();
  const strong = [];
  const weak = [];
  for (const t of themes || []) {
    const ids = [...new Set(t.receipts || [])].filter((id) => known.has(id) && !used.has(id));
    ids.forEach((id) => used.add(id));
    const theme = { ...t, receipts: ids };
    if (ids.length >= 2) strong.push(theme);
    else if (ids.length === 1) weak.push(theme);
  }
  const unassigned = receiptIds.filter((id) => !used.has(id));
  return { strong, weak, unassigned };
}

// Brief sentences must cite receipts the founder kept; others are removed and counted.
export function checkCitations(sentences, allowedIds) {
  const allowed = new Set(allowedIds);
  const kept = [];
  const removed = [];
  for (const s of sentences || []) {
    const cites = (s.cites || []).filter((c) => allowed.has(c));
    if (cites.length) kept.push({ text: stripInlineCites(s.text), cites });
    else removed.push(s);
  }
  return { kept, removed };
}

// Launch posts ("Show HN", "Launch HN") and "I built ..." comments come from people
// selling a fix: the pain may be real, but the witness has a reason to describe it.
const BUILDER = /\b(i|we)\s*(?:'ve|'m|'re| have| am| are)?\s+(built|building|launched|launching)\b/i;
export function sellerVoice(title, text = "") {
  return /^(show|launch) hn\b/i.test(String(title || "").trim()) || BUILDER.test(String(text || ""));
}

// The model sometimes repeats its citations inside the sentence ("... [r1, r2]").
export function stripInlineCites(text) {
  return String(text || "").replace(/\s*\[(?:\s*r\d+\s*,?)+\]/g, "").trim();
}

// The threads the kept receipts came from, busiest first: where to find these people.
export function wherePeopleTalk(receipts, sources, limit = 5) {
  const titleOf = Object.fromEntries((sources || []).map((s) => [s.url, s.title]));
  const groups = new Map();
  for (const r of receipts) {
    const title = titleOf[r.url] || r.url;
    const key = `${r.source}|${title}`;
    const g = groups.get(key) || { source: r.source, title, url: r.url, ids: [] };
    g.ids.push(r.id);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.ids.length - a.ids.length).slice(0, limit);
}

export function sourceCount(receipts) {
  return new Set(receipts.map((r) => r.url)).size;
}

// Manual-baseline estimate shown in the time-saved report (assumptions are printed next to it).
export const BASELINE = { minutesPerSource: 2, synthesisMinutes: 45, briefMinutes: 30 };

export function manualEstimateMinutes(sourcesRead) {
  return sourcesRead * BASELINE.minutesPerSource + BASELINE.synthesisMinutes + BASELINE.briefMinutes;
}

export function parseJsonLoose(text) {
  const t = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
    throw new Error("model did not return JSON");
  }
}

export function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function briefMarkdown({ idea, themes, receiptsById, brief, interview, where }) {
  const lines = [`# Customer pain brief: ${idea}`, ""];
  lines.push("Every claim cites a quote from a public post. The founder kept these themes; rejected ones are not used.", "");
  lines.push("## What people are struggling with", "");
  for (const s of brief) lines.push(`- ${s.text} ${s.cites.map((c) => `[${c}]`).join("")}`);
  lines.push("", "## Themes kept by the founder", "");
  for (const t of themes) {
    lines.push(`### ${t.title}`, "", t.summary, "");
    for (const id of t.receipts) {
      const r = receiptsById[id];
      lines.push(`- [${id}] "${r.quote}" (${r.source}, ${r.url})${r.seller ? ", from someone building or selling a fix" : ""}`);
    }
    lines.push("");
  }
  if (interview.length) {
    lines.push("## Interview script", "");
    interview.forEach((q, i) => lines.push(`${i + 1}. ${q}`));
    lines.push("");
  }
  if (where.length) {
    lines.push("## Where these people talk", "");
    for (const w of where) lines.push(`- ${w}`);
    lines.push("");
  }
  return lines.join("\n");
}
