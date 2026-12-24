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
  var TYPES = ["once", "daily", "weekly", "monthly", "interval"];
  var REMINDER_CHOICES = [0, 1, 3, 7];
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
    var time = item.time || "";
    if (item.type === "once") {
      var rem = reminderList(item.reminders);
      return t("یک‌بار", "One time") + " · " + (item.date || "") + " · " + time +
        (rem ? " · " + t("یادآوری: ", "Reminders: ") + rem : "");
    }
    if (item.type === "daily") return t("هر روز", "Every day") + " · " + time;
    if (item.type === "weekly") {
      var days = (Array.isArray(item.days) ? item.days : []).map(weekdayName);
      return t("هفتگی", "Weekly") + " · " + days.join(lang() === "en" ? ", " : "، ") + " · " + time;
    }
    if (item.type === "monthly") {
      return t("ماهانه", "Monthly") + " · " + faDigits(item.day) + " " + t("ماه", "of month") + " · " + time;
    }
    if (item.type === "interval") {
      return t("هر ", "Every ") + faDigits(item.everyDays) + t(" روز", " days") +
        " · " + t("شروع ", "from ") + (item.startDate || "") + " · " + time;
    }
    return time;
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
      if (!validYmd(v.date)) return { ok: false, error: "invalid_date" };
      var rem = (Array.isArray(v.reminders) ? v.reminders : []).map(Number).filter(function (n) {
        return REMINDER_CHOICES.indexOf(n) >= 0;
      });
      item.date = String(v.date);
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
    } else if (type === "interval") {
      var every = Number(v.everyDays);
      if (!Number.isInteger(every) || every < 1 || every > 365) return { ok: false, error: "invalid_interval" };
      if (!validYmd(v.startDate)) return { ok: false, error: "invalid_start_date" };
      item.everyDays = every;
      item.startDate = String(v.startDate);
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
    for (var d = 1; d <= 31; d++) {
      var o = document.createElement("option");
      o.value = String(d);
      o.textContent = faDigits(d);
      els.monthDay.appendChild(o);
    }
  }

  function toggleTypeFields(type) {
    if (els.onceFields) els.onceFields.hidden = type !== "once";
    if (els.weeklyFields) els.weeklyFields.hidden = type !== "weekly";
    if (els.monthlyFields) els.monthlyFields.hidden = type !== "monthly";
    if (els.intervalFields) els.intervalFields.hidden = type !== "interval";
  }

  function setDefaultDates() {
    var today = tehranToday();
    if (els.date && !els.date.value) els.date.value = addDaysYmd(today, 1);
    if (els.startDate && !els.startDate.value) els.startDate.value = today;
    if (els.date) els.date.min = today;
  }

  function resetForm() {
    state.editingId = null;
    state.extraReminders = [];
    if (els.form) els.form.reset();
    if (els.enabled) els.enabled.checked = true;
    if (els.time) els.time.value = "09:00";
    if (els.date) els.date.value = "";
    if (els.startDate) els.startDate.value = "";
    if (els.everyDays) els.everyDays.value = "7";
    if (els.monthDay) els.monthDay.value = "1";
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
    if (els.everyDays) els.everyDays.value = item.type === "interval" ? String(item.everyDays) : "7";
    if (els.startDate) els.startDate.value = item.type === "interval" ? item.startDate : (els.startDate.value || tehranToday());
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
    } else if (type === "interval") {
      v.everyDays = els.everyDays ? els.everyDays.value : "";
      v.startDate = els.startDate ? els.startDate.value : "";
    }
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
      intervalFields: $("notifyIntervalFields"), everyDays: $("notifyEveryDays"), startDate: $("notifyStartDate"),
      enabled: $("notifyEnabled"), saveBtn: $("notifySaveBtn"), cancelBtn: $("notifyCancelBtn"),
      list: $("notifyList"), empty: $("notifyEmpty")
    };

    fillTimeOptions();
    fillMonthDays();
    resetForm();
    setChip(els.countChip, "", t("در حال بارگذاری…", "Loading…"));
    if (els.app) els.app.hidden = true;

    on(els.gateForm, "submit", unlockFromGate);
    on(els.form, "submit", submitForm);
    on(els.type, "change", function () { toggleTypeFields(els.type.value); });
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
    buildPayloadFromValues: buildPayloadFromValues,
    errorText: errorText
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
