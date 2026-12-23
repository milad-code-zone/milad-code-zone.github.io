import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../assets/weather.js", import.meta.url), "utf8");

const FORECAST = {
  current: { time: "2026-12-23T11:00", temperature_2m: 14.2, apparent_temperature: 13, relative_humidity_2m: 40, is_day: 1, precipitation: 0, weather_code: 1, wind_speed_10m: 8 },
  hourly: { time: ["2026-12-23T11:00"], temperature_2m: [14.2], weather_code: [1], precipitation_probability: [5], is_day: [1] },
  daily: { time: ["2026-12-23"], weather_code: [1], temperature_2m_min: [7], temperature_2m_max: [16], precipitation_probability_max: [10], sunrise: ["2026-12-23T07:02"], sunset: ["2026-12-23T16:44"] },
};
const AIR = { current: { time: "2026-12-23T11:00", us_aqi: 55, pm2_5: 12, pm10: 20 } };

function load(fetchImpl) {
  const window = {};
  const ctx = { window, fetch: fetchImpl, setTimeout, clearTimeout, Date, Number, Math, Promise, Error, isFinite, isNaN };
  vm.runInNewContext(source, ctx);
  return window;
}

function prep(kind) {
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.includes("workers.dev/api/weather")) {
      if (kind === "worker") return { ok: true, json: async () => ({ ok: true, fetchedAt: new Date().toISOString(), stale: false, source: "open-meteo", forecast: FORECAST, air: AIR }) };
      throw new Error("worker down");
    }
    if (u.startsWith("/data/weather.json")) {
      if (kind === "static") return { ok: true, json: async () => ({ fetched_at: new Date().toISOString(), stale: false, forecast: FORECAST, air: AIR }) };
      throw new Error("no static");
    }
    if (u.includes("air-quality-api.open-meteo.com")) return { ok: true, json: async () => AIR };
    if (u.includes("api.open-meteo.com")) return { ok: true, json: async () => FORECAST };
    throw new Error("unexpected url " + u);
  };
  return { win: load(fetchImpl), calls };
}

test("worker-prepared weather serves both forecast and AQI without direct calls", async () => {
  const { win, calls } = prep("worker");
  const [w, a] = await Promise.all([win.getTehranWeather(), win.getTehranAirQuality()]);
  assert.equal(w.success, true);
  assert.equal(w.current.temperature, 14.2);
  assert.equal(w.daily[0].maxTemp, 16);
  assert.equal(a.success, true);
  assert.equal(a.aqi, 55);
  assert.equal(a.category, "Moderate");
  assert.equal(calls.filter((u) => u.includes("workers.dev/api/weather")).length, 1);
  assert.equal(calls.filter((u) => u.includes("api.open-meteo.com")).length, 0);
});

test("static weather snapshot is the fallback when the Worker is unreachable", async () => {
  const { win, calls } = prep("static");
  const w = await win.getTehranWeather();
  assert.equal(w.success, true);
  assert.equal(w.current.temperature, 14.2);
  assert.ok(calls.some((u) => u.startsWith("/data/weather.json")));
  assert.equal(calls.filter((u) => u.includes("api.open-meteo.com")).length, 0);
});

test("direct Open-Meteo still works when no prepared snapshot is reachable", async () => {
  const { win, calls } = prep("none");
  const [w, a] = await Promise.all([win.getTehranWeather(), win.getTehranAirQuality()]);
  assert.equal(w.success, true);
  assert.equal(w.current.weatherCode, 1);
  assert.equal(a.success, true);
  assert.equal(a.aqi, 55);
  assert.ok(calls.some((u) => u.includes("api.open-meteo.com/v1/forecast")));
  assert.ok(calls.some((u) => u.includes("air-quality-api.open-meteo.com")));
});
