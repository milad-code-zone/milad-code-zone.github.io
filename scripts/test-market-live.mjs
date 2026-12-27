import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../assets/market-live.js", import.meta.url), "utf8");
const now = Date.now();
const ago = (minutes) => new Date(now - minutes * 60000).toISOString();

function tehranDay(offsetDays) {
  const d = new Date(now + offsetDays * 86400000);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const pick = (type) => parts.find((p) => p.type === type).value;
  return pick("year") + "-" + pick("month") + "-" + pick("day");
}

function makePrices(extra = {}) {
  return {
    ok: true,
    ts: ago(2),
    updatedAt: ago(2),
    stale: false,
    gold18: { toman: 24523000, source: "goldprice.ir" },
    usd: { toman: 285000, source: "tgju-usd" },
    xau: { usdPerOz: 3636.99, source: "gold-api", fetchedAt: ago(3), stale: false },
    crypto: { btcUsd: 49764.43, ethUsd: 1591.01, source: "coinbase", fetchedAt: ago(4), stale: false },
    ...extra,
  };
}

function makeHistory() {
  return {
    ok: true,
    points: [
      { t: ago(180), g: 24400000, u: 284000 },
      { t: ago(120), g: 24450000, u: 284500 },
      { t: ago(60), g: 24500000, u: 284800 },
      { t: ago(-1), g: 99999999, u: 999999 },
    ],
  };
}

function makeSeed() {
  return {
    source_time: ago(24 * 60),
    stale: true,
    gold: { price: 24000000 },
    usd: { price: 280000 },
    sources: { gold: "goldprice.ir", usd: "tgju-usd" },
    series: [{ t: ago(30 * 60), g: 24000000, u: 280000 }],
    daily: [
      { d: tehranDay(-2), g: 24100000, u: 281000, pct: 0.1 },
      { d: tehranDay(-1), g: 24300000, u: 283000, pct: 0.2 },
      { d: tehranDay(0), g: 1, u: 1, pct: 0 },
    ],
  };
}

function loadMarket(fetchImpl) {
  const window = {};
  const context = {
    window, fetch: fetchImpl, AbortController, setTimeout, clearTimeout,
    Date, Intl, Number, Math, Map, Array, Promise, Error, isFinite,
  };
  vm.runInNewContext(source, context);
  return window.MCZMarket;
}

const market = loadMarket(async () => { throw new Error("no fetch in build test"); });

test("build merges live prices with history and the static seed into gold.json shape", () => {
  const snap = market.build(makePrices(), makeHistory(), makeSeed());
  assert.equal(snap.source_time, ago(2));
  assert.equal(snap.stale, false);
  assert.equal(snap.gold.price, 24523000);
  assert.equal(snap.gold.prev, 24500000);
  assert.equal(snap.gold.change, 23000);
  assert.equal(snap.gold.pct, 0.094);
  assert.equal(snap.usd.price, 285000);
  assert.equal(snap.usd.prev, 284800);
  assert.equal(snap.usd.change, 200);
  assert.equal(snap.sources.gold, "goldprice.ir");
  assert.equal(snap.sources.usd, "tgju-usd");

  assert.ok(snap.series.some((p) => p.g === 24400000), "API history points kept");
  assert.equal(snap.series[snap.series.length - 1].g, 24523000);
  assert.ok(snap.series.every((p) => Date.parse(p.t) <= Date.parse(ago(2)) + 1), "future API point dropped");

  const days = snap.daily.map((d) => d.d);
  assert.ok(days.includes(tehranDay(-2)));
  assert.ok(days.includes(tehranDay(-1)));
  assert.equal(days.find((d) => d === tehranDay(-2)) && snap.daily[0].g, 24100000, "older daily closes come from the static seed");
  assert.equal(days.filter((d) => d === tehranDay(0)).length, 1, "today appears once from the live snapshot");
  assert.equal(snap.daily[snap.daily.length - 1].g, 24523000);

  assert.equal(snap.xau.usd_per_oz, 3636.99);
  assert.equal(snap.xau.source, "gold-api");
  assert.equal(snap.xau.stale, false);
  assert.equal(snap.crypto.btc_usd, 49764.43);
  assert.equal(snap.crypto.eth_usd, 1591.01);
});

test("load uses the live Worker API and treats the static file as history seed", async () => {
  const seed = makeSeed();
  const m = loadMarket(async (url) => {
    if (String(url).includes("/api/prices")) return { ok: true, json: async () => makePrices() };
    if (String(url).includes("/api/history")) return { ok: true, json: async () => makeHistory() };
    if (String(url).startsWith("/data/gold.json")) return { ok: true, json: async () => seed };
    throw new Error("unexpected " + url);
  });
  const snap = await m.load();
  assert.equal(snap.gold.price, 24523000);
  assert.equal(snap.daily[0].g, 24100000, "static daily closes seed the live 30-day table");
});

test("load falls back to the static snapshot when the Worker is unreachable", async () => {
  const seed = makeSeed();
  const m = loadMarket(async (url) => {
    if (String(url).includes("workers.dev")) throw new Error("offline");
    if (String(url).startsWith("/data/gold.json")) return { ok: true, json: async () => seed };
    throw new Error("unexpected " + url);
  });
  const snap = await m.load();
  assert.equal(snap.gold.price, 24000000);
  assert.equal(snap.stale, true);
});

test("load falls back to the static snapshot when live values are invalid", async () => {
  const seed = makeSeed();
  const m = loadMarket(async (url) => {
    if (String(url).includes("/api/prices")) return { ok: true, json: async () => makePrices({ gold18: { toman: 5 } }) };
    if (String(url).includes("/api/history")) return { ok: true, json: async () => makeHistory() };
    if (String(url).startsWith("/data/gold.json")) return { ok: true, json: async () => seed };
    throw new Error("unexpected " + url);
  });
  const snap = await m.load();
  assert.equal(snap.gold.price, 24000000);
});

test("load rejects only when both the Worker and the static snapshot fail", async () => {
  const m = loadMarket(async () => { throw new Error("offline"); });
  await assert.rejects(() => m.load(), /unavailable/i);
});

test("home page renders live Worker prices through MCZMarket when available", async () => {
  const homeSource = await readFile(new URL("../assets/home.js", import.meta.url), "utf8");
  const ids = [
    "todayDate", "homeGold", "homeUsd", "homeXau", "homeBtc", "homeGoldDelta",
    "homeGoldSpark", "homeGoldTime", "homeWxTemp", "homeWxCond", "homeWxMeta",
    "homeWxIcon", "homeRepMedian", "homeRepMeta", "homeRepDate",
    "homeMemo", "homeMemoCount", "homeSystemStatus", "homeSystemMeta",
  ];
  const nodes = Object.fromEntries(ids.map((id) => [id, {
    id, textContent: "", innerHTML: "", className: "",
    classList: { add() {}, remove() {} },
  }]));
  const seed = makeSeed();
  let ready;
  const document = {
    getElementById: (id) => nodes[id] || null,
    addEventListener: (name, fn) => { if (name === "DOMContentLoaded") ready = fn; },
  };
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.includes("/api/prices")) return { ok: true, json: async () => makePrices() };
    if (u.includes("/api/history")) return { ok: true, json: async () => makeHistory() };
    if (u.startsWith("/data/gold.json")) return { ok: true, json: async () => seed };
    if (u.includes("/health")) return { ok: true, json: async () => ({ ok: true, hasData: true, dataAgeMinutes: 2, sources: {} }) };
    if (u.includes("/financial/reports.json")) return { ok: true, json: async () => ({ reports: [] }) };
    throw new Error("unexpected " + u);
  };
  const window = {
    MCZ: {
      locale: () => "en", t: (_fa, en) => en, fmt: (n) => String(n),
      deltaChip: () => "", sparkline: () => "", ago: () => "just now",
      sortedMemos: () => [], getMemos: () => [], wxIcon: () => "", wxLabel: () => "",
      dateShort: () => "", compactMillion: (n) => String(n),
    },
    addEventListener() {},
  };
  const ctx = {
    window, document, fetch: fetchImpl, AbortController, setTimeout, clearTimeout,
    Date, Intl, Number, Math, Map, Array, Promise, Error, isFinite,
  };
  vm.runInNewContext(source, ctx);
  vm.runInNewContext(homeSource, ctx);
  ready();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(nodes.homeGold.textContent, "24523000");
  assert.equal(nodes.homeUsd.textContent, "285000");
  assert.ok(calls.some((u) => u.includes("/api/prices")));
});

test("pages load market-live.js before their consumer script", async () => {
  const [homeHtml, goldHtml, statusHtml] = await Promise.all([
    readFile(new URL("../index.html", import.meta.url), "utf8"),
    readFile(new URL("../gold/index.html", import.meta.url), "utf8"),
    readFile(new URL("../status/index.html", import.meta.url), "utf8"),
  ]);
  for (const [name, html, consumer] of [
    ["home", homeHtml, "/assets/home.js"],
    ["gold", goldHtml, "MCZMarket.load"],
    ["status", statusHtml, "/assets/status.js"],
  ]) {
    const loaderAt = html.indexOf("/assets/market-live.js");
    const consumerAt = html.indexOf(consumer);
    assert.ok(loaderAt > -1, name + " page loads market-live.js");
    assert.ok(consumerAt > loaderAt, name + " page loads market-live.js before " + consumer);
  }
});
