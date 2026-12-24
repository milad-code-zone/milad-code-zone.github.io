import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const GATEWAY = "https://mcz-rahavard.miladcodezone.workers.dev/";
const html = await readFile(new URL("../rahavard/index.html", import.meta.url), "utf8");
const source = await readFile(new URL("../assets/rahavard.js", import.meta.url), "utf8");

test("rahavard launch page posts the key to the gateway Worker, not to GitHub Pages", () => {
  assert.match(html, /<form id="rahavardForm"[^>]*method="GET"[^>]*action="https:\/\/mcz-rahavard\.miladcodezone\.workers\.dev\/"[^>]*target="_blank"/);
  assert.match(html, /<input id="rahavardKey" name="key" type="password"/);
  assert.match(html, /<script src="\/assets\/rahavard\.js" defer><\/script>/);
  assert.match(html, /data-lang="en"/);
  assert.match(html, /data-theme-toggle/);
  assert.match(html, /is_domestic_ip: false/);
  assert.match(html, /rel="noopener"/);
  assert.doesNotMatch(html, /[?&]key=(?!\w*\{)/, "no hard-coded key in the page");
  assert.equal(/https?:\/\/[^/\s"'<>]+:[^/\s"'<>]*@/.test(html), false, "no credentials embedded in URLs");
});

test("home and status pages link to /rahavard/", async () => {
  for (const rel of ["../index.html", "../status/index.html"]) {
    const text = await readFile(new URL(rel, import.meta.url), "utf8");
    assert.match(text, /href="\/rahavard\/"/, rel + " does not link to the gateway");
  }
});

test("launch helper remembers the key locally, opens the gateway, and forgets on request", async () => {
  const store = {};
  const nodes = {
    rahavardForm: { listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } },
    rahavardKey: { value: "", placeholder: "", focused: false, focus() { this.focused = true; } },
    rahavardRemember: { checked: true },
    rahavardForget: { hidden: true, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } },
    rahavardStatus: { textContent: "", attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
  };
  const opened = [];
  const window = {
    MCZ: { t: (fa, en) => en || fa },
    open(url) { opened.push(url); return {}; },
  };
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const document = {
    readyState: "complete",
    getElementById: (id) => nodes[id] || null,
    addEventListener() {},
  };
  vm.runInNewContext(source, { window, document, localStorage, encodeURIComponent });

  nodes.rahavardForm.listeners.submit({ preventDefault() {} }); // empty key: native form flow continues
  assert.equal(opened.length, 0);

  nodes.rahavardKey.value = "  s3cret key/+  ";
  let prevented = false;
  nodes.rahavardForm.listeners.submit({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(opened, [GATEWAY + "?key=s3cret%20key%2F%2B"]);
  assert.equal(store["mcz-rahavard-key"], "s3cret key/+");

  nodes.rahavardForget.listeners.click();
  assert.equal(store["mcz-rahavard-key"], undefined);
  assert.equal(nodes.rahavardKey.value, "");
  assert.equal(nodes.rahavardForget.hidden, true);
});
