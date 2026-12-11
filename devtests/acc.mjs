import fs from "node:fs";
import { effectiveAccuracy } from "../server/game.js";
import { Course } from "../shared/course.js";
import { simulateShot, CLUBS } from "../shared/physics.js";
const h = new Course(JSON.parse(fs.readFileSync("courses/pinecrest_hollow.json")), { colors: false }).hole(0);
h.trees = []; h.treeGrid = new Map();               // open field so we measure pure curve
const [tx, ty] = h.tee;
const lat = (r) => ((r.end[0] - tx)).toFixed(0).padStart(4);
console.log("driver, aimed straight up the hole; numbers = yards left(-)/right(+) and total distance");
console.log("miss  power |   Wuss          Normal        Big Dawwg");
for (const raw of [0, 0.8, 2, 4, -4]) for (const pw of [1.0, 1.1, 1.2]) {
  const cols = ["wuss", "normal", "bigdawwg"].map(d => { const r = simulateShot(h, h.tee, 0, 0, pw, effectiveAccuracy(raw, pw, d), [0, 0], 5); return `${lat(r)} yd, ${Math.round(r.total)}`.padEnd(14); });
  console.log(`${String(raw).padStart(4)}  ${Math.round(pw * 100)}%  | ${cols.join("")}`);
}
