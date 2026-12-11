import fs from "node:fs";
import { Course } from "../shared/course.js";
import { simulateShot, PUTTER } from "../shared/physics.js";
import { findPuttLine } from "../shared/puttline.js";
const c = new Course(JSON.parse(fs.readFileSync("courses/pinecrest_hollow.json")), { colors: false });
let ok = 0, n = 0, t0 = Date.now();
for (let hi = 0; hi < c.length; hi++) {
  const h = c.hole(hi), [px, py] = h.pin;
  for (const [d, a] of [[3, 0.5], [8, 2], [15, 4], [25, 1]]) {
    const ball = [px + Math.sin(a) * d, py - Math.cos(a) * d];
    if (h.terrainAt(...ball) !== 2) continue;
    const t = Date.now(); const L = findPuttLine(h, ball, h.pin); const ms = Date.now() - t;
    // replay exactly as the server would
    const r = simulateShot(h, ball, L.yaw, PUTTER, L.power, 0, [0, 0], 12345);
    n++; if (r.outcome === "holed") ok++;
    // and with a slightly mistimed stroke (a Wuss miss of 1.5%: inside the perfect window -> 0)
    if (hi < 3) console.log(`hole ${hi + 1} ${d} yd putt: break ${L.breakDeg.toFixed(1)} deg, power ${Math.round(L.power * 100)}%, server result: ${r.outcome} (${ms} ms)`);
  }
}
console.log(`server holed ${ok}/${n} of the suggested lines; total ${Date.now() - t0} ms`);
