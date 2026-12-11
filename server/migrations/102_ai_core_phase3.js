/* 102 — v2.190 «Mujtama+ AI Core» phase 3: streaming chat engine. PURELY ADDITIVE (nullable columns + two unique indexes); nothing is
 * renamed, dropped or rewritten, no existing row is touched.
 *   ai_messages      + request_id   the member's own send id (one per tap): a repeated tap / a reconnect with the same id never sends
 *                                   the message twice — UNIQUE (user_id, request_id, role); NULL for every older row (NULLs never clash)
 *                    + status       NULL/complete · pending (sent, no answer yet) · partial (the provider stopped mid-answer) ·
 *                                   cancelled (the member pressed stop) · failed (no answer) · interrupted (the server restarted mid-answer)
 *                    + error_code   the stable error code (adapters/errors.js) when the answer is partial / failed — never provider text
 *   ai_usage_records + request_id   the same send id: a request is logged EXACTLY ONCE — UNIQUE (user_id, request_id)
 *                    + outcome      completed · cancelled · partial · failed (status stays ok/error so older reports keep working)
 *                    + streamed     1 when the reply was streamed from the provider, 0 when the connector answered in one piece
 *                    + actual_model the model the provider's response named (null when it named none)
 *                    + reported_cost / cost_unit   ONLY what the provider's own response reported (OpenRouter usage.cost, credits);
 *                                   never computed, never estimated
 * down() removes exactly these. */
async function columns(db, table) {
  try {
    if (db.dialect === "postgres") return (await db.all("SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name=$1", [table])).map((r) => r.name);
    return (await db.all(`PRAGMA table_info(${table})`)).map((r) => r.name);
  } catch { return []; }
}
const ADD = [
  ["ai_messages", "request_id", "TEXT"], ["ai_messages", "status", "TEXT"], ["ai_messages", "error_code", "TEXT"],
  ["ai_usage_records", "request_id", "TEXT"], ["ai_usage_records", "outcome", "TEXT"], ["ai_usage_records", "streamed", "INTEGER"],
  ["ai_usage_records", "actual_model", "TEXT"], ["ai_usage_records", "reported_cost", "REAL"], ["ai_usage_records", "cost_unit", "TEXT"]
];
module.exports = {
  id: "102_ai_core_phase3",
  async up(db, exec) {
    const cache = {};
    for (const [t, c, type] of ADD) {
      cache[t] ||= await columns(db, t);
      if (!cache[t].includes(c)) await exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
    }
    await exec(`
CREATE UNIQUE INDEX IF NOT EXISTS ai_msg_request ON ai_messages(user_id, request_id, role);
CREATE UNIQUE INDEX IF NOT EXISTS ai_usage_request ON ai_usage_records(user_id, request_id)`);
  },
  async down(db, exec) {
    await exec("DROP INDEX IF EXISTS ai_usage_request");
    await exec("DROP INDEX IF EXISTS ai_msg_request");
    for (const [t, c] of [...ADD].reverse()) if ((await columns(db, t)).includes(c)) await exec(`ALTER TABLE ${t} DROP COLUMN ${c}`);
  }
};
