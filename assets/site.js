/* ==========================================================================
   Milad Code Zone â€” shared site behaviour (v2)
   theme, FA/EN language, icons, formatting, small SVG charts. No dependencies.
   ========================================================================== */
(function () {
  "use strict";

  var root = document.documentElement;
  var LS_LANG = "mcz-lang", LS_THEME = "mcz-theme", LS_MEMO = "mcz-memo-v1";
  var state = {
    lang: localStorage.getItem(LS_LANG) === "en" ? "en" : "fa",
    theme: localStorage.getItem(LS_THEME) === "dark" ? "dark" : "light"
  };

  /* ---------------- theme ---------------- */
  root.setAttribute("data-theme", state.theme);

  function themeIcon() {
    var dark = state.theme === "dark";
    document.querySelectorAll("[data-theme-toggle]").forEach(function (b) {
      b.setAttribute("aria-label", dark ? "Ø­Ø§Ù„Øª Ø±ÙˆØ´Ù†" : "Ø­Ø§Ù„Øª ØªØ§Ø±ÛŒÚ©");
      b.innerHTML = dark
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.2A8.6 8.6 0 1 1 9.8 3.5a6.8 6.8 0 0 0 10.7 10.7Z"/></svg>';
    });
  }
  themeIcon();

  /* ---------------- language ---------------- */
  function applyLang() {
    var en = state.lang === "en";
    root.setAttribute("lang", en ? "en" : "fa");
    root.setAttribute("dir", en ? "ltr" : "rtl");
    document.querySelectorAll("[data-en]").forEach(function (el) {
      if (el.dataset.fa === undefined) el.dataset.fa = el.innerHTML;
      el.innerHTML = en ? el.dataset.en : el.dataset.fa;
    });
    document.querySelectorAll("[data-en-ph]").forEach(function (el) {
      if (el.dataset.faPh === undefined) el.dataset.faPh = el.getAttribute("placeholder") || "";
      el.setAttribute("placeholder", en ? el.dataset.enPh : el.dataset.faPh);
    });
    document.querySelectorAll("[data-en-aria]").forEach(function (el) {
      if (el.dataset.faAria === undefined) el.dataset.faAria = el.getAttribute("aria-label") || "";
      el.setAttribute("aria-label", en ? el.dataset.enAria : el.dataset.faAria);
    });
    document.querySelectorAll(".seg-lang button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.lang === state.lang));
    });
    document.querySelectorAll(".site-clock").forEach(function (c) {
      if (c._mczRefresh) c._mczRefresh();
    });
    document.dispatchEvent(new CustomEvent("mcz:lang", { detail: state.lang }));
  }

  document.addEventListener("click", function (e) {
    var th = e.target.closest("[data-theme-toggle]");
    if (th) {
      state.theme = state.theme === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", state.theme);
      localStorage.setItem(LS_THEME, state.theme);
      themeIcon();
      return;
    }
    var lb = e.target.closest(".seg-lang button");
    if (lb && lb.dataset.lang !== state.lang) {
      state.lang = lb.dataset.lang;
      localStorage.setItem(LS_LANG, state.lang);
      applyLang();
    }
  });

  /* ---------------- formatting ---------------- */
  function locale() { return state.lang === "en" ? "en-US" : "fa-IR"; }
  function t(fa, en) { return state.lang === "en" ? en : fa; }
  function fmt(n, digits) {
    if (n === null || n === undefined || isNaN(n)) return "â€”";
    return new Intl.NumberFormat(locale(), { maximumFractionDigits: digits === undefined ? 0 : digits, minimumFractionDigits: digits === undefined ? 0 : digits }).format(n);
  }
  function compactMillion(n) {
    if (n === null || n === undefined || isNaN(n)) return "â€”";
    return t(fmt(n / 1e6, 2) + " Ù…ÛŒÙ„ÛŒÙˆÙ†", fmt(n / 1e6, 2) + "M");
  }
  function pct(n) {
    if (n === null || n === undefined || isNaN(n)) return "â€”";
    var s = Math.abs(n) < 0.005 ? "0" : Math.abs(n).toFixed(Math.abs(n) < 1 ? 2 : 1);
    return (n > 0 ? "+" : n < 0 ? "âˆ’" : "") + s + "Ùª";
  }
  function jsNum(n) { return state.lang === "en" ? pct(n).replace("Ùª", "%") : pct(n); }
  function dateTime(value) {
    try {
      var d = value instanceof Date ? value : new Date(value);
      return new Intl.DateTimeFormat(locale(), { timeZone: "Asia/Tehran", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
    } catch (e) { return String(value); }
  }
  function clock(value) {
    try {
      var d = value instanceof Date ? value : new Date(value);
      return new Intl.DateTimeFormat(locale(), { timeZone: "Asia/Tehran", hour: "2-digit", minute: "2-digit" }).format(d);
    } catch (e) { return ""; }
  }
  function dayName(value, style) {
    try {
      var d = value instanceof Date ? value : new Date(value);
      return new Intl.DateTimeFormat(locale(), { timeZone: "Asia/Tehran", weekday: style || "short" }).format(d);
    } catch (e) { return ""; }
  }
  function dateShort(value) {
    try {
      var d = value instanceof Date ? value : new Date(value);
      return new Intl.DateTimeFormat(locale(), { timeZone: "Asia/Tehran", month: "short", day: "numeric" }).format(d);
    } catch (e) { return ""; }
  }
  function ago(iso) {
    var ms = Date.now() - new Date(iso).getTime();
    if (isNaN(ms)) return "";
    var m = Math.max(0, Math.round(ms / 60000));
    if (m < 1) return t("Ù‡Ù…ÛŒÙ† Ø­Ø§Ù„Ø§", "just now");
    if (m < 60) return t(fmt(m) + " Ø¯Ù‚ÛŒÙ‚Ù‡ Ù¾ÛŒØ´", fmt(m) + " min ago");
    var h = Math.floor(m / 60);
    if (h < 24) return t(fmt(h) + " Ø³Ø§Ø¹Øª Ù¾ÛŒØ´", fmt(h) + " h ago");
    return t(fmt(Math.floor(h / 24)) + " Ø±ÙˆØ² Ù¾ÛŒØ´", fmt(Math.floor(h / 24)) + " d ago");
  }

  /* ---------------- icons (24Ã—24 stroke) ---------------- */
  var P = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V21h13V9.5"/><path d="M10 21v-5.5h4V21"/>',
    gold: '<circle cx="12" cy="12" r="8.6"/><path d="M9.6 8.6h4.8M9.6 11.6h4.8M12 8.6v7.2"/><path d="M9 15.6h6"/>',
    weather: '<circle cx="8" cy="8.5" r="2.7"/><path d="M8 3.2v1.2M3.4 8.5h1.2M4.7 5.2l.9.9"/><path d="M9.5 19.5h8.2a3.3 3.3 0 0 0 .4-6.6 5 5 0 0 0-9.5-1.3 3.9 3.9 0 0 0 .9 7.9Z"/>',
    reports: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6M20 16v-2"/>',
    memo: '<path d="M5 3.5h10.5L19 7v13.5H5z"/><path d="M15.5 3.5V7H19"/><path d="M8.5 11.5h7M8.5 15h5"/>',
    receipt: '<path d="M6 3h12v18l-2.5-1.6L13 21l-2.5-1.6L8 21l-2-1.6z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    status: '<path d="M12 3 20 6v5c0 5.2-3.5 8.4-8 10-4.5-1.6-8-4.8-8-10V6z"/><path d="m8.5 12 2.2 2.2 4.8-5"/>',
    research: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15.5H6.5A2.5 2.5 0 0 0 4 21z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/><path d="M8.5 7.5h7M8.5 11h5"/>',
    bell: '<path d="M18 8.5a6 6 0 0 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 14.5 18 8.5"/><path d="M10.2 19.5a2 2 0 0 0 3.6 0"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6"/>',
    moon: '<path d="M20.5 14.2A8.6 8.6 0 1 1 9.8 3.5a6.8 6.8 0 0 0 10.7 10.7Z"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.3L20 15.5"/><path d="M20 20v-4.5h-4.5"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    github: '<path d="M9 19c-4.3 1.4-4.3-2.2-6-2.6m12 5.2v-3.3a2.9 2.9 0 0 0-.8-2.2c2.7-.3 5.5-1.3 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6.1 0C6.3 3.6 5.3 3.9 5.3 3.9a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 10.3c0 4.7 2.8 5.7 5.5 6a2.9 2.9 0 0 0-.8 2.2v3.3"/>',
    telegram: '<path d="M21 4.5 2.8 11.4l5.9 2 2.2 6.6 3.2-4.2 4.6 3.4z"/><path d="M8.7 13.4 17.5 7"/>',
    pin: '<path d="M9 4h6l-1 6 3.5 3.5h-11L10 10z"/><path d="M12 13.5V20.5"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.8 7l.8 12.2h8.8L17.2 7"/><path d="M10.2 10.6v5.2M13.8 10.6v5.2"/>',
    download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 19.5h15"/>',
    upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4.5 19.5h15"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    wind: '<path d="M3 8h10.5a2.5 2.5 0 1 0-2.4-3.2"/><path d="M3 12h16a2.5 2.5 0 1 1-2.4 3.2"/><path d="M3 16h7.5a2.2 2.2 0 1 1-2.1 2.8"/>',
    drop: '<path d="M12 3.5s6.2 6.2 6.2 10.6a6.2 6.2 0 0 1-12.4 0C5.8 9.7 12 3.5 12 3.5Z"/>',
    humidity: '<path d="M12 3.5s6.2 6.2 6.2 10.6a6.2 6.2 0 0 1-12.4 0C5.8 9.7 12 3.5 12 3.5Z"/><path d="M9.2 14.6a2.9 2.9 0 0 0 2.6 2.6"/>',
    thermo: '<path d="M10 13.6V5.5a2 2 0 1 1 4 0v8.1a4 4 0 1 1-4 0Z"/><path d="M12 16.5v-7"/>',
    leaf: '<path d="M5 19c0-9 5.5-13 14-13 0 9-4.5 14-13 14"/><path d="M5 19c2.5-4.5 5.5-7 9.5-9"/>',
    chart: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M7.5 15.5 11 11l3 2.5 4.5-6"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.2V12l3.2 2"/>',
    globe: '<circle cx="12" cy="12" r="8.6"/><path d="M3.5 12h17M12 3.4c2.6 2.4 4 5.3 4 8.6s-1.4 6.2-4 8.6c-2.6-2.4-4-5.3-4-8.6s1.4-6.2 4-8.6Z"/>',
    check: '<path d="M5 12.5 10 17.5 19 7"/>'
  };

  /* weather icons, 48Ã—48, drawn with currentColor */
  var W = {
    sun: '<circle cx="24" cy="24" r="8.5" fill="currentColor" opacity=".92"/><g stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M24 6v4M24 38v4M6 24h4M38 24h4M11.3 11.3l2.8 2.8M33.9 33.9l2.8 2.8M36.7 11.3l-2.8 2.8M14.1 33.9l-2.8 2.8"/></g>',
    moon: '<path d="M36.5 29.5A15 15 0 1 1 18.5 11.5a12 12 0 0 0 18 18Z" fill="currentColor" opacity=".92"/>',
    cloud: '<path d="M14 36h20a8 8 0 0 0 1.2-15.9A11.5 11.5 0 0 0 13 17.6 9.3 9.3 0 0 0 14 36Z" fill="currentColor" opacity=".9"/>',
    partly: '<circle cx="17" cy="16" r="6.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M17 4.5v2.5M5.5 16H8M8.2 7.2l1.8 1.8M25.8 7.2 24 9"/></g><path d="M18 39h17a7 7 0 0 0 1-13.9A10 10 0 0 0 17 23a8 8 0 0 0 1 16Z" fill="currentColor" opacity=".85"/>',
    fog: '<path d="M14 28h20a8 8 0 0 0 1.2-15.9A11.5 11.5 0 0 0 13 9.6 9.3 9.3 0 0 0 14 28Z" fill="currentColor" opacity=".85"/><g stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M10 34h28M14 40h22"/></g>',
    drizzle: '<path d="M14 28h20a8 8 0 0 0 1.2-15.9A11.5 11.5 0 0 0 13 9.6 9.3 9.3 0 0 0 14 28Z" fill="currentColor" opacity=".85"/><g stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M17 34v2M24 34v2M31 34v2M20.5 40v2M27.5 40v2"/></g>',
    rain: '<path d="M14 27h20a8 8 0 0 0 1.2-15.9A11.5 11.5 0 0 0 13 8.6 9.3 9.3 0 0 0 14 27Z" fill="currentColor" opacity=".85"/><g stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M17 32l-2 7M25 32l-2 7M33 32l-2 7"/></g>',
    snow: '<path d="M14 27h20a8 8 0 0 0 1.2-15.9A11.5 11.5 0 0 0 13 8.6 9.3 9.3 0 0 0 14 27Z" fill="currentColor" opacity=".85"/><g fill="currentColor"><circle cx="16" cy="34" r="2"/><circle cx="24" cy="37" r="2"/><circle cx="32" cy="34" r="2"/><circle cx="20" cy="42" r="1.7"/><circle cx="28" cy="42" r="1.7"/></g>',
    storm: '<path d="M14 26h20a8 8 0 0 0 1.2-15.9A11.5 11.5 0 0 0 13 7.6 9.3 9.3 0 0 0 14 26Z" fill="currentColor" opacity=".85"/><path d="M25 28l-6 9h5l-2 8 8-11h-5l3-6Z" fill="currentColor"/>'
  };

  function icon(name, cls) {
    return '<svg class="' + (cls || "") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || "") + "</svg>";
  }
  function wxIcon(code, isDay) {
    var k;
    if (code === 0) k = isDay === false ? "moon" : "sun";
    else if (code === 1) k = isDay === false ? "moon" : "sun";
    else if (code === 2) k = "partly";
    else if (code === 3) k = "cloud";
    else if (code === 45 || code === 48) k = "fog";
    else if (code >= 51 && code <= 57) k = "drizzle";
    else if (code >= 61 && code <= 67 || code >= 80 && code <= 82) k = "rain";
    else if (code >= 71 && code <= 77 || code === 85 || code === 86) k = "snow";
    else if (code >= 95) k = "storm";
    else k = "cloud";
    return '<svg viewBox="0 0 48 48" aria-hidden="true">' + W[k] + "</svg>";
  }
  function wxLabel(code) {
    var map = {
      0: ["ØµØ§Ù", "Clear"], 1: ["ØªÙ‚Ø±ÛŒØ¨Ø§Ù‹ ØµØ§Ù", "Mainly clear"], 2: ["Ù†ÛŒÙ…Ù‡â€ŒØ§Ø¨Ø±ÛŒ", "Partly cloudy"], 3: ["Ø§Ø¨Ø±ÛŒ", "Overcast"],
      45: ["Ù…Ù‡", "Fog"], 48: ["Ù…Ù‡ ÛŒØ®â€ŒØ²Ø¯Ù‡", "Rime fog"],
      51: ["Ù†Ù…â€ŒÙ†Ù… Ø¨Ø§Ø±Ø§Ù† Ø³Ø¨Ú©", "Light drizzle"], 53: ["Ù†Ù…â€ŒÙ†Ù… Ø¨Ø§Ø±Ø§Ù†", "Drizzle"], 55: ["Ù†Ù…â€ŒÙ†Ù… Ø¨Ø§Ø±Ø§Ù† Ø´Ø¯ÛŒØ¯", "Dense drizzle"],
      56: ["Ù†Ù…â€ŒÙ†Ù… Ø¨Ø§Ø±Ø§Ù† ÛŒØ®â€ŒØ²Ø¯Ù‡", "Freezing drizzle"], 57: ["Ù†Ù…â€ŒÙ†Ù… Ø¨Ø§Ø±Ø§Ù† ÛŒØ®â€ŒØ²Ø¯Ù‡", "Freezing drizzle"],
      61: ["Ø¨Ø§Ø±Ø§Ù† Ø³Ø¨Ú©", "Light rain"], 63: ["Ø¨Ø§Ø±Ø§Ù†", "Rain"], 65: ["Ø¨Ø§Ø±Ø§Ù† Ø´Ø¯ÛŒØ¯", "Heavy rain"],
      66: ["Ø¨Ø§Ø±Ø§Ù† ÛŒØ®â€ŒØ²Ø¯Ù‡", "Freezing rain"], 67: ["Ø¨Ø§Ø±Ø§Ù† ÛŒØ®â€ŒØ²Ø¯Ù‡", "Freezing rain"],
      71: ["Ø¨Ø±Ù Ø³Ø¨Ú©", "Light snow"], 73: ["Ø¨Ø±Ù", "Snow"], 75: ["Ø¨Ø±Ù Ø´Ø¯ÛŒØ¯", "Heavy snow"], 77: ["Ø¯Ø§Ù†Ù‡â€ŒÙ‡Ø§ÛŒ Ø¨Ø±Ù", "Snow grains"],
      80: ["Ø±Ú¯Ø¨Ø§Ø± Ø³Ø¨Ú©", "Light showers"], 81: ["Ø±Ú¯Ø¨Ø§Ø±", "Showers"], 82: ["Ø±Ú¯Ø¨Ø§Ø± Ø´Ø¯ÛŒØ¯", "Violent showers"],
      85: ["Ø±Ú¯Ø¨Ø§Ø± Ø¨Ø±Ù", "Snow showers"], 86: ["Ø±Ú¯Ø¨Ø§Ø± Ø¨Ø±Ù Ø´Ø¯ÛŒØ¯", "Heavy snow showers"],
      95: ["Ø±Ø¹Ø¯ÙˆØ¨Ø±Ù‚", "Thunderstorm"], 96: ["Ø±Ø¹Ø¯ÙˆØ¨Ø±Ù‚ Ø¨Ø§ ØªÚ¯Ø±Ú¯", "Thunderstorm, hail"], 99: ["Ø±Ø¹Ø¯ÙˆØ¨Ø±Ù‚ Ø¨Ø§ ØªÚ¯Ø±Ú¯", "Thunderstorm, hail"]
    };
    var v = map[code] || ["Ù†Ø§Ù…Ø´Ø®Øµ", "Unknown"];
    return state.lang === "en" ? v[1] : v[0];
  }
  function aqiLabel(v) {
    if (v <= 50) return t("Ù¾Ø§Ú©", "Good");
    if (v <= 100) return t("Ù‚Ø§Ø¨Ù„ Ù‚Ø¨ÙˆÙ„", "Moderate");
    if (v <= 150) return t("Ù†Ø§Ø³Ø§Ù„Ù… Ø¨Ø±Ø§ÛŒ Ú¯Ø±ÙˆÙ‡â€ŒÙ‡Ø§ÛŒ Ø­Ø³Ø§Ø³", "Unhealthy for sensitive groups");
    if (v <= 200) return t("Ù†Ø§Ø³Ø§Ù„Ù…", "Unhealthy");
    if (v <= 300) return t("Ø®ÛŒÙ„ÛŒ Ù†Ø§Ø³Ø§Ù„Ù…", "Very unhealthy");
    return t("Ø®Ø·Ø±Ù†Ø§Ú©", "Hazardous");
  }

  /* ---------------- SVG helpers ---------------- */
  function sparkline(values, opts) {
    opts = opts || {};
    var w = 300, h = 54, pad = 4;
    var vals = values.filter(function (v) { return typeof v === "number" && !isNaN(v); });
    if (vals.length < 2) return "";
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    if (min === max) { min -= 1; max += 1; }
    var pts = vals.map(function (v, i) {
      return [pad + (i / (vals.length - 1)) * (w - pad * 2), h - pad - ((v - min) / (max - min)) * (h - pad * 2)];
    });
    var line = pts.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ");
    var area = line + " L" + pts[pts.length - 1][0].toFixed(1) + " " + h + " L" + pts[0][0].toFixed(1) + " " + h + " Z";
    return '<svg class="spark" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<path class="area" d="' + area + '"/><path class="line" d="' + line + '" vector-effect="non-scaling-stroke"/></svg>';
  }

  function deltaChip(change, pctVal) {
    if (change === null || change === undefined || isNaN(change)) return "";
    var cls = change > 0 ? "up" : change < 0 ? "down" : "flat";
    var arrow = change > 0
      ? '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 10V2M2.5 5.5 6 2l3.5 3.5"/></svg>'
      : change < 0
        ? '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v8M2.5 6.5 6 10l3.5-3.5"/></svg>'
        : "";
    var txt = pctVal === null || pctVal === undefined || isNaN(pctVal) ? pct(change) : jsNum(pctVal);
    return '<span class="delta ' + cls + '">' + arrow + txt + "</span>";
  }

  /* line chart with axes + hover; data = [{x: Date|string|number, y: number, label?}] */
  function LineChart(box, opts) {
    opts = opts || {};
    var data = [], color = opts.color || "var(--t-gold)";
    var valueFmt = opts.valueFmt || function (v) { return fmt(v); };
    var xFmt = opts.xFmt || function (d) { return clock(d); };
    var hoverFmt = opts.hoverFmt || function (d) { return dateTime(d); };
    var tip = document.createElement("div");
    tip.className = "chart-tip";
    box.appendChild(tip);
    var uid = "lc" + Math.random().toString(36).slice(2, 8);

    function draw() {
      if (!data.length) {
        box.innerHTML = "";
        return;
      }
      var W = Math.max(320, box.clientWidth || 640), H = 280;
      var L = 66, R = 16, T = 16, B = 30;
      var vals = data.map(function (d) { return d.y; });
      var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
      if (min === max) { min -= Math.max(1, Math.abs(min) * 0.002); max += Math.max(1, Math.abs(max) * 0.002); }
      var padV = (max - min) * 0.08; min -= padV; max += padV;
      var iw = W - L - R, ih = H - T - B;
      var X = function (i) { return data.length === 1 ? L + iw / 2 : L + (i / (data.length - 1)) * iw; };
      var Y = function (v) { return T + ih - ((v - min) / (max - min)) * ih; };
      var grid = "", i;
      for (i = 0; i <= 4; i++) {
        var gy = T + (ih * i) / 4, gv = max - ((max - min) * i) / 4;
        grid += '<line class="grid-line" x1="' + L + '" y1="' + gy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + gy.toFixed(1) + '"/>' +
          '<text class="axis-text" x="' + (L - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end">' + valueFmt(gv) + "</text>";
      }
      var line = "", area = "";
      for (i = 0; i < data.length; i++) {
        var px = X(i).toFixed(1), py = Y(data[i].y).toFixed(1);
        line += (i ? "L" : "M") + px + " " + py + " ";
      }
      area = line + "L" + X(data.length - 1).toFixed(1) + " " + (T + ih) + " L" + X(0).toFixed(1) + " " + (T + ih) + " Z";
      var ticks = Math.min(4, data.length), xt = "";
      for (i = 0; i < ticks; i++) {
        var idx = Math.round((i * (data.length - 1)) / Math.max(1, ticks - 1));
        xt += '<text class="axis-text" x="' + X(idx).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (i === 0 ? "start" : i === ticks - 1 ? "end" : "middle") + '">' + xFmt(data[idx].x) + "</text>";
      }
      var last = data[data.length - 1];
      var html = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + (opts.aria || "chart") + '">' +
        "<defs><linearGradient id=\"" + uid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + color + '" stop-opacity=".26"/><stop offset="100%" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs>' +
        '<path d="' + area + '" fill="url(#' + uid + ')"/>' +
        '<path class="line" d="' + line + '" style="stroke:' + color + '"/>' +
        grid + xt +
        '<line class="hover-line" x1="0" x2="0" y1="' + T + '" y2="' + (T + ih) + '" style="opacity:0"/>' +
        '<circle class="dot" r="5" cx="' + X(data.length - 1).toFixed(1) + '" cy="' + Y(last.y).toFixed(1) + '" style="stroke:' + color + '"/>' +
        '<circle class="dot hover-dot" r="5" cx="0" cy="0" style="stroke:' + color + ';opacity:0"/>' +
        '<rect class="hit" x="' + L + '" y="' + T + '" width="' + iw + '" height="' + ih + '" fill="transparent"/>' +
        "</svg>";
      box.innerHTML = html;
      box.appendChild(tip);
      var svg = box.querySelector("svg");
      var hl = svg.querySelector(".hover-line"), hd = svg.querySelector(".hover-dot");
      function move(ev) {
        var rect = svg.getBoundingClientRect();
        var sx = ((ev.clientX - rect.left) / rect.width) * W;
        var f = Math.max(0, Math.min(1, (sx - L) / iw));
        var idx = Math.round(f * (data.length - 1));
        var d = data[idx], cx = X(idx), cy = Y(d.y);
        hl.setAttribute("x1", cx); hl.setAttribute("x2", cx); hl.style.opacity = 1;
        hd.setAttribute("cx", cx); hd.setAttribute("cy", cy); hd.style.opacity = 1;
        tip.innerHTML = (opts.tipLabel ? opts.tipLabel(d) : valueFmt(d.y)) + "<small>" + hoverFmt(d.x) + "</small>";
        tip.style.opacity = 1;
        var leftPx = (cx / W) * rect.width;
        tip.style.left = Math.max(60, Math.min(rect.width - 60, leftPx)) + "px";
        tip.style.top = ((cy / H) * rect.height) + "px";
      }
      function leave() {
        hl.style.opacity = 0; hd.style.opacity = 0; tip.style.opacity = 0;
      }
      svg.addEventListener("pointermove", move);
      svg.addEventListener("pointerdown", move);
      svg.addEventListener("pointerleave", leave);
    }

    var ro;
    if (window.ResizeObserver) ro = new ResizeObserver(function () { draw(); });
    return {
      set: function (d) { data = d || []; draw(); if (ro) { ro.disconnect(); ro.observe(box); } },
      redraw: draw
    };
  }

  /* ---------------- memory (Memo app; same-origin pages share localStorage) ---------------- */
  function getMemos() {
    try { var a = JSON.parse(localStorage.getItem(LS_MEMO) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function setMemos(list) {
    localStorage.setItem(LS_MEMO, JSON.stringify(list));
    document.dispatchEvent(new CustomEvent("mcz:memo"));
  }
  function sortedMemos(list) {
    return list.slice().sort(function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.created || 0) - (a.created || 0); });
  }

  /* ---------------- shared navigation + topbar ----------------
     One source of truth for the menu on every page. Each page keeps a small
     static fallback inside <nav data-site-nav> for no-JS clients; this code
     replaces it with grouped menus (desktop) and a full menu panel (mobile). */
  var NAV = [
    { href: "/", icon: "home", fa: "Ø®Ø§Ù†Ù‡", en: "Home" },
    {
      key: "market", icon: "sliders", fa: "Ø¨Ø§Ø²Ø§Ø±", en: "Market",
      items: [
        { href: "/gold/", icon: "gold", tint: "var(--t-gold)", fa: "Ø·Ù„Ø§ Ùˆ Ø¯Ù„Ø§Ø±", en: "Gold & USD", descFa: "Ù‚ÛŒÙ…Øª Ù„Ø­Ø¸Ù‡â€ŒØ§ÛŒ Ùˆ Ù†Ù…ÙˆØ¯Ø§Ø± Ø±ÙˆÙ†Ø¯", descEn: "Live prices and trend charts" },
        { href: "/weather/", icon: "weather", tint: "var(--t-weather)", fa: "Ù‡ÙˆØ§ÛŒ ØªÙ‡Ø±Ø§Ù†", en: "Tehran weather", descFa: "Ø¯Ù…Ø§ÛŒ ÙØ¹Ù„ÛŒØŒ Ù¾ÛŒØ´â€ŒØ¨ÛŒÙ†ÛŒ Ùˆ Ú©ÛŒÙÛŒØª Ù‡ÙˆØ§", descEn: "Current conditions, forecast and air quality" },
        { href: "/financial/", icon: "reports", tint: "var(--t-reports)", fa: "Ú¯Ø²Ø§Ø±Ø´â€ŒÙ‡Ø§ÛŒ Ù…Ø§Ù„ÛŒ", en: "Financial reports", descFa: "ØªØ­Ù„ÛŒÙ„ Ø¨Ø§Ø²Ø§Ø± Ù…Ø³Ú©Ù† Ùˆ Ø§Ù‚ØªØµØ§Ø¯", descEn: "Housing market and economy analysis" }
      ]
    },
    {
      key: "system", icon: "status", fa: "Ø³ÛŒØ³ØªÙ…", en: "System",
      items: [
        { href: "/status/", icon: "status", tint: "var(--ok)", fa: "ÙˆØ¶Ø¹ÛŒØª Ø³ÛŒØ³ØªÙ…", en: "System status", descFa: "Ø³Ù„Ø§Ù…Øª Ø³Ø±ÙˆÛŒØ³â€ŒÙ‡Ø§ Ùˆ ØªØ§Ø²Ú¯ÛŒ Ø¯Ø§Ø¯Ù‡â€ŒÙ‡Ø§", descEn: "Service health and data freshness" },
        { href: "/rahavard/", icon: "globe", tint: "var(--t-research)", fa: "Ø¯Ø±ÙˆØ§Ø²Ù‡ Ø±Ù‡Ø§ÙˆØ±Ø¯", en: "Rahavard gateway", descFa: "Ø¯Ø³ØªØ±Ø³ÛŒ Ø§Ù…Ù† ÙˆÙ‚ØªÛŒ VPN Ù…Ø­Ø¯ÙˆØ¯ Ø§Ø³Øª", descEn: "Secure access when VPN is restricted" }
        { href: "/museai/", icon: "globe", tint: "#7c8cff", fa: "دروازه muse.ai", en: "Muse.ai gateway", descFa: "دسترسی امن به muse.ai از طریق دروازه", descEn: "Secure access to muse.ai through gateway" },
      ]
    },
    {
      key: "tools", icon: "grid", fa: "Ø§Ø¨Ø²Ø§Ø±Ù‡Ø§", en: "Tools",
      items: [
        { href: "/memo/", icon: "memo", tint: "var(--t-memo)", fa: "ÛŒØ§Ø¯Ø¯Ø§Ø´Øªâ€ŒÙ‡Ø§", en: "Notes", descFa: "ÛŒØ§Ø¯Ø¯Ø§Ø´Øª Ø³Ø±ÛŒØ¹ Ùˆ Ø®ØµÙˆØµÛŒ", descEn: "Quick private notes" },
        { href: "/research/", icon: "research", tint: "var(--t-research)", fa: "Ù¾Ú˜ÙˆÙ‡Ø´", en: "Research", descFa: "Ø¢Ø±Ø´ÛŒÙˆ Ø¬Ø³Øªâ€ŒÙˆØ¬ÙˆÙ¾Ø°ÛŒØ± ØªØ­Ù„ÛŒÙ„â€ŒÙ‡Ø§", descEn: "Searchable research archive" },
        { href: "/notify/", icon: "bell", tint: "var(--t-notify)", fa: "ÛŒØ§Ø¯Ø¢ÙˆØ±Ù‡Ø§ÛŒ ØªÙ„Ú¯Ø±Ø§Ù…", en: "Telegram reminders", descFa: "ÛŒØ§Ø¯Ø¢ÙˆØ±ÛŒâ€ŒÙ‡Ø§ÛŒ Ø²Ù…Ø§Ù†â€ŒØ¨Ù†Ø¯ÛŒâ€ŒØ´Ø¯Ù‡", descEn: "Scheduled reminders via Telegram" },
        { href: "/factor/", icon: "receipt", tint: "var(--t-factor)", fa: "ÙØ§Ú©ØªÙˆØ±Ø³Ø§Ø²", en: "Invoice maker", descFa: "Ø³Ø§Ø®Øª ÙØ§Ú©ØªÙˆØ± ÙØ±ÙˆØ´ ÙØ§Ø±Ø³ÛŒ Ø¨Ø§ Ù…Ø¨Ù„Øº Ø¨Ù‡ Ø­Ø±ÙˆÙ", descEn: "Persian invoice generator with amount in words" }
      ]
    }
  ];

  function currentPath() {
    var p = (location.pathname || "/").replace(/\/index\.html$/i, "/");
    if (p.charAt(p.length - 1) !== "/" && p.indexOf(".") === -1) p += "/";
    return p || "/";
  }
  function isActiveHref(href) {
    var p = currentPath();
    if (href === "/") return p === "/";
    return p === href || p.indexOf(href) === 0;
  }
  function escAttr(s) {
    return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function closeGroup(group) {
    if (!group) return;
    group.classList.remove("open");
    delete group.dataset.pinned;
    var tr = group.querySelector(".nav-trigger");
    if (tr) tr.setAttribute("aria-expanded", "false");
  }
  function closeAllGroups(except) {
    document.querySelectorAll(".nav-group.open").forEach(function (g) { if (g !== except) closeGroup(g); });
  }
  function openGroup(group, pinned) {
    if (!group) return;
    closeAllGroups(group);
    group.classList.add("open");
    if (pinned) group.dataset.pinned = "1";
    var tr = group.querySelector(".nav-trigger");
    if (tr) tr.setAttribute("aria-expanded", "true");
  }
  function closeNavPanel() {
    var panel = document.getElementById("siteNavPanel");
    var btn = document.querySelector("[data-nav-toggle]");
    if (panel) panel.hidden = true;
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  function renderSiteNav() {
    var nav = document.querySelector("[data-site-nav]");
    if (!nav) return;
    var bar = nav.closest(".topbar") || document;
    var tools = bar.querySelector(".topbar-tools");

    var html = "";
    NAV.forEach(function (entry) {
      if (entry.href) {
        var active = isActiveHref(entry.href);
        html += '<a class="nav-link' + (active ? " active" : "") + '" href="' + entry.href + '"' + (active ? ' aria-current="page"' : "") + ">" +
          icon(entry.icon, "nav-svg") + '<span data-en="' + escAttr(entry.en) + '">' + entry.fa + "</span></a>";
        return;
      }
      var groupActive = entry.items.some(function (it) { return isActiveHref(it.href); });
      var menuId = "nav-menu-" + entry.key;
      html += '<div class="nav-group' + (groupActive ? " is-active" : "") + '" data-nav-group>' +
        '<button type="button" class="nav-trigger" aria-expanded="false" aria-controls="' + menuId + '">' +
        icon(entry.icon, "nav-svg") + '<span data-en="' + escAttr(entry.en) + '">' + entry.fa + "</span>" + icon("chevron", "nav-caret") + "</button>" +
        '<div class="nav-menu" id="' + menuId + '">' +
        entry.items.map(function (it) {
          var act = isActiveHref(it.href);
          return '<a class="nav-menu-item' + (act ? " active" : "") + '" href="' + it.href + '"' + (act ? ' aria-current="page"' : "") + ' style="--tint:' + it.tint + '">' +
            '<span class="nav-menu-ico">' + icon(it.icon, "nav-svg") + "</span>" +
            '<span class="nav-menu-text"><b data-en="' + escAttr(it.en) + '">' + it.fa + '</b><small data-en="' + escAttr(it.descEn) + '">' + it.descFa + "</small></span></a>";
        }).join("") +
        "</div></div>";
    });
    nav.innerHTML = html;

    // Mobile menu panel (appended once inside the sticky header).
    var panel = bar.querySelector(".nav-panel");
    if (!panel) {
      panel = document.createElement("div");
      panel.className = "nav-panel";
      panel.id = "siteNavPanel";
      panel.hidden = true;
      bar.appendChild(panel);
    }
    var ph = '<div class="container nav-panel-inner">';
    NAV.forEach(function (entry) {
      if (entry.href) {
        var act = isActiveHref(entry.href);
        ph += '<a class="nav-panel-link' + (act ? " active" : "") + '" href="' + entry.href + '"' + (act ? ' aria-current="page"' : "") + ">" +
          icon(entry.icon, "nav-svg") + '<span data-en="' + escAttr(entry.en) + '">' + entry.fa + "</span></a>";
        return;
      }
      ph += '<div class="nav-panel-group"><div class="nav-panel-title">' + icon(entry.icon, "nav-svg") + '<span data-en="' + escAttr(entry.en) + '">' + entry.fa + "</span></div>" +
        '<div class="nav-panel-grid">' +
        entry.items.map(function (it) {
          var a = isActiveHref(it.href);
          return '<a class="nav-panel-item' + (a ? " active" : "") + '" href="' + it.href + '"' + (a ? ' aria-current="page"' : "") + ' style="--tint:' + it.tint + '">' +
            '<span class="nav-menu-ico">' + icon(it.icon, "nav-svg") + '</span><span data-en="' + escAttr(it.en) + '">' + it.fa + "</span></a>";
        }).join("") + "</div></div>";
    });
    ph += "</div>";
    panel.innerHTML = ph;

    // Mobile menu button.
    if (tools && !tools.querySelector("[data-nav-toggle]")) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "iconbtn nav-toggle";
      btn.setAttribute("data-nav-toggle", "");
      btn.setAttribute("aria-controls", "siteNavPanel");
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-label", "Ø¨Ø§Ø² Ú©Ø±Ø¯Ù† Ù…Ù†Ùˆ");
      btn.setAttribute("data-en-aria", "Open menu");
      btn.innerHTML = icon("menu");
      tools.appendChild(btn);
    }

    // Open groups on hover (fine pointers) and via click/keyboard.
    var hoverCapable = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    nav.querySelectorAll("[data-nav-group]").forEach(function (group) {
      var timer = null;
      var trigger = group.querySelector(".nav-trigger");
      group.addEventListener("pointerenter", function () {
        if (!hoverCapable || window.innerWidth <= 900) return;
        clearTimeout(timer);
        if (!group.classList.contains("open")) openGroup(group, false);
      });
      group.addEventListener("pointerleave", function () {
        if (!hoverCapable) return;
        clearTimeout(timer);
        timer = setTimeout(function () {
          if (!group.dataset.pinned && !group.contains(document.activeElement)) closeGroup(group);
        }, 160);
      });
      group.addEventListener("focusout", function (ev) {
        if (!group.contains(ev.relatedTarget)) closeGroup(group);
      });
      if (trigger) {
        trigger.addEventListener("click", function (ev) {
          ev.preventDefault();
          if (group.classList.contains("open")) {
            if (group.dataset.pinned) closeGroup(group);
            else openGroup(group, true);
          } else {
            openGroup(group, true);
          }
        });
        trigger.addEventListener("keydown", function (ev) {
          if (ev.key === "ArrowDown") {
            ev.preventDefault();
            openGroup(group, true);
            var first = group.querySelector(".nav-menu-item");
            if (first) first.focus();
          }
        });
      }
    });
  }

  function initTopbar() {
    var bar = document.querySelector(".topbar");
    if (!bar) return;
    var onScroll = function () { bar.classList.toggle("scrolled", window.scrollY > 6); };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  // One set of delegated handlers for navigation (works after re-renders).
  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("click", function (e) {
      var toggle = e.target.closest && e.target.closest("[data-nav-toggle]");
      if (toggle) {
        var panel = document.getElementById("siteNavPanel");
        if (!panel) return;
        var willOpen = panel.hidden;
        closeAllGroups();
        panel.hidden = !willOpen;
        toggle.setAttribute("aria-expanded", String(willOpen));
        return;
      }
      var trigger = e.target.closest && e.target.closest(".nav-trigger");
      if (trigger) return; // handled by the group listener
      var inGroup = e.target.closest && e.target.closest(".nav-group");
      if (!inGroup) closeAllGroups();
      if (!e.target.closest || !e.target.closest(".topbar")) closeNavPanel();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      var openGroupEl = document.querySelector(".nav-group.open");
      if (openGroupEl) {
        var tr = openGroupEl.querySelector(".nav-trigger");
        closeGroup(openGroupEl);
        if (tr) tr.focus();
        return;
      }
      var panel = document.getElementById("siteNavPanel");
      if (panel && !panel.hidden) {
        closeNavPanel();
        var btn = document.querySelector("[data-nav-toggle]");
        if (btn) btn.focus();
      }
    });
    window.addEventListener("resize", function () {
      if (window.innerWidth > 900) closeNavPanel();
    });
  }

  function initLiveClock() {
    document.querySelectorAll(".topbar-tools").forEach(function (tools) {
      if (tools.querySelector(".site-clock")) return;
      var clock = document.createElement("div");
      clock.className = "site-clock";
      clock.setAttribute("role", "timer");
      clock.setAttribute("aria-label", t("Ø³Ø§Ø¹Øª Ùˆ ØªØ§Ø±ÛŒØ® ØªÙ‡Ø±Ø§Ù†", "Tehran date and time"));
      clock.innerHTML = '<span class="site-clock-live" aria-hidden="true"><i></i><span class="site-clock-city"></span></span>' +
        '<span class="site-clock-main"><time class="site-clock-time"></time><span class="site-clock-date"></span></span>';
      tools.insertBefore(clock, tools.firstChild);
      var city = clock.querySelector(".site-clock-city");
      var time = clock.querySelector(".site-clock-time");
      var dateEl = clock.querySelector(".site-clock-date");
      function update() {
        var date = new Date();
        var en = state.lang === "en";
        var localeId = en ? "en-GB" : "fa-IR-u-ca-persian";
        clock.setAttribute("aria-label", en ? "Tehran date and time" : "Ø³Ø§Ø¹Øª Ùˆ ØªØ§Ø±ÛŒØ® ØªÙ‡Ø±Ø§Ù†");
        city.textContent = en ? "Tehran" : "ØªÙ‡Ø±Ø§Ù†";
        time.textContent = new Intl.DateTimeFormat(localeId, {
          timeZone: "Asia/Tehran",
          hour: "2-digit", minute: "2-digit", second: "2-digit",
          hourCycle: "h23"
        }).format(date);
        time.dateTime = date.toISOString();
        dateEl.textContent = new Intl.DateTimeFormat(localeId, {
          timeZone: "Asia/Tehran",
          weekday: "short", day: "numeric", month: "long", year: "numeric"
        }).format(date);
      }
      clock._mczRefresh = update;
      update();
      window.setInterval(update, 1000);
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    initTopbar();
    renderSiteNav();
    initLiveClock();
    applyLang();
    var y = document.querySelector("[data-year]");
    if (y) y.textContent = new Date().getFullYear();
  });

  window.MCZ = {
    state: state,
    t: t, fmt: fmt, compactMillion: compactMillion, pct: jsNum, dateTime: dateTime, clock: clock, dayName: dayName, dateShort: dateShort, ago: ago,
    icon: icon, wxIcon: wxIcon, wxLabel: wxLabel, aqiLabel: aqiLabel,
    sparkline: sparkline, deltaChip: deltaChip, LineChart: LineChart,
    getMemos: getMemos, setMemos: setMemos, sortedMemos: sortedMemos,
    applyLang: applyLang, locale: locale, nav: NAV
  };
})();

