/* 110 — v2.212.1 «حذف الحساب: الاستعادة والاحتفاظ بالمشتريات الرقمية». PURELY ADDITIVE: nullable columns / a column with a DEFAULT, one new
 * table and two indexes; nothing is renamed, dropped or rewritten and no existing row is touched.
 * Why (documented need): (1) a deletion request left 'processing' by a crashed worker had no way to be told apart from one a live
 * worker is still running — it stayed stuck forever; (2) the buyers of a deleted seller's digital products need a dated retention
 * period, a 30-day notice and a final, verifiable purge, none of which existing columns can record.
 *   dsr_requests     + lease_owner   the worker that claimed the request (random per process)
 *                    + lease_until   the claim is valid until then; the live worker renews it; after it another worker may take over
 *                    + attempts      how many times the request was claimed (observable, never reset)
 *   digital_retention   one row per erased seller whose files are still owed to buyers: erased_at, retain_until (erased_at + 12 months),
 *                       notice_at (the 30-day notice went out), purged_at (files gone, entitlements expired), attempts, last_error
 *   digital_files    + evidence_until  a moderation-blocked file of an erased seller is kept as evidence until then (separate period)
 * down() removes exactly these. */
async function columns(db, table) {
  try {
    if (db.dialect === "postgres") return (await db.all("SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name=$1", [table])).map((r) => r.name);
    return (await db.all(`PRAGMA table_info(${table})`)).map((r) => r.name);
  } catch { return []; }
}
const ADD = [["dsr_requests", "lease_owner", "TEXT"], ["dsr_requests", "lease_until", "{TS}"], ["dsr_requests", "attempts", "INTEGER NOT NULL DEFAULT 0"], ["digital_files", "evidence_until", "{TS}"]];
module.exports = {
  id: "110_erasure_lease_digital_retention",
  async up(db, exec) {
    for (const [t, c, type] of ADD) if (!(await columns(db, t)).includes(c)) await exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
    await exec(`
CREATE TABLE IF NOT EXISTS digital_retention (seller_id TEXT PRIMARY KEY, erased_at {TS} NOT NULL, retain_until {TS} NOT NULL, notice_at {TS}, purged_at {TS}, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, created_at {TS} NOT NULL, updated_at {TS} NOT NULL);
CREATE INDEX IF NOT EXISTS digital_retention_due ON digital_retention(purged_at, retain_until);
CREATE INDEX IF NOT EXISTS dsr_requests_lease ON dsr_requests(status, kind, lease_until)`);
  },
  async down(db, exec) {
    for (const i of ["dsr_requests_lease", "digital_retention_due"]) await exec(`DROP INDEX IF EXISTS ${i}`);
    await exec("DROP TABLE IF EXISTS digital_retention");
    for (const [t, c] of [...ADD].reverse()) if ((await columns(db, t)).includes(c)) await exec(`ALTER TABLE ${t} DROP COLUMN ${c}`);
  }
};
