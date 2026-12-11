import fs from "node:fs";
import { Course, TERRAIN_NAMES } from "../shared/course.js";
import { simulateShot } from "../shared/physics.js";
const c = await new Course(JSON.parse(fs.readFileSync("courses/zz_synthetic_test.json")), { colors: true }).prepare();
for (let i = 0; i < c.length; i++) {
  const h = c.hole(i); let mn = 1e9, mx = -1e9; for (const v of h.height) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
  const [tx, ty] = h.tee, [px, py] = h.pin;
  const r = simulateShot(h, h.tee, Math.atan2(px - tx, py - ty), i === 0 ? 0 : 7, i === 0 ? 1 : 0.95, 0, [0, 0], 3);
  console.log("hole", i + 1, "par", h.par, "yds", h.yardage, "relief ft", ((mx - mn) * 3).toFixed(0), "tee", TERRAIN_NAMES[h.terrainAt(tx, ty)], "pin", TERRAIN_NAMES[h.terrainAt(px, py)], "trees", h.trees.length, "| tee shot:", r.outcome, Math.round(r.total), TERRAIN_NAMES[r.lie]);
}
