/* v2.149.7 → v2.188: the AI messages the server sends to the client must have an English catalogue entry, so the English UI never
 * shows them in Arabic. v2.188 removed the app's free allowance (503 «free use off» / 429 «free limit»); the AI Core gate messages
 * (vault not configured, Plus required, no connection) replaced them. */
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ROOT = path.join(__dirname, "..", "..");
function cat() { const ctx = { window: {} }; vm.createContext(ctx); for (const f of ["i18n-en.js", "i18n-enplus.js", "i18n-enextra.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx); return ctx.window.MPI18N.en; }
test("AI Core gate messages (vault / Plus / connection) have English entries", () => {
  const { MSG } = require(path.join(ROOT, "server/ai-core/permissions.js"))({ db: null, vault: {}, membership: () => null });
  const en = cat();
  for (const k of ["vault", "plus", "conn"]) assert.ok(en[MSG[k]], k + ": " + MSG[k]);
});
test("the app's free allowance is gone from the server (no app-paid AI)", () => {
  const src = fs.readFileSync(path.join(ROOT, "server/services/aihub.js"), "utf8");
  assert.ok(!/OFF_FREE|free_limit|AIHUB_FREE_KEY/.test(src));
});
