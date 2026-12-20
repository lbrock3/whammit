// Putts at the hole from 10 ft at different strengths: gentle ones drop, firm ones still drop,
// ones hit far too hard bounce out of the cup and roll on; off-centre fast ones lip out.
import fs from "node:fs";
import { Course } from "../shared/course.js";
import { simulateShot, PUTTER, CLUBS } from "../shared/physics.js";
const c = await new Course(JSON.parse(fs.readFileSync("courses/bowden.json", "utf8")), { colors: false }).prepare();
const h = c.hole(0); h.greenMu = 0.055; h.greenGive = 1;
// a flat spot on the green: put the pin there and putt from 10 ft (3.33 yd) straight at it
let best = null;
for (const [x, y] of h.pins) { const [gx, gy] = h.gradientAt(x, y); const g = Math.hypot(gx, gy); if (!best || g < best.g) best = { x, y, g }; }
h.pin = [best.x, best.y];
const start = [best.x, best.y - 3.33], yaw = 0;
console.log(`pin slope ${(best.g * 100).toFixed(1)}%, putting from 10 ft`);
for (const mult of [1.0, 1.3, 1.8, 2.5, 4, 7, 12]) {
  // power: a putt that would roll this many times the distance on a flat medium green
  const pw = 3.33 * mult / CLUBS[PUTTER][1];
  for (const off of [0, 0.045]) {
    const s = [start[0] + off, start[1]];
    const r = simulateShot(h, s, yaw, PUTTER, pw, 0, [0, 0], 1, 0);
    const past = r.outcome === "holed" ? 0 : Math.hypot(r.end[0] - h.pin[0], r.end[1] - h.pin[1]) * 3;
    const maxHop = Math.max(...r.path.map(q => q[2] - h.heightAt(q[0], q[1]))) * 36;
    console.log(`  ${mult}x pace, ${off ? "1.6 in off centre" : "dead centre     "}: ${r.outcome === "holed" ? "HOLED" : r.bounceOut ? "bounced out" : "missed"}` +
      (r.outcome === "holed" ? "" : `, finished ${past.toFixed(1)} ft from the hole`) + (r.bounceOut ? `, hop ${maxHop.toFixed(1)} in` : ""));
  }
}
