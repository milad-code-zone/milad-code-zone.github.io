/* Home page live tiles: today's date, gold snapshot, Tehran weather, latest report, memo preview */
(function () {
  "use strict";
  var M = window.MCZ;
  var cache = { gold: null, wx: null, reports: null };

  function $(id) { return document.getElementById(id); }

  function renderToday() {
    var el = $("todayDate");
    if (!el) return;
    try {
      el.textContent = new Intl.DateTimeFormat(M.locale(), { timeZone: "Asia/Tehran", weekday: "long", day: "numeric", month: "long" }).format(new Date());
    } catch (e) { el.textContent = ""; }
  }

  function extraStale(sec) {
    if (!sec) return true;
    var t = Date.parse(sec.fetched_at || "");
    return sec.stale === true || !isFinite(t) || (Date.now() - t) / 60000 > 60;
  }

  function renderGold() {
    var g = cache.gold;
    if (!g) return;
    $("homeGold").textContent = M.fmt(g.gold.price);
    $("homeUsd").textContent = M.fmt(g.usd.price);
    var xe = $("homeXau"), be = $("homeBtc");
    if (xe) xe.textContent = g.xau && typeof g.xau.usd_per_oz === "number"
      ? "$" + M.fmt(Math.round(g.xau.usd_per_oz)) + (extraStale(g.xau) ? " (" + M.t("کهنه", "stale") + ")" : "")
      : "—";
    if (be) be.textContent = g.crypto && typeof g.crypto.btc_usd === "number"
      ? "$" + M.fmt(Math.round(g.crypto.btc_usd)) + (extraStale(g.crypto) ? " (" + M.t("کهنه", "stale") + ")" : "")
      : "—";
    $("homeGoldDelta").innerHTML = M.deltaChip(g.gold.change, g.gold.pct);
    var vals = (g.series || []).slice(-48).map(function (p) { return p.g; });
    $("homeGoldSpark").innerHTML = M.sparkline(vals);
    $("homeGoldTime").textContent = M.ago(g.source_time);
  }

  function renderWeather() {
    var w = cache.wx;
    if (!w) return;
    if (!w.success) {
      $("homeWxTemp").textContent = "—";
      $("homeWxCond").textContent = M.t("سرویس هوا در دسترس نیست", "Weather service unreachable");
      $("homeWxMeta").textContent = "";
      $("homeWxIcon").innerHTML = "";
      return;
    }
    var c = w.current;
    $("homeWxIcon").innerHTML = M.wxIcon(c.weatherCode, c.isDay);
    $("homeWxTemp").textContent = M.fmt(Math.round(c.temperature)) + "°";
    $("homeWxCond").textContent = M.wxLabel(c.weatherCode);
    $("homeWxMeta").textContent = M.t("احساس " + M.fmt(Math.round(c.feelsLike)) + "°", "Feels " + M.fmt(Math.round(c.feelsLike)) + "°");
  }

  function renderReports() {
    var d = cache.reports;
    if (!d || !d.reports || !d.reports.length) return;
    var rep = d.reports[0];
    var st = rep.stats;
    if (st) {
      $("homeRepMedian").textContent = M.fmt(st.median);
      $("homeRepMeta").textContent = M.t(
        M.fmt(st.n) + " آگهی پاک · میانگین " + M.compactMillion(st.mean) + " تومان",
        M.fmt(st.n) + " clean listings · mean " + M.compactMillion(st.mean) + " Toman"
      );
    } else {
      $("homeRepMedian").textContent = "—";
      $("homeRepMeta").textContent = rep.title || "";
    }
    var dt = new Date(rep.date + "T12:00:00+03:30");
    $("homeRepDate").textContent = M.dateShort(dt);
  }

  function renderMemo() {
    var list = M.sortedMemos(M.getMemos());
    var el = $("homeMemo"), cnt = $("homeMemoCount");
    if (!el) return;
    if (!list.length) {
      el.textContent = M.t("هنوز یادداشتی ثبت نشده. اولین یادداشت را بنویس.", "No memos yet. Write your first one.");
      el.classList.add("empty");
    } else {
      el.textContent = list[0].text;
      el.classList.remove("empty");
    }
    if (cnt) cnt.textContent = list.length ? M.t(M.fmt(list.length) + " یادداشت", M.fmt(list.length) + (list.length === 1 ? " memo" : " memos")) : "";
  }

  function loadSystemStatus() {
    var status = $("homeSystemStatus"), meta = $("homeSystemMeta");
    if (!status || !meta) return;
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 6000);
    fetch("https://mcz-api.miladcodezone.workers.dev/health", { cache: "no-store", signal: controller.signal })
      .then(function (r) { if (!r.ok) throw new Error("health"); return r.json(); })
      .then(function (j) {
        var good = j && j.ok === true && j.hasData === true;
        var fresh = good && j.dataAgeMinutes <= 60;
        status.className = "system-badge " + (fresh ? "good" : good ? "warn" : "bad");
        status.textContent = fresh ? M.t("سالم", "Healthy") : good ? M.t("داده کهنه", "Data stale") : M.t("خطا", "Unavailable");
        var src = j.sources || {};
        var goldSource = src.gold && src.gold[0] && src.gold[0].name;
        var usdSource = src.usd && src.usd[0] && src.usd[0].name;
        var sourceText = goldSource && usdSource ? " · " + goldSource + " / " + usdSource : "";
        meta.textContent = good
          ? M.t("آخرین دریافت داده " + M.fmt(j.dataAgeMinutes) + " دقیقه پیش" + sourceText, "Data collected " + M.fmt(j.dataAgeMinutes) + " min ago" + sourceText)
          : M.t("سرویس پاسخ معتبر نداد", "Service returned no valid data");
      })
      .catch(function () {
        status.className = "system-badge bad";
        status.textContent = M.t("در دسترس نیست", "Unavailable");
        meta.textContent = M.t("اتصال به سرویس داده بازار برقرار نشد", "Could not reach market data service");
      })
      .finally(function () { clearTimeout(timer); });
  }

  function renderAll() {
    renderToday(); renderGold(); renderWeather(); renderReports(); renderMemo();
  }

  function loadGold() {
    var req = window.MCZMarket && typeof window.MCZMarket.load === "function"
      ? window.MCZMarket.load()
      : fetch("/data/gold.json?t=" + Date.now(), { cache: "no-store" })
          .then(function (r) { if (!r.ok) throw new Error("gold"); return r.json(); });
    req
      .then(function (j) { cache.gold = j; renderGold(); })
      .catch(function () { $("homeGoldTime").textContent = M.t("داده در دسترس نیست", "Data unavailable"); });
  }
  function loadWeather() {
    if (typeof window.getTehranWeather !== "function") return;
    window.getTehranWeather().then(function (w) { cache.wx = w; renderWeather(); }).catch(function () {});
  }
  function loadReports() {
    fetch("/financial/reports.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("reports"); return r.json(); })
      .then(function (j) { cache.reports = j; renderReports(); })
      .catch(function () {});
  }

  document.addEventListener("DOMContentLoaded", function () {
    renderAll();
    loadGold(); loadWeather(); loadReports(); loadSystemStatus();
  });
  document.addEventListener("mcz:lang", renderAll);
  document.addEventListener("mcz:memo", renderMemo);
  window.addEventListener("storage", function (e) { if (e.key === "mcz-memo-v1") renderMemo(); });
})();
