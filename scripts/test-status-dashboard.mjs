import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../assets/status.js", import.meta.url), "utf8");

function harness({ responses = {}, fail = [] } = {}) {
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
    replaceChildren() { this.children = []; },
    appendChild(child) { this.children.push(child); },
  }]));
  const listeners = {};
  const document = {
    getElementById: (id) => nodes[id] || null,
    createElement: (tagName) => ({
      tagName, textContent: "", className: "", children: [],
      append(...items) { this.children.push(...items); },
    }),
    addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
  };
  const window = {
    MCZ: { t: (_fa, en) => en, fmt: (n) => String(n), dateTime: (v) => String(v), clock: () => "12:00" },
  };
  const fetch = async (url) => {
    if (fail.some((part) => url.includes(part))) throw new Error("offline");
    const key = url.includes("/health") ? "health" :
      url.includes("/data/gold.json") ? "gold" :
      url.includes("/financial/reports.json") ? "reports" :
      url.includes("/data/openbot-runtime.json") ? "runtime" : "weather";
    if (!responses[key]) throw new Error("missing fixture " + key);
    return { ok: true, json: async () => responses[key] };
  };
  const context = {
    window, document, fetch, location: { origin: "https://milad-code-zone.github.io" },
    Date, AbortController, setTimeout, clearTimeout, Promise, Number, Math, isNaN,
    navigator: { userAgent: "Mozilla/5.0 Chrome/131.0.0.0" },
  };
  vm.runInNewContext(source, context);
  return { nodes, refresh: () => window.StatusDashboard.refresh() };
}

const recent = new Date().toISOString();
const healthyResponses = {
  health: {
    ok: true, hasData: true, lastUpdated: recent,
    sources: {
      gold: [{ name: "goldprice.ir", ok: true, ms: 450 }],
      usd: [{ name: "tgju-usd", ok: true, ms: 800 }],
      xau: [{ name: "gold-api", ok: true, ms: 320 }],
      crypto: [{ name: "coinbase", ok: true, ms: 40 }],
    },
  },
  gold: {
    source_time: recent, generated_utc: recent, stale: false,
    sources: { gold: "goldprice.ir", usd: "tgju-usd" },
    xau: { usd_per_oz: 3606.72, source: "gold-api", fetched_at: recent, stale: false },
    crypto: { btc_usd: 47216.51, eth_usd: 1519.03, source: "coinbase", fetched_at: recent, stale: false },
  },
  reports: { updated: recent, reports: [{ date: "2026-12-22", url: "/financial/archive/report.html", title: "Housing" }] },
  weather: { current: { time: recent } },
  runtime: {
    generated_at: recent, agents: [{ name: "test-agent", status: "ready", last_activity_at: recent }],
    summary: { ready: 1, working: 0 }, publisher_host_public_ip: "203.0.113.1",
  },
};

test("healthy public endpoints render healthy status and source latency", async () => {
  const h = harness({ responses: healthyResponses });
  await h.refresh();
  assert.equal(h.nodes.workerDot.className, "sk-dot up");
  assert.equal(h.nodes.workerState.textContent, "Healthy");
  assert.equal(h.nodes.goldMs.textContent, "450");
  assert.equal(h.nodes.usdSource.textContent, "tgju-usd");
  assert.equal(h.nodes.xauMs.textContent, "320");
  assert.equal(h.nodes.xauSource.textContent, "gold-api");
  assert.equal(h.nodes.cryptoMs.textContent, "40");
  assert.equal(h.nodes.cryptoSource.textContent, "coinbase");
  assert.equal(h.nodes.housingState.textContent, "Published");
  assert.equal(h.nodes.weatherState.textContent, "Healthy");
  assert.equal(h.nodes.viewerBrowser.textContent, "CHROME");
  assert.equal(h.nodes.agentSummary.textContent, "1 ready · 0 working");
  assert.equal(h.nodes.publisherIp.textContent, "203.0.113.1");
  assert.equal(h.nodes.agentRows.children.length, 1);
});

test("stale worker data is marked delayed", async () => {
  const stale = structuredClone(healthyResponses);
  stale.health.lastUpdated = new Date(Date.now() - 45 * 60_000).toISOString();
  const h = harness({ responses: stale });
  await h.refresh();
  assert.equal(h.nodes.workerDot.className, "sk-dot warn");
  assert.equal(h.nodes.workerState.textContent, "Delayed");
});

test("failing XAU or crypto source marks Worker as an issue", async () => {
  const broken = structuredClone(healthyResponses);
  broken.health.sources.xau = [{ name: "gold-api", ok: false, ms: 20 }, { name: "coingecko-xaut", ok: false, ms: 30 }];
  const h = harness({ responses: broken });
  await h.refresh();
  assert.equal(h.nodes.workerDot.className, "sk-dot down");
  assert.equal(h.nodes.workerLatency.textContent, "source issue");
  assert.equal(h.nodes.snapshotDot.className, "sk-dot up");
});

test("a source with a working fallback provider keeps the Worker healthy", async () => {
  const fallback = structuredClone(healthyResponses);
  fallback.health.sources.xau = [
    { name: "gold-api", ok: false, ms: 20 },
    { name: "swissquote", ok: true, ms: 230 },
  ];
  const h = harness({ responses: fallback });
  await h.refresh();
  assert.equal(h.nodes.workerDot.className, "sk-dot up");
  assert.equal(h.nodes.workerState.textContent, "Healthy");
  assert.equal(h.nodes.workerLatency.textContent, "all sources OK");
  assert.equal(h.nodes.xauSource.textContent, "swissquote");
  assert.equal(h.nodes.xauMs.textContent, "230");
});

test("failed endpoint is isolated and rendered as an issue", async () => {
  const h = harness({ responses: healthyResponses, fail: ["/health"] });
  await h.refresh();
  assert.equal(h.nodes.workerDot.className, "sk-dot down");
  assert.equal(h.nodes.snapshotDot.className, "sk-dot up");
  assert.equal(h.nodes.weatherDot.className, "sk-dot up");
});

test("public dashboard source does not request private token or access telemetry", async () => {
  assert.doesNotMatch(source, /\/api\/refresh/);
  assert.match(source, /function viewerBrowser/);
  const html = await readFile(new URL("../status/index.html", import.meta.url), "utf8");
  assert.match(html, /id="agentSummary"/);
  assert.match(html, /MODEL TOKENS \/ TODAY/);
  assert.match(html, /NOT COLLECTED/);
});
