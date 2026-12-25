/**
 * Telegram reminder manager for /notify/.
 * Talks only to the standalone mcz-notify Cloudflare Worker:
 *   POST /api/notify  (Authorization: Bearer <management key>)
 * The management key is checked by the Worker and kept only in this browser's
 * localStorage (when the user ticks "remember"). Reminder texts never live on
 * GitHub Pages; they stay in the Worker KV store.
 */
(function () {
  "use strict";

  var API = "https://mcz-notify.miladcodezone.workers.dev/api/notify";
  var STORE = "mcz-notify-key";
  var TIMEOUT_MS = 15000;
  var TZ_MIN = 210; // Asia/Tehran is UTC+03:30 all year.
  var TYPES = ["once", "daily", "weekly", "monthly", "interval", "jalali_monthly", "jalali_yearly"];
  var REMINDER_CHOICES = [0, 1, 3, 7];
  var FOLLOWUP_INTERVALS = [15, 30, 60, 120, 180, 360, 720, 1440];
  var FOLLOWUP_MAX = 10;
  var FOLLOWUP_LABELS_FA = { 15: "۱۵ دقیقه", 30: "۳۰ دقیقه", 60: "۱ ساعت", 120: "۲ ساعت", 180: "۳ ساعت", 360: "۶ ساعت", 720: "۱۲ ساعت", 1440: "۲۴ ساعت" };
  var FOLLOWUP_LABELS_EN = { 15: "15 min", 30: "30 min", 60: "1 hour", 120: "2 hours", 180: "3 hours", 360: "6 hours", 720: "12 hours", 1440: "24 hours" };
  var JALALI_MONTHS_FA = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
  var JALALI_MONTHS_EN = ["Farvardin", "Ordibehesht", "Khordad", "Tir", "Mordad", "Shahrivar", "Mehr", "Aban", "Azar", "Dey", "Bahman", "Esfand"];
  var JALALI_WEEK_FA = ["ش", "ی", "د", "س", "چ", "پ", "ج"];
  var JALALI_WEEK_EN = ["Sa", "Su", "Mo", "Tu", "We", "Th", "Fr"];
  var WEEK_FA = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"];
  var WEEK_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  var state = {
    key: "",
    items: [],
    telegramConfigured: false,
    now: "",
    editingId: null,
    extraReminders: [],
    loading: false,
    notice: null
  };
  var els = {};

  function M() { return window.MCZ || fallbackMCZ(); }
  function fallbackMCZ() {
    return {
      t: function (fa) { return fa; },
      state: { lang: document.documentElement.lang === "en" ? "en" : "fa" }
    };
  }
  function lang() { return M().state && M().state.lang === "en" ? "en" : "fa"; }
  function t(fa, en) { return lang() === "en" ? en : fa; }
  function $(id) { return document.getElementById(id); }
  function on(el, type, fn) { if (el) el.addEventListener(type, fn); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function faDigits(s) {
    if (lang() !== "fa") return String(s);
    var map = "۰۱۲۳۴۵۶۷۸۹";
    return String(s).replace(/\d/g, function (d) { return map[+d]; });
  }

  /* ---------------- pure helpers (also exported for tests) ---------------- */

  function normalizeDigits(value) {
    return String(value == null ? "" : value)
      .replace(/[۰-۹]/g, function (d) { return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)); })
      .replace(/[٠-٩]/g, function (d) { return String("٠١٢٣٤٥٦٧٨٩".indexOf(d)); });
  }

  /* Jalali (Persian / Solar Hijri) calendar — jalaali-js algorithm (MIT),
     inlined so the site stays dependency-free and matches the Worker exactly. */
  var JALALI_BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  function jDiv(a, b) { return Math.trunc(a / b); }
  function jMod(a, b) { return a - Math.trunc(a / b) * b; }
  function jalCal(jy) {
    var bl = JALALI_BREAKS.length, gy = jy + 621, leapJ = -14, jp = JALALI_BREAKS[0], jm = 0, jump = 0;
    if (jy < jp || jy >= JALALI_BREAKS[bl - 1]) throw new Error("invalid_jalali_year");
    for (var i = 1; i < bl; i += 1) {
      jm = JALALI_BREAKS[i];
      jump = jm - jp;
      if (jy < jm) break;
      leapJ = leapJ + jDiv(jump, 33) * 8 + jDiv(jMod(jump, 33), 4);
      jp = jm;
    }
    var n = jy - jp;
    leapJ = leapJ + jDiv(n, 33) * 8 + jDiv(jMod(n, 33) + 3, 4);
    if (jMod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
    var leapG = jDiv(gy, 4) - jDiv((jDiv(gy, 100) + 1) * 3, 4) - 150;
    var march = 20 + leapJ - leapG;
    if (jump - n < 6) n = n - jump + jDiv(jump + 4, 33) * 33;
    var leap = jMod(jMod(n + 1, 33) - 1, 4);
    if (leap === -1) leap = 4;
    return { leap: leap, gy: gy, march: march };
  }
  function g2d(gy, gm, gd) {
    var d = jDiv((gy + jDiv(gm - 8, 6) + 100100) * 1461, 4) +
      jDiv(153 * jMod(gm + 9, 12) + 2, 5) + gd - 34840408;
    d = d - jDiv(jDiv(gy + 100100 + jDiv(gm - 8, 6), 100) * 3, 4) + 752;
    return d;
  }
  function d2g(jdn) {
    var j = 4 * jdn + 139361631;
    j = j + jDiv(jDiv(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
    var i = jDiv(jMod(j, 1461), 4) * 5 + 308;
    var gd = jDiv(jMod(i, 153), 5) + 1;
    var gm = jMod(jDiv(i, 153), 12) + 1;
    var gy = jDiv(j, 1461) - 100100 + jDiv(8 - gm, 6);
    return { gy: gy, gm: gm, gd: gd };
  }
  function j2d(jy, jm, jd) {
    var r = jalCal(jy);
    return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - jDiv(jm, 7) * (jm - 7) + jd - 1;
  }
  function d2j(jdn) {
    var gy = d2g(jdn).gy, jy = gy - 621, r = jalCal(jy);
    var jdn1f = g2d(gy, 3, r.march), k = jdn - jdn1f;
    if (k >= 0) {
      if (k <= 185) return { jy: jy, jm: 1 + jDiv(k, 31), jd: jMod(k, 31) + 1 };
      k -= 186;
    } else {
      jy -= 1;
      k += 179;
      if (r.leap === 1) k += 1;
    }
    return { jy: jy, jm: 7 + jDiv(k, 30), jd: jMod(k, 30) + 1 };
  }
  function jalaliMonthLength(jy, jm) {
    if (jm <= 6) return 31;
    if (jm <= 11) return 30;
    return jalCal(jy).leap === 0 ? 30 : 29;
  }
  function toJalali(gy, gm, gd) { return d2j(g2d(gy, gm, gd)); }
  function toGregorian(jy, jm, jd) {
    var g = d2g(j2d(jy, jm, jd));
    return { gy: g.gy, gm: g.gm, gd: g.gd };
  }
  function formatJalali(jy, jm, jd) {
    return String(jy).padStart(4, "0") + "/" + pad(jm) + "/" + pad(jd);
  }
  function formatJalaliFa(jy, jm, jd) { return faDigits(formatJalali(jy, jm, jd)); }
  function parseJalaliDate(value) {
    var m = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/.exec(normalizeDigits(value).trim());
    if (!m) return null;
    var jy = +m[1], jm = +m[2], jd = +m[3];
    if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12) return null;
    if (jd < 1 || jd > jalaliMonthLength(jy, jm)) return null;
    var g = toGregorian(jy, jm, jd);
    return { jy: jy, jm: jm, jd: jd, gy: g.gy, gm: g.gm, gd: g.gd, canonical: formatJalali(jy, jm, jd) };
  }
  // Parses the "Jalali date" field: Jalali (1405/10/10) or Gregorian (2026-12-31).
  function parseDateInput(value) {
    var raw = normalizeDigits(value).trim();
    // Jalali first: Jalali years are 1300–1500, Gregorian input is 2020–2100.
    var j = parseJalaliDate(raw);
    if (j) return j;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw) && validYmd(raw)) {
      var g = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
      var jg = toJalali(+g[1], +g[2], +g[3]);
      return { jy: jg.jy, jm: jg.jm, jd: jg.jd, gy: +g[1], gm: +g[2], gd: +g[3], canonical: formatJalali(jg.jy, jg.jm, jg.jd) };
    }
    return null;
  }
  function jalaliOfYmd(ymd) {
    if (!validYmd(ymd)) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
    return toJalali(+m[1], +m[2], +m[3]);
  }
  function jalaliLabelOfYmd(ymd) {
    var j = jalaliOfYmd(ymd);
    return j ? formatJalali(j.jy, j.jm, j.jd) : "";
  }
  function ymdOfJalali(jy, jm, jd) {
    var g = toGregorian(jy, jm, jd);
    return g.gy + "-" + pad(g.gm) + "-" + pad(g.gd);
  }

  function formatTehran(iso) {
    if (!iso) return "";
    var ms = Date.parse(iso);
    if (!isFinite(ms)) return "";
    var dt = new Date(ms + TZ_MIN * 60000);
    return dt.getUTCFullYear() + "-" + pad(dt.getUTCMonth() + 1) + "-" + pad(dt.getUTCDate()) +
      " " + pad(dt.getUTCHours()) + ":" + pad(dt.getUTCMinutes());
  }

  function tehranToday(nowMs) {
    var dt = new Date((nowMs == null ? Date.now() : nowMs) + TZ_MIN * 60000);
    return dt.getUTCFullYear() + "-" + pad(dt.getUTCMonth() + 1) + "-" + pad(dt.getUTCDate());
  }

  function validYmd(value) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }

  function addDaysYmd(ymd, delta) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ""));
    if (!m || !validYmd(ymd)) return "";
    var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + delta));
    return dt.getUTCFullYear() + "-" + pad(dt.getUTCMonth() + 1) + "-" + pad(dt.getUTCDate());
  }

  function weekdayName(dow) {
    var i = ((Number(dow) % 7) + 7) % 7;
    return lang() === "en" ? WEEK_EN[i] : WEEK_FA[i];
  }

  function reminderList(reminders) {
    var list = Array.isArray(reminders) ? reminders.slice() : [];
    return list.map(function (n) {
      if (n === 0) return t("همان روز", "same day");
      return lang() === "en" ? n + (n === 1 ? " day before" : " days before") : faDigits(n) + " روز قبل";
    }).join(lang() === "en" ? ", " : "، ");
  }

  function scheduleText(item) {
    if (!item) return "";
    var en = lang() === "en";
    var time = item.time || "";
    if (item.type === "once") {
      var rem = reminderList(item.reminders);
      var jl = item.dateJalali || jalaliLabelOfYmd(item.date);
      var datePart = (item.date || "") + (jl ? " (" + faDigits(jl) + ")" : "");
      return t("یک‌بار", "One time") + " · " + datePart + " · " + time +
        (rem ? " · " + t("یادآوری: ", "Reminders: ") + rem : "");
    }
    if (item.type === "daily") return t("هر روز", "Every day") + " · " + time;
    if (item.type === "weekly") {
      var days = (Array.isArray(item.days) ? item.days : []).map(weekdayName);
      return t("هفتگی", "Weekly") + " · " + days.join(en ? ", " : "، ") + " · " + time;
    }
    if (item.type === "monthly") {
      return t("ماهانه", "Monthly") + " · " + faDigits(item.day) + " " + t("ماه", "of month") + " · " + time;
    }
    if (item.type === "jalali_monthly") {
      return t("ماهانه شمسی", "Monthly (Jalali)") + " · " +
        (en ? "day " + faDigits(item.jday) + " of each month" : "روز " + faDigits(item.jday) + " هر ماه") +
        " · " + time;
    }
    if (item.type === "jalali_yearly") {
      var mi = Math.min(12, Math.max(1, Number(item.jm) || 1)) - 1;
      var monthName = en ? JALALI_MONTHS_EN[mi] : JALALI_MONTHS_FA[mi];
      return t("سالانه شمسی", "Yearly (Jalali)") + " · " + faDigits(item.jd) + " " + monthName + " · " + time;
    }
    if (item.type === "interval") {
      return t("هر ", "Every ") + faDigits(item.everyDays) + t(" روز", " days") +
        " · " + t("شروع ", "from ") + (item.startDate || "") + " · " + time;
    }
    return time;
  }

  function followUpOf(item) {
    var f = item && item.followUp;
    if (!f || typeof f !== "object" || f.enabled !== true) return null;
    var interval = Number(f.intervalMinutes);
    if (FOLLOWUP_INTERVALS.indexOf(interval) < 0) interval = 60;
    var max = Number(f.maxCount);
    if (!Number.isInteger(max) || max < 1 || max > FOLLOWUP_MAX) max = 3;
    return { intervalMinutes: interval, maxCount: max };
  }

  function followUpText(item) {
    var f = followUpOf(item);
    if (!f) return "";
    if (lang() === "en") {
      return "🔔 Follow-up every " + (FOLLOWUP_LABELS_EN[f.intervalMinutes] || f.intervalMinutes + " min") +
        " · up to " + f.maxCount + (f.maxCount === 1 ? " time" : " times");
    }
    return "🔔 پیگیری هر " + (FOLLOWUP_LABELS_FA[f.intervalMinutes] || faDigits(f.intervalMinutes) + " دقیقه") +
      " تا " + faDigits(f.maxCount) + " بار";
  }

  // Turn raw form values into an API item, or return a validation error code.
  function buildPayloadFromValues(v) {
    v = v || {};
    var title = String(v.title == null ? "" : v.title).trim();
    if (!title) return { ok: false, error: "title_required" };
    var type = String(v.type || "");
    if (TYPES.indexOf(type) < 0) return { ok: false, error: "invalid_type" };
    var item = {
      title: title,
      body: String(v.body == null ? "" : v.body).trim(),
      type: type,
      time: String(v.time || ""),
      enabled: v.enabled !== false
    };
    if (type === "once") {
      var jdText = v.dateJalali == null ? "" : String(v.dateJalali).trim();
      var jp = jdText ? parseDateInput(jdText) : null;
      var rem = (Array.isArray(v.reminders) ? v.reminders : []).map(Number).filter(function (n) {
        return REMINDER_CHOICES.indexOf(n) >= 0;
      });
      if (jdText) {
        if (!jp) return { ok: false, error: "invalid_date" };
        item.date = ymdOfJalali(jp.jy, jp.jm, jp.jd);
        item.dateJalali = jp.canonical;
      } else {
        if (!validYmd(v.date)) return { ok: false, error: "invalid_date" };
        item.date = String(v.date);
      }
      item.reminders = rem.length ? rem : [0];
    } else if (type === "weekly") {
      var days = (Array.isArray(v.days) ? v.days : []).map(Number).filter(function (n) {
        return Number.isInteger(n) && n >= 0 && n <= 6;
      });
      if (!days.length) return { ok: false, error: "invalid_days" };
      item.days = days;
    } else if (type === "monthly") {
      var day = Number(v.day);
      if (!Number.isInteger(day) || day < 1 || day > 31) return { ok: false, error: "invalid_month_day" };
      item.day = day;
    } else if (type === "jalali_monthly") {
      var jday = Number(v.jday);
      if (!Number.isInteger(jday) || jday < 1 || jday > 31) return { ok: false, error: "invalid_jalali_day" };
      item.jday = jday;
    } else if (type === "jalali_yearly") {
      var jm = Number(v.jm);
      if (!Number.isInteger(jm) || jm < 1 || jm > 12) return { ok: false, error: "invalid_jalali_month" };
      var jyDay = Number(v.jd);
      var maxJyDay = jm <= 6 ? 31 : 30;
      if (!Number.isInteger(jyDay) || jyDay < 1 || jyDay > maxJyDay) return { ok: false, error: "invalid_jalali_day" };
      item.jm = jm;
      item.jd = jyDay;
    } else if (type === "interval") {
      var every = Number(v.everyDays);
      if (!Number.isInteger(every) || every < 1 || every > 365) return { ok: false, error: "invalid_interval" };
      if (!validYmd(v.startDate)) return { ok: false, error: "invalid_start_date" };
      item.everyDays = every;
      item.startDate = String(v.startDate);
    }
    // Follow-up is opt-in. `false` is sent explicitly so editing can turn it off.
    if (v.followUpEnabled === true) {
      var fi = Number(v.followUpInterval);
      if (FOLLOWUP_INTERVALS.indexOf(fi) < 0) return { ok: false, error: "invalid_followup_interval" };
      var fm = Number(v.followUpMax);
      if (!Number.isInteger(fm) || fm < 1 || fm > FOLLOWUP_MAX) return { ok: false, error: "invalid_followup_max" };
      item.followUp = { enabled: true, intervalMinutes: fi, maxCount: fm };
    } else if (v.followUpEnabled === false) {
      item.followUp = { enabled: false };
    }
    return { ok: true, item: item };
  }

  var ERROR_TEXT = {
    title_required: ["عنوان را وارد کن.", "Enter a title."],
    invalid_type: ["نوع زمان‌بندی معتبر نیست.", "Choose a valid schedule type."],
    invalid_time: ["ساعت باید یکی از بازه‌های ۱۵ دقیقه‌ای باشد.", "Pick a 15-minute time slot."],
    invalid_date: ["تاریخ معتبر نیست.", "Enter a valid date."],
    schedule_in_past: ["این زمان گذشته است؛ تاریخ یا ساعت بعدی را انتخاب کن.", "That time has already passed; pick a future date or time."],
    invalid_days: ["حداقل یک روز هفته را انتخاب کن.", "Pick at least one day of the week."],
    invalid_month_day: ["روز ماه باید بین ۱ تا ۳۱ باشد.", "Day of month must be between 1 and 31."],
    invalid_interval: ["تعداد روزها باید بین ۱ تا ۳۶۵ باشد.", "Number of days must be between 1 and 365."],
    invalid_start_date: ["تاریخ شروع معتبر نیست.", "Enter a valid start date."],
    invalid_jalali_day: ["روز ماه شمسی باید بین ۱ تا ۳۱ (برای نیمهٔ دوم سال تا ۳۰) باشد.", "Day of the Jalali month must be 1–31 (1–30 in the second half of the year)."],
    invalid_jalali_month: ["ماه شمسی باید بین ۱ تا ۱۲ باشد.", "Jalali month must be between 1 and 12."],
    invalid_followup_interval: ["فاصلهٔ پیگیری معتبر نیست.", "Choose a valid follow-up interval."],
    invalid_followup_max: ["تعداد پیگیری باید بین ۱ تا ۱۰ باشد.", "Follow-up count must be between 1 and 10."],
    limit_reached: ["حداکثر ۱۰۰ یادآوری مجاز است.", "You can keep at most 100 reminders."],
    not_found: ["این یادآوری پیدا نشد؛ فهرست را به‌روزرسانی کن.", "Reminder not found; refresh the list."],
    unauthorized: ["کلید مدیریت درست نیست.", "The management key is not correct."],
    notify_not_configured: ["کلید مدیریت هنوز روی Worker تنظیم نشده است.", "The management key is not configured on the Worker yet."],
    telegram_not_configured: ["ربات تلگرام روی Worker تنظیم نشده است.", "The Telegram bot is not configured on the Worker."],
    telegram_send_failed: ["ارسال پیام آزمایشی ناموفق بود؛ تنظیمات ربات تلگرام در Worker را بررسی کن.", "The test message failed; check the Telegram bot settings on the Worker."],
    bad_json: ["درخواست نامعتبر بود.", "The request was invalid."],
    network: ["ارتباط با Worker برقرار نشد؛ اتصال را بررسی کن.", "Could not reach the Worker; check your connection."],
    timeout: ["پاسخی از Worker نرسید؛ دوباره تلاش کن.", "The Worker did not answer in time; try again."],
    unknown: ["خطایی رخ داد؛ دوباره تلاش کن.", "Something went wrong; try again."]
  };
  function errorText(code) {
    var e = ERROR_TEXT[code] || ERROR_TEXT.unknown;
    return t(e[0], e[1]);
  }

  /* ---------------- API ---------------- */

  function post(body, key) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    var headers = { "content-type": "application/json" };
    if (key) headers.authorization = "Bearer " + key;
    return fetch(API, {
      method: "POST",
      headers: headers,
      body: JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        return { status: res.status, data: data || {} };
      });
    }).catch(function (err) {
      var aborted = err && (err.name === "AbortError" || err.message === "aborted");
      return { status: 0, data: { ok: false, error: aborted ? "timeout" : "network" } };
    }).then(function (out) {
      if (timer) clearTimeout(timer);
      return out;
    });
  }

  function handleUnauthorized() {
    state.key = "";
    try { localStorage.removeItem(STORE); } catch (e) { /* ignore */ }
    state.items = [];
    showLocked(errorText("unauthorized"));
  }

  function showLocked(message) {
    if (els.gate) els.gate.hidden = false;
    if (els.app) els.app.hidden = true;
    if (els.gateStatus) els.gateStatus.textContent = message || "";
    setChip(els.countChip, "", t("قفل است", "Locked"));
  }

  function callApi(body, opts) {
    opts = opts || {};
    return post(body, state.key).then(function (out) {
      var data = out.data || {};
      if (out.status === 401 || data.error === "unauthorized") {
        handleUnauthorized();
        return null;
      }
      if (!data.ok) {
        if (!opts.quiet) showNotice("error", errorText(data.error || "unknown"));
        return { error: data.error || "unknown", failed: true };
      }
      if (Array.isArray(data.items)) state.items = data.items;
      if (typeof data.telegramConfigured === "boolean") state.telegramConfigured = data.telegramConfigured;
      if (data.now) state.now = data.now;
      return data;
    });
  }

  function loadList(opts) {
    opts = opts || {};
    state.loading = true;
    renderBusy();
    return callApi({ action: "list" }, opts).then(function (data) {
      state.loading = false;
      if (data && !data.failed) {
        if (els.gate) els.gate.hidden = true;
        if (els.app) els.app.hidden = false;
        if (els.unlockBtn) els.unlockBtn.disabled = false;
        if (els.gateStatus) els.gateStatus.textContent = "";
        if (els.keyInput) els.keyInput.value = "";
        renderAll();
      } else {
        renderBusy();
      }
      return data;
    });
  }

  /* ---------------- rendering ---------------- */

  function setChip(el, cls, text) {
    if (!el) return;
    el.className = "chip" + (cls ? " " + cls : "");
    el.textContent = text;
  }

  function showNotice(kind, text) {
    state.notice = { kind: kind, text: text };
    if (!els.message) return;
    els.message.hidden = !text;
    els.message.className = "notify-msg " + (kind === "error" ? "is-error" : "is-ok");
    els.message.textContent = text || "";
  }

  function renderNotice() {
    if (!els.message) return;
    if (!state.notice) { els.message.hidden = true; return; }
    els.message.hidden = false;
    els.message.className = "notify-msg " + (state.notice.kind === "error" ? "is-error" : "is-ok");
    els.message.textContent = state.notice.text;
  }

  function renderBusy() {
    if (els.saveBtn) els.saveBtn.disabled = !!state.loading;
  }

  function iconSvg(kind) {
    if (kind === "edit") return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>';
    if (kind === "trash") return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9L17.5 7"/><path d="M10 11v5M14 11v5"/></svg>';
    if (kind === "send") return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m21 3-9.5 9.5"/><path d="M21 3 14.5 21l-3-7.5L4 10.5z"/></svg>';
    if (kind === "power") return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/></svg>';
    return "";
  }

  function button(cls, labelFa, labelEn, icon) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-sm " + cls;
    if (icon) b.innerHTML = iconSvg(icon);
    var s = document.createElement("span");
    s.textContent = t(labelFa, labelEn);
    b.appendChild(s);
    return b;
  }

  function renderList() {
    if (!els.list) return;
    while (els.list.firstChild) els.list.removeChild(els.list.firstChild);
    var items = state.items || [];
    if (els.empty) els.empty.hidden = items.length > 0;
    items.forEach(function (item) {
      var card = document.createElement("article");
      card.className = "card notify-item" + (item.enabled === false ? " is-off" : "");
      card.setAttribute("data-id", item.id);

      var head = document.createElement("div");
      head.className = "notify-item-head";
      var titleWrap = document.createElement("div");
      titleWrap.className = "notify-item-title-wrap";
      var h3 = document.createElement("h3");
      h3.className = "notify-item-title";
      h3.textContent = item.title;
      var badge = document.createElement("span");
      badge.className = "notify-badge " + (item.enabled === false ? "is-off" : "is-on");
      badge.textContent = item.enabled === false ? t("خاموش", "Off") : t("فعال", "On");
      titleWrap.appendChild(h3);
      titleWrap.appendChild(badge);
      head.appendChild(titleWrap);
      card.appendChild(head);

      if (item.body) {
        var body = document.createElement("p");
        body.className = "notify-item-body";
        body.textContent = item.body;
        card.appendChild(body);
      }

      var meta = document.createElement("div");
      meta.className = "notify-item-meta";
      var sched = document.createElement("span");
      sched.className = "notify-item-schedule";
      sched.textContent = scheduleText(item);
      meta.appendChild(sched);
      card.appendChild(meta);

      if (followUpOf(item)) {
        var fuRow = document.createElement("div");
        fuRow.className = "notify-item-fu";
        var fuText = document.createElement("span");
        fuText.className = "notify-item-fu-text";
        fuText.textContent = followUpText(item);
        fuRow.appendChild(fuText);
        var pending = Number(item.pendingFollowUps) || 0;
        if (pending > 0) {
          var fuPending = document.createElement("span");
          fuPending.className = "notify-item-fu-pending";
          fuPending.textContent = t("⏳ " + faDigits(pending) + " در انتظار «انجام دادم»",
            "⏳ " + pending + (pending === 1 ? " waiting for Done" : " waiting for Done"));
          fuRow.appendChild(fuPending);
        }
        card.appendChild(fuRow);
      }

      var times = document.createElement("div");
      times.className = "notify-item-times";
      var next = document.createElement("span");
      next.textContent = item.enabled === false
        ? t("غیرفعال است", "Disabled")
        : (item.nextRunAt
          ? t("اجرای بعدی: ", "Next run: ") + faDigits(formatTehran(item.nextRunAt)) + " " + t("(تهران)", "(Tehran)")
          : t("اجرای بعدی‌ای ندارد", "No upcoming run"));
      times.appendChild(next);
      if (item.lastSentAt) {
        var last = document.createElement("span");
        last.className = "notify-item-last";
        last.textContent = t("آخرین ارسال: ", "Last sent: ") + faDigits(formatTehran(item.lastSentAt));
        times.appendChild(last);
      }
      card.appendChild(times);

      var actions = document.createElement("div");
      actions.className = "notify-item-actions";
      var editBtn = button("", "ویرایش", "Edit", "edit");
      on(editBtn, "click", function () { startEdit(item.id); });
      var toggleBtn = button("", item.enabled === false ? "روشن کردن" : "خاموش کردن", item.enabled === false ? "Turn on" : "Turn off", "power");
      on(toggleBtn, "click", function () { toggleItem(item); });
      var testBtn = button("", "پیام آزمایشی", "Test message", "send");
      on(testBtn, "click", function () { sendTest(item.id, testBtn); });
      var delBtn = button("btn-danger", "حذف", "Delete", "trash");
      on(delBtn, "click", function () { removeItem(item); });
      actions.appendChild(editBtn);
      actions.appendChild(toggleBtn);
      actions.appendChild(testBtn);
      actions.appendChild(delBtn);
      card.appendChild(actions);

      els.list.appendChild(card);
    });
  }

  function renderAll() {
    var items = state.items || [];
    var enabled = items.filter(function (it) { return it.enabled !== false; }).length;
    setChip(els.countChip, "", items.length
      ? t(faDigits(items.length) + " یادآوری · " + faDigits(enabled) + " فعال", items.length + " reminders · " + enabled + " on")
      : t("بدون یادآوری", "No reminders"));
    if (els.tgChip) {
      if (state.telegramConfigured) setChip(els.tgChip, "chip-ok", t("تلگرام متصل است", "Telegram connected"));
      else setChip(els.tgChip, "chip-warn", t("ربات تلگرام روی Worker تنظیم نشده", "Telegram bot not configured on Worker"));
    }
    if (els.updated) {
      els.updated.textContent = state.now
        ? t("به‌روزرسانی: ", "Updated: ") + faDigits(formatTehran(state.now)) + " " + t("(تهران)", "(Tehran)")
        : "";
    }
    if (els.saveBtn) els.saveBtn.disabled = !!state.loading;
    if (els.formTitle) els.formTitle.textContent = state.editingId
      ? t("ویرایش یادآوری", "Edit reminder")
      : t("یادآوری جدید", "New reminder");
    if (els.cancelBtn) els.cancelBtn.hidden = !state.editingId;
    if (els.type) toggleTypeFields(els.type.value);
    renderList();
    renderNotice();
    if (els.error) els.error.hidden = true;
  }

  /* ---------------- form ---------------- */

  function fillTimeOptions() {
    if (!els.time || els.time.options.length) return;
    for (var h = 0; h < 24; h++) {
      for (var m = 0; m < 60; m += 15) {
        var value = pad(h) + ":" + pad(m);
        var o = document.createElement("option");
        o.value = value;
        o.textContent = value;
        els.time.appendChild(o);
      }
    }
    els.time.value = "09:00";
  }

  function fillMonthDays() {
    if (!els.monthDay || els.monthDay.options.length) return;
    for (var d = 1; d <= 31; d++) addOption(els.monthDay, String(d), faDigits(d));
  }

  function addOption(select, value, label) {
    var o = document.createElement("option");
    o.value = value;
    o.textContent = label;
    select.appendChild(o);
  }

  function fillJalaliDaySelect(select, max, keep) {
    if (!select) return;
    var prev = keep == null ? select.value : String(keep);
    while (select.firstChild) select.removeChild(select.firstChild);
    for (var d = 1; d <= max; d++) addOption(select, String(d), faDigits(d));
    var want = Number(prev);
    // Keep the chosen day when possible; clamp to the last day of shorter months.
    select.value = String(Number.isInteger(want) && want >= 1 ? Math.min(want, max) : 1);
  }

  function fillJalaliMonthSelect(keep) {
    if (!els.jmonth) return;
    var en = lang() === "en";
    var prev = keep == null ? els.jmonth.value : String(keep);
    while (els.jmonth.firstChild) els.jmonth.removeChild(els.jmonth.firstChild);
    for (var m = 1; m <= 12; m++) addOption(els.jmonth, String(m), (en ? JALALI_MONTHS_EN : JALALI_MONTHS_FA)[m - 1]);
    var want = Number(prev);
    els.jmonth.value = String(Number.isInteger(want) && want >= 1 && want <= 12 ? want : 1);
  }

  function fillJalaliSelects(rebuild) {
    if (els.jday && (rebuild || !els.jday.options.length)) fillJalaliDaySelect(els.jday, 31);
    if (els.jmonth && (rebuild || !els.jmonth.options.length)) fillJalaliMonthSelect();
    if (els.jdayY && (rebuild || !els.jdayY.options.length)) {
      syncJalaliYearDay(els.jdayY.value || undefined, true);
    } else {
      syncJalaliYearDay();
    }
  }

  function syncJalaliYearDay(keepValue, force) {
    if (!els.jmonth || !els.jdayY) return;
    var jm = Math.min(12, Math.max(1, Number(els.jmonth.value) || 1));
    var max = jm <= 6 ? 31 : 30;
    if (force || els.jdayY.options.length !== max || keepValue != null) {
      fillJalaliDaySelect(els.jdayY, max, keepValue != null ? keepValue : els.jdayY.value);
    }
  }

  function toggleTypeFields(type) {
    if (els.onceFields) els.onceFields.hidden = type !== "once";
    if (els.weeklyFields) els.weeklyFields.hidden = type !== "weekly";
    if (els.monthlyFields) els.monthlyFields.hidden = type !== "monthly";
    if (els.jmonthlyFields) els.jmonthlyFields.hidden = type !== "jalali_monthly";
    if (els.jyearlyFields) els.jyearlyFields.hidden = type !== "jalali_yearly";
    if (els.intervalFields) els.intervalFields.hidden = type !== "interval";
  }

  function toggleFollowUpFields() {
    if (!els.followUpOptions) return;
    els.followUpOptions.hidden = !(els.followUpEnabled && els.followUpEnabled.checked);
  }

  /* ---------------- Jalali date field + inline calendar ---------------- */

  function closeCalendar() {
    state.calOpen = false;
    if (els.cal) els.cal.hidden = true;
    if (els.calBtn) els.calBtn.setAttribute("aria-expanded", "false");
  }

  function updateDatePreview() {
    if (!els.datePreview) return;
    var raw = els.dateJalali ? String(els.dateJalali.value || "").trim() : "";
    if (!raw) { els.datePreview.textContent = ""; return; }
    var parsed = parseDateInput(raw);
    if (!parsed) {
      els.datePreview.textContent = t("تاریخ معتبر نیست؛ مثل ۱۴۰۵/۱۰/۱۰ یا 2026-12-31 بنویس.",
        "That date is not valid; type one like 1405/10/10 or 2026-12-31.");
      return;
    }
    var ymd = ymdOfJalali(parsed.jy, parsed.jm, parsed.jd);
    els.datePreview.textContent = t("میلادی: ", "Gregorian: ") + ymd;
  }

  function syncDateFromInput() {
    if (!els.dateJalali) return;
    var raw = String(els.dateJalali.value || "").trim();
    var parsed = raw ? parseDateInput(raw) : null;
    if (els.date) els.date.value = parsed ? ymdOfJalali(parsed.jy, parsed.jm, parsed.jd) : "";
    updateDatePreview();
    if (parsed) state.calView = { jy: parsed.jy, jm: parsed.jm };
  }

  function currentJalaliSelection() {
    var parsed = els.dateJalali ? parseDateInput(els.dateJalali.value) : null;
    if (parsed) return parsed;
    var j = jalaliOfYmd(tehranToday()) || toJalali(2026, 12, 25);
    return { jy: j.jy, jm: j.jm, jd: j.jd };
  }

  function selectJalaliDate(jy, jm, jd) {
    if (els.dateJalali) els.dateJalali.value = formatJalaliFa(jy, jm, jd);
    syncDateFromInput();
    state.calView = { jy: jy, jm: jm };
    if (state.calOpen) renderCalendar(jy, jm);
  }

  function renderCalendar(jy, jm) {
    if (!els.cal) return;
    state.calView = { jy: jy, jm: jm };
    while (els.cal.firstChild) els.cal.removeChild(els.cal.firstChild);

    var head = document.createElement("div");
    head.className = "notify-cal-head";
    var prev = document.createElement("button");
    prev.type = "button";
    prev.className = "notify-cal-nav";
    prev.setAttribute("data-cal-nav", "-1");
    prev.setAttribute("aria-label", t("ماه قبل", "Previous month"));
    prev.textContent = "‹";
    var title = document.createElement("strong");
    title.className = "notify-cal-title";
    title.textContent = lang() === "en"
      ? JALALI_MONTHS_EN[jm - 1] + " " + jy
      : JALALI_MONTHS_FA[jm - 1] + " " + faDigits(jy);
    var next = document.createElement("button");
    next.type = "button";
    next.className = "notify-cal-nav";
    next.setAttribute("data-cal-nav", "1");
    next.setAttribute("aria-label", t("ماه بعد", "Next month"));
    next.textContent = "›";
    head.appendChild(prev);
    head.appendChild(title);
    head.appendChild(next);
    els.cal.appendChild(head);

    var grid = document.createElement("div");
    grid.className = "notify-cal-grid";
    var wd = lang() === "en" ? JALALI_WEEK_EN : JALALI_WEEK_FA;
    wd.forEach(function (label, i) {
      var cell = document.createElement("span");
      cell.className = "notify-cal-wd";
      cell.setAttribute("aria-hidden", "true");
      cell.textContent = label;
      grid.appendChild(cell);
    });

    var first = toGregorian(jy, jm, 1);
    var firstDow = new Date(Date.UTC(first.gy, first.gm - 1, first.gd)).getUTCDay();
    var lead = (firstDow + 1) % 7; // Saturday is the first column
    for (var b = 0; b < lead; b++) {
      var blank = document.createElement("span");
      blank.className = "notify-cal-blank";
      grid.appendChild(blank);
    }
    var len = jalaliMonthLength(jy, jm);
    var sel = currentJalaliSelection();
    var todayYmd = tehranToday();
    var tj = jalaliOfYmd(todayYmd);
    for (var d = 1; d <= len; d++) {
      var day = document.createElement("button");
      day.type = "button";
      day.className = "notify-cal-day";
      day.textContent = faDigits(d);
      day.setAttribute("data-jy", String(jy));
      day.setAttribute("data-jm", String(jm));
      day.setAttribute("data-jd", String(d));
      if (tj && tj.jy === jy && tj.jm === jm && tj.jd === d) day.className += " is-today";
      if (sel && sel.jy === jy && sel.jm === jm && sel.jd === d) {
        day.className += " is-selected";
        day.setAttribute("aria-pressed", "true");
      }
      grid.appendChild(day);
    }
    els.cal.appendChild(grid);

    var foot = document.createElement("div");
    foot.className = "notify-cal-foot";
    var todayBtn = document.createElement("button");
    todayBtn.type = "button";
    todayBtn.className = "btn btn-sm";
    todayBtn.setAttribute("data-cal-today", "1");
    todayBtn.textContent = t("امروز", "Today");
    foot.appendChild(todayBtn);
    els.cal.appendChild(foot);
  }

  function stepCalendar(delta) {
    var view = state.calView || currentJalaliSelection();
    var idx = (view.jy * 12 + (view.jm - 1)) + delta;
    var jy = Math.floor(idx / 12);
    var jm = (idx % 12 + 12) % 12 + 1;
    renderCalendar(jy, jm);
  }

  function openCalendar() {
    var sel = currentJalaliSelection();
    var view = state.calView && !parseDateInput(els.dateJalali && els.dateJalali.value) ? state.calView : sel;
    renderCalendar(view.jy, view.jm);
    state.calOpen = true;
    if (els.cal) els.cal.hidden = false;
    if (els.calBtn) els.calBtn.setAttribute("aria-expanded", "true");
  }

  function onCalendarClick(ev) {
    var target = ev.target && ev.target.closest ? ev.target.closest("button") : null;
    if (!target || !els.cal || !els.cal.contains(target)) return;
    if (target.hasAttribute("data-cal-nav")) {
      stepCalendar(Number(target.getAttribute("data-cal-nav")) || 1);
      return;
    }
    if (target.hasAttribute("data-cal-today")) {
      var j = jalaliOfYmd(tehranToday());
      if (j) selectJalaliDate(j.jy, j.jm, j.jd);
      return;
    }
    var jy = Number(target.getAttribute("data-jy"));
    var jm = Number(target.getAttribute("data-jm"));
    var jd = Number(target.getAttribute("data-jd"));
    if (jy && jm && jd) selectJalaliDate(jy, jm, jd);
  }

  function setDefaultDates() {
    var today = tehranToday();
    if (els.startDate && !els.startDate.value) els.startDate.value = today;
    if (els.date) {
      if (!els.date.value) els.date.value = addDaysYmd(today, 1);
      els.date.min = today;
    }
    if (els.dateJalali && !els.dateJalali.value) {
      var def = els.date.value ? jalaliLabelOfYmd(els.date.value) : "";
      els.dateJalali.value = def ? (lang() === "en" ? def : faDigits(def)) : "";
    }
    updateDatePreview();
  }

  function resetForm() {
    state.editingId = null;
    state.extraReminders = [];
    closeCalendar();
    if (els.form) els.form.reset();
    if (els.enabled) els.enabled.checked = true;
    if (els.time) els.time.value = "09:00";
    if (els.date) els.date.value = "";
    if (els.dateJalali) els.dateJalali.value = "";
    if (els.startDate) els.startDate.value = "";
    if (els.everyDays) els.everyDays.value = "7";
    if (els.monthDay) els.monthDay.value = "1";
    if (els.jday) els.jday.value = "1";
    if (els.jmonth) els.jmonth.value = "1";
    syncJalaliYearDay(1);
    if (els.followUpEnabled) els.followUpEnabled.checked = false;
    if (els.followUpInterval) els.followUpInterval.value = "60";
    if (els.followUpMax) els.followUpMax.value = "3";
    toggleFollowUpFields();
    if (els.remind0) els.remind0.checked = true;
    if (els.remind1) els.remind1.checked = false;
    if (els.remind3) els.remind3.checked = false;
    if (els.remind7) els.remind7.checked = false;
    [els.day0, els.day1, els.day2, els.day3, els.day4, els.day5, els.day6].forEach(function (c) { if (c) c.checked = false; });
    setDefaultDates();
    if (els.type) toggleTypeFields(els.type.value);
    if (els.formTitle) els.formTitle.textContent = t("یادآوری جدید", "New reminder");
    if (els.cancelBtn) els.cancelBtn.hidden = true;
  }

  function startEdit(id) {
    var item = (state.items || []).filter(function (it) { return it.id === id; })[0];
    if (!item) return;
    state.editingId = id;
    state.extraReminders = [];
    if (els.title) els.title.value = item.title || "";
    if (els.body) els.body.value = item.body || "";
    if (els.type) els.type.value = item.type;
    if (els.time) els.time.value = item.time || "09:00";
    if (els.enabled) els.enabled.checked = item.enabled !== false;
    if (els.date) els.date.value = item.type === "once" ? item.date : (els.date.value || "");
    if (els.dateJalali) {
      var jl = item.type === "once" ? (item.dateJalali || jalaliLabelOfYmd(item.date)) : "";
      els.dateJalali.value = jl ? (lang() === "en" ? jl : faDigits(jl)) : "";
    }
    closeCalendar();
    updateDatePreview();
    if (item.type === "once") {
      var rem = Array.isArray(item.reminders) ? item.reminders : [0];
      var known = [0, 1, 3, 7];
      if (els.remind0) els.remind0.checked = rem.indexOf(0) >= 0;
      if (els.remind1) els.remind1.checked = rem.indexOf(1) >= 0;
      if (els.remind3) els.remind3.checked = rem.indexOf(3) >= 0;
      if (els.remind7) els.remind7.checked = rem.indexOf(7) >= 0;
      state.extraReminders = rem.filter(function (n) { return known.indexOf(n) < 0; });
    }
    [0, 1, 2, 3, 4, 5, 6].forEach(function (d) {
      var c = els["day" + d];
      if (c) c.checked = item.type === "weekly" && Array.isArray(item.days) && item.days.indexOf(d) >= 0;
    });
    if (els.monthDay) els.monthDay.value = item.type === "monthly" ? String(item.day) : (els.monthDay.value || "1");
    if (els.jday) els.jday.value = item.type === "jalali_monthly" && item.jday ? String(item.jday) : (els.jday.value || "1");
    if (els.jmonth) els.jmonth.value = item.type === "jalali_yearly" && item.jm ? String(item.jm) : (els.jmonth.value || "1");
    syncJalaliYearDay(item.type === "jalali_yearly" && item.jd ? item.jd : els.jdayY ? els.jdayY.value : undefined, true);
    if (els.everyDays) els.everyDays.value = item.type === "interval" ? String(item.everyDays) : "7";
    if (els.startDate) els.startDate.value = item.type === "interval" ? item.startDate : (els.startDate.value || tehranToday());
    var fu = followUpOf(item);
    if (els.followUpEnabled) els.followUpEnabled.checked = !!fu;
    if (els.followUpInterval) els.followUpInterval.value = String(fu ? fu.intervalMinutes : 60);
    if (els.followUpMax) els.followUpMax.value = String(fu ? fu.maxCount : 3);
    toggleFollowUpFields();
    toggleTypeFields(item.type);
    if (els.formTitle) els.formTitle.textContent = t("ویرایش یادآوری", "Edit reminder");
    if (els.cancelBtn) els.cancelBtn.hidden = false;
    showNotice("ok", t("در حال ویرایش «" + item.title + "»", "Editing “" + item.title + "”"));
    if (els.editor && els.editor.scrollIntoView) {
      try { els.editor.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) { /* ignore */ }
    }
    if (els.title && els.title.focus) els.title.focus();
  }

  function collectForm() {
    var type = els.type ? els.type.value : "";
    var v = {
      title: els.title ? els.title.value : "",
      body: els.body ? els.body.value : "",
      type: type,
      time: els.time ? els.time.value : "",
      enabled: els.enabled ? els.enabled.checked : true
    };
    if (type === "once") {
      v.date = els.date ? els.date.value : "";
      v.dateJalali = els.dateJalali ? els.dateJalali.value : "";
      var rem = [];
      if (els.remind0 && els.remind0.checked) rem.push(0);
      if (els.remind1 && els.remind1.checked) rem.push(1);
      if (els.remind3 && els.remind3.checked) rem.push(3);
      if (els.remind7 && els.remind7.checked) rem.push(7);
      state.extraReminders.forEach(function (n) { if (rem.indexOf(n) < 0) rem.push(n); });
      v.reminders = rem;
    } else if (type === "weekly") {
      v.days = [];
      [0, 1, 2, 3, 4, 5, 6].forEach(function (d) {
        if (els["day" + d] && els["day" + d].checked) v.days.push(d);
      });
    } else if (type === "monthly") {
      v.day = els.monthDay ? els.monthDay.value : "";
    } else if (type === "jalali_monthly") {
      v.jday = els.jday ? els.jday.value : "";
    } else if (type === "jalali_yearly") {
      v.jm = els.jmonth ? els.jmonth.value : "";
      v.jd = els.jdayY ? els.jdayY.value : "";
    } else if (type === "interval") {
      v.everyDays = els.everyDays ? els.everyDays.value : "";
      v.startDate = els.startDate ? els.startDate.value : "";
    }
    v.followUpEnabled = !!(els.followUpEnabled && els.followUpEnabled.checked);
    v.followUpInterval = els.followUpInterval ? els.followUpInterval.value : "60";
    v.followUpMax = els.followUpMax ? els.followUpMax.value : "3";
    return buildPayloadFromValues(v);
  }

  function submitForm(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    var built = collectForm();
    if (!built.ok) { showNotice("error", errorText(built.error)); return; }
    var editing = state.editingId;
    var item = built.item;
    if (editing) item.id = editing;
    var btn = els.saveBtn;
    if (btn) btn.disabled = true;
    callApi({ action: editing ? "update" : "add", item: item }).then(function (data) {
      if (btn) btn.disabled = false;
      if (!data || data.failed) return;
      resetForm();
      renderAll();
      showNotice("ok", editing ? t("یادآوری ویرایش شد.", "Reminder updated.") : t("یادآوری ذخیره شد.", "Reminder saved."));
    });
  }

  function toggleItem(item) {
    callApi({ action: "update", item: { id: item.id, enabled: item.enabled === false } }).then(function (data) {
      if (!data || data.failed) return;
      renderAll();
      showNotice("ok", item.enabled === false
        ? t("یادآوری روشن شد.", "Reminder turned on.")
        : t("یادآوری خاموش شد.", "Reminder turned off."));
    });
  }

  function removeItem(item) {
    var ok = typeof window.confirm === "function"
      ? window.confirm(t("یادآوری «" + item.title + "» حذف شود؟", "Delete the reminder “" + item.title + "”?"))
      : true;
    if (!ok) return;
    callApi({ action: "delete", id: item.id }).then(function (data) {
      if (!data || data.failed) return;
      if (state.editingId === item.id) resetForm();
      renderAll();
      showNotice("ok", t("یادآوری حذف شد.", "Reminder deleted."));
    });
  }

  function sendTest(id, btn) {
    if (btn) btn.disabled = true;
    callApi({ action: "test", id: id || undefined }, { quiet: true }).then(function (data) {
      if (btn) btn.disabled = false;
      if (!data) return; // unauthorized already handled
      if (data.failed) {
        var code = data.error === "telegram_send_failed" ? "telegram_send_failed" : (data.error || "unknown");
        showNotice("error", errorText(code));
        return;
      }
      showNotice("ok", t("پیام آزمایشی به تلگرام فرستاده شد.", "Test message sent to Telegram."));
    });
  }

  /* ---------------- gate / init ---------------- */

  function unlockFromGate(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    var input = els.keyInput;
    var key = input ? input.value.trim() : "";
    if (!key) {
      if (els.gateStatus) els.gateStatus.textContent = t("کلید مدیریت را وارد کن.", "Enter the management key.");
      return;
    }
    var keep = !els.remember || els.remember.checked;
    state.key = key;
    try {
      if (keep) localStorage.setItem(STORE, key);
      else localStorage.removeItem(STORE);
    } catch (e) { /* storage unavailable: still works for this tab */ }
    if (els.gateStatus) els.gateStatus.textContent = t("در حال بررسی کلید…", "Checking the key…");
    if (els.unlockBtn) els.unlockBtn.disabled = true;
    loadList().then(function (data) {
      if (els.unlockBtn) els.unlockBtn.disabled = false;
      if (data && !data.failed) return;
      // Unauthorized is already shown by handleUnauthorized(); other failures
      // (network, timeout, server config) must be visible on the gate itself.
      if (state.key && els.gateStatus) {
        els.gateStatus.textContent = errorText((data && data.error) || "unknown");
      }
    });
  }

  function lockAndForget() {
    state.key = "";
    try { localStorage.removeItem(STORE); } catch (e) { /* ignore */ }
    state.items = [];
    state.notice = null;
    resetForm();
    if (els.keyInput) els.keyInput.value = "";
    showLocked(t("کلید از این مرورگر پاک شد.", "The key was removed from this browser."));
    if (els.keyInput && els.keyInput.focus) els.keyInput.focus();
  }

  function init() {
    els = {
      gate: $("notifyGate"), gateForm: $("notifyGateForm"), keyInput: $("notifyKeyInput"),
      remember: $("notifyRemember"), gateStatus: $("notifyGateStatus"), unlockBtn: $("notifyUnlockBtn"),
      app: $("notifyApp"), countChip: $("notifyCountChip"), tgChip: $("notifyTgChip"), updated: $("notifyUpdated"),
      testBtn: $("notifyTestBtn"), refreshBtn: $("notifyRefreshBtn"), lockBtn: $("notifyLockBtn"),
      message: $("notifyMessage"), error: $("notifyError"), errorText: $("notifyErrorText"), retryBtn: $("notifyRetryBtn"),
      editor: document.querySelector(".notify-editor"), formTitle: $("notifyFormTitle"), form: $("notifyForm"),
      title: $("notifyTitle"), body: $("notifyBody"), type: $("notifyType"), time: $("notifyTime"),
      onceFields: $("notifyOnceFields"), date: $("notifyDate"), remind0: $("notifyRemind0"), remind1: $("notifyRemind1"),
      remind3: $("notifyRemind3"), remind7: $("notifyRemind7"),
      weeklyFields: $("notifyWeeklyFields"), day0: $("notifyDay0"), day1: $("notifyDay1"), day2: $("notifyDay2"),
      day3: $("notifyDay3"), day4: $("notifyDay4"), day5: $("notifyDay5"), day6: $("notifyDay6"),
      monthlyFields: $("notifyMonthlyFields"), monthDay: $("notifyMonthDay"),
      jmonthlyFields: $("notifyJMonthlyFields"), jday: $("notifyJday"),
      jyearlyFields: $("notifyJYearlyFields"), jmonth: $("notifyJmonth"), jdayY: $("notifyJdayY"),
      dateJalali: $("notifyDateJalali"), calBtn: $("notifyCalBtn"), cal: $("notifyCal"), datePreview: $("notifyDatePreview"),
      followUpFields: $("notifyFollowUpFields"), followUpEnabled: $("notifyFollowUpEnabled"),
      followUpOptions: $("notifyFollowUpOptions"), followUpInterval: $("notifyFollowUpInterval"), followUpMax: $("notifyFollowUpMax"),
      intervalFields: $("notifyIntervalFields"), everyDays: $("notifyEveryDays"), startDate: $("notifyStartDate"),
      enabled: $("notifyEnabled"), saveBtn: $("notifySaveBtn"), cancelBtn: $("notifyCancelBtn"),
      list: $("notifyList"), empty: $("notifyEmpty")
    };

    fillTimeOptions();
    fillMonthDays();
    fillJalaliSelects();
    resetForm();
    setChip(els.countChip, "", t("در حال بارگذاری…", "Loading…"));
    if (els.app) els.app.hidden = true;

    on(els.gateForm, "submit", unlockFromGate);
    on(els.form, "submit", submitForm);
    on(els.type, "change", function () { toggleTypeFields(els.type.value); });
    on(els.jmonth, "change", function () { syncJalaliYearDay(); });
    on(els.followUpEnabled, "change", toggleFollowUpFields);
    on(els.dateJalali, "input", function () {
      syncDateFromInput();
      if (state.calOpen) {
        var sel = parseDateInput(els.dateJalali.value);
        var view = sel || state.calView || currentJalaliSelection();
        renderCalendar(view.jy, view.jm);
      }
    });
    on(els.dateJalali, "blur", function () {
      // Normalise a valid Jalali date to its canonical form (e.g. ۱۴۰۵/۱/۵ → ۱۴۰۵/۰۱/۰۵).
      if (lang() !== "fa") return;
      var parsed = parseDateInput(els.dateJalali.value);
      if (parsed) els.dateJalali.value = formatJalaliFa(parsed.jy, parsed.jm, parsed.jd);
    });
    on(els.calBtn, "click", function () {
      if (state.calOpen) closeCalendar();
      else openCalendar();
    });
    on(els.cal, "click", onCalendarClick);
    on(document, "click", function (ev) {
      if (!state.calOpen) return;
      if (els.cal && ev.target && els.cal.contains(ev.target)) return;
      if (els.calBtn && ev.target && (ev.target === els.calBtn || els.calBtn.contains(ev.target))) return;
      closeCalendar();
    });
    on(els.cancelBtn, "click", function () { resetForm(); renderAll(); showNotice("ok", t("ویرایش لغو شد.", "Edit cancelled.")); });
    on(els.refreshBtn, "click", function () {
      if (!state.key) return;
      loadList().then(function () {
        if (state.key) showNotice("ok", t("فهرست به‌روز شد.", "List refreshed."));
      });
    });
    on(els.testBtn, "click", function () { sendTest(null, els.testBtn); });
    on(els.lockBtn, "click", lockAndForget);
    on(els.retryBtn, "click", function () {
      if (state.key) loadList();
      else showLocked("");
    });

    document.addEventListener("mcz:lang", function () {
      if (!els.gate) return; // ignore the event fired before this script is initialised
      // site.js swaps static [data-en] nodes first; refresh everything dynamic.
      fillMonthDays();
      fillJalaliSelects(true);
      updateDatePreview();
      if (state.calOpen) {
        var view = state.calView || currentJalaliSelection();
        renderCalendar(view.jy, view.jm);
      }
      if (!els.gate.hidden) {
        // Still locked: only the status chip needs translating; never overwrite
        // the gate's own error/checking message or pretend the list is loaded.
        setChip(els.countChip, "", t("قفل است", "Locked"));
        return;
      }
      renderAll();
    });

    var saved = "";
    try { saved = localStorage.getItem(STORE) || ""; } catch (e) { saved = ""; }
    if (saved) {
      state.key = saved;
      if (els.keyInput) els.keyInput.value = saved;
      if (els.gateStatus) els.gateStatus.textContent = t("در حال بررسی کلید ذخیره‌شده…", "Checking the saved key…");
      loadList().then(function (data) {
        if (data && data.failed && state.key && els.gateStatus) {
          els.gateStatus.textContent = errorText(data.error || "unknown");
        }
      });
    } else {
      showLocked("");
    }
  }

  window.MCZNotify = {
    apiUrl: API,
    formatTehran: formatTehran,
    tehranToday: tehranToday,
    addDaysYmd: addDaysYmd,
    scheduleText: scheduleText,
    followUpText: followUpText,
    followUpOf: followUpOf,
    toJalali: toJalali,
    toGregorian: toGregorian,
    jalaliMonthLength: jalaliMonthLength,
    formatJalali: formatJalali,
    formatJalaliFa: formatJalaliFa,
    parseJalaliDate: parseJalaliDate,
    parseDateInput: parseDateInput,
    ymdOfJalali: ymdOfJalali,
    buildPayloadFromValues: buildPayloadFromValues,
    errorText: errorText,
    FOLLOWUP_INTERVALS: FOLLOWUP_INTERVALS
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
