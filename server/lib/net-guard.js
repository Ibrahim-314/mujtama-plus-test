"use strict";
/* v2.214 (security phase 1): outbound webhook requests reach PUBLIC addresses only, and only the address that was checked.
 *  • resolve(): every A and AAAA record of the host (dns.lookup all:true); the URL is refused if ANY address is not public
 *    unicast — private, loopback, link-local, CGNAT, multicast, broadcast, documentation, benchmarking, reserved, IPv4-mapped /
 *    NAT64 / 6to4 / Teredo forms of those, ULA, site-local, unspecified. A literal IP in the URL is checked the same way.
 *  • request(): connects to that checked address only (a pinned lookup: the socket never asks DNS again, so a record that flips
 *    from public to private between the check and the connection — DNS rebinding — is never used). TLS keeps the real host
 *    name for SNI and certificate checks. Redirects are not followed (a 3xx is a failed delivery). */
const dns = require("node:dns"), net = require("node:net"), http = require("node:http"), https = require("node:https");

const v4 = new net.BlockList();
for (const [a, p] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.31.196.0", 24], ["192.52.193.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["192.175.48.0", 24], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]]) v4.addSubnet(a, p, "ipv4");
const v6 = new net.BlockList();
for (const [a, p] of [["::", 128], ["::1", 128], ["::ffff:0:0", 96], ["::", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 23],
  ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20], ["5f00::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8]]) v6.addSubnet(a, p, "ipv6");

function mappedV4(ip) { // ::ffff:a.b.c.d or ::ffff:XXXX:XXXX
  const m = /^::ffff:(?:0:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); if (m) return m[1];
  const h = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip); if (h) { const a = parseInt(h[1], 16), b = parseInt(h[2], 16); return [a >> 8, a & 255, b >> 8, b & 255].join("."); }
  return null;
}
/** true only for a public unicast address */
function publicIp(ip) {
  ip = String(ip || "").replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const fam = net.isIP(ip);
  if (fam === 4) return !v4.check(ip, "ipv4");
  if (fam === 6) {
    const inner = mappedV4(ip); if (inner) return false; // IPv4-mapped is never needed for a webhook; refuse outright
    if (v6.check(ip, "ipv6")) return false;
    return /^[23]/i.test(ip.replace(/^0+/, "")) && !/^3fff/i.test(ip); // global unicast 2000::/3 only
  }
  return false;
}
class Blocked extends Error { constructor(msg) { super(msg); this.code = "address_not_allowed"; } }
/** → { address, family } of a host whose EVERY address is public; throws Blocked otherwise. */
async function resolve(host, { lookup = dns.promises.lookup, isPublic = publicIp } = {}) {
  const h = String(host || "").replace(/^\[|\]$/g, "");
  if (!h) throw new Blocked("no host");
  const addrs = net.isIP(h) ? [{ address: h, family: net.isIP(h) }] : await lookup(h, { all: true, verbatim: true });
  const list = (Array.isArray(addrs) ? addrs : [addrs]).filter((a) => a && a.address);
  if (!list.length) throw new Blocked("host has no address");
  for (const a of list) if (!isPublic(a.address)) throw new Blocked("address not allowed");
  return { address: list[0].address, family: list[0].family || net.isIP(list[0].address) };
}
/** POST body to url, connecting ONLY to the pre-checked address. Resolves { status }. No redirects followed. */
function request(url, { method = "POST", headers = {}, body = "", timeoutMs = 5000, pinned, transport } = {}) {
  const u = new URL(url), mod = transport || (u.protocol === "https:" ? https : http);
  return new Promise((resolveP, reject) => {
    const req = mod.request({
      protocol: u.protocol, hostname: u.hostname.replace(/^\[|\]$/g, ""), port: u.port || (u.protocol === "https:" ? 443 : 80), path: u.pathname + u.search, method,
      headers: { ...headers, "Content-Length": Buffer.byteLength(body) },
      servername: net.isIP(u.hostname.replace(/^\[|\]$/g, "")) ? undefined : u.hostname, // SNI + certificate name = the real host
      lookup: (_h, opts, cb) => { if (opts && opts.all) cb(null, [{ address: pinned.address, family: pinned.family }]); else cb(null, pinned.address, pinned.family); }, // pinned: never re-resolves
      agent: false, timeout: timeoutMs
    }, (res) => { res.resume(); res.on("end", () => resolveP({ status: res.statusCode })); res.on("error", reject); });
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { name: "TimeoutError" })));
    req.on("error", reject);
    req.end(body);
  });
}
module.exports = { publicIp, resolve, request, Blocked };
