/* REPO-P1.1 unit — Actor Context (server/lib/actor.js) and its HTTP adapter (server/lib/actor-http.js): the acting account
 * and the human are always separate, organisation admin ≠ platform staff, system work names its job, the record is
 * immutable, and nothing a client sends can become an actor. */
const test = require("node:test"),
  assert = require("node:assert");
const A = require("../../server/lib/actor");
const { actorFromRequest } = require("../../server/lib/actor-http");

const person = (id, extra = {}) => ({ id, account_type: "person", role: "user", ...extra });
const org = id => ({ id, account_type: "org", role: "user" });
const P = person("u_pers1"),
  O = org("u_org1"),
  OWN = person("u_own1"),
  ADM = person("u_oadm1"),
  ED = person("u_edit1"),
  STAFF = person("u_staff1", { role: "admin" });
const bad = (fn, re) => assert.throws(fn, e => e.code === "actor_invalid" && (!re || re.test(e.message)));
const shape = a => Object.keys(a).sort();
const KEYS = ["actingAccountId", "actorRole", "actorType", "actorUserId", "systemName", "v", "via"];

test("personal: the person is both the account and the actor", () => {
  const a = A.personal(P);
  assert.deepEqual({ ...a }, { v: 1, actingAccountId: "u_pers1", actorUserId: "u_pers1", actorRole: "self", actorType: "user", via: "http", systemName: null });
  assert.deepEqual(shape(a), KEYS);
  assert.equal(A.personal("u_pers1", { via: "bus" }).via, "bus", "an id is accepted, via is overridable");
  bad(() => A.personal(O), /organisation/);
});

test("organisation owner / admin / editor: the org owns it, the human did it", () => {
  for (const [h, role] of [
    [OWN, "owner"],
    [ADM, "admin"],
    [ED, "editor"]
  ]) {
    const a = A.delegated(O, h, role);
    assert.equal(a.actingAccountId, "u_org1");
    assert.equal(a.actorUserId, h.id);
    assert.equal(a.actorRole, role);
    assert.equal(a.actorType, role);
    assert.equal(a.via, "http");
    assert.equal(a.systemName, null);
  }
  bad(() => A.delegated(O, ED, "self"), /role/);
  bad(() => A.delegated(O, ED, "staff"), /role/);
  bad(() => A.delegated(O, ED, undefined), /role/);
  bad(() => A.delegated(P, ED, "editor"), /not an organisation/);
  bad(() => A.delegated(O, org("u_org2"), "owner"), /person/);
  bad(() => A.delegated(O, O, "owner"), /person/);
});

test("organisation admin and platform staff never mix", () => {
  const orgAdmin = A.delegated(O, ADM, "admin"),
    st = A.staff(STAFF, "u_pers1");
  assert.equal(orgAdmin.actorType, "admin");
  assert.equal(orgAdmin.actorRole, "admin");
  assert.equal(st.actorType, "staff");
  assert.equal(st.actorRole, null);
  assert.equal(st.actingAccountId, "u_pers1");
  assert.equal(st.actorUserId, "u_staff1");
  bad(() => A.staff(ADM, "u_pers1"), /platform administrator/, "an org admin is not staff");
  bad(() => A.staff("u_staff1", "u_pers1"), /platform administrator/, "a bare id cannot claim staff");
  bad(() => A.staff(STAFF, null), /account/);
  // a hand-built record cannot relabel one as the other
  bad(() => A.assertActor({ ...orgAdmin, actorType: "staff" }), /staff/);
  bad(() => A.assertActor({ ...st, actorType: "admin" }), /role/);
  bad(() => A.assertActor({ ...st, actorRole: "admin" }), /staff/);
});

test("system: no human, names its job, optional account", () => {
  const a = A.system("mjt.conversion", null);
  assert.deepEqual(
    { ...a },
    { v: 1, actingAccountId: null, actorUserId: null, actorRole: null, actorType: "system", via: "job", systemName: "mjt.conversion" }
  );
  const b = A.system("mining.daily", "u_pers1", { via: "bus" });
  assert.equal(b.actingAccountId, "u_pers1");
  assert.equal(b.systemName, "mining.daily");
  assert.equal(b.via, "bus");
  bad(() => A.system("", null), /systemName/);
  bad(() => A.system("Bad Name", null), /systemName/);
  bad(() => A.system(undefined, null), /systemName/);
  bad(() => A.assertActor({ ...a, actorUserId: "u_pers1" }), /human/);
  bad(() => A.assertActor({ ...a, actorRole: "owner" }), /role/);
  bad(() => A.assertActor({ ...A.personal(P), systemName: "x.y" }), /system actors only/);
});

test("validation: ids, roles, types, via, version, extra fields", () => {
  for (const id of [undefined, null, "", "system", "a b", "x".repeat(65), "../etc", 42, {}]) bad(() => A.personal(id), /id/);
  bad(() => A.delegated("u_org1", "u_org1", "owner"), /own actor/);
  const ok = A.delegated(O, ED, "editor");
  bad(() => A.assertActor({ ...ok, actorType: "moderator", actorRole: "moderator" }), /actorType/);
  bad(() => A.assertActor({ ...ok, actorRole: "moderator" }), /actorRole/);
  bad(() => A.assertActor({ ...ok, via: "cli" }), /via/);
  bad(() => A.personal(P, { via: "cli" }), /via/);
  bad(() => A.assertActor({ ...ok, v: 2 }), /version/);
  bad(() => A.assertActor({ ...ok, extra: 1 }), /fields/);
  const { via: _via, ...missing } = ok;
  bad(() => A.assertActor(missing), /fields/);
  bad(() => A.assertActor({ ...A.personal(P), actingAccountId: "u_other" }), /own account/);
  bad(() => A.assertActor(null));
  bad(() => A.assertActor([]));
  bad(() => A.assertActor("u_pers1"));
  assert.equal(A.assertActor(ok), ok, "a valid actor is returned unchanged");
  assert.deepEqual(A.assertActor(JSON.parse(JSON.stringify(ok))), { ...ok }, "a serialized actor (bus, job payload) still validates");
});

test("immutable: no field can change, none can be added or removed", () => {
  for (const a of [A.personal(P), A.delegated(O, ED, "editor"), A.staff(STAFF, "u_pers1"), A.system("x.job", null)]) {
    assert.ok(Object.isFrozen(a));
    assert.throws(() => {
      "use strict";
      a.actingAccountId = "u_evil";
    }, TypeError);
    assert.throws(() => {
      "use strict";
      a.added = 1;
    }, TypeError);
    assert.throws(() => {
      "use strict";
      delete a.actorUserId;
    }, TypeError);
    assert.notEqual(a.actingAccountId, "u_evil");
  }
});

test('actorIdForStorage: the human, or "system"', () => {
  assert.equal(A.actorIdForStorage(A.personal(P)), "u_pers1");
  assert.equal(A.actorIdForStorage(A.delegated(O, OWN, "owner")), "u_own1", "owner acting as the org → the owner, never the org");
  assert.equal(A.actorIdForStorage(A.delegated(O, ED, "editor")), "u_edit1");
  assert.equal(A.actorIdForStorage(A.staff(STAFF, "u_pers1")), "u_staff1");
  assert.equal(A.actorIdForStorage(A.system("mjt.conversion", "u_pers1")), A.SYSTEM_ID);
  assert.equal(A.SYSTEM_ID, "system");
  bad(() => A.actorIdForStorage({ actorType: "user" }));
});

/* ---- HTTP adapter ---- */
const req = o => ({ headers: {}, body: {}, query: {}, ...o });

test("actorFromRequest: personal, owner / admin / editor as the org, staff", () => {
  assert.deepEqual({ ...actorFromRequest(req({ user: P })) }, { ...A.personal(P) });
  for (const [h, role] of [
    [OWN, "owner"],
    [ADM, "admin"],
    [ED, "editor"]
  ]) {
    const a = actorFromRequest(req({ user: O, actor: h, actorRole: role }));
    assert.equal(a.actingAccountId, "u_org1");
    assert.equal(a.actorUserId, h.id);
    assert.equal(a.actorType, role);
    assert.equal(a.via, "http");
  }
  const st = actorFromRequest(req({ user: STAFF }), { staffFor: "u_pers1" });
  assert.equal(st.actorType, "staff");
  assert.equal(st.actingAccountId, "u_pers1");
  assert.equal(st.actorUserId, "u_staff1");
  assert.equal(actorFromRequest(req({ user: STAFF })).actorType, "user", "an admin on their own account is a personal actor, not staff");
});

test("actorFromRequest: incomplete or contradictory context is refused", () => {
  bad(() => actorFromRequest(req({})), /authenticated/);
  bad(() => actorFromRequest(null), /authenticated/);
  bad(() => actorFromRequest(req({ user: O, actor: ED })), /incomplete/);
  bad(() => actorFromRequest(req({ user: P, actorRole: "editor" })), /incomplete/);
  bad(() => actorFromRequest(req({ user: P, actor: ED, actorRole: "editor" })), /not an organisation/);
  bad(() => actorFromRequest(req({ user: O, actor: ED, actorRole: "moderator" })), /role/);
  bad(() => actorFromRequest(req({ user: O })), /organisation/, "an org with no human behind it");
  bad(() => actorFromRequest(req({ user: P }), { staffFor: "u_x1" }), /platform administrator/);
  bad(() => actorFromRequest(req({ user: O, actor: STAFF, actorRole: "owner" }), { staffFor: "u_x1" }), /staff action/);
});

test("actorFromRequest: nothing the client sends becomes an actor", () => {
  const forged = { v: 1, actingAccountId: "u_org1", actorUserId: "u_victim", actorRole: "owner", actorType: "owner", via: "http", systemName: null };
  const r = req({
    user: P,
    body: { actor: forged, actorContext: forged, actingAccountId: "u_org1", actorType: "staff" },
    query: { actor: "u_victim", actorType: "staff" },
    headers: { "x-act-as": "u_org1", "x-actor": JSON.stringify(forged), "x-actor-role": "owner", "x-actor-type": "staff" }
  });
  assert.deepEqual({ ...actorFromRequest(r) }, { ...A.personal(P) }, "only req.user counts; X-Act-As alone (not resolved by orgs) is ignored");
  // a staffFor option is the server's choice; a role or type in the request never promotes anyone
  assert.equal(actorFromRequest(req({ user: P, headers: { "x-actor-type": "staff" } })).actorType, "user");
});
