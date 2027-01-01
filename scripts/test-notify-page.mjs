import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://mcz-notify.miladcodezone.workers.dev/api/notify";
const html = await readFile(new URL("../notify/index.html", import.meta.url), "utf8");
const source = await readFile(new URL("../assets/notify.js", import.meta.url), "utf8");
const css = await readFile(new URL("../assets/site.css", import.meta.url), "utf8");

function loadNotify(lang) {
  const window = {
    MCZ: { state: { lang }, t: (fa, en) => (lang === "en" ? en : fa) },
  };
  const document = {
    readyState: "loading",
    addEventListener() {},
    documentElement: { lang },
    getElementById() { return null; },
  };
  vm.runInNewContext(source, { window, document, localStorage: { getItem: () => null }, console, Date, Math, isFinite, Number, String, Array, Object, JSON });
  return window.MCZNotify;
}

test("notify page is a key-gated, bilingual, theme-aware manager that never embeds the key", () => {
  assert.match(html, /<script src="\/assets\/site\.js" defer><\/script>/, "notify page must load the shared site script before notify.js");
  assert.ok(html.indexOf('/assets/site.js') < html.indexOf('/assets/notify.js'), "site.js must run before notify.js");
  assert.match(html, /<script src="\/assets\/notify\.js\?v=\d+" defer><\/script>/, "notify.js must be cache-busted so new controls work without a hard refresh");
  assert.match(html, /<link rel="stylesheet" href="\/assets\/site\.css\?v=\d+">/, "notify page CSS is cache-busted too");
  assert.match(html, /id="notifyKeyInput"[^>]*type="password"/);
  assert.match(html, /id="notifyGateForm"/);
  assert.match(html, /data-lang="en"/);
  assert.match(html, /data-theme-toggle/);
  assert.match(html, /id="notifyGate"[^>]*class="card notify-gate"|class="card notify-gate"[^>]*id="notifyGate"/);
  assert.match(html, /id="notifyApp"[^>]*hidden/);
  for (const type of ["once", "daily", "weekly", "monthly", "interval"]) {
    assert.match(html, new RegExp('value="' + type + '"'), "missing schedule type " + type);
  }
  assert.doesNotMatch(html, /[?&]key=(?!\w*\{)/, "no hard-coded key in the page");
  assert.doesNotMatch(html, /Bearer\s+[A-Za-z0-9._~-]{20,}/, "no embedded bearer token");
  assert.equal(/https?:\/\/[^/\s"'<>]+:[^/\s"'<>]*@/.test(html), false, "no credentials embedded in URLs");
});

test("notify client posts the management key to the Worker, keeps it locally, and never hard-codes a secret", () => {
  assert.match(source, /var API = "https:\/\/mcz-notify\.miladcodezone\.workers\.dev\/api\/notify"/);
  assert.match(source, /method: "POST"/);
  assert.match(source, /headers\.authorization = "Bearer " \+ key/);
  assert.match(source, /var STORE = "mcz-notify-key"/);
  assert.match(source, /localStorage\.removeItem\(STORE\)/);
  assert.doesNotMatch(source, /Bearer\s+[A-Za-z0-9._~-]{20,}/);
  assert.doesNotMatch(source, /\b\d{8,11}:[A-Za-z0-9_-]{30,}\b/, "no bot token in the public script");
  // The public page and script must never mention Telegram credentials.
  assert.doesNotMatch(source, /TELEGRAM_BOT_TOKEN|TELEGRAM_CHAT_ID|NOTIFY_KEY/);
  for (const sel of [".notify-gate", ".notify-grid", ".notify-item", ".notify-msg", ".notify-empty"]) {
    assert.ok(css.includes(sel), "site.css is missing " + sel);
  }
});

test("every public page links to /notify/ from its main navigation", async () => {
  const pages = [];
  async function walk(dir) {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (["assets", "data", "scripts", ".git", ".github"].includes(e.name)) continue;
        await walk(path.join(dir, e.name));
      } else if (e.name === "index.html" && !path.relative(SITE, dir).startsWith("financial" + path.sep + "archive")) {
        pages.push(path.join(dir, e.name));
      }
    }
  }
  await walk(SITE);
  assert.ok(pages.length >= 8, "expected all public pages");
  for (const page of pages) {
    const text = await readFile(page, "utf8");
    const rel = path.relative(SITE, page);
    if (!/<nav[\s\S]*?<\/nav>/.test(text)) continue; // standalone report pages have no shared nav
    const nav = /<nav[\s\S]*?<\/nav>/.exec(text)[0];
    // Standalone apps (e.g. /factor/) keep their own styles and use a plain link bar.
    if (/class="mcz-site-links\b/.test(nav)) {
      assert.match(nav, /href="\/notify\/"/, rel + " navigation does not link to /notify/");
      for (const href of ["/", "/gold/", "/weather/", "/financial/", "/status/", "/memo/", "/research/", "/notify/", "/rahavard/", "/museai/", "/factor/"]) {
        assert.ok(nav.includes('href="' + href + '"'), rel + " navigation is missing " + href);
      }
      continue;
    }
    assert.match(nav, /data-site-nav/, rel + " navigation is not managed by the shared site script");
    assert.match(text, /<script src="\/assets\/site\.js"(?: defer)?><\/script>/, rel + " does not load the shared site script");
    assert.match(nav, /href="\/notify\/"/, rel + " navigation does not link to /notify/");
    for (const href of ["/", "/gold/", "/weather/", "/financial/", "/status/", "/memo/", "/research/", "/notify/", "/rahavard/", "/museai/"]) {
      assert.ok(nav.includes('href="' + href + '"'), rel + " navigation is missing " + href);
    }
  }
  for (const rel of ["index.html", "status/index.html", "research/index.html", "rahavard/index.html", "museai/index.html", "gold/index.html", "weather/index.html", "memo/index.html", "financial/index.html"]) {
    const text = await readFile(path.join(SITE, rel), "utf8");
    assert.match(text, /<nav[\s\S]*?href="\/notify\/"[\s\S]*?<\/nav>/, rel + " is missing the /notify/ nav link");
  }
});

test("client helpers validate every schedule type before calling the Worker", () => {
  const N = loadNotify("en");
  assert.equal(N.apiUrl, API);
  assert.equal(N.buildPayloadFromValues({ title: "  ", type: "daily", time: "09:00" }).error, "title_required");
  assert.equal(N.buildPayloadFromValues({ title: "x", type: "daily", time: "09:07" }).ok, true, "time format is enforced server-side");
  assert.equal(N.buildPayloadFromValues({ title: "x", type: "weekly", time: "09:00", days: [] }).error, "invalid_days");
  assert.equal(N.buildPayloadFromValues({ title: "x", type: "monthly", time: "09:00", day: 32 }).error, "invalid_month_day");
  assert.equal(N.buildPayloadFromValues({ title: "x", type: "interval", time: "09:00", everyDays: 0, startDate: "2026-12-24" }).error, "invalid_interval");
  assert.equal(N.buildPayloadFromValues({ title: "x", type: "interval", time: "09:00", everyDays: 7, startDate: "" }).error, "invalid_start_date");
  assert.equal(N.buildPayloadFromValues({ title: "x", type: "once", time: "09:00", date: "2026-13-40" }).error, "invalid_date");

  const once = N.buildPayloadFromValues({ title: " قسط بانک ", body: " ۲ میلیون ", type: "once", time: "09:00", date: "2026-12-27", reminders: [3, 0, 99] });
  assert.equal(once.ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(once.item)), { title: "قسط بانک", body: "۲ میلیون", type: "once", time: "09:00", enabled: true, date: "2026-12-27", reminders: [3, 0] });
  const defaultRem = N.buildPayloadFromValues({ title: "x", type: "once", time: "09:00", date: "2026-12-27", reminders: [] });
  assert.deepEqual(JSON.parse(JSON.stringify(defaultRem.item.reminders)), [0]);

  const weekly = N.buildPayloadFromValues({ title: "خرید", type: "weekly", time: "10:15", days: [6, 1, "bad"] });
  assert.deepEqual(JSON.parse(JSON.stringify(weekly.item.days)), [6, 1]);
  const monthly = N.buildPayloadFromValues({ title: "x", type: "monthly", time: "00:45", day: "31", enabled: false });
  assert.deepEqual({ day: monthly.item.day, enabled: monthly.item.enabled }, { day: 31, enabled: false });
  const interval = N.buildPayloadFromValues({ title: "x", type: "interval", time: "23:45", everyDays: "14", startDate: "2026-12-24" });
  assert.deepEqual({ every: interval.item.everyDays, start: interval.item.startDate }, { every: 14, start: "2026-12-24" });
});

test("client helpers format Tehran times, schedules, dates and errors in both languages", () => {
  const EN = loadNotify("en");
  const FA = loadNotify("fa");
  assert.equal(EN.formatTehran("2026-12-24T20:30:00Z"), "2026-12-25 00:00");
  assert.equal(EN.formatTehran("2026-12-24T05:30:00Z"), "2026-12-24 09:00");
  assert.equal(EN.formatTehran("bogus"), "");
  assert.equal(EN.tehranToday(Date.parse("2026-12-24T20:30:00Z")), "2026-12-25");
  assert.equal(FA.tehranToday(Date.parse("2026-12-24T20:30:00Z")), "2026-12-25");
  assert.equal(EN.addDaysYmd("2026-12-31", 1), "2027-01-01");
  assert.equal(EN.addDaysYmd("2026-12-25", 7), "2027-01-01");
  assert.equal(EN.addDaysYmd("2026-02-28", 1), "2026-03-01");
  assert.equal(EN.addDaysYmd("bogus", 1), "");

  assert.equal(EN.scheduleText({ type: "once", date: "2026-12-27", time: "09:00", reminders: [3, 0] }), "One time · 2026-12-27 (1405/10/06) · 09:00 · Reminders: 3 days before, same day");
  assert.equal(EN.scheduleText({ type: "daily", time: "09:00" }), "Every day · 09:00");
  assert.equal(EN.scheduleText({ type: "weekly", days: [6, 1], time: "10:00" }), "Weekly · Saturday, Monday · 10:00");
  assert.equal(EN.scheduleText({ type: "monthly", day: 5, time: "10:00" }), "Monthly · 5 of month · 10:00");
  assert.equal(EN.scheduleText({ type: "interval", everyDays: 7, startDate: "2026-12-01", time: "09:00" }), "Every 7 days · from 2026-12-01 · 09:00");
  assert.equal(FA.scheduleText({ type: "weekly", days: [6], time: "10:00" }), "هفتگی · شنبه · 10:00");
  assert.equal(FA.scheduleText({ type: "once", date: "2026-12-27", time: "09:00", reminders: [1, 0] }), "یک‌بار · 2026-12-27 (۱۴۰۵/۱۰/۰۶) · 09:00 · یادآوری: ۱ روز قبل، همان روز");

  assert.equal(EN.errorText("unauthorized"), "The management key is not correct.");
  assert.equal(FA.errorText("schedule_in_past"), "این زمان گذشته است؛ تاریخ یا ساعت بعدی را انتخاب کن.");
  assert.equal(EN.errorText("some_new_code"), "Something went wrong; try again.");
});

test("notify page includes Jalali date entry, a calendar picker, Jalali schedule types and follow-up controls", () => {
  for (const type of ["jalali_monthly", "jalali_yearly"]) {
    assert.match(html, new RegExp('value="' + type + '"'), "missing schedule type " + type);
  }
  for (const id of ["notifyDateJalali", "notifyCalBtn", "notifyCal", "notifyDatePreview", "notifyJday", "notifyJmonth", "notifyJdayY", "notifyFollowUpEnabled", "notifyFollowUpOptions", "notifyFollowUpInterval", "notifyFollowUpMax"]) {
    assert.match(html, new RegExp('id="' + id + '"'), "missing #" + id);
  }
  assert.match(html, /id="notifyDate" type="date" class="notify-date-hidden"/, "the Gregorian date input stays hidden and synced");
  // New controls keep bilingual labels using data-en.
  const onceBlock = html.slice(html.indexOf('id="notifyOnceFields"'), html.indexOf('id="notifyWeeklyFields"'));
  assert.match(onceBlock, /id="notifyDateJalali"[^>]*data-en-ph="1405\/10\/10"/);
  assert.match(onceBlock, /id="notifyCalBtn"[^>]*aria-expanded="false"/);
  const fuBlock = html.slice(html.indexOf('id="notifyFollowUpFields"'), html.indexOf('id="notifyIntervalFields"'));
  assert.match(fuBlock, /data-en="Follow up until done/);
  for (const v of ["15", "30", "60", "120", "180", "360", "720", "1440"]) {
    assert.match(fuBlock, new RegExp('<option value="' + v + '"'), "missing follow-up interval " + v);
  }
  // Reminder creation remains opt-in: the follow-up checkbox starts unchecked and its options hidden.
  assert.match(fuBlock, /id="notifyFollowUpEnabled">/);
  assert.match(fuBlock, /id="notifyFollowUpOptions" class="notify-fu-options" hidden/);
  // Bot guide mentions the Telegram-side commands.
  assert.match(html, /\/add/);
  assert.match(html, /\/list/);
  assert.match(html, /\/cancel/);
  for (const sel of [".notify-cal-grid", ".notify-cal-day", ".notify-jdate-row", ".notify-item-fu", ".notify-fu-options"]) {
    assert.ok(css.includes(sel), "site.css is missing " + sel);
  }
});

test("client Jalali helpers convert dates, accept Persian digits and both calendar formats", () => {
  const EN = loadNotify("en");
  const FA = loadNotify("fa");
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(EN.toJalali(2026, 12, 25)), { jy: 1405, jm: 10, jd: 4 });
  assert.deepEqual(plain(EN.toJalali(2026, 3, 21)), { jy: 1405, jm: 1, jd: 1 });
  assert.deepEqual(plain(EN.toGregorian(1405, 10, 10)), { gy: 2026, gm: 12, gd: 31 });
  assert.equal(EN.jalaliMonthLength(1403, 12), 30);
  assert.equal(EN.jalaliMonthLength(1404, 12), 29);
  assert.equal(EN.jalaliMonthLength(1405, 7), 30);
  assert.equal(EN.jalaliMonthLength(1405, 6), 31);
  assert.equal(EN.formatJalali(1405, 1, 5), "1405/01/05");
  assert.equal(FA.formatJalaliFa(1405, 10, 10), "۱۴۰۵/۱۰/۱۰");
  assert.equal(EN.parseJalaliDate("۱۴۰۵/۱۰/۱۰").canonical, "1405/10/10");
  assert.equal(EN.ymdOfJalali(1405, 10, 10), "2026-12-31");
  assert.equal(EN.parseJalaliDate("1404/12/30"), null);
  assert.equal(EN.parseJalaliDate("1405/10/31"), null);
  assert.equal(EN.parseJalaliDate("nope"), null);
  const g = plain(EN.parseDateInput("2026-12-31"));
  assert.equal(g.canonical, "1405/10/10");
  assert.equal(g.jy, 1405);
  assert.equal(g.jm, 10);
  assert.equal(g.jd, 10);
  const j = plain(EN.parseDateInput(" ۱۴۰۵-۱۰-۱۰ "));
  assert.equal(EN.ymdOfJalali(j.jy, j.jm, j.jd), "2026-12-31");
  assert.equal(EN.parseDateInput("2026-02-30"), null);
  assert.equal(EN.parseDateInput(""), null);
});

test("client payload builder supports Jalali schedules and opt-in follow-up", () => {
  const EN = loadNotify("en");
  const plain = (x) => JSON.parse(JSON.stringify(x));

  const once = EN.buildPayloadFromValues({ title: "جشن", type: "once", time: "09:00", dateJalali: "۱۴۰۵/۱۰/۱۰", reminders: [0] });
  assert.equal(once.ok, true);
  assert.equal(once.item.date, "2026-12-31");
  assert.equal(once.item.dateJalali, "1405/10/10");
  assert.deepEqual(plain(once.item.reminders), [0]);
  assert.equal(once.item.followUp, undefined, "no follow-up key unless explicitly requested");
  assert.equal(EN.buildPayloadFromValues({ title: "x", type: "once", time: "09:00", dateJalali: "1405/13/01" }).error, "invalid_date");
  assert.equal(EN.buildPayloadFromValues({ title: "x", type: "once", time: "09:00", dateJalali: "1404/12/30" }).error, "invalid_date");
  // Gregorian typed into the date field is converted too.
  const typedGregorian = EN.buildPayloadFromValues({ title: "x", type: "once", time: "09:00", dateJalali: "2026-12-31" });
  assert.equal(typedGregorian.item.date, "2026-12-31");
  assert.equal(typedGregorian.item.dateJalali, "1405/10/10");

  const jm = EN.buildPayloadFromValues({ title: "حقوق", type: "jalali_monthly", time: "09:00", jday: "1" });
  assert.equal(jm.ok, true);
  assert.deepEqual({ jday: jm.item.jday, type: jm.item.type }, { jday: 1, type: "jalali_monthly" });
  assert.equal(EN.buildPayloadFromValues({ title: "x", type: "jalali_monthly", time: "09:00", jday: "0" }).error, "invalid_jalali_day");
  assert.equal(EN.buildPayloadFromValues({ title: "x", type: "jalali_monthly", time: "09:00", jday: "32" }).error, "invalid_jalali_day");

  const jy = EN.buildPayloadFromValues({ title: "بیمه", type: "jalali_yearly", time: "09:00", jm: "12", jd: "30" });
  assert.equal(jy.ok, true);
  assert.deepEqual({ jm: jy.item.jm, jd: jy.item.jd }, { jm: 12, jd: 30 });
  assert.equal(EN.buildPayloadFromValues({ title: "x", type: "jalali_yearly", time: "09:00", jm: "7", jd: "31" }).error, "invalid_jalali_day");
  assert.equal(EN.buildPayloadFromValues({ title: "x", type: "jalali_yearly", time: "09:00", jm: "13", jd: "1" }).error, "invalid_jalali_month");
  assert.equal(EN.buildPayloadFromValues({ title: "x", type: "jalali_yearly", time: "09:00", jm: "1", jd: "0" }).error, "invalid_jalali_day");

  const daily = { title: "دارو", type: "daily", time: "09:00" };
  const fu = EN.buildPayloadFromValues({ ...daily, followUpEnabled: true, followUpInterval: "60", followUpMax: "3" });
  assert.deepEqual(plain(fu.item.followUp), { enabled: true, intervalMinutes: 60, maxCount: 3 });
  const fuOff = EN.buildPayloadFromValues({ ...daily, followUpEnabled: false });
  assert.deepEqual(plain(fuOff.item.followUp), { enabled: false });
  assert.equal(EN.buildPayloadFromValues({ ...daily, followUpEnabled: true, followUpInterval: "45", followUpMax: "3" }).error, "invalid_followup_interval");
  assert.equal(EN.buildPayloadFromValues({ ...daily, followUpEnabled: true, followUpInterval: "60", followUpMax: "11" }).error, "invalid_followup_max");
  assert.equal(EN.buildPayloadFromValues({ ...daily, followUpEnabled: true, followUpInterval: "30", followUpMax: "0" }).error, "invalid_followup_max");
  assert.equal(EN.errorText("invalid_followup_interval").length > 0, true);
  assert.equal(EN.errorText("invalid_jalali_day").length > 0, true);
});

test("client schedule and follow-up labels describe Jalali types and intervals in both languages", () => {
  const EN = loadNotify("en");
  const FA = loadNotify("fa");
  assert.equal(FA.scheduleText({ type: "jalali_monthly", time: "08:00", jday: 5 }), "ماهانه شمسی · روز ۵ هر ماه · 08:00");
  assert.equal(EN.scheduleText({ type: "jalali_monthly", time: "08:00", jday: 5 }), "Monthly (Jalali) · day 5 of each month · 08:00");
  assert.equal(FA.scheduleText({ type: "jalali_yearly", time: "08:00", jm: 10, jd: 10 }), "سالانه شمسی · ۱۰ دی · 08:00");
  assert.equal(EN.scheduleText({ type: "jalali_yearly", time: "08:00", jm: 12, jd: 29 }), "Yearly (Jalali) · 29 Esfand · 08:00");
  assert.equal(FA.scheduleText({ type: "jalali_yearly", time: "08:00", jm: 12, jd: 30 }), "سالانه شمسی · ۳۰ اسفند · 08:00");
  const item = { followUp: { enabled: true, intervalMinutes: 60, maxCount: 3 } };
  assert.equal(FA.followUpText(item), "🔔 پیگیری هر ۱ ساعت تا ۳ بار");
  assert.equal(EN.followUpText(item), "🔔 Follow-up every 1 hour · up to 3 times");
  assert.equal(EN.followUpText({ followUp: { enabled: true, intervalMinutes: 15, maxCount: 1 } }), "🔔 Follow-up every 15 min · up to 1 time");
  assert.equal(FA.followUpText({}), "");
  assert.equal(EN.followUpText({ followUp: { enabled: false, intervalMinutes: 60 } }), "");
  assert.deepEqual(JSON.parse(JSON.stringify(EN.followUpOf(item))), { intervalMinutes: 60, maxCount: 3 });
  assert.equal(EN.followUpOf({ followUp: { enabled: true, intervalMinutes: 99, maxCount: 99 } }).intervalMinutes, 60);
  assert.deepEqual(JSON.parse(JSON.stringify(EN.FOLLOWUP_INTERVALS)), [15, 30, 60, 120, 180, 360, 720, 1440]);
});
