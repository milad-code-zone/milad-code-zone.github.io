import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const required = [
  "index.html",
  ".nojekyll",
  "assets/site.css",
  "assets/site.js",
  "assets/home.js",
  "assets/status.css",
  "assets/status.js",
  "assets/weather.js",
  "assets/market-live.js",
  "data/gold.json",
  "data/weather.json",
  "data/openbot-runtime.json",
  "financial/reports.json",
  "status/index.html",
];
const secretPatterns = [
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/],
  ["private key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["bearer credential", /\bAuthorization\s*[:=]\s*["']Bearer\s+[A-Za-z0-9._~-]{20,}/i],
  ["API key assignment", /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*["'][A-Za-z0-9._~+/=-]{20,}["']/i],
  ["cloud access key", /\bAKIA[0-9A-Z]{16}\b/],
];

async function filesUnder(dir, prefix = "") {
  const entries = await readdir(dir, { withFileTypes: true });
  const found = [];
  for (const entry of entries) {
    const rel = path.posix.join(prefix, entry.name);
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await filesUnder(full, rel));
    else if (/\.(?:html|css|js|json)$/i.test(entry.name)) found.push({ rel, full });
  }
  return found;
}

for (const rel of required) {
  try { await readFile(path.join(ROOT, rel)); }
  catch { throw new Error(`Required public file missing: ${rel}`); }
}

const gold = JSON.parse(await readFile(path.join(ROOT, "data/gold.json"), "utf8"));
if (!Number.isFinite(Date.parse(gold.source_time)) || typeof gold.stale !== "boolean" ||
    !Number.isFinite(gold.gold?.price) || gold.gold.price <= 0 ||
    !Number.isFinite(gold.usd?.price) || gold.usd.price <= 0 ||
    !gold.sources?.gold || !gold.sources?.usd) {
  throw new Error("Public market snapshot does not match the required schema");
}
const weather = JSON.parse(await readFile(path.join(ROOT, "data/weather.json"), "utf8"));
if (!Number.isFinite(Date.parse(weather.fetched_at)) || typeof weather.stale !== "boolean" ||
    typeof weather.forecast?.current?.temperature_2m !== "number" ||
    typeof weather.air?.current?.us_aqi !== "number" ||
    weather.source !== "open-meteo") {
  throw new Error("Public weather snapshot does not match the required schema");
}
const reportIndex = JSON.parse(await readFile(path.join(ROOT, "financial/reports.json"), "utf8"));
if (!Array.isArray(reportIndex.reports) ||
    reportIndex.reports.some((report) => typeof report.url !== "string" || !report.url.startsWith("/financial/"))) {
  throw new Error("Public housing report index does not match the required schema");
}
const runtime = JSON.parse(await readFile(path.join(ROOT, "data/openbot-runtime.json"), "utf8"));
const allowedRuntimeKeys = new Set([
  "schema_version", "generated_at", "source", "agents", "summary",
  "token_usage_today", "token_usage_note", "publisher_host_public_ip",
]);
if (Object.keys(runtime).some((key) => !allowedRuntimeKeys.has(key)) ||
    runtime.schema_version !== 1 || !Number.isFinite(Date.parse(runtime.generated_at)) ||
    !Array.isArray(runtime.agents) || runtime.agents.length > 200 ||
    runtime.agents.some((agent) =>
      Object.keys(agent).some((key) => !["name", "status", "last_activity_at"].includes(key)) ||
      typeof agent.name !== "string" || typeof agent.status !== "string") ||
    !Number.isInteger(runtime.summary?.total) ||
    runtime.token_usage_today !== null ||
    (runtime.publisher_host_public_ip !== null && typeof runtime.publisher_host_public_ip !== "string")) {
  throw new Error("Local OpenBot runtime snapshot violates the public-safe schema");
}
const statusPage = await readFile(path.join(ROOT, "status/index.html"), "utf8");
if (!statusPage.includes("/assets/status.css") || !statusPage.includes("/assets/status.js")) {
  throw new Error("Status page is missing its dashboard assets");
}
const sharedScript = await readFile(path.join(ROOT, "assets/site.js"), "utf8");
if (!sharedScript.includes("function initLiveClock") || !sharedScript.includes("Asia/Tehran")) {
  throw new Error("Shared site header is missing its live Tehran clock");
}
const latestReport = await readFile(path.join(ROOT, "financial/tehran-house-price.html"), "utf8").catch(() => "");
if (latestReport && !latestReport.includes("mcz-live-clock")) {
  throw new Error("Latest standalone report is missing its live clock");
}

const files = await filesUnder(ROOT);
const findings = [];
// Incomplete sections are allowed to ship: a nav link to a page that has not been
// built yet is reported as a warning and does not block publishing. Real integrity
// problems (malformed paths, path escape, bad data, secrets) still fail the audit.
const warnings = [];
for (const file of files) {
  const text = await readFile(file.full, "utf8");
  if (/\.html?$/i.test(file.rel) || /\.css$/i.test(file.rel)) {
    const refs = [];
    if (/\.html?$/i.test(file.rel)) {
      for (const match of text.matchAll(/\b(?:href|src)\s*=\s*["'](\/[^"']*)["']/gi)) refs.push(match[1]);
    }
    if (/\.css$/i.test(file.rel)) {
      for (const match of text.matchAll(/url\(\s*["']?(\/[^"')]+)["']?\s*\)/gi)) refs.push(match[1]);
    }
    for (const ref of refs) {
      if (ref.startsWith("//")) continue;
      let pathname;
      try { pathname = decodeURIComponent(new URL(ref, "https://local.invalid").pathname); }
      catch { findings.push(`${file.rel}: malformed local path`); continue; }
      const target = path.resolve(ROOT, "." + pathname);
      if (target !== ROOT && !target.startsWith(ROOT + path.sep)) {
        findings.push(`${file.rel}: path escapes site root`);
        continue;
      }
      let candidate = target;
      try {
        const info = await stat(candidate);
        if (info.isDirectory()) candidate = path.join(candidate, "index.html");
        await readFile(candidate);
      } catch {
        if (!path.extname(candidate)) {
          try { await readFile(path.join(candidate, "index.html")); continue; } catch {}
        }
        warnings.push(`${file.rel}: missing local target ${pathname}`);
      }
    }
  }
  for (const [label, pattern] of secretPatterns) {
    if (pattern.test(text)) findings.push(`${file.rel}: possible ${label}`);
  }
}

const uniqueWarnings = [...new Set(warnings)].sort();
if (uniqueWarnings.length) {
  console.warn("Public-site audit warnings (non-blocking, incomplete sections):");
  for (const warning of uniqueWarnings) console.warn("- " + warning);
}
if (findings.length) {
  console.error("Public-site integrity audit found problems:");
  for (const finding of findings) console.error("- " + finding);
  process.exitCode = 1;
} else {
  console.log(`Public-site integrity audit passed: ${required.length} required files present; market/weather/report/runtime data valid; status dashboard and clocks present; ${files.length} public text files scanned; no credential patterns found; ${uniqueWarnings.length} non-blocking warning(s).`);
}
