// Adds the regular men's tees to a course: for each hole, the mapped tee box (TEE terrain)
// in line with the hole whose yardage is closest to the scorecard's.  Where no mapped box is
// close enough, a tee box is laid down on the hole's line at the scorecard distance
// (levelled, with any trees on it cleared).  Writes hole.tees = { back: [x,y], regular: [x,y] }
// and hole.yardages = { back, regular }.
// usage: node tools/add_tees.mjs courses/bowden.json bowden [--dry]
import fs from "node:fs";
import zlib from "node:zlib";
import { Course, TEE, RES, AZALEA } from "../shared/course.js";

const [file, key] = process.argv.slice(2), dry = process.argv.includes("--dry");
const table = JSON.parse(fs.readFileSync(new URL("./data/regular_tees.json", import.meta.url)))[key];
const spec = JSON.parse(fs.readFileSync(file, "utf8"));
const course = await new Course(spec, { colors: false }).prepare();
const TOL = 18;   // yds: a mapped tee box this close to the scorecard yardage is used as is

const yardage = (h, tee) => {
  const gc = (h.spec.green && h.spec.green.center) || h.pins[0];
  const pts = [tee, ...(h.route || []).filter(p => Math.hypot(p[0] - tee[0], p[1] - tee[1]) >= 60), gc];
  let y = 0; for (let k = 1; k < pts.length; k++) y += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return y;
};
// the hole's line from the back tee: tee -> corners -> green
function line(h) {
  const gc = (h.spec.green && h.spec.green.center) || h.pins[0];
  return [h.tee, ...(h.route || []), gc];
}
function pointAlong(pts, d) {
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
function teeBoxes(h) {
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
    if (cells.length / (RES * RES) < 15) continue;
    let sx = 0, sy = 0; for (const q of cells) { sx += q % cols; sy += Math.floor(q / cols); }
    let x = (sx / cells.length + 0.5) / RES, y = (sy / cells.length + 0.5) / RES;
    // the spot in the box nearest its centre that is on the box
    if (h.terrainAt(x, y) !== TEE) { const q = cells[Math.floor(cells.length / 2)]; x = (q % cols + 0.5) / RES; y = (Math.floor(q / cols) + 0.5) / RES; }
    out.push({ x, y, cells });
  }
  return out;
}

const report = [];
let laid = 0;
for (let i = 0; i < course.length; i++) {
  const h = course.hole(i), s = spec.holes[i], want = table.yards[i];
  const backY = s.yardage, pts = line(h);
  let pick = null;
  if (want >= backY - 10) pick = { tee: h.tee.slice(), est: backY, how: "same as the back tee" };
  else {
    for (const b of teeBoxes(h)) {
      const p = [b.x, b.y];
      if (Math.hypot(p[0] - h.tee[0], p[1] - h.tee[1]) < 4) continue;                    // the back tee's own box
      if (offLine(pts, p) > 22) continue;                                                // another hole's tee
      // must be forward of the back tee along this hole
      const yB = yardage(h, h.tee), yP = yardage(h, p);
      if (yP >= yB - 3) continue;
      const est = backY - (yB - yP);                                                     // in scorecard yards
      const err = Math.abs(est - want);
      if (!pick || err < pick.err) pick = { tee: p, est, err, how: "mapped tee box" };
    }
    if (!pick || pick.err > TOL) {
      // a spot on the line the scorecard distance from the green: on the tee strip if it
      // reaches that far, otherwise a new tee box laid there
      const along = backY - want, p = pointAlong(pts, along);
      if (h.terrainAt(...p) === TEE) pick = { tee: p, est: want, err: 0, how: "further up the same tee strip" };
      else pick = { tee: p, est: want, err: 0, how: `new tee box on the hole's line (was ${["rough", "fairway", "green", "bunker", "water", "tee", "fringe", "pine straw"][h.terrainAt(...p)]})`, lay: true };
    }
  }
  const t = [Math.round(pick.tee[0] * 10) / 10, Math.round(pick.tee[1] * 10) / 10];
  if (pick.lay) {
    // a 10 x 8 yd box, levelled to the ground at its centre, trees cleared
    const yaw = Math.atan2(pts[1][0] - t[0], pts[1][1] - t[1]), fx = Math.sin(yaw), fy = Math.cos(yaw), z0 = h.heightAt(...t);
    for (let r = 0; r < h.rows; r++) for (let c = 0; c < h.cols; c++) {
      const dx = (c + 0.5) / RES - t[0], dy = (r + 0.5) / RES - t[1], a = dx * fx + dy * fy, b = dx * fy - dy * fx;
      if (Math.abs(a) <= 5 && Math.abs(b) <= 4) { const k = r * h.cols + c; h.terrain[k] = TEE; h.height[k] = z0; }
    }
    const nTrees = h.trees.length;
    h.trees = h.trees.filter(q => q[4] === AZALEA ? Math.hypot(q[0] - t[0], q[1] - t[1]) > 6 : Math.hypot(q[0] - t[0], q[1] - t[1]) > q[3] + 6);
    if (h.trees.length !== nTrees) { s.extra_trees = h.trees.map(q => q.slice(0, 5)); s.trees = { ...(s.trees || {}), random: false }; }
    // write the grids back in the importer's encoding
    let lo = Infinity, hi = -Infinity; for (const v of h.height) { if (v < lo) lo = v; if (v > hi) hi = v; }
    lo = Math.floor(lo * 1000) / 1000; hi = Math.max(lo + 0.01, Math.ceil(hi * 1000) / 1000);
    const u = Buffer.alloc(h.rows * h.cols * 2);
    for (let r = 0; r < h.rows; r++) { let prev = 0; for (let c = 0; c < h.cols; c++) {
      const k = r * h.cols + c, q = Math.round((h.height[k] - lo) / (hi - lo) * 65535); u.writeUInt16LE((q - prev) & 0xffff, 2 * k); prev = q; } }
    s.height_u16_z = zlib.deflateSync(u, { level: 9 }).toString("base64");
    s.terrain_u8_z = zlib.deflateSync(Buffer.from(h.terrain), { level: 9 }).toString("base64");
    s.height_delta = true; s.height_range = [lo, hi];
    laid++;
  }
  s.tees = { back: s.tee.slice(), regular: t };
  s.yardages = { back: backY, regular: Math.round(pick.est) };
  report.push(`  ${String(i + 1).padStart(2)} par ${h.par}: back ${backY}, scorecard ${want} -> ${pick.how}, plays ${Math.round(pick.est)}`);
}
spec.tee_sets = { back: "Back", regular: table.name };
console.log(`${spec.name}: regular tees from the ${table.name} scorecard (${table.yards.reduce((a, b) => a + b)} yds); plays ${spec.holes.reduce((a, h) => a + h.yardages.regular, 0)} yds, ${laid} new tee box(es)`);
console.log(report.join("\n"));
if (!dry) fs.writeFileSync(file, JSON.stringify(spec));
