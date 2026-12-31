// The ideal drive: where the default aim on a tee shot points.  Tries a fan of drives with
// the game's own ball physics (wind included) and keeps the one that finishes in the
// widest part of the fairway as close to the pin as it can, with room for a slightly
// mishit shot.  Water, the woods, bunkers and trees are avoided.  Returns
// { yaw, power, end, dist } or null.
import { ROUGH, FAIRWAY, GREEN, FRINGE, SAND, STRAW, CART, HEATHER } from "./course.js";
import { simulateShot } from "./physics.js";

const LIE_SCORE = { [FAIRWAY]: 100, [GREEN]: 110, [FRINGE]: 105, [ROUGH]: 45, [STRAW]: 25, [SAND]: 5, [CART]: 40, [HEATHER]: 10 };

// how far from the landing spot the fairway (or green) carries on, in yards, up to 12
function margin(hole, x, y) {
  const ok = (t) => t === FAIRWAY || t === GREEN || t === FRINGE;
  for (let r = 1.5; r <= 12; r += 1.5)
    for (let k = 0; k < 12; k++) {
      const a = k * Math.PI / 6, t = hole.terrainAt(x + Math.cos(a) * r, y + Math.sin(a) * r);
      if (!ok(t)) return r - 1.5;
    }
  return 12;
}

// how far a point is from the hole's own line (tee -> corners -> green), so drives stay on this
// hole and don't go looking for a neighbouring hole's fairway
function offLine(hole, start, p) {
  const gc = (hole.spec && hole.spec.green && hole.spec.green.center) || hole.pin;
  const pts = [start, ...(hole.route || []).filter(q => Math.hypot(q[0] - start[0], q[1] - start[1]) >= 60), gc];
  let best = Infinity;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}

function score(hole, start, yaw, club, power, wind, seed, boost = 1) {
  const r = simulateShot(hole, start, yaw, club, power * boost, 0, wind, seed, 0);
  if (r.penalty || r.outcome === "water" || r.outcome === "woods") return { s: -1000, r };
  if (r.outcome === "holed") return { s: 1000, r };
  const e = r.end, t = hole.terrainAt(e[0], e[1]);
  const dPin = Math.hypot(hole.pin[0] - e[0], hole.pin[1] - e[1]);
  let s = (LIE_SCORE[t] ?? 0) - dPin * 0.35 - (r.hitTree ? 80 : 0);
  if (t === FAIRWAY || t === GREEN || t === FRINGE) s += margin(hole, e[0], e[1]) * 3;
  const off = offLine(hole, start, e);
  if (off > 28) s -= 150 + (off - 28) * 4;                     // that's another hole
  return { s, r };
}

// boost: extra power the club gets (the Double Devastator); the plan's power is the swing's
export function planDrive(hole, start, club, wind = [0, 0], baseYaw = null, boost = 1) {
  const [bx, by] = start, [px, py] = hole.pin;
  if (baseYaw === null) baseYaw = Math.atan2(px - bx, py - by);
  const D = Math.PI / 180, cands = [];
  for (let dy = -30; dy <= 30; dy += 2.5)
    for (const pw of [1, 0.92, 0.84]) {
      const yaw = baseYaw + dy * D, { s, r } = score(hole, start, yaw, club, pw, wind, 0, boost);
      cands.push({ yaw, pw, s: s + (pw === 1 ? 4 : 0) - Math.abs(dy) * 0.05, end: r.end });
    }
  cands.sort((a, b) => b.s - a.s);
  // the best few again, as a golfer really hits them: a couple of degrees either way and other tree luck
  let best = null;
  for (const c of cands.slice(0, 12)) {
    if (c.s <= -1000) break;
    let tot = 0;
    const tries = [[0, 1], [-1.5, 2], [1.5, 3], [-3, 4], [3, 5]];
    for (const [dy, seed] of tries) tot += score(hole, start, c.yaw + dy * D, club, c.pw, wind, seed, boost).s;
    const robust = (c.s + tot) / (tries.length + 1);
    if (!best || robust > best.robust) best = { ...c, robust };
  }
  if (!best || !best.end) return null;
  return { yaw: best.yaw, power: best.pw, end: best.end, dist: Math.hypot(best.end[0] - bx, best.end[1] - by) };
}
