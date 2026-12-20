/* Security Service (Phase 4): two-factor (TOTP + backup codes), passkeys (WebAuthn), session &
 * device management, new-device alerts, security score. Secrets never leave the server except the
 * one-time TOTP enrolment secret shown to its owner. */
const crypto = require("node:crypto");
const { E, HttpError, str, sha, now, verifyPassword } = require("../lib/core");
const TOTP = require("../lib/totp"), WA = require("../lib/webauthn");
const { failClosed } = require("../lib/fail-closed");
const Sessions = require("../repos/sessions");

module.exports = (ctx) => {
  const { db, router: R, rl, config } = ctx; const S = Sessions(db);
  const need2fa = () => new HttpError(401, "أدخل رمز التحقق من تطبيق المصادقة", "2fa_required");
  const rp = (req) => {
    const origin = req.headers.origin || `${config.secureCookies ? "https" : "http"}://${req.headers.host}`;
    const rpId = config.rpId || new URL(origin).hostname;
    const origins = config.origins || [origin];
    return { rpId, origins };
  };
  const newCodes = () => Array.from({ length: 10 }, () => crypto.randomBytes(5).toString("hex").replace(/(.{5})/, "$1-"));

  async function twoFactor(userId) { return db.get("SELECT * FROM user_2fa WHERE user_id=$1", [userId]); }
  /* Called by the login flow: throws 2fa_required / bad code when a second factor is enrolled. */
  async function checkSecondFactor(user, code) {
    const t = await twoFactor(user.id); if (!t || !t.enabled) return false;
    if (!code) throw need2fa();
    if (!rl.hit("login", "2fa:" + user.id)) throw E.rate();
    const c = String(code).trim().toLowerCase();
    /* v2.214 (security phase 1): a code counts only when THIS request consumed it. TOTP: compare-and-set on last_step (two
     * parallel requests with the same code → one UPDATE changes the row, the other changes nothing and is refused). Backup
     * code: removed by an atomic consume (useBackupCode); the session is issued only after the consume succeeded. */
    const st = TOTP.verify(t.secret, c, { lastStep: t.last_step ?? null });
    if (st !== null) {
      const r = await db.run("UPDATE user_2fa SET last_step=$1 WHERE user_id=$2 AND enabled=1 AND (last_step IS NULL OR last_step < $1)", [st, user.id]);
      if (r.changes === 1) return true;
      throw new HttpError(401, "رمز التحقق استُخدم للتو، انتظر الرمز التالي", "2fa_invalid");
    }
    const h = sha(c.replace(/\s/g, ""));
    if ((t.backup_codes || []).includes(h) && (await useBackupCode(user.id, h))) { ctx.audit("2fa_backup_used", user.id, null, user.id); return true; }
    throw new HttpError(401, "رمز التحقق غير صحيح", "2fa_invalid");
  }
  /** atomically remove one backup code; true only for the request that removed it. PostgreSQL: row lock (SELECT … FOR UPDATE)
   * inside a transaction. SQLite: compare-and-set on the stored list (one writer; the UPDATE only applies to the exact list
   * that was read, so a second request that read the same list changes nothing). */
  async function useBackupCode(userId, h) {
    if (db.dialect === "postgres") return db.tx(async (x) => {
      const row = await x.get("SELECT backup_codes FROM user_2fa WHERE user_id=$1 AND enabled=1 FOR UPDATE", [userId]);
      const codes = row?.backup_codes || []; if (!codes.includes(h)) return false;
      return (await x.run("UPDATE user_2fa SET backup_codes=$1 WHERE user_id=$2", [codes.filter((v) => v !== h), userId])).changes === 1;
    });
    for (let i = 0; i < 5; i++) {
      const row = await db.get("SELECT backup_codes FROM user_2fa WHERE user_id=$1 AND enabled=1", [userId]);
      const codes = row?.backup_codes || []; if (!codes.includes(h)) return false;
      const r = await db.run("UPDATE user_2fa SET backup_codes=$1 WHERE user_id=$2 AND backup_codes=$3", [codes.filter((v) => v !== h), userId, codes]);
      if (r.changes === 1) return true; // otherwise the list changed under us: read again
    }
    return false;
  }
  /* New-device alert: fingerprint = UA family + /24 network. First device is silent. */
  async function noteDevice(user, req) {
    const ua = (req.headers["user-agent"] || "").replace(/[\d.]+/g, "").slice(0, 120);
    const net = String(req.ip || "").replace(/^::ffff:/, "").split(".").slice(0, 3).join(".");
    const fp = sha(ua + "|" + net).slice(0, 32);
    const known = await db.get("SELECT 1 x FROM known_devices WHERE user_id=$1 AND fingerprint=$2", [user.id, fp]);
    if (known) return db.run("UPDATE known_devices SET last_seen=$1 WHERE user_id=$2 AND fingerprint=$3", [now(), user.id, fp]);
    const any = await db.get("SELECT 1 x FROM known_devices WHERE user_id=$1", [user.id]);
    await db.run("INSERT INTO known_devices(user_id,fingerprint,first_seen,last_seen) VALUES($1,$2,$3,$4)", [user.id, fp, now(), now()]);
    if (any) { await ctx.services.messaging.notify(user.id, "security_login", { ref: describeUA(req.headers["user-agent"]) }); ctx.audit("new_device_login", user.id, describeUA(req.headers["user-agent"]), user.id); }
  }
  const describeUA = (ua = "") => {
    const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "جهاز";
    const br = /PiBrowser|(?:^|\s)Pi(?:\/[\d.]+)?\s*$/.test(ua) ? /* v2.149.12 */ "Pi Browser" : /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "متصفح";
    return `${br} على ${os}`;
  };

  async function overview(user, req) {
    const t = await twoFactor(user.id);
    const keys = await db.all("SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id=$1 ORDER BY created_at DESC", [user.id]);
    const sessions = (await S.listForUser(user.id)).map(s => ({
      sid: s.sid,
      device: describeUA(s.ua),
      ip: maskIp(s.ip),
      createdAt: s.created_at,
      lastSeen: s.last_seen || s.created_at,
      current: s.sid === user.session_sid,
      mfa: !!s.mfa
    }));
    const tips = [];
    let score = 40;
    if (t?.enabled) score += 30;
    else tips.push({ key: "2fa", text: "فعّل التحقق بخطوتين لحماية حسابك حتى لو تسربت كلمة المرور" });
    if (keys.length) score += 20;
    else tips.push({ key: "passkey", text: "أضف مفتاح مرور لتدخل ببصمتك أو وجهك بدل كلمة المرور" });
    if (sessions.length <= 3) score += 10;
    else tips.push({ key: "sessions", text: `حسابك مفتوح على ${sessions.length} أجهزة. سجّل الخروج من التي لا تستخدمها` });
    if (t?.enabled && (t.backup_codes || []).length < 3)
      tips.push({ key: "codes", text: "بقي لديك أقل من 3 رموز احتياطية. أنشئ رموزاً جديدة واحفظها في مكان آمن" }); // v2.79
    const staffRole = user.staff_locked || (STAFF.has(user.role) ? user.role : null),
      p = staffRole ? await policy().catch(() => null) : null;
    const staff = staffRole ? { role: staffRole, locked: !!user.staff_locked, required: !!p?.staff2fa, enforceAt: p?.staff2fa ? p.enforceAt : null } : null;
    return {
      score: Math.min(100, score),
      twoFactor: { enabled: !!t?.enabled, backupCodesLeft: t?.enabled ? (t.backup_codes || []).length : 0 },
      passkeys: keys.map(k => ({ id: k.id, name: k.name, createdAt: k.created_at, lastUsedAt: k.last_used_at })),
      sessions,
      tips,
      staff
    };
  }
  const maskIp = (ip = "") => String(ip).replace(/^::ffff:/, "").replace(/(\d+\.\d+\.\d+)\.\d+/, "$1.x");

  R.get(
    "/api/security",
    ctx.requireUser(async req => overview(req.user, req))
  );
  R.post(
    "/api/security/2fa/setup",
    ctx.requireUser(async req => {
      const t = await twoFactor(req.user.id);
      if (t?.enabled) throw E.conflict("التحقق بخطوتين مفعّل مسبقاً");
      const secret = TOTP.newSecret();
      await db.run("DELETE FROM user_2fa WHERE user_id=$1", [req.user.id]);
      await db.run("INSERT INTO user_2fa(user_id,secret,enabled,backup_codes,created_at) VALUES($1,$2,0,$3,$4)", [req.user.id, secret, [], now()]);
      return { secret, uri: TOTP.uri(secret, "@" + req.user.handle) };
    })
  );
  R.post(
    "/api/security/2fa/enable",
    ctx.requireUser(async req => {
      const t = await twoFactor(req.user.id);
      if (!t) throw E.bad("ابدأ الإعداد أولاً");
      const st = TOTP.verify(t.secret, req.body.code);
      if (st === null) throw new HttpError(400, "الرمز غير صحيح، تأكد من وقت جهازك", "2fa_invalid");
      const codes = newCodes();
      /* v2.214: one statement consumes the code (last_step), enables 2FA and stores THESE backup codes, and only while 2FA is
       * still off for this exact secret. Parallel «enable» requests with the same code: one wins; the others change nothing and
       * are refused, so the codes returned are always the ones stored. */
      const en = await db.run("UPDATE user_2fa SET enabled=1, last_step=$1, backup_codes=$2 WHERE user_id=$3 AND enabled=0 AND secret=$4 AND (last_step IS NULL OR last_step < $1)", [st, codes.map(c => sha(c)), req.user.id, t.secret]);
      if (en.changes !== 1) throw new HttpError(409, "تم تفعيل التحقق بخطوتين أو استُخدم الرمز للتو", "2fa_conflict");
      /* v2.214: this session just proved the second factor, so it (and only it) is marked MFA. Other sessions keep mfa=0: for
       * staff under the 2FA policy they stay locked out of staff powers until they sign in again with the code. */
      if (req.user.session_sid) await db.run("UPDATE sessions SET mfa=1 WHERE user_id=$1 AND sid=$2", [req.user.id, req.user.session_sid]);
      ctx.audit("2fa_enabled", req.user.id, null, req.user.id);
      has2fa.delete(req.user.id);
      return { enabled: true, backupCodes: codes };
    })
  );
  R.post(
    "/api/security/2fa/disable",
    ctx.requireUser(async req => {
      const ok =
        (req.body.password && verifyPassword(String(req.body.password), req.user.password_hash)) ||
        (req.body.code && (await checkSecondFactor(req.user, req.body.code).catch(() => false)));
      if (!ok) throw new HttpError(401, "تحقق بكلمة المرور أو رمز صحيح", "reauth_required");
      await db.run("DELETE FROM user_2fa WHERE user_id=$1", [req.user.id]);
      ctx.audit("2fa_disabled", req.user.id, null, req.user.id);
      has2fa.delete(req.user.id);
      return { enabled: false };
    })
  );
  R.post(
    "/api/security/2fa/backup-codes",
    ctx.requireUser(async req => {
      await checkSecondFactor(req.user, req.body.code);
      const codes = newCodes();
      await db.run("UPDATE user_2fa SET backup_codes=$1 WHERE user_id=$2", [codes.map(c => sha(c)), req.user.id]);
      return { backupCodes: codes };
    })
  );
  R.get(
    "/api/security/sessions",
    ctx.requireUser(async req => ({ sessions: (await overview(req.user, req)).sessions }))
  );
  R.del(
    "/api/security/sessions/:sid",
    ctx.requireUser(async req => {
      const r = await S.revoke(req.user.id, req.params.sid);
      if (!r.changes) throw E.nf();
      ctx.audit("session_revoked", req.user.id, null, req.user.id);
      return { ok: true };
    })
  );
  R.post(
    "/api/security/sessions/revoke-others",
    ctx.requireUser(async req => {
      const r = await S.revokeOthers(req.user.id, req.user.session_sid);
      ctx.audit("sessions_revoked_others", req.user.id, String(r.changes), req.user.id);
      return { revoked: r.changes };
    })
  );

  /* ---- v2.79 account guard ----
   * • Staff 2FA policy: an admin (who has 2FA themselves) can require 2FA for platform staff (admin, moderator) after a grace
   *   period; a session signed in with Pi (strong auth on the Pi app) or a second factor also satisfies it.
   *   Once enforced, a staff account without 2FA is served as a regular member (role "user", staff_locked = old role)
   *   until it enables 2FA, so every existing role check denies staff powers without touching 100 call sites. Nothing is
   *   demoted in the database. Kill switch for operators: SECURITY_STAFF2FA_OFF=1.
   * • Repeated failed passwords (5 within an hour) alert the owner once per 24 h (security_failed).
   * • Own security activity: the member's security events from the audit chain.
   * • Incident response: an admin with 2FA can sign out every session on the platform except their own. */
  const STAFF = new Set(["admin", "moderator"]);
  let pol = { at: 0, v: null };
  async function policy() {
    if (pol.v && Date.now() - pol.at < 30e3) return pol.v;
    const r = await db.get("SELECT value FROM provider_settings WHERE name='security_policy'"); // v2.214: a read error throws (and is not cached), never «policy off»
    let v = {};
    try {
      v = JSON.parse(r?.value || "{}") || {};
    } catch {
      v = {};
    }
    pol = {
      at: Date.now(),
      v: { staff2fa: !!v.staff2fa && process.env.SECURITY_STAFF2FA_OFF !== "1", enforceAt: v.enforceAt || null, updatedAt: v.updatedAt || null }
    };
    return pol.v;
  }
  const has2fa = new Map();
  async function enabled2fa(uid) {
    const c = has2fa.get(uid);
    if (c && Date.now() - c.at < 30e3) return c.v;
    const v = !!(await twoFactor(uid))?.enabled;
    if (has2fa.size > 5000) has2fa.clear();
    has2fa.set(uid, { v, at: Date.now() });
    return v;
  }
  /* v2.214 (security phase 1): the policy is satisfied by the SESSION, never by the account. Before, an account that had 2FA
   * enabled passed with any session (one signed in with the password alone, or opened before 2FA was turned on). Now only a
   * session that completed a second factor (sessions.mfa: password + TOTP/backup code, a passkey with user verification, Pi,
   * or the session that enabled 2FA) keeps staff powers. If the policy cannot be read, staff powers are withheld for this
   * request (fail closed) and the failure is not cached. */
  async function gate(row) {
    if (!row || !STAFF.has(row.role)) return row;
    const locked = () => ({ ...row, role: "user", staff_locked: row.role });
    let p; try { p = await policy(); } catch { return locked(); }
    if (!p?.staff2fa || !p.enforceAt || Date.now() < Date.parse(p.enforceAt)) return row;
    if (Number(row.session_mfa) === 1 || row.session_mfa === true) return row;
    return locked();
  }
  const fails = new Map();
  function noteFailed(u) {
    const t = Date.now(),
      f = fails.get(u.id) || { at: [], alerted: 0 };
    f.at = f.at.filter(x => t - x < 3600e3);
    f.at.push(t);
    if (fails.size > 10000) for (const [k, v] of fails) if (!v.at.length || t - v.at[v.at.length - 1] > 3600e3) fails.delete(k);
    fails.set(u.id, f);
    if (f.at.length >= 5 && t - f.alerted > 864e5) {
      f.alerted = t;
      ctx.services.messaging?.notify?.(u.id, "security_failed", { ref: String(f.at.length) })?.catch?.(() => {});
      ctx.audit("login_failed_burst", u.id, String(f.at.length), null);
    }
  }
  const ACTIVITY = [
    "new_device_login",
    "login_failed_burst",
    "2fa_enabled",
    "2fa_disabled",
    "2fa_backup_used",
    "passkey_added",
    "passkey_removed",
    "session_revoked",
    "sessions_revoked_others",
    "password_changed",
    "email_changed",
    "pi_link",
    "pi_unlink"
  ];
  R.get(
    "/api/security/activity",
    ctx.requireUser(async req => {
      const before = Number.parseInt(String(req.query?.before || ""), 10);
      const ph = ACTIVITY.map((_, i) => "$" + (i + 2)).join(",");
      const args = [req.user.id, ...ACTIVITY];
      let extra = "";
      if (Number.isInteger(before) && before > 0) {
        args.push(before);
        extra = ` AND id < $${args.length}`;
      }
      const rows = await db.all(`SELECT id, action, reason, at FROM audit_log WHERE target=$1 AND action IN (${ph})${extra} ORDER BY id DESC LIMIT 31`, args);
      return {
        items: rows
          .slice(0, 30)
          .map(r => ({
            id: Number(r.id),
            action: r.action,
            detail: r.action === "new_device_login" || r.action === "login_failed_burst" ? r.reason || null : null,
            at: r.at
          })),
        more: rows.length > 30
      };
    })
  );
  const admin = fn =>
    ctx.requireUser(async (req, res) => {
      if (req.user.role !== "admin") throw E.forbid("للإدارة فقط");
      return fn(req, res);
    });
  R.get(
    "/api/admin/security/policy",
    admin(async req => {
      const p = await policy();
      const staff = await db.all(
        "SELECT u.id, u.handle, u.name, u.role, COALESCE(t.enabled,0) AS tfa FROM users u LEFT JOIN user_2fa t ON t.user_id=u.id WHERE u.role IN ('admin','moderator') AND u.status='active' ORDER BY u.role, u.handle LIMIT 200"
      );
      const sessions = Number((await db.get("SELECT COUNT(*) n FROM sessions WHERE expires_at > $1", [now()]))?.n || 0);
      return {
        policy: {
          staff2fa: p.staff2fa,
          enforceAt: p.enforceAt,
          enforced: !!(p.staff2fa && p.enforceAt && Date.now() >= Date.parse(p.enforceAt)),
          killSwitch: process.env.SECURITY_STAFF2FA_OFF === "1"
        },
        me2fa: await enabled2fa(req.user.id),
        sessions,
        staff: staff.map(u => ({ id: u.id, handle: u.handle, name: u.name, role: u.role, twoFactor: !!Number(u.tfa) }))
      };
    })
  );
  R.put(
    "/api/admin/security/policy",
    admin(async req => {
      const on = req.body.staff2fa === true,
        grace = Number(req.body.graceHours ?? 72);
      if (typeof req.body.staff2fa !== "boolean") throw E.bad();
      if (on && ![0, 24, 72, 168].includes(grace)) throw E.bad("مهلة غير صالحة");
      if (on && !(await enabled2fa(req.user.id))) throw new HttpError(409, "فعّل التحقق بخطوتين لحسابك أولاً حتى لا تفقد صلاحياتك", "self_2fa_required");
      const cur = await policy();
      const enforceAt = on ? (cur.staff2fa && cur.enforceAt ? cur.enforceAt : new Date(Date.now() + grace * 3600e3).toISOString()) : null;
      await db.run(
        "INSERT INTO provider_settings(name,value,updated_by,updated_at) VALUES('security_policy',$1,$2,$3) ON CONFLICT (name) DO UPDATE SET value=$1, updated_by=$2, updated_at=$3",
        [JSON.stringify({ staff2fa: on, enforceAt, updatedAt: now() }), req.user.id, now()]
      );
      pol = { at: 0, v: null };
      ctx.audit(on ? "staff_2fa_required" : "staff_2fa_optional", "security_policy", on ? enforceAt : null, req.user.id);
      if (on && !cur.staff2fa) {
        const need = await db.all(
          "SELECT u.id FROM users u LEFT JOIN user_2fa t ON t.user_id=u.id WHERE u.role IN ('admin','moderator') AND u.status='active' AND COALESCE(t.enabled,0)=0 LIMIT 200"
        );
        for (const u of need) await ctx.services.messaging?.notify?.(u.id, "security_staff2fa", { ref: enforceAt })?.catch?.(() => {});
      }
      return { policy: await policy() };
    })
  );
  R.post(
    "/api/admin/security/revoke-all",
    admin(async req => {
      if (String(req.body.confirm || "").trim() !== "تسجيل خروج الجميع") throw E.bad("اكتب العبارة كما هي للتأكيد");
      if (!(await enabled2fa(req.user.id))) throw new HttpError(409, "هذا الإجراء يحتاج التحقق بخطوتين على حسابك", "self_2fa_required");
      if (!req.body.code) throw need2fa();
      await checkSecondFactor(req.user, req.body.code);
      const r = await S.revokeAllExcept(req.user.session_sid);
      const n = Number(r?.changes ?? r?.rowCount ?? 0);
      ctx.audit("sessions_revoked_all", "platform", String(n), req.user.id);
      return { revoked: n };
    })
  );

  /* ---- Passkeys ---- */
  async function challenge(kind, userId) {
    const c = WA.b64u(crypto.randomBytes(32));
    await db.run("DELETE FROM webauthn_challenges WHERE expires_at < $1", [now()]);
    await db.run("INSERT INTO webauthn_challenges(challenge,user_id,kind,expires_at) VALUES($1,$2,$3,$4)", [c, userId || null, kind, new Date(Date.now() + 5 * 60e3).toISOString()]);
    return c;
  }
  async function takeChallenge(clientDataJSON, kind) {
    let c; try { c = JSON.parse(WA.fromB64u(clientDataJSON).toString("utf8")).challenge; } catch { c = null; } // phase 50 audit: malformed input → 400, not 500
    if (typeof c !== "string" || !c) throw E.bad("بيانات مفتاح المرور غير صالحة");
    const row = await db.get("SELECT * FROM webauthn_challenges WHERE challenge=$1 AND kind=$2 AND expires_at > $3", [c, kind, now()]);
    if (!row) throw E.bad("انتهت صلاحية الطلب، حاول مرة أخرى");
    // v2.214: single use — only the request whose DELETE removed the row may continue (two parallel requests: one wins)
    const del = await db.run("DELETE FROM webauthn_challenges WHERE challenge=$1 AND kind=$2", [c, kind]);
    if (del.changes !== 1) throw E.bad("انتهت صلاحية الطلب، حاول مرة أخرى");
    return row;
  }
  /* v2.214 (security phase 1): recent re-authentication before adding or removing a passkey.
   * POST /api/security/reauth { purpose: "passkey_add" | "passkey_remove", password | code | piAccessToken } proves the user
   * again (password; TOTP/backup code when 2FA is on; a fresh Pi token whose server-verified uid is this account's) and returns
   * a single-use grant bound to this user, this session and this purpose, valid REAUTH_TTL (5 min). The grant is stored
   * hashed in webauthn_challenges (kind "reauth:<purpose>:<sid>"), and consumed with the same single-use DELETE. */
  const REAUTH_TTL = 5 * 60e3, PURPOSES = new Set(["passkey_add", "passkey_remove"]);
  const reauthKind = (purpose, sid) => `reauth:${purpose}:${sid || "-"}`;
  async function proveAgain(user, b) {
    if (!rl.hit("login", "reauth:" + user.id)) throw E.rate();
    /* v2.214 (phase 1c): the account's 2FA state is read FRESH from the database (never the enabled2fa cache, which may be up to
     * 30 s old on this node or another), and a failed read refuses with 503 — it is never taken as «2FA off». With 2FA on, a
     * password alone is NOT enough: a valid TOTP / backup code (consumed once) or a server-verified Pi token for this account is
     * required. With 2FA off, the correct password (or Pi) is enough. A password that is given must be correct either way. */
    const t = await twoFactor(user.id).catch(failClosed("2fa"));
    const on = !!t?.enabled;
    if (typeof b.password === "string" && b.password) {
      const okPw = !!user.password_hash && (await require("../lib/core").verifyPasswordAsync(b.password, user.password_hash));
      if (!okPw) throw new HttpError(401, "تعذّر التحقق، أعد إدخال كلمة المرور أو رمز التحقق", "reauth_failed");
      if (!on) return "password";
    }
    if (on && b.code) { if (await checkSecondFactor(user, b.code)) return "2fa"; }
    if (typeof b.piAccessToken === "string" && b.piAccessToken && ctx.services.pi?.verify) {
      const me = await ctx.services.pi.verify(b.piAccessToken).catch(() => null);
      const u = await db.get("SELECT pi_uid FROM users WHERE id=$1", [user.id]);
      if (me?.uid && u?.pi_uid && String(me.uid) === String(u.pi_uid)) return "pi";
    }
    if (on) throw new HttpError(401, "التحقق بخطوتين مفعّل: أدخل رمز التحقق أو رمزاً احتياطياً", "2fa_required");
    throw new HttpError(401, "تعذّر التحقق، أعد إدخال كلمة المرور أو رمز التحقق", "reauth_failed");
  }
  R.post("/api/security/reauth", ctx.requireUser(async (req) => {
    const purpose = String(req.body?.purpose || ""); if (!PURPOSES.has(purpose)) throw E.bad("غرض غير معروف");
    const how = await proveAgain(req.user, req.body || {});
    const tok = WA.b64u(crypto.randomBytes(32));
    await db.run("DELETE FROM webauthn_challenges WHERE expires_at < $1", [now()]);
    await db.run("INSERT INTO webauthn_challenges(challenge,user_id,kind,expires_at) VALUES($1,$2,$3,$4)", [sha(tok), req.user.id, reauthKind(purpose, req.user.session_sid), new Date(Date.now() + REAUTH_TTL).toISOString()]);
    ctx.audit("reauth", req.user.id, `${purpose}:${how}`, req.user.id);
    return { reauth: tok, purpose, expiresIn: REAUTH_TTL / 1000 };
  }));
  /** consume the grant for this purpose (single use, same user, same session, not expired) or refuse with 403 reauth_required */
  async function useReauth(req, purpose) {
    const tok = String(req.body?.reauth || req.headers["x-reauth"] || "");
    const need = () => new HttpError(403, "أكّد هويتك أولاً", "reauth_required");
    if (!tok) throw need();
    const r = await db.run("DELETE FROM webauthn_challenges WHERE challenge=$1 AND user_id=$2 AND kind=$3 AND expires_at > $4", [sha(tok), req.user.id, reauthKind(purpose, req.user.session_sid), now()]);
    if (r.changes !== 1) throw need();
  }
  R.post("/api/security/passkeys/options", ctx.requireUser(async (req) => {
    await useReauth(req, "passkey_add"); // v2.214: the registration challenge is only issued after a fresh re-authentication
    const { rpId } = rp(req); const existing = await db.all("SELECT id FROM passkeys WHERE user_id=$1", [req.user.id]);
    return { publicKey: { challenge: await challenge("reg", req.user.id), rp: { id: rpId, name: "مجتمع بلس" }, user: { id: WA.b64u(Buffer.from(req.user.id)), name: req.user.handle, displayName: req.user.name },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }], timeout: 60000, attestation: "none",
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" }, excludeCredentials: existing.map(k => ({ type: "public-key", id: k.id })) } };
  }));
  R.post("/api/security/passkeys", ctx.requireUser(async (req) => {
    const resp = req.body.response || {}; const row = await takeChallenge(resp.clientDataJSON, "reg");
    if (row.user_id !== req.user.id) throw E.forbid();
    let v; try { v = WA.verifyRegistration({ response: resp, challenge: row.challenge, ...rp(req), requireUV: true }); } catch (e) { throw E.bad("تعذر التحقق من مفتاح المرور: " + e.message); }
    await db.run("INSERT INTO passkeys(id,user_id,public_key,alg,sign_count,name,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)", [v.credentialId, req.user.id, v.publicKey, v.alg, v.signCount, str(req.body.name, 40) || "مفتاح مرور", now()]);
    ctx.audit("passkey_added", req.user.id, null, req.user.id);
    return { id: v.credentialId };
  }));
  R.del("/api/security/passkeys/:id", ctx.requireUser(async (req) => { await useReauth(req, "passkey_remove"); const r = await db.run("DELETE FROM passkeys WHERE id=$1 AND user_id=$2", [req.params.id, req.user.id]); if (!r.changes) throw E.nf(); ctx.audit("passkey_removed", req.user.id, null, req.user.id); return { ok: true }; }));
  R.post("/api/auth/passkey/options", async (req) => {
    if (!rl.hit("login", req.ip)) throw E.rate();
    let allow = [];
    if (req.body.handle) { const u = await db.get("SELECT id FROM users WHERE LOWER(handle)=LOWER($1)", [String(req.body.handle)]); if (u) allow = (await db.all("SELECT id FROM passkeys WHERE user_id=$1", [u.id])).map(k => ({ type: "public-key", id: k.id })); }
    return { publicKey: { challenge: await challenge("auth"), rpId: rp(req).rpId, timeout: 60000, userVerification: "required", allowCredentials: allow } };
  });
  R.post("/api/auth/passkey", async (req, res) => {
    if (!rl.hit("login", req.ip)) throw E.rate();
    const resp = req.body.response || {}; const row = await takeChallenge(resp.clientDataJSON, "auth");
    const key = await db.get("SELECT * FROM passkeys WHERE id=$1", [String(req.body.id || "")]); if (!key) throw new HttpError(401, "مفتاح المرور غير معروف", "bad_credentials");
    let v; try { v = WA.verifyAssertion({ response: resp, challenge: row.challenge, ...rp(req), publicKey: key.public_key, alg: key.alg, signCount: key.sign_count }); } catch (e) { throw new HttpError(401, "فشل التحقق من مفتاح المرور", "bad_credentials"); }
    /* v2.214: the counter only moves forward — compare-and-set against the value this request read (an authenticator without a
     * counter always reports 0 and keeps 0; 0 is accepted only while the stored counter is 0 too — a stored counter above 0 never
     * goes back to 0). A parallel or replayed assertion that lost the race changes nothing and is refused. */
    const cas = await db.run("UPDATE passkeys SET sign_count=$1, last_used_at=$2 WHERE id=$3 AND sign_count=$4 AND ($1 > $4 OR ($1 = 0 AND $4 = 0))", [v.signCount, now(), key.id, key.sign_count]);
    if (cas.changes !== 1) throw new HttpError(401, "فشل التحقق من مفتاح المرور", "bad_credentials");
    const u = await db.get("SELECT * FROM users WHERE id=$1", [key.user_id]); if (!u || u.status !== "active") throw E.forbid("الحساب موقوف");
    /* v2.214: a passkey is a second factor only with user verification (UV: PIN / biometrics on the device). UP alone (a touch)
     * is possession only: with 2FA enabled the account's code is then required, and the session is never marked MFA by it. */
    let mfa = !!v.uv;
    if (!mfa && (await twoFactor(u.id).catch(failClosed("2fa")))?.enabled) { if (!req.body.code) throw need2fa(); mfa = await checkSecondFactor(u, req.body.code); } // v2.214 (1c): fresh read, never the 30 s cache
    await ctx.services.users.sessionFor(res, u, req, { mfa });
    return { user: ctx.services.users.pub(u) };
  });

  return {
    clearPolicyCache: () => { pol = { at: 0, v: null }; }, // v2.214: tests and the policy editor drop the 30 s cache
    checkSecondFactor,
    noteDevice,
    describeUA,
    gate,
    noteFailed,
    policy,
    resetGuardCache: () => {
      pol = { at: 0, v: null };
      has2fa.clear();
    }
  };
};
