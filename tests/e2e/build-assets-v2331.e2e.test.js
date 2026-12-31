/* v2.233.1: every static asset folder the client fetches from /assets/<dir>/ must be copied into dist/.
 * In 2.233.0 assets/bg was not, so the «صور» backgrounds got the SPA index.html instead of a webp. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");
const { ensureBuild, ROOT } = require("./harness");

test("build copies assets/bg (photos + thumbnails) into dist", () => {
  ensureBuild();
  const ids = fs.readdirSync(path.join(ROOT, "assets", "bg")).filter(f => f.endsWith(".webp"));
  assert.ok(ids.length >= 5, "assets/bg has the photo backgrounds");
  for (const f of ids) {
    for (const rel of [
      ["assets", "bg", f],
      ["assets", "bg", "t", f]
    ]) {
      const p = path.join(ROOT, "dist", ...rel);
      assert.ok(fs.existsSync(p), rel.join("/") + " missing from dist");
      assert.equal(fs.readFileSync(p).subarray(8, 12).toString("latin1"), "WEBP", rel.join("/") + " is a webp");
    }
  }
});

test("every /assets/<dir>/ referenced by client code exists in dist", () => {
  ensureBuild();
  const dirs = new Set();
  for (const f of fs.readdirSync(ROOT)) {
    if (!/\.(js|html|css)$/.test(f)) continue;
    for (const m of fs.readFileSync(path.join(ROOT, f), "utf8").matchAll(/["'`]\/?assets\/([a-z0-9_-]+)\//gi)) dirs.add(m[1]);
  }
  assert.ok(dirs.has("bg"), "prefs-bgs.js references /assets/bg/");
  for (const d of dirs) assert.ok(fs.existsSync(path.join(ROOT, "dist", "assets", d)), "dist/assets/" + d + " missing");
});
