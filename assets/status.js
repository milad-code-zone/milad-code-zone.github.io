(function () {
  "use strict";
  var M = window.MCZ;
  var base = location.origin;
  var weatherUrl = "https://api.open-meteo.com/v1/forecast?latitude=35.6944&longitude=51.4215&current=temperature_2m&timezone=Asia%2FTehran";

  function $(id) { return document.getElementById(id); }
  function t(fa, en) { return M.t(fa, en); }
  function setText(id, value) { var el = $(id); if (el) el.textContent = value; }
  function setState(id, state, fa, en) {
    var el = $(id);
    if (!el) return;
    el.textContent = t(fa, en);
    el.className = el.className.replace(/\b(?:up|warn|down|unknown)\b/g, "").trim() + " " + state;
  }
  function fmtTime(value) {
    return value && !isNaN(Date.parse(value)) ? M.dateTime(value) : "—";
  }
  async function getJson(url, timeoutMs) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs || 7000);
    try {
      var response = await fetch(url, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("HTTP " + response.status);
      return await response.json();
    } finally { clearTimeout(timer); }
  }
  function ageMinutes(value) {
    var ms = Date.now() - Date.parse(value);
    return Number.isFinite(ms) ? Math.max(0, ms / 60000) : null;
  }
  function ageText(age) {
    if (age === null) return t("زمان نامشخص", "Age unknown");
    var n = M.fmt(Math.round(age));
    if (age < 1) return t("همین حالا", "just now");
    if (age < 60) return t(n + " دقیقه پیش", n + " min ago");
    return t(M.fmt(Math.floor(age / 60)) + " ساعت پیش", M.fmt(Math.floor(age / 60)) + " h ago");
  }
  function stateFor(ok, age, warnAt, badAt) {
    if (!ok) return "down";
    if (age === null || age > badAt) return "down";
    if (age > warnAt) return "warn";
    return "up";
  }
  function stateWords(state) {
    return state === "up" ? [t("سالم", "Healthy")] :
      state === "warn" ? [t("با تأخیر", "Delayed")] :
      state === "down" ? [t("اختلال", "Issue")] : [t("نامشخص", "Unknown")];
  }
  function pipeline(id, state, fa, en) { setState(id, state, fa, en); }
  function latency(ms, source, valueId, barId, sourceId) {
    var value = Number(ms);
    setText(valueId, Number.isFinite(value) && value >= 0 ? M.fmt(Math.round(value)) : "—");
    var bar = $(barId);
    if (bar) bar.style.width = Number.isFinite(value) && value >= 0 ? Math.max(3, Math.min(100, value / 3000 * 100)) + "%" : "0";
    setText(sourceId, source || "—");
  }
  function viewerBrowser() {
    if (typeof navigator === "undefined") return "UNKNOWN";
    var ua = navigator.userAgent || "";
    if (/Edg\//.test(ua)) return "MICROSOFT EDGE";
    if (/Firefox\//.test(ua)) return "FIREFOX";
    if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) return "CHROME";
    if (/Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return "SAFARI";
    return "OTHER";
  }

  async function refresh() {
    var button = $("statusRefresh");
    if (button) button.disabled = true;
    setText("statusChecked", t("در حال بررسی…", "Checking…"));
    var settled = await Promise.allSettled([
      getJson("https://mcz-api.miladcodezone.workers.dev/health"),
      window.MCZMarket && typeof window.MCZMarket.load === "function"
        ? window.MCZMarket.load()
        : getJson(base + "/data/gold.json"),
      getJson(base + "/financial/reports.json"),
      getJson(weatherUrl),
      getJson(base + "/data/openbot-runtime.json")
    ]);

    var h = settled[0].status === "fulfilled" ? settled[0].value : null;
    var pub = settled[1].status === "fulfilled" ? settled[1].value : null;
    var reports = settled[2].status === "fulfilled" ? settled[2].value : null;
    var wx = settled[3].status === "fulfilled" ? settled[3].value : null;
    var runtime = settled[4].status === "fulfilled" ? settled[4].value : null;

    var workerAge = h ? ageMinutes(h.lastUpdated || h.sources && h.sources.ts) : null;
    var sourceRows = h && h.sources || {};
    function pickSource(list) {
      if (!Array.isArray(list)) return undefined;
      var okRow = list.find(function (row) { return row && row.ok; });
      return okRow || list[0];
    }
    var gs = pickSource(sourceRows.gold);
    var us = pickSource(sourceRows.usd);
    var xs = pickSource(sourceRows.xau);
    var cs = pickSource(sourceRows.crypto);
    var feedOk = [gs, us, xs, cs].every(function (row) { return !!(row && row.ok); });
    var workerState = stateFor(!!(h && h.ok && h.hasData && feedOk), workerAge, 30, 60);
    var words = stateWords(workerState);
    setState("workerDot", workerState, "", "");
    setText("workerState", words[0]);
    setText("workerAge", h ? t("آخرین دریافت: " + ageText(workerAge), "Last collection: " + ageText(workerAge)) : t("پاسخی از Worker دریافت نشد", "Worker did not respond"));
    setText("workerLatency", feedOk ? t("همه منابع سالم", "all sources OK") : t("منبع ناموفق", "source issue"));
    pipeline("marketPipelineState", workerState, words[0], words[0]);
    setText("marketDetail", feedOk ? ((gs.name || "gold") + " · " + (us.name || "USD")) : t("وضعیت منبع قابل دریافت نیست", "Source status unavailable"));
    setText("marketPipelineTime", fmtTime(h && (h.lastUpdated || h.sources && h.sources.ts)));
    latency(gs && gs.ms, gs && gs.name, "goldMs", "goldBar", "goldSource");
    latency(us && us.ms, us && us.name, "usdMs", "usdBar", "usdSource");
    latency(xs && xs.ms, xs && xs.name, "xauMs", "xauBar", "xauSource");
    latency(cs && cs.ms, cs && cs.name, "cryptoMs", "cryptoBar", "cryptoSource");

    var pubAge = pub ? ageMinutes(pub.source_time) : null;
    var snapshotState = stateFor(!!pub, pubAge, 30, 60);
    words = stateWords(snapshotState);
    setState("snapshotDot", snapshotState, "", "");
    setText("snapshotState", words[0]);
    setText("snapshotAge", pub ? t("منبع: " + ageText(pubAge), "Source age: " + ageText(pubAge)) : t("فایل دادهٔ منتشرشده در دسترس نیست", "Published data file unavailable"));
    setText("snapshotSources", pub && pub.sources ? (pub.sources.gold || "—") + " / " + (pub.sources.usd || "—") : "—");
    pipeline("publishPipelineState", snapshotState, words[0], words[0]);
    setText("publishDetail", pub ? t("زمان تولید نسخهٔ عمومی", "Public snapshot generated") : t("نسخهٔ عمومی قابل دریافت نیست", "Public snapshot unavailable"));
    setText("publishPipelineTime", fmtTime(pub && (pub.source_time || pub.generated_utc)));

    var report = reports && Array.isArray(reports.reports) && reports.reports[0];
    var reportDate = report && report.date;
    var housingOk = !!(report && report.url);
    var reportAge = reports && reports.updated ? ageMinutes(reports.updated) : null;
    var housingState = housingOk ? stateFor(true, reportAge, 48 * 60, 7 * 24 * 60) : "down";
    words = stateWords(housingState);
    setState("housingDot", housingState, "", "");
    setText("housingState", housingOk ? t("منتشر شده", "Published") : words[0]);
    setText("housingDate", housingOk ? t("به‌روزرسانی نمایه: " + ageText(reportAge), "Index updated: " + ageText(reportAge)) : t("نمایهٔ گزارش در دسترس نیست", "Report index unavailable"));
    var hlink = $("housingLink");
    if (hlink) { hlink.href = housingOk ? report.url : "/financial/"; hlink.textContent = housingOk ? reportDate : "—"; }
    pipeline("housingPipelineState", housingState, housingOk ? "منتشر شده" : "اختلال", housingOk ? "Published" : "Issue");
    setText("housingDetail", housingOk ? (report.title || "Tehran housing") : t("آخرین خروجی پیدا نشد", "Latest output not found"));
    setText("housingPipelineTime", fmtTime(reports && reports.updated));

    var wxOk = !!(wx && wx.current && wx.current.time);
    var wxState = wxOk ? "up" : "down";
    words = stateWords(wxState);
    setState("weatherDot", wxState, "", "");
    setText("weatherState", words[0]);
    setText("weatherTime", wxOk ? t("پاسخ سرویس دریافت شد", "Service response received") : t("سرویس پاسخ نداد", "Service did not respond"));
    pipeline("weatherPipelineState", wxState, words[0], words[0]);
    setText("weatherDetail", wxOk ? t("آخرین دادهٔ ارائه‌دهنده", "Provider data timestamp") : t("دادهٔ زنده در دسترس نیست", "Live data unavailable"));
    setText("weatherPipelineTime", wxOk ? String(wx.current.time) : "—");

    setText("statusChecked", t("بررسی شد: " + M.clock(new Date()), "Checked: " + M.clock(new Date())));
    setText("viewerBrowser", viewerBrowser());
    var agentRows = $("agentRows");
    var agentSummary = $("agentSummary");
    var agentTime = $("agentSnapshotTime");
    var publisherIp = $("publisherIp");
    var snapshotAge = runtime && runtime.generated_at ? ageMinutes(runtime.generated_at) : null;
    if (runtime && Array.isArray(runtime.agents) && runtime.summary && snapshotAge !== null && snapshotAge <= 36 * 60) {
      if (agentSummary) {
        agentSummary.textContent = t(
          M.fmt(runtime.summary.ready || 0) + " آماده · " + M.fmt(runtime.summary.working || 0) + " فعال",
          M.fmt(runtime.summary.ready || 0) + " ready · " + M.fmt(runtime.summary.working || 0) + " working"
        );
        agentSummary.className = "telemetry-value";
      }
      if (agentTime) agentTime.textContent = t("snapshot: " + ageText(snapshotAge), "snapshot: " + ageText(snapshotAge));
      if (publisherIp) {
        publisherIp.textContent = runtime.publisher_host_public_ip || t("در دسترس نیست", "unavailable");
        publisherIp.className = "telemetry-value " + (runtime.publisher_host_public_ip ? "privacy" : "unavailable");
      }
      if (agentRows) {
        agentRows.replaceChildren();
        runtime.agents.forEach(function (agent) {
          var row = document.createElement("tr");
          var name = document.createElement("td");
          var state = document.createElement("td");
          var last = document.createElement("td");
          name.textContent = String(agent.name || "Agent").slice(0, 80);
          var status = String(agent.status || "unknown");
          state.textContent = status.toUpperCase();
          state.className = "agent-state " + (/^(ready|working)$/.test(status) ? status : "other");
          last.textContent = fmtTime(agent.last_activity_at);
          row.append(name, state, last);
          agentRows.appendChild(row);
        });
        if (!runtime.agents.length) agentRows.innerHTML = '<tr><td colspan="3">—</td></tr>';
      }
    } else {
      if (agentSummary) {
        agentSummary.textContent = t("snapshot ناموجود / کهنه", "snapshot unavailable / stale");
        agentSummary.className = "telemetry-value unavailable";
      }
      if (agentTime) agentTime.textContent = t("فایل محلی تازه‌ای منتشر نشده", "No fresh local snapshot published");
      if (publisherIp) publisherIp.textContent = t("در دسترس نیست", "unavailable");
      if (agentRows) agentRows.innerHTML = '<tr><td colspan="3">—</td></tr>';
    }
    if (button) button.disabled = false;
  }

  document.addEventListener("DOMContentLoaded", refresh);
  document.addEventListener("mcz:lang", refresh);
  var button = $("statusRefresh");
  if (button) button.addEventListener("click", refresh);
  window.StatusDashboard = { refresh: refresh, ageMinutes: ageMinutes, stateFor: stateFor };
})();
