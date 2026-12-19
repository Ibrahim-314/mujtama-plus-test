/* v2.212.1 — no file can survive an account erasure because of an upload racing it.
 *
 * An account is "erasing" once its deletion request is claimed ('processing') or the account is already 'deleted'.
 * A 'scheduled' request does NOT block anything: during the grace period the member uses the app normally and can cancel.
 *
 * Every path that creates a file for an account wraps its write in guard.write(uid, fn, undo):
 *   1. before:  erasing → 409 account_deleting, nothing written
 *   2. fn():    the file and its record are written (the in-process in-flight counter for uid is held meanwhile)
 *   3. after:   checked AGAIN against the committed database. If the account started erasing meanwhile, undo() removes what
 *               fn() wrote and the request fails with 409. The erasure claims 'processing' BEFORE it scans for files, so for any
 *               interleaving either the erasure's scan sees the new file, or this second check sees 'processing' — never neither.
 *   4. undo() failing leaves the file with its owner-scoped record; erasure's final verification and the reconcile job
 *      (compliance.reconcileErased) find it by owner and remove it.
 * The erasure also calls drain(uid): it waits until no write for uid is in flight in this process before it scans. */
const { HttpError } = require("./core");

module.exports = function createErasureGuard(db, { log = console } = {}) {
  const inflight = new Map(); // uid → count
  /* does dsr_requests exist? Asked of the catalogue (sqlite_master / to_regclass), never inferred from a failed query: a database
   * blip must not be mistaken for "no such table". Only a definite answer is cached; an error propagates (→ the write is refused
   * with 503 and nothing is written) and the next call asks again. */
  let hasDsr = null;
  async function dsrTable() {
    if (hasDsr !== null) return hasDsr;
    const r = db.dialect === "postgres"
      ? await db.get("SELECT to_regclass('dsr_requests') IS NOT NULL AS x")
      : await db.get("SELECT COUNT(*) AS x FROM sqlite_master WHERE type='table' AND name='dsr_requests'");
    hasDsr = !!Number(r?.x === true ? 1 : r?.x);
    return hasDsr;
  }
  async function erasing(uid) {
    if (!uid) return false;
    if ((await dsrTable()) && (await db.get("SELECT 1 AS x FROM dsr_requests WHERE user_id=$1 AND kind='delete' AND status='processing'", [uid]))) return true;
    const u = await db.get("SELECT status FROM users WHERE id=$1", [uid]);
    return !!u && u.status === "deleted";
  }
  const unavailable = (e) => Object.assign(new HttpError(503, "تعذّر التحقق من حالة الحساب الآن؛ حاول مرة أخرى.", "account_state_unavailable"), { cause: e });
  /** erasing(uid), but a failure to find out is a retryable 503 — never a silent "not erasing" */
  async function check(uid) { try { return await erasing(uid); } catch (e) { log.warn?.("erasure guard: state check failed", { user: uid, err: e?.message }); throw unavailable(e); } }
  const refuse = () => new HttpError(409, "حسابك قيد الحذف؛ لا يمكن رفع ملفات جديدة.", "account_deleting");
  async function assertWritable(uid) { if (await check(uid)) throw refuse(); }
  const hold = (uid) => inflight.set(uid, (inflight.get(uid) || 0) + 1);
  const release = (uid) => { const n = (inflight.get(uid) || 1) - 1; if (n > 0) inflight.set(uid, n); else inflight.delete(uid); };
  /** @template T @param {string} uid @param {() => Promise<T>} fn @param {(r: T) => Promise<any>} [undo] @returns {Promise<T>} */
  async function write(uid, fn, undo) {
    await assertWritable(uid);
    hold(uid);
    try {
      const r = await fn();
      let gone, err = null;
      try { gone = await check(uid); } catch (e) { gone = true; err = e; } // cannot confirm the account is live → do not keep the write
      if (gone) {
        if (undo) {
          try { await undo(r); }
          catch (e) { log.error?.("erasure guard: undo failed; left for the erasure verification / reconcile", { user: uid, code: e?.code || e?.status || "error" }); }
        }
        throw err || refuse();
      }
      return r;
    } finally { release(uid); }
  }
  /** hold the in-flight counter around work that writes files without a request (media processing jobs) */
  async function track(uid, fn) { hold(uid); try { return await fn(); } finally { release(uid); } }
  /** wait until no guarded write for uid is in flight in this process (throws after `ms`, so the erasure is retried) */
  async function drain(uid, ms = 30e3) {
    const end = Date.now() + ms;
    while (inflight.get(uid)) {
      if (Date.now() > end) throw new Error("erasure guard: writes still in flight");
      await new Promise((r) => setTimeout(r, 25));
    }
  }
  return { erasing: check, assertWritable, write, track, drain, inflight: (uid) => inflight.get(uid) || 0 };
};
