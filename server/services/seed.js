/* Demo seed: reuses the web app's own seed so server and offline modes show the same world. */
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const { now } = require("../lib/core");

function loadClientSeed(root) {
  const ctx = vm.createContext({ console, localStorage: { getItem: () => null, setItem: () => { } }, window: {}, Date, Math, JSON });
  vm.runInContext(fs.readFileSync(path.join(root, "store.js"), "utf8"), ctx);
  const v12 = fs.readFileSync(path.join(root, "v12.js"), "utf8");
  const mig = v12.slice(v12.indexOf("(function migrate()"), v12.indexOf("})();", v12.indexOf("(function migrate()")) + 5);
  vm.runInContext("DB = seed(); DB.muted ||= {}; " + mig + "; globalThis.__seed = DB;", ctx);
  return ctx.__seed;
}

/* v2.171 «ألبوم مشرق»: the demo world gets the album photos (assets/explore/img, generated, no logos) — a face for the demo
 * members and a picture for some demo posts, so Explore looks like its design. Runs only inside this seed, i.e. only when
 * SEED_DEMO is on (never in production, lib/prod-guard.js); real content falls back to the generated topic covers instead. */
const DEMO_FACES = { u1: "sara", u2: "fahad", u3: "nora", u4: "salman", u5: "reem", u6: "khaled", u8: "omar", u9: "haya" };
const DEMO_PICS = { p5: "cafe", p10: "phone", p8: "ai", p4: "design", p7: "games", p14: "market", p15: "mentor", p2: "dev", p19: "picafe", p22: "desert", p9: "meetup", p21: "street" };
async function demoAlbum(t, uid) {
  for (const [u, k] of Object.entries(DEMO_FACES)) { const src = `/assets/explore/img/av-${k}.webp`; await t.run("UPDATE users SET avatar=$1 WHERE id=$2 AND avatar IS NULL", [{ 64: src, 200: src, 400: src }, uid(u)]); }
  for (const [p, k] of Object.entries(DEMO_PICS)) {
    const row = await t.get("SELECT data FROM posts WHERE id=$1", [p]); if (!row) continue;
    await t.run("UPDATE posts SET data=$1 WHERE id=$2", [{ ...(row.data || {}), cover: `/assets/explore/img/${k}-m.webp` }, p]);
  }
}
/* v2.172 «بطاقات الاكتشاف»: two demo pioneers with a profile cover and a demo community with its cover (the deck draws big
 * photo cards), a profile cover on some demo members, and eight older demo stories with community hashtags (the galaxy's tag
 * bubbles) — SEED_DEMO only, like demoAlbum. Every new post is 8–12 days old, so the day's cover and album picks are unchanged. */
const IMG = (k, s = "l") => `/assets/explore/img/${k}-${s}.webp`;
async function demoDeck(t, uid) {
  const at = (d) => new Date(Date.now() - d * 864e5).toISOString();
  const people = [
    { id: "u_demo0101", handle: "majid_lens", name: "ماجد الشهري", bio: "يوثّق لقاءات الرواد بين الصخور والنجوم.", badge: "مصوّر رحلات", color: "#ff4f8b", place: "العُلا", cover: "photographer", topics: ["pi", "design"], post: "صوّرت لقاء رواد العُلا تحت النجوم، عشرون رائداً وفكرة واحدة #تصميم" },
    { id: "u_demo0102", handle: "lama_bakes", name: "لمى العنزي", bio: "حوّلت مطبخها إلى متجر صغير.", badge: "حلويات منزلية", color: "#ff8a3d", place: "حائل", cover: "baker", topics: ["startups", "invest"], post: "من مطبخ البيت إلى أول مئة طلب، هذه قصتي مع المتجر الصغير #ريادة" }
  ];
  for (const u of people) {
    await t.run("INSERT INTO users(id,handle,name,bio,color,badge,role,prefs,created_at) VALUES($1,$2,$3,$4,$5,$6,'user',$7,$8) ON CONFLICT DO NOTHING", [u.id, u.handle, u.name, u.bio, u.color, u.badge, { onboarded: true, interests: u.topics }, at(40)]);
    await t.run("UPDATE users SET cover=$1, location=$2, avatar=$3 WHERE id=$4", [IMG(u.cover), u.place, { 64: IMG(u.cover, "s"), 200: IMG(u.cover, "s"), 400: IMG(u.cover, "m") }, u.id]);
    await t.run("INSERT INTO posts(id,author,type,title,text,topic,lang,visibility,status,data,created_at) VALUES($1,$2,'post',NULL,$3,$4,'ar','public','published',$5,$6) ON CONFLICT DO NOTHING", ["p_demo_" + u.handle, u.id, u.post, u.topics[1], { cover: IMG(u.cover, "m") }, at(10)]);
  }
  // demo members get a profile cover (the deck draws them full-bleed); a few demo stories carry community hashtags
  for (const [u, k] of Object.entries({ u1: "ai", u2: "cafe", u3: "design", u4: "market", u6: "games" })) if (uid(u)) await t.run("UPDATE users SET cover=$1 WHERE id=$2 AND cover IS NULL", [IMG(k), uid(u)]);
  const tagged = [["u1", "لقاء الرواد الشهري في جدة كان مليئاً بالأفكار #فعاليات", 8], ["u9", "من يحضر أمسية الخميس؟ نلتقي على الكورنيش #فعاليات", 9], ["u5", "جولة مسائية في شوارع الرياض القديمة مع الرواد #مدن_الرواد", 10], ["u8", "أين يلتقي الرواد في مدينتك؟ شاركونا الأماكن #مدن_الرواد", 11],
    ["u3", "لقطات من رحلة العُلا، الضوء هناك مختلف #تصوير", 9], ["u6", "نصيحة سريعة لتصوير المنتجات بالجوال #تصوير", 12], ["u9", "كعكة اليوم من مطبخ صغير في حائل #مطابخ_منزلية", 10], ["u5", "كيف تبدأ متجراً من مطبخ البيت؟ #مطابخ_منزلية", 12]];
  const tags = require("../lib/core").Classifier.hashtags;
  for (const [i, [u, text, d]] of tagged.entries()) {
    if (!uid(u)) continue; const id = "p_demo_tag" + i;
    await t.run("INSERT INTO posts(id,author,type,title,text,topic,lang,visibility,status,data,created_at) VALUES($1,$2,'post',NULL,$3,NULL,'ar','public','published',$4,$5) ON CONFLICT DO NOTHING", [id, uid(u), text, {}, at(d)]);
    for (const tag of tags(text)) await t.run("INSERT INTO post_hashtags(post_id,tag,created_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [id, tag, at(d)]);
  }
  const owner = uid("u5");
  if (owner) {
    await t.run("INSERT INTO communities(id,name,descr,topic,type,color,owner,rules,settings,location,created_at) VALUES($1,$2,$3,$4,'public',$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING",
      ["m_east", "رواد الشرقية", "جلسة كل خميس على الكورنيش لتبادل الأفكار.", "startups", "#13c4a3", owner, [], { cover: IMG("khobar") }, "الخبر", at(60)]);
    for (const [u, r] of [["u5", "owner"], ["u1", "member"], ["u2", "member"], ["u4", "member"], ["u9", "member"]]) if (uid(u)) await t.run("INSERT INTO memberships(community,user_id,role,joined_at) VALUES('m_east',$1,$2,$3) ON CONFLICT DO NOTHING", [uid(u), r, at(30)]);
  }
}

module.exports = async function seed(ctx, root) {
  const { db } = ctx;
  if ((await db.get("SELECT COUNT(*) n FROM posts")).n > 0) return false;
  const S = loadClientSeed(root);
  const uid = (x) => x === "u0" ? null : "u_demo" + x.slice(1).padStart(4, "0"); // stable demo ids
  const pid = (x) => x;
  await db.tx(async t => {
    for (const u of S.users) if (uid(u.id)) await t.run("INSERT INTO users(id,handle,name,bio,color,badge,role,prefs,created_at) VALUES($1,$2,$3,$4,$5,$6,'user',$7,$8) ON CONFLICT DO NOTHING", [uid(u.id), u.handle, u.name, u.bio, u.color, u.badge, { onboarded: true, interests: u.topics }, u.joinedAt]);
    for (const c of S.communities) await t.run("INSERT INTO communities(id,name,descr,topic,type,color,owner,rules,settings,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [c.id, c.name, c.desc, c.topic, c.type, c.color, uid(c.owner), c.rules, { requireApproval: !!c.requireApproval }, c.createdAt]);
    for (const m of S.memberships) if (uid(m.user)) await t.run("INSERT INTO memberships(community,user_id,role,joined_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [m.community, uid(m.user), m.role, m.joinedAt]);
    for (const e of S.events) await t.run("INSERT INTO events(id,name,descr,starts_at,place,organizer,community,color,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)", [e.id, e.name, e.desc, e.startsAt, e.place, uid(e.organizer), e.community, e.color, now()]);
    for (const e of S.events) for (const g of e.going) if (uid(g)) await t.run("INSERT INTO event_rsvps(event_id,user_id,kind,at) VALUES($1,$2,'going',$3) ON CONFLICT DO NOTHING", [e.id, uid(g), now()]);
    const tags = require("../lib/core").Classifier.hashtags;
    for (const p of S.posts) {
      if (!uid(p.author)) continue;
      const data = {}; for (const k of ["media", "images", "video", "poll", "stances", "acceptedAnswer", "event", "translations"]) if (p[k] !== undefined && p[k] !== null) data[k] = p[k];
      if (data.poll) { data.poll = { ...data.poll, endsAt: new Date(Date.now() + 7 * 864e5).toISOString() }; delete data.poll.voters; }
      if (data.stances) data.stances = data.stances.map(s => ({ ...s }));
      await t.run(`INSERT INTO posts(id,author,type,title,text,topic,lang,visibility,status,community,quote_of,repost_of,series,part,parts,sponsored,views,data,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,'public','published',$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [pid(p.id), uid(p.author), p.type, p.title, p.text || "", p.topic, p.lang || (/[\u0600-\u06FF]/.test(p.text + (p.title || "")) ? "ar" : "en"), p.community, p.quoteOf, p.repostOf, p.series || null, p.part || null, p.parts || null, p.sponsored ? 1 : 0, p.views || 0, data, p.createdAt]);
      for (const tag of tags(`${p.title || ""} ${p.text}`)) await t.run("INSERT INTO post_hashtags(post_id,tag,created_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [p.id, tag, p.createdAt]);
    }
    for (const c of S.comments) if (uid(c.author)) await t.run("INSERT INTO comments(id,post,author,parent,text,created_at) VALUES($1,$2,$3,$4,$5,$6)", [c.id, c.post, uid(c.author), c.parent, c.text, c.createdAt]);
    for (const f of S.follows) if (uid(f.from) && uid(f.to)) await t.run("INSERT INTO follows(src,dst,at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [uid(f.from), uid(f.to), f.at]);
    for (const r of S.reactions) if (uid(r.user)) await t.run("INSERT INTO reactions(target,user_id,type,at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [r.target, uid(r.user), r.type, r.at]);
    await demoAlbum(t, uid);
    await demoDeck(t, uid);
  });
  return true;
};
