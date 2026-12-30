/* Pi sign-in login CSRF (POST /api/pi/auth, POST /api/auth/pi). Real HTTP requests against a booted app: a signed-in
 * victim, a valid Pi token for an attacker's Pi account, and cross-site requests a hostile page can make (fetch with a
 * CORS-safelisted body, an HTML <form enctype=text/plain|urlencoded>). A rejected attack must leave no new cookie, the
 * victim's session, no new account and unchanged Pi links. The legitimate app (Remote.api: X-Requested-With + JSON)
 * keeps signing in, creating and linking. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { piStub } = require("./pi-stub");

const stub = piStub("k-csrf");
let H;
const TOK = (id, username) => `at-secret-${id}-${username}`;
test.before(async () => {
  H = await boot({ piOpts: { env: stub.env, fetch: stub.fetch, jobs: false } });
  // the attacker signs in once, legitimately, so their Pi account already has a Mujtama+ account
  const a = new H.Client(); const r = await a.req("POST", "/api/pi/auth", { accessToken: TOK("att", "attacker_pi") });
  assert.equal(r.status, 200, r.error); assert.equal(r.user.handle, "attacker_pi");
});
test.after(async () => { await H.app.close(); });

const db = () => H.app.ctx.db;
const reset = () => H.app.ctx.rl.w.clear();

/** a raw request with exactly the headers given (no X-Requested-With, Content-Type or Origin unless listed) */
async function raw(path, { body, headers = {}, cookie } = {}) {
  const r = await fetch(H.base + path, { method: "POST", headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers }, body });
  let j = {}; try { j = await r.json(); } catch { j = {}; }
  return { status: r.status, setCookie: r.headers.get("set-cookie"), body: j };
}
async function whoIs(cookie) {
  const r = await fetch(H.base + "/api/me", { headers: { Cookie: cookie } });
  const j = await r.json().catch(() => ({}));
  return r.status === 200 ? j.user?.handle : null;
}
async function snapshot() {
  return {
    users: (await db().get("SELECT COUNT(*) n FROM users")).n,
    links: await db().all("SELECT user_id, pi_uid FROM pi_links ORDER BY user_id"),
    piUids: await db().all("SELECT id, pi_uid FROM users WHERE pi_uid IS NOT NULL ORDER BY id"),
    sessions: (await db().get("SELECT COUNT(*) n FROM sessions")).n
  };
}
let victimSeq = 0;
async function victim() {
  reset();
  const c = new H.Client(); const h = "victim" + (++victimSeq);
  const r = await c.req("POST", "/api/auth/register", { name: "ضحية " + victimSeq, handle: h, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.handle = h;
  return c;
}

const EVIL = "https://evil.example";
const FORM_TEXT = (token) => `{"accessToken":"${token}","x":"="}`; // <form enctype=text/plain> name='{"accessToken":"…","x":"' value='"}'
const ATTACKS = [
  ["fetch text/plain from another site", (t) => ({ body: JSON.stringify({ accessToken: t }), headers: { Origin: EVIL, "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors", "Content-Type": "text/plain;charset=UTF-8" } })],
  ["HTML form enctype=text/plain", (t) => ({ body: FORM_TEXT(t), headers: { Origin: EVIL, "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "Content-Type": "text/plain" } })],
  ["HTML form application/x-www-form-urlencoded", (t) => ({ body: new URLSearchParams({ accessToken: t }).toString(), headers: { Origin: EVIL, "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Content-Type": "application/x-www-form-urlencoded" } })],
  ["JSON with a foreign Origin, no custom header", (t) => ({ body: JSON.stringify({ accessToken: t }), headers: { Origin: EVIL, "Content-Type": "application/json" } })],
  ["no Origin and no custom header", (t) => ({ body: JSON.stringify({ accessToken: t }), headers: { "Content-Type": "application/json" } })],
  ["Sec-Fetch-Site: cross-site, no custom header", (t) => ({ body: JSON.stringify({ accessToken: t }), headers: { "Sec-Fetch-Site": "cross-site", "Content-Type": "text/plain" } })]
];

for (const path of ["/api/pi/auth", "/api/auth/pi"]) {
  for (const [name, mk] of ATTACKS) {
    test(`login CSRF ${path}: ${name} is refused; victim keeps their session, no cookie, no account, links unchanged`, async () => {
      const v = await victim(); const before = await snapshot();
      reset();
      const r = await raw(path, { ...mk(TOK("att", "attacker_pi")), cookie: v.cookie });
      assert.equal(r.status, 403, `${name}: ${r.status} ${JSON.stringify(r.body)}`);
      assert.equal(r.setCookie, null, "no Set-Cookie on a refused attack");
      assert.equal(await whoIs(v.cookie), v.handle, "victim's session still resolves to the victim");
      assert.deepEqual(await snapshot(), before, "no account, session or Pi link created or changed");
    });
  }
  test(`login CSRF ${path}: a fresh attacker Pi account cannot create an account in the victim's browser`, async () => {
    const v = await victim(); const before = await snapshot();
    reset();
    const r = await raw(path, { ...ATTACKS[0][1](TOK("fresh" + path.length, "fresh_pi_" + path.length)), cookie: v.cookie });
    assert.equal(r.status, 403); assert.equal(r.setCookie, null);
    assert.equal(await db().get("SELECT id FROM users WHERE pi_uid=$1", ["uid_fresh" + path.length]), undefined, "no account for the attacker's Pi uid");
    assert.equal(await whoIs(v.cookie), v.handle);
    assert.deepEqual(await snapshot(), before);
  });
}

test("/api/auth/pi refuses link:true explicitly (400) instead of signing in; cross-site link:true is 403", async () => {
  const v = await victim(); const before = await snapshot();
  reset();
  const same = await raw("/api/auth/pi", { body: JSON.stringify({ accessToken: TOK("att", "attacker_pi"), link: true }), headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json" }, cookie: v.cookie });
  assert.equal(same.status, 400, JSON.stringify(same.body)); assert.equal(same.body.code, "bad_request"); assert.equal(same.setCookie, null);
  reset();
  const cross = await raw("/api/auth/pi", { ...ATTACKS[0][1](TOK("att", "attacker_pi")), body: JSON.stringify({ accessToken: TOK("att", "attacker_pi"), link: true }), cookie: v.cookie });
  assert.equal(cross.status, 403); assert.equal(cross.setCookie, null);
  assert.equal(await whoIs(v.cookie), v.handle);
  assert.deepEqual(await snapshot(), before, "nothing linked, created or signed in");
});

test("Pi sign-in with the custom header but a non-JSON body is 415 and changes nothing", async () => {
  const v = await victim(); const before = await snapshot();
  for (const path of ["/api/pi/auth", "/api/auth/pi"]) {
    reset();
    const r = await raw(path, { body: JSON.stringify({ accessToken: TOK("att", "attacker_pi") }), headers: { "X-Requested-With": "mujtama", "Content-Type": "text/plain" }, cookie: v.cookie });
    assert.equal(r.status, 415, path); assert.equal(r.body.code, "unsupported_media_type"); assert.equal(r.setCookie, null);
  }
  assert.equal(await whoIs(v.cookie), v.handle);
  assert.deepEqual(await snapshot(), before);
});

/* ---------- the legitimate app keeps working (Remote.api sends X-Requested-With: mujtama + application/json) ---------- */
test("legit: an existing Pi account signs in via /api/pi/auth", async () => {
  reset();
  const c = new H.Client(); const r = await c.req("POST", "/api/pi/auth", { accessToken: TOK("att", "attacker_pi") });
  assert.equal(r.status, 200, r.error); assert.equal(r.user.handle, "attacker_pi"); assert.ok(c.cookie.startsWith("mp_session="));
  assert.equal(await whoIs(c.cookie), "attacker_pi");
});

test("legit: one-tap account creation via /api/pi/auth, and «حساب جديد» via /api/auth/pi", async () => {
  reset();
  const a = new H.Client(); const r = await a.req("POST", "/api/pi/auth", { accessToken: TOK("newa", "new_a_pi") });
  assert.equal(r.status, 200, r.error); assert.equal(r.created, true); assert.equal(await whoIs(a.cookie), "new_a_pi");
  assert.ok(await db().get("SELECT 1 x FROM pi_links WHERE pi_uid=$1", ["uid_newa"]), "linked to the new account");
  reset();
  const b = new H.Client(); const s = await b.req("POST", "/api/auth/pi", { accessToken: TOK("newb", "new_b_pi") });
  assert.equal(s.status, 200, s.error); assert.equal(s.user.handle, "new_b_pi"); assert.equal(await whoIs(b.cookie), "new_b_pi");
});

test("legit: link a Pi account from Settings; a second account linking the same Pi account gets 409", async () => {
  const v = await victim();
  reset();
  const r = await v.req("POST", "/api/pi/auth", { accessToken: TOK("lnk", "link_pi"), link: true });
  assert.equal(r.status, 200, r.error); assert.equal(r.linked, true); assert.equal(r.user.handle, v.handle);
  assert.deepEqual(await db().get("SELECT user_id, pi_uid FROM pi_links WHERE pi_uid=$1", ["uid_lnk"]), { user_id: (await db().get("SELECT id FROM users WHERE handle=$1", [v.handle])).id, pi_uid: "uid_lnk" });
  assert.equal(await whoIs(v.cookie), v.handle, "linking keeps the same session");
  const w = await victim(); const before = await snapshot();
  reset();
  const c = await w.req("POST", "/api/pi/auth", { accessToken: TOK("lnk", "link_pi"), link: true });
  assert.equal(c.status, 409, JSON.stringify(c)); assert.equal(await whoIs(w.cookie), w.handle);
  assert.deepEqual(await snapshot(), before, "conflict changes nothing");
});

test("legit: the custom header without any Origin header (Node/native client) signs in; JSON with a charset is accepted", async () => {
  reset();
  const r = await raw("/api/pi/auth", { body: JSON.stringify({ accessToken: TOK("att", "attacker_pi") }), headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json; charset=utf-8" } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.match(r.setCookie || "", /^mp_session=/);
  reset();
  const s = await raw("/api/auth/pi", { body: JSON.stringify({ accessToken: TOK("att", "attacker_pi") }), headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" } });
  assert.equal(s.status, 200, JSON.stringify(s.body)); assert.match(s.setCookie || "", /^mp_session=/);
});

test("legit: /api/pi/diag stays a beacon (no custom header, text/plain body)", async () => {
  reset();
  const r = await raw("/api/pi/diag", { body: JSON.stringify({ step: "sdk_loaded" }), headers: { "Content-Type": "text/plain;charset=UTF-8" } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.setCookie, null);
});

/* regression: the custom header only protects these routes while no CORS preflight lets a foreign origin send it */
for (const path of ["/api/pi/auth", "/api/auth/pi"]) {
  test(`CORS regression: OPTIONS ${path} from a foreign origin is 404 with no Access-Control-Allow-Origin / -Credentials`, async () => {
    reset();
    const r = await fetch(H.base + path, { method: "OPTIONS", headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-requested-with,content-type" } });
    await r.text();
    assert.equal(r.status, 404);
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    assert.equal(r.headers.get("access-control-allow-credentials"), null);
  });
}
