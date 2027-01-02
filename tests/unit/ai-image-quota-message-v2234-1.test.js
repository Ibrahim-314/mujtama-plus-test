/* v2.234.1 — the background picker shows the server's own explanation for a `quota` refusal (message + remedy). */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..", "..");
const src = fs.readFileSync(path.join(root, "prefs-ui.js"), "utf8");
const body = src.slice(src.indexOf("function aiErr(e)"), src.indexOf("function aiLoad()"));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const aiErr = new Function("esc", "aLink", "aiNames", "ai", body + "; return aiErr;")(esc, () => "", () => "", { info: null });

test("quota: the server's explanation and remedy reach the member, escaped", () => {
  const h = aiErr({ code: "quota", message: "متاح بمفتاح Gemini مدفوع فقط <x>", remedy: "فعّل الفوترة" });
  assert.match(h, /مفتاح Gemini مدفوع/);
  assert.match(h, /فعّل الفوترة/);
  assert.doesNotMatch(h, /<x>|اشحنه هناك/);
});

test("quota without a server message keeps the old line", () => {
  assert.match(aiErr({ code: "quota" }), /رصيدك لدى المزوّد ما يكفي/);
});

test("the request helper and the picker both keep the remedy", () => {
  assert.match(fs.readFileSync(path.join(root, "sync.js"), "utf8"), /e\.remedy = j\.remedy/);
  assert.match(src, /remedy: e\?\.remedy/);
});
