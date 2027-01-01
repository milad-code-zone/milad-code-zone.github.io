import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const GATEWAY = "https://mcz-museai.miladcodezone.workers.dev/";
const html = await readFile(new URL("../museai/index.html", import.meta.url), "utf8");
const source = await readFile(new URL("../assets/museai.js", import.meta.url), "utf8");

test("museai launch page posts the key to the gateway Worker, not to GitHub Pages", () => {
  assert.match(html, /<form id="museaiForm"[^>]*method="GET"[^>]*action="https:\/\/mcz-museai\.miladcodezone\.workers\.dev\/"[^>]*target="_blank"/);
  assert.match(html, /<input id="museaiKey" name="key" type="password"/);
  assert.match(html, /<script src="\/assets\/museai\.js" defer><\/script>/);
  assert.match(html, /data-lang="en"/);
  assert.match(html, /data-theme-toggle/);
  assert.match(html, /auth\.meta\.ai/);
  assert.match(html, /rel="noopener"/);
  assert.doesNotMatch(html, /[?&]key=(?!\w*\{)/, "no hard-coded key in the page");
  assert.equal(/https?:\/\/[^/\s"'<>]+:[^/\s"'<>]*@/.test(html), false, "no credentials embedded in URLs");
});

test("home page links to /museai/ via nav source", async () => {
  const nav = await readFile(new URL("../assets/site.js", import.meta.url), "utf8");
  assert.match(nav, /href: "\/museai\/"/);
});

test("museai launch helper remembers the key locally, opens the gateway, and forgets on request", async () => {
  const store = {};
  const nodes = {
    museaiForm: { listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } },
    museaiKey: { value: "", placeholder: "", focused: false, focus() { this.focused = true; } },
    museaiRemember: { checked: true },
    museaiForget: { hidden: true, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } },
    museaiStatus: { textContent: "", attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
  };
  const opened = [];
  const window = { MCZ: { t: (fa, en) => en || fa }, open(url) { opened.push(url); return {}; } };
  const localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const document = { readyState: "complete", getElementById: (id) => nodes[id] || null, addEventListener() {} };
  vm.runInNewContext(source, { window, document, localStorage, encodeURIComponent });

  nodes.museaiForm.listeners.submit({ preventDefault() {} });
  assert.equal(opened.length, 0);

  nodes.museaiKey.value = "  s3cret key/+  ";
  let prevented = false;
  nodes.museaiForm.listeners.submit({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(opened, [GATEWAY + "?key=s3cret%20key%2F%2B"]);
  assert.equal(store["mcz-museai-key"], "s3cret key/+");

  nodes.museaiForget.listeners.click();
  assert.equal(store["mcz-museai-key"], undefined);
  assert.equal(nodes.museaiKey.value, "");
  assert.equal(nodes.museaiForget.hidden, true);
});
