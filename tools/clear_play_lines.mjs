// Removes trees that spoil play on a course file, in place:
//  - trees (not azalea bushes) standing on fairway, green, fringe, tee box, bunker or water
//  - trees a good, straight shot runs into: on par 3s anywhere on the way to each pin (and
//    the green's centre); on par 4s and 5s while the drive is still in the first 60% of
//    its carry, aimed down the hole's line, plus or minus a couple of degrees
//  - trees whose trunk stands just in front of the tee, in the golfer's view
//  - aim corners closer than 150 yds to the tee, and any on par 3s (they point drives the wrong way)
// Holes that grow random trees get their trees written out in full (none grown) so the
// removals stick.
// usage: node tools/clear_play_lines.mjs courses/bowden.json [--dry]
import fs from "node:fs";
import { Course, useTees, FAIRWAY, GREEN, FRINGE, TEE, SAND, WATER, AZALEA, PINE, PLANT_NAMES } from "../shared/course.js";
import { simulateShot, suggestClub, DRIVER, CLUBS } from "../shared/physics.js";
import { planDrive } from "../shared/drive_plan.js";

const file = process.argv[2], dry = process.argv.includes("--dry");
const spec = JSON.parse(fs.readFileSync(file, "utf8"));
const course = await new Course(spec, { colors: false }).prepare();
const SURFACES = new Set([FAIRWAY, GREEN, FRINGE, TEE, SAND, WATER]);
const MIN_CORNER = 150;   // yds from the tee
let removedAll = 0;

// the ball's flight with no trees in the way
function flight(h, start, yaw, club, power) {
  const keep = h.trees; h.trees = []; h.indexTrees();
  const r = simulateShot(h, start.slice(), yaw, club, power, 0, [0, 0], 1, 0);
  h.trees = keep; h.indexTrees();
  const path = r.path;
  let land = path.length - 1;
  for (let i = 6; i < path.length; i++) if (path[i][2] - h.heightAt(path[i][0], path[i][1]) < 0.05) { land = i; break; }
  return path.slice(0, land + 1);
}
// would this tree catch the ball anywhere along (part of) the path?  same test as the physics
function blocks(h, t, path) {
  const [tx, ty, th, rad, kind] = t;
  const gz = h.heightAt(tx, ty), lo = gz + (kind === PINE ? th * 0.45 : kind === AZALEA ? 0 : kind === 4 ? th * 0.05 : th * 0.25), hi = gz + th;
  for (const [x, y, z] of path) if (Math.hypot(x - tx, y - ty) < rad * 0.85 + 0.6 && z > lo - 0.5 && z < hi) return true;
  return false;
}

let cornersAll = 0;
for (let i = 0; i < course.length; i++) {
  const h = course.hole(i), s = spec.holes[i];
  const gc = (h.spec.green && h.spec.green.center) || h.pins[0];
  // aim corners near the tee (bends in the mapped hole line, not doglegs) and on par 3s point
  // the drive the wrong way: drop them (the stored yardage stays as measured)
  if (h.route && h.route.length) {
    const kept = h.par === 3 ? [] : h.route.filter(p => Math.hypot(p[0] - h.tee[0], p[1] - h.tee[1]) >= MIN_CORNER);
    if (kept.length !== h.route.length) {
      console.log(`hole ${i + 1} (par ${h.par}): dropping ${h.route.length - kept.length} aim corner(s) ` +
        h.route.filter(p => !kept.includes(p)).map(p => `${Math.round(Math.hypot(p[0] - h.tee[0], p[1] - h.tee[1]))} yds out`).join(", "));
      cornersAll += h.route.length - kept.length;
      h.route = kept; s.route = kept.map(p => p.slice());
    }
  }
  const why = new Map();
  for (const teeSet of s.tees ? ["back", "regular"] : ["back"]) {
  useTees(h, teeSet);
  h.trees.forEach((t, k) => {
    if (t[4] !== AZALEA && SURFACES.has(h.terrainAt(t[0], t[1]))) why.set(k, "on the " + ["", "fairway", "green", "bunker", "water", "tee", "fringe"][h.terrainAt(t[0], t[1])]);
  });
  // shots that must be clear
  const shots = [];
  if (h.par === 3) {
    for (const p of [...h.pins, gc]) {
      const d = Math.hypot(p[0] - h.tee[0], p[1] - h.tee[1]), club = suggestClub(d, TEE);
      const carry = CLUBS[club][1], power = Math.min(1, Math.max(0.6, d / carry));
      for (const dy of [-1.5, 0, 1.5]) shots.push({ yaw: Math.atan2(p[0] - h.tee[0], p[1] - h.tee[1]) + dy * Math.PI / 180, club, power, part: 1 });
    }
  } else if (teeSet === "back") {
    const tgt = h.route && h.route.length ? h.route[0] : gc;
    for (const dy of [-2, 0, 2]) shots.push({ yaw: Math.atan2(tgt[0] - h.tee[0], tgt[1] - h.tee[1]) + dy * Math.PI / 180, club: DRIVER, power: 1, part: 0.6 });
  } else {
    // forward tees: the drive the game aims for you (the ideal landing spot), give or take a little
    h.pin = h.pins[0]; h.greenMu = 0.055; h.greenGive = 1;
    const corner = (h.route || []).find(p => Math.hypot(p[0] - h.tee[0], p[1] - h.tee[1]) >= MIN_CORNER), tgt = corner || gc;
    const plan = planDrive(h, h.tee, DRIVER, [0, 0], Math.atan2(tgt[0] - h.tee[0], tgt[1] - h.tee[1]));
    if (plan) for (const dy of [-2, 0, 2]) shots.push({ yaw: plan.yaw + dy * Math.PI / 180, club: DRIVER, power: plan.power, part: 0.6 });
  }
  for (const sh of shots) {
    const path = flight(h, h.tee, sh.yaw, sh.club, sh.power);
    const carry = Math.hypot(path.at(-1)[0] - h.tee[0], path.at(-1)[1] - h.tee[1]);
    const early = path.filter(q => Math.hypot(q[0] - h.tee[0], q[1] - h.tee[1]) <= carry * sh.part);
    h.trees.forEach((t, k) => { if (!why.has(k) && t[4] !== AZALEA && blocks(h, t, early)) why.set(k, `in the way of the tee shot (${CLUBS[sh.club][0]})`); });
  }
  // trunks right in front of the tee fill the golfer's view (looking at the drive's aim, or at any pin on a par 3)
  const corner = h.par > 3 && (h.route || []).find(p => Math.hypot(p[0] - h.tee[0], p[1] - h.tee[1]) >= MIN_CORNER);
  const looks = h.par > 3 ? [corner || gc] : [...h.pins, gc];
  for (const lk of looks) {
    const yaw0 = Math.atan2(lk[0] - h.tee[0], lk[1] - h.tee[1]), fx = Math.sin(yaw0), fy = Math.cos(yaw0);
    h.trees.forEach((t, k) => {
      if (why.has(k) || t[4] === AZALEA) return;
      const dx = t[0] - h.tee[0], dy = t[1] - h.tee[1], along = dx * fx + dy * fy, off = Math.abs(dx * fy - dy * fx);
      if (along > 0 && along < 25 && off < t[3] * 0.6 + 1.5) why.set(k, "trunk right in front of the tee");
    });
  }
  }
  useTees(h, "back");
  if (!why.size) continue;
  console.log(`hole ${i + 1} (par ${h.par}): removing ${why.size}`);
  for (const [k, w] of why) { const t = h.trees[k]; console.log(`   (${(+t[0]).toFixed(1)}, ${(+t[1]).toFixed(1)}) ${(PLANT_NAMES[t[4]] || "tree").toLowerCase()}: ${w}`); }
  removedAll += why.size;
  const keep = h.trees.filter((_, k) => !why.has(k)).map(t => [Math.round(t[0] * 10) / 10, Math.round(t[1] * 10) / 10, Math.round(t[2] * 10) / 10, Math.round(t[3] * 10) / 10, t[4]]);
  s.extra_trees = keep;
  s.trees = { ...(s.trees || {}), random: false };
}
console.log(`${spec.name}: ${removedAll} tree(s) and ${cornersAll} aim corner(s) ${dry ? "would be " : ""}removed`);
if (!dry && (removedAll || cornersAll)) fs.writeFileSync(file, JSON.stringify(spec));
