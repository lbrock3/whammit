// The "correct line" for a putt: the aim and power that hole it, found by
// trying putts with the same physics the server uses.  Putts have no
// randomness or wind, so the line shown is exactly what will happen.

import { simulateShot, PUTTER, CLUBS } from "./physics.js";

export function findPuttLine(hole, ball, pin, club = PUTTER) {
  const [bx, by] = ball, [px, py] = pin;
  const d = Math.hypot(px - bx, py - by);
  const baseYaw = Math.atan2(px - bx, py - by);
  const full = CLUBS[club][1];
  // aim offsets (degrees) and powers to try
  const maxOff = Math.min(25, 6 + 120 / Math.max(d, 1));
  const yawStep = d > 12 ? 0.2 : 0.4;
  const offs = [];
  for (let o = -maxOff; o <= maxOff + 1e-9; o += yawStep) offs.push(o);
  const pLo = Math.max(0.01, d / full * 0.6), pHi = Math.min(1.2, d / full * 2.2 + 0.03);
  const nP = 36, pows = [];
  for (let i = 0; i < nP; i++) pows.push(pLo + (pHi - pLo) * i / (nP - 1));
  const holed = offs.map(() => new Uint8Array(nP));
  let closest = null;
  offs.forEach((o, i) => {
    const yaw = baseYaw + o * Math.PI / 180;
    pows.forEach((pw, j) => {
      const r = simulateShot(hole, ball, yaw, club, pw, 0, [0, 0], 0);
      if (r.outcome === "holed") holed[i][j] = 1;
      else if (r.end) {
        const miss = Math.hypot(r.end[0] - px, r.end[1] - py);
        if (!closest || miss < closest.miss) closest = { miss, yaw, power: pw };
      }
    });
  });
  // pick the holed putt with the most holed neighbours: the middle of the
  // window, so a slightly mistimed stroke still drops
  let best = null;
  for (let i = 0; i < offs.length; i++) for (let j = 0; j < nP; j++) {
    if (!holed[i][j]) continue;
    let n = 0;
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) n += (holed[i + di] || [])[j + dj] || 0;
    if (!best || n > best.n) best = { n, i, j };
  }
  const pick = best ? { yaw: baseYaw + offs[best.i] * Math.PI / 180, power: pows[best.j] } : closest;
  if (!pick) return null;
  const r = simulateShot(hole, ball, pick.yaw, club, pick.power, 0, [0, 0], 0);
  return { yaw: pick.yaw, power: pick.power, holed: r.outcome === "holed", path: r.path,
           breakDeg: (pick.yaw - baseYaw) * 180 / Math.PI, dist: d };
}
