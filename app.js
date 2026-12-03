import { Agent } from "./agent.js";
import { briefMarkdown, manualEstimateMinutes, sourceCount, wherePeopleTalk, BASELINE } from "./lib.js";

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
let run = null; // everything shown on the page, exportable without the key
let agent = null;
let demo = false;

$("key").value = store.get("receipts.key");
$("idea").value = store.get("receipts.idea");

function log(text) {
  if (run && !demo) (run.log ||= []).push(text); // kept in the export so the demo can replay it
  const li = document.createElement("li");
  li.textContent = text;
  $("log").append(li);
}
function show(id) { $(id).classList.remove("hidden"); }
function esc(s) { return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }
const minutes = (ms) => `${(ms / 60000).toFixed(1)} min`;

$("run").onclick = async () => {
  const idea = $("idea").value.trim();
  const key = $("key").value.trim();
  if (!idea || !key) { alertBox("Add your market and a free Gemini key first."); return; }
  store.set("receipts.key", key);
  store.set("receipts.idea", idea);
  demo = false;
  agent = new Agent({ key, log });
  run = { idea, model: agent.model, timings: { start: Date.now() }, decisions: {}, counters: {}, struck: {} };
  window.receiptsRun = run; // inspectable from the console; never holds the key
  $("run").disabled = true;
  show("progress");
  try {
    log("Planning searches with Gemini");
    Object.assign(run, await agent.plan(idea));
    log(`Audience: ${run.audience}`);
    log(`Searches: ${run.queries.join(" · ")}${run.sites.length ? ` | Stack Exchange: ${run.sites.join(", ")}` : ""}`);
    const docs = await agent.fetchSources(run.queries, run.sites);
    run.sources = docs.map(({ id, source, url, title, date }) => ({ id, source, url, title, date }));
    run.docs = docs;
    log(`Reading ${docs.length} public posts for complaints`);
    const { receipts, dropped } = await agent.extract(idea, docs);
    run.receipts = receipts;
    run.dropped = dropped.length;
    log(`${receipts.length} receipts verified word for word; ${dropped.length} quotes dropped because they were not in the source`);
    log("Grouping receipts into themes");
    const themes = await agent.cluster(idea, receipts);
    // Themes backed by one receipt are still shown, marked as single receipts.
    run.themes = [...themes.strong, ...themes.weak.map((t) => ({ ...t, single: true }))];
    run.timings.review = Date.now();
    syncUsage();
    renderReview();
  } catch (e) {
    log(`Stopped: ${e.message}`);
  } finally {
    $("run").disabled = false;
  }
};

$("demo").onclick = async () => {
  const res = await fetch("demo.json");
  run = await res.json();
  demo = true;
  show("progress");
  $("log").innerHTML = "";
  log(`Recorded run from ${run.recordedAt}: "${run.idea}" (${run.model}). Your decisions below are live; Challenge and the brief replay what the model returned in that run.`);
  for (const line of run.log || []) {
    await new Promise((r) => setTimeout(r, 120));
    log(line);
  }
  run.decisions = {};
  run.struck = {};
  renderReview();
};

function struckCount() { return Object.values(run.struck || {}).filter(Boolean).length; }

function syncUsage() { if (agent) { run.calls = agent.calls; run.tokens = agent.tokens; run.model = [...agent.modelsUsed].join(" + "); } }

function receiptById(id) { return run.receipts.find((r) => r.id === id); }

function renderReview() {
  show("review");
  $("stats").textContent = `${run.sources.length} sources read · ${run.receipts.length} receipts verified · ${run.dropped} unverifiable quotes dropped · ${run.themes.length} themes`;
  $("themes").innerHTML = "";
  for (const t of run.themes) {
    const rs = t.receipts.map(receiptById);
    const latest = rs.map((r) => r.date).sort().at(-1) || "";
    const sellers = rs.filter((r) => r.seller).length;
    const card = document.createElement("article");
    card.className = "receipt";
    card.dataset.title = t.title;
    card.dataset.state = run.decisions[t.title] || "";
    card.innerHTML = `
      <span class="stamp">${card.dataset.state === "keep" ? "KEPT" : "REJECTED"}</span>
      <h3>${esc(t.title)}</h3>
      <div class="meta">${t.single ? "single receipt, weak signal · " : ""}${rs.length} receipts · ${sourceCount(rs)} sources${sellers ? ` (${sellers} from people selling a fix)` : ""} · latest ${esc(latest)} · ${esc(t.who || "")}</div>
      <p class="summary">${esc(t.summary)}</p>
      <ul>${rs.map((r) => `<li data-rid="${r.id}" class="${run.struck[r.id] ? "struck" : ""}"><span class="rid">[${r.id}]</span> <q>${esc(r.quote)}</q>
        <a class="src" href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.source)}, ${esc(r.date)}</a>${r.seller ? ` <span class="seller" title="Launch post or \u201cI built\u201d comment: the author sells or builds a fix">seller's voice</span>` : ""}
        <button class="strike" aria-pressed="${!!run.struck[r.id]}">Doesn't support this</button></li>`).join("")}</ul>
      <div class="counters"></div>
      <div class="decide">
        <button data-act="keep">Keep</button>
        <button data-act="reject">Reject</button>
        <button data-act="challenge">Challenge</button>
      </div>`;
    card.querySelector("[data-act=keep]").onclick = () => decide(card, t, "keep");
    card.querySelector("[data-act=reject]").onclick = () => decide(card, t, "reject");
    card.querySelector("[data-act=challenge]").onclick = (ev) => challenge(card, t, ev.target);
    // Strike a receipt that does not back its theme; struck receipts never reach the brief.
    for (const li of card.querySelectorAll("li[data-rid]")) {
      li.querySelector(".strike").onclick = (ev) => {
        const id = li.dataset.rid;
        run.struck[id] = !run.struck[id];
        li.classList.toggle("struck", run.struck[id]);
        ev.target.setAttribute("aria-pressed", String(run.struck[id]));
      };
    }
    $("themes").append(card);
    if (run.counters[t.title] && !demo) renderCounter(card, run.counters[t.title]);
  }
  updateDecided();
  $("review").scrollIntoView({ behavior: "smooth" });
}

function decide(card, t, state) {
  run.decisions[t.title] = state;
  card.dataset.state = state;
  card.querySelector(".stamp").textContent = state === "keep" ? "KEPT" : "REJECTED";
  updateDecided();
}

function updateDecided() {
  const n = Object.keys(run.decisions).length;
  const kept = Object.values(run.decisions).filter((d) => d === "keep").length;
  $("decided").textContent = `${n} of ${run.themes.length} themes decided, ${kept} kept`;
  $("write").disabled = !(n === run.themes.length && kept > 0);
}

async function challenge(card, t, button) {
  button.disabled = true;
  button.textContent = "Looking for the other side…";
  try {
    let found = run.counters[t.title];
    if (!found && !demo) {
      found = await agent.challenge(run.idea, t, run.receipts, run.sites, run.docs);
      run.counters[t.title] = found;
      syncUsage();
    }
    renderCounter(card, found || []);
  } catch (e) {
    renderCounter(card, [], e.message);
  } finally {
    button.textContent = "Challenge";
    button.disabled = false;
  }
}

function renderCounter(card, found, error) {
  const box = card.querySelector(".counters");
  box.innerHTML = `<div class="counter"><h4>Counter-evidence</h4>${
    error ? esc(error) : found.length ? `<ul>${found.map((c) => `<li><q>${esc(c.quote)}</q>
      <a class="src" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.source)}</a></li>`).join("")}</ul>`
      : "No verified quotes argue against this theme in the posts searched."}</div>`;
}

$("write").onclick = async () => {
  const kept = run.themes.filter((t) => run.decisions[t.title] === "keep")
    .map((t) => ({ ...t, receipts: t.receipts.filter((id) => !run.struck[id]) }))
    .filter((t) => t.receipts.length);
  run.timings.decided = Date.now();
  $("write").disabled = true;
  $("write").textContent = "Writing…";
  try {
    if (!demo) {
      Object.assign(run, await agent.write(run.idea, kept, run.receipts));
      syncUsage();
    }
    run.timings.done = Date.now();
    renderOutput(kept);
  } catch (e) {
    alertBox(`Could not write the brief: ${e.message}`);
  } finally {
    $("write").textContent = "Write my brief from kept themes";
    updateDecided();
  }
};

function renderOutput(kept) {
  show("output");
  const keptIds = new Set(kept.flatMap((t) => t.receipts));
  const brief = (run.brief || []).filter((s) => s.cites.some((c) => keptIds.has(c)));
  const receiptsById = Object.fromEntries(run.receipts.map((r) => [r.id, r]));
  const where = wherePeopleTalk(kept.flatMap((t) => t.receipts).map((id) => receiptsById[id]), run.sources);
  run.markdown = briefMarkdown({ idea: run.idea, themes: kept, receiptsById, brief, interview: run.interview || [],
    where: where.map((w) => `${w.source}: "${w.title}" (${w.ids.length} receipts: ${w.ids.join(", ")}) ${w.url}`) });
  $("brief").innerHTML = `
    <ul>${brief.map((s) => `<li>${esc(s.text)} ${s.cites.map((c) =>
      `<a class="cite" href="${esc(receiptsById[c].url)}" target="_blank" rel="noopener">${c}</a>`).join(" ")}</li>`).join("")}</ul>
    ${run.removedSentences ? `<p class="hint">${run.removedSentences} sentence(s) without a kept receipt were removed.</p>` : ""}
    ${struckCount() ? `<p class="hint">${struckCount()} receipt(s) you struck were left out.</p>` : ""}
    <h3>Interview script</h3><ol>${(run.interview || []).map((q) => `<li>${esc(q)}</li>`).join("")}</ol>
    <h3>Where these people talk</h3>
    <p class="hint">The threads your kept receipts came from, busiest first.</p>
    <ul>${where.map((w) => `<li><a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(w.title)}</a>
      <span class="hint">${esc(w.source)} · ${w.ids.length} receipt${w.ids.length > 1 ? "s" : ""}</span></li>`).join("")}</ul>`;
  const t = run.timings;
  const agentMs = (t.review - t.start) + (demo ? (run.recordedWriteMs || 0) : (t.done - t.decided));
  const reviewMs = demo ? null : t.decided - t.review;
  const manual = manualEstimateMinutes(run.sources.length);
  $("time").innerHTML = `
    <tr><td>Agent time (search, read ${run.sources.length} posts, verify, group, write)</td><td>${minutes(agentMs)}</td></tr>
    <tr><td>Your review time at the checkpoint</td><td>${reviewMs === null ? "your demo session" : minutes(reviewMs)}</td></tr>
    <tr><td>Manual estimate: ${run.sources.length} posts × ${BASELINE.minutesPerSource} min + ${BASELINE.synthesisMinutes} min grouping + ${BASELINE.briefMinutes} min writing</td><td>${manual} min</td></tr>`;
  $("disclosure").textContent = `${run.model} via the Gemini API free tier: ${run.calls} calls, about ${run.tokens} tokens in this run. ` +
    "Used to plan searches, pull verbatim quotes, group them, find counter-evidence and draft the brief. " +
    "Every quote is checked against its source in code before you see it.";
  $("output").scrollIntoView({ behavior: "smooth" });
}

$("copy").onclick = () => navigator.clipboard.writeText(run.markdown || "");
$("download").onclick = () => save(`receipts-brief.md`, run.markdown || "", "text/markdown");
$("export").onclick = () => {
  const { docs, ...rest } = run;
  const exported = { ...rest, recordedAt: new Date().toISOString().slice(0, 10),
    recordedWriteMs: run.timings.done - run.timings.decided };
  save("receipts-run.json", JSON.stringify(exported, null, 1), "application/json");
};

function save(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
}

function alertBox(text) { show("progress"); log(text); }
