// sync-market.mjs - pull the latest market snapshot from the mcz-api Cloudflare Worker
// and rebuild data/gold.json + data/gold-history.json for the static site.
// Runs in GitHub Actions (cloud, no laptop needed). No dependencies; Node 20+.
//
// Source: https://mcz-api.miladcodezone.workers.dev (cron every 15 min, KV-backed history)
// Output schema of data/gold.json stays compatible with the existing gold page and home card.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API = process.env.MCZ_API || "https://mcz-api.miladcodezone.workers.dev";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "data");
const GOLD_FILE = path.join(DATA, "gold.json");
const HIST_FILE = path.join(DATA, "gold-history.json");

const STALE_MIN = 60;
const HISTORY_DAYS = 90;
const DAILY_DAYS = 30;

const isGold = (n) => typeof n === "number" && isFinite(n) && n > 1_000_000 && n < 2_000_000_000;
const isUsd = (n) => typeof n === "number" && isFinite(n) && n > 10_000 && n < 5_000_000;
const isXau = (n) => typeof n === "number" && isFinite(n) && n > 500 && n < 20_000;
const isBtc = (n) => typeof n === "number" && isFinite(n) && n > 100 && n < 1_000_000;
const isEth = (n) => typeof n === "number" && isFinite(n) && n > 10 && n < 100_000;
const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

// Carry the Worker's normalized XAU spot / BTC-ETH sections into the static
// snapshot without ever relabeling stale values as fresh.
function extraSection(sec, ok) {
  if (!sec || !ok) return null;
  const fetchedMs = Date.parse(sec.fetchedAt || "");
  const ageMin = isFinite(fetchedMs) ? (Date.now() - fetchedMs) / 60000 : Infinity;
  return { fetchedAt: sec.fetchedAt || null, stale: sec.stale === true || !(ageMin <= STALE_MIN) };
}

async function readJson(file, fallback) {
  try {
    const txt = await readFile(file, "utf8");
    return JSON.parse(txt.replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

async function fetchJson(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort("timeout"), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "cache-control": "no-cache", "user-agent": "mcz-site-sync/1.0" },
    });
    if (!res.ok) throw new Error("http " + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function tehranDate(iso) {
  // en-CA gives YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

function minuteKey(iso) {
  return new Date(iso).toISOString().slice(0, 16);
}

async function markStaleIfOld() {
  const old = await readJson(GOLD_FILE, null);
  if (!old || !old.source_time) return;
  const age = (Date.now() - Date.parse(old.source_time)) / 60000;
  const stale = age > STALE_MIN;
  if (old.stale !== stale) {
    old.stale = stale;
    old.age_minutes = round(age, 1);
    await writeFile(GOLD_FILE, JSON.stringify(old, null, 2) + "\n", "utf8");
    console.log(`API unavailable: kept previous data, stale=${stale} (age ${round(age, 1)} min)`);
  } else {
    console.log("API unavailable: kept previous data");
  }
}

async function main() {
  let prices, history;
  try {
    [prices, history] = await Promise.all([
      fetchJson(API + "/api/prices"),
      fetchJson(API + "/api/history?days=" + HISTORY_DAYS),
    ]);
  } catch (e) {
    console.log("fetch failed: " + (e && e.message ? e.message : e));
    await markStaleIfOld();
    return;
  }

  const g = prices && prices.gold18 && prices.gold18.toman;
  const u = prices && prices.usd && prices.usd.toman;
  const updatedAt = prices && (prices.updatedAt || prices.ts);
  if (!prices || !prices.ok || !isGold(g) || !isUsd(u) || !updatedAt || !isFinite(Date.parse(updatedAt))) {
    console.log("invalid API payload, keeping previous data");
    await markStaleIfOld();
    return;
  }

  const oldHist = await readJson(HIST_FILE, null);
  const oldGold = await readJson(GOLD_FILE, null);
  const merged = new Map();

  const addPoint = (t, pg, pu) => {
    if (!t || !isFinite(Date.parse(t))) return;
    // Keep only points at or before the snapshot time. API history may contain
    // records whose clocks are ahead of the current prices snapshot.
    if (Date.parse(t) > Date.parse(updatedAt)) return;
    if (!isGold(pg) && !isUsd(pu)) return;
    const key = minuteKey(t);
    const prev = merged.get(key);
    merged.set(key, {
      t: prev && Date.parse(prev.t) <= Date.parse(t) ? t : prev ? prev.t : t,
      g: isGold(pg) ? pg : prev ? prev.g : null,
      u: isUsd(pu) ? pu : prev ? prev.u : null,
    });
  };

  // Older repo history first, then API points (API wins on same minute).
  const seed = (oldHist && Array.isArray(oldHist.points) ? oldHist.points : (oldGold && Array.isArray(oldGold.series) ? oldGold.series : []));
  for (const p of seed) addPoint(p.t, p.g, p.u);
  // Keep older daily closes from the previous gold.json (end of Tehran day).
  if (oldGold && Array.isArray(oldGold.daily)) {
    const today = tehranDate(updatedAt);
    for (const d of oldGold.daily) {
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d.d) && d.d < today) addPoint(d.d + "T23:59:59+03:30", d.g, d.u);
    }
  }
  const apiPoints = history && Array.isArray(history.points) ? history.points : [];
  // Process chronologically so minute collisions resolve to the latest sample.
  for (const p of [...apiPoints].sort((a, b) => Date.parse(a.t) - Date.parse(b.t))) addPoint(p.t, p.g, p.u);
  addPoint(updatedAt, g, u);

  const cutoff = Date.now() - HISTORY_DAYS * 86400000;
  let points = [...merged.values()].filter((p) => Date.parse(p.t) >= cutoff).sort((a, b) => Date.parse(a.t) - Date.parse(b.t));

  // Filter extreme FX jumps only when both sides agree the point is an
  // outlier: it is far from each neighbor and the neighbors agree with each
  // other. This avoids smoothing genuine market moves.
  points = points.filter((p, i, all) => {
    if (i === 0 || i === all.length - 1 || !isUsd(p.u)) return true;
    const before = all[i - 1], after = all[i + 1];
    if (!isUsd(before.u) || !isUsd(after.u)) return true;
    const fromBefore = Math.abs(p.u - before.u) / before.u;
    const toAfter = Math.abs(p.u - after.u) / after.u;
    const neighborsAgree = Math.abs(before.u - after.u) / before.u <= 0.02;
    return !(fromBefore > 0.05 && toAfter > 0.05 && neighborsAgree);
  });

  // Fill gaps where one side is missing, carrying the last known value forward.
  let lastG = null, lastU = null;
  for (const p of points) {
    if (!isGold(p.g) && lastG) p.g = lastG;
    if (!isUsd(p.u) && lastU) p.u = lastU;
    if (isGold(p.g)) lastG = p.g;
    if (isUsd(p.u)) lastU = p.u;
  }
  points = points.filter((p) => isGold(p.g) && isUsd(p.u));
  if (!points.length) {
    console.log("no usable history points");
    return;
  }

  const latest = points[points.length - 1];
  const latestMs = Date.parse(latest.t);
  const prev = points.length > 1 ? points[points.length - 2] : latest;

  // Last 24h readings (at least the last 48 points if sparse).
  let window = points.filter((p) => Date.parse(p.t) >= latestMs - 24 * 3600000);
  if (window.length < 2) window = points.slice(-48);
  const series = window.slice(-400);

  // Daily closes: last reading of each Tehran day, last DAILY_DAYS days.
  const byDay = new Map();
  for (const p of points) {
    const d = tehranDate(p.t);
    const cur = byDay.get(d);
    if (!cur || Date.parse(p.t) >= Date.parse(cur.t)) byDay.set(d, p);
  }
  const days = [...byDay.keys()].sort().slice(-DAILY_DAYS);
  const daily = [];
  let prevClose = null;
  for (const d of days) {
    const p = byDay.get(d);
    const pct = prevClose ? round(((p.g - prevClose) / prevClose) * 100, 2) : null;
    daily.push({ d, g: p.g, u: p.u, pct });
    prevClose = p.g;
  }

  const ageMin = round((Date.now() - Date.parse(updatedAt)) / 60000, 1);
  const stale = (prices.stale === true) || ageMin > STALE_MIN;
  const ch = (cur, old) => ({
    change: Math.round(cur - old),
    pct: old ? round(((cur - old) / old) * 100, 3) : 0,
  });
  const cg = ch(latest.g, prev.g);
  const cu = ch(latest.u, prev.u);
  const xauSec = extraSection(prices.xau, isXau(prices.xau && prices.xau.usdPerOz));
  const cryptoSec = extraSection(prices.crypto, isBtc(prices.crypto && prices.crypto.btcUsd) && isEth(prices.crypto && prices.crypto.ethUsd));

  const out = {
    generated_utc: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    source_time: updatedAt,
    age_minutes: ageMin,
    stale,
    unit: "toman",
    sources: {
      gold: (prices.gold18 && prices.gold18.source) || "goldprice.ir",
      usd: (prices.usd && prices.usd.source) || "tgju",
    },
    gold: { price: latest.g, prev: prev.g, change: cg.change, pct: cg.pct, kalay: 18 },
    usd: { price: latest.u, prev: prev.u, change: cu.change, pct: cu.pct },
    xau: xauSec ? { usd_per_oz: prices.xau.usdPerOz, source: prices.xau.source || "gold-api", fetched_at: xauSec.fetchedAt, stale: xauSec.stale } : null,
    crypto: cryptoSec ? { btc_usd: prices.crypto.btcUsd, eth_usd: prices.crypto.ethUsd, source: prices.crypto.source || "coinbase", fetched_at: cryptoSec.fetchedAt, stale: cryptoSec.stale } : null,
    series,
    daily,
  };

  await mkdir(DATA, { recursive: true });
  const histOut = {
    updated_utc: out.generated_utc,
    source: API,
    count: points.length,
    points,
  };
  await writeFile(HIST_FILE, JSON.stringify(histOut) + "\n", "utf8");
  await writeFile(GOLD_FILE, JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(
    `gold=${latest.g} usd=${latest.u} xau=${xauSec ? prices.xau.usdPerOz + (xauSec.stale ? "(stale)" : "") : "n/a"} btc=${cryptoSec ? prices.crypto.btcUsd + (cryptoSec.stale ? "(stale)" : "") : "n/a"} points=${points.length} series=${series.length} days=${daily.length} age=${ageMin}min stale=${stale}`
  );
}

main().catch(async (e) => {
  console.error("sync failed: " + (e && e.stack ? e.stack : e));
  try { await markStaleIfOld(); } catch {}
  process.exitCode = 1;
});
