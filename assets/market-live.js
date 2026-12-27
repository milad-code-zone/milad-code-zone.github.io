/* Live gold/USD data for the public site.
   Reads the mcz-api Cloudflare Worker directly (its cron collects every 15 min,
   independent of any laptop) and builds the same snapshot shape as
   /data/gold.json, using the published file only as history seed and fallback. */
(function (root) {
  "use strict";

  var API = "https://mcz-api.miladcodezone.workers.dev";
  var STATIC_URL = "/data/gold.json";
  var STALE_MIN = 60;
  var HISTORY_DAYS = 90;
  var DAILY_DAYS = 30;
  var TIMEOUT_MS = 8000;

  var isGold = function (n) { return typeof n === "number" && isFinite(n) && n > 1000000 && n < 2000000000; };
  var isUsd = function (n) { return typeof n === "number" && isFinite(n) && n > 10000 && n < 5000000; };
  var isXau = function (n) { return typeof n === "number" && isFinite(n) && n > 500 && n < 20000; };
  var isBtc = function (n) { return typeof n === "number" && isFinite(n) && n > 100 && n < 1000000; };
  var isEth = function (n) { return typeof n === "number" && isFinite(n) && n > 10 && n < 100000; };
  var round = function (n, d) { return Math.round(n * Math.pow(10, d)) / Math.pow(10, d); };

  function tehranDate(iso) {
    try {
      var parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit"
      }).formatToParts(new Date(iso));
      var y = "", m = "", d = "";
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === "year") y = parts[i].value;
        else if (parts[i].type === "month") m = parts[i].value;
        else if (parts[i].type === "day") d = parts[i].value;
      }
      return y + "-" + m + "-" + d;
    } catch (e) {
      return new Date(iso).toISOString().slice(0, 10);
    }
  }

  function minuteKey(iso) {
    return new Date(iso).toISOString().slice(0, 16);
  }

  function extraSection(sec, ok, nowMs) {
    if (!sec || !ok) return null;
    var fetchedMs = Date.parse(sec.fetchedAt || "");
    var ageMin = isFinite(fetchedMs) ? (nowMs - fetchedMs) / 60000 : Infinity;
    return { fetchedAt: sec.fetchedAt || null, stale: sec.stale === true || !(ageMin <= STALE_MIN) };
  }

  function build(prices, history, seed) {
    var updatedAt = prices && (prices.updatedAt || prices.ts);
    var g = prices && prices.gold18 && prices.gold18.toman;
    var u = prices && prices.usd && prices.usd.toman;
    var updatedMs = Date.parse(updatedAt || "");
    if (!prices || prices.ok !== true || !isGold(g) || !isUsd(u) || !isFinite(updatedMs)) {
      throw new Error("Invalid market payload");
    }

    var merged = new Map();
    var addPoint = function (t, pg, pu) {
      var ms = Date.parse(t || "");
      if (!isFinite(ms) || ms > updatedMs) return;
      if (!isGold(pg) && !isUsd(pu)) return;
      var key = minuteKey(t);
      var prev = merged.get(key);
      merged.set(key, {
        t: prev && Date.parse(prev.t) <= ms ? t : prev ? prev.t : t,
        g: isGold(pg) ? pg : prev ? prev.g : null,
        u: isUsd(pu) ? pu : prev ? prev.u : null
      });
    };

    // Older points from the published snapshot come first; the API wins on collisions.
    var old = seed && typeof seed === "object" ? seed : null;
    var seedPoints = old && Array.isArray(old.series) ? old.series : [];
    for (var i = 0; i < seedPoints.length; i++) addPoint(seedPoints[i].t, seedPoints[i].g, seedPoints[i].u);
    if (old && Array.isArray(old.daily)) {
      var today = tehranDate(updatedAt);
      for (var dIdx = 0; dIdx < old.daily.length; dIdx++) {
        var day = old.daily[dIdx];
        if (day && /^\d{4}-\d{2}-\d{2}$/.test(day.d) && day.d < today) {
          addPoint(day.d + "T23:59:59+03:30", day.g, day.u);
        }
      }
    }
    var apiPoints = history && Array.isArray(history.points) ? history.points : [];
    var sorted = apiPoints.slice().sort(function (a, b) { return Date.parse(a.t) - Date.parse(b.t); });
    for (var pIdx = 0; pIdx < sorted.length; pIdx++) addPoint(sorted[pIdx].t, sorted[pIdx].g, sorted[pIdx].u);
    addPoint(updatedAt, g, u);

    var cutoff = updatedMs - HISTORY_DAYS * 86400000;
    var points = [];
    merged.forEach(function (p) { if (Date.parse(p.t) >= cutoff) points.push(p); });
    points.sort(function (a, b) { return Date.parse(a.t) - Date.parse(b.t); });

    // Drop one-off FX spikes only when both neighboring points agree with each other.
    points = points.filter(function (p, i, all) {
      if (i === 0 || i === all.length - 1 || !isUsd(p.u)) return true;
      var before = all[i - 1], after = all[i + 1];
      if (!isUsd(before.u) || !isUsd(after.u)) return true;
      var fromBefore = Math.abs(p.u - before.u) / before.u;
      var toAfter = Math.abs(p.u - after.u) / after.u;
      var neighborsAgree = Math.abs(before.u - after.u) / before.u <= 0.02;
      return !(fromBefore > 0.05 && toAfter > 0.05 && neighborsAgree);
    });

    // Carry the last known value into a gap when one side is missing.
    var lastG = null, lastU = null;
    for (var f = 0; f < points.length; f++) {
      if (!isGold(points[f].g) && lastG) points[f].g = lastG;
      if (!isUsd(points[f].u) && lastU) points[f].u = lastU;
      if (isGold(points[f].g)) lastG = points[f].g;
      if (isUsd(points[f].u)) lastU = points[f].u;
    }
    points = points.filter(function (p) { return isGold(p.g) && isUsd(p.u); });
    if (!points.length) throw new Error("No usable market history");

    var latest = points[points.length - 1];
    var latestMs = Date.parse(latest.t);
    var prev = points.length > 1 ? points[points.length - 2] : latest;

    var seriesWindow = points.filter(function (p) { return Date.parse(p.t) >= latestMs - 24 * 3600000; });
    if (seriesWindow.length < 2) seriesWindow = points.slice(-48);
    var series = seriesWindow.slice(-400).map(function (p) { return { t: p.t, g: p.g, u: p.u }; });

    var byDay = new Map();
    for (var k = 0; k < points.length; k++) {
      var key = tehranDate(points[k].t);
      var cur = byDay.get(key);
      if (!cur || Date.parse(points[k].t) >= Date.parse(cur.t)) byDay.set(key, points[k]);
    }
    var days = Array.from(byDay.keys()).sort().slice(-DAILY_DAYS);
    var daily = [];
    var prevClose = null;
    for (var j = 0; j < days.length; j++) {
      var pt = byDay.get(days[j]);
      var pct = prevClose ? round(((pt.g - prevClose) / prevClose) * 100, 2) : null;
      daily.push({ d: days[j], g: pt.g, u: pt.u, pct: pct });
      prevClose = pt.g;
    }

    var nowMs = Date.now();
    var ageMin = round((nowMs - updatedMs) / 60000, 1);
    var stale = prices.stale === true || ageMin > STALE_MIN;
    var change = function (cur, oldValue) {
      return {
        change: Math.round(cur - oldValue),
        pct: oldValue ? round(((cur - oldValue) / oldValue) * 100, 3) : 0
      };
    };
    var cg = change(latest.g, prev.g);
    var cu = change(latest.u, prev.u);
    var xauSec = extraSection(prices.xau, isXau(prices.xau && prices.xau.usdPerOz), nowMs);
    var cryptoSec = extraSection(
      prices.crypto,
      isBtc(prices.crypto && prices.crypto.btcUsd) && isEth(prices.crypto && prices.crypto.ethUsd),
      nowMs
    );

    return {
      generated_utc: new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, "Z"),
      source_time: updatedAt,
      age_minutes: ageMin,
      stale: stale,
      unit: "toman",
      sources: {
        gold: (prices.gold18 && prices.gold18.source) || "goldprice.ir",
        usd: (prices.usd && prices.usd.source) || "tgju"
      },
      gold: { price: latest.g, prev: prev.g, change: cg.change, pct: cg.pct, kalay: 18 },
      usd: { price: latest.u, prev: prev.u, change: cu.change, pct: cu.pct },
      xau: xauSec ? { usd_per_oz: prices.xau.usdPerOz, source: prices.xau.source || "gold-api", fetched_at: xauSec.fetchedAt, stale: xauSec.stale } : null,
      crypto: cryptoSec ? { btc_usd: prices.crypto.btcUsd, eth_usd: prices.crypto.ethUsd, source: prices.crypto.source || "coinbase", fetched_at: cryptoSec.fetchedAt, stale: cryptoSec.stale } : null,
      series: series,
      daily: daily
    };
  }

  function fetchJson(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var controller = typeof AbortController === "function" ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        if (controller) { try { controller.abort(); } catch (e) {} }
        reject(new Error("timeout"));
      }, timeoutMs || TIMEOUT_MS);
      var opts = { cache: "no-store" };
      if (controller) opts.signal = controller.signal;
      fetch(url, opts).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      }).then(function (data) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(data);
      }).catch(function (err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  function fetchLive() {
    return Promise.all([
      fetchJson(API + "/api/prices", TIMEOUT_MS),
      fetchJson(API + "/api/history?days=" + HISTORY_DAYS, TIMEOUT_MS).catch(function () { return null; })
    ]).then(function (res) {
      return { prices: res[0], history: res[1] };
    });
  }

  function load() {
    var liveReq = fetchLive().then(function (r) { return r; }, function () { return null; });
    var seedReq = fetchJson(STATIC_URL + "?t=" + Date.now(), 6000).then(
      function (j) { return j && j.gold && j.usd && j.source_time ? j : null; },
      function () { return null; }
    );
    return Promise.all([liveReq, seedReq]).then(function (res) {
      var live = res[0], seed = res[1];
      if (live) {
        try { return build(live.prices, live.history, seed); }
        catch (e) { if (seed) return seed; }
      }
      if (seed) return seed;
      throw new Error("Market data is unavailable");
    });
  }

  root.MCZMarket = {
    api: API,
    staticUrl: STATIC_URL,
    load: load,
    build: build
  };
})(typeof window !== "undefined" ? window : this);
