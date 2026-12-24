// verify-site-publish.mjs - read-only post-publish check for the Pages repo.
// Confirms two things about the commit just pushed:
//   1. GitHub main points at exactly that commit (the push really landed), and
//   2. the latest GitHub Pages build is for that commit and has finished "built".
// It only sends GET requests to api.github.com. It never pushes, triggers or edits anything.
// Token comes from the GITHUB_TOKEN environment variable and is never printed.
//
// Usage: node verify-site-publish.mjs --repo owner/name --expected-commit <40-hex> [--attempts 24] [--interval-ms 5000] [--json]
// Exit code 0 = verified; 1 = not verified.

import { pathToFileURL } from "node:url";

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const COMMIT_RE = /^[0-9a-f]{40}$/;
const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function verifySitePublish({
  repo,
  expectedCommit,
  token,
  fetchImpl = fetch,
  attempts = 24,
  intervalMs = 5000,
  sleep = sleepMs,
} = {}) {
  const fail = (reason, extra = {}) => ({ ok: false, reason, attempts: 0, ...extra });
  if (!REPO_RE.test(String(repo || ""))) return fail("invalid or missing --repo (owner/name)");
  if (!COMMIT_RE.test(String(expectedCommit || ""))) return fail("invalid or missing --expected-commit (40 lowercase hex)");
  if (!token) return fail("GITHUB_TOKEN is missing");
  const tries = Number.isInteger(attempts) && attempts > 0 ? attempts : 1;
  const headers = { Authorization: `Bearer ${token}`, "User-Agent": "hermes", Accept: "application/vnd.github+json" };

  let mainSha = null;
  let buildCommit = null;
  let buildStatus = null;
  let buildUpdatedAt = null;
  let lastError = null;

  for (let i = 1; i <= tries; i++) {
    mainSha = null;
    buildCommit = null;
    buildStatus = null;
    buildUpdatedAt = null;
    lastError = null;

    try {
      const res = await fetchImpl(`https://api.github.com/repos/${repo}/git/ref/heads/main`, { headers });
      if (res.ok) {
        const j = await res.json();
        mainSha = j && j.object && j.object.sha ? String(j.object.sha) : null;
      } else {
        lastError = `main ref HTTP ${res.status}`;
      }
    } catch (e) {
      lastError = `main ref request failed: ${(e && e.message) || e}`;
    }

    try {
      const res = await fetchImpl(`https://api.github.com/repos/${repo}/pages/builds/latest`, { headers });
      if (res.ok) {
        const j = await res.json();
        buildCommit = j && j.commit ? String(j.commit) : null;
        buildStatus = j && j.status ? String(j.status) : null;
        buildUpdatedAt = j && j.updated_at ? String(j.updated_at) : null;
        if (j && j.error && j.error.message) lastError = `Pages build error: ${j.error.message}`;
      } else {
        lastError = `${lastError ? lastError + "; " : ""}latest Pages build HTTP ${res.status}`;
      }
    } catch (e) {
      lastError = `${lastError ? lastError + "; " : ""}Pages build request failed: ${(e && e.message) || e}`;
    }

    const extra = { mainSha, buildCommit, buildStatus, buildUpdatedAt };
    const mainMatches = mainSha === expectedCommit;
    const buildIsForCommit = buildCommit === expectedCommit;

    if (mainMatches && buildIsForCommit && buildStatus === "built") {
      return { ok: true, attempts: i, repo, expectedCommit, lastError: null, ...extra };
    }
    if (mainMatches && buildIsForCommit && buildStatus === "errored") {
      return fail("GitHub Pages build for the expected commit finished errored", { ...extra, attempts: i, lastError });
    }
    if (i < tries) await sleep(intervalMs);
  }

  const reason = mainSha !== expectedCommit
    ? `GitHub main is ${mainSha || "unknown"}, expected ${expectedCommit} (push did not land)`
    : buildCommit !== expectedCommit
      ? `latest Pages build is for ${buildCommit || "unknown"}, expected ${expectedCommit}`
      : `Pages build status is ${buildStatus || "unknown"}, expected built`;
  return fail(reason, { attempts: tries, mainSha, buildCommit, buildStatus, buildUpdatedAt, lastError });
}

function parseArgs(argv) {
  const out = { attempts: 24, intervalMs: 5000, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") out.json = true;
    else if (a === "--repo") out.repo = argv[++i];
    else if (a === "--expected-commit") out.expectedCommit = argv[++i];
    else if (a === "--attempts") out.attempts = Number.parseInt(argv[++i], 10);
    else if (a === "--interval-ms") out.intervalMs = Number.parseInt(argv[++i], 10);
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = await verifySitePublish({
    repo: args.repo,
    expectedCommit: String(args.expectedCommit || "").trim().toLowerCase(),
    token: process.env.GITHUB_TOKEN,
    attempts: args.attempts,
    intervalMs: Number.isFinite(args.intervalMs) && args.intervalMs >= 0 ? args.intervalMs : 5000,
  });
  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(`PAGES PUBLISH VERIFIED: main and latest build (${result.buildStatus} ${result.buildUpdatedAt}) are at ${result.expectedCommit.slice(0, 7)}.`);
  } else {
    console.log(`PAGES PUBLISH NOT VERIFIED: ${result.reason}${result.lastError ? ` (${result.lastError})` : ""}`);
  }
  process.exitCode = result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.log("PAGES PUBLISH NOT VERIFIED: checker crashed: " + String((e && e.message) || e));
    process.exitCode = 1;
  });
}
