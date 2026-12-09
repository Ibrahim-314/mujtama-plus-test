/* v2.186 — working AI provider stubs for suites that SELL Plus: since v2.186 a plan whose core AI features (assistant,
 * translate) are off is not sold (409 ai_unavailable), so a suite that buys Plus boots with both services switched on. */
"use strict";
const translate = { name: "stub", private: true, supports: () => true, async translate(t, to) { return { text: `[${to}] ${t}`, costMicros: 0 }; } };
const assistant = { name: "stub", private: true, model: "stub-chat", canEmbed: false, async chat() { return { text: "ok", costMicros: 0 }; } };
/** boot() options that switch the AI services on */
const aiOn = () => ({ translateOpts: { provider: translate, jobs: false }, assistantOpts: { provider: assistant, jobs: false } });
module.exports = { translate, assistant, aiOn };
