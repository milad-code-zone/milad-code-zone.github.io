// Offline tests for scripts/verify-site-publish.mjs (post-publish confirmation).
// Run: node --test site/scripts/test-verify-site-publish.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { verifySitePublish } from "./verify-site-publish.mjs";

const GOOD = "a".repeat(40);
const OLD = "b".repeat(40);
const okRes = (body) => ({ ok: true, status: 200, json: async () => body });
const errRes = (status) => ({ ok: false, status, json: async () => ({}) });

function mockApi(steps) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const step = steps[Math.floor((calls.length - 1) / 2)] || steps[steps.length - 1];
    const which = url.includes("/git/ref/heads/main") ? "ref" : "build";
    return step[which];
  };
  return { calls, fetchImpl };
}
const verified = (main, build) => ({ ref: okRes({ object: { sha: main } }), build: okRes(build) });

test("waits while Pages build is pending, then succeeds", async () => {
  const steps = [
    verified(GOOD, { commit: OLD, status: "built" }),
    verified(GOOD, { commit: GOOD, status: "building" }),
    verified(GOOD, { commit: GOOD, status: "built", updated_at: "2026-12-23T17:30:00Z" }),
  ];
  const { calls, fetchImpl } = mockApi(steps);
  const delays = [];
  const out = await verifySitePublish({
    repo: "milad-code-zone/milad-code-zone.github.io",
    expectedCommit: GOOD,
    token: "t",
    fetchImpl,
    attempts: 5,
    intervalMs: 5000,
    sleep: async (ms) => delays.push(ms),
  });
  assert.equal(out.ok, true);
  assert.equal(out.attempts, 3);
  assert.equal(out.buildStatus, "built");
  assert.equal(calls.length, 6);
  assert.deepEqual(delays, [5000, 5000]);
});

test("fails when the push did not land on GitHub main", async () => {
  const steps = [verified(OLD, { commit: OLD, status: "built" })];
  const { fetchImpl } = mockApi(steps);
  const out = await verifySitePublish({
    repo: "milad-code-zone/milad-code-zone.github.io",
    expectedCommit: GOOD,
    token: "t",
    fetchImpl,
    attempts: 2,
    sleep: async () => {},
  });
  assert.equal(out.ok, false);
  assert.equal(out.mainSha, OLD);
  assert.match(out.reason, /push did not land/);
  assert.equal(out.attempts, 2);
});

test("fails immediately when the Pages build for the commit errored", async () => {
  const steps = [verified(GOOD, { commit: GOOD, status: "errored", error: { message: "Build failed" } })];
  const { calls, fetchImpl } = mockApi(steps);
  const out = await verifySitePublish({
    repo: "milad-code-zone/milad-code-zone.github.io",
    expectedCommit: GOOD,
    token: "t",
    fetchImpl,
    attempts: 6,
    sleep: async () => assert.fail("should not sleep after errored build"),
  });
  assert.equal(out.ok, false);
  assert.equal(out.attempts, 1);
  assert.equal(calls.length, 2);
  assert.match(out.reason, /errored/);
  assert.match(out.lastError, /Build failed/);
});

test("fails when latest Pages build stays on the previous commit", async () => {
  const steps = [verified(GOOD, { commit: OLD, status: "built" })];
  const { fetchImpl } = mockApi(steps);
  const out = await verifySitePublish({
    repo: "milad-code-zone/milad-code-zone.github.io",
    expectedCommit: GOOD,
    token: "t",
    fetchImpl,
    attempts: 2,
    sleep: async () => {},
  });
  assert.equal(out.ok, false);
  assert.equal(out.buildCommit, OLD);
  assert.match(out.reason, /latest Pages build is for/);
});

test("retries transient API errors and clears them on success", async () => {
  const steps = [
    { ref: errRes(502), build: errRes(502) },
    verified(GOOD, { commit: GOOD, status: "built", updated_at: "2026-12-23T17:30:00Z" }),
  ];
  const { fetchImpl } = mockApi(steps);
  const out = await verifySitePublish({
    repo: "milad-code-zone/milad-code-zone.github.io",
    expectedCommit: GOOD,
    token: "t",
    fetchImpl,
    attempts: 3,
    sleep: async () => {},
  });
  assert.equal(out.ok, true);
  assert.equal(out.attempts, 2);
  assert.equal(out.lastError, null);
});

test("rejects bad inputs without calling the API", async () => {
  const fetchImpl = async () => assert.fail("must not call API for invalid input");
  const noSleep = async () => {};
  const base = { repo: "a/b", expectedCommit: GOOD, token: "t", fetchImpl, sleep: noSleep };
  for (const patch of [{ repo: "bad repo" }, { expectedCommit: "xyz" }, { expectedCommit: GOOD.toUpperCase() }, { token: "" }]) {
    const out = await verifySitePublish({ ...base, ...patch });
    assert.equal(out.ok, false);
    assert.equal(out.attempts, 0);
  }
});

test("reports the last build status when the build never finishes", async () => {
  const steps = [verified(GOOD, { commit: GOOD, status: "building" })];
  const { fetchImpl } = mockApi(steps);
  const out = await verifySitePublish({
    repo: "milad-code-zone/milad-code-zone.github.io",
    expectedCommit: GOOD,
    token: "t",
    fetchImpl,
    attempts: 2,
    sleep: async () => {},
  });
  assert.equal(out.ok, false);
  assert.match(out.reason, /status is building/);
});
