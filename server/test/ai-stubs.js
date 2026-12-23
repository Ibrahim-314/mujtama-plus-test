/* v2.186 → v2.188 — boot options for suites that SELL Plus. A plan whose core AI feature (v2.188: `ai_hub`, BYOK) is not working is
 * not sold (409 ai_unavailable); `ai_hub` works when the AI Core vault is configured, so these suites boot with a throwaway
 * AI_VAULT_KEY. No provider, no key, no network (v2.188 removed the app-paid translate / assistant providers). */
"use strict";
const { coreOpts } = require("./ai-core-stub");
/** boot() options that switch the AI Core on */
const aiOn = () => coreOpts();
module.exports = { aiOn };
