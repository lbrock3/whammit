// Fit the golf-ball aerodynamic model to TrackMan PGA Tour averages (2022 table).
// Model: Cd = cd0 + cd1*S + cdv*max(0, 1 - v/75), Cl = cla*S/(clb + S), spin decays exp(-t/tau),
// S = spin ratio r*omega/v.  Run: node tools/fit_aero.mjs
const M = 0.04593, R = 0.021335, A = Math.PI * R * R, RHO = 1.194, G = 9.81;
const MPH = 0.44704, YD = 0.9144;
// club: ball mph, launch deg, spin rpm, apex yd, land deg, carry yd
const TOUR = [
  ["Driver", 167, 10.9, 2686, 32, 38, 275], ["3 Wood", 158, 9.2, 3655, 30, 43, 243],
  ["5 Wood", 152, 9.4, 4350, 31, 47, 230], ["3 Iron", 142, 10.4, 4630, 27, 46, 212],
  ["4 Iron", 137, 11.0, 4836, 28, 48, 203], ["5 Iron", 132, 12.1, 5361, 31, 49, 194],
  ["6 Iron", 127, 14.1, 6231, 30, 50, 183], ["7 Iron", 120, 16.3, 7097, 32, 50, 172],
  ["8 Iron", 115, 18.1, 7998, 31, 50, 160], ["9 Iron", 109, 20.4, 8647, 30, 51, 148],
  ["P Wedge", 102, 24.2, 9304, 29, 52, 136],
];

export function flyTest(p, mph, launch, rpm, head = 0) {
  const [cd0, cd1, cla, clb, tau, cdv] = p;
  let vx = mph * MPH * Math.cos(launch * Math.PI / 180), vz = mph * MPH * Math.sin(launch * Math.PI / 180);
  let x = 0, z = 0, t = 0, apex = 0;
  const w0 = rpm * 2 * Math.PI / 60, dt = 1 / 120, k = 0.5 * RHO * A / M;
  while (t < 15) {
    const rx = vx + head, v = Math.hypot(rx, vz), w = w0 * Math.exp(-t / tau), S = R * w / v;
    const cd = cd0 + cd1 * S + cdv * Math.max(0, 1 - v / 75), cl = cla * S / (clb + S);
    const ax = k * v * (-cd * rx - cl * vz), az = k * v * (-cd * vz + cl * rx) - G;
    vx += ax * dt; vz += az * dt; x += vx * dt; z += vz * dt; t += dt;
    apex = Math.max(apex, z);
    if (z < 0 && vz < 0) break;
  }
  return { carry: x / YD, apex: apex / YD, land: Math.atan2(-vz, vx) * 180 / Math.PI, t };
}

function err(p) {
  if (p[0] < 0.1 || p[2] < 0.05 || p[4] < 20 || p[5] < 0) return 1e9;
  let e = 0;
  for (const [, mph, la, rpm, apex, land, carry] of TOUR) {
    const r = flyTest(p, mph, la, rpm);
    e += ((r.carry - carry) / 3) ** 2 + ((r.apex - apex) / 2) ** 2 + ((r.land - land) / 2) ** 2;
  }
  // wind rules of thumb (10 mph = 4.47 m/s): driver -17 into / +11 helping, 7 iron -11 / +7
  for (const [i, into, help] of [[0, -17, 11], [7, -11, 7]]) {
    const [, mph, la, rpm] = TOUR[i];
    const b = flyTest(p, mph, la, rpm).carry;
    e += 3 * (((flyTest(p, mph, la, rpm, 4.47).carry - b) - into) / 3) ** 2 + 3 * (((flyTest(p, mph, la, rpm, -4.47).carry - b) - help) / 3) ** 2;
  }
  return e;
}

function nelder(f, x0, step, iters = 3000) {
  const n = x0.length;
  let pts = [x0.slice()];
  for (let i = 0; i < n; i++) { const p = x0.slice(); p[i] += step[i]; pts.push(p); }
  let vals = pts.map(f);
  for (let it = 0; it < iters; it++) {
    const idx = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]);
    pts = idx.map(i => pts[i]); vals = idx.map(i => vals[i]);
    const c = Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += pts[i][j] / n;
    const refl = c.map((cj, j) => cj + (cj - pts[n][j])), fr = f(refl);
    if (fr < vals[0]) {
      const ex = c.map((cj, j) => cj + 2 * (cj - pts[n][j])), fe = f(ex);
      if (fe < fr) { pts[n] = ex; vals[n] = fe; } else { pts[n] = refl; vals[n] = fr; }
    } else if (fr < vals[n - 1]) { pts[n] = refl; vals[n] = fr; }
    else {
      const co = c.map((cj, j) => cj + 0.5 * (pts[n][j] - cj)), fc = f(co);
      if (fc < vals[n]) { pts[n] = co; vals[n] = fc; }
      else for (let i = 1; i <= n; i++) { pts[i] = pts[i].map((v, j) => pts[0][j] + 0.5 * (v - pts[0][j])); vals[i] = f(pts[i]); }
    }
  }
  return { x: pts[0], v: vals[0] };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let best = null;
  for (const start of [[0.1, 0.06, 0.6, 0.3, 25, 0.45], [0.15, 0.2, 0.8, 0.2, 30, 0.3]]) {
    const r = nelder(err, start, [0.03, 0.1, 0.1, 0.05, 5, 0.1]);
    if (!best || r.v < best.v) best = r;
  }
  console.log("params", best.x.map(v => +v.toFixed(4)), "err", best.v.toFixed(2));
  for (const [name, mph, la, rpm, apex, land, carry] of TOUR) {
    const r = flyTest(best.x, mph, la, rpm);
    const into = flyTest(best.x, mph, la, rpm, 4.47).carry - r.carry, help = flyTest(best.x, mph, la, rpm, -4.47).carry - r.carry;
    console.log(`wind10 ${into.toFixed(0)}/${help.toFixed(0)}`);
    console.log(`${name.padEnd(8)} carry ${r.carry.toFixed(0)} (${carry})  apex ${r.apex.toFixed(0)} (${apex})  land ${r.land.toFixed(0)} (${land})  t ${r.t.toFixed(1)}s`);
  }
}
