"use strict";
/* v2.214 (security pack 1, item 1): protective checks fail CLOSED.
 * An age (minor) or block check that cannot be answered — a database error, a timeout, a service that threw —
 * must never be read as "not a minor" / "not blocked". Callers throw `unverifiable()` instead, so the protected
 * operation is refused with 503 verify_unavailable (nothing is written, nothing is shown, nothing is sent). */
const { HttpError } = require("./core");

function unverifiable(check, cause) {
  const e = new HttpError(503, "تعذّر التحقق الآن، حاول بعد قليل", "verify_unavailable");
  e.check = check;
  if (cause) e.cause = cause;
  return e;
}
/** `.catch(failClosed("block"))` — rethrows any error as 503 verify_unavailable */
const failClosed = (check) => (cause) => { throw unverifiable(check, cause); };

module.exports = { unverifiable, failClosed };
