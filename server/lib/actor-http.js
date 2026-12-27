/* REPO-P1.1 — the only place an HTTP request becomes an Actor Context (server/lib/actor.js).
 *
 * Trusted sources only: req.user (set by authentication), req.actor + req.actorRole (set by orgs.applyActAs after it checked
 * the X-Act-As membership and the editor allow-list). Nothing a client sends — body, query, headers (X-Act-As included) —
 * is read here, so a forged actor context cannot enter.
 *
 *   no delegation                          → personal(req.user)
 *   req.actor + req.actorRole (org)        → delegated(req.user (the org), req.actor, req.actorRole)
 *   { staffFor: accountId }, admin, own    → staff(req.user, accountId)   (an admin acting on an account from an admin route)
 *
 * An incomplete or contradictory request (no user, half a delegation, staffFor from a non-admin or while delegated) throws
 * actor_invalid: a server bug, never something to guess around. */
const A = require("./actor");

function invalid(msg) {
  return Object.assign(new Error("actor context: " + msg), { code: "actor_invalid" });
}

/** @param {any} req  @param {{ staffFor?: string }} [opts] */
function actorFromRequest(req, opts) {
  const user = req && req.user;
  if (!user || typeof user !== "object") throw invalid("no authenticated user");
  const hasActor = req.actor !== undefined && req.actor !== null;
  const hasRole = req.actorRole !== undefined && req.actorRole !== null;
  const staffFor = opts && opts.staffFor !== undefined ? opts.staffFor : undefined;
  if (hasActor !== hasRole) throw invalid("incomplete delegation");
  if (hasActor) {
    if (staffFor !== undefined) throw invalid("staff action while acting for an organisation");
    if (user.account_type !== "org") throw invalid("delegation target is not an organisation");
    return A.delegated(user, req.actor, req.actorRole, { via: "http" });
  }
  if (staffFor !== undefined) return A.staff(user, staffFor, { via: "http" });
  return A.personal(user, { via: "http" });
}

module.exports = { actorFromRequest };
