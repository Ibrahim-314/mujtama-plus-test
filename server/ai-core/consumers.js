/* AI Core — integration hooks («العوالم») (v2.188, phase 1: interfaces only, NO implementation).
 * A future part of the app ("consumer") registers here to use the AI Core with the member's own connection:
 *   register({ id, world, title, features: ["chat"|"json"|…], run?: async (core, user, input) => output })
 * Phase 1 declares the planned worlds as slots with status "planned" and no `run`; invoke() on them answers 501 not_implemented.
 * Every consumer call goes through the same permissions + router as the hub (no bypass, no app key). */
"use strict";
const PLANNED = [
  { id: "developers", world: "عالم المطورين", title: "مساعد المطورين" },
  { id: "creators", world: "عالم صنّاع المحتوى", title: "مساعد صنّاع المحتوى" },
  { id: "investors", world: "عالم المستثمرين", title: "مساعد المستثمرين" },
  { id: "knowledge", world: "عالم المعرفة", title: "مساعد المعرفة" },
  { id: "business_jobs", world: "الأعمال والوظائف", title: "مساعد الأعمال والوظائف" },
  { id: "files_documents", world: "الملفات والمستندات", title: "مساعد الملفات والمستندات" },
  { id: "community", world: "أنظمة المجتمع", title: "مساعد المجتمعات" }
];
module.exports = function createConsumers() {
  const map = new Map(PLANNED.map((c) => [c.id, { ...c, features: ["chat"], status: "planned", run: null }]));
  return {
    register(c) {
      if (!c || !/^[a-z0-9_]{2,40}$/.test(c.id) || !c.title) throw new Error("bad_consumer");
      if (c.run && typeof c.run !== "function") throw new Error("bad_consumer");
      map.set(c.id, { world: c.world || null, features: Array.isArray(c.features) ? c.features : ["chat"], ...c, status: c.run ? "active" : "planned" });
    },
    list: () => [...map.values()].map(({ run: _r, ...x }) => x),
    get: (id) => map.get(id) || null,
    /** @returns {Promise<any>} */
    async invoke(core, id, user, input) {
      const c = map.get(id);
      if (!c) { const e = new Error("consumer_not_found"); /** @type {any} */ (e).code = "consumer_not_found"; throw e; }
      if (!c.run) { const e = new Error("not_implemented"); /** @type {any} */ (e).code = "not_implemented"; throw e; }
      return c.run(core, user, input);
    }
  };
};
module.exports.PLANNED = PLANNED;
