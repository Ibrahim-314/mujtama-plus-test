/* User Service + Social Graph: accounts, sessions, Pi authentication, profiles, preferences, follows. */
const { E, str, id, hashPassword, verifyPassword, verifyPasswordAsync, hashPasswordAsync, token, sha, now } = require("../lib/core");
const COLORS = ["#5b2bd6", "#e0559b", "#1f9d8b", "#e88b2a", "#3478f6", "#9b51e0", "#2fa84f", "#d6453a", "#00a3c4", "#7a5af8"];
const SESSION_DAYS = 30;
const HANDLE = /^[a-zA-Z0-9_]{3,24}$/;

module.exports = (ctx) => {
  const { db, bus, rl, config } = ctx;
  const Sessions = require("../repos/sessions")(db);
  const pub = (u) => u && ({ id: u.id, name: u.name, handle: u.handle, bio: u.bio || "", color: u.color, badge: u.badge, creator: !!u.badge, topics: (u.prefs && u.prefs.interests) || [], joinedAt: u.created_at, pinned: u.pinned, role: u.role === "admin" ? "admin" : undefined,
    avatar: u.avatar || null, cover: u.cover || null, verified: u.verified || null, accountType: u.account_type || "person", private: !!u.private, reputation: u.reputation || 0 });

  async function sessionFor(res, user, req, { mfa = false } = {}) {
    const t = token(), sid = require("node:crypto").randomBytes(9).toString("base64url");
    await Sessions.create({ tokenHash: sha(t), userId: user.id, ip: req.ip, ua: (req.headers["user-agent"] || "").slice(0, 200), expiresAt: new Date(Date.now() + SESSION_DAYS * 864e5).toISOString(), sid, mfa });
    ctx.services.identity?.stashCurrent(req, res);
    res.cookie("mp_session", t, { maxAge: SESSION_DAYS * 86400 });
    ctx.services.security?.noteDevice(user, req).catch(() => { });
    return t;
  }
  async function resolve(req) {
    const t = req.cookies.mp_session || (req.headers.authorization || "").replace(/^Bearer /, "");
    if (!t) return null;
    const row = await Sessions.userByToken(t);
    if (!row || row.status !== "active") return null;
    if (row.session_sid && (!row.session_seen || Date.now() - new Date(row.session_seen) > 5 * 60e3)) Sessions.touch(row.session_sid).catch(() => {});
    if (row.role === "admin" || row.role === "moderator") return (await ctx.services.security?.gate?.(row)) || row; // v2.79: staff 2FA policy
    return row;
  }
  /* Admin bootstrap (v2.213, phase 0). Before: the very first real account to sign up became admin. On a host whose database
   * is reset (a fresh DB, a lost volume) that handed the platform to whoever signed up first. Now NO sign-up is ever promoted.
   * The only automatic path is ADMIN_BOOTSTRAP_PI_UID=<Pi uid> (env): the account whose Pi uid was verified server-side by
   * piAuth (Pi Platform /v2/me or the App Studio exchange — never a uid from the request body) becomes admin, only while no
   * admin exists, by one conditional UPDATE (so parallel sign-ins cannot both win). Demo accounts (u_demo*) and developer
   * bots (created without a Pi uid) never qualify. ADMIN_BOOTSTRAP_HANDLE is kept for local development only: ignored when
   * NODE_ENV=production (a handle can be registered by anyone after a reset). Existing admins are untouched. */
  /* v2.213.1: every automatic promotion goes through promoteIfNoAdmin. On PostgreSQL a bare
   * "UPDATE … WHERE NOT EXISTS (admin)" is NOT enough under READ COMMITTED: two transactions promoting two different rows
   * each see a snapshot without the other's uncommitted admin and both succeed. So the check and the update run in one
   * transaction that first takes a transaction-scoped advisory lock (pg_advisory_xact_lock): a second promotion waits until
   * the first commits, then its NOT EXISTS sees that admin and changes nothing. SQLite has a single writer and runs the
   * statement atomically inside db.tx's serialized transaction. */
  const ADMIN_PROMOTE_LOCK = 72130001;
  async function promoteIfNoAdmin(userId, cond = "", params = []) {
    return db.tx(async (t) => {
      if (db.dialect === "postgres") await t.get(`SELECT pg_advisory_xact_lock(${ADMIN_PROMOTE_LOCK}) AS l`);
      const r = await t.run(`UPDATE users SET role='admin' WHERE id=$1 ${cond} AND NOT EXISTS (SELECT 1 FROM users a WHERE a.role='admin')`, [userId, ...params]);
      return !!(r && r.changes);
    });
  }
  async function bootstrapAdmin(userId, verifiedPiUid) {
    const want = String(process.env.ADMIN_BOOTSTRAP_PI_UID || "").trim();
    if (!want || !verifiedPiUid || String(verifiedPiUid) !== want || String(userId).startsWith("u_demo")) return false;
    const ok = await promoteIfNoAdmin(userId, "AND pi_uid=$2 AND role='user' AND COALESCE(status,'active')='active'", [want]);
    if (ok) await ctx.audit?.("admin_bootstrap", userId, "ADMIN_BOOTSTRAP_PI_UID", userId);
    return ok;
  }
  async function createUser({ name, handle, password, piUid }) {
    const u = { id: id("u"), handle, name, color: COLORS[Math.floor(Math.random() * COLORS.length)], created_at: now() };
    await db.run("INSERT INTO users(id,handle,name,color,role,password_hash,pi_uid,prefs,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [u.id, handle, name, u.color, "user", password ? await hashPasswordAsync(password) : null, piUid || null, { onboarded: false, interests: [] }, u.created_at]);
    /* Test fixture only: the legacy test suite (written when the first account became admin) passes
     * createApp({ testFirstAccountAdmin: true }) through test/helpers.js. There is NO environment variable for it, so a
     * deployed server can never turn it on; the production path is covered by test/phase0-v2213.test.js with it off. */
    if (config.testFirstAccountAdmin === true && !config.seedOnly && process.env.NODE_ENV !== "production" && !u.id.startsWith("u_demo"))
      await promoteIfNoAdmin(u.id, "AND NOT EXISTS (SELECT 1 FROM users o WHERE o.id<>$1 AND SUBSTR(o.id,1,6)<>'u_demo' AND (o.created_at < $2 OR (o.created_at = $2 AND o.id < $1)))", [u.created_at]);
    if (!config.seedOnly && process.env.NODE_ENV !== "production") { // local development only (see above)
      const boot = String(process.env.ADMIN_BOOTSTRAP_HANDLE || "").trim();
      if (boot && boot.toLowerCase() === String(handle).toLowerCase() && !u.id.startsWith("u_demo")) {
        if (await promoteIfNoAdmin(u.id)) await ctx.audit?.("admin_bootstrap", u.id, "ADMIN_BOOTSTRAP_HANDLE (dev)", u.id);
      }
    }
    const row = await db.get("SELECT * FROM users WHERE id=$1", [u.id]);
    bus.emit("USER_REGISTERED", { user: row.id });
    return row;
  }

  async function register(req, res) {
    if (!rl.hit("register", req.ip)) throw E.rate();
    const name = str(req.body.name, 50, { required: true, min: 2 }), handle = str(req.body.handle, 24, { required: true });
    const password = req.body.password;
    if (!HANDLE.test(handle)) throw E.bad("اسم المستخدم: حروف إنجليزية وأرقام و _ فقط (٣-٢٤)");
    if (typeof password !== "string" || password.length < 8 || password.length > 200) throw E.bad("كلمة المرور 8 أحرف على الأقل");
    if (await db.get("SELECT 1 x FROM users WHERE LOWER(handle)=LOWER($1)", [handle])) throw E.conflict("اسم المستخدم محجوز");
    const u = await createUser({ name, handle, password });
    await sessionFor(res, u, req);
    return { user: pub(u) };
  }
  async function login(req, res) {
    if (!rl.hit("login", req.ip)) throw E.rate();
    const handle = str(req.body.handle, 24, { required: true });
    if (!rl.hit("login", "h:" + handle.toLowerCase())) throw E.rate(); // v2.154.1: per-account limit too (a botnet rotates IPs)
    const u = await db.get("SELECT * FROM users WHERE LOWER(handle)=LOWER($1)", [handle]);
    /* v2.154.1: one async check (was two synchronous scrypt runs on the main thread on every failure); an unknown handle
     * is checked against a dummy hash so it takes as long as a wrong password. */
    const ok = await verifyPasswordAsync(String(req.body.password || ""), u?.password_hash);
    if (u && !ok) ctx.services.security?.noteFailed?.(u, req); // v2.79: repeated-failure alert
    if (!u || !ok)
      throw new (require("../lib/core").HttpError)(401, "بيانات الدخول غير صحيحة", "bad_credentials");
    if (u.status !== "active") throw E.forbid("الحساب موقوف");
    const mfa = await ctx.services.security.checkSecondFactor(u, req.body.code);
    await sessionFor(res, u, req, { mfa });
    return { user: pub(u) };
  }
  /* v2.82.1: demo sign-in for test copies. Off (404) unless config.demoLogin. Always the same fixed fake account
   * (id u_demo_tester, so it never counts as a "real" account for admin bootstrap), plain user role, no password —
   * it cannot be used to enter anyone else's account. Data is temporary on the test host. */
  async function demoAuth(req, res) {
    if (!config.demoLogin) throw new (require("../lib/core").HttpError)(404, "غير موجود", "not_found");
    if (!rl.hit("login", req.ip)) throw E.rate();
    const DEMO_ID = "u_demo_tester";
    let u = await db.get("SELECT * FROM users WHERE id=$1", [DEMO_ID]);
    if (!u) {
      let handle = "demo_tester";
      while (await db.get("SELECT 1 x FROM users WHERE LOWER(handle)=LOWER($1)", [handle])) handle = "demo_tester" + Math.floor(Math.random() * 999);
      await db.run("INSERT INTO users(id,handle,name,bio,color,role,password_hash,prefs,created_at) VALUES($1,$2,$3,$4,$5,'user',NULL,$6,$7) ON CONFLICT DO NOTHING",
        [DEMO_ID, handle, "حساب تجريبي", "حساب وهمي للتجربة فقط — بياناته مؤقتة", COLORS[0], { onboarded: true, interests: [] }, now()]);
      u = await db.get("SELECT * FROM users WHERE id=$1", [DEMO_ID]);
    }
    if (u.status && u.status !== "active") throw E.forbid("الحساب موقوف");
    await sessionFor(res, u, req, { mfa: true });
    return { user: pub(u), demo: true };
  }
  async function logout(req, res) {
    const t = req.cookies.mp_session; if (t) await Sessions.deleteByToken(t);
    res.cookie("mp_session", "", { maxAge: 0 }); return { ok: true };
  }
  /* Pi Network authentication (spec: Pi last phase). Client gets accessToken from Pi.authenticate();
   * the server verifies it with Pi Platform API GET /v2/me — never trust the client's uid. */
  async function piAuth(req, res) {
    const pi = ctx.services.pi;
    // this route only signs in / creates; linking a Pi account to the current session is POST /api/pi/auth {link:true}
    if (!req.__piVerified && req.body?.link) throw E.bad("ربط حساب Pi يتم من الإعدادات، وليس من هذا المسار");
    let me; // { uid, username } — from the server-side App Studio exchange only (phase 36b), never from the request
    if (req.__piVerified) me = req.__piVerified; // v2.149.11: one-tap create from POST /api/pi/auth (already verified + rate-counted)
    else if (pi?.verify) {
      if (!pi.authEnabled()) throw E.off("تسجيل الدخول بـ Pi غير مفعّل بعد");
      if (!rl.hit("login", req.ip)) throw E.rate();
      me = await pi.verify(str(req.body.accessToken, 4000, { required: true }));
    } else { // Pi service not registered (older builds/tests): Pi Platform /v2/me
      if (!config.piEnabled) throw E.off("تسجيل الدخول بـ Pi غير مفعّل بعد");
      const at = str(req.body.accessToken, 2000, { required: true });
      const r = await fetch(config.piApi + "/v2/me", { headers: { Authorization: "Bearer " + at } });
      if (!r.ok) throw new (require("../lib/core").HttpError)(401, "تعذر التحقق من حساب Pi", "pi_invalid");
      me = await r.json();
    }
    let u = await db.get("SELECT * FROM users WHERE pi_uid=$1", [me.uid]);
    if (!u) {
      let handle = (me.username || "pi_user").replace(/[^a-zA-Z0-9_]/g, "").slice(0, 20) || "pi_user";
      while (await db.get("SELECT 1 x FROM users WHERE LOWER(handle)=LOWER($1)", [handle])) handle = handle.slice(0, 18) + Math.floor(Math.random() * 99);
      u = await createUser({ name: me.username || handle, handle, piUid: me.uid });
    }
    if (!config.seedOnly && (await bootstrapAdmin(u.id, me.uid))) u = await db.get("SELECT * FROM users WHERE id=$1", [u.id]); // verified uid only
    await sessionFor(res, u, req, { mfa: true }); // v2.79: Pi sign-in is strong auth (Pi app unlock + server-verified token)
    return { user: pub(u) };
  }

  async function updateMe(user, b) {
    const name = b.name !== undefined ? str(b.name, 50, { required: true, min: 2 }) : user.name;
    const bio = b.bio !== undefined ? (str(b.bio, 300) || "") : user.bio;
    let pinned = user.pinned;
    if (b.pinned !== undefined) { pinned = b.pinned || null; if (pinned && !(await db.get("SELECT 1 x FROM posts WHERE id=$1 AND author=$2", [pinned, user.id]))) throw E.bad(); }
    await db.run("UPDATE users SET name=$1, bio=$2, pinned=$3 WHERE id=$4", [name, bio, pinned, user.id]);
    ctx.cache.del("card:"); bus.emit("PROFILE_UPDATED", { user: user.id });
    return { user: pub(await db.get("SELECT * FROM users WHERE id=$1", [user.id])) };
  }
  const PREF_KEYS = ["mutedWords", "onboarded", "interests", "interestWeights", "muted", "blocked", "lists", "collections", "drafts", "history", "settings"];
  async function setPrefs(user, b) {
    const raw = JSON.stringify(b || {}); if (raw.length > 200e3) throw E.bad("الإعدادات كبيرة جداً");
    const prefs = { ...(user.prefs || {}) }; for (const k of PREF_KEYS) if (b[k] !== undefined) prefs[k] = b[k];
    if (Array.isArray(prefs.blocked)) { // blocking severs the graph both ways (spec: block)
      for (const x of prefs.blocked) if (typeof x === "string") await db.run("DELETE FROM follows WHERE (src=$1 AND dst=$2) OR (src=$2 AND dst=$1)", [user.id, x]);
    }
    await db.run("UPDATE users SET prefs=$1 WHERE id=$2", [prefs, user.id]);
    ctx.cache.del("feed:" + user.id);
    bus.emit("PREFS_UPDATED", { user: user.id }); // phase 33: protection.sync() reconciles blocks / linked accounts
    return { ok: true };
  }
  async function follow(user, to) {
    if (!rl.hit("follow", user.id)) throw E.rate();
    if (to === user.id) throw E.bad();
    const t = await db.get("SELECT id, prefs, private FROM users WHERE id=$1", [to]); if (!t) throw E.nf();
    const mode = await ctx.policy.followMode(user.id, t); if (!mode) throw E.forbid();
    if (mode === "request" && !(await db.get("SELECT 1 x FROM follows WHERE src=$1 AND dst=$2", [user.id, to]))) {
      const r = await db.run("INSERT INTO follow_requests(src,dst,at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [user.id, to, now()]);
      if (r.changes) await ctx.services.messaging.notify(to, "follow_request", { actor: user.id });
      return "requested";
    }
    const r = await db.run("INSERT INTO follows(src,dst,at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [user.id, to, now()]);
    if (r.changes) bus.emit("USER_FOLLOWED", { from: user.id, to, actor: user.id });
    ctx.cache.del("feed:" + user.id);
  }
  async function unfollow(user, to) { if (!rl.hit("unfollow", user.id)) throw E.rate(); await db.run("DELETE FROM follows WHERE src=$1 AND dst=$2", [user.id, to]); await db.run("DELETE FROM follow_requests WHERE src=$1 AND dst=$2", [user.id, to]); bus.emit("USER_UNFOLLOWED", { from: user.id, to }); ctx.cache.del("feed:" + user.id); }
  async function profile(viewer, handle) {
    const u = await db.get("SELECT * FROM users WHERE LOWER(handle)=LOWER($1)", [handle]); if (!u) throw E.nf();
    const followers = (await db.get("SELECT COUNT(*) n FROM follows WHERE dst=$1", [u.id])).n, following = (await db.get("SELECT COUNT(*) n FROM follows WHERE src=$1", [u.id])).n;
    return { user: { ...pub(u), followers, following, followsYou: viewer ? !!(await db.get("SELECT 1 x FROM follows WHERE src=$1 AND dst=$2", [u.id, viewer.id])) : false } };
  }

  const r = ctx.router, A = ctx.requireUser;
  r.post("/api/auth/register", register);
  r.post("/api/auth/login", login);
  r.post("/api/auth/logout", logout);
  r.post("/api/auth/demo", demoAuth);
  r.post("/api/auth/pi", piAuth, { piLogin: true }); // CSRF header not required: authenticated by the Pi accessToken
  r.get("/api/me", A(async (req) => ({ user: pub(req.user), prefs: req.user.prefs || {} })));
  r.patch("/api/me", A(async (req) => updateMe(req.user, req.body)));
  r.put("/api/me/prefs", A(async (req) => setPrefs(req.user, req.body)));
  r.get("/api/users/:handle", async (req) => profile(req.user, req.params.handle));
  r.put("/api/follows/:id", A(async (req) => ({ ok: true, state: (await follow(req.user, req.params.id)) === "requested" ? "requested" : "following" })));
  r.del("/api/follows/:id", A(async (req) => (await unfollow(req.user, req.params.id), { ok: true })));
  return { resolve, pub, createUser, sessionFor, promoteIfNoAdmin, bootstrapAdmin };
};
