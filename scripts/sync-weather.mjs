// sync-weather.mjs - pull the prepared Tehran weather snapshot from the mcz-api Worker
// and write static data/weather.json for the site. It only GETs the Worker cache; it
// never calls Open-Meteo or any collector/refresh endpoint.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API = process.env.MCZ_API || "https://mcz-api.miladcodezone.workers.dev";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "data");
const FILE = path.join(DATA, "weather.json");
const STALE_MIN = 120;

const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

async function readJson(file) {
  try {
    return JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

async function fetchJson(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "cache-control": "no-cache", "user-agent": "mcz-site-sync/1.0" } });
    if (!res.ok) throw new Error("http " + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function validWeather(w) {
  return !!(w && w.ok === true && w.forecast && w.forecast.current && typeof w.forecast.current.temperature_2m === "number" && w.forecast.current.time
    && Array.isArray(w.forecast.daily && w.forecast.daily.time) && w.air && w.air.current && w.air.current.us_aqi !== undefined && w.air.current.us_aqi !== null);
}

async function markStaleIfOld() {
  const old = await readJson(FILE, null);
  if (!old || !old.fetched_at) return;
  const age = (Date.now() - Date.parse(old.fetched_at)) / 60000;
  if (age > STALE_MIN && old.stale !== true) {
    old.stale = true;
    old.age_minutes = round(age, 1);
    await writeFile(FILE, JSON.stringify(old) + "\n", "utf8");
  }
  console.log("weather API unavailable: kept previous snapshot");
}

async function main() {
  let w;
  try {
    w = await fetchJson(API + "/api/weather");
  } catch (e) {
    console.log("weather fetch failed: " + (e && e.message ? e.message : e));
    await markStaleIfOld();
    return;
  }
  if (!validWeather(w)) {
    console.log("invalid weather payload, keeping previous snapshot");
    await markStaleIfOld();
    return;
  }
  const ageMin = round((Date.now() - Date.parse(w.fetchedAt)) / 60000, 1);
  const stale = w.stale === true || ageMin > STALE_MIN;
  const out = {
    generated_utc: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    fetched_at: w.fetchedAt,
    age_minutes: ageMin,
    stale,
    source: w.source || "open-meteo",
    forecast: w.forecast,
    air: w.air,
  };
  await mkdir(DATA, { recursive: true });
  await writeFile(FILE, JSON.stringify(out) + "\n", "utf8");
  console.log(`weather fetched=${w.fetchedAt} age=${ageMin}min stale=${stale} temp=${w.forecast.current.temperature_2m} aqi=${w.air.current.us_aqi}`);
}

main().catch(async (e) => {
  console.error("weather sync failed: " + (e && e.stack ? e.stack : e));
  try { await markStaleIfOld(); } catch {}
  process.exitCode = 1;
});
