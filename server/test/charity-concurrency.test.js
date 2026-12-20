/* Regression coverage for PR #70: volunteer decisions must be compare-and-set under concurrent requests.
 * The barrier forces both HTTP handlers to read the same pre-decision state before either may write.
 * Runs through the normal boot helper, so the same test is exercised against SQLite and PostgreSQL. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");

let H, admin, owner, NOW = Date.parse("2027-04-01T09:00:00Z");
const db = () => H.app.ctx.db;

async function mk(handle, name = "عضو " + handle) {
  H.app.ctx.rl.w.clear();
  const c = new H.Client();
  const r = await c.req("POST", "/api/auth/register", { name, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error);
  c.id = r.user.id;
  return c;
}

async function createSignup(label) {
  const volunteer = await mk("cas_" + label);
  const body = {
    title: "اختبار سلامة قرارات التطوع " + label,
    descr: "فرصة تطوعية لاختبار سلامة القرارات المتزامنة بين مسؤولي الجمعية.",
    city: "جدة",
    startsAt: new Date(NOW - 2 * 60 * 60 * 1000).toISOString(),
    endsAt: new Date(NOW + 2 * 60 * 60 * 1000).toISOString(),
    slots: 10,
    hours: 3
  };
  const made = await owner.req("POST", "/api/charity/orgs/" + createSignup.orgId + "/opportunities", body);
  assert.equal(made.status, 200, made.error);
  const signup = await volunteer.req("POST", "/api/charity/opportunities/" + made.opportunity.id + "/signup", {});
  assert.equal(signup.status, 200, signup.error);
  const view = await owner.req("GET", "/api/charity/opportunities/" + made.opportunity.id);
  const sid = view.signups.find((s) => s.user?.id === volunteer.id || s.user?.handle === volunteer.handle)?.id || view.signups[0]?.id;
  assert.ok(sid, "signup id exists");
  const accepted = await owner.req("POST", "/api/charity/signups/" + sid, { action: "accept" });
  assert.equal(accepted.status, 200, accepted.error);
  return { volunteer, sid };
}

/** Force two handlers to finish their initial signup read before either can continue. */
async function raceAtInitialRead(sid, requests) {
  const d = db(), originalGet = d.get.bind(d);
  let reads = 0, release;
  const gate = new Promise((resolve) => { release = resolve; });
  d.get = async (sql, args) => {
    const row = await originalGet(sql, args);
    if (String(sql).replace(/\\s+/g, " ").trim() === "SELECT * FROM vol_signups WHERE id=$1" && args?.[0] === sid) {
      reads += 1;
      if (reads === 2) release();
      await gate;
    }
    return row;
  };
  try { return await Promise.all(requests()); }
  finally { d.get = originalGet; }
}

test.before(async () => {
  H = await boot({ charityOpts: { jobs: false, now: () => NOW } });
  admin = await mk("cas_admin");
  owner = await mk("cas_owner", "مسؤول الجمعية");
  createSignup.orgId = null;
  const orgBody = {
    name: "جمعية اختبار التطوع",
    kind: "charity",
    registry: "جهة اختبار مسجلة",
    licenseNo: "CAS-123",
    city: "جدة",
    country: "السعودية",
    descr: "جمعية اختبارية تعمل على تنظيم فرص التطوع واختبار سلامة قرارات التسجيل."
  };
  const registered = await owner.req("POST", "/api/charity/orgs", orgBody);
  assert.equal(registered.status, 200, registered.error);
  createSignup.orgId = registered.org.id;
  const verified = await admin.req("POST", "/api/admin/charity/orgs/" + createSignup.orgId, { status: "verified" });
  assert.equal(verified.status, 200, verified.error);
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("concurrent volunteer decisions are single-winner and keep certificates/hours consistent", async () => {
  // attended vs decline: whichever wins owns the final state; a losing request must be 409.
  {
    const { volunteer, sid } = await createSignup("decline");
    const [a, b] = await raceAtInitialRead(sid, () => [
      owner.req("POST", "/api/charity/signups/" + sid, { action: "attended", hours: 2.5 }),
      owner.req("POST", "/api/charity/signups/" + sid, { action: "decline" })
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    const row = await db().get("SELECT status, hours, cert_code FROM vol_signups WHERE id=$1", [sid]);
    const mine = await volunteer.req("GET", "/api/charity/me");
    assert.equal(mine.hours, row.status === "attended" ? 2.5 : 0);
    if (row.status === "attended") {
      assert.equal(Number(row.hours), 2.5);
      assert.ok(row.cert_code);
      assert.equal(Number((await db().get("SELECT COUNT(*) n FROM certificates WHERE code=$1", [row.cert_code])).n), 1);
    } else {
      assert.equal(row.status, "declined");
      assert.equal(Number(row.hours || 0), 0);
      assert.equal(row.cert_code, null);
    }
  }

  // attended vs no_show: exactly one transition can claim the accepted row.
  {
    const { volunteer, sid } = await createSignup("noshow");
    const [a, b] = await raceAtInitialRead(sid, () => [
      owner.req("POST", "/api/charity/signups/" + sid, { action: "attended", hours: 3 }),
      owner.req("POST", "/api/charity/signups/" + sid, { action: "no_show" })
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    const row = await db().get("SELECT status, hours, cert_code FROM vol_signups WHERE id=$1", [sid]);
    const mine = await volunteer.req("GET", "/api/charity/me");
    assert.equal(mine.hours, row.status === "attended" ? 3 : 0);
    if (row.status === "attended") {
      assert.equal(Number(row.hours), 3);
      assert.ok(row.cert_code);
      assert.equal(Number((await db().get("SELECT COUNT(*) n FROM certificates WHERE code=$1", [row.cert_code])).n), 1);
    } else {
      assert.equal(row.status, "no_show");
      assert.equal(Number(row.hours || 0), 0);
      assert.equal(row.cert_code, null);
    }
  }

  // Two simultaneous attended requests cannot issue duplicate certificates or double-count hours.
  {
    const { volunteer, sid } = await createSignup("duplicate");
    const [a, b] = await raceAtInitialRead(sid, () => [
      owner.req("POST", "/api/charity/signups/" + sid, { action: "attended", hours: 3 }),
      owner.req("POST", "/api/charity/signups/" + sid, { action: "attended", hours: 3 })
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    const row = await db().get("SELECT status, hours, cert_code FROM vol_signups WHERE id=$1", [sid]);
    assert.equal(row.status, "attended");
    assert.equal(Number(row.hours), 3);
    assert.ok(row.cert_code);
    assert.equal(Number((await db().get("SELECT COUNT(*) n FROM certificates WHERE code=$1", [row.cert_code])).n), 1);
    assert.equal((await volunteer.req("GET", "/api/charity/me")).hours, 3);
    const repeat = await owner.req("POST", "/api/charity/signups/" + sid, { action: "attended", hours: 3 });
    assert.equal(repeat.status, 409);
    assert.equal(Number((await db().get("SELECT hours FROM vol_signups WHERE id=$1", [sid])).hours), 3);
  }
});
