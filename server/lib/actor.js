/* REPO-P1.1 — Actor Context: one immutable record of WHO did an operation and ON WHOSE ACCOUNT it is written.
 *
 *   actingAccountId  the account the operation belongs to (a person or an organisation) — whose balance / record it is
 *   actorUserId      the human who actually did it; null only for automated (system) work
 *   actorRole        the human's role inside the acting account: self | owner | admin | editor; null for staff and system
 *   actorType        user (a person on their own account) | owner | admin | editor (a team member acting for an organisation)
 *                    | staff (a platform administrator acting on someone's account) | system (automated work)
 *   via              where it entered: http | job | bus | migration
 *   systemName       the automated process (e.g. "mjt.conversion"); set for system, null otherwise
 *
 * `admin` is an ORGANISATION role (org_members.role). A platform administrator (users.role = 'admin') acting on another
 * account is `staff` — the two are never interchangeable.
 *
 * `systemName` exists because a system actor has no human id: without it every automated write would read just "system"
 * and the job that produced it would be lost. It is the only field beyond the base contract.
 *
 * This module is pure: it imports nothing from HTTP, the services or the ledgers, so any layer may depend on it and it
 * depends on none of them. Reading an HTTP request is server/lib/actor-http.js's job alone.
 * Invalid input is a programming error (plain Error, code "actor_invalid"), never a client error. */

const VERSION = 1;
const TYPES = Object.freeze(["user", "owner", "admin", "editor", "staff", "system"]);
const ROLES = Object.freeze(["self", "owner", "admin", "editor"]); // or null
const ORG_ROLES = Object.freeze(["owner", "admin", "editor"]);
const VIA = Object.freeze(["http", "job", "bus", "migration"]);
const KEYS = Object.freeze(["v", "actingAccountId", "actorUserId", "actorRole", "actorType", "via", "systemName"]);
const SYSTEM_ID = "system"; // the storage value of a system actor; reserved, never a valid account or user id
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const NAME_RE = /^[a-z][a-z0-9_.:-]{1,63}$/;

function invalid(msg) {
  return Object.assign(new Error("actor context: " + msg), { code: "actor_invalid" });
}
const validId = v => typeof v === "string" && ID_RE.test(v) && v !== SYSTEM_ID;
/** an id or an object carrying one (a users row) */
const idOf = (x, what) => {
  const v = x && typeof x === "object" ? x.id : x;
  if (!validId(v)) throw invalid(`${what} id missing or invalid`);
  return v;
};
const isOrgRow = x => !!x && typeof x === "object" && x.account_type === "org";

/** Validates the shape and every invariant; returns the actor unchanged. Throws actor_invalid otherwise. */
function assertActor(a) {
  if (!a || typeof a !== "object" || Array.isArray(a)) throw invalid("not an object");
  const keys = Object.keys(a);
  if (keys.length !== KEYS.length || !KEYS.every(k => keys.includes(k))) throw invalid("unexpected fields");
  if (a.v !== VERSION) throw invalid("unknown version " + a.v);
  if (!TYPES.includes(a.actorType)) throw invalid("unknown actorType " + a.actorType);
  if (a.actorRole !== null && !ROLES.includes(a.actorRole)) throw invalid("unknown actorRole " + a.actorRole);
  if (!VIA.includes(a.via)) throw invalid("unknown via " + a.via);
  const t = a.actorType;
  if (t === "system") {
    if (a.actorUserId !== null) throw invalid("system has no human actor");
    if (a.actorRole !== null) throw invalid("system has no role");
    if (typeof a.systemName !== "string" || !NAME_RE.test(a.systemName)) throw invalid("system needs a systemName");
    if (a.actingAccountId !== null && !validId(a.actingAccountId)) throw invalid("actingAccountId invalid");
    return a;
  }
  if (a.systemName !== null) throw invalid("systemName is for system actors only");
  if (!validId(a.actingAccountId)) throw invalid("actingAccountId missing or invalid");
  if (!validId(a.actorUserId)) throw invalid("actorUserId missing or invalid");
  if (t === "user") {
    if (a.actorRole !== "self") throw invalid("a personal actor has role self");
    if (a.actorUserId !== a.actingAccountId) throw invalid("a personal actor acts on their own account");
  } else if (t === "staff") {
    if (a.actorRole !== null) throw invalid("staff holds no role in the target account");
  } else {
    // owner | admin | editor: a team member acting for an organisation
    if (a.actorRole !== t) throw invalid("organisation role and type must match");
    if (a.actorUserId === a.actingAccountId) throw invalid("an organisation is never its own actor");
  }
  return a;
}

function make(fields, via) {
  const a = {
    v: VERSION,
    actingAccountId: fields.actingAccountId,
    actorUserId: fields.actorUserId,
    actorRole: fields.actorRole,
    actorType: fields.actorType,
    via,
    systemName: fields.systemName ?? null
  };
  return Object.freeze(assertActor(a));
}
const viaOf = (o, dflt) => (o && o.via !== undefined ? o.via : dflt);

/** a person acting on their own account */
function personal(user, o) {
  if (isOrgRow(user)) throw invalid("an organisation cannot act by itself");
  const uid = idOf(user, "user");
  return make({ actingAccountId: uid, actorUserId: uid, actorRole: "self", actorType: "user" }, viaOf(o, "http"));
}

/** a team member (owner | admin | editor) acting for an organisation. The caller has already verified the membership
 *  (orgs.applyActAs); this only records it. */
function delegated(org, human, role, o) {
  if (org && typeof org === "object" && org.account_type !== undefined && org.account_type !== "org") throw invalid("not an organisation account");
  if (isOrgRow(human)) throw invalid("the actor must be a person");
  if (!ORG_ROLES.includes(role)) throw invalid("unknown organisation role " + role);
  return make({ actingAccountId: idOf(org, "organisation"), actorUserId: idOf(human, "actor"), actorRole: role, actorType: role }, viaOf(o, "http"));
}

/** a platform administrator acting on an account (their own or someone else's) */
function staff(admin, accountId, o) {
  if (!admin || typeof admin !== "object" || admin.role !== "admin") throw invalid("staff must be a platform administrator");
  if (isOrgRow(admin)) throw invalid("the actor must be a person");
  return make({ actingAccountId: idOf(accountId, "account"), actorUserId: idOf(admin, "staff"), actorRole: null, actorType: "staff" }, viaOf(o, "http"));
}

/** automated work. `accountId` is the account it is written on, or null for platform-wide work (e.g. a batch). */
function system(name, accountId, o) {
  const acc = accountId === null || accountId === undefined ? null : idOf(accountId, "account");
  return make({ actingAccountId: acc, actorUserId: null, actorRole: null, actorType: "system", systemName: name }, viaOf(o, "job"));
}

/** the value an existing single actor column (e.g. mjt_tx.actor_id) holds: the human, or "system" */
function actorIdForStorage(a) {
  assertActor(a);
  return a.actorType === "system" ? SYSTEM_ID : a.actorUserId;
}

module.exports = { VERSION, TYPES, ROLES, ORG_ROLES, VIA, SYSTEM_ID, personal, delegated, staff, system, assertActor, actorIdForStorage };
