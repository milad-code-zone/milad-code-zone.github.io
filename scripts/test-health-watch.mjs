import test from "node:test";
import assert from "node:assert/strict";
import { evaluateHealth } from "./check-health.mjs";

const NOW = Date.parse("2026-12-23T08:00:00Z");
const hoursAgo = (h) => new Date(NOW - h * 3600000).toISOString();

function healthy(overrides = {}) {
  return {
    workerHealth: {
      ok: true, hasData: true, dataAgeMinutes: 12, lastUpdated: hoursAgo(0.2),
      sources: {
        gold: [{ name: "goldprice.ir", ok: true }],
        usd: [{ name: "tgju-usd", ok: true }],
        xau: [{ name: "gold-api", ok: true }],
        crypto: [{ name: "coinbase", ok: true }],
      },
    },
    prices: {
      ok: true, stale: false, ageMinutes: 12,
      gold18: { toman: 24950000, source: "goldprice.ir" },
      usd: { toman: 289500, source: "tgju-usd" },
      xau: { usdPerOz: 3607.35, source: "gold-api", stale: false },
      crypto: { btcUsd: 47249.23, ethUsd: 1519.96, source: "coinbase", stale: false },
    },
    weather: {
      ok: true, ageMinutes: 10, stale: false,
      forecast: { current: { temperature_2m: 4.9 } },
      air: { current: { us_aqi: 150 } },
    },
    history: {
      ok: true, days: 7, count: 2,
      points: [{ t: hoursAgo(0.4), g: 24950000, u: 289500 }, { t: hoursAgo(0.1), g: 24950000, u: 289500 }],
    },
    publishedWeather: {
      fetched_at: hoursAgo(14), stale: false, source: "open-meteo",
      forecast: { current: { temperature_2m: 5.9 } },
      air: { current: { us_aqi: 148 } },
    },
    published: {
      generated_utc: hoursAgo(14), source_time: hoursAgo(14), stale: false,
      gold: { price: 24985000 }, usd: { price: 289500 },
    },
    reports: { updated: hoursAgo(14), reports: [{ url: "/financial/archive/2026-12-22-tehran-house-price.html" }] },
    runtime: { generated_at: hoursAgo(1), agents: [{ name: "Hermes", status: "ready" }], summary: { total: 1 } },
    live: {
      rootStatus: 200, statusStatus: 200, weatherStatus: 200,
      goldStatus: 200, financialStatus: 200, memoStatus: 200,
      researchStatus: 200, rahavardStatus: 200, museaiStatus: 200, notifyStatus: 200,
      latestReportPath: "/financial/archive/2026-12-22-tehran-house-price.html", latestReportStatus: 200,
    },
    ...overrides,
  };
}

test("all healthy inputs pass", () => {
  const r = evaluateHealth(healthy(), NOW);
  assert.equal(r.ok, true);
  assert.deepEqual(r.issues, []);
});

test("Worker down or no data is flagged", () => {
  const r = evaluateHealth(healthy({ workerHealth: null }), NOW);
  assert.equal(r.ok, false);
  assert.ok(r.issues.some((i) => i.id === "worker-down"));
  const noData = evaluateHealth(healthy({ workerHealth: { ok: true, hasData: false } }), NOW);
  assert.ok(noData.issues.some((i) => i.id === "worker-no-data"));
});

test("stale Worker snapshot over 60 minutes is flagged", () => {
  const r = evaluateHealth(healthy({
    workerHealth: { ...healthy().workerHealth, dataAgeMinutes: 75 },
    prices: { ...healthy().prices, ageMinutes: 75, stale: true },
  }), NOW);
  assert.ok(r.issues.some((i) => i.id === "worker-stale"));
  assert.ok(r.issues.some((i) => i.id === "prices-stale"));
});

test("failing market sources are flagged even if Worker responds", () => {
  const r = evaluateHealth(healthy({
    workerHealth: { ...healthy().workerHealth, sources: { gold: [{ ok: false }], usd: [{ ok: true }] } },
  }), NOW);
  assert.ok(r.issues.some((i) => i.id === "gold-source"));
  assert.ok(!r.issues.some((i) => i.id === "usd-source"));
});

test("invalid prices are flagged", () => {
  const r = evaluateHealth(healthy({ prices: { ok: true, stale: false, gold18: { toman: 5 }, usd: { toman: 289500 } } }), NOW);
  assert.ok(r.issues.some((i) => i.id === "gold-value"));
});

test("stale published market snapshot over 26h is flagged", () => {
  const r = evaluateHealth(healthy({ published: { ...healthy().published, source_time: hoursAgo(27) } }), NOW);
  assert.ok(r.issues.some((i) => i.id === "published-age"));
});

test("missing or old housing report index is flagged", () => {
  const missing = evaluateHealth(healthy({ reports: null }), NOW);
  assert.ok(missing.issues.some((i) => i.id === "housing-missing"));
  const old = evaluateHealth(healthy({ reports: { updated: hoursAgo(31), reports: [{ url: "/x" }] } }), NOW);
  assert.ok(old.issues.some((i) => i.id === "housing-age"));
  const empty = evaluateHealth(healthy({ reports: { updated: hoursAgo(1), reports: [] } }), NOW);
  assert.ok(empty.issues.some((i) => i.id === "housing-empty"));
});

test("live page failure is flagged", () => {
  const base = healthy().live;
  const r = evaluateHealth(healthy({ live: { ...base, statusStatus: 503 } }), NOW);
  assert.ok(r.issues.some((i) => i.id === "live-site"));
  const weather = evaluateHealth(healthy({ live: { ...base, weatherStatus: 404 } }), NOW);
  assert.ok(weather.issues.some((i) => i.id === "live-site"));
});

test("gold, financial, memo and latest report pages are covered by live checks", () => {
  const base = healthy().live;
  for (const key of ["goldStatus", "financialStatus", "memoStatus", "researchStatus", "rahavardStatus", "museaiStatus", "notifyStatus", "latestReportStatus"]) {
    const r = evaluateHealth(healthy({ live: { ...base, [key]: key === "latestReportStatus" ? 404 : 500 } }), NOW);
    const issue = r.issues.find((i) => i.id === "live-site");
    assert.ok(issue, `expected live-site issue for ${key}`);
  }
  const withLatestPath = evaluateHealth(healthy({ live: { ...base, latestReportPath: "/financial/tehran-house-price.html", latestReportStatus: 404 } }), NOW);
  assert.ok(withLatestPath.issues.some((i) => i.id === "live-site" && i.detail.includes("/financial/tehran-house-price.html")));
  const noReportPath = evaluateHealth(healthy({ live: { ...base, latestReportPath: null, latestReportStatus: null } }), NOW);
  assert.equal(noReportPath.ok, true);
});

test("missing, empty or stale history is flagged", () => {
  const base = healthy();
  const missing = evaluateHealth(healthy({ history: null }), NOW);
  assert.ok(missing.issues.some((i) => i.id === "history-down"));
  const empty = evaluateHealth(healthy({ history: { ok: true, points: [] } }), NOW);
  assert.ok(empty.issues.some((i) => i.id === "history-empty"));
  const stale = evaluateHealth(healthy({ history: { ...base.history, points: [{ t: hoursAgo(2), g: 24950000, u: 289500 }] } }), NOW);
  assert.ok(stale.issues.some((i) => i.id === "history-stale"));
  const recent = evaluateHealth(healthy({ history: { ...base.history, points: [{ t: hoursAgo(2), g: 1, u: 1 }, { t: hoursAgo(0.5), g: 1, u: 1 }] } }), NOW);
  assert.equal(recent.ok, true);
});

test("missing, stale or old published weather snapshot is flagged", () => {
  const base = healthy();
  const missing = evaluateHealth(healthy({ publishedWeather: null }), NOW);
  assert.ok(missing.issues.some((i) => i.id === "published-weather-missing"));
  const stale = evaluateHealth(healthy({ publishedWeather: { ...base.publishedWeather, stale: true } }), NOW);
  assert.ok(stale.issues.some((i) => i.id === "published-weather-stale"));
  const old = evaluateHealth(healthy({ publishedWeather: { ...base.publishedWeather, fetched_at: hoursAgo(27) } }), NOW);
  assert.ok(old.issues.some((i) => i.id === "published-weather-age"));
  const invalid = evaluateHealth(healthy({ publishedWeather: { fetched_at: hoursAgo(1), stale: false, forecast: { current: {} }, air: { current: {} } } }), NOW);
  assert.ok(invalid.issues.some((i) => i.id === "published-weather-values"));
});

test("missing, invalid or stale XAU/crypto is flagged", () => {
  const base = healthy();
  const noSources = evaluateHealth(healthy({
    workerHealth: { ...base.workerHealth, sources: { ...base.workerHealth.sources, xau: [{ ok: false }], crypto: [{ ok: false }] } },
  }), NOW);
  assert.ok(noSources.issues.some((i) => i.id === "xau-source"));
  assert.ok(noSources.issues.some((i) => i.id === "crypto-source"));

  const missing = evaluateHealth(healthy({ prices: { ...base.prices, xau: null, crypto: null } }), NOW);
  assert.ok(missing.issues.some((i) => i.id === "xau-value"));
  assert.ok(missing.issues.some((i) => i.id === "crypto-value"));

  const stale = evaluateHealth(healthy({ prices: { ...base.prices, xau: { ...base.prices.xau, stale: true }, crypto: { ...base.prices.crypto, stale: true } } }), NOW);
  assert.ok(stale.issues.some((i) => i.id === "xau-stale"));
  assert.ok(stale.issues.some((i) => i.id === "crypto-stale"));

  const invalid = evaluateHealth(healthy({ prices: { ...base.prices, xau: { usdPerOz: 5, stale: false }, crypto: { btcUsd: 1, ethUsd: 1, stale: false } } }), NOW);
  assert.ok(invalid.issues.some((i) => i.id === "xau-value"));
  assert.ok(invalid.issues.some((i) => i.id === "crypto-value"));
});

test("missing or stale prepared weather is flagged", () => {
  const missing = evaluateHealth(healthy({ weather: null }), NOW);
  assert.ok(missing.issues.some((i) => i.id === "weather-down"));
  const stale = evaluateHealth(healthy({ weather: { ...healthy().weather, stale: true, ageMinutes: 121 } }), NOW);
  assert.ok(stale.issues.some((i) => i.id === "weather-stale"));
});

test("missing, empty or stale Agent snapshot is flagged", () => {
  const missing = evaluateHealth(healthy({ runtime: null }), NOW);
  assert.ok(missing.issues.some((i) => i.id === "runtime-missing"));
  const empty = evaluateHealth(healthy({ runtime: { generated_at: hoursAgo(1), agents: [], summary: { total: 0 } } }), NOW);
  assert.ok(empty.issues.some((i) => i.id === "runtime-agents-empty"));
  const stale = evaluateHealth(healthy({ runtime: { generated_at: hoursAgo(37), agents: [{ name: "Hermes", status: "ready" }] } }), NOW);
  assert.ok(stale.issues.some((i) => i.id === "runtime-stale"));
});
