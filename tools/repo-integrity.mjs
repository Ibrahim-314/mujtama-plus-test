/* Repository integrity checks: static paths, package metadata, migration naming, and tracked-secret guards. */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const errors = [];
const ok = [];
const check = (condition, message) => {
  if (condition) ok.push(message);
  else errors.push(message);
};
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const refs = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)]
  .map((m) => m[1])
  .filter((p) => !/^(?:https?:|data:|#)/i.test(p));
const missingRefs = [...new Set(refs)].filter((p) =>
  !fs.existsSync(path.join(ROOT, p.replace(/^\//, "")))
);
check(
  missingRefs.length === 0,
  "index.html local JS/CSS references: " +
    refs.length +
    " checked, " +
    missingRefs.length +
    " missing" +
    (missingRefs.length ? " — " + missingRefs.join(", ") : "")
);

const manifest = readJson("public/manifest.json");
const missingIcons = (manifest.icons || [])
  .map((i) => String(i.src || "").replace(/^\//, ""))
  .filter((p) => p && !fs.existsSync(path.join(ROOT, "public", p)));
check(
  missingIcons.length === 0,
  "PWA manifest icons: " + (manifest.icons || []).length + " checked, " + missingIcons.length + " missing"
);

const rootPkg = readJson("package.json");
const serverPkg = readJson("server/package.json");
const rootLock = readJson("package-lock.json");
const serverLock = readJson("server/package-lock.json");
check(
  rootPkg.version === rootLock.version && rootPkg.version === rootLock.packages?.[""]?.version,
  "root package.json and lockfile versions match"
);
check(
  serverPkg.version === serverLock.version && serverPkg.version === serverLock.packages?.[""]?.version,
  "server package.json and lockfile versions match"
);
check(
  serverPkg.engines?.node === serverLock.packages?.[""]?.engines?.node,
  "server Node engine matches its lockfile"
);

const serverRequire = createRequire(path.join(ROOT, "server", "server.js"));
const serverSource = fs.readFileSync(path.join(ROOT, "server", "server.js"), "utf8");
const relativeRequires = [...serverSource.matchAll(/require\(["'](\.[^"']+)["']\)/g)].map((m) => m[1]);
const unresolved = relativeRequires.filter((specifier) => {
  try {
    serverRequire.resolve(specifier);
    return false;
  } catch {
    return true;
  }
});
check(
  unresolved.length === 0,
  "server/server.js relative imports: " +
    relativeRequires.length +
    " checked, " +
    unresolved.length +
    " unresolved" +
    (unresolved.length ? " — " + unresolved.join(", ") : "")
);

const migrationsDir = path.join(ROOT, "server", "migrations");
const migrations = fs.readdirSync(migrationsDir).filter((f) => /^\d{3}_.+\.js$/.test(f)).sort();
const prefixes = migrations.map((f) => f.slice(0, 3));
const duplicatePrefixes = prefixes.filter((v, i) => prefixes.indexOf(v) !== i);
check(
  duplicatePrefixes.length === 0,
  "migration filename prefixes: " + migrations.length + " checked, " + duplicatePrefixes.length + " duplicate"
);

const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
const trackedSecrets = tracked.filter((p) => p === "ops/pgbouncer/pgbouncer.env" || p.startsWith("secrets/"));
check(
  trackedSecrets.length === 0,
  "tracked runtime secrets: " +
    trackedSecrets.length +
    " found" +
    (trackedSecrets.length ? " — " + trackedSecrets.join(", ") : "")
);
const ignore = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
check(
  ignore.includes("/secrets/") &&
    ignore.includes("/ops/pgbouncer/pgbouncer.env") &&
    ignore.includes("/server/storage/"),
  ".gitignore excludes secrets, local PgBouncer env, and server storage"
);

for (const message of ok) console.log("✓ " + message);
for (const message of errors) console.error("✗ " + message);
console.log("Repository integrity: " + ok.length + " passed, " + errors.length + " failed");
process.exit(errors.length ? 1 : 0);
