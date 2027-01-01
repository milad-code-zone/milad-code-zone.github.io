import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import vm from "node:vm";

const ROOT = new URL("../", import.meta.url);
const read = (rel) => readFile(new URL(rel, ROOT), "utf8");

const SECTION_HREFS = ["/", "/gold/", "/weather/", "/financial/", "/status/", "/memo/", "/research/", "/notify/", "/rahavard/", "/museai/", "/factor/"];
const NAV_PAGES = ["index.html", "status/index.html", "gold/index.html", "weather/index.html", "financial/index.html", "financial/recommendations.html", "memo/index.html", "research/index.html", "notify/index.html", "rahavard/index.html", "museai/index.html"];

test("shared site.js is valid JavaScript, UTF-8 without BOM or mojibake", async () => {
  const buf = await readFile(new URL("assets/site.js", ROOT));
  assert.notDeepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], "site.js must not start with a UTF-8 BOM");
  const src = buf.toString("utf8");
  assert.doesNotThrow(() => new vm.Script(src, { filename: "assets/site.js" }));
  assert.equal(src.includes("\uFFFD"), false, "no replacement characters");
  assert.equal(/Ø|Ù/.test(src), false, "no double-encoded Persian text");
  assert.match(src, /fa: "بازار"/);
  assert.match(src, /fa: "ابزارها"/);
});

test("grouped nav definition contains every section", async () => {
  const src = await read("assets/site.js");
  for (const href of SECTION_HREFS) assert.ok(src.includes(`href: "${href}"`), `site.js nav is missing ${href}`);
});

test("every page with the shared nav has the full fallback link set", async () => {
  for (const page of NAV_PAGES) {
    const html = await read(page);
    const nav = html.match(/<nav class="nav" data-site-nav[\s\S]*?<\/nav>/);
    assert.ok(nav, `${page} has no shared nav`);
    for (const href of SECTION_HREFS) assert.ok(nav[0].includes(`href="${href}"`), `${page} fallback nav is missing ${href}`);
  }
});

test("standalone invoice page links back to the site sections", async () => {
  const html = await read("factor/index.html");
  assert.match(html, /class="mcz-site-links/);
  for (const href of SECTION_HREFS) assert.ok(html.includes(`href="${href}"`), `factor page is missing link ${href}`);
  assert.match(await read("factor/styles.css"), /\.mcz-site-links\b/);
});

test("standalone housing reports keep the full section bar", async () => {
  const pages = ["financial/tehran-house-price.html", ...(await readdir(new URL("financial/archive/", ROOT))).filter((f) => f.endsWith(".html")).map((f) => `financial/archive/${f}`)];
  for (const page of pages) {
    const html = await read(page);
    const bar = html.match(/<!--mcz-bar-->\s*<div class="report-bar"[\s\S]*?<!--\/mcz-bar-->/);
    assert.ok(bar, `${page} has no report bar`);
    for (const href of SECTION_HREFS) assert.ok(bar[0].includes(`href="${href}"`), `${page} report bar is missing ${href}`);
  }
  const publisher = await read("scripts/publish-report.ps1");
  for (const href of SECTION_HREFS) assert.ok(publisher.includes(`href="${href}"`), `publish-report.ps1 report bar is missing ${href}`);
});

test("404 page offers all sections", async () => {
  const html = await read("404.html");
  for (const href of SECTION_HREFS) assert.ok(html.includes(`href="${href}"`), `404 is missing link ${href}`);
});
