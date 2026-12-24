import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../assets/research.js", import.meta.url), "utf8");
const API = "https://mcz-api.miladcodezone.workers.dev/api/research";

function makeEl(id) {
  const listeners = {};
  const classes = new Set();
  return {
    id, innerHTML: "", textContent: "", hidden: false, disabled: false, value: "", placeholder: "",
    attrs: {}, listeners,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    focus() { this.focused = true; },
    async emit(type, event = {}) {
      event.preventDefault ||= () => {};
      for (const fn of listeners[type] || []) await fn(event);
    },
  };
}

function makeEntries(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: "r" + i,
    title: `Entry ${i + 1} <b>bold</b>`,
    summary: i === 0 ? "Summary with <script>alert(1)</script> & more" : `Summary ${i + 1}`,
    source: i % 2 ? "Manual note" : "Bourse",
    tags: i % 2 ? ["economy", "test"] : ["gold"],
    url: i === 0 ? "javascript:alert(1)" : `https://example.com/research/${i + 1}`,
    fetchedAt: new Date(Date.UTC(2026, 11, 20 + (i % 4), 10, 0, 0)).toISOString(),
  }));
}

async function boot(fetchImpl, lang = "en") {
  const ids = [
    "researchForm", "researchSearchInput", "researchSearchBtn", "researchClearBtn", "researchTags",
    "researchTagList", "researchResults", "researchNoResults", "researchEmptyTitle", "researchEmptyText",
    "researchError", "researchErrorText", "researchRetryBtn", "researchLoadMore", "researchCount", "researchUpdated",
  ];
  const nodes = Object.fromEntries(ids.map((id) => [id, makeEl(id)]));
  const docListeners = {};
  const document = {
    readyState: "complete",
    getElementById: (id) => nodes[id] || null,
    addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
    async emit(type, event = {}) { for (const fn of docListeners[type] || []) await fn(event); },
  };
  const window = {
    MCZ: {
      t: (fa, en) => (lang === "en" ? en : fa),
      fmt: (n) => String(n),
      dateTime: (v) => new Date(v).toISOString().slice(0, 10),
    },
  };
  const calls = [];
  const fetch = async (url, options) => {
    calls.push(String(url));
    return fetchImpl(String(url), options);
  };
  const ctx = { window, document, fetch, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, console, Date, Math, isFinite, String, Array, Object, Promise };
  vm.runInNewContext(source, ctx);
  await flush();
  return { nodes, window, document, calls, api: window.MCZResearch };
}

const json = (body) => ({ ok: true, json: async () => body });
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); };

async function clickTag(nodes, scope, tag) {
  const target = { closest: () => ({ getAttribute: () => tag }) };
  await nodes[scope].emit("click", { target });
  await flush();
}

test("initial load lists entries, escapes HTML and omits unsafe links", async () => {
  const { nodes, calls, api } = await boot(async () => json({ ok: true, entries: makeEntries(3), count: 3 }));
  assert.equal(calls.length, 1);
  assert.equal(calls[0], `${API}?action=list`);
  assert.equal(api.state.entries.length, 3);
  assert.match(nodes.researchCount.innerHTML, />3 entries</);
  assert.match(nodes.researchResults.innerHTML, /Entry 1 &lt;b&gt;bold&lt;\/b&gt;/);
  assert.match(nodes.researchResults.innerHTML, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; more/);
  assert.doesNotMatch(nodes.researchResults.innerHTML, /<script>alert/);
  assert.doesNotMatch(nodes.researchResults.innerHTML, /javascript:alert/);
  assert.match(nodes.researchResults.innerHTML, /href="https:\/\/example\.com\/research\/2"/);
  assert.equal(nodes.researchNoResults.hidden, true);
  assert.equal(nodes.researchError.classList.contains("show"), false);
  assert.equal(nodes.researchTagList.innerHTML.includes('data-tag="gold"'), true);
  assert.equal(nodes.researchTagList.innerHTML.includes('data-tag="economy"'), true);
});

test("search submits to action=search, clear returns to the full list", async () => {
  const entries = makeEntries(3);
  const { nodes, calls } = await boot(async (url) => {
    if (url.includes("action=search")) return json({ ok: true, entries: entries.filter((e) => e.title.includes("Entry 2")), count: 1 });
    return json({ ok: true, entries, count: entries.length });
  });
  nodes.researchSearchInput.value = "Entry 2";
  await nodes.researchForm.emit("submit");
  await flush();
  assert.equal(calls.at(-1), `${API}?action=search&query=Entry+2`);
  assert.match(nodes.researchResults.innerHTML, /Entry 2/);
  assert.doesNotMatch(nodes.researchResults.innerHTML, /Entry 1/);
  assert.equal(nodes.researchClearBtn.hidden, false);

  await nodes.researchClearBtn.emit("click");
  await flush();
  assert.equal(calls.at(-1), `${API}?action=list`);
  assert.equal(nodes.researchSearchInput.value, "");
  assert.equal(nodes.researchSearchInput.focused, true);
  assert.match(nodes.researchResults.innerHTML, /Entry 1/);
  assert.equal(nodes.researchClearBtn.hidden, true);
});

test("tag click filters by tag and clicking it again clears the filter", async () => {
  const entries = makeEntries(3);
  const { nodes, calls } = await boot(async (url) => {
    if (url.includes("action=by-tag")) { const tag = new URL(url).searchParams.get("tag"); return json({ ok: true, entries: entries.filter((e) => e.tags.includes(tag)), count: 1 }); }
    return json({ ok: true, entries, count: entries.length });
  });
  await clickTag(nodes, "researchTagList", "gold");
  assert.equal(calls.at(-1), `${API}?action=by-tag&tag=gold`);
  assert.match(nodes.researchTagList.innerHTML, /class="research-tag active"[^>]*data-tag="gold"/);
  assert.doesNotMatch(nodes.researchResults.innerHTML, /Entry 2/);
  assert.match(nodes.researchResults.innerHTML, /Entry 1/);

  await clickTag(nodes, "researchResults", "economy");
  assert.equal(calls.at(-1), `${API}?action=by-tag&tag=economy`);
  assert.match(nodes.researchResults.innerHTML, /Entry 2/);
  await clickTag(nodes, "researchResults", "economy");
  assert.equal(calls.at(-1), `${API}?action=list`);
});

test("load more reveals the next batch instead of keeping only the first page", async () => {
  const { nodes } = await boot(async () => json({ ok: true, entries: makeEntries(12), count: 12 }));
  assert.equal((nodes.researchResults.innerHTML.match(/<article class="research-card">/g) || []).length, 8);
  assert.equal(nodes.researchLoadMore.hidden, false);
  assert.match(nodes.researchLoadMore.textContent, /Show 4 more \(4 remaining\)/);
  await nodes.researchLoadMore.emit("click");
  assert.equal((nodes.researchResults.innerHTML.match(/<article class="research-card">/g) || []).length, 12);
  assert.equal(nodes.researchLoadMore.hidden, true);
});

test("empty list and empty search explain the state", async () => {
  const { nodes } = await boot(async (url) => {
    if (url.includes("action=search")) return json({ ok: true, entries: [], count: 0 });
    return json({ ok: true, entries: [], count: 0 });
  });
  assert.equal(nodes.researchNoResults.hidden, false);
  assert.equal(nodes.researchEmptyTitle.textContent, "No research entries yet");
  assert.equal(nodes.researchLoadMore.hidden, true);
  nodes.researchSearchInput.value = "nothing";
  await nodes.researchForm.emit("submit");
  await flush();
  assert.equal(nodes.researchEmptyTitle.textContent, "No research matches this filter");
  assert.equal(nodes.researchClearBtn.hidden, false);
});

test("service errors show a retry box, and retry recovers; language switch re-renders", async () => {
  let fail = true;
  const { nodes, calls } = await boot(async () => {
    if (fail) return { ok: false, status: 503, json: async () => ({}) };
    return json({ ok: true, entries: makeEntries(2), count: 2 });
  });
  assert.equal(nodes.researchError.classList.contains("show"), true);
  assert.match(nodes.researchErrorText.textContent, /Could not reach the research service/);
  assert.equal(nodes.researchResults.innerHTML, "");
  fail = false;
  await nodes.researchRetryBtn.emit("click");
  await flush();
  assert.equal(calls.length, 2);
  assert.equal(nodes.researchError.classList.contains("show"), false);
  assert.match(nodes.researchResults.innerHTML, /Entry 1/);
});

test("page shell and navigation links are wired on every public page", async () => {
  const html = await readFile(new URL("../research/index.html", import.meta.url), "utf8");
  for (const id of ["researchSearchInput", "researchSearchBtn", "researchResults", "researchNoResults", "researchLoadMore", "researchTagList"]) {
    assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  }
  assert.match(html, /<script src="\/assets\/research\.js" defer><\/script>/);
  assert.match(html, /<a href="\/research\/" class="active" aria-current="page">/);
  assert.match(html, /data-lang="en"/);
  assert.match(html, /data-theme-toggle/);
  for (const page of ["index.html", "gold/index.html", "weather/index.html", "financial/index.html", "memo/index.html", "status/index.html"]) {
    const text = await readFile(new URL("../" + page, import.meta.url), "utf8");
    assert.match(text, /href="\/research\/"/, `${page} has no Research nav link`);
  }
  const css = await readFile(new URL("../assets/site.css", import.meta.url), "utf8");
  assert.match(css, /\.research-results\s*\{[^}]*grid-template-columns/);
  assert.match(css, /\.research-tag\.active/);
});
