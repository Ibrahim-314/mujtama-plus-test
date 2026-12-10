/* Lazy chunk `ai` — v2.188: the old AI subscription page (#/ai), the machine translation UI (post / comment / message «ترجمة»
 * buttons, auto-translate) and #/settings/translate were removed with the old AI architecture (AI Core, BYOK; translate removed on
 * the owner's order). Old links keep working: #/ai → #/membership (Plus), #/settings/translate → #/settings. This chunk still
 * brings the chunks it used to pull in (assistant ✨ button, help/launch, beta, developer portal). No inline handlers. */
(function AIUI() {
  const go = (h) => { try { history.replaceState(null, "", h); } catch { location.hash = h; } if (typeof route === "function") route(); };
  MPRoutes.extend(() => ({ ai: () => go("#/membership") }));
  MPRoutes.add("settings", (a, b, next) => (a === "translate" ? go("#/settings") : next()));
  window.MPChunks?.load("assistant").catch(() => { }); window.MPChunks?.load("launch").catch(() => { }); window.MPChunks?.load("beta").catch(() => { }); // phase 42/50
  const dev = () => { if (/^#\/(developers|oauth|settings\/?(\?|$))/.test(location.hash) && window.MPChunks && !window.MPDev) window.MPChunks.load("dev").then(() => { if (!/^#\/settings/.test(location.hash)) route(); }).catch(() => { }); }; // phase 47: developer portal + OAuth consent (0 B in core)
  addEventListener("hashchange", dev); dev();
  if (typeof DB !== "undefined" && DB.onboarded && /^#\/(ai|settings\/translate)(\/|$|\?)/.test(location.hash) && typeof route === "function") route();
})();
