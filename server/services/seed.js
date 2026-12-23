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

/* v2.173 «ملفات الأسبوع»: this week's four collections from the design (two editorial «منتقى بعناية», two auto «جمعناه لك») and
 * three earlier weeks for «أرشيف الأعداد», with their pages built from demo stories, demo pioneers, a pull-quote and a photo; an
 * editor (هيا الزهراني) and a cafe founder (سلمان القحطاني) as demo members; a few demo readers — SEED_DEMO only, like demoAlbum.
 * The new demo story is 9 days old, so the day's cover and album picks are unchanged. */
async function demoCollections(t, uid) {
  const W = require("./explore-collections").weekOf, w0 = W(), wk = (n) => W(Date.parse(w0.start) - n * 7 * 864e5 + 12 * 3600e3);
  const at = (d) => new Date(Date.now() - d * 864e5).toISOString(), av = (k) => { const s = `/assets/explore/img/av-${k}.webp`; return { 64: s, 200: s, 400: s }; };
  const people = [
    { id: "u_demo0103", handle: "haya_editor", name: "هيا الزهراني", bio: "أحرّر «ملف الأسبوع» في مجتمع بلس.", badge: "محرّرة مجتمع بلس", color: "#ff4f8b", av: "haya", topics: ["startups", "learn"] },
    { id: "u_demo0104", handle: "salman_cafe", name: "سلمان القحطاني", bio: "مقهى صغير في الخبر يجمع رواد الحي كل خميس.", badge: "صاحب مقهى", color: "#ff8a3d", av: "salman", topics: ["startups", "pi"] }
  ];
  for (const u of people) {
    await t.run("INSERT INTO users(id,handle,name,bio,color,badge,role,prefs,created_at) VALUES($1,$2,$3,$4,$5,$6,'user',$7,$8) ON CONFLICT DO NOTHING", [u.id, u.handle, u.name, u.bio, u.color, u.badge, { onboarded: true, interests: u.topics }, at(400)]);
    await t.run("UPDATE users SET avatar=$1, location='الخبر' WHERE id=$2", [av(u.av), u.id]);
  }
  await t.run("INSERT INTO posts(id,author,type,title,text,topic,lang,visibility,status,data,created_at) VALUES($1,$2,'article',$3,$4,'startups','ar','public','published',$5,$6) ON CONFLICT DO NOTHING",
    ["p_demo_salman_cafe", "u_demo0104", "من فنجان قهوة… إلى مقهى يجمع رواد الحي", "بدأ سلمان بطاولة واحدة وحاسوب قديم في زاوية مقهى بالخبر. كان يشرح للزبائن كيف يبدؤون رحلتهم مع الباي، حتى صار الخميس موعداً ثابتاً يعرفه الجميع.", { cover: IMG("cafe", "m"), readingMin: 6 }, at(9)]);
  const ed = "u_demo0103", ok = async (p) => !!(await t.get("SELECT 1 x FROM posts WHERE id=$1", [p]));
  const story = (ref, data = {}) => ({ type: "story", ref, data });
  const pio = (u, data = {}) => ({ type: "pioneer", ref: u, data });
  const quote = (text, name, line, avk, ref = null) => ({ type: "quote", ref, data: { text, name, line, ...(avk ? { avatar: `/assets/explore/img/av-${avk}.webp` } : {}) } });
  const photo = (img, caption, credit, pos) => ({ type: "photo", ref: null, data: { img, caption, credit, ...(pos ? { pos } : {}) } });
  const Q1 = quote("النجاح عند الرواد ليس قفزة واحدة، بل خطوات صغيرة نكرّرها كل يوم.", "فهد الدوسري", "تاجر في السوق القديم · الأحساء", "fahad");
  const Q2 = quote("أول تطبيق جرّبته على الباي علّمني أن الفكرة الصغيرة تكفي لتبدأ.", "نورة الشهري", "مصمّمة واجهات · جدة", "nora");
  const Q3 = quote("كل وصفة في مطبخي بدأت بسؤال من جارة: هل تبيعين هذه؟", "لمى العنزي", "حلويات منزلية · حائل", null, "u_demo0102");
  const C = [
    // this week (the shelf)
    [w0, "xc_demo_apps", "editorial", "أفضل تطبيقات الباي هالأسبوع", "The best Pi apps this week", "pi", "#6b3fa0", "phone", "35% 50%", [story("p10"), pio(uid("u9")), story("p3"), Q2, story("p21"), photo("picafe", "مقهى يقبل الباي في الرياض", "عدسة: ريم الغامدي"), story("p19"), story("p14")]],
    [w0, "xc_demo_success", "editorial", "قصص نجاح من الرواد", "Pioneer success stories", "startups", "#d0245f", "founder", "60% 30%", [story("p_demo_salman_cafe", { pull: "«لم أخطط لشيء كبير، كنت فقط أفتح الباب كل أسبوع.»", pos: "50% 35%" }),
      pio("u_demo0102", { label: "f", role: "حلويات منزلية", place: "حائل", blurb: "حوّلت مطبخها إلى متجر صغير، وصار جيرانها أول زبائنها ثم أول من يدلّ عليها.", facts: [{ v: 3, u: "years" }, { v: 120, u: "orders", plus: true }, { v: 4800, u: "followers" }] }),
      Q1, photo("camp", "ليلة نجوم في صحراء الثمامة", "عدسة: ماجد الشهري · ١٢ رائداً حول نار واحدة", "55% 60%")]],
    [w0, "xc_demo_guide", "auto", "دليل الرائد الجديد", "The new pioneer's guide", "learn", "#ffd447", "mentor", "30% 40%", [story("p6"), story("p15"), pio(uid("u8")), story("p8"), quote("ابدأ بخطوة واحدة كل يوم، والمجتمع يكمل معك الباقي.", "عمر السبيعي", "يتعلّم ويعلّم · الرياض", "omar")]],
    [w0, "xc_demo_kitchens", "auto", "مطابخ الرواد", "Pioneers' kitchens", "tag:مطابخ_منزلية", "#0a7d6a", "kitchen", "45% 40%", [story("p_demo_lama_bakes"), story("p_demo_tag6"), pio("u_demo0102"), story("p_demo_tag7"), Q3, photo("baker", "صينية الصباح قبل أول طلب", "عدسة: لمى العنزي"), photo("kitchen", "زاوية صغيرة تكفي لبداية كبيرة", "عدسة: هيا الزهراني")]],
    // three earlier weeks (the archive)
    [wk(1), "xc_demo_camp", "editorial", "ليالي الرواد في الصحراء", "Pioneer nights in the desert", "tag:رحلات", "#ff8a3d", "camp", "55% 60%", [photo("camp", "ليلة نجوم في صحراء الثمامة", "عدسة: ماجد الشهري"), story("p_demo_tag4"), pio("u_demo0101"), story("p22"), photo("desert", "فجر العُلا", "عدسة: ماجد الشهري")]],
    [wk(1), "xc_demo_market", "editorial", "تجّار السوق القديم", "Old-market traders", "invest", "#0a7d6a", "market", "60% 40%", [story("p14"), story("p5"), Q1, pio(uid("u4")), photo("market", "بسطة في السوق القديم", "عدسة: فهد الدوسري"), story("p22")]],
    [wk(1), "xc_demo_devs", "auto", "مطوّرون من حيّك", "Developers near you", "dev", "#6b3fa0", "dev", "70% 30%", [story("p2"), story("p11"), pio(uid("u2")), story("p18")]],
    [wk(2), "xc_demo_corniche", "editorial", "كورنيش جدة يجمعنا", "Jeddah's corniche brings us together", "tag:فعاليات", "#d0245f", "meetup", "50% 60%", [story("p_demo_tag0"), story("p_demo_tag1"), photo("meetup", "لقاء الخميس على الكورنيش", "عدسة: سارة القحطاني"), pio(uid("u1")), story("p9"), Q2, story("p_demo_tag3")]],
    [wk(2), "xc_demo_sweets", "auto", "حلويات من البيت", "Sweets from home", "tag:مطابخ_منزلية", "#ffd447", "baker", "60% 35%", [story("p_demo_lama_bakes"), story("p_demo_tag6"), Q3, pio("u_demo0102"), photo("baker", "صينية الصباح", "عدسة: لمى العنزي")]],
    [wk(2), "xc_demo_lenses", "editorial", "عدسات الرواد", "Pioneers' lenses", "tag:تصوير", "#3da5ff", "photographer", "50% 25%", [story("p_demo_majid_lens"), story("p_demo_tag4"), story("p_demo_tag5"), pio("u_demo0101"), photo("desert", "فجر العُلا", "عدسة: ماجد الشهري"), photo("street", "الرياض بعد الغروب", "عدسة: ريم الغامدي")]],
    [wk(3), "xc_demo_cafes", "editorial", "مقاهٍ ترحّب بالرواد", "Cafés that welcome pioneers", "tag:مدن_الرواد", "#6b3fa0", "picafe", "50% 50%", [story("p_demo_salman_cafe"), pio("u_demo0104"), story("p19"), photo("picafe", "مقهى يقبل الباي", "عدسة: ريم الغامدي"), story("p_demo_tag2"), story("p_demo_tag3"), Q1, photo("cafe", "قهوة الصباح", "عدسة: سلمان القحطاني")]],
    [wk(3), "xc_demo_riyadh", "auto", "الرياض بعد الغروب", "Riyadh after sunset", "tag:مدن_الرواد", "#ff8a3d", "street", "50% 55%", [story("p_demo_tag2"), story("p_demo_tag3"), photo("street", "شارع في الرياض القديمة", "عدسة: ريم الغامدي"), story("p21")]],
    [wk(3), "xc_demo_games", "editorial", "ألعاب يبنيها الرواد", "Games pioneers build", "games", "#0a7d6a", "games", "50% 50%", [story("p7"), story("p17"), pio(uid("u6")), Q2, photo("games", "ليلة ألعاب", "عدسة: خالد المطيري")]]
  ];
  const note = "جمعنا لكم هذا الأسبوع ست حكايات بدأت بفكرة صغيرة على هاتف: مقهى، مطبخ بيت، وبسطة في السوق. اقرؤوها على مهل، وخبّرونا عن قصتكم.";
  for (const [k, [w, cid, kind, title, titleEn, topic, color, cover, pos, chs]] of C.entries()) {
    const when = new Date(Math.min(Date.now() - 3600e3, Date.parse(w.start) + 864e5 + k * 60e3)).toISOString();
    await t.run(`INSERT INTO explore_collections(id,week,kind,status,title,title_en,topic,color,cover,cover_pos,note,note_en,editor,data,created_by,created_at,updated_at,published_at) VALUES($1,$2,$3,'published',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$12,$14,$14,$14) ON CONFLICT DO NOTHING`,
      [cid, w.key, kind, title, titleEn, topic, color, cover, pos, kind === "editorial" ? note : null, kind === "editorial" ? "This week we gathered stories that began as a small idea on a phone: a café, a home kitchen and a market stall. Read them slowly, and tell us yours." : null,
        kind === "editorial" ? ed : null, kind === "editorial" ? { editorRole: "محرّرة مجتمع بلس", editorRoleEn: "Mujtama Plus editor", sign: "هيا" } : {}, when]);
    let i = 0; for (const c of chs) { if (c.ref && c.type === "story" && !(await ok(c.ref))) continue; if (c.type === "pioneer" && !c.ref) continue; await t.run("INSERT INTO explore_collection_chapters(collection_id,idx,type,ref,data,added_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING", [cid, i++, c.type, c.ref, c.data, when]); }
  }
  for (const u of ["u1", "u2", "u3", "u4", "u5", "u6", "u8", "u9"]) if (uid(u)) await t.run("INSERT INTO explore_collection_reads(user_id,collection_id,page,at) VALUES($1,'xc_demo_success',5,$2) ON CONFLICT DO NOTHING", [uid(u), at(1)]);
}

/* v2.174 «تطبيقات وتجّار + مركز الأمان»: six Pi apps and four verified merchants from the design (what staff verified, the
 * ratings carried over at verification, a few pioneer reviews and old reports closed after review), two merchant owners as
 * demo members, one link on the scam list, three «تنبيهات احتيال» (fake mainnet, fake KYC, «ضاعف الباي») and this week's demo
 * reports — SEED_DEMO only, like demoAlbum. Demo app links use the reserved `.example` domain. No prices of any kind. */
async function demoTrust(t, uid) {
  const at = (d) => new Date(Date.now() - d * 864e5).toISOString(), av = (k) => { const s = `/assets/explore/img/av-${k}.webp`; return { 64: s, 200: s, 400: s }; };
  for (const u of [{ id: "u_demo0105", handle: "dar_aloud", name: "عبدالله المالكي", bio: "دار العود في الطائف: دهن عود وبخور نحضّره يدوياً منذ جيلين.", badge: "تاجر موثّق", color: "#6b3fa0", av: "abdullah", city: "الطائف" },
    { id: "u_demo0106", handle: "wesal_coffee", name: "وصال الشهري", bio: "قهوة مختصة في أبها، وطاولة للرواد كل جمعة.", badge: "تاجرة موثّقة", color: "#ff4f8b", av: "wesal", city: "أبها" }]) {
    await t.run("INSERT INTO users(id,handle,name,bio,color,badge,role,prefs,created_at) VALUES($1,$2,$3,$4,$5,$6,'user',$7,$8) ON CONFLICT DO NOTHING", [u.id, u.handle, u.name, u.bio, u.color, u.badge, { onboarded: true, interests: ["startups", "invest"] }, at(1500)]);
    await t.run("UPDATE users SET avatar=$1, location=$2 WHERE id=$3", [av(u.av), u.city, u.id]);
  }
  const ph = (k, list) => list.map(([pos, z]) => ({ key: k, pos, z }));
  const A = [ // id, name, en, cat, line, line_en, glyph, c1, c2, pioneers, week, since (days), dev, rating, reviews, dismissed, identity
    ["puz", "ركن الألغاز", "Puzzle Corner", "games", "ألغاز يومية تلعبها مع أصحابك", "Daily puzzles to play with friends", "g-puzzle", "#8f55e8", "#ffd447", 12400, 1100, 1100, ["فريق ركن الألغاز", "Puzzle Corner team"], 4.8, 1840, 2, 100],
    ["bst", "بسطة", "Basta", "trade", "دليل المحلات القريبة التي ترحّب بالرواد", "A guide to nearby shops that welcome pioneers", "g-bag", "#ff8a3d", "#ffe08a", 9600, 300, 760, ["استوديو بسطة", "Basta Studio"], 4.6, 900, 0, 100],
    ["tlm", "تعلّم معنا", "Learn With Us", "learn", "دروس قصيرة في البرمجة والتصميم", "Short lessons in coding and design", "g-cap", "#13c4a3", "#c9fff1", 5300, 900, 20, ["أكاديمية الرواد", "Pioneers Academy"], 4.7, 210, 0, 100],
    ["dft", "دفتر الرائد", "Pioneer Notes", "tools", "مهامك وملاحظاتك في مكان واحد", "Your tasks and notes in one place", "g-note", "#3da5ff", "#d4ecff", 8100, 200, 400, ["مطوّر مستقل", "Independent developer"], 4.4, 640, 1, 100],
    ["swl", "سوالف", "Swalef", "social", "غرف صوتية لمجتمعات الحي", "Voice rooms for neighbourhood communities", "g-chat", "#ff4f8b", "#ffd6e5", 3200, 400, 30, ["فريق سوالف", "Swalef team"], 4.4, 150, 0, 60],
    ["drb", "دروب", "Droub", "tools", "خريطة فعاليات الرواد حولك", "A map of pioneer events around you", "g-map", "#24123a", "#ffd447", 4700, 380, 240, ["دروب", "Droub"], 4.6, 300, 0, 100]
  ];
  const ABOUT = { puz: ["لغز جديد كل يوم تحلّه وحدك أو مع أصحابك، بلا إعلانات مزعجة. ترتيب أسبوعي للرواد ومستويات تزيد صعوبتها مع الوقت.", "A new puzzle every day, alone or with friends, with no annoying ads. A weekly pioneer leaderboard and levels that get harder over time."] };
  for (const [k, a] of A.entries()) {
    const [aid, name, en, cat, line, lineEn, glyph, c1, c2, pio, wk, since, dev, rating, n, dismissed, identity] = a;
    const ab = ABOUT[aid] || [`${line}. تطبيق من منظومة الباي يعرّفك عليه استكشف — افتحه وجرّبه، وشاركنا رأيك.`, `${lineEn}. A Pi ecosystem app Explore introduces — open it, try it and tell us what you think.`];
    await t.run(`INSERT INTO explore_apps(id,name,name_en,cat,line,line_en,about,about_en,glyph,c1,c2,cover,photos,url,developer_name,developer_name_en,pioneers,pioneers_week,verified,status,since,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'piapp',$12,$13,$14,$20,$15,$16,$17,'listed',$18,$18,$19) ON CONFLICT DO NOTHING`,
      ["xa_" + aid, name, en, cat, line, lineEn, ab[0], ab[1], glyph, c1, c2, ph("piapp", [["62% 40%", 1], ["30% 50%", 1.6], ["75% 35%", 2]]), `https://${en.toLowerCase().replace(/[^a-z]+/g, "")}.pi-apps.example`, dev[0], pio, wk, identity === 100 ? 1 : 0, at(since), at(k), dev[1]]);
    await t.run("INSERT INTO explore_trust_signals(kind,ref,signal,score,note,note_en,at) VALUES('app',$1,'identity',$2,$3,$4,$5) ON CONFLICT DO NOTHING", ["xa_" + aid, identity, identity === 100 ? "هوية المطوّر موثّقة ومراجعة يدوية للتطبيق" : "هوية المطوّر معروفة، ومراجعة التطبيق جارية", identity === 100 ? "Developer identity verified and the app reviewed by hand" : "Developer known; the app review is in progress", at(30)]);
    await t.run("INSERT INTO explore_trust_tallies(kind,ref,reviews,stars_sum) VALUES('app',$1,$2,$3) ON CONFLICT DO NOTHING", ["xa_" + aid, n - 3, Math.round(rating * n) - 14]);
    for (let i = 0; i < dismissed; i++) await t.run("INSERT INTO explore_scam_reports(id,ref,user_id,type,target,anon,subject_kind,subject_id,status,created_at,handled_at) VALUES($1,$2,$3,'other',$4,0,'app',$4,'dismissed',$5,$5) ON CONFLICT DO NOTHING", [`xr_demo_${aid}${i}`, 4700 + k * 3 + i, uid(["u1", "u6"][i % 2]), "xa_" + aid, at(200 + 30 * i)]);
  }
  const M = [ // id, name, en, owner, user, city, city_en, cat, label, label_en, cover, pos, orders, years(days), rating, reviews, dismissed, about, about_en
    ["oud", "دار العود", "Dar Al-Oud", ["عبدالله المالكي", "Abdullah Al-Malki"], "u_demo0105", "الطائف", "Taif", "trade", "عطور وبخور", "Oud & incense", "oud", "50% 30%", 1240, 1580, 4.9, 312, 0, "دار عائلية تحضّر دهن العود والبخور يدوياً منذ جيلين. يتعامل مع الرواد في الطائف ويشحن لكل المملكة، ويرد على الرسائل خلال ساعة.", "A family house that has made oud oil and incense by hand for two generations. It deals with pioneers in Taif, ships across the Kingdom and answers messages within the hour."],
    ["wsl", "قهوة وصال", "Wesal Coffee", ["وصال الشهري", "Wesal Al-Shehri"], "u_demo0106", "أبها", "Abha", "trade", "مقهى مختص", "Specialty café", "wesal", "55% 35%", 860, 1180, 4.8, 204, 0, "مقهى مختص صغير في أبها يحمّص حبوبه بنفسه، ويجمع رواد المدينة على طاولة واحدة كل جمعة.", "A small specialty café in Abha that roasts its own beans and brings the city's pioneers to one table every Friday."],
    ["lma", "حلويات لمى", "Lama's Sweets", ["لمى العنزي", "Lama Al-Anazi"], "u_demo0102", "حائل", "Hail", "trade", "حلويات منزلية", "Home-made sweets", "baker", "62% 35%", 520, 1150, 4.8, 146, 1, "مطبخ بيت في حائل صار متجراً صغيراً: حلويات على الطلب، وجيران صاروا أول زبائنها.", "A home kitchen in Hail that became a small shop: sweets made to order, and neighbours who became its first customers."],
    ["bst", "بسطة فهد", "Fahad's Stall", ["فهد الدوسري", "Fahad Al-Dosari"], null, "الأحساء", "Al-Ahsa", "trade", "تمور وبهارات", "Dates & spices", "market", "60% 40%", 2100, 2290, 4.9, 508, 2, "بسطة في السوق القديم بالأحساء: تمور خلاص ورزيز وبهارات يخلطها فهد بنفسه منذ ست سنوات.", "A stall in Al-Ahsa's old market: Khalas and Ruzeiz dates and spices Fahad has blended himself for six years."]
  ];
  for (const [k, m] of M.entries()) {
    const [mid, name, en, owner, user, city, cityEn, cat, label, labelEn, cover, pos, orders, days, rating, n, dismissed, about, aboutEn] = m;
    await t.run(`INSERT INTO explore_merchants(id,name,name_en,owner_name,owner_name_en,user_id,city,city_en,cat,cat_label,cat_label_en,about,about_en,cover,cover_pos,photos,orders,verified,status,since,created_at,updated_at) VALUES($1,$2,$3,$4,$19,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,1,'listed',$17,$17,$18) ON CONFLICT DO NOTHING`,
      ["xm_" + mid, name, en, owner[0], user, city, cityEn, cat, label, labelEn, about, aboutEn, cover, pos, mid === "oud" ? ph("oud", [["50% 25%", 1], ["20% 78%", 2.1], ["55% 70%", 2.4], ["85% 30%", 1.9]]) : ph(cover, [[pos, 1], ["30% 70%", 1.8], ["70% 60%", 2.2]]), orders, at(days), at(k), owner[1]]);
    await t.run("INSERT INTO explore_trust_signals(kind,ref,signal,score,note,note_en,at) VALUES('merchant',$1,'identity',100,$2,$3,$4) ON CONFLICT DO NOTHING", ["xm_" + mid, "تحقّقنا من هوية المالك والسجل التجاري", "We verified the owner's identity and the commercial record", at(60)]);
    await t.run("INSERT INTO explore_trust_tallies(kind,ref,reviews,stars_sum) VALUES('merchant',$1,$2,$3) ON CONFLICT DO NOTHING", ["xm_" + mid, n - 3, Math.round(rating * n) - 14]);
    for (let i = 0; i < dismissed; i++) await t.run("INSERT INTO explore_scam_reports(id,ref,user_id,type,target,anon,subject_kind,subject_id,status,created_at,handled_at) VALUES($1,$2,$3,'merchant',$4,0,'merchant',$4,'dismissed',$5,$5) ON CONFLICT DO NOTHING", [`xr_demo_${mid}${i}`, 4720 + k * 3 + i, uid(["u2", "u8"][i % 2]), "xm_" + mid, at(150 + 40 * i)]);
  }
  // pioneer reviews (three per subject: 5, 5, 4 stars — they complete the carried-over tallies above)
  const RV = { m: [["u3", 5, "تعامل راقٍ والتغليف يفتح النفس. وصلني الطلب كما في الصور تماماً.", 2], ["u2", 5, "أتعامل معه من سنتين، صادق في الوصف وسريع في الرد.", 7], ["u5", 4, "ممتاز، بس ودي يكون فيه توصيل لجدة.", 14]],
    a: [["u9", 5, "ألعب لغز اليوم مع أخواتي كل مساء، ما فيها إعلانات مزعجة.", 1], ["u4", 4, "فكرة ذكية والتصميم مرتّب. أتمنى مستويات أصعب.", 3], ["u3", 5, "المطوّر يرد على الملاحظات بسرعة، تطبيق محترم.", 7]] };
  for (const [kind, ids, list] of [["merchant", M.map((m) => "xm_" + m[0]), RV.m], ["app", A.map((a) => "xa_" + a[0]), RV.a]])
    for (const ref of ids) for (const [u, stars, text, d] of list) if (uid(u)) await t.run("INSERT INTO explore_trust_reviews(kind,ref,user_id,stars,text,status,created_at) VALUES($1,$2,$3,$4,$5,'shown',$6) ON CONFLICT DO NOTHING", [kind, ref, uid(u), stars, text, at(d)]);
  // «مركز الأمان»: one link on the scam list, three alerts, this week's reports
  await t.run("INSERT INTO explore_scam_list(target,type,verdict,reasons,source,created_at,updated_at) VALUES('pi-mainnet-claim.net','link','bad',$1,'staff',$2,$2) ON CONFLICT DO NOTHING", [[{ c: "impersonate" }, { c: "young", v: 3 }, { c: "passphrase" }], at(2)]);
  const AL = [
    ["mn", "نشط الآن", "«مين نت» مزيّف", "Fake “Mainnet”", "رابط يدّعي أنه ينقل رصيدك للشبكة الرئيسية، ثم يطلب عبارة المرور.", "A link that claims to move your balance to Mainnet, then asks for your passphrase.", "mainnet", "#d0245f", "link",
      ["لا تكتب عبارة المرور خارج محفظة الباي الرسمية", "الترحيل يتم من داخل تطبيق الباي فقط", "افحص الرابط هنا قبل ما تضغط"], ["Never type your passphrase outside the official Pi wallet", "Migration happens only inside the Pi app", "Check the link here before you tap"], 1],
    ["kyc", "يتكرّر", "توثيق KYC وهمي", "Fake KYC", "حساب يعرض «يوثّق هويتك بسرعة» ويطلب صورة هويتك وعبارة المرور.", "An account offering to “verify your identity fast” that asks for your ID photo and passphrase.", "kyc", "#0a7d6a", "kyc",
      ["التوثيق يتم داخل تطبيق الباي فقط", "لا أحد من الفريق يراسلك أولاً", "لا ترسل صورة هويتك في المحادثات"], ["Verification happens only inside the Pi app", "Nobody from the team messages you first", "Never send your ID photo in chats"], 3],
    ["dbl", "خطير", "«ضاعف الباي»", "“Double your Pi”", "«أرسل لنا ونرجع لك الضعف» — وعد بمضاعفة رصيدك خلال ساعة.", "“Send us some and get double back” — a promise to double your balance within the hour.", "doubler", "#6b3fa0", "doubling",
      ["لا أحد يضاعف رصيدك، أبداً", "تجاهل الحسابات التي تعرض أرباحاً مضمونة", "بلّغ عنها حتى نحمي غيرك"], ["Nobody doubles your balance, ever", "Ignore accounts that promise guaranteed profit", "Report them so we protect others"], 5]
  ];
  for (const [aid, tag, title, titleEn, how, howEn, img, color, type, tips, tipsEn, d] of AL)
    await t.run("INSERT INTO explore_scam_alerts(id,tag,title,title_en,how,how_en,tips,img,color,status,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'published',$10) ON CONFLICT DO NOTHING", ["xal_" + aid, tag, title, titleEn, how, howEn, { ar: tips, en: tipsEn, type }, img, color, at(d)]);
  const R = [["u1", "link", "pi-mainnet-claim.net/migrate"], ["u2", "link", "pi-mainnet-claim.net/migrate"], ["u3", "link", "pi-mainnet-claim.net"], ["u5", "link", "pi-mainnet-claim.net/migrate"], ["u6", "link", "pi-mainnet-claim.net/migrate"], ["u8", "link", "pi-mainnet-claim.net"],
    ["u9", "kyc", "@pi_kyc_fast"], ["u4", "kyc", "@pi_kyc_fast"], ["u1", "doubling", "@double_pi_now"], ["u3", "impostor", "@pi_support_team"]];
  for (const [i, [u, type, target]] of R.entries()) if (uid(u)) await t.run("INSERT INTO explore_scam_reports(id,ref,user_id,type,target,raw,anon,status,created_at) VALUES($1,$2,$3,$4,$5,$5,$6,$7,$8) ON CONFLICT DO NOTHING", [`xr_demo_w${i}`, 4790 + i, uid(u), type, target, i % 3 === 0 ? 1 : 0, target.startsWith("pi-mainnet") ? "confirmed" : "open", at(0.2 + i * 0.4)]);
}

/* v2.175 «نبض الآن»: three live audio rooms (with their hosts, speakers and listeners — real room members), an in-person meetup
 * and an online session happening right now, and four upcoming events from the design (Jeddah Al-Balad night, an online shop
 * workshop, an account-safety Q&A, a corniche coffee in Khobar) with their Explore cover, topic and agenda — SEED_DEMO only,
 * like demoAlbum. Rooms and events are the app's own (#/rooms, #/events show them too); demo links use `.example`. No prices. */
async function demoPulse(t, uid) {
  const day = (d, hh, mm = 0) => { const r = new Date(Date.now() + 3 * 3600e3); r.setUTCHours(0, 0, 0, 0); return new Date(r.getTime() + d * 864e5 + (hh - 3) * 3600e3 + mm * 60e3).toISOString(); };
  const ago = (m) => new Date(Date.now() - m * 60e3).toISOString(), U = (x) => (x.startsWith("u_") ? x : uid(x));
  const ROOMS = [["rm_demo_swalef", "u2", "سوالف: أول محل في حيّك يقبل الباي", "startups", ["u3"], ["u1", "u5", "u6", "u8", "u9", "u_demo0101", "u_demo0102", "u_demo0103", "u_demo0105", "u_demo0106"], 38],
    ["rm_demo_ui", "u5", "تصميم واجهات عربية جميلة", "design", ["u9"], ["u1", "u3", "u7", "u_demo0103", "u_demo0104"], 22],
    ["rm_demo_dates", "u_demo0104", "تمور الأحساء: من البسطة للمتجر", "merchants", ["u4"], ["u2", "u6", "u_demo0105"], 12]];
  for (const [id, host, title, topic, sp, ls, m] of ROOMS) {
    if (!U(host)) continue;
    await t.run("INSERT INTO rooms(id,host,title,topic,status,started_at) VALUES($1,$2,$3,$4,'live',$5) ON CONFLICT DO NOTHING", [id, U(host), title, topic, ago(m)]);
    const all = [[host, "host"], ...sp.map((x) => [x, "speaker"]), ...ls.map((x) => [x, "listener"])];
    for (const [k, [u, role]] of all.entries()) if (U(u)) await t.run("INSERT INTO room_members(room,user_id,role,muted,joined_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", [id, U(u), role, role === "host" ? 0 : 1, ago(m - k)]);
  }
  const AG = [[0, "استقبال وقهوة عربية", "على سطح بيت نصيف", "Welcome and Arabic coffee", "On the roof of Bait Nassif"], [30, "قصص ٣ رواد من البلد", "محلات صغيرة ترحّب بالرواد", "Stories of 3 pioneers from Al-Balad", "Small shops that welcome pioneers"],
    [75, "جولة مشي في الأزقّة", "مع دليل من أهل الحي", "A walk through the alleys", "With a guide from the neighbourhood"], [120, "تعارف حرّ", "", "Open networking", ""]]; // minutes after the start
  const EV = [ // id, name, desc, start, end, place, organizer, community, cover, topic, going, extra
    ["e_demo_live1", "لقاء رواد جدة · البلد", "لقاء مفتوح الآن في البلد: قهوة، تعارف، وقصص محلات ترحّب بالرواد.", ago(60), ago(-120), "جدة", "u3", "m2", "crowd", "events", ["u1", "u2", "u5", "u9", "u_demo0103", "u_demo0104"], { address: "ساحة البلد، جدة", lat: 21.4858, lng: 39.1862 }],
    ["e_demo_live2", "اسأل المطوّر: بناء تطبيقك الأول على الباي", "جلسة مباشرة أونلاين: أسئلة وأجوبة عن أول تطبيق على منظومة الباي.", ago(25), ago(-65), "أونلاين", "u_demo0101", null, "host", "dev", ["u1", "u2", "u4", "u6", "u8", "u9", "u_demo0102"], { online: "https://meet.example/ask-dev" }],
    ["e_demo_balad", "ليلة الرواد في البلد", "أمسية للرواد بين بيوت البلد القديمة: قهوة عربية على سطح بيت نصيف، قصص ثلاثة رواد من محلات الحي، وجولة مشي في الأزقّة.", day(6, 20), day(6, 22, 30), "جدة", "u3", "m2", "balad", "events", ["u1", "u2", "u4", "u5", "u9", "u_demo0101", "u_demo0103", "u_demo0104"], { address: "بيت نصيف · البلد", lat: 21.4847, lng: 39.1873, agenda: AG }],
    ["e_demo_shop", "ورشة: افتح متجرك على الباي", "ورشة عملية أونلاين: من فكرة المتجر إلى أول طلب، خطوة بخطوة.", day(8, 19, 30), day(8, 21), "أونلاين", "u5", null, "workshop", "merchants", ["u3", "u4", "u9", "u_demo0102", "u_demo0105"], { online: "https://meet.example/pi-shop" }],
    ["e_demo_safe", "جلسة أسئلة: أمان حسابك", "كيف تحمي عبارة المرور، وكيف تكشف الروابط المزيّفة قبل ما تضغط.", day(3, 21), day(3, 22), "أونلاين", "u_demo0101", null, "host", "dev", ["u1", "u2", "u6", "u8"], { online: "https://meet.example/safety" }],
    ["e_demo_corniche", "قهوة الرواد على الكورنيش", "جلسة الخميس المعتادة على كورنيش الخبر، تعال بفكرتك.", day(7, 17), day(7, 19), "الخبر", "u2", "m_east", "khobar", "cities", ["u1", "u4", "u9"], { address: "كورنيش الخبر", lat: 26.2945, lng: 50.2187 }]];
  for (const [id, name, desc, start, end, place, org, comm, cover, topic, going, x] of EV) {
    if (!U(org)) continue;
    await t.run("INSERT INTO events(id,name,descr,starts_at,place,organizer,community,color,status,created_at,ends_at,lat,lng,address,online_url) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'upcoming',$9,$10,$11,$12,$13,$14) ON CONFLICT DO NOTHING",
      [id, name, desc, start, place, U(org), comm, "linear-gradient(135deg,#8f55e8,#ff4f8b)", ago(7 * 1440), end, x.lat ?? null, x.lng ?? null, x.address || null, x.online || null]);
    for (const [k, g] of going.entries()) if (U(g)) await t.run("INSERT INTO event_rsvps(event_id,user_id,kind,at) VALUES($1,$2,'going',$3) ON CONFLICT DO NOTHING", [id, U(g), ago(3000 - k * 60)]);
    await t.run("INSERT INTO explore_event_art(event_id,cover,topic,agenda,updated_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", [id, cover, topic, (x.agenda || []).map(([m, title, sub, titleEn, subEn]) => ({ m, title, sub, titleEn, subEn })), ago(0)]);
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
    await demoCollections(t, uid);
    await demoTrust(t, uid);
    await demoPulse(t, uid);
  });
  return true;
};
