/* v2.233.4 «رسالة الإلغاء الصادقة»: since v2.233.3 the server refuses (409) to cancel a Pi payment once Pi reports a txid.
 * The client used to fire the cancel, ignore its answer and always say «أُلغيت عملية الدفع، لم يُخصم شيء.» even when the
 * wallet had already signed. Now MPPi.pay() waits for the cancel answer: 200 → the old "cancelled, nothing charged" path
 * (unchanged); 409 → a pending error (code pi_tx_in_flight) with «قيد التأكيد» wording and no "nothing charged" claim;
 * any other failure → a neutral "couldn't confirm the cancel" error. The unified pay button shows each one accordingly. */
const test = require("node:test"); const assert = require("node:assert/strict");
const fs = require("node:fs"); const path = require("node:path"); const vm = require("node:vm");
const root = path.join(__dirname, "../..");
const src = fs.readFileSync(path.join(root, "pi-ui.js"), "utf8");

const NOTHING = "لم يُخصم شيء";
const PENDING = "الدفعة قيد التأكيد على شبكة Pi وستكتمل تلقائياً، وستجد نتيجتها في سجل مدفوعاتك.";
const UNSURE = "تعذّر التأكد من إلغاء الدفعة. سنراجع حالتها تلقائياً ونحدّثها في سجل مدفوعاتك.";

function el() { // the few DOM bits payButton touches
  const kids = {};
  const e = { dataset: {}, className: "", textContent: "", innerHTML: "", disabled: false, hidden: false, attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
    querySelector(sel) { return kids[sel] || (kids[sel] = el()); } };
  return e;
}

/* cancelAnswer: "ok" | 409 | 500 | "offline"; piEvent: which Pi SDK callback fires after approval */
function load({ cancelAnswer = "ok", piEvent = "cancel" } = {}) {
  const calls = [];
  const apiFn = async (m, p, b) => {
    calls.push([m, p, b]);
    if (p === "/api/pi/payments") return { id: "int_1", amount: 1, memo: "m", metadata: { intentId: "int_1" } };
    if (p === "/api/pi/payments/approve") return { ok: true };
    if (p === "/api/pi/payments/cancel") {
      if (cancelAnswer === "ok") return { ok: true, id: "int_1", status: "cancelled" };
      if (cancelAnswer === "offline") throw Object.assign(new Error("تعذر الاتصال بالخادم"), { status: 0 });
      throw Object.assign(new Error("وصلت المعاملة إلى شبكة Pi؛ لا يمكن إلغاؤها الآن"), { status: cancelAnswer, code: cancelAnswer === 409 ? "conflict" : "server" });
    }
    throw new Error("unexpected " + p);
  };
  const Pi = { createPayment(data, cb) {
    setTimeout(async () => {
      cb.onReadyForServerApproval("pay_1");
      await new Promise((r) => setTimeout(r, 5));
      if (piEvent === "cancel") cb.onCancel("pay_1");
      else cb.onError(new Error("wallet closed"), { identifier: "pay_1" });
    }, 0);
  } };
  const win = { Pi };
  const document = { getElementById: () => null, head: { insertAdjacentHTML() { }, appendChild() { } }, createElement: () => el() };
  const ctx = { window: win, document, location: { hash: "#/feed" }, console, setTimeout, clearTimeout, Promise, encodeURIComponent,
    Remote: { on: true, api: apiFn }, esc: (s) => String(s), toast() { }, sheet() { }, closeSheet() { },
    MPRoutes: { add() { }, extend() { } },
    PiAdapter: { config: async () => ({ enabled: true, network: "testnet" }), inPiBrowser: () => true, init: async () => true,
      authenticate: async () => ({ accessToken: "t" }), flushIncomplete: async () => [] } };
  vm.createContext(ctx);
  vm.runInContext(src + "\n;this.__P = window.MPPi;", ctx);
  return { P: ctx.__P, calls };
}

test("cancel accepted (200): unchanged — cancelled error, button says nothing was charged", async () => {
  const { P, calls } = load({ cancelAnswer: "ok" });
  const e = await P.pay({ amount: 1, memo: "m", purpose: "tip" }).catch((x) => x);
  assert.equal(e.cancelled, true); assert.equal(e.pending, undefined);
  assert.ok(calls.some(([, p, b]) => p === "/api/pi/payments/cancel" && b.paymentId === "pay_1"));
  const box = P.payButton({ amount: 1, memo: "m", purpose: "tip" }); await new Promise((r) => setTimeout(r, 5));
  await box.querySelector("button").onclick(); await new Promise((r) => setTimeout(r, 30));
  const note = box.querySelector(".pi-note");
  assert.equal(note.innerHTML, "أُلغيت عملية الدفع، لم يُخصم شيء."); assert.equal(box.dataset.state, "idle");
});

test("cancel refused (409, txid on Pi): pending error, never «لم يُخصم شيء»", async () => {
  const { P } = load({ cancelAnswer: 409 });
  const e = await P.pay({ amount: 1, memo: "m", purpose: "ai" }).catch((x) => x);
  assert.equal(e.cancelled, undefined, "not reported as cancelled");
  assert.equal(e.pending, true); assert.equal(e.code, "pi_tx_in_flight"); assert.equal(e.intentId, "int_1");
  assert.equal(e.message, PENDING); assert.ok(!e.message.includes(NOTHING));
  assert.equal(e.status, undefined, "no status: paid-ui treats a bare 409 as already unlocked");
  const box = P.payButton({ amount: 1, memo: "m", purpose: "ai" }); await new Promise((r) => setTimeout(r, 5));
  await box.querySelector("button").onclick(); await new Promise((r) => setTimeout(r, 30));
  const note = box.querySelector(".pi-note");
  assert.ok(note.innerHTML.startsWith(PENDING)); assert.ok(!note.innerHTML.includes(NOTHING));
  assert.match(note.innerHTML, /#\/receipt\/int_1/);
  assert.equal(box.dataset.state, "done", "button stays disabled, no second payment while confirming");
  assert.ok(!/err/.test(note.className));
});

test("onError after signing with a refused cancel (409) is also reported as pending", async () => {
  const { P } = load({ cancelAnswer: 409, piEvent: "error" });
  const e = await P.pay({ amount: 1, memo: "m", purpose: "market" }).catch((x) => x);
  assert.equal(e.pending, true); assert.equal(e.message, PENDING);
});

test("onError with an accepted cancel keeps the old generic error (no «nothing charged» claim)", async () => {
  const { P } = load({ cancelAnswer: "ok", piEvent: "error" });
  const e = await P.pay({ amount: 1, memo: "m", purpose: "market" }).catch((x) => x);
  assert.equal(e.cancelled, undefined); assert.equal(e.pending, undefined);
  assert.match(e.message, /^تعذّرت عملية الدفع: wallet closed$/);
});

for (const ans of [500, "offline"]) {
  test(`cancel answer unknown (${ans}): neutral "couldn't confirm" message, no «nothing charged»`, async () => {
    const { P } = load({ cancelAnswer: ans });
    const e = await P.pay({ amount: 1, memo: "m", purpose: "donation" }).catch((x) => x);
    assert.equal(e.cancelled, undefined); assert.equal(e.pending, undefined);
    assert.equal(e.code, "pi_cancel_unconfirmed"); assert.equal(e.message, UNSURE);
    const box = P.payButton({ amount: 1, memo: "m", purpose: "donation" }); await new Promise((r) => setTimeout(r, 5));
    await box.querySelector("button").onclick(); await new Promise((r) => setTimeout(r, 30));
    const note = box.querySelector(".pi-note");
    assert.equal(note.innerHTML, UNSURE); assert.ok(!note.innerHTML.includes(NOTHING));
  });
}

test("purpose screens show «لم يُخصم شيء» only for e.cancelled; the pending/unsure errors reach their message path", () => {
  // each purpose UI branches on e.cancelled; anything else goes through errText(e) / e.message, which returns an Arabic
  // message when the error has a code — the new errors always carry one
  for (const f of ["tips-ui.js", "paid-ui.js", "market-ui.js", "ads-ui.js", "membership-ui.js", "market-v5-ui.js"]) {
    const s = fs.readFileSync(path.join(root, f), "utf8");
    const lines = s.split("\n").filter((l) => /لم يُخصم شيء\.|ما انخصم شيء/.test(l) && /cancelled/.test(l));
    assert.ok(lines.length >= 1, f);
    for (const l of lines) assert.match(l, /e2?\??\.cancelled \?|e2?\??\.cancelled\)/, f + ": message gated on e.cancelled");
  }
});

test("English translations exist for the new messages", () => {
  const en = fs.readFileSync(path.join(root, "i18n-enplus.js"), "utf8");
  for (const k of [PENDING, UNSURE]) assert.ok(en.includes(JSON.stringify(k) + ":"), k);
  assert.ok(!/nothing (was )?charged/i.test(en.split(JSON.stringify(PENDING) + ":")[1].split("\n")[0]));
});
