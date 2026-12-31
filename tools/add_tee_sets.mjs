// Adds a course's named tee sets (Black, Blue, White, Green, Red...) from its scorecard, in
// tools/data/tee_sets.json.  The first set is the course's own tee: "place" moves the hole's tee
// to the scorecard yardage (back along the first leg when it's longer; the hole's grid must
// reach), "keep" leaves it where it is.  Each other set goes forward of it by the scorecard's
// difference: onto a mapped tee box in line with the hole when one is within 8 yds of that,
// otherwise on the hole's line, with a small levelled tee box laid there (never on a green,
// bunker or water) and the trees on it cleared.  Writes hole.tees / hole.yardages for every
// set (plus back, and regular = White where there is one) and spec.tee_sets in order.
// usage: node tools/add_tee_sets.mjs courses/woodland.json woodland [--dry]
import fs from "node:fs";
import zlib from "node:zlib";
import { Course, TEE, RES, AZALEA, GREEN, WATER, SAND, FRINGE, CART } from "../shared/course.js";

const [file, key] = process.argv.slice(2), dry = process.argv.includes("--dry");
const card = JSON.parse(fs.readFileSync(new URL("./data/tee_sets.json", import.meta.url)))[key];
const spec = JSON.parse(fs.readFileSync(file, "utf8"));
const course = await new Course(spec, { colors: false }).prepare();
const BAD = new Set([GREEN, WATER, SAND, FRINGE, CART]);
const gcOf = h => (h.spec.green && h.spec.green.center) || h.pins[0];
const yardage = (h, tee) => {
  const pts = [tee, ...(h.route || []).filter(p => Math.hypot(p[0] - tee[0], p[1] - tee[1]) >= 60), gcOf(h)];
  let y = 0; for (let k = 1; k < pts.length; k++) y += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return y;
};
function pointAlong(pts, d) {
  if (d < 0) { const [a, b] = pts, L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [a[0] + (b[0] - a[0]) / L * d, a[1] + (b[1] - a[1]) / L * d]; }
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
function teeBoxes(h) {   // centres of the mapped tee boxes (connected TEE areas of 6 sq yd or more)
  const { rows, cols, terrain } = h, seen = new Uint8Array(rows * cols), out = [];
  for (let s = 0; s < rows * cols; s++) {
    if (terrain[s] !== TEE || seen[s]) continue;
    const st = [s]; seen[s] = 1; const cells = [];
    while (st.length) {
      const q = st.pop(), r = Math.floor(q / cols), c = q % cols; cells.push(q);
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc; if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
        const k = rr * cols + cc; if (!seen[k] && terrain[k] === TEE) { seen[k] = 1; st.push(k); }
      }
    }
    if (cells.length / (RES * RES) < 6) continue;
    let sx = 0, sy = 0; for (const q of cells) { sx += q % cols; sy += Math.floor(q / cols); }
    let x = (sx / cells.length + 0.5) / RES, y = (sy / cells.length + 0.5) / RES;
    if (h.terrainAt(x, y) !== TEE) { const q = cells[Math.floor(cells.length / 2)]; x = (q % cols + 0.5) / RES; y = (Math.floor(q / cols) + 0.5) / RES; }
    out.push([x, y]);
  }
  return out;
}
function layBox(h, t, toward, big) {   // a levelled tee box facing along the hole, trees on it cleared
  const yaw = Math.atan2(toward[0] - t[0], toward[1] - t[1]), fx = Math.sin(yaw), fy = Math.cos(yaw), z0 = h.heightAt(...t);
  const [A, Bw] = big ? [5, 4] : [4, 3];
  for (let r = 0; r < h.rows; r++) for (let c = 0; c < h.cols; c++) {
    const dx = (c + 0.5) / RES - t[0], dy = (r + 0.5) / RES - t[1], a = dx * fx + dy * fy, b = dx * fy - dy * fx;
    if (Math.abs(a) <= A && Math.abs(b) <= Bw) { const k = r * h.cols + c; if (!BAD.has(h.terrain[k]) || h.terrain[k] === CART) { h.terrain[k] = TEE; h.height[k] = z0; } }
  }
  h.trees = h.trees.filter(q => q[4] === AZALEA ? Math.hypot(q[0] - t[0], q[1] - t[1]) > A + 1 : Math.hypot(q[0] - t[0], q[1] - t[1]) > q[3] * 0.7 + A + 1);
}
const r1 = (p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
const report = [], ids = card.sets.map(s => s[0]);
for (let i = 0; i < course.length; i++) {
  const h = course.hole(i), s = spec.holes[i], backY0 = s.yardage, nTrees = h.trees.length;
  let changedGrid = false;
  const tees = {}, yards = {}, notes = [];
  // the first set: the course's own tee
  const [fid, , fy] = card.sets[0];
  let base = h.tee.slice(), baseY = backY0;
  const at = (card.firstAt || {})[String(i + 1)];
  if (Array.isArray(at)) {   // a spot picked from the aerial photo: played at its own measured length
    const pts = [h.tee, ...(h.route || []), gcOf(h)];
    if (h.terrainAt(...at) !== TEE) { layBox(h, at, pts[1], true); changedGrid = true; }
    base = r1(at); baseY = yardage(h, base) - yardage(h, h.tee) + backY0; s.tee = base.slice(); h.tee = base.slice();
    notes.push(`${fid} from the photo`);
  } else if (at !== "keep" && card.first === "place" && Math.abs(fy[i] - backY0) > 2) {
    const pts = [h.tee, ...(h.route || []), gcOf(h)];
    let p = pointAlong(pts, backY0 - fy[i]);
    if (!h.inside(p[0], p[1]) || p[1] < 4) { notes.push(`${fid} would be off the grid`); }
    else {
      if (h.terrainAt(...p) !== TEE) { layBox(h, p, pts[1], true); changedGrid = true; }
      base = r1(p); baseY = fy[i]; s.tee = base.slice(); h.tee = base.slice();
    }
  }
  tees[fid] = base; yards[fid] = Math.round(baseY);
  const linePts = [base, ...(h.route || []), gcOf(h)];
  const yB = yardage(h, base), boxes = teeBoxes(h);
  let prev = { tee: base, est: yards[fid] };
  for (const [id, , ys] of card.sets.slice(1)) {
    const target = Math.min(ys[i], prev.est), delta = Math.max(0, yards[fid] - target);   // the scorecard yardage, never behind the set before
    let pick = null;
    if (Math.abs(prev.est - target) <= 3) pick = { tee: prev.tee, est: prev.est, how: "same box" };
    if (!pick) for (const b of boxes) {
      if (offLine(linePts, b) > 10) continue;
      const est = yards[fid] - (yB - yardage(h, b));
      if (est > prev.est + 1) continue;
      const err = Math.abs(est - target);
      if (err <= 5 && (!pick || err < pick.err)) pick = { tee: r1(b), est, err, how: "mapped box" };
    }
    if (!pick) {
      // never on a green, bunker or water: the nearest dry spot on the line, up to 30 yds either way
      let d = delta, p = pointAlong(linePts, d);
      for (let k = 1; BAD.has(h.terrainAt(...p)) && k <= 60; k++) {
        const dd = delta + (k % 2 ? 1 : -1) * Math.ceil(k / 2), q = pointAlong(linePts, dd);
        if (dd >= 0 && h.inside(...q) && !BAD.has(h.terrainAt(...q))) { d = dd; p = q; break; }
      }
      const est = yards[fid] - d;           // d yds along the hole's line from the first set's tee
      if (h.terrainAt(...p) !== TEE) { layBox(h, p, pointAlong(linePts, d + 20), false); changedGrid = true; }
      pick = { tee: r1(p), est, how: d > delta ? "new box (moved forward off a hazard)" : "new box" };
    }
    tees[id] = pick.tee; yards[id] = Math.round(pick.est);
    if (Math.abs(pick.est - target) > 3) notes.push(`${id} ${Math.round(pick.est)} vs ${target}`);
    prev = { tee: pick.tee, est: pick.est };
  }
  if (h.trees.length !== nTrees) { s.extra_trees = h.trees.map(q => q.slice(0, 5)); s.trees = { ...(s.trees || {}), random: false }; }
  if (changedGrid) {
    let lo = Infinity, hi = -Infinity; for (const v of h.height) { if (v < lo) lo = v; if (v > hi) hi = v; }
    lo = Math.floor(lo * 1000) / 1000; hi = Math.max(lo + 0.01, Math.ceil(hi * 1000) / 1000);
    const u = Buffer.alloc(h.rows * h.cols * 2);
    for (let r = 0; r < h.rows; r++) { let pv = 0; for (let c = 0; c < h.cols; c++) {
      const k = r * h.cols + c, q = Math.round((h.height[k] - lo) / (hi - lo) * 65535); u.writeUInt16LE((q - pv) & 0xffff, 2 * k); pv = q; } }
    s.height_u16_z = zlib.deflateSync(u, { level: 9 }).toString("base64");
    s.terrain_u8_z = zlib.deflateSync(Buffer.from(h.terrain), { level: 9 }).toString("base64");
    s.height_delta = true; s.height_range = [lo, hi];
  }
  s.yardage = yards[fid];
  s.tees = { back: s.tee.slice(), ...tees }; s.yardages = { back: yards[fid], ...yards };
  if (tees.white) { s.tees.regular = tees.white; s.yardages.regular = yards.white; }
  report.push(`  ${String(i + 1).padStart(2)} par ${h.par}: ` + ids.map(id => `${id} ${yards[id]}/${card.sets.find(x => x[0] === id)[2][i]}`).join("  ") + (notes.length ? "   [" + notes.join("; ") + "]" : ""));
}
spec.tee_sets = Object.fromEntries(card.sets.map(([id, name]) => [id, name]));
console.log(`${spec.name}: ${card.source}`);
for (const [id, name, ys] of card.sets) console.log(`  ${name}: card ${ys.reduce((a, b) => a + b)}, plays ${spec.holes.reduce((a, h) => a + h.yardages[id], 0)}`);
console.log(report.join("\n"));
if (!dry) fs.writeFileSync(file, JSON.stringify(spec));
