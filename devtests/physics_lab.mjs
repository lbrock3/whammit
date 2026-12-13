// Physics lab: club numbers vs tour data, landing behaviour on each turf,
// hook/slice, wind, lies.  node devtests/physics_lab.mjs
import { FAIRWAY, GREEN, ROUGH, SAND, TEE } from "../shared/course.js";
import { CLUBS, simulateShot, flightNumbers, MPH, FIRST_PUTTER, SURFACE } from "../shared/physics.js";

// flat test hole: the ball sits on `from`, everything past 20 yd is `land`
function flat(land, from = FAIRWAY, slope = [0, 0]) {
  return { inside: () => true, heightAt: (x, y) => slope[0] * x + slope[1] * y, gradientAt: () => slope,
    terrainAt: (x, y) => (y < 520 + 20 ? from : land), treesNear: () => [], trees: [], pin: [5000, 5000], W: 1e4, L: 1e4, greenMu: 0.055 };
}
const START = [500, 520];
function shot(club, land, opts = {}) {
  const h = flat(land, opts.from ?? TEE, opts.slope);
  if (opts.give) h.greenGive = opts.give;
  const r = simulateShot(h, START, 0, club, opts.power ?? 1, opts.acc ?? 0, opts.wind ?? [0, 0], 7);
  const ys = r.path.map(p => p[1]);
  const far = Math.max(...ys) - START[1];
  return { carry: r.carry, total: r.end[1] - START[1], back: far - (r.end[1] - START[1]), side: r.end[0] - START[0] };
}

console.log("club        ballmph launch   rpm  carry apex land  | fairway roll | green: roll (max back) soft / firm");
for (let c = 0; c < FIRST_PUTTER; c++) {
  const n = flightNumbers(c);
  const fw = shot(c, FAIRWAY), gr = shot(c, GREEN), soft = shot(c, GREEN, { give: 1.25 }), firm = shot(c, GREEN, { give: 0.75 });
  const f = (r) => `${(r.total - r.carry).toFixed(1).padStart(5)}${r.back > 0.3 ? ` (back ${r.back.toFixed(1)})` : ""}`;
  console.log(`${CLUBS[c][0].padEnd(11)} ${n.ballMph.toFixed(0).padStart(6)} ${n.launch.toFixed(1).padStart(6)} ${String(n.rpm).padStart(6)} ${n.carry.toFixed(0).padStart(5)} ${n.apex.toFixed(0).padStart(4)} ${n.land.toFixed(0).padStart(4)}  | ${f(fw)} | ${f(gr)} / ${f(soft)} / ${f(firm)}`);
}

console.log("\nhook/slice (accuracy = snap miss after difficulty; + = early = hook left)");
for (const c of [1, 8, 11, 13]) {
  const row = [5, 10, 20, -10].map(a => `${a}: ${flightNumbers(c, 1, a).side.toFixed(1)}`);
  console.log(CLUBS[c][0].padEnd(10), row.join("  "));
}

console.log("\nwind (carry change, yd)");
for (const c of [1, 8, 11]) {
  const base = flightNumbers(c).carry;
  const row = [["10 into", [0, -10 * MPH]], ["10 help", [0, 10 * MPH]], ["20 into", [0, -20 * MPH]], ["20 help", [0, 20 * MPH]], ["10 L→R", [10 * MPH, 0]]]
    .map(([k, w]) => { const n = flightNumbers(c, 1, 0, w); return `${k}: ${(n.carry - base).toFixed(0)}${k.includes("L") ? ` side ${n.side.toFixed(0)}` : ""}`; });
  console.log(CLUBS[c][0].padEnd(10), row.join("  "));
}

console.log("\nlies (7 iron, landing on fairway): carry / total");
for (const [name, lie] of [["fairway", FAIRWAY], ["rough", ROUGH], ["sand", SAND]]) {
  const r = shot(8, FAIRWAY, { from: lie });
  console.log(name.padEnd(8), r.carry.toFixed(0), r.total.toFixed(0));
}
console.log("sand, S wedge to green:", (() => { const r = shot(12, GREEN, { from: SAND }); return `${r.carry.toFixed(0)} / ${r.total.toFixed(0)}`; })());

console.log("\nchips (green landing): club power -> carry / total");
for (const [c, p] of [[13, 0.3], [12, 0.3], [11, 0.25], [8, 0.2], [8, 0.35]]) {
  const r = shot(c, GREEN, { power: p, from: FAIRWAY });
  console.log(CLUBS[c][0].padEnd(10), p, r.carry.toFixed(1), r.total.toFixed(1), r.back > 0.3 ? `back ${r.back.toFixed(1)}` : "");
}
