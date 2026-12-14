/* v2.208 «السوق M5-1» — the store accent, client (MPAcc in market-plus-ui.js, run without a DOM) and server (server/lib/store-accent.js):
 *   • the six named accents stay classes (a-violet …) with no inline style: legacy stores render exactly as before
 *   • «#rrggbb» only; anything else (shorthand, alpha, names, CSS, injection) is refused by both twins and never reaches style=
 *   • WCAG 2.x AA for every hex accent: the button fill vs its text, and the link ink vs the light (#f5f4fa) and dark (#17151f) page */
const test = require("node:test"),
  assert = require("node:assert"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const ROOT = path.join(__dirname, "..", "..");
const S = require(path.join(ROOT, "server", "lib", "store-accent.js"));
function load() {
  const window = {};
  const ctx = { window, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "market-plus-ui.js"), "utf8"), ctx);
  return window.MPAcc;
}
const A = load();
const NAMES = ["violet", "teal", "amber", "rose", "blue", "green"];
const BAD = [
  "#12GG45",
  "red",
  "#fff",
  "#0f8b6d;}",
  "#0f8b6dff",
  "0f8b6d",
  " #0f8b6d",
  "#0f8b6d ",
  "#0f8b6d\n",
  "url(x)",
  "expression(alert(1))",
  "#0f8b6d;background:url(//x)",
  "",
  "violet ",
  "Violet",
  "constructor",
  "__proto__",
  "toString"
];

test("named accents: unchanged classes, no inline style, same list on client and server", () => {
  assert.deepEqual(S.ACCENTS, NAMES);
  assert.deepEqual(Object.keys(A.NAMED), NAMES);
  for (const n of NAMES) {
    assert.deepEqual({ ...A.attr(n) }, { cls: "a-" + n, style: "" });
    assert.equal(A.attrs("st-f", n), `class="st-f a-${n}"`);
    assert.equal(S.normAccent(n), n);
    assert.equal(S.readAccent(n), n);
  }
});

test("hex accepted (lower-cased on the server), everything else refused by both twins", () => {
  assert.equal(S.normAccent("#0F8B6D"), "#0f8b6d");
  assert.ok(A.ok("#0F8B6D"));
  assert.equal(A.attr("#0F8B6D").cls, "a-x");
  for (const b of [...BAD, null, undefined, 123, {}, []]) {
    assert.equal(S.isAccent(b), false, "server accepts " + JSON.stringify(b));
    assert.equal(S.normAccent(b), null);
    assert.equal(A.ok(b), false, "client accepts " + JSON.stringify(b));
    assert.deepEqual({ ...A.attr(b) }, { cls: "a-violet", style: "" }, "an invalid value never reaches style=: " + JSON.stringify(b));
  }
  assert.equal(S.readAccent("neon"), "violet");
  assert.equal(S.readAccent("neon", "blue"), "blue");
  assert.equal(S.readAccent("#ABCDEF"), "#abcdef");
});

test("inline style of a hex accent holds only the six custom properties with hex values", () => {
  const st = A.attr("#0f8b6d").style;
  const decl = st.split(";").map(d => d.split(":"));
  assert.deepEqual(
    decl.map(([k]) => k),
    ["--acc", "--acc-bg", "--st", "--st-on", "--sti-l", "--sti-d"]
  );
  for (const [, v] of decl) assert.match(v, /^#[0-9a-f]{6}$/);
});

test("WCAG AA (4.5:1) for every hex accent in light and dark: 4,913 colours on a 17-step grid", () => {
  const steps = Array.from({ length: 17 }, (_, i) => Math.min(255, i * 16)),
    hx = n => n.toString(16).padStart(2, "0");
  let n = 0,
    adjusted = 0;
  for (const r of steps)
    for (const g of steps)
      for (const b of steps) {
        const c = `#${hx(r)}${hx(g)}${hx(b)}`,
          t = A.tokens(c);
        n++;
        if (t.btnAdj) adjusted++; // (no colour passes 4.5:1 on BOTH page colours, so one ink is always adjusted)
        assert.ok(S.contrast(t.btn, t.on) >= 4.5, `button ${c}: ${t.btn} / ${t.on} = ${S.contrast(t.btn, t.on).toFixed(2)}`);
        assert.ok(S.contrast(t.inkL, "#f5f4fa") >= 4.5, `light ink ${c}: ${t.inkL}`);
        assert.ok(S.contrast(t.inkD, "#17151f") >= 4.5, `dark ink ${c}: ${t.inkD}`);
        assert.ok(Math.abs(A.ratio(t.btn, t.on) - S.contrast(t.btn, t.on)) < 1e-9, "client and server compute the same ratio");
      }
  assert.equal(n, 4913);
  assert.ok(adjusted > 0 && adjusted < n);
});

test("the mockup colour #0f8b6d: white 4.3:1 fails, the button shade is darkened to pass; a pale colour keeps dark text", () => {
  assert.ok(S.contrast("#ffffff", "#0f8b6d") < 4.5);
  const t = A.tokens("#0f8b6d");
  assert.equal(t.on, "#ffffff");
  assert.equal(t.btnAdj, true);
  assert.ok(t.btnR >= 4.5);
  const p = A.tokens("#ffd84d");
  assert.equal(p.on, "#15121f");
  assert.equal(p.btn, "#ffd84d");
  assert.equal(p.btnAdj, false);
  assert.equal(A.tokens("#7c3aed").btnAdj, false, "a dark enough colour is used as it is");
});
