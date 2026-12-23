// Offline tests for scripts/lib/fetch-retry.mjs and its use by both sync scripts.
// Run: node --test site/scripts/test-fetch-retry.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchJsonWithRetry, isTransientStatus } from "./lib/fetch-retry.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const okRes = (body) => ({ ok: true, status: 200, json: async () => body });
const errRes = (status) => ({ ok: false, status, json: async () => ({}) });
const noSleep = async () => {};

test("retries transient 5xx and 429 then succeeds", async () => {
  const calls = [];
  const delays = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (calls.length === 1) return errRes(503);
    if (calls.length === 2) return errRes(429);
    return okRes({ ok: true });
  };
  const out = await fetchJsonWithRetry("https://x/api", { fetchImpl, attempts: 3, retryDelayMs: 100, sleep: async (ms) => { delays.push(ms); } });
  assert.deepEqual(out, { ok: true });
  assert.equal(calls.length, 3);
  assert.deepEqual(delays, [100, 200]);
});

test("retries network errors and timeouts", async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    if (n === 1) throw new TypeError("fetch failed");
    return okRes({ n });
  };
  const out = await fetchJsonWithRetry("https://x/api", { fetchImpl, attempts: 3, sleep: noSleep });
  assert.deepEqual(out, { n: 2 });
  assert.equal(n, 2);
});

test("does not retry non-transient 4xx", async () => {
  let n = 0;
  const fetchImpl = async () => { n++; return errRes(404); };
  await assert.rejects(() => fetchJsonWithRetry("https://x/api", { fetchImpl, attempts: 3, sleep: noSleep }), /http 404/);
  assert.equal(n, 1);
  assert.equal(isTransientStatus(404), false);
  assert.equal(isTransientStatus(408), false);
  assert.equal(isTransientStatus(429), true);
  assert.equal(isTransientStatus(500), true);
});

test("gives up after the attempt limit and reports the last error", async () => {
  let n = 0;
  const fetchImpl = async () => { n++; return errRes(n === 1 ? 502 : 503); };
  await assert.rejects(() => fetchJsonWithRetry("https://x/api", { fetchImpl, attempts: 3, sleep: noSleep }), /http 503/);
  assert.equal(n, 3);
});

test("first-try success does not sleep", async () => {
  let slept = 0;
  const out = await fetchJsonWithRetry("https://x/api", {
    fetchImpl: async () => okRes({ ok: 1 }),
    sleep: async () => { slept++; },
  });
  assert.deepEqual(out, { ok: 1 });
  assert.equal(slept, 0);
});

test("both sync scripts use the shared bounded retry helper", async () => {
  for (const name of ["sync-market.mjs", "sync-weather.mjs"]) {
    const src = await readFile(path.join(here, name), "utf8");
    assert.match(src, /from "\.\/lib\/fetch-retry\.mjs"/, name + " imports helper");
    assert.match(src, /fetchJsonWithRetry\(/, name + " calls helper");
    assert.doesNotMatch(src, /\/api\/refresh/, name + " must not call refresh");
  }
});
