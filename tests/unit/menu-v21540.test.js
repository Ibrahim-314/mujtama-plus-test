/* v2.154.0 «المزيد» stage 1: six sections, each with at most six core rows; the rest fold under «أدوات أخرى». Nothing removed. */
const test = require("node:test"), assert = require("node:assert/strict"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const load = () => { const ctx = { UI: { icon: () => "", num: String }, MPRoutes: { extend() {} }, addEventListener() {}, localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} }, location: { hash: "" } };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, "../../menu-ui.js"), "utf8"), ctx); return ctx.MPMenu; };
/* every member destination «المزيد» listed before v2.154.0 */
const BEFORE = ["me","city","aihub","library","lists","interests","purchases","points","leaderboard","verify","integrity","orgs","beta","messages","notifications","calls","newgroup","message-requests","e2ee","devices","explore","search","trends","digest","shorts","clips/challenges","rooms","nearby","places","cities","hijri","communities","cadmin","events","giving","ambassadors","studio","analytics","drafts","scheduled","series","collabs","creator-program","fund","creator","subscribers","me/paid-posts","ads","study","courses","exams","certificates","verify-cert","knowledge","mentors","mentoring","mentor-certs","cv","talent","jobs","contracts","teams","reviews","biz","mjt","wallet","transfers","statement","annual","market","digital","subs","supporting","earnings","ai","finance-report","security","privacy","protection","mydata","my-reports","account-log","age","family","urgent","wellbeing","help","faq","tickets","policies","legal","transparency","about","versions","waitlist","app","developers","settings","settings?s=acct","settings?s=privacy","settings?s=notif","settings?s=content","settings?s=display","settings?s=money","settings?s=family","settings?s=help","settings/appearance","settings/display","settings/language","settings/translate","settings/ads","notifsettings","emailprefs","feedprefs"];

test("every destination listed before stays in the hub (moved, never removed), once each", () => {
  const m = load(), member = m.items().filter((x) => !x.staff).map((x) => x.r);
  const GONE = ["ai", "settings/translate"]; // v2.188.1: machine translation removed; #/ai and #/settings/translate are only redirects now
  assert.deepEqual(BEFORE.filter((r) => !member.includes(r) && !GONE.includes(r)), []);
  assert.deepEqual(GONE.filter((r) => member.includes(r)), []);
  assert.equal(new Set(member).size, member.length, "no duplicate rows");
  assert.equal(member.length, 116); // v2.188.1: − ai, − settings/translate; v2.156.0: + membership; v2.160.0: + rewards; v2.161.0: + mjt/services; v2.164.0: − rewards (now #/mjt), + mjt/earn, + mjt/terms
});

test("v2.178 «الملف الشخصي»: ten member sections (wallet first), each showing at most six core rows; the rest sit under «أدوات أخرى»", () => {
  const m = load(), cats = m.categories().filter((c) => !c.staff), items = m.items().filter((x) => !x.staff);
  assert.deepEqual([...cats.map((c) => String(c.id))], ["money", "you", "work", "connect", "create", "subs", "discover", "settings", "privacy", "help"]); // v2.168: «العمل والتعلّم» split from «الإبداع والنشر»; v2.178: the profile hub
  for (const c of cats.filter((c) => !c.doors)) { const core = items.filter((x) => x.cat === c.id && !x.x); assert.ok(core.length >= 3 && core.length <= 6, c.id + " core " + core.length); }
  for (const r of ["mjt", "points", "transfers", "membership", "purchases", "cv", "certificates", "messages", "library", "settings", "security", "privacy", "help"]) assert.ok(items.find((x) => x.r === r && !x.door), r + " stays in the profile hub"); // v2.176: the slimmer «المزيد» (3–6 core rows)
  assert.ok(items.filter((x) => !x.x && !x.door).length <= 40);
  for (const r of ["messages", "notifications", "wallet", "market", "settings", "security", "help", "urgent", "jobs", "courses"]) assert.equal(items.find((x) => x.r === r).x, false, r + " stays visible");
  assert.equal(items.find((x) => x.r === "wallet").pi, true, "Pi rows keep their «غير مفعّل بعد» flag");
});

test("v2.168.0: the staff screens that still have a route are listed for staff only, folded under «أدوات المشرفين»; #/rewards is an alias of #/mjt", () => {
  const m = load(), staff = m.items().filter((x) => x.staff);
  assert.deepEqual([...staff.filter((x) => !x.x).map((x) => x.r)], ["owner"], "the owner panel stays the one core admin row");
  assert.deepEqual([...staff.filter((x) => x.x).map((x) => x.r)], ["admin", "staff", "safety-cases", "investigations", "trust", "compliance", "status"]);
  assert.ok(staff.every((x) => x.cat === "admin"), "only in the admin category");
  assert.equal(m.items().filter((x) => !x.staff && ["admin", "staff", "status", "trust"].includes(x.r)).length, 0, "never in a member section");
  assert.equal(m.aliases().rewards, "mjt");
});

test("v2.176: the discovery pages live in the Explore doors — kept in the catalogue (search, titles, reachability), drawn in no hub section", () => {
  const m = load(), cats = m.categories(), items = m.items();
  assert.deepEqual([...cats.filter((c) => c.doors).map((c) => String(c.id))], ["discover"]);
  const door = [...items.filter((x) => x.door).map((x) => x.r)];
  const MOVED = ["verify-cert", "transparency", "finance-report", "developers", "jobs", "courses", "mentors", "knowledge", "talent", "study", "exams", "events", "rooms", "giving", "ambassadors", "leaderboard", "nearby", "cities", "places", "hijri", "city", "shorts", "clips/challenges", "trends", "digest", "creator-program", "fund", "aihub", "market", "digital", "biz", "search"];
  assert.equal(MOVED.length, 32); // v2.178: + verify-cert, transparency, finance-report, developers («أدوات وشفافية»)
  assert.deepEqual(MOVED.filter((r) => !door.includes(r)), [], "every moved page is a door page");
  assert.deepEqual(door.filter((r) => !MOVED.includes(r)), ["explore"], "plus the old «استكشف» shortcut");
  assert.equal(items.filter((x) => !x.door && MOVED.includes(x.r)).length, 0, "no moved page is left in a hub section");
  assert.equal(String(cats.find((c) => c.id === "work").t), "عملي وشهاداتي");
  assert.deepEqual([...items.filter((x) => x.cat === "work" && !x.x).map((x) => x.r)], ["cv", "contracts", "certificates"]);
});
