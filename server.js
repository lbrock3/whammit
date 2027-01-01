// Just Tap It In server: serves the browser game and runs multiplayer rooms.
//   npm start            (PORT comes from the host, default 3000)

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import { Game } from "./server/game.js";
import { cleanSettings, DEFAULT_SETTINGS } from "./shared/settings.js";
import { Tournaments } from "./server/tournaments.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const COURSE_DIR = path.join(ROOT, "courses");
const AWAY_PICKUP_MS = 60_000;      // an absent player's turn is skipped after this
const LOBBY_GRACE_MS = 30_000;      // time to come back after a refresh in the lobby
const ROOM_IDLE_MS = 30 * 60_000;   // empty rooms leave memory after this (rounds in progress stay saved)
const SAVE_DAYS = 14;               // a saved round can be resumed for this long after its last shot
// Tournament leaderboards are saved here.  On GoDaddy, point DATA_DIR at a folder
// outside the app so a new deploy doesn't replace it.
const TOURS = new Tournaments(process.env.DATA_DIR || path.join(ROOT, "data"));

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css",
               ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
               ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
               ".mp3": "audio/mpeg" };

// ------------------------------------------------------------ courses

// Courses made in the course builder are saved with the leaderboards (DATA_DIR/courses), so a
// new deploy from GitHub doesn't remove them.  Their files are named "user-...json".
const USER_COURSE_DIR = path.join(process.env.DATA_DIR || path.join(ROOT, "data"), "courses");
fs.mkdirSync(USER_COURSE_DIR, { recursive: true });
const courseDirFor = (f) => /^user-[a-z0-9-]+\.json$/.test(f) ? USER_COURSE_DIR : COURSE_DIR;
const coursePath = (f) => path.join(courseDirFor(f), path.basename(f));
const courseInfoCache = new Map();   // path -> { mtime, info }: big course files are read once
function listCourses() {
  const out = [];
  for (const dir of [COURSE_DIR, USER_COURSE_DIR]) {
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.endsWith(".json") || (dir === USER_COURSE_DIR) !== f.startsWith("user-")) continue;
      const full = path.join(dir, f);
      try {
        const mtime = fs.statSync(full).mtimeMs, hit = courseInfoCache.get(full);
        if (hit && hit.mtime === mtime) { out.push(hit.info); continue; }
        const text = fs.readFileSync(full, "utf8"), spec = JSON.parse(text);
        // version tag so browsers fetch a rebuilt course instead of a cached copy
        const v = crypto.createHash("sha1").update(text).digest("hex").slice(0, 10);
        const info = { file: f, name: spec.name, holes: spec.holes.length, pars: spec.holes.map(h => h.par), v,
                       hidden: !!spec.hidden, custom: dir === USER_COURSE_DIR, base: spec.base || null,
                       // the tee sets in the lobby: [id, name, total yards], longest first
                       tees: Object.entries(spec.tee_sets || { back: "Back" }).map(([id, name]) =>
                         [id, String(name), spec.holes.reduce((a, h) => a + ((h.yardages && h.yardages[id]) || (id === "back" || id === Object.keys(spec.tee_sets || {})[0] ? h.yardage || 0 : 0)), 0)]) };
        courseInfoCache.set(full, { mtime, info });
        out.push(info);
      } catch (e) { console.log(`Could not read course ${f}: ${e.message}`); }
    }
  }
  return out;
}
let COURSES = listCourses();
const safeCourse = (f) => COURSES.find(c => c.file === f) ? f : null;

// ------------------------------------------------------------ http
// GoDaddy's Cloudflare front tells browsers to keep .js and .css for a month, whatever we
// send, so a new release could go unseen for weeks.  Every script and style sheet is served
// under /v/<build>/..., a path that changes with each release (the page's import map sends
// "/js/..." and "/shared/..." imports there too), and only the page itself is never cached.
function buildId() {
  const h = crypto.createHash("sha1");
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, f.name);
      if (f.isDirectory()) { if (f.name !== "fonts") walk(full); }
      else if (/\.(js|css|html)$/.test(f.name)) h.update(f.name).update(fs.readFileSync(full));
    }
  };
  walk(path.join(ROOT, "public")); walk(path.join(ROOT, "shared"));
  return h.digest("hex").slice(0, 10);
}
const BUILD = buildId();
function indexHtml() {
  const v = `/v/${BUILD}`;
  return fs.readFileSync(path.join(ROOT, "public", "index.html"), "utf8")
    .replace('href="/style.css"', `href="${v}/style.css"`)
    .replace('<script type="module" src="/js/main.js"></script>',
      `<script type="importmap">${JSON.stringify({ imports: { "/js/": `${v}/js/`, "/shared/": `${v}/shared/` } })}</script>\n` +
      `<script type="module" src="${v}/js/main.js"></script>`);
}

function serveFile(res, file, immutable = false) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end("Not found"); return; }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
                         "Cache-Control": immutable ? "public, max-age=31536000, immutable"
                           : file.includes(`${path.sep}courses${path.sep}`) ? "public, max-age=3600" : "no-cache" });
    res.end(data);
  });
}

// ------------------------------------------------------------ course builder
// Edits to a course: holes added, removed and reordered, terrain painting, elevation,
// tees, pins, aiming corners, par, names, trees and azaleas.  Edits are
// always saved as a copy (a builder course can then be edited again in place), and only
// someone with the builder password can save or delete.
const BUILDER_HASH = process.env.BUILDER_PASSWORD
  ? crypto.createHash("sha256").update("jtii-builder:" + process.env.BUILDER_PASSWORD).digest("hex")
  : "2de115ddb02f9194f8d9b9f358f8e9964102a9aa9373f116f1196762ac41042a";   // sha256 of the default password (not stored in plain text)
function builderOk(pw) {
  const h = crypto.createHash("sha256").update("jtii-builder:" + String(pw || "")).digest();
  const want = Buffer.from(BUILDER_HASH, "hex");
  return h.length === want.length && crypto.timingSafeEqual(h, want);
}
function readBody(req, limit = 2e6) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on("data", c => { n += c.length; if (n > limit) { reject(new Error("too big")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch (e) { reject(e); } });
    req.on("error", reject);
  });
}
const num = (v, lo, hi) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : null; };
const pt = (p, W, L) => Array.isArray(p) && num(p[0], 0, W) !== null && num(p[1], 0, L) !== null
  ? [Math.round(num(p[0], 0.5, W - 0.5) * 10) / 10, Math.round(num(p[1], 0.5, L - 0.5) * 10) / 10] : null;
// A hole's terrain and elevation grids as the builder sends them: zlib-compressed,
// base64, the same encoding the course importer writes.  Returns null if anything is off.
function cleanGrid(g, W, L) {
  if (!g || typeof g !== "object") return null;
  const rows = L * 2, cols = W * 2;          // RES = 2 cells a yard
  let hb, tb;
  try {
    hb = zlib.inflateSync(Buffer.from(String(g.height_u16_z || ""), "base64"), { maxOutputLength: rows * cols * 2 + 16 });
    tb = zlib.inflateSync(Buffer.from(String(g.terrain_u8_z || ""), "base64"), { maxOutputLength: rows * cols + 16 });
  } catch { return null; }
  if (hb.length !== rows * cols * 2 || tb.length !== rows * cols) return null;
  for (let i = 0; i < tb.length; i++) if (tb[i] > 9) return null;   // 8 is cart path, 9 heather
  const lo = Number(g.height_range && g.height_range[0]), hi = Number(g.height_range && g.height_range[1]);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo || lo < -500 || hi > 3000 || hi - lo > 400) return null;
  return { terrain: tb, height_u16_z: String(g.height_u16_z), terrain_u8_z: String(g.terrain_u8_z), height_range: [lo, hi] };
}
// The green's outline (used for tree spacing and the hole map) from the painted green
// around the first pin.
function greenFromTerrain(ter, W, L, pin) {
  const cols = W * 2;
  let n = 0, sx = 0, sy = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  const r0 = Math.max(0, Math.floor((pin[1] - 45) * 2)), r1 = Math.min(L * 2, Math.ceil((pin[1] + 45) * 2));
  const c0 = Math.max(0, Math.floor((pin[0] - 45) * 2)), c1 = Math.min(cols, Math.ceil((pin[0] + 45) * 2));
  for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) if (ter[r * cols + c] === 2) {
    const x = (c + 0.5) / 2, y = (r + 0.5) / 2;
    n++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (!n) return { center: pin.slice(), rx: 12, ry: 12, angle: 0 };
  const r1d = (v) => Math.round(v * 10) / 10;
  return { center: [r1d(sx / n), r1d(sy / n)], rx: r1d(Math.max(5, (x1 - x0) / 2)), ry: r1d(Math.max(5, (y1 - y0) / 2)), angle: 0 };
}
// A hole's scenery (houses, the clubhouse, chairs...) as the builder sends it: plain JSON of
// numbers, short strings, booleans, arrays and objects only, every site with a ground level,
// a clearing and its buildings' outlines.  Returns null if it isn't usable.
function cleanScenery(list) {
  if (!Array.isArray(list) || list.length > 600) return null;
  let budget = 400000;
  const clean = (v, depth) => {
    if (--budget < 0 || depth > 7) throw new Error("too big");
    if (typeof v === "number") { if (!Number.isFinite(v)) throw new Error("bad number"); return Math.round(Math.max(-5000, Math.min(5000, v)) * 1000) / 1000; }
    if (typeof v === "string") return v.slice(0, 60);
    if (typeof v === "boolean") return v;
    if (Array.isArray(v)) { if (v.length > 4000) throw new Error("too long"); return v.map(x => clean(x, depth + 1)); }
    if (v && typeof v === "object") {
      const o = {};
      for (const [k, x] of Object.entries(v).slice(0, 40)) if (/^[A-Za-z_][A-Za-z0-9_]{0,23}$/.test(k) && k !== "__proto__") o[k] = clean(x, depth + 1);
      return o;
    }
    return null;
  };
  const isPoly = (p) => Array.isArray(p) && p.length >= 3 && p.length <= 64 && p.every(q => Array.isArray(q) && q.length >= 2 && typeof q[0] === "number" && typeof q[1] === "number");
  try {
    const out = list.map(s => clean(s, 0)).filter(s => s && typeof s === "object" && typeof s.z === "number" && Array.isArray(s.clear) && s.clear.length === 4);
    for (const s of out) {
      s.buildings = (s.buildings || []).filter(b => b && isPoly(b.poly) && typeof b.eave === "number");
      s.patches = (s.patches || []).filter(p => p && isPoly(p.poly));
      if (s.props) s.props = s.props.filter(p => p && Array.isArray(p.at) && typeof p.z === "number");
    }
    return out;
  } catch { return null; }
}
// Builds the edited course.  edits.holes is the course's full hole list in playing order;
// each entry is an existing hole ({src: its index}) with any changes, or a new hole
// ({width, length, grid, ...}).  Throws with a message for the builder if something's wrong.
function applyEdits(spec, edits) {
  const list = Array.isArray(edits.holes) ? edits.holes : null;
  if (!list) throw new Error("Nothing to save.");
  const holes = [];
  for (const e of list.slice(0, 36)) {
    if (!e || typeof e !== "object") continue;
    let h;
    if (Number.isInteger(e.src) && spec.holes[e.src]) h = JSON.parse(JSON.stringify(spec.holes[e.src]));
    else {
      const W = Math.round(num(e.width, 40, 400) ?? 0), L = Math.round(num(e.length, 60, 800) ?? 0);
      if (!W || !L) continue;
      h = { name: "", par: 4, width: W, length: L, tee: [W / 2, 12], pins: [[W / 2, L - 25]], route: [],
            trees: { random: false, clearance: 14 }, extra_trees: [] };
    }
    const W = h.width, L = h.length;
    if (typeof e.name === "string") h.name = e.name.trim().slice(0, 40);
    if ([3, 4, 5, 6].includes(e.par)) h.par = e.par;
    if (e.tee) {
      const t = pt(e.tee, W, L);
      if (t) {
        // tee sets that shared the back tee move with it
        if (h.tees) for (const [id, q] of Object.entries(h.tees)) if (Array.isArray(q) && q[0] === h.tee[0] && q[1] === h.tee[1]) h.tees[id] = t.slice();
        h.tee = t;
      }
    }
    if (Array.isArray(e.pins)) {
      const pins = e.pins.map(q => pt(q, W, L)).filter(Boolean).slice(0, 8);
      if (pins.length) h.pins = pins;
    }
    if (e.tees && typeof e.tees === "object" && !Array.isArray(e.tees)) {   // every tee set's tee on this hole
      const tees = {};
      for (const [id, q] of Object.entries(e.tees).slice(0, 12)) { const t = /^[a-z]{2,12}$/.test(id) ? pt(q, W, L) : null; if (t) tees[id] = t; }
      tees.back = h.tee.slice();
      h.tees = tees;
    }
    if (Array.isArray(e.route)) h.route = e.route.map(q => pt(q, W, L)).filter(Boolean).slice(0, 6);
    if (Array.isArray(e.trees)) {   // the hole's full list of trees and bushes: [x, y, height, radius, kind]
      h.extra_trees = e.trees.slice(0, 15000).map(t => {
        const q = pt(t, W, L);
        if (!q) return null;
        const kind = Number.isInteger(t[4]) && t[4] >= 0 && t[4] <= 10 ? t[4] : 0;
        if (kind === 9 && !/^p[a-z0-9]{3,12}$/.test(String(t[5]))) return null;   // a photo object needs its picture
        const out = [q[0], q[1], Math.round((num(t[2], 0.1, 40) ?? 18) * 10) / 10, Math.round((num(t[3], 0.1, 9) ?? 3) * 10) / 10, kind];
        if (kind === 9) out.push(String(t[5]));
        return out;
      }).filter(Boolean);
      h.trees = { ...(h.trees || {}), random: false };   // every tree is now listed, so none are grown
    }
    if (e.scenery !== undefined) {
      const sc = cleanScenery(e.scenery);
      if (!sc) throw new Error(`Hole ${holes.length + 1}'s buildings didn't come through. Try saving again.`);
      h.scenery = sc;
    }
    if (e.grid) {
      const g = cleanGrid(e.grid, W, L);
      if (!g) throw new Error(`Hole ${holes.length + 1}'s terrain didn't come through. Try saving again.`);
      h.height_u16_z = g.height_u16_z; h.terrain_u8_z = g.terrain_u8_z;
      h.height_delta = true; h.height_range = g.height_range;
      h.green = greenFromTerrain(g.terrain, W, L, h.pins[0]);
    }
    if (!h.height_u16_z && !h.fairway) throw new Error("A new hole has no terrain yet.");
    if (!h.green) h.green = { center: h.pins[0].slice(), rx: 12, ry: 12, angle: 0 };
    // yardage: tee -> the hole's corners -> green centre
    const pts = [h.tee, ...(h.route || []), h.green.center];
    let y = 0; for (let k = 1; k < pts.length; k++) y += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    h.yardage = Math.round(y);
    if (h.tees) {
      // keep the tee sets in step: back is the hole's tee; each other set is measured the same way
      h.tees.back = h.tee.slice();
      h.yardages = { back: h.yardage };
      for (const [id, r] of Object.entries(h.tees)) {
        if (id === "back" || !Array.isArray(r)) continue;
        const rp = [r, ...(h.route || []).filter(q => Math.hypot(q[0] - r[0], q[1] - r[1]) >= 60), h.green.center];
        let yr = 0; for (let k = 1; k < rp.length; k++) yr += Math.hypot(rp[k][0] - rp[k - 1][0], rp[k][1] - rp[k - 1][1]);
        h.yardages[id] = r[0] === h.tee[0] && r[1] === h.tee[1] ? h.yardage : Math.min(h.yardage, Math.round(yr));
      }
    }
    holes.push(h);
  }
  if (!holes.length) throw new Error("A course needs at least one hole.");
  spec.holes = holes;
  // pictures for photo objects: small PNG / WebP data URLs, only the ones a hole still uses
  if (edits.images && typeof edits.images === "object" && !Array.isArray(edits.images)) {
    const used = new Set(holes.flatMap(h => (h.extra_trees || []).filter(t => t[4] === 9).map(t => t[5])));
    const imgs = {};
    for (const [id, url] of Object.entries(edits.images).slice(0, 200))
      if (used.has(id) && /^p[a-z0-9]{3,12}$/.test(id) && typeof url === "string" && url.length < 400000 && /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(url)) imgs[id] = url;
    for (const h of holes) if (h.extra_trees) h.extra_trees = h.extra_trees.filter(t => t[4] !== 9 || imgs[t[5]]);
    if (Object.keys(imgs).length) spec.images = imgs; else delete spec.images;
  }
  // the course's tee sets (id -> name, longest first), as the builder left them
  if (edits.tee_sets && typeof edits.tee_sets === "object" && !Array.isArray(edits.tee_sets)) {
    const sets = {};
    for (const [id, name] of Object.entries(edits.tee_sets).slice(0, 9)) if (/^[a-z]{2,12}$/.test(id) && typeof name === "string" && name.trim()) sets[id] = name.trim().slice(0, 20);
    if (Object.keys(sets).length) spec.tee_sets = sets;
  }
  return spec;
}
async function builderApi(req, res, action) {
  const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); };
  if (req.method !== "POST") return send(405, { ok: false, error: "POST only" });
  let body;
  try { body = await readBody(req, action === "save" ? 80e6 : 2e6); } catch { return send(400, { ok: false, error: "Bad request (or the course is too big to send)." }); }
  if (!builderOk(body.password)) return send(403, { ok: false, error: "Wrong builder password." });
  if (action === "login") return send(200, { ok: true });
  COURSES = listCourses();
  if (action === "save") {
    const base = COURSES.find(c => c.file === body.base);
    if (!base) return send(404, { ok: false, error: "That course isn't on the server." });
    let spec;
    try { spec = JSON.parse(fs.readFileSync(coursePath(base.file), "utf8")); } catch { return send(500, { ok: false, error: "Could not read the course." }); }
    const before = spec.holes.length;
    try { applyEdits(spec, body.edits || {}); } catch (e) { return send(400, { ok: false, error: e.message }); }
    if (base.custom && body.overwrite && spec.holes.length !== before && TOURS.usesCourse && TOURS.usesCourse(base.file))
      return send(409, { ok: false, error: "A tournament is using this course, so its number of holes can't change. Save it as a new copy instead." });
    const name = String(body.name || "").trim().slice(0, 60) || `${spec.name} (copy)`;
    let file;
    if (base.custom && body.overwrite) file = base.file;       // a builder copy is edited in place
    else {
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "course";
      file = `user-${slug}-${crypto.randomBytes(3).toString("hex")}.json`;
      spec.base = base.custom ? (base.base || base.file) : base.file;   // the real course it came from
    }
    spec.name = name;
    delete spec.hidden;
    const tmp = path.join(USER_COURSE_DIR, file + ".tmp");
    fs.writeFileSync(tmp, JSON.stringify(spec));
    fs.renameSync(tmp, path.join(USER_COURSE_DIR, file));
    COURSES = listCourses();
    return send(200, { ok: true, file, name });
  }
  if (action === "delete") {
    const c = COURSES.find(x => x.file === body.file && x.custom);
    if (!c) return send(404, { ok: false, error: "Only builder copies can be deleted." });
    if (TOURS.usesCourse && TOURS.usesCourse(c.file)) return send(409, { ok: false, error: "A tournament uses this course, so it can't be deleted." });
    fs.unlinkSync(path.join(USER_COURSE_DIR, c.file));
    COURSES = listCourses();
    return send(200, { ok: true });
  }
  send(404, { ok: false, error: "Unknown action" });
}

const server = http.createServer((req, res) => {
  // keep the site out of Google and other search engines (it's a private family game)
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  let url, p;
  try { url = new URL(req.url, "http://x"); p = decodeURIComponent(url.pathname); }
  catch { res.writeHead(400); res.end("Bad request"); return; }   // a malformed address must not take the server down
  if (p === "/api/courses") {
    COURSES = listCourses();
    res.writeHead(200, { "Content-Type": "application/json" });
    // hidden courses stay playable for old tournaments and tests, but aren't offered
    res.end(JSON.stringify(COURSES.filter(c => !c.hidden)));
    return;
  }
  if (p === "/healthz") { res.writeHead(200); res.end("ok"); return; }
  if (p.startsWith("/api/builder/")) { builderApi(req, res, p.slice(13)); return; }
  if (p === "/robots.txt") {
    // crawlers may fetch pages so they see the noindex and drop them; they're told not to index anything
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("User-agent: *\nAllow: /\n");
    return;
  }
  if (p === "/api/config") {
    // ICE servers for voice chat.  STUN is enough on most home networks; set
    // TURN_URL / TURN_USER / TURN_PASS if some players can't hear each other.
    const ice = [{ urls: "stun:stun.l.google.com:19302" }];
    if (process.env.TURN_URL) ice.push({ urls: process.env.TURN_URL, username: process.env.TURN_USER, credential: process.env.TURN_PASS });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ iceServers: ice }));
    return;
  }
  let immutable = false;
  const vm = p.match(/^\/v\/[0-9a-f]{6,40}(\/.*)$/);
  if (vm) { p = vm[1]; immutable = true; }
  if (p === "/" || p === "/index.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    res.end(indexHtml());
    return;
  }
  let base = path.join(ROOT, "public"), rel = p;
  if (p.startsWith("/shared/")) { base = path.join(ROOT, "shared"); rel = p.slice(7); }
  else if (p.startsWith("/courses/")) { base = courseDirFor(path.basename(p)); rel = "/" + path.basename(p); }
  if (rel === "/" || rel === "") rel = "/index.html";
  const file = path.normalize(path.join(base, rel));
  if (!file.startsWith(base + path.sep)) { res.writeHead(403); res.end(); return; }
  serveFile(res, file, immutable);
});

// ------------------------------------------------------------ rooms

const io = new Server(server, { maxHttpBufferSize: 1e6, pingInterval: 20000, pingTimeout: 25000 });
const rooms = new Map();

// ---- auto save.  Every round in progress is written to DATA_DIR/saves/<code>.json after each
// change, so a player whose computer went to sleep (or a server restart) loses nothing: the
// room is read back from its save when they come back, and they carry on where they were.
const SAVE_DIR = path.join(process.env.DATA_DIR || path.join(ROOT, "data"), "saves");
fs.mkdirSync(SAVE_DIR, { recursive: true });
const savePath = (code) => path.join(SAVE_DIR, `${String(code).replace(/[^A-Z0-9-]/gi, "")}.json`);
function saveRoom(room) {
  if (!room.game.course || room.game.phase === "lobby") return;
  clearTimeout(room.saveTimer);
  room.saveTimer = setTimeout(() => {
    const data = { code: room.code, host: room.host, courseFile: room.courseFile, settings: room.settings,
                   tournament: room.tournament, chat: room.chat.slice(-40), savedAt: Date.now(),
                   clients: [...room.clients].map(([id, c]) => [id, { token: c.token }]), game: room.game.toSave() };
    const f = savePath(room.code), tmp = f + ".tmp";
    fs.writeFile(tmp, JSON.stringify(data), (err) => {
      if (err) return console.log(`Could not save game ${room.code}: ${err.message}`);
      fs.rename(tmp, f, () => {});
    });
  }, 400);
}
function dropSave(code) { fs.rm(savePath(code), { force: true }, () => {}); }
const loading = new Map();   // code -> the promise of a room being read back
async function loadRoom(code) {
  if (rooms.has(code)) return rooms.get(code);
  if (loading.has(code)) return loading.get(code);
  const job = (async () => {
    let d;
    try { d = JSON.parse(fs.readFileSync(savePath(code), "utf8")); } catch { return null; }
    if (Date.now() - d.savedAt > SAVE_DAYS * 86400_000 || !safeCourse(d.courseFile)) { dropSave(code); return null; }
    const room = { code, game: new Game(), clients: new Map(d.clients.map(([id, c]) => [id, { token: c.token, socketId: null, connected: false }])),
                   host: d.host, chat: d.chat || [], voice: new Map(), courseFile: d.courseFile, settings: cleanSettings(d.settings),
                   tournament: d.tournament || null, emptySince: Date.now() };
    try {
      await room.game.restore(d.game, JSON.parse(fs.readFileSync(coursePath(d.courseFile), "utf8")), d.courseFile);
    } catch (e) { console.log(`Could not restore game ${code}: ${e.message}`); return null; }
    if (rooms.has(code)) return rooms.get(code);
    rooms.set(code, room);
    console.log(`Game ${code} resumed from its save`);
    return room;
  })();
  loading.set(code, job);
  try { return await job; } finally { loading.delete(code); }
}
// old saves are cleared out once a day
function sweepSaves() {
  for (const f of fs.readdirSync(SAVE_DIR)) {
    const full = path.join(SAVE_DIR, f);
    try { if (Date.now() - fs.statSync(full).mtimeMs > SAVE_DAYS * 86400_000) fs.rmSync(full, { force: true }); } catch { /* fine */ }
  }
}
sweepSaves();
setInterval(sweepSaves, 86400_000).unref();
// game codes: four digits, 1000-9999 (easy to read out and type on a phone)
function newCode() {
  for (let i = 0; i < 20000; i++) {
    const code = String(crypto.randomInt(1000, 10000));
    if (!rooms.has(code) && !fs.existsSync(savePath(code))) return code;
  }
  throw new Error("no free game codes");
}
const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^([A-Z]+)(\d+)$/, "$1-$2");

// The game's difficulty: the host's, for everyone (a tournament that fixes one uses that;
// one that lets each player pick, "any", leaves each player's own)
function roomDifficulty(room) {
  if (room.difficulty) return room.difficulty;
  const hp = room.game.players.find(p => p.client === room.host);
  return (hp && hp.difficulty) || "normal";
}
const eachPicks = (room) => { const t = room.tournament && TOURS.get(room.tournament); return !!(t && t.difficulty === "any"); };

function roomInfo(room) {
  return { code: room.code, host: room.host, courseFile: room.courseFile, settings: room.settings,
           difficulty: roomDifficulty(room), eachPicks: eachPicks(room),
           tournament: tourInfo(room),
           courseName: (COURSES.find(c => c.file === room.courseFile) || {}).name || "",
           players: room.game.players.map(p => ({ id: p.id, name: p.name, client: p.client, connected: p.connected,
                                                  difficulty: p.difficulty })) };
}

function broadcastLobby(room) { io.to(room.code).emit("lobby", roomInfo(room)); }
function broadcastState(room) {
  syncTournament(room);
  io.to(room.code).emit("state", { ...room.game.snapshot(), tournament: tourInfo(room) });
  scheduleAwayCheck(room);
  saveRoom(room);
}

// ---- tournaments
function tourInfo(room) {
  const t = room.tournament && TOURS.get(room.tournament);
  return t ? { code: t.code, name: t.name } : null;
}
function broadcastTour(t) { io.to(`tour:${t.code}`).emit("t-update", TOURS.view(t)); }
// copy each player's card to the leaderboard as the round goes
function syncTournament(room, status = null) {
  const t = room.tournament && TOURS.get(room.tournament);
  if (!t || room.game.phase === "lobby") return;
  const done = room.game.phase === "round_done";
  for (const p of room.game.players) {
    if (!p.entry) continue;
    TOURS.update(t, p.entry, p.scores, status || (done ? "done" : "playing"));
  }
  broadcastTour(t);
}

function scheduleAwayCheck(room) {
  clearTimeout(room.awayTimer);
  const g = room.game;
  if (g.phase !== "playing" || g.turn === null) return;
  const p = g.players[g.turn];
  // nobody else is here to wait for them (everyone's computer is asleep): leave the round as it is
  const othersHere = () => g.players.some(q => q.connected && q.client !== p.client);
  if (p.connected || !othersHere()) return;
  room.awayTimer = setTimeout(() => {
    if (g.phase === "playing" && g.turn === p.id && !p.connected && othersHere()) {
      g.pickUp(p.id);
      io.to(room.code).emit("notice", `${p.name} is away and picks up this hole`);
      broadcastState(room);
    }
  }, AWAY_PICKUP_MS);
}

function attach(socket, room, clientId) {
  socket.join(room.code);
  socket.data.room = room.code;
  socket.data.client = clientId;
  const c = room.clients.get(clientId);
  c.socketId = socket.id;
  c.connected = true;
  clearTimeout(c.dropTimer);
  room.game.setConnected(clientId, true);
  room.emptySince = null;
  socket.emit("chat-history", room.chat);
  socket.emit("voice-roster", [...room.voice].map(([id, v]) => ({ id, ...v })));
}

const clientName = (room, clientId) =>
  room.game.players.filter(p => p.client === clientId).map(p => p.name).join(" / ") || "?";

function voiceLeave(socket) {
  const room = rooms.get(socket.data.room);
  if (!room || !room.voice.has(socket.id)) return;
  room.voice.delete(socket.id);
  io.to(room.code).emit("voice-peer-left", { id: socket.id });
}

function mine(room, clientId) { return room.game.players.filter(p => p.client === clientId).map(p => p.id); }

function cleanNames(names) {
  const list = (Array.isArray(names) ? names : String(names || "").split(","))
    .map(n => String(n).trim().slice(0, 14)).filter(Boolean);
  return list.length ? list.slice(0, 8) : ["Player"];
}

io.on("connection", (socket) => {
  const getRoom = () => rooms.get(socket.data.room);

  socket.on("create", ({ names, course, difficulty, settings, tournament } = {}, ack = () => {}) => {
    let tour = null;
    if (tournament) {
      tour = TOURS.get(tournament);
      if (!tour) return ack({ ok: false, error: "No tournament with that code." });
      if (!safeCourse(tour.courseFile)) return ack({ ok: false, error: "This tournament's course isn't on the server any more." });
      course = tour.courseFile; settings = tour.settings;
      if (tour.difficulty && tour.difficulty !== "any") difficulty = tour.difficulty;
    }
    const code = newCode();
    const clientId = crypto.randomUUID(), token = crypto.randomUUID();
    const room = { code, game: new Game(), clients: new Map(), host: clientId, chat: [], voice: new Map(),
                   courseFile: safeCourse(course) || (COURSES.find(c => !c.hidden) || COURSES[0] || {}).file, emptySince: null,
                   settings: cleanSettings(settings || DEFAULT_SETTINGS), tournament: tour ? tour.code : null,
                   difficulty: ["wuss", "normal", "bigdawwg"].includes(difficulty) ? difficulty : "normal" };
    if (tour) room.game.condSeed = tour.seed;
    rooms.set(code, room);
    room.clients.set(clientId, { token, socketId: null, connected: true });
    room.game.addPlayers(clientId, cleanNames(names), difficulty);
    attach(socket, room, clientId);
    ack({ ok: true, code, clientId, token, players: mine(room, clientId), host: true });
    broadcastLobby(room);
  });

  socket.on("join", ({ code, names, difficulty } = {}, ack = () => {}) => {
    const room = rooms.get(normCode(code));
    if (!room) return ack({ ok: false, error: "No game with that code. Check it and try again." });
    if (room.game.phase !== "lobby") return ack({ ok: false, error: "That game has already teed off." });
    if (room.game.players.length >= 8) return ack({ ok: false, error: "That game is full (8 players)." });
    const clientId = crypto.randomUUID(), token = crypto.randomUUID();
    room.clients.set(clientId, { token, socketId: null, connected: true });
    // a lobby whose host has left: the newcomer takes over, so someone can press Start
    if (!room.host || !room.clients.has(room.host) || !room.clients.get(room.host).connected) room.host = clientId;
    const tj = room.tournament && TOURS.get(room.tournament);
    if (tj && tj.difficulty && tj.difficulty !== "any") difficulty = tj.difficulty;
    else if (!eachPicks(room)) difficulty = roomDifficulty(room);   // everyone plays the host's difficulty
    room.game.addPlayers(clientId, cleanNames(names), difficulty);
    attach(socket, room, clientId);
    ack({ ok: true, code: room.code, clientId, token, players: mine(room, clientId), host: room.host === clientId });
    broadcastLobby(room);
  });

  socket.on("rejoin", async ({ code, clientId, token } = {}, ack = () => {}) => {
    const room = rooms.get(normCode(code)) || await loadRoom(normCode(code));
    const c = room && room.clients.get(clientId);
    if (!c || c.token !== token) return ack({ ok: false });
    attach(socket, room, clientId);
    ack({ ok: true, code: room.code, clientId, token, players: mine(room, clientId), host: room.host === clientId });
    if (room.game.phase === "lobby") broadcastLobby(room);
    else broadcastState(room);
  });

  socket.on("course", (file) => {
    const room = getRoom();
    if (!room || room.host !== socket.data.client || room.game.phase !== "lobby" || room.tournament) return;
    if (safeCourse(file)) { room.courseFile = file; broadcastLobby(room); }
  });

  // host only, in the lobby: wind severity and green speed
  socket.on("settings", (s = {}) => {
    const room = getRoom();
    if (!room || room.host !== socket.data.client || room.game.phase !== "lobby" || room.tournament) return;
    room.settings = cleanSettings({ ...room.settings, ...s });
    broadcastLobby(room);
  });

  // host only, in the lobby: the difficulty for everyone (not in a tournament, which sets its own)
  socket.on("difficulty", (d) => {
    const room = getRoom();
    if (!room || room.host !== socket.data.client || room.game.phase !== "lobby" || room.tournament) return;
    if (!["wuss", "normal", "bigdawwg"].includes(d)) return;
    room.difficulty = d;
    for (const p of room.game.players) p.difficulty = d;
    broadcastLobby(room);
  });

  socket.on("start", async () => {
    const room = getRoom();
    if (!room || room.host !== socket.data.client || room.game.phase !== "lobby" || room.starting) return;
    const tour = room.tournament && TOURS.get(room.tournament);
    if (room.tournament && !tour) return socket.emit("notice", "This tournament has been deleted.");
    if (tour) {
      const seen = new Set();
      for (const p of room.game.players) {
        const n = p.name.trim().toLowerCase();
        if (seen.has(n)) return socket.emit("notice", `Two players are called ${p.name}. Use different names for the leaderboard.`);
        seen.add(n);
        if (TOURS.nameTaken(tour, p.name)) return socket.emit("notice", `${p.name} already has a card in this tournament. Each name plays once.`);
      }
    }
    room.starting = true;
    try {
      const spec = JSON.parse(fs.readFileSync(coursePath(room.courseFile), "utf8"));
      await room.game.start(spec, room.courseFile, room.settings);
      if (tour) for (const p of room.game.players) p.entry = TOURS.addEntry(tour, p.name, p.difficulty).id;
      broadcastState(room);
    } catch (e) {
      console.log(`Could not start game in ${room.code}: ${e.message}`);
      socket.emit("notice", "Could not load that course.");
    } finally { room.starting = false; }
  });

  socket.on("shot", (m = {}) => {
    const room = getRoom();
    if (!room) return;
    const g = room.game, p = g.players[m.pid];
    if (!p || p.client !== socket.data.client) return;
    const out = g.shot(m.pid, m.club, m.yaw, m.power, m.accuracy, m.shape, m.traj);
    if (out) { io.to(room.code).emit("shot", out); broadcastState(room); }
  });

  socket.on("mulligan", (m = {}, ack) => {
    const done = typeof ack === "function" ? ack : () => {};
    const room = getRoom();
    if (!room) return done(false);
    const p = room.game.players[m.pid];
    if (!p || p.client !== socket.data.client || !room.game.mulligan(p.id)) return done(false);
    done(true);
    io.to(room.code).emit("notice", `${p.name} takes a mulligan`);
    broadcastState(room);
  });

  // ---- tournaments
  socket.on("t-create", ({ name, course, settings, difficulty } = {}, ack = () => {}) => {
    const c = COURSES.find(x => x.file === course);
    if (!c) return ack({ ok: false, error: "Pick a course." });
    const t = TOURS.create({ name, course: c, settings, difficulty });
    ack({ ok: true, tournament: TOURS.view(t), hostKey: t.hostKey });
  });
  socket.on("t-get", ({ code } = {}, ack = () => {}) => {
    const t = TOURS.get(code);
    if (!t) return ack({ ok: false, error: "No tournament with that code." });
    for (const r of socket.rooms) if (r.startsWith("tour:")) socket.leave(r);
    socket.join(`tour:${t.code}`);   // live leaderboard
    ack({ ok: true, tournament: TOURS.view(t) });
  });
  socket.on("t-remove", ({ code, hostKey, id } = {}, ack = () => {}) => {
    const t = TOURS.get(code);
    if (!TOURS.remove(t, hostKey, id)) return ack({ ok: false });
    ack({ ok: true }); broadcastTour(t);
  });
  socket.on("t-delete", ({ code, hostKey } = {}, ack = () => {}) => {
    const t = TOURS.get(code);
    ack({ ok: TOURS.deleteTournament(t, hostKey) });
  });

  socket.on("aim", (m = {}) => {
    const room = getRoom();
    if (!room) return;
    const p = room.game.players[m.pid];
    if (p && p.client === socket.data.client) socket.to(room.code).emit("aim", { pid: m.pid, yaw: m.yaw, club: m.club,
                                                                      dist: Number.isFinite(m.dist) ? m.dist : null });
  });

  socket.on("next", () => {
    const room = getRoom();
    if (!room) return;
    const hostHere = room.clients.get(room.host)?.connected;
    if (room.host !== socket.data.client && hostHere) return;
    if (room.game.nextHole()) broadcastState(room);
  });

  socket.on("chat", (text) => {
    const room = getRoom();
    if (!room) return;
    const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 140);
    if (!t) return;
    const who = room.game.players.find(p => p.client === socket.data.client);
    const msg = { from: clientName(room, socket.data.client), color: who ? who.id : 0, text: t, at: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > 40) room.chat.shift();
    io.to(room.code).emit("chat", msg);
  });

  // ---- voice chat: the server only introduces players; audio goes device to device
  socket.on("voice-join", (_m, ack = () => {}) => {
    const room = getRoom();
    if (!room) return ack({ ok: false });
    const peers = [...room.voice].filter(([id]) => id !== socket.id).map(([id, v]) => ({ id, ...v }));
    const me = { name: clientName(room, socket.data.client), muted: false };
    room.voice.set(socket.id, me);
    ack({ ok: true, peers, id: socket.id });
    socket.to(room.code).emit("voice-peer-joined", { id: socket.id, ...me });
  });
  socket.on("voice-signal", ({ to, data } = {}) => {
    const room = getRoom();
    if (room && room.voice.has(to) && room.voice.has(socket.id)) io.to(to).emit("voice-signal", { from: socket.id, data });
  });
  socket.on("voice-state", ({ muted } = {}) => {
    const room = getRoom();
    const v = room && room.voice.get(socket.id);
    if (!v) return;
    v.muted = !!muted;
    io.to(room.code).emit("voice-state", { id: socket.id, muted: v.muted });
  });
  socket.on("voice-leave", () => voiceLeave(socket));

  // host only: take a player out of the lobby or the round
  socket.on("kick", ({ pid } = {}, ack = () => {}) => {
    const room = getRoom();
    if (!room || room.host !== socket.data.client) return ack({ ok: false, error: "Only the host can remove players." });
    const g = room.game, p = g.players[pid];
    if (!p) return ack({ ok: false, error: "That player has already gone." });
    if (p.client === room.host && g.players.filter(q => q.client === room.host).length === 1)
      return ack({ ok: false, error: "You can't remove yourself. Use Leave instead." });
    const t = room.tournament && TOURS.get(room.tournament);
    if (t && p.entry && g.phase !== "lobby" && g.phase !== "round_done") TOURS.update(t, p.entry, p.scores, "withdrew");
    const clientId = p.client, name = p.name;
    g.removePlayer(pid);
    // a device with nobody left on it is out of the game for good (its seat can't be rejoined)
    if (!g.players.some(q => q.client === clientId)) {
      const c = room.clients.get(clientId);
      room.clients.delete(clientId);
      const s = c && c.socketId && io.sockets.sockets.get(c.socketId);
      if (s) { voiceLeave(s); s.leave(room.code); s.data.room = null; s.emit("kicked", { name }); }
    }
    // everyone left: their players' new numbers
    for (const [id, c] of room.clients) if (c.socketId) io.to(c.socketId).emit("seat", { players: mine(room, id) });
    io.to(room.code).emit("notice", `The host removed ${name} from the game`);
    if (g.phase === "lobby") broadcastLobby(room); else broadcastState(room);
    ack({ ok: true });
  });

  socket.on("leave", () => { voiceLeave(socket); dropClient(socket, true); });
  socket.on("disconnect", () => { voiceLeave(socket); dropClient(socket, false); });
});

function dropClient(socket, leaving) {
  const room = rooms.get(socket.data.room);
  if (!room) return;
  const clientId = socket.data.client;
  const c = room.clients.get(clientId);
  if (!c || c.socketId !== socket.id) return;  // an older socket after a rejoin
  c.connected = false;
  socket.leave(room.code);
  socket.data.room = null;
  const g = room.game;
  g.setConnected(clientId, false);
  const finish = () => {
    if (c.connected) return;
    if (g.phase === "lobby") {
      g.removeClient(clientId);
      room.clients.delete(clientId);
      if (room.host === clientId) room.host = [...room.clients.keys()][0] || null;
      broadcastLobby(room);
    }
  };
  if (g.phase === "lobby") {
    if (leaving) finish(); else c.dropTimer = setTimeout(finish, LOBBY_GRACE_MS);
  } else {
    if (leaving) {
      const t = room.tournament && TOURS.get(room.tournament);
      if (t && g.phase !== "round_done") {
        for (const p of g.players) if (p.client === clientId && p.entry) TOURS.update(t, p.entry, p.scores, "withdrew");
      }
      for (const p of g.players) if (p.client === clientId && !p.holed) g.pickUp(p.id);
    }
    broadcastState(room);
  }
  if ([...room.clients.values()].every(x => !x.connected)) room.emptySince = Date.now();
}

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) if (room.emptySince && now - room.emptySince > ROOM_IDLE_MS) {
    // an unfinished tournament round left alone: did not finish
    // an unfinished tournament round left alone: did not finish.  Any other round still in
    // progress stays saved on disk, to be read back when someone returns
    if (room.tournament && room.game.phase !== "round_done") { syncTournament(room, "dnf"); dropSave(code); }
    else if (room.game.phase === "round_done" || room.game.phase === "lobby") dropSave(code);
    rooms.delete(code);
  }
}, 60_000).unref();

server.listen(PORT, () => {
  console.log(`Just Tap It In listening on port ${PORT} (${COURSES.length} course${COURSES.length === 1 ? "" : "s"})`);
});
