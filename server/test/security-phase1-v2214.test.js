/* v2.214 — security phase 1 (account security, authorization, privacy, storage). One test per finding, written so that the
 * pre-fix behaviour fails and the fixed behaviour passes: failure paths and races, not only the happy path.
 * Runs on SQLite (default) and on an isolated PostgreSQL schema (TEST_DATABASE_URL). No production database, no real
 * network: webhooks use an injected DNS lookup, address policy and HTTP transport; Redis is an in-memory fake. */
const test = require("node:test"), assert = require("node:assert"), crypto = require("node:crypto");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http"), { EventEmitter } = require("node:events");
const { boot } = require("./helpers");
const TOTP = require("../lib/totp"), WA = require("../lib/webauthn");
const opt = (p) => { try { return require(p); } catch { return {}; } }; // lets this file run against the pre-fix tree (baseline proof): missing pieces fail their own tests
const NG = opt("../lib/net-guard"), WS = opt("../lib/webhook-secrets");
const { createStorage, containedPath } = require("../lib/storage");
const { sessionCache } = require("../lib/scale");
const { sha, token } = require("../lib/core");

/* ---------- injected network for webhooks ---------- */
const NET = { lookups: [], answer: () => [{ address: "93.184.216.34", family: 4 }], sent: [] };
const fakeLookup = async (host) => { NET.lookups.push(host); return NET.answer(host, NET.lookups.length); };
const fakeTransport = {
  request(opts, cb) { // behaves like node:https.request: resolves the host through opts.lookup, then "connects"
    const req = new EventEmitter(); let body = "";
    req.end = (b) => {
      body = b || "";
      opts.lookup(opts.hostname, {}, (err, address) => {
        if (err) return req.emit("error", err);
        NET.sent.push({ host: opts.hostname, address, servername: opts.servername, headers: opts.headers, body });
        const res = new EventEmitter(); res.statusCode = 200; res.resume = () => { }; cb(res); setImmediate(() => res.emit("end"));
      });
    };
    req.destroy = (e) => req.emit("error", e);
    return req;
  }
};
const WH_KEY = crypto.randomBytes(32).toString("base64url"), WH_KEY_OLD = crypto.randomBytes(32).toString("base64url");
const DEV_ENV = { NODE_ENV: "test", WEBHOOK_SECRET_KEY: WH_KEY };

let H; const db = () => H.app.ctx.db;
const PG = process.env.TEST_DATABASE_URL;
const mk = async (handle) => { H.app.ctx.rl.w.clear(); const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" }); assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle; return c; };
const login = async (handle, extra = {}) => { H.app.ctx.rl.w.clear(); const c = new H.Client(); const r = await c.req("POST", "/api/auth/login", { handle, password: "secret123", ...extra }); c.last = r; return c; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** make one db method throw for SQL matching `re` while fn runs */
async function failing(re, fn, methods = ["get", "all", "run"]) {
  const d = db(), saved = {};
  for (const m of methods) { saved[m] = d[m]; d[m] = (sql, p) => (re.test(sql) ? Promise.reject(new Error("simulated db failure")) : saved[m].call(d, sql, p)); }
  try { return await fn(); } finally { Object.assign(d, saved); }
}
const minorBirth = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 15); return d.toISOString().slice(0, 10); };
const adultBirth = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 30); return d.toISOString().slice(0, 10); };
const setAge = (uid, birth) => db().run("INSERT INTO age_profiles(user_id,birth_date,source,declared_at,changes,updated_at) VALUES($1,$2,'self',$3,0,$3) ON CONFLICT (user_id) DO UPDATE SET birth_date=$2", [uid, birth, new Date().toISOString()]);
const block = (owner, target) => db().run("INSERT INTO user_blocks(owner,target,root,source,created_at) VALUES($1,$2,$1,'direct',$3) ON CONFLICT DO NOTHING", [owner, target, new Date().toISOString()]);
const JOB_BODY = "نبحث عن مطوّر واجهات أمامية بخبرة جيدة في React لبناء لوحة تحكم عربية متجاوبة، مع اختبارات وتوثيق مختصر للتسليم.";
const JOB = { kind: "job", title: "مطوّر واجهات أمامية", body: JOB_BODY, category: "tech", mode: "remote", employment: "full", payType: "monthly", payMin: 800, payMax: 1200 };

test.before(async () => {
  H = await boot({ devapiOpts: { allowPrivateUrls: false, lookup: fakeLookup, transport: fakeTransport, env: DEV_ENV, jobs: false }, cintegrationsOpts: { jobs: false } });
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

/* =========================== 1. age and block checks fail closed =========================== */
test("1 age/block: blocked → 404, not blocked → 200, minor → 403; a failed age or block query refuses with 503 and writes nothing", async () => {
  const poster = await mk("fc_poster"), viewer = await mk("fc_viewer"), kid = await mk("fc_kid");
  await setAge(poster.id, adultBirth()); await setAge(viewer.id, adultBirth()); await setAge(kid.id, minorBirth());
  const j = await poster.req("POST", "/api/jobs", JOB); assert.equal(j.status, 200, j.error);
  await db().run("UPDATE jobs SET status='open' WHERE id=$1", [j.id]);
  // not blocked → visible; minor posting → 403 (the age rule itself still holds)
  assert.equal((await viewer.req("GET", `/api/jobs/${j.id}`)).status, 200);
  assert.equal((await kid.req("POST", "/api/jobs", JOB)).status, 403);
  // block query fails → 503 verify_unavailable, never «not blocked»
  const r1 = await failing(/user_blocks/, () => viewer.req("GET", `/api/jobs/${j.id}`));
  assert.equal(r1.status, 503, "a failed block lookup must not show the job"); assert.equal(r1.code, "verify_unavailable");
  // blocked → hidden
  await block(poster.id, viewer.id);
  assert.equal((await viewer.req("GET", `/api/jobs/${j.id}`)).status, 404);
  // age query fails → 503 and no job row is created
  const before = (await db().get("SELECT COUNT(*) n FROM jobs WHERE poster_id=$1", [viewer.id])).n;
  const r2 = await failing(/age_profiles/, () => viewer.req("POST", "/api/jobs", JOB));
  assert.equal(r2.status, 503, "a failed age lookup must not let a possible minor post"); assert.equal(r2.code, "verify_unavailable");
  assert.equal((await db().get("SELECT COUNT(*) n FROM jobs WHERE poster_id=$1", [viewer.id])).n, before, "nothing written");
  // the same in teams (listed team = adults only)
  const t = await failing(/age_profiles/, () => viewer.req("POST", "/api/teams", { name: "فريق تجربة", visibility: "listed" }));
  assert.equal(t.status, 503);
  assert.equal((await kid.req("POST", "/api/teams", { name: "فريق تجربة", visibility: "listed" })).status, 403);
});

test("1 age/block: tips.blockedBetween and isMinor distinguish «no» from «could not check»", async () => {
  const a = await mk("fc_ta"), b = await mk("fc_tb"); await setAge(a.id, adultBirth());
  const tips = H.app.ctx.services.tips;
  assert.equal(await tips.blockedBetween(a.id, b.id), false);
  await assert.rejects(failing(/user_blocks/, () => tips.blockedBetween(a.id, b.id)), (e) => e.status === 503);
  if (tips.isMinor) { assert.equal(await tips.isMinor(a.id), false); await assert.rejects(failing(/age_profiles/, () => tips.isMinor(a.id)), (e) => e.status === 503); }
});

test("1 age/block: no service swallows an age/block lookup error as «adult» / «not blocked» (static guard over every service)", () => {
  const dir = path.join(__dirname, "../services"), bad = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const lines = fs.readFileSync(path.join(dir, f), "utf8").split("\n");
    lines.forEach((l, i) => {
      if (!/isMinorUser|blockedBetween|user_blocks|minorIds/.test(l)) return;
      if (/catch\s*(\(\s*\w*\s*\))?\s*\{\s*return (false|null|\[\]|new Set\(\));?\s*\}/.test(l) || /\.catch\(\(\)\s*=>\s*(false|null|\[\]|0)\)/.test(l)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, [], "fail-open catch on an age/block check");
});

/* =========================== 2. chat: a pending member reads nothing =========================== */
test("2 chat: a pending group member cannot read, search, preview or download — and can after accepting", async () => {
  const owner = await mk("ch_owner"), friend = await mk("ch_friend"), pend = await mk("ch_pend");
  await friend.req("PUT", `/api/follows/${owner.id}`);
  const g = await owner.req("POST", "/api/chat/groups", { title: "مجموعة سرية", members: [friend.id, pend.id] }); assert.equal(g.status, 200, g.error);
  const cid = g.conversation.id;
  const m = await db().get("SELECT state FROM conversation_members WHERE conv=$1 AND user_id=$2", [cid, pend.id]);
  if (m.state === "accepted") await db().run("UPDATE conversation_members SET state='request' WHERE conv=$1 AND user_id=$2", [cid, pend.id]);
  assert.equal((await owner.req("POST", `/api/chat/conversations/${cid}/messages`, { text: "خطة الإطلاق السرية زمرد" })).status, 200);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(500)]);
  const up = await fetch(H.base + `/api/chat/conversations/${cid}/blobs`, { method: "POST", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/octet-stream", Cookie: owner.cookie, Origin: H.base }, body: png }).then((r) => r.json());
  assert.ok(up.blob?.id, JSON.stringify(up));
  assert.equal((await owner.req("POST", `/api/chat/conversations/${cid}/messages`, { kind: "image", meta: { blob: up.blob.id, mime: up.blob.mime, w: 10, h: 10 } })).status, 200);

  const hist = await pend.req("GET", `/api/chat/conversations/${cid}/messages`);
  assert.equal(hist.status, 200); assert.deepEqual(hist.messages, [], "no history before accepting");
  assert.deepEqual((await pend.req("GET", "/api/chat/search?q=" + encodeURIComponent("زمرد"))).results, [], "no search hit before accepting");
  const row = (await pend.req("GET", "/api/chat/conversations")).conversations.find((c) => c.id === cid);
  assert.ok(row, "the invitation is listed"); assert.equal(row.last, null, "no last-message preview"); assert.equal(row.unread, 0, "no unread count");
  assert.equal((await fetch(H.base + `/api/chat/blobs/${up.blob.id}`, { headers: { Cookie: pend.cookie } })).status, 403, "no attachment download");
  const info = await pend.req("GET", `/api/chat/conversations/${cid}`);
  assert.ok(!JSON.stringify(info).includes("زمرد"), "info leaks no message text");

  assert.equal((await pend.req("POST", `/api/conversations/${cid}/accept`)).ok, true);
  const after = await pend.req("GET", `/api/chat/conversations/${cid}/messages`);
  assert.ok(after.messages.some((x) => x.text === "خطة الإطلاق السرية زمرد"), "history after accepting");
  assert.ok((await pend.req("GET", "/api/chat/search?q=" + encodeURIComponent("زمرد"))).results.length >= 1);
  assert.ok((await pend.req("GET", "/api/chat/conversations")).conversations.find((c) => c.id === cid).last);
  assert.equal((await fetch(H.base + `/api/chat/blobs/${up.blob.id}`, { headers: { Cookie: pend.cookie } })).status, 200);
});

test("2 chat: a 1:1 message request shows the recipient nothing until accepted (no preview, no text, no attachment)", async () => {
  const s = await mk("ch_s"), r = await mk("ch_r");
  const cv = (await s.req("POST", "/api/conversations", { user: r.id })).conversation; assert.equal(cv.request, true);
  await s.req("POST", `/api/chat/conversations/${cv.id}/messages`, { text: "رسالة طلب خاصة ياقوت" });
  assert.deepEqual((await r.req("GET", `/api/chat/conversations/${cv.id}/messages`)).messages, []);
  const row = (await r.req("GET", "/api/chat/conversations")).conversations.find((c) => c.id === cv.id);
  assert.equal(row.last, null); assert.equal(row.unread, 0);
  assert.deepEqual((await r.req("GET", "/api/chat/search?q=" + encodeURIComponent("ياقوت"))).results, []);
  await r.req("POST", `/api/conversations/${cv.id}/accept`);
  assert.ok((await r.req("GET", `/api/chat/conversations/${cv.id}/messages`)).messages.some((x) => x.text.includes("ياقوت")));
});

/* =========================== 3. one-time factors are consumed atomically =========================== */
async function enable2fa(c) {
  const s = await c.req("POST", "/api/security/2fa/setup"); const secret = new URL(s.uri).searchParams.get("secret");
  const e = await c.req("POST", "/api/security/2fa/enable", { code: TOTP.generate(secret) }); assert.equal(e.status, 200, e.error);
  return { secret, backup: e.backupCodes };
}
const nextCode = (secret) => { const step = Math.floor(Date.now() / 30e3) + 1; return TOTP.generate(secret, step * 30e3); };

test("3 TOTP: two parallel logins with the same code → exactly one session", async () => {
  const u = await mk("at_totp"); const { secret } = await enable2fa(u);
  const code = TOTP.generate(secret);
  // use the NEXT step's code when the current one was spent by «enable» (last_step = current step)
  const row = await db().get("SELECT last_step FROM user_2fa WHERE user_id=$1", [u.id]);
  const use = Math.floor(Date.now() / 30e3) <= row.last_step ? nextCode(secret) : code;
  H.app.ctx.rl.w.clear();
  const cs = [new H.Client(), new H.Client(), new H.Client(), new H.Client()];
  const rs = await Promise.all(cs.map((c) => c.req("POST", "/api/auth/login", { handle: "at_totp", password: "secret123", code: use })));
  const ok = rs.filter((r) => r.status === 200).length;
  assert.equal(ok, 1, "one code, one session: " + rs.map((r) => r.status + ":" + (r.code || "")).join(","));
  assert.equal((await db().get("SELECT COUNT(*) n FROM sessions WHERE user_id=$1", [u.id])).n, 2, "enabling session + the one winner");
});

test("3 backup code: parallel logins with one backup code → exactly one session; the code is gone", async () => {
  const u = await mk("at_bk"); const { backup } = await enable2fa(u);
  const cs = Array.from({ length: 5 }, () => new H.Client());
  H.app.ctx.rl.w.clear();
  const rs = await Promise.all(cs.map((c) => c.req("POST", "/api/auth/login", { handle: "at_bk", password: "secret123", code: backup[0] })));
  assert.equal(rs.filter((r) => r.status === 200).length, 1, rs.map((r) => r.status).join(","));
  const left = (await db().get("SELECT backup_codes FROM user_2fa WHERE user_id=$1", [u.id])).backup_codes;
  assert.equal(left.length, 9); assert.ok(!left.includes(sha(backup[0])));
  // another code still works once
  assert.equal((await new H.Client().req("POST", "/api/auth/login", { handle: "at_bk", password: "secret123", code: backup[1] })).status, 200);
});

test("3 checkSecondFactor: the same TOTP code / backup code checked twice at once → accepted once (service level, no hashing delay)", async () => {
  const u = await mk("at_direct"); const { secret, backup } = await enable2fa(u); const sec = H.app.ctx.services.security;
  const user = await db().get("SELECT * FROM users WHERE id=$1", [u.id]);
  const row = await db().get("SELECT last_step FROM user_2fa WHERE user_id=$1", [u.id]);
  const code = Math.floor(Date.now() / 30e3) <= row.last_step ? nextCode(secret) : TOTP.generate(secret);
  const settle = (ps) => Promise.allSettled(ps).then((rs) => rs.filter((r) => r.status === "fulfilled" && r.value === true).length);
  assert.equal(await settle([sec.checkSecondFactor(user, code), sec.checkSecondFactor(user, code), sec.checkSecondFactor(user, code)]), 1, "TOTP code accepted once");
  assert.equal(await settle([sec.checkSecondFactor(user, backup[3]), sec.checkSecondFactor(user, backup[3]), sec.checkSecondFactor(user, backup[3])]), 1, "backup code accepted once");
  const left = (await db().get("SELECT backup_codes FROM user_2fa WHERE user_id=$1", [u.id])).backup_codes; assert.equal(left.length, 9);
  // two DIFFERENT backup codes at once: both accepted, both removed (no lost update)
  assert.equal(await settle([sec.checkSecondFactor(user, backup[4]), sec.checkSecondFactor(user, backup[5])]), 2);
  assert.equal((await db().get("SELECT backup_codes FROM user_2fa WHERE user_id=$1", [u.id])).backup_codes.length, 7, "no lost update");
});

/* software authenticator (real CBOR + ES256) with a UV switch */
function cborEnc(v) {
  const head = (mt, n) => n < 24 ? Buffer.from([mt << 5 | n]) : n < 256 ? Buffer.from([mt << 5 | 24, n]) : Buffer.from([mt << 5 | 25, n >> 8, n & 255]);
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (typeof v === "string") { const b = Buffer.from(v); return Buffer.concat([head(3, b.length), b]); }
  if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cborEnc(k), cborEnc(x)])]);
}
function authenticator(origin, rpId) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }), credId = crypto.randomBytes(16); let count = 0;
  const rpHash = crypto.createHash("sha256").update(rpId).digest(), cd = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin }));
  return {
    id: WA.b64u(credId),
    create(challenge, { uv = true } = {}) {
      const cose = cborEnc(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]));
      const len = Buffer.alloc(2); len.writeUInt16BE(credId.length);
      const authData = Buffer.concat([rpHash, Buffer.from([0x41 | (uv ? 4 : 0)]), Buffer.alloc(4), Buffer.alloc(16), len, credId, cose]);
      return { clientDataJSON: WA.b64u(cd("webauthn.create", challenge)), attestationObject: WA.b64u(cborEnc(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]))) };
    },
    get(challenge, { uv = true, counter } = {}) {
      const c = Buffer.alloc(4); c.writeUInt32BE(counter ?? ++count);
      const authData = Buffer.concat([rpHash, Buffer.from([0x01 | (uv ? 4 : 0)]), c]), client = cd("webauthn.get", challenge);
      const sig = crypto.sign("sha256", Buffer.concat([authData, crypto.createHash("sha256").update(client).digest()]), privateKey);
      return { clientDataJSON: WA.b64u(client), authenticatorData: WA.b64u(authData), signature: WA.b64u(sig) };
    }
  };
}
async function addPasskey(c, auth, opts) {
  const ra = await c.req("POST", "/api/security/reauth", { purpose: "passkey_add", password: "secret123" });
  if (ra.status === 404 && process.env.BASELINE_PROOF === "1") { const o = await c.req("POST", "/api/security/passkeys/options"); return c.req("POST", "/api/security/passkeys", { name: "مفتاح", response: auth.create(o.publicKey.challenge, opts) }); } // pre-fix tree only
  assert.equal(ra.status, 200, ra.error);
  const o = await c.req("POST", "/api/security/passkeys/options", { reauth: ra.reauth }); assert.equal(o.status, 200, o.error);
  return c.req("POST", "/api/security/passkeys", { name: "مفتاح", response: auth.create(o.publicKey.challenge, opts) });
}

test("3 WebAuthn: one challenge used by parallel sign-ins → exactly one session; an old counter is refused", async () => {
  const u = await mk("at_pk"); const auth = authenticator(H.base, "127.0.0.1");
  assert.equal((await addPasskey(u, auth)).status, 200);
  const o = await new H.Client().req("POST", "/api/auth/passkey/options", { handle: "at_pk" });
  const assertion = auth.get(o.publicKey.challenge);
  const rs = await Promise.all(Array.from({ length: 5 }, () => new H.Client().req("POST", "/api/auth/passkey", { id: auth.id, response: assertion })));
  assert.equal(rs.filter((r) => r.status === 200).length, 1, rs.map((r) => r.status).join(","));
  // counter must move forward: a fresh challenge signed with an older counter is refused
  const o2 = await new H.Client().req("POST", "/api/auth/passkey/options", { handle: "at_pk" });
  const old = await new H.Client().req("POST", "/api/auth/passkey", { id: auth.id, response: auth.get(o2.publicKey.challenge, { counter: 1 }) });
  assert.equal(old.status, 401);
});

test("3 WebAuthn: two fresh challenges with the same counter in parallel → one wins (compare-and-set on sign_count)", async () => {
  const u = await mk("at_pk2"); const auth = authenticator(H.base, "127.0.0.1");
  assert.equal((await addPasskey(u, auth)).status, 200);
  const cs = [new H.Client(), new H.Client()];
  const os2 = await Promise.all(cs.map((c) => c.req("POST", "/api/auth/passkey/options", { handle: "at_pk2" })));
  const rs = await Promise.all(cs.map((c, i) => c.req("POST", "/api/auth/passkey", { id: auth.id, response: auth.get(os2[i].publicKey.challenge, { counter: 7 }) })));
  assert.equal(rs.filter((r) => r.status === 200).length, 1, rs.map((r) => r.status).join(","));
});

/* =========================== 4. passkey add/remove needs a fresh re-authentication =========================== */
test("4 passkeys: add and remove refused without re-authentication; a grant is single-use, purpose- and session-bound, short-lived", async () => {
  const u = await mk("ra_user"); const auth = authenticator(H.base, "127.0.0.1");
  assert.equal((await u.req("POST", "/api/security/passkeys/options")).code, "reauth_required", "old session, no proof → refused");
  assert.equal((await u.req("POST", "/api/security/reauth", { purpose: "passkey_add", password: "wrong" })).status, 401);
  const ra = await u.req("POST", "/api/security/reauth", { purpose: "passkey_add", password: "secret123" });
  assert.equal(ra.expiresIn, 300);
  // a grant from another session of the same user is not accepted here
  const other = await login("ra_user");
  assert.equal((await other.req("POST", "/api/security/passkeys/options", { reauth: ra.reauth })).code, "reauth_required", "session-bound");
  // wrong purpose
  const raDel = await u.req("POST", "/api/security/reauth", { purpose: "passkey_remove", password: "secret123" });
  assert.equal((await u.req("POST", "/api/security/passkeys/options", { reauth: raDel.reauth })).code, "reauth_required", "purpose-bound");
  const o = await u.req("POST", "/api/security/passkeys/options", { reauth: ra.reauth }); assert.equal(o.status, 200, o.error);
  assert.equal((await u.req("POST", "/api/security/passkeys/options", { reauth: ra.reauth })).code, "reauth_required", "single use");
  assert.equal((await u.req("POST", "/api/security/passkeys", { name: "x", response: auth.create(o.publicKey.challenge) })).status, 200);
  const pk = (await u.req("GET", "/api/security")).passkeys[0];
  assert.equal((await u.req("DELETE", `/api/security/passkeys/${pk.id}`)).code, "reauth_required", "remove without proof → refused");
  // expired grant
  const late = await u.req("POST", "/api/security/reauth", { purpose: "passkey_remove", password: "secret123" });
  await db().run("UPDATE webauthn_challenges SET expires_at=$1 WHERE challenge=$2", [new Date(Date.now() - 1000).toISOString(), sha(late.reauth)]);
  assert.equal((await u.req("DELETE", `/api/security/passkeys/${pk.id}`, { reauth: late.reauth })).code, "reauth_required", "expired");
  assert.equal((await u.req("GET", "/api/security")).passkeys.length, 1, "still there");
  assert.equal((await u.req("DELETE", `/api/security/passkeys/${pk.id}`, { reauth: raDel.reauth })).status, 200, "fresh grant → removed");
  assert.equal((await u.req("GET", "/api/security")).passkeys.length, 0);
});

/* =========================== 5. user verification =========================== */
test("5 UV: UP=1 UV=0 is never MFA (2FA account asks for the code); UP=1 UV=1 is MFA", async () => {
  const u = await mk("uv_user"); const auth = authenticator(H.base, "127.0.0.1");
  // registration without UV is refused (a passkey that will count as MFA must be created with UV)
  const ra = await u.req("POST", "/api/security/reauth", { purpose: "passkey_add", password: "secret123" });
  const o = await u.req("POST", "/api/security/passkeys/options", { reauth: ra.reauth });
  assert.equal(o.publicKey.authenticatorSelection.userVerification, "required");
  assert.equal((await u.req("POST", "/api/security/passkeys", { name: "x", response: auth.create(o.publicKey.challenge, { uv: false }) })).status, 400);
  assert.equal((await addPasskey(u, auth)).status, 200);
  const { secret } = await enable2fa(u);
  const getOpts = await new H.Client().req("POST", "/api/auth/passkey/options", { handle: "uv_user" });
  assert.equal(getOpts.publicKey.userVerification, "required");
  const noUv = await new H.Client().req("POST", "/api/auth/passkey", { id: auth.id, response: auth.get(getOpts.publicKey.challenge, { uv: false }) });
  assert.equal(noUv.code, "2fa_required", "UV=0 alone does not pass a 2FA account");
  const c = new H.Client(); const o3 = await c.req("POST", "/api/auth/passkey/options", { handle: "uv_user" });
  const withUv = await c.req("POST", "/api/auth/passkey", { id: auth.id, response: auth.get(o3.publicKey.challenge, { uv: true }) });
  assert.equal(withUv.status, 200, withUv.error);
  const s = await db().get("SELECT mfa FROM sessions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1", [u.id]); assert.equal(Number(s.mfa), 1);
  // a non-2FA account signing in with UV=0: allowed (policy unchanged) but the session is NOT marked MFA
  const v = await mk("uv_plain"); const a2 = authenticator(H.base, "127.0.0.1"); assert.equal((await addPasskey(v, a2)).status, 200);
  const c2 = new H.Client(); const o4 = await c2.req("POST", "/api/auth/passkey/options", { handle: "uv_plain" });
  assert.equal((await c2.req("POST", "/api/auth/passkey", { id: a2.id, response: a2.get(o4.publicKey.challenge, { uv: false }) })).status, 200);
  const s2 = await db().get("SELECT mfa FROM sessions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1", [v.id]); assert.equal(Number(s2.mfa), 0);
  void secret;
});

/* =========================== 6. staff 2FA is a property of the session =========================== */
test("6 admin 2FA: password-only session A stays locked after 2FA is enabled elsewhere; MFA session B passes; policy read failure locks", async () => {
  const boss = await mk("mfa_boss"); await db().run("UPDATE users SET role='admin' WHERE id=$1", [boss.id]);
  const A = await login("mfa_boss"); assert.equal(A.last.status, 200);
  const enabler = await login("mfa_boss"); const { secret } = await enable2fa(enabler);
  await db().run("INSERT INTO provider_settings(name,value,updated_at) VALUES('security_policy',$1,$2) ON CONFLICT (name) DO UPDATE SET value=$1", [JSON.stringify({ staff2fa: true, enforceAt: new Date(Date.now() - 1000).toISOString() }), new Date().toISOString()]);
  H.app.ctx.services.security.clearPolicyCache?.();
  const step = Math.floor(Date.now() / 30e3), row = await db().get("SELECT last_step FROM user_2fa WHERE user_id=$1", [boss.id]);
  const code = step <= row.last_step ? nextCode(secret) : TOTP.generate(secret);
  const B = await login("mfa_boss", { code }); assert.equal(B.last.status, 200, B.last.error);
  const meA = await A.req("GET", "/api/me"), meB = await B.req("GET", "/api/me");
  assert.notEqual(meA.user?.role, "admin", "A (password only) must not keep admin powers");
  assert.equal(meB.user?.role, "admin", "B (password + code) keeps admin powers");
  assert.equal((await A.req("GET", "/api/admin/scale")).status >= 400, true);
  // policy cannot be read → locked, and the failure is not cached as «policy off»
  H.app.ctx.services.security.clearPolicyCache?.();
  const meB2 = await failing(/security_policy/, () => B.req("GET", "/api/me"));
  assert.notEqual(meB2.user?.role, "admin", "policy read failure must not grant staff powers");
  assert.equal((await B.req("GET", "/api/me")).user?.role, "admin", "recovers once the policy can be read");
  await db().run("DELETE FROM provider_settings WHERE name='security_policy'"); H.app.ctx.services.security.clearPolicyCache?.();
});

/* =========================== 7. Redis session cache never outranks the database =========================== */
function fakeRedis() {
  const m = new Map(); const r = { m, failDel: false, async get(k) { return m.has(k) ? m.get(k) : null; }, async set(k, v) { m.set(k, v); }, async del(...ks) { if (r.failDel) throw new Error("redis DEL failed"); for (const k of ks) m.delete(k); return ks.length; } };
  return r;
}
const repoOn = (redis, base = db()) => require("../repos/sessions")({ ...base, sessionCache: sessionCache(redis, base, { ttlMs: 60e3, sha, log: { warn: () => { } } }) });
async function seedSession(handle) {
  const u = await mk(handle), t = token(), sid = "s_" + crypto.randomBytes(6).toString("hex");
  await db().run("INSERT INTO sessions(token_hash,user_id,ip,ua,created_at,expires_at,sid,last_seen,mfa) VALUES($1,$2,'127.0.0.1','t',$3,$4,$5,$3,0)", [sha(t), u.id, new Date().toISOString(), new Date(Date.now() + 864e5).toISOString(), sid]);
  return { uid: u.id, t, sid };
}
test("7 session cache: revoke with Redis DEL failing → refused at once on every node (two nodes, one shared Redis)", async () => {
  const redis = fakeRedis(), n1 = repoOn(redis), n2 = repoOn(redis), s = await seedSession("sc_a");
  assert.ok(await n1.userByToken(s.t)); assert.ok(await n2.userByToken(s.t)); assert.equal(redis.m.size, 1, "cached");
  redis.failDel = true;
  await n1.revoke(s.uid, s.sid); // DEL fails: the stale entry stays in Redis
  assert.equal(redis.m.size, 1, "stale entry still in Redis (DEL failed)");
  assert.equal(await n2.userByToken(s.t), undefined, "other node refuses the revoked session");
  assert.equal(await n1.userByToken(s.t), undefined);
  redis.failDel = false;
  // working Redis path
  const s2 = await seedSession("sc_b"); assert.ok(await n1.userByToken(s2.t)); await n2.deleteByToken(s2.t); assert.equal(await n1.userByToken(s2.t), undefined);
});
test("7 session cache: token-hash read failure during revoke, role removal and suspension all take effect immediately", async () => {
  const redis = fakeRedis(), n1 = repoOn(redis), n2 = repoOn(redis), s = await seedSession("sc_c");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [s.uid]);
  assert.equal((await n1.userByToken(s.t)).role, "admin");
  await db().run("UPDATE users SET role='user' WHERE id=$1", [s.uid]);
  assert.equal((await n2.userByToken(s.t)).role, "user", "role change seen on a cache hit");
  await db().run("UPDATE users SET status='suspended' WHERE id=$1", [s.uid]);
  assert.equal((await n1.userByToken(s.t)).status, "suspended", "suspension seen on a cache hit");
  await db().run("UPDATE users SET status='active' WHERE id=$1", [s.uid]);
  // the SELECT of token hashes fails while revoking: DB delete still happens, other nodes refuse
  const base = db(), flaky = { ...base, all: (sql, p) => (/token_hash FROM sessions/.test(sql) ? Promise.reject(new Error("db read failed")) : base.all(sql, p)) };
  const n3 = require("../repos/sessions")({ ...flaky, sessionCache: sessionCache(redis, flaky, { ttlMs: 60e3, sha, log: { warn: () => { } } }) });
  assert.ok(await n2.userByToken(s.t));
  await n3.revokeOthers(s.uid, "keep-none");
  assert.equal(await n2.userByToken(s.t), undefined, "revoked even though the hash lookup failed");
});
test("7 session cache: a DB error on a cache hit fails the request, never serves the cached row", async () => {
  const redis = fakeRedis(), s = await seedSession("sc_d"), base = db();
  const n1 = repoOn(redis); assert.ok(await n1.userByToken(s.t));
  const broken = { ...base, get: () => Promise.reject(new Error("db down")) };
  const n2 = require("../repos/sessions")({ ...broken, sessionCache: sessionCache(redis, broken, { ttlMs: 60e3, sha, log: { warn: () => { } } }) });
  await assert.rejects(n2.userByToken(s.t), /db down/);
});

/* =========================== 8. push goes only to the recipient's own subscription =========================== */
test("8 push: endpoint re-registered to account B never receives A's queued notification", async () => {
  const A = await mk("push_a"), B = await mk("push_b"), sent = [];
  const WP = require("../lib/webpush"), real = WP.sendNotification;
  WP.sendNotification = async (sub, payload) => { sent.push({ endpoint: sub.endpoint, payload }); return { ok: true, status: 201 }; };
  const key = crypto.createECDH("prime256v1"); key.generateKeys();
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/same-device-" + crypto.randomBytes(4).toString("hex"), keys: { p256dh: key.getPublicKey().toString("base64url"), auth: crypto.randomBytes(16).toString("base64url") } };
  try {
    assert.equal((await A.req("POST", "/api/push/subscribe", sub)).ok, true);
    const subA = await db().get("SELECT id FROM push_subscriptions WHERE endpoint=$1", [sub.endpoint]);
    // a notification for A is queued against A's subscription (job payload as enqueuePush builds it)
    const n = { id: "nt_x", user: A.id, kind: "mention", importance: 50, groupKey: "g", ref: "r", at: new Date().toISOString() };
    const job = { did: "dl_x", sub: subA.id, uid: A.id, n, stored: false };
    // the same browser endpoint is now registered by B
    assert.equal((await B.req("POST", "/api/push/subscribe", sub)).ok, true);
    const now = await db().get("SELECT id, user_id FROM push_subscriptions WHERE endpoint=$1", [sub.endpoint]);
    assert.equal(now.user_id, B.id); assert.notEqual(now.id, subA.id, "id rotates on re-assignment");
    const q = H.app.ctx.queue;
    await q.enqueue("notify.push", job);
    await q.enqueue("notify.push", { ...job, did: "dl_z", sub: now.id }); // even pointed at the new id, A's job is not B's
    await q.enqueue("notify.push", { did: "dl_y", sub: subA.id, n, stored: false }); // a pre-v2.214 job (no uid): owner = n.user
    await q.drain(10e3);
    const done = await db().all("SELECT status FROM media_jobs WHERE kind='notify.push' AND status NOT IN ('done')");
    assert.equal(done.filter((r) => r.status === "queued" || r.status === "running").length, 0, "jobs ran");
    assert.equal(sent.length, 0, "nothing delivered to B's endpoint");
  } finally { WP.sendNotification = real; }
});

/* =========================== 9. reset links use a trusted origin only =========================== */
test("9 reset link: a forged Host never reaches the mail; production without PUBLIC_ORIGIN refuses", async () => {
  const u = await mk("rs_user"); await db().run("UPDATE users SET email='rs@example.test', email_verified_at=$1 WHERE id=$2", [new Date().toISOString(), u.id]);
  const saved = { o: process.env.PUBLIC_ORIGIN, e: process.env.NODE_ENV };
  const mails = async () => (await db().all("SELECT payload FROM media_jobs WHERE kind='mail.send' ORDER BY created_at DESC LIMIT 5")).map((r) => JSON.stringify(r.payload));
  const forgot = (host) => fetch(H.base + "/api/auth/forgot", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama", Host: host, "X-Forwarded-Host": host, Origin: H.base }, body: JSON.stringify({ login: "rs_user" }) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  const captured = []; const mail = H.app.ctx.services.mail;
  const realSend = H.app.ctx.mailer.send; H.app.ctx.mailer.send = async (m) => { captured.push(m); return { ok: true }; };
  try {
    process.env.PUBLIC_ORIGIN = "https://mujtama.example";
    H.app.ctx.rl.w.clear(); const r1 = await forgot("evil.attacker.example"); assert.equal(r1.status, 200);
    await H.app.ctx.queue.drain(5000).catch(() => { }); await sleep(50);
    const text = JSON.stringify(captured) + (await mails()).join("");
    assert.ok(!text.includes("evil.attacker.example"), "attacker host never in the mail");
    const tok = await db().get("SELECT COUNT(*) n FROM email_tokens WHERE user_id=$1 AND kind='reset'", [u.id]); assert.ok(Number(tok.n) >= 1, "a token was issued for the trusted link");
    assert.ok(text.includes("https://mujtama.example/#/reset?t="), "trusted origin used");
    // production with no PUBLIC_ORIGIN: refused before lookup (same answer for an unknown account), no token issued
    delete process.env.PUBLIC_ORIGIN; process.env.NODE_ENV = "production";
    const before = (await db().get("SELECT COUNT(*) n FROM email_tokens WHERE user_id=$1", [u.id])).n;
    H.app.ctx.rl.w.clear(); const r2 = await forgot("evil.attacker.example"); assert.equal(r2.status, 503); assert.equal(r2.code, "origin_not_configured");
    const r3 = await fetch(H.base + "/api/auth/forgot", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama", Origin: H.base }, body: JSON.stringify({ login: "nobody_here" }) }).then((r) => r.status);
    assert.equal(r3, 503, "no account enumeration through the error");
    assert.equal((await db().get("SELECT COUNT(*) n FROM email_tokens WHERE user_id=$1", [u.id])).n, before, "no token issued");
    // an invalid PUBLIC_ORIGIN (with a path) is not trusted either
    process.env.PUBLIC_ORIGIN = "https://mujtama.example/path"; H.app.ctx.rl.w.clear();
    assert.equal((await forgot("x")).status, 503);
    void mail;
  } finally {
    H.app.ctx.mailer.send = realSend;
    if (saved.o === undefined) delete process.env.PUBLIC_ORIGIN; else process.env.PUBLIC_ORIGIN = saved.o;
    if (saved.e === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = saved.e;
  }
});

test("9 reset tokens: concurrent «forgot» requests leave exactly ONE usable link (replace-then-insert serialized)", async () => {
  const u = await mk("rs_conc");
  await db().run("UPDATE users SET email='rs-conc@example.test', email_verified_at=$1 WHERE id=$2", [new Date().toISOString(), u.id]);
  const saved = process.env.PUBLIC_ORIGIN; process.env.PUBLIC_ORIGIN = "https://mujtama.example";
  try {
    H.app.ctx.rl.w.clear();
    const rs = await Promise.all([1, 2, 3].map(() => fetch(H.base + "/api/auth/forgot", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama", Origin: H.base }, body: JSON.stringify({ login: "rs_conc" }) }).then((r) => r.status)));
    assert.deepEqual(rs, [200, 200, 200]);
    await H.app.ctx.queue.drain(5000).catch(() => { }); await sleep(50);
    const payloads = (await db().all("SELECT payload FROM media_jobs WHERE kind='mail.send' ORDER BY created_at DESC LIMIT 20")).map((r) => JSON.stringify(r.payload)).filter((p) => p.includes("rs-conc@example.test"));
    const links = payloads.map((p) => /[?&]t=([A-Za-z0-9_-]+)/.exec(p)?.[1]).filter(Boolean);
    assert.equal(links.length, 3, "three mails went out");
    const live = await db().all("SELECT token_hash FROM email_tokens WHERE user_id=$1 AND kind='reset' AND used_at IS NULL", [u.id]);
    assert.equal(live.length, 1, "only one reset link is live after three concurrent requests");
    const results = [];
    for (const t of links) results.push((await fetch(H.base + "/api/auth/reset", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama", Origin: H.base }, body: JSON.stringify({ token: t, password: "newsecret123" }) })).status);
    assert.equal(results.filter((x) => x === 200).length, 1, "exactly one of the mailed links resets the password: " + results.join(","));
  } finally {
    if (saved === undefined) delete process.env.PUBLIC_ORIGIN; else process.env.PUBLIC_ORIGIN = saved;
  }
});

/* =========================== 10. webhook SSRF and DNS rebinding =========================== */
test("10 net-guard: private, loopback, link-local, multicast, reserved, IPv4-mapped/NAT64/6to4 refused; public allowed", () => {
  for (const ip of ["10.0.0.1", "127.0.0.1", "169.254.169.254", "172.16.5.5", "192.168.0.1", "100.64.1.1", "0.0.0.0", "224.0.0.1", "240.0.0.1", "198.18.0.1", "::1", "::", "fe80::1", "fc00::1", "fd00::5", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:a00:1", "64:ff9b::a00:1", "2002:a00:1::1", "2001:db8::1", "ff02::1"]) assert.equal(NG.publicIp(ip), false, ip);
  for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111", "2a00:1450:4001::200e"]) assert.equal(NG.publicIp(ip), true, ip);
});
async function devApp(owner) { const r = await owner.req("POST", "/api/dev/apps", { name: "تطبيق ويبهوك", description: "x", redirectUris: ["https://client.example/cb"], scopes: ["read"] }); assert.equal(r.status, 200, r.error); return r.app; }
const delivery = async (did) => { for (let i = 0; i < 40; i++) { const d = await db().get("SELECT status, last_error FROM devapi_deliveries WHERE id=$1", [did]); if (d && (d.status !== "pending" || d.last_error)) return d; await sleep(25); } return db().get("SELECT status, last_error FROM devapi_deliveries WHERE id=$1", [did]); };
test("10 webhooks: registration refused when any A/AAAA record is private (IPv4 and IPv6); public accepted", async () => {
  const owner = await mk("wh_owner"), app = await devApp(owner);
  NET.answer = () => [{ address: "10.0.0.7", family: 4 }];
  assert.equal((await owner.req("POST", `/api/dev/apps/${app.id}/webhooks`, { url: "https://internal.example/h", events: ["post.created"] })).status, 400);
  NET.answer = () => [{ address: "93.184.216.34", family: 4 }, { address: "fd00::1", family: 6 }];
  assert.equal((await owner.req("POST", `/api/dev/apps/${app.id}/webhooks`, { url: "https://mixed.example/h", events: ["post.created"] })).status, 400, "one private AAAA is enough to refuse");
  NET.answer = () => [{ address: "::ffff:127.0.0.1", family: 6 }];
  assert.equal((await owner.req("POST", `/api/dev/apps/${app.id}/webhooks`, { url: "https://mapped.example/h", events: ["post.created"] })).status, 400);
  assert.equal((await owner.req("POST", `/api/dev/apps/${app.id}/webhooks`, { url: "https://169.254.169.254/latest", events: ["post.created"] })).status, 400, "literal metadata IP");
  NET.answer = () => [{ address: "93.184.216.34", family: 4 }];
  const ok = await owner.req("POST", `/api/dev/apps/${app.id}/webhooks`, { url: "https://hooks.example/h", events: ["post.created"] }); assert.equal(ok.status, 200, ok.error);
  NET.sent.length = 0; NET.lookups.length = 0;
  const did = (await owner.req("POST", `/api/dev/webhooks/${ok.webhook.id}/test`)).delivery; const d = await delivery(did);
  assert.equal(d.status, "ok", JSON.stringify(d));
  assert.equal(NET.sent.length, 1); assert.equal(NET.sent[0].address, "93.184.216.34"); assert.equal(NET.sent[0].servername, "hooks.example", "SNI keeps the host name");
});
test("10 webhooks: DNS flips public → private between registration and send → refused, nothing sent", async () => {
  const owner = await mk("wh_owner2"), app = await devApp(owner);
  NET.answer = () => [{ address: "93.184.216.34", family: 4 }];
  const w = await owner.req("POST", `/api/dev/apps/${app.id}/webhooks`, { url: "https://rebind.example/h", events: ["post.created"] }); assert.equal(w.status, 200);
  NET.answer = () => [{ address: "127.0.0.1", family: 4 }]; NET.sent.length = 0;
  const d = await delivery((await owner.req("POST", `/api/dev/webhooks/${w.webhook.id}/test`)).delivery);
  assert.equal(d.last_error, "address not allowed"); assert.equal(NET.sent.length, 0);
});
test("10 webhooks: DNS flips between the send-time check and the connection → the socket uses the checked address (pinned)", async () => {
  const owner = await mk("wh_owner3"), app = await devApp(owner);
  NET.answer = () => [{ address: "93.184.216.34", family: 4 }];
  const w = await owner.req("POST", `/api/dev/apps/${app.id}/webhooks`, { url: "https://flip.example/h", events: ["post.created"] }); assert.equal(w.status, 200);
  // first lookup of the delivery answers public; any later lookup (a socket re-resolving) would get the internal address
  NET.lookups.length = 0; NET.sent.length = 0; NET.answer = (_h, n) => (n === 1 ? [{ address: "93.184.216.34", family: 4 }] : [{ address: "10.1.1.1", family: 4 }]);
  const d = await delivery((await owner.req("POST", `/api/dev/webhooks/${w.webhook.id}/test`)).delivery);
  assert.equal(d.status, "ok"); assert.equal(NET.lookups.length, 1, "resolved once"); assert.equal(NET.sent[0].address, "93.184.216.34", "connected to the checked address, never 10.1.1.1");
  NET.answer = () => [{ address: "93.184.216.34", family: 4 }];
});
test("10 net-guard.request: real HTTP, pinned address used even for a host name DNS cannot resolve; 3xx not followed", async () => {
  let hits = 0; const srv = http.createServer((req, res) => { hits++; if (req.url === "/redir") { res.writeHead(302, { Location: "http://127.0.0.1:1/" }); return res.end(); } res.end("ok"); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const port = srv.address().port;
  try {
    const r = await NG.request(`http://no-such-host.invalid:${port}/x`, { body: "{}", pinned: { address: "127.0.0.1", family: 4 } });
    assert.equal(r.status, 200); assert.equal(hits, 1);
    const r2 = await NG.request(`http://no-such-host.invalid:${port}/redir`, { body: "{}", pinned: { address: "127.0.0.1", family: 4 } });
    assert.equal(r2.status, 302); assert.equal(hits, 2, "redirect not followed");
  } finally { srv.close(); }
});

/* =========================== 11. webhook signing secrets sealed at rest =========================== */
test("11 secrets: stored sealed (not the secret), signature verifies, tamper/missing key refuse, rotation keeps old secrets usable", async () => {
  const owner = await mk("sec_owner"), app = await devApp(owner); NET.answer = () => [{ address: "93.184.216.34", family: 4 }];
  const w = await owner.req("POST", `/api/dev/apps/${app.id}/webhooks`, { url: "https://sig.example/h", events: ["post.created"] }); assert.equal(w.status, 200);
  const row = await db().get("SELECT secret FROM devapi_webhooks WHERE id=$1", [w.webhook.id]);
  assert.notEqual(row.secret, w.secret); assert.ok(!row.secret.includes(w.secret)); assert.ok(row.secret.startsWith("whk1:"));
  assert.equal((await owner.req("GET", `/api/dev/apps/${app.id}`)).app?.webhooks?.[0]?.secret, undefined, "never returned again");
  NET.sent.length = 0;
  assert.equal((await delivery((await owner.req("POST", `/api/dev/webhooks/${w.webhook.id}/test`)).delivery)).status, "ok");
  const L = require("../lib/devapi-lib"), s = NET.sent[0];
  assert.equal(L.verifySignature(w.secret, s.headers["X-Mujtama-Signature"], s.body), true, "signed with the original secret after decryption");
  // tampered ciphertext → refused, nothing sent
  const parts = row.secret.split(":"); parts[4] = Buffer.from(parts[4], "base64url").map((b, i) => (i === 0 ? b ^ 1 : b)).toString("base64url");
  await db().run("UPDATE devapi_webhooks SET secret=$1 WHERE id=$2", [parts.join(":"), w.webhook.id]); NET.sent.length = 0;
  const t = await delivery((await owner.req("POST", `/api/dev/webhooks/${w.webhook.id}/test`)).delivery);
  assert.match(t.last_error, /signing secret unavailable \(webhook_secret_tampered\)/); assert.equal(NET.sent.length, 0);
  // ciphertext moved to another webhook row does not open (AAD = webhook id)
  assert.throws(() => WS.open(row.secret, "wh_other", DEV_ENV), /authentication/);
  // missing key (production) → no seal, no open
  assert.throws(() => WS.seal("x", "wh", { NODE_ENV: "production" }), (e) => e.code === "webhook_key_missing");
  assert.throws(() => WS.open(row.secret, w.webhook.id, { NODE_ENV: "production" }), (e) => e.code === "webhook_key_missing");
  // rotation: sealed with the old key, opened with NEW + PREVIOUS, then re-sealed with the new key
  const oldEnv = { NODE_ENV: "production", WEBHOOK_SECRET_KEY: WH_KEY_OLD }, rotEnv = { NODE_ENV: "production", WEBHOOK_SECRET_KEY: WH_KEY, WEBHOOK_SECRET_KEY_PREVIOUS: WH_KEY_OLD };
  const sealedOld = WS.seal("whsec_rot", "wh_r", oldEnv);
  assert.deepEqual(WS.open(sealedOld, "wh_r", rotEnv), { plain: "whsec_rot", stale: true });
  assert.throws(() => WS.open(sealedOld, "wh_r", { NODE_ENV: "production", WEBHOOK_SECRET_KEY: WH_KEY }), (e) => e.code === "webhook_key_unknown", "after the window, an old ciphertext with no key is refused, not guessed");
  // service path: an old-key value is used and re-sealed with the current key
  await db().run("UPDATE devapi_webhooks SET secret=$1 WHERE id=$2", [WS.seal(w.secret, w.webhook.id, { NODE_ENV: "x", WEBHOOK_SECRET_KEY: WH_KEY_OLD }), w.webhook.id]);
  const svc = H.app.ctx.services.devapi; const before = DEV_ENV.WEBHOOK_SECRET_KEY_PREVIOUS; DEV_ENV.WEBHOOK_SECRET_KEY_PREVIOUS = WH_KEY_OLD;
  try {
    const stored = (await db().get("SELECT secret FROM devapi_webhooks WHERE id=$1", [w.webhook.id])).secret;
    assert.equal(await svc.signingSecret(w.webhook.id, stored), w.secret);
    const resealed = (await db().get("SELECT secret FROM devapi_webhooks WHERE id=$1", [w.webhook.id])).secret;
    assert.notEqual(resealed, stored); assert.deepEqual(WS.open(resealed, w.webhook.id, { NODE_ENV: "x", WEBHOOK_SECRET_KEY: WH_KEY }), { plain: w.secret, stale: false });
  } finally { if (before === undefined) delete DEV_ENV.WEBHOOK_SECRET_KEY_PREVIOUS; else DEV_ENV.WEBHOOK_SECRET_KEY_PREVIOUS = before; }
  // legacy clear-text rows are sealed in place
  await db().run("UPDATE devapi_webhooks SET secret=$1 WHERE id=$2", ["whsec_legacy_plain", w.webhook.id]);
  assert.ok((await svc.sealLegacySecrets()) >= 1);
  assert.ok((await db().get("SELECT secret FROM devapi_webhooks WHERE id=$1", [w.webhook.id])).secret.startsWith("whk1:"));
});

/* =========================== 12. local storage stays inside its root =========================== */
test("12 storage: traversal, absolute paths and a sibling with the same prefix are refused for read/write/delete; outside files untouched", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mp-trav-")), dir = path.join(root, "storage"), sib = path.join(root, "storage-old");
  fs.mkdirSync(sib); fs.writeFileSync(path.join(sib, "x"), "OUTSIDE"); fs.writeFileSync(path.join(root, "top"), "TOP");
  const st = createStorage(dir, { driver: "local" });
  const keys = ["../storage-old/x", "../top", path.join(sib, "x"), "/etc/hostname", "a/../../storage-old/x", "..", "a//b", "a\\..\\..\\top"];
  for (const k of keys) {
    assert.equal(await st.get(k), null, "read " + k);
    await assert.rejects(st.put(k, Buffer.from("PWNED")), /bad key/, "write " + k);
    await assert.rejects(st.del(k), /bad key/, "delete " + k);
  }
  await assert.rejects(st.list("../storage-old/"), /bad/); await assert.rejects(st.list("../"), /bad/);
  assert.equal(fs.readFileSync(path.join(sib, "x"), "utf8"), "OUTSIDE"); assert.equal(fs.readFileSync(path.join(root, "top"), "utf8"), "TOP");
  assert.deepEqual(fs.readdirSync(root).sort(), ["storage", "storage-old", "top"]);
  // legitimate keys still work
  await st.put("md_ok/a.jpg", Buffer.from("A")); assert.equal(String(await st.get("md_ok/a.jpg")), "A"); assert.equal(await st.del("md_ok/a.jpg"), true);
  assert.throws(() => containedPath(dir, "../storage-old/x")); assert.equal(containedPath(dir, "a/b"), path.join(dir, "a", "b"));
  // the db driver's disk read-through uses the same containment
  const dbst = createStorage(path.join(root, "dbroot"), { driver: "db", db: db(), log: { warn() { }, info() { }, error() { } } });
  assert.equal(await dbst.get("../storage-old/x"), null);
});

/* =========================== PostgreSQL: real parallel connections =========================== */
const pgOnly = { skip: !PG && "needs TEST_DATABASE_URL (PostgreSQL)" };
test("PG: two connections consume one backup code at once → one wins (row lock)", pgOnly, async () => {
  const u = await mk("pg_bk"); const { backup } = await enable2fa(u); const h = sha(backup[2]);
  const { Pool } = require("pg"), pool = new Pool({ connectionString: PG, max: 4 });
  const consume = async () => { const c = await pool.connect(); try { await c.query("BEGIN"); const r = await c.query("SELECT backup_codes FROM user_2fa WHERE user_id=$1 AND enabled=1 FOR UPDATE", [u.id]); const codes = r.rows[0].backup_codes; if (!codes.includes(h)) { await c.query("ROLLBACK"); return false; } await sleep(50); await c.query("UPDATE user_2fa SET backup_codes=$1 WHERE user_id=$2", [JSON.stringify(codes.filter((x) => x !== h)), u.id]); await c.query("COMMIT"); return true; } finally { c.release(); } };
  try { const rs = await Promise.all([consume(), consume(), consume()]); assert.equal(rs.filter(Boolean).length, 1); } finally { await pool.end(); }
});
test("PG: compare-and-set UPDATEs on separate connections — last_step and challenge DELETE succeed once", pgOnly, async () => {
  const u = await mk("pg_cas"); await enable2fa(u);
  const { Pool } = require("pg"), pool = new Pool({ connectionString: PG, max: 6 });
  try {
    const step = 999999999;
    const rs = await Promise.all(Array.from({ length: 6 }, () => pool.query("UPDATE user_2fa SET last_step=$1 WHERE user_id=$2 AND enabled=1 AND (last_step IS NULL OR last_step < $1)", [step, u.id])));
    assert.equal(rs.reduce((n, r) => n + r.rowCount, 0), 1);
    await db().run("INSERT INTO webauthn_challenges(challenge,user_id,kind,expires_at) VALUES('pg-ch',NULL,'auth',$1)", [new Date(Date.now() + 6e4).toISOString()]);
    const ds = await Promise.all(Array.from({ length: 6 }, () => pool.query("DELETE FROM webauthn_challenges WHERE challenge='pg-ch' AND kind='auth'")));
    assert.equal(ds.reduce((n, r) => n + r.rowCount, 0), 1);
  } finally { await pool.end(); }
});

/* =========================== phase 1b (review follow-up): SSE content, passkey counter reset, 2FA enable race =========================== */
function spySends() {
  const rt = H.app.ctx.realtime, real = rt.send, got = [];
  rt.send = (uid, type, data) => { got.push({ uid, type, data: JSON.stringify(data) }); return real.call(rt, uid, type, data); };
  return { got, restore: () => { rt.send = real; } };
}

test("1b SSE: a message to a pending (request) member streams no text — only a content-free nudge; after accepting, full content", async () => {
  const s = await mk("sse_s"), r = await mk("sse_r");
  const cv = (await s.req("POST", "/api/conversations", { user: r.id })).conversation; assert.equal(cv.request, true);
  const spy = spySends();
  try {
    assert.equal((await s.req("POST", "/api/messages", { conv: cv.id, text: "نص سري زمرد" })).status, 200);
    await s.req("POST", `/api/chat/conversations/${cv.id}/messages`, { text: "نص سري فيروز" });
    const toR = spy.got.filter((g) => g.uid === r.id);
    assert.ok(toR.length >= 1, "the pending member is still notified");
    assert.ok(toR.every((g) => !g.data.includes("زمرد") && !g.data.includes("فيروز") && g.type !== "message" && !g.data.includes("\"type\":\"message\"")), JSON.stringify(toR));
    spy.got.length = 0;
    await r.req("POST", `/api/conversations/${cv.id}/accept`);
    await s.req("POST", "/api/messages", { conv: cv.id, text: "بعد القبول عقيق" });
    assert.ok(spy.got.some((g) => g.uid === r.id && g.data.includes("عقيق")), "accepted member receives the content");
  } finally { spy.restore(); }
});

test("1b SSE: a community welcome DM into an existing pending conversation streams no text", async () => {
  const o = await mk("sse_o"), a = await mk("sse_a");
  const cv = (await o.req("POST", "/api/conversations", { user: a.id })).conversation; assert.equal(cv.request, true);
  const cid = (await o.req("POST", "/api/communities", { name: "مجتمع الترحيب السري", desc: "اختبار", topic: "dev" })).community.id;
  assert.equal((await o.req("PUT", `/api/communities/${cid}/welcome`, { text: "ترحيب سري ياقوت" })).status, 200);
  const spy = spySends();
  try {
    H.app.ctx.bus.emit("COMMUNITY_JOINED", { community: cid, actor: a.id });
    for (let i = 0; i < 50 && !spy.got.some((g) => g.uid === a.id); i++) await sleep(20);
    const toA = spy.got.filter((g) => g.uid === a.id);
    assert.ok(toA.length >= 1); assert.ok(toA.every((g) => !g.data.includes("ياقوت")), JSON.stringify(toA));
  } finally { spy.restore(); }
});

test("1b passkey: a stored counter > 0 refuses a counter reset to 0; 0 → 0 still works", async () => {
  const u = await mk("pk_reset"); const auth = authenticator(H.base, "127.0.0.1");
  assert.equal((await addPasskey(u, auth)).status, 200);
  const sign = async (counter) => { const o = await new H.Client().req("POST", "/api/auth/passkey/options", { handle: "pk_reset" }); return new H.Client().req("POST", "/api/auth/passkey", { id: auth.id, response: auth.get(o.publicKey.challenge, { counter }) }); };
  assert.equal((await sign(0)).status, 200, "0 → 0 allowed (authenticator without a counter)");
  assert.equal((await sign(5)).status, 200);
  const k = await db().get("SELECT sign_count FROM passkeys WHERE id=$1", [auth.id]); assert.equal(Number(k.sign_count), 5);
  assert.equal((await sign(0)).status, 401, "5 → 0 refused");
  assert.equal(Number((await db().get("SELECT sign_count FROM passkeys WHERE id=$1", [auth.id])).sign_count), 5, "counter unchanged");
  const pk = await db().get("SELECT public_key, alg FROM passkeys WHERE id=$1", [auth.id]);
  assert.throws(() => WA.verifyAssertion({ response: auth.get("x", { counter: 0 }), challenge: "x", rpId: "127.0.0.1", origins: [H.base], publicKey: pk.public_key, alg: Number(pk.alg), signCount: 5 }), /cloned/);
  assert.doesNotThrow(() => WA.verifyAssertion({ response: auth.get("x", { counter: 0 }), challenge: "x", rpId: "127.0.0.1", origins: [H.base], publicKey: pk.public_key, alg: Number(pk.alg), signCount: 0 }));
  assert.equal((await sign(6)).status, 200, "moving forward still works");
});

test("1b passkey: compare-and-set refuses 0 over a stored counter > 0 even past the verifier (DB level)", async () => {
  const u = await mk("pk_cas"); const auth = authenticator(H.base, "127.0.0.1");
  assert.equal((await addPasskey(u, auth)).status, 200);
  await db().run("UPDATE passkeys SET sign_count=9 WHERE id=$1", [auth.id]);
  const saved = WA.verifyAssertion; WA.verifyAssertion = () => ({ signCount: 0, up: true, uv: true }); // simulate a verifier that lets 0 through
  try {
    const o = await new H.Client().req("POST", "/api/auth/passkey/options", { handle: "pk_cas" });
    const r = await new H.Client().req("POST", "/api/auth/passkey", { id: auth.id, response: auth.get(o.publicKey.challenge, { counter: 0 }) });
    assert.equal(r.status, 401);
  } finally { WA.verifyAssertion = saved; }
  assert.equal(Number((await db().get("SELECT sign_count FROM passkeys WHERE id=$1", [auth.id])).sign_count), 9);
});

test("1b 2FA enable: parallel enables with the same code → exactly one succeeds; its backup codes are the stored ones", async () => {
  const u = await mk("tfa_race");
  const s = await u.req("POST", "/api/security/2fa/setup"); const secret = new URL(s.uri).searchParams.get("secret");
  const code = TOTP.generate(secret);
  const rs = await Promise.all(Array.from({ length: 6 }, () => u.req("POST", "/api/security/2fa/enable", { code })));
  const ok = rs.filter((r) => r.status === 200);
  assert.equal(ok.length, 1, rs.map((r) => r.status).join(","));
  const row = await db().get("SELECT enabled, backup_codes FROM user_2fa WHERE user_id=$1", [u.id]);
  assert.equal(Number(row.enabled), 1);
  assert.deepEqual([...row.backup_codes].sort(), ok[0].backupCodes.map((c) => sha(c)).sort(), "returned codes == stored codes");
  // a second enable after success (same or later code) changes nothing
  const again = await u.req("POST", "/api/security/2fa/enable", { code: nextCode(secret) });
  assert.notEqual(again.status, 200);
  assert.deepEqual([...(await db().get("SELECT backup_codes FROM user_2fa WHERE user_id=$1", [u.id])).backup_codes].sort(), ok[0].backupCodes.map((c) => sha(c)).sort());
});

/* =========================== phase 1c: re-authentication respects 2FA =========================== */
const reauth = (c, body) => c.req("POST", "/api/security/reauth", body);
const grantRows = async (uid) => Number((await db().get("SELECT COUNT(*) n FROM webauthn_challenges WHERE user_id=$1 AND kind LIKE 'reauth:%'", [uid])).n);

test("1c reauth: 2FA on → password alone refused (no grant, add still refused); wrong password / wrong code refused", async () => {
  const u = await mk("rc_pw"); await enable2fa(u);
  const before = await grantRows(u.id);
  const r = await reauth(u, { purpose: "passkey_add", password: "secret123" });
  assert.equal(r.status, 401, "password alone must not pass with 2FA on"); assert.equal(r.reauth, undefined);
  assert.equal(await grantRows(u.id), before, "no grant stored");
  assert.equal((await u.req("POST", "/api/security/passkeys/options")).code, "reauth_required");
  assert.equal((await reauth(u, { purpose: "passkey_add", password: "wrong" })).status, 401);
  assert.equal((await reauth(u, { purpose: "passkey_add", code: "000000" })).status, 401);
  assert.equal((await reauth(u, { purpose: "passkey_add", password: "secret123", code: "000000" })).status, 401);
  assert.equal(await grantRows(u.id), before);
});

test("1c reauth: 2FA on → a valid TOTP code passes and the grant opens passkey registration (real route)", async () => {
  const u = await mk("rc_totp"); const { secret } = await enable2fa(u);
  const r = await reauth(u, { purpose: "passkey_add", code: nextCode(secret) });
  assert.equal(r.status, 200, r.error);
  const o = await u.req("POST", "/api/security/passkeys/options", { reauth: r.reauth }); assert.equal(o.status, 200, o.error);
  const auth = authenticator(H.base, "127.0.0.1");
  assert.equal((await u.req("POST", "/api/security/passkeys", { name: "م", response: auth.create(o.publicKey.challenge) })).status, 200);
});

test("1c reauth: 2FA on → a backup code passes exactly once", async () => {
  const u = await mk("rc_bk"); const { backup } = await enable2fa(u);
  const a = await reauth(u, { purpose: "passkey_add", code: backup[0] }); assert.equal(a.status, 200, a.error);
  H.app.ctx.rl.w.clear();
  assert.equal((await reauth(u, { purpose: "passkey_add", code: backup[0] })).status, 401, "backup code is single-use");
  const left = (await db().get("SELECT backup_codes FROM user_2fa WHERE user_id=$1", [u.id])).backup_codes;
  assert.ok(!left.includes(sha(backup[0])));
});

test("1c reauth: 2FA off → correct password passes; wrong password refused", async () => {
  const u = await mk("rc_off");
  assert.equal((await reauth(u, { purpose: "passkey_add", password: "wrong" })).status, 401);
  assert.equal((await reauth(u, { purpose: "passkey_add", password: "secret123" })).status, 200);
});

test("1c reauth: a failed 2FA-state read refuses (503), never treated as «2FA off»; nothing granted", async () => {
  const u = await mk("rc_dbfail"); await enable2fa(u); const before = await grantRows(u.id);
  const r = await failing(/FROM user_2fa/, () => reauth(u, { purpose: "passkey_add", password: "secret123" }), ["get"]);
  assert.equal(r.status, 503, `got ${r.status} ${r.code}`); assert.equal(r.code, "verify_unavailable");
  assert.equal(await grantRows(u.id), before);
  const v = await mk("rc_dbfail_off"); // even with 2FA off, an unreadable state is not «off»
  assert.equal((await failing(/FROM user_2fa/, () => reauth(v, { purpose: "passkey_add", password: "secret123" }), ["get"])).status, 503);
});

test("1c reauth: an add grant does not remove, a remove grant does not add (2FA account, real routes)", async () => {
  const u = await mk("rc_purpose"); const auth = authenticator(H.base, "127.0.0.1");
  assert.equal((await addPasskey(u, auth)).status, 200);
  const { backup } = await enable2fa(u);
  const pk = (await u.req("GET", "/api/security")).passkeys[0];
  const add = await reauth(u, { purpose: "passkey_add", code: backup[0] }); assert.equal(add.status, 200, add.error);
  H.app.ctx.rl.w.clear();
  const rem = await reauth(u, { purpose: "passkey_remove", code: backup[1] }); assert.equal(rem.status, 200, rem.error);
  assert.equal((await u.req("DELETE", `/api/security/passkeys/${pk.id}`, { reauth: add.reauth })).code, "reauth_required", "add grant cannot remove");
  assert.equal((await u.req("POST", "/api/security/passkeys/options", { reauth: rem.reauth })).code, "reauth_required", "remove grant cannot add");
  assert.equal((await u.req("GET", "/api/security")).passkeys.length, 1);
  assert.equal((await u.req("DELETE", `/api/security/passkeys/${pk.id}`, { reauth: rem.reauth })).status, 200);
});

test("1c cache: 2FA enabled elsewhere (stale «off» in this node's cache) still asks a UV=0 passkey sign-in for the code", async () => {
  const u = await mk("rc_stale"); const auth = authenticator(H.base, "127.0.0.1");
  assert.equal((await addPasskey(u, auth)).status, 200);
  const signIn = async (extra = {}) => { const o = await new H.Client().req("POST", "/api/auth/passkey/options", { handle: "rc_stale" }); return new H.Client().req("POST", "/api/auth/passkey", { id: auth.id, response: auth.get(o.publicKey.challenge, { uv: false }), ...extra }); };
  assert.equal((await signIn()).status, 200, "no 2FA yet: UV=0 signs in (and the old code caches «2FA off»)");
  // another node enables 2FA: the row changes, this node's cache is not told
  await db().run("INSERT INTO user_2fa(user_id,secret,enabled,backup_codes,created_at) VALUES($1,$2,1,$3,$4)", [u.id, TOTP.newSecret(), [], new Date().toISOString()]);
  const r = await signIn(); assert.equal(r.status, 401, "stale cache must not skip the second factor"); assert.equal(r.code, "2fa_required");
  // and the re-auth path never trusts the cache either
  assert.equal((await reauth(u, { purpose: "passkey_add", password: "secret123" })).status, 401);
});
