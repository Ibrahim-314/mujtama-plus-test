/* v2.234.0 (M1) — «إيقاف مجتمع كوين مؤقتاً»: ONE switch that pauses every MJT balance movement while keeping everything a
 * member has. Owner decisions (2027-01-02): mining claims are held, the automatic release of held rewards is frozen, the 14-day
 * deadline of held transfers does not run during the pause, and no new MJT is earned while paused (dropped, not accrued).
 *
 * Where the switch lives: server/config/app-defaults.js → mjt.pause.on (a value in the CODE). Not an environment variable (that
 * would need a Render change) and not a database row (the live database can be wiped on deploy, and ensureSources() re-writes
 * the source rows at every boot). Turning the pause on or off = a pull request + deploy. Tests inject it through
 * createApp({ mjtPause }) (a boolean, an object like DEF.mjt.pause, or a function returning a boolean) — never through env.
 *
 * What the pause does NOT do: it deletes nothing, zeroes nothing, cancels nothing. Balances, the ledger, the reward journal,
 * mining sessions, held rewards, held transfers, service entitlements (studio_extended, quota top-ups, courses unlocked with
 * MJT) all stay exactly as they are; reads (wallet, history, verify()) stay open.
 *
 * Pause windows (for the 72-hour release and the 14-day transfer deadline): the first boot / sweep that sees the pause opens a
 * window {from} in mjt_settings key 'pause_windows'; the first boot / sweep after the pause is lifted closes it {to}. A held
 * item's age = now − created_at − (time inside pause windows), so pause time never counts toward a deadline. The windows live in
 * the same database as the holds they measure: if that database is wiped, the holds are gone with it, so nothing can be
 * measured wrongly. Hold rows themselves are never rewritten (no deadline is "extended" in the data). A window is recorded at
 * sweep granularity (60 s); downtime around a deploy counts as paused, which only ever makes a deadline later, never earlier. */
"use strict";
const { HttpError } = require("./core");
const DEF = require("../config/app-defaults");

const CODE = "mjt_paused";
const MESSAGE = "مجتمع كوين موقوف مؤقتاً — رصيدك وسجلك وكل حقوقك محفوظة كما هي، وتعود العمليات عند انتهاء الإيقاف.";
const MESSAGE_EN = "Mujtama Coin is paused for now — your balance, history and rights are kept exactly as they are.";
const KEY = "pause_windows";

/** @param {{ override?: boolean | { on?: boolean, since?: string|null } | (() => boolean) | null }} [o] */
function createMjtPause(o = {}) {
  const ov = o.override;
  const cfg = () => {
    if (typeof ov === "function") return { ...(DEF.mjt.pause || {}), on: !!ov() };
    if (typeof ov === "boolean") return { ...(DEF.mjt.pause || {}), on: ov };
    if (ov && typeof ov === "object") return { ...(DEF.mjt.pause || {}), ...ov, on: !!ov.on };
    return DEF.mjt.pause || { on: false };
  };
  const on = () => !!cfg().on;
  /** the 409 every refused MJT write answers while paused (what = the Arabic name of the refused action, optional) */
  function error(what) {
    return Object.assign(new HttpError(409, what ? `${what}: ${MESSAGE}` : MESSAGE, CODE), { details: { paused: true, messageEn: MESSAGE_EN } });
  }
  function assertOpen(what) { if (on()) throw error(what); }
  /** what the member-facing reads show */
  function info() { const c = cfg(); return { paused: !!c.on, since: c.on ? c.since || null : null, message: c.on ? MESSAGE : null, messageEn: c.on ? MESSAGE_EN : null }; }
  return { on, error, assertOpen, info, CODE, MESSAGE };
}

/* ---------- pause windows (database bookkeeping, read-only for every hold row) ---------- */
const parse = (v) => { try { const a = JSON.parse(v); return Array.isArray(a) ? a.filter((w) => w && typeof w.from === "string") : []; } catch { return []; } };
async function windows(db) { return parse((await db.get("SELECT value FROM mjt_settings WHERE key=$1", [KEY]).catch(() => null))?.value || "[]"); }
async function saveWindows(db, list, at) {
  await db.run("INSERT INTO mjt_settings(key,value,updated_by,updated_at) VALUES($1,$2,'system',$3) ON CONFLICT (key) DO UPDATE SET value=$2, updated_by='system', updated_at=$3", [KEY, JSON.stringify(list.slice(-50)), at]);
}
/** open a window when paused and none is open; close the open one when not paused. Idempotent; returns the windows. */
async function observe(db, paused, atIso) {
  const list = await windows(db);
  const open = list.length && !list[list.length - 1].to;
  if (paused && !open) { list.push({ from: atIso, to: null }); await saveWindows(db, list, atIso); }
  else if (!paused && open) { list[list.length - 1].to = atIso; await saveWindows(db, list, atIso); }
  return list;
}
/** milliseconds of [fromIso, toIso] that fall inside pause windows (an open window runs until toIso) */
function pausedMs(list, fromIso, toIso) {
  const a = Date.parse(fromIso), b = Date.parse(toIso);
  if (!(b > a)) return 0;
  let ms = 0;
  for (const w of list) {
    const s = Math.max(a, Date.parse(w.from)), e = Math.min(b, w.to ? Date.parse(w.to) : b);
    if (e > s) ms += e - s;
  }
  return ms;
}
/** the age of something created at createdIso, as of atIso, with pause time taken out */
const effectiveAgeMs = (list, createdIso, atIso) => Date.parse(atIso) - Date.parse(createdIso) - pausedMs(list, createdIso, atIso);
/** did `atIso` happen inside a recorded pause window? (an event that happened while paused never pays later) */
const inWindow = (list, atIso) => { const t = Date.parse(atIso); return Number.isFinite(t) && list.some((w) => t >= Date.parse(w.from) && (!w.to || t < Date.parse(w.to))); };
/** start of the open window (null when none is open) */
const openSince = (list) => (list.length && !list[list.length - 1].to ? list[list.length - 1].from : null);

module.exports = { createMjtPause, CODE, MESSAGE, MESSAGE_EN, KEY, windows, observe, pausedMs, effectiveAgeMs, inWindow, openSince };
