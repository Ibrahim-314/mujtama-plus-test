/* Object storage adapter (Phase 6). Local disk by default; any S3-compatible store (Cloudflare R2,
 * AWS S3, MinIO, Backblaze) when S3_ENDPOINT/S3_BUCKET/S3_ACCESS_KEY/S3_SECRET_KEY are set.
 * Requests are signed with AWS Signature V4 using node:crypto only. MEDIA_CDN_URL puts a CDN in front. */
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { secret } = require("./secrets");
const hmac = (k, s) => crypto.createHmac("sha256", k).update(s).digest();
const hash = s => crypto.createHash("sha256").update(s).digest("hex");
/** @param {{ method: string, url: string, body?: any, region: string, accessKey: string, secretKey: string, contentType?: string }} o */
function s3Sign({ method, url, body = "", region, accessKey, secretKey, contentType = "" }) {
  const u = new URL(url),
    t = new Date().toISOString().replace(/[:-]|\.\d{3}/g, ""),
    d = t.slice(0, 8);
  const payload = hash(body || "");
  const headers = { host: u.host, "x-amz-content-sha256": payload, "x-amz-date": t };
  if (contentType) headers["content-type"] = contentType;
  const names = Object.keys(headers).sort(),
    signed = names.join(";");
  const canon = [
    method,
    u.pathname.split("/").map(encodeURIComponent).join("/").replace(/%2F/g, "/"),
    u.searchParams.toString(),
    names.map(n => `${n}:${headers[n]}\n`).join(""),
    signed,
    payload
  ].join("\n");
  const scope = `${d}/${region}/s3/aws4_request`,
    sts = ["AWS4-HMAC-SHA256", t, scope, hash(canon)].join("\n");
  const key = hmac(hmac(hmac(hmac("AWS4" + secretKey, d), region), "s3"), "aws4_request");
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signed}, Signature=${crypto.createHmac("sha256", key).update(sts).digest("hex")}`;
  delete headers.host;
  return headers;
}
/* Database-backed storage (STORAGE_DRIVER=db): blobs live in the `blobs` table (migration 013) of the main
 * database (PostgreSQL BYTEA / SQLite BLOB), so uploads survive redeploys on hosts whose filesystem is
 * ephemeral. Guards keep the database volume from filling: a per-file cap (STORAGE_DB_MAX_FILE_MB, default 25)
 * and a total cap (STORAGE_DB_MAX_TOTAL_MB, default 300) refuse new writes with HTTP 413; a warning is logged
 * once usage crosses STORAGE_DB_WARN_PCT (default 80) percent of the total cap.
 * Read-through: a key missing from the database but present on local disk (files written before the switch)
 * is served from disk and copied into the database; the disk file is never deleted by that copy. */
const KEY_RE = /^[\w.-]{1,120}(\/[\w.-]{1,120})?$/;
const validKey = key => typeof key === "string" && KEY_RE.test(key) && !key.split("/").some(p => p === "." || p === "..");
/** v2.214 (security phase 1): the absolute path of `key` under `root`, or an Error when it would leave `root`. Real containment
 * (path.resolve + path.relative), not a string prefix: "/data/storage-old/x" starts with "/data/storage" but is outside it.
 * Absolute keys, "..", empty segments, NUL and backslashes are refused before the path is ever built. */
function containedPath(root, key) {
  const k = String(key ?? "");
  if (!k || k.includes("\0") || k.includes("\\") || path.isAbsolute(k) || /^[a-zA-Z]:/.test(k) || k.split("/").some((p) => p === "" || p === "." || p === "..")) throw new Error("bad key");
  const base = path.resolve(root), f = path.resolve(base, k), rel = path.relative(base, f);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("bad key");
  return f;
}
/** traversal-free key for a remote (S3) store: same segment rules, no filesystem involved */
const safeRemoteKey = (key) => { containedPath("/r", key); return key; };
function mimeOf(key) {
  const { MIME } = require("./http");
  return MIME[path.extname(key).toLowerCase()] || "application/octet-stream";
}
/* v2.212.1 deletion contract (every driver): del(key) resolves when the object is gone — deleted now, or already absent
 * (ENOENT / S3 404 is NOT a failure) — and REJECTS on any other failure, so callers keep their own record and retry.
 * list(prefix) → [{ key, size, at }] lets erasure and orphan sweeps find files by owner prefix (pf-<uid>-, aif/, md_<id>_). */
const TOMBSTONE = "application/x-mujtama-deleted";
/** unlink one local file: true = deleted, false = was not there; any other error is thrown */
function unlinkStrict(file) {
  try { fs.unlinkSync(file); return true; }
  catch (e) { if (e && e.code === "ENOENT") return false; throw e; }
}
/** files under `dir` whose key starts with `prefix` (one sub-directory level, as KEY_RE allows) */
function listLocal(dir, prefix) {
  const slash = prefix.lastIndexOf("/"), sub = slash >= 0 ? prefix.slice(0, slash) : "", out = [];
  if (String(prefix).includes("..") || path.isAbsolute(String(prefix))) throw new Error("bad prefix"); // v2.214
  const base = sub ? containedPath(dir, sub) : path.resolve(dir);
  let names = [];
  try { names = fs.readdirSync(base); } catch (e) { if (e && e.code === "ENOENT") return out; throw e; }
  for (const n of names) {
    const key = sub ? `${sub}/${n}` : n;
    if (!key.startsWith(prefix) || !validKey(key)) continue;
    let st; try { st = fs.statSync(path.join(base, n)); } catch { continue; }
    if (st.isFile()) out.push({ key, size: st.size, at: st.mtimeMs });
  }
  return out;
}
const xmlText = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
/** @param {string} localDir @param {{ db?: any, log?: any, env?: Record<string, string | undefined>, driver?: string }} [opts] */
function createDbStorage(localDir, { db, log = console, env = process.env } = {}) {
  if (!db) throw new Error("STORAGE_DRIVER=db needs a database handle");
  const { HttpError } = require("./core");
  const MB = 1024 * 1024;
  const maxFile = Math.round(+(env.STORAGE_DB_MAX_FILE_MB || 25) * MB),
    maxTotal = Math.round(+(env.STORAGE_DB_MAX_TOTAL_MB || 300) * MB),
    warnPct = +(env.STORAGE_DB_WARN_PCT || 80);
  const cdn = env.MEDIA_CDN_URL;
  let warned = false;
  const diskFile = key => containedPath(localDir, key); // v2.214: real containment
  const onDisk = key => {
    try {
      const f = diskFile(key),
        st = fs.statSync(f);
      return st.isFile() ? { file: f, size: st.size } : null;
    } catch {
      return null;
    }
  };
  const toBuf = v => (v == null ? null : Buffer.isBuffer(v) ? v : Buffer.from(v.buffer, v.byteOffset, v.byteLength));
  async function usage() {
    const r = await db.get("SELECT COALESCE(SUM(size),0) AS total, COUNT(*) AS files FROM blobs WHERE mime<>$1", [TOMBSTONE]);
    return { total: Number(r.total), files: Number(r.files), maxTotal, maxFile, warnPct };
  }
  /** throws 413 when the write would break a cap; `replacing` is the size of a row being overwritten */
  async function guard(size, replacing = 0) {
    if (size > maxFile) throw new HttpError(413, "الملف أكبر من الحد المسموح للتخزين", "file_too_large");
    const { total } = await usage(),
      next = total - replacing + size;
    if (next > maxTotal) {
      log.error?.("storage full: upload refused", { total, size, maxTotal });
      throw new HttpError(413, "مساحة التخزين ممتلئة مؤقتاً", "storage_full");
    }
    if (!warned && next >= (maxTotal * warnPct) / 100) {
      warned = true;
      log.warn?.("storage usage above warning threshold", { total: next, maxTotal, pct: Math.round((next / maxTotal) * 100) });
    } else if (warned && next < (maxTotal * warnPct) / 100) warned = false;
  }
  async function insert(key, buf, mime, { overwrite }) {
    const sha = hash(buf),
      at = new Date().toISOString();
    const sql = overwrite
      ? "INSERT INTO blobs(key,mime,size,sha256,data,created_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(key) DO UPDATE SET mime=excluded.mime, size=excluded.size, sha256=excluded.sha256, data=excluded.data, created_at=excluded.created_at"
      : "INSERT INTO blobs(key,mime,size,sha256,data,created_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(key) DO NOTHING";
    return (await db.run(sql, [key, mime || mimeOf(key), buf.length, sha, buf, at])).changes;
  }
  /** read-through: copy a disk-only file into the database (never deletes the disk file) */
  async function adopt(key) {
    const d = onDisk(key);
    if (!d) return null;
    const buf = fs.readFileSync(d.file);
    try {
      await guard(buf.length);
      await insert(key, buf, mimeOf(key), { overwrite: false });
    } catch (e) {
      log.warn?.("storage read-through copy skipped", { key, err: e.message });
    }
    return buf;
  }
  const api = {
    kind: "db",
    maxFile,
    maxTotal,
    usage,
    validKey,
    localPath: key => diskFile(key),
    async put(key, body, contentType) {
      if (!validKey(key)) throw new Error("bad key");
      const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
      const old = await db.get("SELECT size FROM blobs WHERE key=$1", [key]);
      await guard(buf.length, old ? Number(old.size) : 0);
      await insert(key, buf, contentType, { overwrite: true });
    },
    /** insert only when the key is absent (used by the importer); returns true when a row was written */
    async putIfAbsent(key, body, contentType) {
      if (!validKey(key)) throw new Error("bad key");
      if (await db.get("SELECT 1 AS x FROM blobs WHERE key=$1", [key])) return false;
      await guard(body.length);
      return (await insert(key, body, contentType, { overwrite: false })) > 0;
    },
    async get(key) {
      if (!validKey(key)) return null;
      const r = await db.get("SELECT mime, data AS body FROM blobs WHERE key=$1", [key]);
      if (r) return r.mime === TOMBSTONE ? null : toBuf(r.body); // a tombstone is never read through from disk again
      return adopt(key);
    },
    /** metadata, with read-through; `file` is set when the bytes could only be served from disk */
    async head(key) {
      if (!validKey(key)) return null;
      const r = await db.get("SELECT size, mime, sha256 FROM blobs WHERE key=$1", [key]);
      if (r) return r.mime === TOMBSTONE ? null : { size: Number(r.size), mime: r.mime, sha256: r.sha256, file: null };
      const d = onDisk(key);
      if (!d) return null;
      await adopt(key);
      const r2 = await db.get("SELECT size, mime, sha256 FROM blobs WHERE key=$1", [key]);
      return r2 ? { size: Number(r2.size), mime: r2.mime, sha256: r2.sha256, file: null } : { size: d.size, mime: mimeOf(key), sha256: null, file: d.file };
    },
    /** inclusive byte range [start, end] */
    async read(key, start, end) {
      if (!validKey(key)) return null;
      const r = await db.get("SELECT SUBSTR(data, $2, $3) AS body FROM blobs WHERE key=$1 AND mime<>$4", [key, start + 1, end - start + 1, TOMBSTONE]);
      return r ? toBuf(r.body) : null;
    },
    async has(key) {
      return validKey(key) && !!(await db.get("SELECT 1 AS x FROM blobs WHERE key=$1 AND mime<>$2", [key, TOMBSTONE]));
    },
    /** explicit deletion (erasure, chat expiry, removed attachments): the row's bytes AND any disk copy.
     * Order (v2.212.1): 1) the row becomes a TOMBSTONE (bytes gone, key kept) — a database failure here throws before anything
     * else is touched; 2) the disk copy is unlinked (absent = fine) — a failure throws and the tombstone stays, so read-through
     * can never adopt the old file again and pendingDeletes() still names the key for a retry; 3) the tombstone is removed. */
    async del(key) {
      if (!validKey(key)) throw new Error("bad key");
      await db.run("INSERT INTO blobs(key,mime,size,sha256,data,created_at) VALUES($1,$2,0,'deleted',$3,$4) ON CONFLICT(key) DO UPDATE SET mime=excluded.mime, size=0, sha256='deleted', data=excluded.data, created_at=excluded.created_at", [key, TOMBSTONE, Buffer.alloc(0), new Date().toISOString()]);
      unlinkStrict(diskFile(key));
      try { await db.run("DELETE FROM blobs WHERE key=$1 AND mime=$2", [key, TOMBSTONE]); }
      catch (e) { log.error?.("storage tombstone kept; purgeTombstones() retries it", { key, err: e.message }); }
      return true;
    },
    /** observability: how many deletions are not fully finished, and since when */
    async tombstones() {
      const r = await db.get("SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM blobs WHERE mime=$1", [TOMBSTONE]);
      return { count: Number(r.n), oldest: r.oldest || null };
    },
    /** retry every unfinished deletion: disk copy (absent = fine) then the tombstone row. Hourly job + admin storage report. */
    async purgeTombstones(limit = 500) {
      const out = { checked: 0, removed: 0, failed: 0 };
      for (const r of await db.all(`SELECT key FROM blobs WHERE mime=$1 ORDER BY created_at LIMIT ${Math.max(1, Math.min(5000, limit | 0))}`, [TOMBSTONE])) {
        out.checked++;
        try { unlinkStrict(diskFile(r.key)); await db.run("DELETE FROM blobs WHERE key=$1 AND mime=$2", [r.key, TOMBSTONE]); out.removed++; }
        catch (e) { out.failed++; log.error?.("tombstone purge failed", { key: r.key, err: e.message }); }
      }
      return out;
    },
    /** keys whose deletion did not finish (disk copy still to remove) */
    async pendingDeletes() { return (await db.all("SELECT key FROM blobs WHERE mime=$1", [TOMBSTONE])).map(r => r.key); },
    /** stored keys (database rows and disk-only files) starting with `prefix`; never tombstones */
    async list(prefix) {
      const out = new Map();
      for (const f of listLocal(localDir, prefix)) out.set(f.key, f);
      // a tombstoned key is listed only while its disk copy still exists (a retry of del() finishes it)
      for (const r of await db.all("SELECT key, size, mime, created_at FROM blobs WHERE SUBSTR(key,1,$1)=$2", [prefix.length, prefix])) {
        if (r.mime !== TOMBSTONE) out.set(r.key, { key: r.key, size: Number(r.size), at: Date.parse(r.created_at) || 0 });
      }
      return [...out.values()];
    },
    publicUrl: key => (cdn ? `${cdn.replace(/\/$/, "")}/${key}` : `/media/${key}`)
  };
  return api;
}
/** @param {string} localDir @param {{ db?: any, log?: any, env?: Record<string, string | undefined>, driver?: string }} [opts] */
function createStorage(localDir, opts = {}) {
  if ((opts.driver || process.env.STORAGE_DRIVER) === "db") {
    fs.mkdirSync(localDir, { recursive: true });
    return createDbStorage(localDir, opts);
  }
  const endpoint = process.env.S3_ENDPOINT,
    bucket = process.env.S3_BUCKET,
    cdn = process.env.MEDIA_CDN_URL;
  if (endpoint && bucket) {
    const region = process.env.S3_REGION || "auto",
      accessKey = secret("S3_ACCESS_KEY"),
      secretKey = secret("S3_SECRET_KEY");
    const url = key => `${endpoint.replace(/\/$/, "")}/${bucket}/${safeRemoteKey(key)}`; // v2.214: no "..", absolute or empty segments
    return {
      kind: "s3",
      async put(key, body, contentType) {
        const r = await fetch(url(key), {
          method: "PUT",
          body,
          headers: s3Sign({ method: "PUT", url: url(key), body, region, accessKey, secretKey, contentType })
        });
        if (!r.ok) throw new Error("storage put failed " + r.status);
      },
      async get(key) {
        const r = await fetch(url(key), { headers: s3Sign({ method: "GET", url: url(key), region, accessKey, secretKey }) });
        return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
      },
      /** 2xx = deleted, 404 = already absent; anything else (403, 5xx, network) throws so the caller keeps its record */
      async del(key) {
        const r = await fetch(url(key), { method: "DELETE", headers: s3Sign({ method: "DELETE", url: url(key), region, accessKey, secretKey }) });
        await r.arrayBuffer().catch(() => null);
        if (r.ok) return true;
        if (r.status === 404) return false;
        throw Object.assign(new Error("storage delete failed " + r.status), { status: r.status });
      },
      /** ListObjectsV2 by prefix, every page */
      async list(prefix) {
        const out = []; let token = null;
        for (let page = 0; page < 1000; page++) {
          const q = new URLSearchParams(); if (token) q.set("continuation-token", token); q.set("list-type", "2"); q.set("prefix", prefix);
          const u = `${endpoint.replace(/\/$/, "")}/${bucket}?${q.toString()}`;
          const r = await fetch(u, { headers: s3Sign({ method: "GET", url: u, region, accessKey, secretKey }) });
          const xml = await r.text();
          if (!r.ok) throw Object.assign(new Error("storage list failed " + r.status), { status: r.status });
          for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
            const k = /<Key>([\s\S]*?)<\/Key>/.exec(m[1]), sz = /<Size>(\d+)<\/Size>/.exec(m[1]), lm = /<LastModified>([^<]+)<\/LastModified>/.exec(m[1]);
            if (k) out.push({ key: xmlText(k[1]), size: sz ? +sz[1] : 0, at: lm ? Date.parse(lm[1]) || 0 : 0 });
          }
          const nt = /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml);
          if (!/<IsTruncated>true<\/IsTruncated>/.test(xml) || !nt) break;
          token = xmlText(nt[1]);
        }
        return out;
      },
      publicUrl: key => (cdn ? `${cdn.replace(/\/$/, "")}/${key}` : `/media/${key}`)
    };
  }
  fs.mkdirSync(localDir, { recursive: true });
  /* v2.214 (security phase 1): every key is a validKey AND really inside localDir. The old check was a bare string prefix
   * ("/data/storage-old/x".startsWith("/data/storage")), so "../storage-old/x" read, wrote and deleted next to the root. */
  const file = key => { if (!validKey(key)) throw new Error("bad key"); return containedPath(localDir, key); };
  return {
    kind: "local",
    async put(key, body) {
      fs.mkdirSync(path.dirname(file(key)), { recursive: true });
      fs.writeFileSync(file(key), body);
    },
    async get(key) {
      if (!validKey(key)) return null; // never read; same answer as the db driver
      const f = file(key);
      try {
        return fs.readFileSync(f);
      } catch {
        return null;
      }
    },
    /** true = deleted, false = already absent; any other failure (EACCES, EBUSY, EISDIR…) throws */
    async del(key) {
      return unlinkStrict(file(key));
    },
    async list(prefix) {
      return listLocal(localDir, prefix);
    },
    publicUrl: key => (cdn ? `${cdn.replace(/\/$/, "")}/${key}` : `/media/${key}`)
  };
}
module.exports = { createStorage, createDbStorage, s3Sign, validKey, mimeOf, TOMBSTONE, unlinkStrict, containedPath };
