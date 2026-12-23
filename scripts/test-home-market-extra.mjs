import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../assets/home.js", import.meta.url), "utf8");

function renderGoldSnapshot(extra) {
  const ids = [
    "todayDate", "homeGold", "homeUsd", "homeXau", "homeBtc", "homeGoldDelta",
    "homeGoldSpark", "homeGoldTime", "homeSystemStatus", "homeSystemMeta",
    "homeMemo", "homeMemoCount", "homeWxTemp", "homeWxCond", "homeWxMeta",
    "homeWxIcon", "homeRepMedian", "homeRepMeta", "homeRepDate",
  ];
  const nodes = Object.fromEntries(ids.map((id) => [id, {
    id, textContent: "", innerHTML: "", className: "",
    classList: { add() {}, remove() {} },
  }]));
  let ready;
  const document = {
    getElementById: (id) => nodes[id] || null,
    addEventListener: (name, fn) => { if (name === "DOMContentLoaded") ready = fn; },
  };
  const window = {
    MCZ: {
      locale: () => "en",
      t: (_fa, en) => en,
      fmt: (n) => String(n),
      deltaChip: () => "",
      sparkline: () => "",
      ago: () => "just now",
      sortedMemos: () => [],
      getMemos: () => [],
      wxIcon: () => "",
      wxLabel: () => "",
    },
    addEventListener: () => {},
  };
  const gold = {
    generated_utc: new Date().toISOString(),
    source_time: new Date().toISOString(),
    stale: false,
    sources: { gold: "goldprice.ir", usd: "tgju-usd" },
    gold: { price: 24950000, prev: 24940000, change: 10000, pct: 0.04 },
    usd: { price: 289500, prev: 289400, change: 100, pct: 0.03 },
    series: [],
    ...extra,
  };
  const fetch = async (url) => {
    if (String(url).startsWith("/data/gold.json")) return { ok: true, json: async () => gold };
    if (String(url).includes("/health")) return { ok: true, json: async () => ({ ok: true, hasData: true, dataAgeMinutes: 5, sources: {} }) };
    throw new Error("unused " + url);
  };
  vm.runInNewContext(source, { window, document, fetch, AbortController, setTimeout, clearTimeout, Date, Intl, Number, Math });
  ready();
  return new Promise((resolve) => setImmediate(() => resolve(nodes)));
}

const recent = new Date(Date.now() - 5 * 60000).toISOString();
const old = new Date(Date.now() - 2 * 3600000).toISOString();

test("home gold tile shows fresh XAU spot and BTC with values", async () => {
  const n = await renderGoldSnapshot({
    xau: { usd_per_oz: 3606.72, source: "gold-api", fetched_at: recent, stale: false },
    crypto: { btc_usd: 47216.51, eth_usd: 1519.03, source: "coinbase", fetched_at: recent, stale: false },
  });
  assert.equal(n.homeGold.textContent, "24950000");
  assert.equal(n.homeXau.textContent, "$3607");
  assert.equal(n.homeBtc.textContent, "$47217");
});

test("older-than-60-minute XAU/BTC is labeled stale on the home tile", async () => {
  const n = await renderGoldSnapshot({
    xau: { usd_per_oz: 3606.72, source: "gold-api", fetched_at: old, stale: false },
    crypto: { btc_usd: 47216.51, eth_usd: 1519.03, source: "coinbase", fetched_at: old, stale: true },
  });
  assert.equal(n.homeXau.textContent, "$3607 (stale)");
  assert.equal(n.homeBtc.textContent, "$47217 (stale)");
});

test("missing XAU/crypto degrades to dashes instead of inventing values", async () => {
  const n = await renderGoldSnapshot({});
  assert.equal(n.homeXau.textContent, "—");
  assert.equal(n.homeBtc.textContent, "—");
});
