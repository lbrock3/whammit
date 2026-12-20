// Ideal-drive aiming vs the old aim (first corner 150+ yds out, else the pin), on every par 4 and 5:
// straight drives and slight misses (+-3 degrees), with and without wind.
import fs from "node:fs";
import { Course, FAIRWAY, GREEN, FRINGE, TERRAIN_NAMES } from "../shared/course.js";
import { simulateShot, DRIVER } from "../shared/physics.js";
import { planDrive } from "../shared/drive_plan.js";
const D = Math.PI / 180;
for (const f of ["augusta_national", "bowden", "woodland"]) {
  const c = await new Course(JSON.parse(fs.readFileSync(`courses/${f}.json`, "utf8")), { colors: false }).prepare();
  const tally = { old: { fw: 0, bad: 0, d: 0, n: 0 }, plan: { fw: 0, bad: 0, d: 0, n: 0 } };
  let ms = 0, worse = [];
  for (let i = 0; i < c.length; i++) {
    const h = c.hole(i);
    if (h.par === 3) continue;
    for (const pin of h.pins.slice(0, 2)) for (const wind of [[0, 0], [2.5, -1.5]]) {
      h.pin = pin; h.greenMu = 0.055; h.greenGive = 1;
      const corner = (h.route || []).find(p => Math.hypot(p[0] - h.tee[0], p[1] - h.tee[1]) >= 150);
      const tgt = corner || pin, oldYaw = Math.atan2(tgt[0] - h.tee[0], tgt[1] - h.tee[1]);
      const t0 = performance.now();
      const plan = planDrive(h, h.tee, DRIVER, wind, oldYaw);
      ms += performance.now() - t0;
      const per = {};
      for (const [k, yaw, pw] of [["old", oldYaw, 1], ["plan", plan.yaw, plan.power]]) {
        let fw = 0;
        for (const [dy, s] of [[0, 1], [-3, 2], [3, 3]]) {
          const r = simulateShot(h, h.tee.slice(), yaw + dy * D, DRIVER, pw, 0, wind, s, 0), t = h.terrainAt(...r.end), T = tally[k];
          T.n++; if (t === FAIRWAY || t === GREEN || t === FRINGE) { T.fw++; fw++; } if (r.penalty || r.hitTree) T.bad++;
          T.d += Math.hypot(pin[0] - r.end[0], pin[1] - r.end[1]);
        }
        per[k] = fw;
      }
      if (per.plan < per.old) worse.push(`hole ${i + 1}`);
    }
  }
  const fmt = (T) => `fairway ${(100 * T.fw / T.n).toFixed(0)}%, trouble ${(100 * T.bad / T.n).toFixed(0)}%, avg ${(T.d / T.n).toFixed(0)} yds left`;
  console.log(`${f}: old aim ${fmt(tally.old)} | ideal aim ${fmt(tally.plan)} | ${(ms / (tally.plan.n / 3)).toFixed(0)} ms a plan` + (worse.length ? ` | fewer fairways on ${[...new Set(worse)].join(", ")}` : ""));
}
