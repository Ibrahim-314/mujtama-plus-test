/* v2.208 «السوق M5-1» — store accent through the existing endpoints (no new route, no migration):
 * PUT /api/market/store/design and PUT /api/market/plus/store accept the six named colours and «#rrggbb», reject anything else
 * with 400 accent_invalid (no silent violet), store hex in lower case in market_stores.accent; the storefront, the store header
 * and the builder read it back; a seller only ever writes their own row; legacy rows read as before. */
const test = require("node:test"),
  assert = require("node:assert");
const { boot } = require("./helpers");
const DAY = 864e5;
let H, sara, omar;
const db = () => H.app.ctx.db;
const mk = async handle => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client();
  const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error);
  c.id = r.user.id;
  c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * DAY).toISOString(), c.id]);
  return c;
};
test.before(async () => {
  H = await boot({ marketOpts: { jobs: false } });
  H.Client.prototype.req = async function (method, path, body) {
    const r = await fetch(H.base + path, {
      method,
      headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", "User-Agent": this.ua, Cookie: this.cookie, Origin: H.base },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const sc = r.headers.get("set-cookie");
    if (sc) this.cookie = sc.split(";")[0];
    const text = await r.text();
    let j = {};
    try {
      j = JSON.parse(text);
    } catch {
      j = { raw: text };
    }
    return { ...j, status: r.status };
  };
  sara = await mk("m51_sara");
  omar = await mk("m51_omar");
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());
const ok = (r, m) => {
  assert.equal(r.status, 200, (m || "") + " " + r.status + " " + r.error);
  return r;
};
const row = async c => (await db().get("SELECT accent FROM market_stores WHERE user_id=$1", [c.id]))?.accent;
const BAD = [
  "#12GG45",
  "red",
  "#fff",
  "#0f8b6d;}",
  "#0f8b6dff",
  "0f8b6d",
  " #0f8b6d",
  "#0f8b6d\n",
  "url(x)",
  "expression(alert(1))",
  "#0f8b6d;background:url(//x)",
  "",
  "__proto__",
  null,
  123,
  ["#0f8b6d"],
  { a: 1 }
];

test("the six named accents save and read back unchanged on both endpoints", async () => {
  for (const n of ["violet", "teal", "amber", "rose", "blue", "green"]) {
    assert.equal(ok(await sara.req("PUT", "/api/market/store/design", { accent: n, design: {} })).store.accent, n);
    assert.equal(await row(sara), n);
    assert.equal(ok(await sara.req("GET", "/api/market/store/front/m51_sara")).store.accent, n);
    ok(await omar.req("PUT", "/api/market/plus/store", { accent: n }));
    assert.equal(ok(await omar.req("GET", "/api/market/plus/store/me")).store.accent, n);
  }
});

test("hex: saved in lower case, read by the storefront, the store header and the builder", async () => {
  const r = ok(await sara.req("PUT", "/api/market/store/design", { accent: "#0F8B6D", design: {} }));
  assert.equal(r.store.accent, "#0f8b6d");
  assert.equal(await row(sara), "#0f8b6d");
  assert.equal(ok(await new H.Client().req("GET", "/api/market/store/front/m51_sara")).store.accent, "#0f8b6d");
  assert.equal(ok(await sara.req("GET", "/api/market/store/design")).store.accent, "#0f8b6d");
  assert.equal(ok(await new H.Client().req("GET", "/api/market/plus/store/m51_sara")).store.accent, "#0f8b6d");
  ok(await omar.req("PUT", "/api/market/plus/store", { accent: "#E8932A", tagline: "x" }));
  assert.equal(await row(omar), "#e8932a");
  // saving something else (no accent in the body) keeps the colour
  ok(await sara.req("PUT", "/api/market/store/design", { tagline: "جديد", design: {} }));
  assert.equal(await row(sara), "#0f8b6d");
  ok(await omar.req("PUT", "/api/market/plus/store", { tagline: "y" }));
  assert.equal(await row(omar), "#e8932a");
});

test("invalid values and injection attempts: 400 accent_invalid on both endpoints, nothing changes (no silent violet)", async () => {
  for (const b of BAD) {
    const a = await sara.req("PUT", "/api/market/store/design", { accent: b, design: {} });
    assert.equal(a.status, 400, "design " + JSON.stringify(b));
    assert.equal(a.code, "accent_invalid");
    assert.match(a.error, /#RRGGBB/);
    const p = await omar.req("PUT", "/api/market/plus/store", { accent: b });
    assert.equal(p.status, 400, "plus " + JSON.stringify(b));
    assert.equal(p.code, "accent_invalid");
  }
  assert.equal(await row(sara), "#0f8b6d");
  assert.equal(await row(omar), "#e8932a");
});

test("permissions: a seller writes only their own store; anonymous is refused", async () => {
  ok(
    await omar.req("PUT", "/api/market/store/design", {
      accent: "#111111",
      userId: sara.id,
      user_id: sara.id,
      handle: "m51_sara",
      sellerId: sara.id,
      design: {}
    })
  );
  ok(await omar.req("PUT", "/api/market/plus/store", { accent: "#222222", userId: sara.id, handle: "m51_sara" }));
  assert.equal(await row(sara), "#0f8b6d", "sara's colour untouched");
  assert.equal(await row(omar), "#222222");
  const anon = new H.Client();
  assert.equal((await anon.req("PUT", "/api/market/store/design", { accent: "#333333", design: {} })).status, 401);
  assert.equal((await anon.req("PUT", "/api/market/plus/store", { accent: "#333333" })).status, 401);
  assert.equal(await row(sara), "#0f8b6d");
});

test("legacy rows: a named colour reads as it was; an unknown stored value reads as the default, as before", async () => {
  await db().run("UPDATE market_stores SET accent='teal' WHERE user_id=$1", [sara.id]);
  assert.equal(ok(await new H.Client().req("GET", "/api/market/store/front/m51_sara")).store.accent, "teal");
  await db().run("UPDATE market_stores SET accent='neon' WHERE user_id=$1", [sara.id]);
  const f = ok(await new H.Client().req("GET", "/api/market/store/front/m51_sara")).store;
  assert.equal(f.accent, "blue", "unknown → the template's default (classic → blue), the pre-M5 behaviour");
  assert.equal(ok(await new H.Client().req("GET", "/api/market/plus/store/m51_sara")).store.accent, "violet");
  await db().run("UPDATE market_stores SET accent='#ABCDEF' WHERE user_id=$1", [sara.id]);
  assert.equal(ok(await sara.req("GET", "/api/market/store/design")).store.accent, "#abcdef");
});
