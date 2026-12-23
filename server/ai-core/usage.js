/* AI Core — Usage Tracker (v2.188). One ai_usage_records row per AI request: member, connection, provider, model, feature,
 * tokens, ok/error code. No message text. v2.190: streamed requests also carry request_id (logged once), outcome, actual model and the
 * cost ONLY when the provider's response reported it. The member sees their own totals; the operator sees totals per provider with no ids. */
"use strict";
module.exports = function createUsage({ db, now, newId }) {
  async function record(uid, { connectionId = null, providerId, model = null, feature = "chat", inTok = 0, outTok = 0, ok = true, code = null }) {
    const at = now();
    await db.run(`INSERT INTO ai_usage_records(id,user_id,connection_id,provider_id,model_key,feature,requests,input_tokens,output_tokens,status,error_code,day,created_at)
      VALUES($1,$2,$3,$4,$5,$6,1,$7,$8,$9,$10,$11,$12)`, [newId("aiuse"), uid, connectionId, providerId, model, String(feature).slice(0, 40), Math.max(0, inTok | 0), Math.max(0, outTok | 0), ok ? "ok" : "error", code, at.slice(0, 10), at]);
  }
  /** v2.190 (phase 3): one row per STREAMED request, keyed by the member's send id — UNIQUE (user_id, request_id), so a reconnect, a
   * replay or a second call can never log (or count) the same request twice. Returns true when this call wrote the row. `cost` is only
   * what the provider's response reported (never computed). */
  async function recordOnce(uid, requestId, { connectionId = null, providerId, model = null, actualModel = null, feature = "chat", inTok = 0, outTok = 0, ok = true, code = null, outcome = "completed", streamed = true, cost = null }) {
    const at = now();
    const r = await db.run(`INSERT INTO ai_usage_records(id,user_id,connection_id,provider_id,model_key,feature,requests,input_tokens,output_tokens,status,error_code,day,created_at,request_id,outcome,streamed,actual_model,reported_cost,cost_unit)
      VALUES($1,$2,$3,$4,$5,$6,1,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) ON CONFLICT (user_id, request_id) DO NOTHING`,
    [newId("aiuse"), uid, connectionId, providerId, model, String(feature).slice(0, 40), Math.max(0, inTok | 0), Math.max(0, outTok | 0), ok ? "ok" : "error", code, at.slice(0, 10), at,
      String(requestId).slice(0, 80), outcome, streamed ? 1 : 0, actualModel, cost && Number.isFinite(Number(cost.amount)) ? Number(cost.amount) : null, cost && cost.unit ? String(cost.unit).slice(0, 20) : null]);
    return !!r?.changes;
  }
  async function summary(uid, days = 30) {
    const since = new Date(Date.parse(now()) - days * 864e5).toISOString().slice(0, 10);
    const rows = await db.all(`SELECT provider_id, feature, SUM(requests) AS n, SUM(input_tokens) AS i, SUM(output_tokens) AS o, SUM(CASE WHEN status='error' THEN 1 ELSE 0 END) AS e, SUM(CASE WHEN outcome='cancelled' THEN 1 ELSE 0 END) AS c
      FROM ai_usage_records WHERE user_id=$1 AND day >= $2 GROUP BY provider_id, feature ORDER BY provider_id, feature`, [uid, since]);
    return { days, since, items: rows.map((r) => ({ provider: r.provider_id, feature: r.feature, requests: Number(r.n) || 0, inputTokens: Number(r.i) || 0, outputTokens: Number(r.o) || 0, errors: Number(r.e) || 0, cancelled: Number(r.c) || 0 })),
      note: "التكلفة الفعلية تظهر في حسابك لدى المزوّد؛ مجتمع بلس لا يدفع عنك ولا يحتسب عليك شيئاً" };
  }
  async function operatorTotals(day) {
    const rows = await db.all("SELECT provider_id, SUM(requests) AS n, COUNT(DISTINCT user_id) AS u FROM ai_usage_records WHERE day=$1 GROUP BY provider_id", [day]);
    return rows.map((r) => ({ provider: r.provider_id, requests: Number(r.n) || 0, members: Number(r.u) || 0 }));
  }
  return { record, recordOnce, summary, operatorTotals };
};
