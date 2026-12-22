// Moves Augusta National's back tees to the yardages of the 18Birdies hole maps (Masters tees):
// a mapped tee box on the hole's line at that distance if there is one (within 6 yds),
// otherwise a spot on the line (forward, or back along the first leg), with a 10 x 8 yd box laid
// there if it isn't already tee.  usage: node tools/augusta_tees.mjs courses/augusta_national.json
import fs from "node:fs";
import zlib from "node:zlib";
import { Course, TEE, RES, AZALEA } from "../shared/course.js";

// 18Birdies' Masters yardages, with 5, 11, 13 and 15 at their current lengths (lengthened 2019-2023)
const MASTERS = [455, 575, 350, 240, 495, 180, 450, 570, 460, 495, 520, 155, 545, 440, 550, 170, 440, 465];
const file = process.argv[2], dry = process.argv.includes("--dry");
const spec = JSON.parse(fs.readFileSync(file, "utf8"));
const course = await new Course(spec, { colors: false }).prepare();
const gcOf = h => (h.spec.green && h.spec.green.center) || h.pins[0];
const yardage = (h, tee) => {
  const pts = [tee, ...(h.route || []).filter(p => Math.hypot(p[0] - tee[0], p[1] - tee[1]) >= 60), gcOf(h)];
  let y = 0; for (let k = 1; k < pts.length; k++) y += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return y;
};
const line = h => [h.tee, ...(h.route || []), gcOf(h)];
function pointAlong(pts, d) {
  if (d < 0) {   // behind the tee, straight back along the first leg
    const [a, b] = pts, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [a[0] - (b[0] - a[0]) / L * -d, a[1] - (b[1] - a[1]) / L * -d];
  }
  for (let k = 1; k < pts.length; k++) {
    const L = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (d <= L) { const f = d / L; return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f]; }
    d -= L;
  }
  return pts.at(-1).slice();
}
function offLine(pts, p) {
  let best = Infinity;
  for (let k = 1; k < pts.length; k++) {
    const [a, b] = [pts[k - 1], pts[k]], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}
function teeCells(h) {   // centres of tee-box cells, in yards
  const out = [];
  for (let r = 0; r < h.rows; r++) for (let c = 0; c < h.cols; c++)
    if (h.terrain[r * h.cols + c] === TEE) out.push([(c + 0.5) / RES, (r + 0.5) / RES]);
  return out;
}
for (let i = 0; i < course.length; i++) {
  const h = course.hole(i), s = spec.holes[i], want = MASTERS[i], pts = line(h);
  const yB = yardage(h, h.tee), cur = s.yardage;
  let tee = h.tee.slice(), how = "unchanged";
  if (Math.abs(cur - want) > 3) {
    // a mapped tee box cell on the line at the wanted distance
    let best = null;
    for (const p of teeCells(h)) {
      if (offLine([pointAlong(pts, -40), ...pts], p) > 4) continue;
      const est = cur - (yB - yardage(h, p)), err = Math.abs(est - want);
      if (!best || err < best.err) best = { p, err };
    }
    if (best && best.err <= 2) { tee = best.p; how = "mapped tee box"; }
    else {
      tee = pointAlong(pts, cur - want);
      tee[1] = Math.max(tee[1], 8);
      if (h.terrainAt(...tee) === TEE) how = "on the tee strip";
      else {
        how = "new tee box";
        const yaw = Math.atan2(pts[1][0] - tee[0], pts[1][1] - tee[1]), fx = Math.sin(yaw), fy = Math.cos(yaw), z0 = h.heightAt(...tee);
        for (let r = 0; r < h.rows; r++) for (let c = 0; c < h.cols; c++) {
          const dx = (c + 0.5) / RES - tee[0], dy = (r + 0.5) / RES - tee[1], a = dx * fx + dy * fy, b = dx * fy - dy * fx;
          if (Math.abs(a) <= 5 && Math.abs(b) <= 4) { const k = r * h.cols + c; h.terrain[k] = TEE; h.height[k] = z0; }
        }
        const n0 = h.trees.length;
        h.trees = h.trees.filter(q => q[4] === AZALEA ? Math.hypot(q[0] - tee[0], q[1] - tee[1]) > 6 : Math.hypot(q[0] - tee[0], q[1] - tee[1]) > q[3] + 6);
        if (h.trees.length !== n0) { s.extra_trees = h.trees.map(q => q.slice(0, 5)); s.trees = { ...(s.trees || {}), random: false }; }
        let lo = Infinity, hi = -Infinity; for (const v of h.height) { if (v < lo) lo = v; if (v > hi) hi = v; }
        lo = Math.floor(lo * 1000) / 1000; hi = Math.max(lo + 0.01, Math.ceil(hi * 1000) / 1000);
        const u = Buffer.alloc(h.rows * h.cols * 2);
        for (let r = 0; r < h.rows; r++) { let prev = 0; for (let c = 0; c < h.cols; c++) {
          const k = r * h.cols + c, q = Math.round((h.height[k] - lo) / (hi - lo) * 65535); u.writeUInt16LE((q - prev) & 0xffff, 2 * k); prev = q; } }
        s.height_u16_z = zlib.deflateSync(u, { level: 9 }).toString("base64");
        s.terrain_u8_z = zlib.deflateSync(Buffer.from(h.terrain), { level: 9 }).toString("base64");
        s.height_delta = true; s.height_range = [lo, hi];
      }
    }
  }
  tee = tee.map(v => Math.round(v * 10) / 10);
  const plays = Math.round(cur - (yB - yardage(h, tee)));
  s.tee = tee.slice(); s.yardage = want;
  s.tees = { ...(s.tees || {}), back: tee.slice() };
  const regY = s.yardages ? s.yardages.regular : want;
  s.yardages = { back: want, regular: regY >= want - 10 ? want : regY };
  if (regY >= want - 10) s.tees.regular = tee.slice();
  console.log(`${String(i + 1).padStart(2)}: was ${cur}, Masters ${want} -> ${how}, plays ${plays}`);
}
console.log("total", MASTERS.reduce((a, b) => a + b));
if (!dry) fs.writeFileSync(file, JSON.stringify(spec));
