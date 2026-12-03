import assert from "node:assert/strict";
import {
  stripHtml, verifyQuote, verifyPains, cleanThemes, checkCitations,
  manualEstimateMinutes, parseJsonLoose, chunk, briefMarkdown,
} from "./lib.js";

const src = stripHtml("I&#x27;ve spent <i>three hours</i> every month chasing clients for unpaid invoices.<p>It&#x27;s awful.");

assert.equal(verifyQuote("spent three hours every month chasing clients for unpaid invoices", src).ok, true);
assert.equal(verifyQuote("I’VE SPENT three hours   every month chasing clients", src).ok, true, "curly quote + case + spaces");
assert.equal(verifyQuote("spent four hours every month chasing clients", src).reason, "not in source");
assert.equal(verifyQuote("unpaid invoices", src).reason, "too short");

const docs = { d1: { text: src } };
const { kept, dropped } = verifyPains([
  { doc: "d1", quote: "every month chasing clients for unpaid invoices" },
  { doc: "d1", quote: "clients never pay on time and it ruins me" },
  { doc: "d9", quote: "every month chasing clients for unpaid invoices" },
], docs);
assert.equal(kept.length, 1);
assert.deepEqual(dropped.map((d) => d.reason), ["not in source", "unknown source"]);

const themes = cleanThemes(
  [
    { title: "A", receipts: ["r1", "r2", "r2", "r9"] },
    { title: "B", receipts: ["r2", "r3"] },
    { title: "C", receipts: ["r4", "r5"] },
  ],
  ["r1", "r2", "r3", "r4", "r5", "r6"],
);
assert.deepEqual(themes.strong.map((t) => t.receipts), [["r1", "r2"], ["r4", "r5"]]);
assert.deepEqual(themes.weak.map((t) => t.receipts), [["r3"]]);
assert.deepEqual(themes.unassigned, ["r6"]);

const cites = checkCitations(
  [{ text: "x", cites: ["r1", "r7"] }, { text: "y", cites: ["r8"] }, { text: "z" }],
  ["r1", "r2"],
);
assert.deepEqual(cites.kept, [{ text: "x", cites: ["r1"] }]);
assert.equal(cites.removed.length, 2);

assert.equal(manualEstimateMinutes(40), 40 * 2 + 45 + 30);
assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
assert.deepEqual(parseJsonLoose('Sure! {"a":2} hope that helps'), { a: 2 });
assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);

const md = briefMarkdown({
  idea: "invoicing for freelancers",
  themes: [{ title: "Late payment", summary: "Clients pay late.", receipts: ["r1"] }],
  receiptsById: { r1: { quote: "q", source: "Hacker News", url: "https://x" } },
  brief: [{ text: "Freelancers chase late payments.", cites: ["r1"] }],
  interview: ["Tell me about the last time a client paid late."],
  where: ["r/freelance"],
});
assert.match(md, /\[r1\]/);
assert.match(md, /Interview script/);

// Seller's voice: launch posts are flagged, ordinary posts are not.
{
  const { sellerVoice } = await import("./lib.js");
  assert.equal(sellerVoice("Show HN: Uaryn – Smart invoicing"), true);
  assert.equal(sellerVoice("Launch HN: Well (YC S25)"), true);
  assert.equal(sellerVoice("Ask HN: How should I deal with a client not paying?"), false);
  assert.equal(sellerVoice("What being ripped off taught me"), false);
  assert.equal(sellerVoice(undefined), false);
  assert.equal(sellerVoice("Ask HN: What are you working on?", "I built Invox because every tool was bloated."), true);
  assert.equal(sellerVoice("Ask HN: What are you working on?", "We're building a tool for invoices."), true);
  assert.equal(sellerVoice("Freelancers, how do you handle late payments?", "My client is 90 days late and ignores me."), false);
  console.log("seller voice ok");
}

// Citations repeated inside the sentence are removed; the cites list stays.
{
  const { stripInlineCites, checkCitations } = await import("./lib.js");
  assert.equal(stripInlineCites("Clients ghost invoices [r4, r5, r6]."), "Clients ghost invoices.");
  assert.equal(stripInlineCites("Delays of 23 days [r2]"), "Delays of 23 days");
  assert.equal(stripInlineCites("Keep [brackets] that are not citations"), "Keep [brackets] that are not citations");
  const { kept } = checkCitations([{ text: "Late pay [r1]", cites: ["r1"] }], ["r1"]);
  assert.deepEqual(kept, [{ text: "Late pay", cites: ["r1"] }]);
  console.log("inline cites ok");
}

console.log("all tests passed");
