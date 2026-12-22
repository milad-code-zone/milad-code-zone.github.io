import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../assets/home.js", import.meta.url), "utf8");

async function runStatus(fetchImpl, timeoutImmediately = false) {
  const nodes = {
    homeSystemStatus: { className: "system-badge pending", textContent: "" },
    homeSystemMeta: { textContent: "" },
    homeGoldTime: { textContent: "" },
  };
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
      sortedMemos: () => [],
      getMemos: () => [],
    },
    addEventListener: () => {},
  };
  const fetch = (url, options) => url === "https://mcz-api.miladcodezone.workers.dev/health"
    ? fetchImpl(url, options)
    : Promise.reject(new Error("not used in status test"));
  const schedule = timeoutImmediately ? (fn) => { fn(); return 1; } : setTimeout;
  vm.runInNewContext(source, { window, document, fetch, AbortController, setTimeout: schedule, clearTimeout, Date });
  ready();
  await new Promise((resolve) => setImmediate(resolve));
  return nodes;
}

test("healthy fresh response shows healthy and age", async () => {
  const n = await runStatus(async () => ({ ok: true, json: async () => ({
    ok: true, hasData: true, dataAgeMinutes: 7,
    sources: { gold: [{ name: "goldprice.ir" }], usd: [{ name: "tgju-usd" }] },
  }) }));
  assert.equal(n.homeSystemStatus.className, "system-badge good");
  assert.equal(n.homeSystemStatus.textContent, "Healthy");
  assert.match(n.homeSystemMeta.textContent, /7 min ago/);
  assert.match(n.homeSystemMeta.textContent, /goldprice\.ir \/ tgju-usd/);
});

test("old snapshot shows data stale", async () => {
  const n = await runStatus(async () => ({ ok: true, json: async () => ({ ok: true, hasData: true, dataAgeMinutes: 61 }) }));
  assert.equal(n.homeSystemStatus.className, "system-badge warn");
  assert.equal(n.homeSystemStatus.textContent, "Data stale");
});

test("invalid health response shows unavailable", async () => {
  const n = await runStatus(async () => ({ ok: true, json: async () => ({ ok: false, hasData: false }) }));
  assert.equal(n.homeSystemStatus.className, "system-badge bad");
  assert.equal(n.homeSystemMeta.textContent, "Service returned no valid data");
});

test("timeout shows unavailable", async () => {
  const n = await runStatus(async (_url, options) => {
    if (options.signal.aborted) throw new Error("timeout");
    return new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(new Error("timeout"))));
  }, true);
  assert.equal(n.homeSystemStatus.className, "system-badge bad");
  assert.equal(n.homeSystemMeta.textContent, "Could not reach market data service");
});

test("network failure shows unavailable", async () => {
  const n = await runStatus(async () => { throw new Error("offline"); });
  assert.equal(n.homeSystemStatus.className, "system-badge bad");
  assert.equal(n.homeSystemMeta.textContent, "Could not reach market data service");
});
