// Worker outage drill: with every mcz-api request failing, public pages must still
// render market data, housing report, weather and agent snapshot from static files.
// Uses the real local data files as fixtures and the real page scripts in a VM.
// Run: node --test site/scripts/test-worker-outage-drill.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const read = (rel) => readFile(new URL(rel, import.meta.url), "utf8");
const [homeSrc, statusSrc, weatherSrc] = await Promise.all([
  read("../assets/home.js"), read("../assets/status.js"), read("../assets/weather.js"),
]);
const now = new Date().toISOString();
const gold = { ...JSON.parse(await read("../data/gold.json")), source_time: now, generated_utc: now, stale: false };
const reports = { ...JSON.parse(await read("../financial/reports.json")), updated: now };
const weather = { ...JSON.parse(await read("../data/weather.json")), fetched_at: now, stale: false };
const runtime = { ...JSON.parse(await read("../data/openbot-runtime.json")), generated_at: now };
// Keep the drill independent of how old the local snapshot happens to be.
if (gold.xau) gold.xau = { ...gold.xau, fetched_at: now, stale: false };
if (gold.crypto) gold.crypto = { ...gold.crypto, fetched_at: now, stale: false };

function makeFetch({ chart = {}, workerDown = true } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.includes("workers.dev")) { if (workerDown) throw new Error("worker unreachable"); }
    if (u.includes("workers.dev/health")) return { ok: true, status: 200, json: async () => chart.health };
    if (u.includes("/data/gold.json")) return { ok: true, status: 200, json: async () => gold };
    if (u.includes("/financial/reports.json")) return { ok: true, status: 200, json: async () => reports };
    if (u.includes("/data/weather.json")) return { ok: true, status: 200, json: async () => weather };
    if (u.includes("/data/openbot-runtime.json")) return { ok: true, status: 200, json: async () => runtime };
    if (u.includes("air-quality-api.open-meteo.com")) return { ok: true, status: 200, json: async () => ({ current: { time: now, us_aqi: 88 } }) };
    if (u.includes("api.open-meteo.com")) return { ok: true, status: 200, json: async () => ({ current: { time: now, temperature_2m: 12.5 } }) };
    throw new Error("unexpected url " + u);
  };
  return { fetchImpl, calls };
}

const tick = () => new Promise((r) => setTimeout(r, 20));

test("outage drill: status page stays useful from static files when Worker is unreachable", async () => {
  const ids = [
    "statusRefresh", "statusChecked", "workerDot", "workerState", "workerAge", "workerLatency",
    "snapshotDot", "snapshotState", "snapshotAge", "snapshotSources", "housingDot", "housingState",
    "housingDate", "housingLink", "marketPipelineState", "marketDetail", "marketPipelineTime",
    "publishPipelineState", "publishDetail", "publishPipelineTime", "housingPipelineState",
    "housingDetail", "housingPipelineTime", "weatherDot", "weatherState", "weatherTime",
    "weatherPipelineState", "weatherDetail", "weatherPipelineTime", "viewerBrowser",
    "agentSummary", "agentSnapshotTime", "publisherIp", "agentRows", "goldMs", "goldBar",
    "goldSource", "usdMs", "usdBar", "usdSource", "xauMs", "xauBar", "xauSource",
    "cryptoMs", "cryptoBar", "cryptoSource",
  ];
  const nodes = Object.fromEntries(ids.map((id) => [id, {
    id, textContent: "", className: id.endsWith("Dot") ? "sk-dot unknown" : "pipeline-state unknown",
    style: {}, children: [], disabled: false, addEventListener() {},
    replaceChildren() { this.children = []; }, appendChild(child) { this.children.push(child); },
  }]));
  const document = {
    getElementById: (id) => nodes[id] || null,
    createElement: (tagName) => ({ tagName, textContent: "", className: "", children: [], append(...items) { this.children.push(...items); } }),
    addEventListener() {},
  };
  const window = { MCZ: { t: (_fa, en) => en, fmt: (n) => String(n), dateTime: (v) => String(v), clock: () => "12:00" } };
  const { fetchImpl, calls } = makeFetch();
  vm.runInNewContext(statusSrc, {
    window, document, fetch: fetchImpl, location: { origin: "https://milad-code-zone.github.io" },
    Date, AbortController, setTimeout, clearTimeout, Promise, Number, Math, isNaN,
    navigator: { userAgent: "Mozilla/5.0 Chrome/131.0" },
  });
  await window.StatusDashboard.refresh();

  assert.equal(nodes.workerDot.className, "sk-dot down");
  assert.equal(nodes.workerState.textContent, "Issue");
  assert.equal(nodes.snapshotDot.className, "sk-dot up");
  assert.equal(nodes.snapshotState.textContent, "Healthy");
  assert.equal(nodes.housingState.textContent, "Published");
  assert.equal(nodes.weatherState.textContent, "Healthy");
  assert.ok(nodes.agentRows.children.length > 0, "agent snapshot still renders");
  assert.equal(nodes.goldSource.textContent, "—");
  assert.equal(nodes.goldMs.textContent, "—");
  assert.ok(calls.some((u) => u.includes("workers.dev/health")));
  // The dashboard still made exactly one attempt at the Worker health route; it has no refresh/collector call.
  assert.equal(calls.filter((u) => u.includes("/api/refresh")).length, 0);
});

test("outage drill: home tile renders gold, USD, XAU, BTC, report and weather from static files", async () => {
  const ids = [
    "todayDate", "homeGold", "homeUsd", "homeXau", "homeBtc", "homeGoldDelta",
    "homeGoldSpark", "homeGoldTime", "homeSystemStatus", "homeSystemMeta",
    "homeMemo", "homeMemoCount", "homeWxTemp", "homeWxCond", "homeWxMeta",
    "homeWxIcon", "homeRepMedian", "homeRepMeta", "homeRepDate",
  ];
  const nodes = Object.fromEntries(ids.map((id) => [id, {
    id, textContent: "", innerHTML: "", className: "", classList: { add() {}, remove() {} },
  }]));
  const { fetchImpl, calls } = makeFetch();

  // Load the real weather script against the same outage fetch, then expose it to home.js.
  const wxWindow = {};
  vm.runInNewContext(weatherSrc, { window: wxWindow, fetch: fetchImpl, setTimeout, clearTimeout, Date, Number, Math, Promise, Error, isFinite, isNaN });
  assert.equal(typeof wxWindow.getTehranWeather, "function");
  const wx = await wxWindow.getTehranWeather();
  assert.equal(wx.success, true, "weather uses static snapshot when Worker is down");

  let ready;
  const document = {
    getElementById: (id) => nodes[id] || null,
    addEventListener: (name, fn) => { if (name === "DOMContentLoaded") ready = fn; },
  };
  const window = {
    MCZ: {
      locale: () => "en", t: (_fa, en) => en, fmt: (n) => String(n), deltaChip: () => "",
      sparkline: () => "", ago: () => "just now", sortedMemos: () => [], getMemos: () => [],
      wxIcon: () => "", wxLabel: () => "Clear", dateShort: () => "12/23", compactMillion: (n) => String(n),
    },
    addEventListener() {},
  };
  vm.runInNewContext(homeSrc, { window, document, fetch: fetchImpl, AbortController, setTimeout, clearTimeout, Date, Intl, Number, Math });
  window.getTehranWeather = wxWindow.getTehranWeather;
  const wx2 = await wxWindow.getTehranWeather();
  assert.equal(wx2.success, true);
  ready();
  await tick();
  await tick();

  assert.equal(nodes.homeSystemStatus.textContent, "Unavailable", "status badge honestly reports Worker outage");
  assert.match(nodes.homeGold.textContent, /\d/, "gold price comes from static gold.json");
  assert.match(nodes.homeUsd.textContent, /\d/, "USD price comes from static gold.json");
  assert.notEqual(nodes.homeXau.textContent, "—");
  assert.notEqual(nodes.homeBtc.textContent, "—");
  assert.match(nodes.homeRepMedian.textContent, /\d/, "housing report renders from static reports.json");
  assert.notEqual(nodes.homeWxTemp.textContent, "", "weather renders from static snapshot");
  assert.ok(calls.some((u) => u.startsWith("/data/gold.json")));
  assert.ok(calls.some((u) => u.includes("workers.dev/health")));
  assert.equal(calls.filter((u) => u.includes("/api/refresh")).length, 0);
});

test("outage drill: only the Worker health request fails; public static routes never point at the Worker", async () => {
  const homeHtml = await read("../index.html");
  const goldHtml = await read("../gold/index.html");
  assert.ok(!/fetch\(["']https:\/\/mcz-api/.test(homeHtml), "home data fetch is delegated to the shared loader with static fallback");
  assert.ok(!/fetch\(["']https:\/\/mcz-api/.test(goldHtml), "gold page data fetch is delegated to the shared loader with static fallback");
});
