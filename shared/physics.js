// Ball flight, bounce and roll (yards, seconds).  Runs on the server, which
// is the single source of truth for every shot; the browser only uses the
// club table to suggest clubs.

import { ROUGH, FAIRWAY, GREEN, SAND, WATER, TEE, FRINGE, STRAW, makeRng } from "./course.js";

export const G = 10.73;
const KD = 0.0043, KL = 0.0021, KS = 0.0016, DT = 1 / 90;
export const CUP_R = 0.059;
export const MPH = 0.4889;

// name, carry (yd), launch (deg), spin/lift factor
// The Devastator is a bonus driver, unlocked for one hole by a birdie or better.
export const CLUBS = [
  ["Devastator", 300, 10.5, 0.9],
  ["Driver", 250, 11.0, 0.95], ["3 Wood", 228, 12.5, 1.05], ["5 Wood", 212, 14.0, 1.10],
  ["3 Iron", 198, 15.5, 1.15], ["4 Iron", 188, 17.0, 1.20], ["5 Iron", 178, 19.0, 1.26],
  ["6 Iron", 167, 21.0, 1.32], ["7 Iron", 156, 24.0, 1.40], ["8 Iron", 145, 27.5, 1.48],
  ["9 Iron", 133, 31.0, 1.56], ["P Wedge", 120, 35.0, 1.64], ["S Wedge", 95, 42.0, 1.72],
  ["L Wedge", 75, 48.0, 1.78],
  // three putters: a full stroke rolls 7, 15 or 30 yards (21, 45 or 90 ft) on a flat green
  ["Short putter", 7, 0, 0], ["Mid putter", 15, 0, 0], ["Long putter", 30, 0, 0],
];
export const FIRST_PUTTER = CLUBS.length - 3;
export const PUTTER = CLUBS.length - 1;            // the long putter
export const isPutter = (c) => c >= FIRST_PUTTER;
// the shortest putter that still reaches comfortably
// Putters are rated on a medium (stimp 10) green; hole.greenMu holds the speed in play.
export const BASE_GREEN_MU = 0.055;
export const greenMu = (hole) => (hole && hole.greenMu) || BASE_GREEN_MU;
export const putterReach = (club, hole) => CLUBS[club][1] * BASE_GREEN_MU / greenMu(hole);
export function suggestPutter(dist, hole = null) {
  for (let i = FIRST_PUTTER; i < CLUBS.length; i++) if (putterReach(i, hole) * 0.85 >= dist) return i;
  return PUTTER;
}
export const DEVASTATOR = 0, DRIVER = 1;

// terrain -> [restitution, tangential keep, rolling friction, lie distance multiplier]
export const SURFACE = {
  [TEE]: [0.34, 0.55, 0.17, 1.00], [FAIRWAY]: [0.32, 0.55, 0.17, 1.00], [FRINGE]: [0.26, 0.48, 0.09, 0.97],
  [GREEN]: [0.22, 0.50, 0.055, 1.00], [ROUGH]: [0.18, 0.40, 0.32, 0.86], [STRAW]: [0.20, 0.45, 0.36, 0.80],
  [SAND]: [0.04, 0.10, 0.90, 0.68],
};
const surf = (t) => SURFACE[t] || SURFACE[ROUGH];

function fly(v0, launchDeg, spin, aim = [0, 1], side = 0, wind = [0, 0], z0 = 0, ground = null, record = false) {
  const la = launchDeg * Math.PI / 180;
  const [ax, ay] = aim;
  let vx = v0 * Math.cos(la) * ax, vy = v0 * Math.cos(la) * ay, vz = v0 * Math.sin(la);
  let x = 0, y = 0, z = z0, t = 0;
  const pts = record ? [[x, y, z]] : null;
  const [wx, wy] = wind;
  while (t < 14) {
    const rvx = vx - wx, rvy = vy - wy, rvz = vz;
    const sp = Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz) + 1e-9;
    const s = spin * Math.exp(-t / 7);
    let axx = -KD * sp * rvx, ayy = -KD * sp * rvy, azz = -KD * sp * rvz - G;
    const hv = Math.sqrt(rvx * rvx + rvy * rvy) + 1e-9;
    const lx = -rvz * rvx / hv / sp, ly = -rvz * rvy / hv / sp, lz = hv / sp;
    axx += KL * s * sp * sp * lx; ayy += KL * s * sp * sp * ly; azz += KL * s * sp * sp * lz;
    if (side) {
      const px = rvy / hv, py = -rvx / hv, d = Math.exp(-t / 9);
      axx += KS * side * sp * sp * px * d; ayy += KS * side * sp * sp * py * d;
    }
    vx += axx * DT; vy += ayy * DT; vz += azz * DT;
    x += vx * DT; y += vy * DT; z += vz * DT; t += DT;
    if (record) pts.push([x, y, z]);
    const gz = ground ? ground(x, y) : 0;
    if (vz < 0 && z <= gz) {
      if (record) pts[pts.length - 1] = [x, y, gz];
      return { pts, vel: [vx, vy, vz], end: [x, y, gz], t };
    }
  }
  return { pts, vel: [vx, vy, vz], end: [x, y, z], t };
}

// Calibrate each club so power fraction maps linearly to carry distance.
let TABLE = null;
export function clubTable() {
  if (TABLE) return TABLE;
  TABLE = CLUBS.map(([name, carry, launch, spin]) => {
    if (name.endsWith("putter")) return null;
    const speeds = [], carries = [];
    let best = 0;
    for (let k = 0; k < 110; k++) {
      const v = 8 + (170 - 8) * k / 109;  // covers 120% swings with the Devastator
      const { end } = fly(v, launch, spin);
      best = Math.max(best, Math.hypot(end[0], end[1]));
      speeds.push(v); carries.push(best);
    }
    return { speeds, carries, carry };
  });
  return TABLE;
}

function interp(x, xs, ys) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) {
      const t = (x - xs[i - 1]) / ((xs[i] - xs[i - 1]) || 1e-9);
      return ys[i - 1] + t * (ys[i] - ys[i - 1]);
    }
  }
  return ys[ys.length - 1];
}

function speedFor(club, power) {
  const { speeds, carries, carry } = clubTable()[club];
  return interp(carry * power, carries, speeds);
}

export function suggestClub(dist, lie, hasDevastator = false, hole = null) {
  if (lie === GREEN) return suggestPutter(dist, hole);
  const mult = surf(lie)[3];
  let best = null;
  for (let i = 0; i < FIRST_PUTTER; i++) {
    if ((i === DRIVER || i === DEVASTATOR) && lie !== TEE) continue;
    if (i === DEVASTATOR && !hasDevastator) continue;
    if (best === null || CLUBS[i][1] * mult * 1.04 >= dist) best = i;
  }
  return best;
}

// ------------------------------------------------------------ full shot

export function simulateShot(hole, start, yaw, club, power, accuracy, wind, seed = 0) {
  const rng = makeRng(seed);
  const res = { path: [], end: null, outcome: "ok", penalty: 0, carry: 0, total: 0, lie: null, hitTree: false };
  const [sx, sy] = start;
  let lie = hole.terrainAt(sx, sy);
  if (lie === null) lie = ROUGH;
  const gz0 = hole.heightAt(sx, sy);
  const ax = Math.sin(yaw), ay = Math.cos(yaw);
  if (isPutter(club)) return putt(hole, start, yaw, power, accuracy, res, club);

  let [name, , launch, spin] = CLUBS[club];
  let mult = surf(lie)[3];
  if (lie === SAND && (name === "S Wedge" || name === "L Wedge")) mult = 0.85;
  const jitter = { [ROUGH]: 0.04, [STRAW]: 0.06, [SAND]: 0.05 }[lie] ?? 0.012;
  const pwr = Math.max(0.02, power * mult * (1 + rng.uniform(-jitter, jitter)));
  if (lie === ROUGH || lie === STRAW) spin *= 0.6;
  const v0 = speedFor(club, pwr);

  const acc = Math.max(-45, Math.min(45, accuracy));
  const off = -acc * 0.22 * Math.PI / 180;
  const side = -acc * 0.045 * (1.25 - Math.min(Math.max(0, club - 1), 10) * 0.06);
  const ca = Math.cos(off), sa = Math.sin(off);
  const aim = [ax * ca + ay * sa, -ax * sa + ay * ca];
  const ground = (x, y) => hole.inside(sx + x, sy + y) ? hole.heightAt(sx + x, sy + y) : -50;
  const f = fly(v0, launch, spin, aim, side, wind, gz0, ground, true);
  let path = f.pts.map(([x, y, z]) => [sx + x, sy + y, z]);
  let vel = f.vel;
  ({ path, vel } = treeCheck(hole, path, vel, rng, res));
  res.path = path;
  const [lx, ly, lz] = path[path.length - 1];
  res.carry = Math.hypot(lx - sx, ly - sy);
  afterLanding(hole, res, [lx, ly, lz], vel, start, spin);
  return res;
}

function dropFrom(hole, path, x, y, z, vx, vy, vz) {
  for (let k = 0; k < 2000; k++) {
    vz -= G * DT; x += vx * DT; y += vy * DT; z += vz * DT;
    const gz = hole.inside(x, y) ? hole.heightAt(x, y) : -50;
    if (z <= gz) { path.push([x, y, gz]); break; }
    path.push([x, y, z]);
  }
  return { path, vel: [vx, vy, vz] };
}

function treeCheck(hole, path, vel, rng, res) {
  for (let i = 6; i < path.length; i++) {
    const [x, y, z] = path[i];
    for (const ti of hole.treesNear(x, y)) {
      const [tx, ty, th, rad, kind] = hole.trees[ti];
      const d = Math.hypot(x - tx, y - ty);
      if (d > rad * 0.85) continue;
      const gz = hole.heightAt(tx, ty);
      const lo = gz + (kind === 0 ? th * 0.45 : th * 0.25);
      if (z > lo && z < gz + th) {
        if (rng.random() < 0.55) {
          res.hitTree = true;
          const ang = rng.uniform(0, 2 * Math.PI), sp = rng.uniform(1, 5);
          return dropFrom(hole, path.slice(0, i + 1), x, y, z, Math.cos(ang) * sp, Math.sin(ang) * sp, -2);
        }
      } else if (z < lo && d < 0.6 && rng.random() < 0.7) {
        res.hitTree = true;
        const p5 = path[Math.max(0, i - 4)];
        const dx = x - p5[0], dy = y - p5[1], n = Math.hypot(dx, dy) + 1e-9;
        return dropFrom(hole, path.slice(0, i + 1), x, y, z, -dx / n * 6, -dy / n * 6, 2);
      }
    }
  }
  return { path, vel };
}

function checkHazard(hole, res, x, y, start) {
  if (!hole.inside(x, y)) {
    res.outcome = "woods"; res.penalty = 1;
    let last = start;
    for (const [px, py] of res.path) if (hole.inside(px, py)) last = [px, py];
    res.end = [Math.min(Math.max(last[0], 4), hole.W - 4), Math.min(Math.max(last[1], 4), hole.L - 4)];
    if (hole.terrainAt(...res.end) === WATER) res.end = start.slice();
    res.lie = hole.terrainAt(...res.end);
    return true;
  }
  if (hole.terrainAt(x, y) === WATER) {
    res.outcome = "water"; res.penalty = 1;
    res.end = waterDrop(hole, res.path, start);
    res.lie = hole.terrainAt(...res.end);
    return true;
  }
  return false;
}

function waterDrop(hole, path, start) {
  let last = null;
  for (const [x, y] of path) if (hole.inside(x, y) && hole.terrainAt(x, y) !== WATER) last = [x, y];
  if (!last) return start.slice();
  const [px, py] = hole.pin, [lx, ly] = last;
  const d = Math.hypot(px - lx, py - ly) + 1e-9;
  for (let k = 4; k < 40; k++) {
    const t = k * 0.5, cx = lx - (px - lx) / d * t, cy = ly - (py - ly) / d * t;
    if (hole.inside(cx, cy) && hole.terrainAt(cx, cy) !== WATER) return [cx, cy];
  }
  return last;
}

function afterLanding(hole, res, land, vel, start, spin) {
  let [x, y, z] = land;
  if (checkHazard(hole, res, x, y, start)) { res.total = res.carry; return; }
  let [vx, vy, vz] = vel;
  const [px, py] = hole.pin;
  if (Math.hypot(x - px, y - py) < CUP_R * 1.5 && Math.abs(vz) < 18) {
    res.outcome = "holed"; res.end = hole.pin.slice();
    res.path.push([px, py, hole.heightAt(px, py) - 0.1]);
    res.total = res.carry; return;
  }
  let bounces = 0;
  for (;;) {
    const [e, keep] = surf(hole.terrainAt(x, y));
    const [gx, gy] = hole.gradientAt(x, y);
    const nl = Math.sqrt(gx * gx + gy * gy + 1);
    const nx = -gx / nl, ny = -gy / nl, nz = 1 / nl;
    const vn = vx * nx + vy * ny + vz * nz;
    const tvx = vx - vn * nx, tvy = vy - vn * ny, tvz = vz - vn * nz;
    const bite = bounces === 0 ? keep * (1 - 0.55 * Math.pow(spin / 1.8, 1.5)) : keep;
    vx = tvx * bite - vn * e * nx; vy = tvy * bite - vn * e * ny; vz = tvz * bite - vn * e * nz;
    bounces++;
    if (vz < 1.2 || bounces > 6) break;
    for (let k = 0; k < 2000; k++) {
      vz -= G * DT; x += vx * DT; y += vy * DT; z += vz * DT;
      if (!hole.inside(x, y)) {
        res.path.push([x, y, z]);
        checkHazard(hole, res, x, y, start);
        res.total = Math.hypot(x - start[0], y - start[1]);
        return;
      }
      const gz = hole.heightAt(x, y);
      if (z <= gz) { z = gz; res.path.push([x, y, z]); break; }
      res.path.push([x, y, z]);
    }
    if (checkHazard(hole, res, x, y, start)) { res.total = Math.hypot(x - start[0], y - start[1]); return; }
  }
  roll(hole, res, x, y, vx, vy, start);
}

function roll(hole, res, x, y, vx, vy, start) {
  const [px, py] = hole.pin;
  let t = 0, step = 0;
  while (t < 40) {
    const ter = hole.terrainAt(x, y);
    if (ter === null || ter === WATER) {
      res.path.push([x, y, hole.heightAt(x, y)]);
      checkHazard(hole, res, x, y, start);
      res.total = Math.hypot(x - start[0], y - start[1]);
      return;
    }
    const mu = ter === GREEN ? greenMu(hole) : surf(ter)[2];
    const [gx, gy] = hole.gradientAt(x, y);
    let sp = Math.hypot(vx, vy);
    const sax = -G * gx * 5 / 7, say = -G * gy * 5 / 7;
    if (sp < 0.05) {
      if (Math.hypot(sax, say) < mu * G * 1.15) break;
      sp = 1e-6;
    }
    const fr = mu * G;
    const ax = sax - fr * vx / Math.max(sp, 1e-6), ay = say - fr * vy / Math.max(sp, 1e-6);
    const nvx = vx + ax * DT, nvy = vy + ay * DT;
    if (sp > 0.05 && nvx * vx + nvy * vy < 0 && Math.hypot(sax, say) < fr) break;
    vx = nvx; vy = nvy;
    x += vx * DT; y += vy * DT; t += DT;
    const d = Math.hypot(x - px, y - py);
    if (d < CUP_R + 0.01 && Math.hypot(vx, vy) < 2.2) {
      res.outcome = "holed";
      res.path.push([px, py, hole.heightAt(px, py) - 0.1]);
      res.end = hole.pin.slice();
      res.total = Math.hypot(px - start[0], py - start[1]);
      return;
    }
    if (d < CUP_R && Math.hypot(vx, vy) < 3.2) {
      const ang = Math.atan2(y - py, x - px);
      vx += Math.cos(ang) * 0.4; vy += Math.sin(ang) * 0.4;
    }
    if (++step % 3 === 0) res.path.push([x, y, hole.heightAt(x, y)]);
  }
  res.path.push([x, y, hole.heightAt(x, y)]);
  res.end = [x, y];
  res.lie = hole.terrainAt(x, y);
  res.total = Math.hypot(x - start[0], y - start[1]);
}

function putt(hole, start, yaw, power, accuracy, res, club = PUTTER) {
  const [sx, sy] = start;
  // putter power = distance the ball would roll on a flat green
  // the stroke is rated on a medium green; faster greens make the same stroke roll farther
  const dist = CLUBS[club][1] * Math.max(0.01, power);
  const v0 = Math.sqrt(2 * BASE_GREEN_MU * G * dist);
  const a = yaw - Math.max(-45, Math.min(45, accuracy)) * 0.18 * Math.PI / 180;
  res.path = [[sx, sy, hole.heightAt(sx, sy)]];
  roll(hole, res, sx, sy, Math.sin(a) * v0, Math.cos(a) * v0, start);
  return res;
}

// Compact form sent to browsers: every 2nd point, rounded.
export function shotToWire(res) {
  const pts = res.path.filter((_, i) => i % 2 === 0);
  if (res.path.length) pts.push(res.path[res.path.length - 1]);
  const r2 = (v) => Math.round(v * 100) / 100;
  return {
    path: pts.map(([a, b, c]) => [r2(a), r2(b), r2(c)]),
    end: res.end.map(v => Math.round(v * 1000) / 1000),
    outcome: res.outcome, penalty: res.penalty, carry: Math.round(res.carry * 10) / 10,
    total: Math.round(res.total * 10) / 10, lie: res.lie, hitTree: res.hitTree,
  };
}
