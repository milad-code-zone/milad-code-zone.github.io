// check-health.mjs - read-only health watch for the personal site data pipeline.
// It only GETs public read-only endpoints (Worker /health, /api/prices, published JSON,
// and two live pages). It never calls /api/refresh, runs collectors, or publishes.
//
// Exit code 0 = all checks healthy. Exit code 1 = one or more issues found.
// Usage: node check-health.mjs [--json]

import { pathToFileURL } from "node:url";

const WORKER = process.env.MCZ_API || "https://mcz-api.miladcodezone.workers.dev";
const SITE = process.env.MCZ_SITE || "https://milad-code-zone.github.io";

const THRESHOLDS = {
  workerAgeMin: 60,      // Worker caches every 15 min; stale after 60 min
  publishedAgeHours: 26, // Daily publish at 13:00 Tehran; tolerate 26h before alerting
  housingAgeHours: 30,   // Housing routine at 10:00 Tehran; tolerate 30h before alerting
  weatherAgeMin: 120,    // Worker refreshes weather every 30 min; stale after 2h
  runtimeAgeHours: 36,   // Local Agent snapshot is refreshed before each daily publish
};

const isNum = (n) => typeof n === "number" && Number.isFinite(n);
const isGold = (n) => isNum(n) && n > 1_000_000 && n < 2_000_000_000;
const isUsd = (n) => isNum(n) && n > 10_000 && n < 5_000_000;
const isXau = (n) => isNum(n) && n > 500 && n < 20_000;
const isBtc = (n) => isNum(n) && n > 100 && n < 1_000_000;
const isEth = (n) => isNum(n) && n > 10 && n < 100_000;
const hoursSince = (iso, nowMs) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, (nowMs - t) / 3600000) : null;
};
const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Pure health evaluation. Inputs are already-fetched JSON payloads (or null when
 * a request failed). Returns { ok, checkedAt, issues: [{ id, detail }] }.
 */
export function evaluateHealth(inputs, nowMs = Date.now()) {
  const issues = [];
  const add = (id, detail) => issues.push({ id, detail });
  const { workerHealth, prices, weather, published, reports, runtime, live } = inputs || {};

  // 1. Worker health and collection freshness
  if (!workerHealth || workerHealth.ok !== true) {
    add("worker-down", "Worker /health did not return ok=true");
  } else {
    if (workerHealth.hasData !== true) add("worker-no-data", "Worker reports no stored snapshot");
    const age = isNum(workerHealth.dataAgeMinutes) ? workerHealth.dataAgeMinutes : null;
    if (age === null || age > THRESHOLDS.workerAgeMin) {
      add("worker-stale", `Worker snapshot age is ${age === null ? "unknown" : age + " min"} (limit ${THRESHOLDS.workerAgeMin} min)`);
    }
    const src = workerHealth.sources || {};
    const goldOk = Array.isArray(src.gold) && src.gold.some((s) => s && s.ok === true);
    const usdOk = Array.isArray(src.usd) && src.usd.some((s) => s && s.ok === true);
    const xauOk = Array.isArray(src.xau) && src.xau.some((s) => s && s.ok === true);
    const cryptoOk = Array.isArray(src.crypto) && src.crypto.some((s) => s && s.ok === true);
    if (!goldOk) add("gold-source", "No gold source reported ok in last Worker collection");
    if (!usdOk) add("usd-source", "No USD source reported ok in last Worker collection");
    if (!xauOk) add("xau-source", "No XAU spot source reported ok in last Worker collection");
    if (!cryptoOk) add("crypto-source", "No BTC/ETH source reported ok in last Worker collection");
  }

  // 2. Public prices API
  if (!prices || prices.ok !== true) {
    add("prices-down", "Worker /api/prices did not return ok=true");
  } else {
    const g = prices.gold18 && prices.gold18.toman;
    const u = prices.usd && prices.usd.toman;
    if (!isGold(g)) add("gold-value", "Gold 18k value missing or out of range in /api/prices");
    if (!isUsd(u)) add("usd-value", "USD value missing or out of range in /api/prices");
    if (prices.stale === true) add("prices-stale", "Worker /api/prices marks data stale");
    if (isNum(prices.ageMinutes) && prices.ageMinutes > THRESHOLDS.workerAgeMin) {
      add("prices-age", `Worker prices age is ${prices.ageMinutes} min (limit ${THRESHOLDS.workerAgeMin} min)`);
    }
    // Normalized XAU spot and crypto carry their own freshness flags (60 min limit).
    const xau = prices.xau;
    if (!xau || !isXau(xau.usdPerOz)) {
      add("xau-value", "XAU spot value missing or out of range in /api/prices");
    } else if (xau.stale === true) {
      add("xau-stale", "Worker /api/prices marks XAU spot stale");
    }
    const crypto = prices.crypto;
    if (!crypto || !isBtc(crypto.btcUsd) || !isEth(crypto.ethUsd)) {
      add("crypto-value", "BTC/ETH values missing or out of range in /api/prices");
    } else if (crypto.stale === true) {
      add("crypto-stale", "Worker /api/prices marks BTC/ETH stale");
    }
  }

  // 2b. Prepared weather snapshot from Worker
  if (!weather || weather.ok !== true) {
    add("weather-down", "Worker /api/weather unavailable or not ok");
  } else {
    const fc = weather.forecast && weather.forecast.current;
    const air = weather.air && weather.air.current;
    if (!fc || !isNum(fc.temperature_2m)) add("weather-values", "Prepared weather forecast has no current temperature");
    if (!air || air.us_aqi === undefined || air.us_aqi === null) add("weather-air", "Prepared weather snapshot has no air quality");
    if (weather.stale === true || (isNum(weather.ageMinutes) && weather.ageMinutes > THRESHOLDS.weatherAgeMin)) {
      add("weather-stale", `Prepared weather snapshot age is ${isNum(weather.ageMinutes) ? weather.ageMinutes + " min" : "unknown"} (limit ${THRESHOLDS.weatherAgeMin} min)`);
    }
  }

  // 3. Published static market snapshot freshness (daily publisher must keep it under limit)
  if (!published || typeof published !== "object") {
    add("published-missing", "Published data/gold.json unavailable");
  } else {
    const ageH = hoursSince(published.source_time, nowMs);
    if (published.stale === true) add("published-stale", "Published gold.json marks data stale");
    if (ageH === null || ageH > THRESHOLDS.publishedAgeHours) {
      add("published-age", `Published market snapshot age is ${ageH === null ? "unknown" : round1(ageH) + "h"} (limit ${THRESHOLDS.publishedAgeHours}h)`);
    }
    if (!isGold(published.gold && published.gold.price) || !isUsd(published.usd && published.usd.price)) {
      add("published-values", "Published gold.json values missing or out of range");
    }
  }

  // 4. Housing report index freshness
  if (!reports || typeof reports !== "object") {
    add("housing-missing", "Published financial/reports.json unavailable");
  } else {
    const first = Array.isArray(reports.reports) ? reports.reports[0] : null;
    if (!first || !first.url) add("housing-empty", "No report listed in financial/reports.json");
    const ageH = hoursSince(reports.updated, nowMs);
    if (ageH === null || ageH > THRESHOLDS.housingAgeHours) {
      add("housing-age", `Housing report index age is ${ageH === null ? "unknown" : round1(ageH) + "h"} (limit ${THRESHOLDS.housingAgeHours}h)`);
    }
  }

  // 4b. Published local Agent snapshot (empty or stale means /status/ shows a broken table)
  if (!runtime || typeof runtime !== "object" || runtime.__httpStatus || runtime.__error) {
    add("runtime-missing", "Published data/openbot-runtime.json unavailable");
  } else {
    const agents = Array.isArray(runtime.agents) ? runtime.agents : [];
    if (!agents.length) add("runtime-agents-empty", "Published openbot-runtime.json lists no agents");
    const ageH = hoursSince(runtime.generated_at, nowMs);
    if (ageH === null || ageH > THRESHOLDS.runtimeAgeHours) {
      add("runtime-stale", `Agent snapshot age is ${ageH === null ? "unknown" : round1(ageH) + "h"} (limit ${THRESHOLDS.runtimeAgeHours}h)`);
    }
  }

  // 5. Live public pages reachable
  if (!live || live.rootStatus !== 200 || live.statusStatus !== 200) {
    add("live-site", `Live Pages check failed (home ${live ? live.rootStatus : "ERR"}, status ${live ? live.statusStatus : "ERR"})`);
  }

  return { ok: issues.length === 0, checkedAt: new Date(nowMs).toISOString(), issues };
}

async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "cache-control": "no-cache", "user-agent": "mcz-health-watch/1.0" } });
    if (!res.ok) return { __httpStatus: res.status };
    return await res.json();
  } catch (e) {
    return { __error: String((e && e.message) || e) };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchStatus(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "user-agent": "mcz-health-watch/1.0" } });
    return res.status;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

export async function runChecks() {
  const [workerHealth, prices, weather, published, reports, runtime, rootStatus, statusStatus] = await Promise.all([
    fetchJson(WORKER + "/health"),
    fetchJson(WORKER + "/api/prices"),
    fetchJson(WORKER + "/api/weather"),
    fetchJson(SITE + "/data/gold.json"),
    fetchJson(SITE + "/financial/reports.json"),
    fetchJson(SITE + "/data/openbot-runtime.json"),
    fetchStatus(SITE + "/"),
    fetchStatus(SITE + "/status/"),
  ]);
  const clean = (v) => (v && !v.__error && !v.__httpStatus ? v : null);
  return evaluateHealth({
    workerHealth: clean(workerHealth),
    prices: clean(prices),
    weather: clean(weather),
    published: clean(published),
    reports: clean(reports),
    runtime: clean(runtime),
    live: { rootStatus, statusStatus },
  });
}

async function main() {
  const result = await runChecks();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log("HEALTHY: Worker, market snapshot, housing report and live pages are all current.");
  } else {
    console.log(`ISSUES FOUND (${result.issues.length}):`);
    for (const issue of result.issues) console.log(`- [${issue.id}] ${issue.detail}`);
  }
  process.exitCode = result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.log("ISSUES FOUND (checker crashed): " + String((e && e.message) || e));
    process.exitCode = 1;
  });
}
