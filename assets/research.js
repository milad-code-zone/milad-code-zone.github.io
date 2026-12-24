/**
 * Research Hub client for /research/.
 * Reads entries from the mcz-api Cloudflare Worker (KV key research:entries):
 *   GET /api/research?action=list
 *   GET /api/research?action=search&query=<text>
 *   GET /api/research?action=by-tag&tag=<tag>
 * No credentials are stored here; the endpoint is read-only from the browser.
 */
(function () {
  "use strict";

  var API = "https://mcz-api.miladcodezone.workers.dev/api/research";
  var PAGE_SIZE = 8;
  var TIMEOUT_MS = 12000;

  var state = {
    mode: "list", // list | search | tag
    query: "",
    tag: "",
    entries: [],
    allTags: [],
    shown: PAGE_SIZE,
    loading: false,
    error: "",
    loadedOnce: false
  };
  var els = {};

  function M() { return window.MCZ || fallbackMCZ(); }
  function fallbackMCZ() {
    return {
      t: function (fa) { return fa; },
      fmt: function (n) { return String(n); },
      dateTime: function (v) {
        var d = new Date(v);
        return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
      }
    };
  }

  function $(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function safeUrl(value) {
    if (!value) return null;
    try {
      var u = new URL(String(value));
      return (u.protocol === "http:" || u.protocol === "https:") ? u.href : null;
    } catch (e) {
      return null;
    }
  }

  function normalizeEntries(data) {
    if (!data || data.ok !== true || !Array.isArray(data.entries)) return null;
    return data.entries.filter(function (entry) {
      return entry && typeof entry === "object" && typeof entry.title === "string" && entry.title.trim();
    }).map(function (entry) {
      return {
        id: entry.id || "",
        title: entry.title,
        summary: typeof entry.summary === "string" ? entry.summary : "",
        source: typeof entry.source === "string" ? entry.source : "",
        url: safeUrl(entry.url),
        tags: Array.isArray(entry.tags) ? entry.tags.filter(function (t) { return typeof t === "string" && t.trim(); }) : [],
        fetchedAt: typeof entry.fetchedAt === "string" ? entry.fetchedAt : ""
      };
    });
  }

  function uniqueTags(entries) {
    var seen = Object.create(null), tags = [];
    entries.forEach(function (entry) {
      entry.tags.forEach(function (tag) {
        var key = tag.toLowerCase();
        if (!seen[key]) { seen[key] = true; tags.push(tag); }
      });
    });
    return tags.sort(function (a, b) { return a.localeCompare(b, "fa"); });
  }

  function buildUrl() {
    var params = new URLSearchParams();
    if (state.mode === "search" && state.query) {
      params.set("action", "search");
      params.set("query", state.query);
    } else if (state.mode === "tag" && state.tag) {
      params.set("action", "by-tag");
      params.set("tag", state.tag);
    } else {
      params.set("action", "list");
    }
    return API + "?" + params.toString();
  }

  function setLoading(loading) {
    state.loading = loading;
    if (els.results) els.results.setAttribute("aria-busy", String(loading));
    if (els.searchBtn) els.searchBtn.disabled = loading;
    if (els.loadMore) els.loadMore.disabled = loading;
  }

  function fetchJson(url) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    return fetch(url, { method: "GET", headers: { Accept: "application/json" }, signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .finally(function () { if (timer) clearTimeout(timer); });
  }

  function load(options) {
    options = options || {};
    if (state.loading) return Promise.resolve();
    state.error = "";
    renderError();
    setLoading(true);
    renderSkeleton();

    return fetchJson(buildUrl()).then(function (data) {
      var entries = normalizeEntries(data);
      if (entries === null) throw new Error("bad payload");
      state.entries = entries;
      state.shown = PAGE_SIZE;
      state.loadedOnce = true;
      if (state.mode === "list") state.allTags = uniqueTags(entries);
    }).catch(function (err) {
      state.entries = [];
      state.shown = 0;
      state.error = state.query || state.tag
        ? M().t("نتیجه‌ای برای این جست‌وجو به دست نیامد یا سرویس پاسخ نداد.", "No result for this search, or the service did not respond.")
        : M().t("ارتباط با سرویس پژوهش برقرار نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.", "Could not reach the research service. Check your connection and try again.");
      if (window.console && console.warn) console.warn("research load failed:", err);
    }).finally(function () {
      setLoading(false);
      renderAll();
      if (options.focusInput && els.input) els.input.focus();
    });
  }

  function renderSkeleton() {
    if (!els.results) return;
    var cards = "";
    for (var i = 0; i < 3; i++) {
      cards += '<div class="research-card research-card--skeleton" aria-hidden="true">' +
        '<div class="skeleton sk-line sk-line--sm"></div><div class="skeleton sk-line sk-line--lg"></div>' +
        '<div class="skeleton sk-line"></div><div class="skeleton sk-line sk-line--md"></div></div>';
    }
    els.results.innerHTML = cards;
    if (els.empty) els.empty.hidden = true;
    if (els.loadMore) els.loadMore.hidden = true;
  }

  function renderError() {
    if (!els.error) return;
    if (state.error) {
      els.errorText.textContent = state.error;
      els.error.classList.add("show");
    } else {
      els.errorText.textContent = "";
      els.error.classList.remove("show");
    }
  }

  function renderCount() {
    if (!els.count) return;
    var n = state.loading && !state.loadedOnce ? null : state.entries.length;
    var label = n === null
      ? M().t("در حال بارگذاری…", "Loading…")
      : M().t(M().fmt(n) + " پژوهش", M().fmt(n) + (n === 1 ? " entry" : " entries"));
    els.count.innerHTML = '<span class="dot"></span><span>' + esc(label) + "</span>";
  }

  function renderTags() {
    if (!els.tags || !els.tagList) return;
    if (!state.allTags.length) {
      els.tags.hidden = true;
      els.tagList.innerHTML = "";
      return;
    }
    els.tags.hidden = false;
    els.tagList.innerHTML = state.allTags.map(function (tag) {
      var active = state.mode === "tag" && state.tag.toLowerCase() === tag.toLowerCase();
      return '<button class="research-tag' + (active ? " active" : "") + '" type="button" data-tag="' + esc(tag) + '" aria-pressed="' + active + '">' + esc(tag) + "</button>";
    }).join("");
  }

  function cardHtml(entry) {
    var meta = "";
    if (entry.source) meta += '<span class="research-source">' + esc(entry.source) + "</span>";
    if (entry.fetchedAt) meta += '<span class="research-date num">' + esc(M().dateTime(entry.fetchedAt)) + "</span>";
    var tags = entry.tags.length
      ? '<div class="research-card-tags">' + entry.tags.map(function (tag) {
          return '<button class="research-tag research-tag--sm" type="button" data-tag="' + esc(tag) + '">' + esc(tag) + "</button>";
        }).join("") + "</div>"
      : "";
    var link = entry.url
      ? '<a class="research-link" href="' + esc(entry.url) + '" target="_blank" rel="noopener noreferrer">' +
        M().t("مشاهده منبع", "View source") +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 16 16 8M9 8h7v7"/></svg></a>'
      : "";
    return '<article class="research-card">' +
      '<div class="research-card-head"><div class="research-card-meta">' + meta + "</div></div>" +
      "<h3>" + esc(entry.title) + "</h3>" +
      (entry.summary ? '<p class="research-summary">' + esc(entry.summary) + "</p>" : "") +
      '<div class="research-card-foot">' + tags + link + "</div></article>";
  }

  function renderResults() {
    if (!els.results) return;
    if (state.loading && !state.loadedOnce) return; // skeleton already shown
    if (state.error) {
      els.results.innerHTML = "";
      if (els.empty) els.empty.hidden = true;
      if (els.loadMore) els.loadMore.hidden = true;
      return;
    }
    if (!state.entries.length) {
      els.results.innerHTML = "";
      if (els.empty) {
        els.empty.hidden = false;
        var filtered = state.mode === "search" || state.mode === "tag";
        els.emptyTitle.textContent = filtered
          ? M().t("پژوهشی با این فیلتر پیدا نشد", "No research matches this filter")
          : M().t("هنوز پژوهشی ثبت نشده", "No research entries yet");
        els.emptyText.textContent = filtered
          ? M().t("عبارت دیگری را جست‌وجو کن یا فیلتر برچسب را بردار.", "Try another search phrase or clear the tag filter.")
          : M().t("به‌محض افزودن نخستین مدخل به مخزن پژوهش، همین‌جا نمایش داده می‌شود. برای انتشار اولین مورد از API با action=add استفاده کن.", "New entries appear here as soon as they are added to the research store. Use the API action=add to publish the first one.");
      }
      if (els.loadMore) els.loadMore.hidden = true;
      return;
    }
    if (els.empty) els.empty.hidden = true;
    var slice = state.entries.slice(0, state.shown);
    els.results.innerHTML = slice.map(cardHtml).join("");
    if (els.loadMore) {
      var remaining = state.entries.length - slice.length;
      els.loadMore.hidden = remaining <= 0;
      if (remaining > 0) {
        var next = Math.min(PAGE_SIZE, remaining);
        els.loadMore.textContent = M().t(
          "نمایش " + M().fmt(next) + " مورد دیگر (" + M().fmt(remaining) + " باقی‌مانده)",
          "Show " + M().fmt(next) + " more (" + M().fmt(remaining) + " remaining)"
        );
      }
    }
  }

  function renderUpdated() {
    if (!els.updated) return;
    var stamp = "";
    if (state.entries.length) {
      var times = state.entries.map(function (e) { return Date.parse(e.fetchedAt); }).filter(function (n) { return isFinite(n); });
      if (times.length) stamp = new Date(Math.max.apply(null, times)).toISOString();
    }
    els.updated.textContent = stamp ? M().t("آخرین مدخل: " + M().dateTime(stamp), "Latest entry: " + M().dateTime(stamp)) : "";
  }

  function renderAll() {
    renderCount();
    renderTags();
    renderError();
    renderResults();
    renderUpdated();
    if (els.clearBtn) els.clearBtn.hidden = !(state.mode === "search" || state.mode === "tag");
  }

  function applySearch(query) {
    var q = String(query || "").trim();
    if (!q) {
      state.mode = "list"; state.query = ""; state.tag = "";
    } else {
      state.mode = "search"; state.query = q; state.tag = "";
    }
    return load({ focusInput: false });
  }

  function applyTag(tag) {
    var t = String(tag || "").trim();
    if (!t) return load();
    var same = state.mode === "tag" && state.tag.toLowerCase() === t.toLowerCase();
    state.mode = same ? "list" : "tag";
    state.tag = same ? "" : t;
    state.query = "";
    if (els.input) els.input.value = "";
    return load();
  }

  function bind() {
    if (!els.searchBtn) return;
    if (els.form) {
      els.form.addEventListener("submit", function (e) { e.preventDefault(); applySearch(els.input.value); });
    } else {
      els.searchBtn.addEventListener("click", function () { applySearch(els.input.value); });
    }
    if (els.clearBtn) {
      els.clearBtn.addEventListener("click", function () {
        if (els.input) els.input.value = "";
        state.mode = "list"; state.query = ""; state.tag = "";
        load({ focusInput: true });
      });
    }
    if (els.retryBtn) {
      els.retryBtn.addEventListener("click", function () { load(); });
    }
    if (els.loadMore) {
      els.loadMore.addEventListener("click", function () {
        if (state.loading) return;
        state.shown += PAGE_SIZE;
        renderResults();
      });
    }
    if (els.tagList) {
      els.tagList.addEventListener("click", function (e) {
        var btn = e.target && e.target.closest ? e.target.closest("[data-tag]") : null;
        if (btn) applyTag(btn.getAttribute("data-tag"));
      });
    }
    if (els.results) {
      els.results.addEventListener("click", function (e) {
        var btn = e.target && e.target.closest ? e.target.closest("[data-tag]") : null;
        if (btn) { e.preventDefault(); applyTag(btn.getAttribute("data-tag")); }
      });
    }
    document.addEventListener("mcz:lang", function () {
      if (els.input) els.input.placeholder = M().t("جست‌وجو در عنوان، خلاصه، منبع یا برچسب…", "Search title, summary, source or tag…");
      renderAll();
    });
  }

  function init() {
    els = {
      form: $("researchForm"),
      input: $("researchSearchInput"),
      searchBtn: $("researchSearchBtn"),
      clearBtn: $("researchClearBtn"),
      tags: $("researchTags"),
      tagList: $("researchTagList"),
      results: $("researchResults"),
      empty: $("researchNoResults"),
      emptyTitle: $("researchEmptyTitle"),
      emptyText: $("researchEmptyText"),
      error: $("researchError"),
      errorText: $("researchErrorText"),
      retryBtn: $("researchRetryBtn"),
      loadMore: $("researchLoadMore"),
      count: $("researchCount"),
      updated: $("researchUpdated")
    };
    if (!els.searchBtn || !els.input || !els.results || !els.empty) return;
    bind();
    // load() shows the skeleton immediately, then fetches.
    load();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  // Small read-only surface for offline tests and debugging.
  window.MCZResearch = {
    state: state,
    buildUrl: buildUrl,
    normalizeEntries: normalizeEntries,
    safeUrl: safeUrl,
    cardHtml: cardHtml,
    applySearch: applySearch,
    applyTag: applyTag,
    load: load
  };
})();
