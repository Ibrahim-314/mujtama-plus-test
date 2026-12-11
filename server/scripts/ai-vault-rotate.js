/* CLI — AI vault key rotation (v2.189). Re-encrypts members' stored provider keys from AI_VAULT_KEY_PREVIOUS to AI_VAULT_KEY.
 * Read server/ai-core/rotate.js and docs/AI-PROVIDERS.md («تدوير مفتاح الخزنة») first. Uses DATABASE_URL or SQLITE_FILE.
 *   node server/scripts/ai-vault-rotate.js plan                      counts only (default; no writes)
 *   node server/scripts/ai-vault-rotate.js dry-run                   opens + re-seals in memory, no writes
 *   node server/scripts/ai-vault-rotate.js backup --out=FILE         encrypted rows only (never plaintext) + sha256
 *   node server/scripts/ai-vault-rotate.js apply --backup=FILE --yes-rotate-ai-vault   re-encrypts (row by row, guarded)
 *   node server/scripts/ai-vault-rotate.js restore --from=FILE --yes-restore-ai-vault puts a backup back
 * NEVER on production without the owner's explicit decision. Prints counts only — never a key, a ciphertext or a member id. */
"use strict";
const fs = require("node:fs");
const { connect } = require("../lib/db");
const { createVault } = require("../ai-core/vault");
const R = require("../ai-core/rotate");
const arg = (n) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : null; };
const flag = (n) => process.argv.includes("--" + n);
(async () => {
  const cmd = process.argv[2] || "plan";
  const vault = createVault({ secret: (k) => require("../lib/secrets").secret(k) });
  if (!vault.configured()) { console.error("AI_VAULT_KEY is not set (or not 32 bytes base64)"); process.exitCode = 2; return; }
  const db = await connect();
  try {
    if (cmd === "plan") console.log(JSON.stringify(await R.plan(db, vault), null, 2));
    else if (cmd === "dry-run") { const r = await R.dryRun(db, vault); console.log(JSON.stringify({ ...r, failed: r.failed.length }, null, 2)); }
    else if (cmd === "backup") { const out = arg("out"); if (!out) throw new Error("--out=FILE required"); const b = await R.backup(db); fs.writeFileSync(out, b.json, { mode: 0o600 }); console.log(JSON.stringify({ file: out, rows: b.count, sha256: b.sha256 })); }
    else if (cmd === "apply") {
      const bk = arg("backup"); if (!bk || !fs.existsSync(bk)) throw new Error("--backup=FILE (an existing backup) required before apply");
      if (!flag("yes-rotate-ai-vault")) throw new Error("add --yes-rotate-ai-vault to confirm");
      const r = await R.apply(db, vault); console.log(JSON.stringify({ ...r, failed: r.failed.length }, null, 2)); if (r.failed.length) process.exitCode = 1;
    } else if (cmd === "restore") {
      const f = arg("from"); if (!f) throw new Error("--from=FILE required"); if (!flag("yes-restore-ai-vault")) throw new Error("add --yes-restore-ai-vault to confirm");
      console.log(JSON.stringify(await R.restore(db, fs.readFileSync(f, "utf8"))));
    } else { console.error("usage: ai-vault-rotate.js plan|dry-run|backup --out=F|apply --backup=F --yes-rotate-ai-vault|restore --from=F --yes-restore-ai-vault"); process.exitCode = 2; }
  } finally { await db.close(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
