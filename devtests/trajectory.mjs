// Low / normal / high trajectory: launch, apex, carry, landing angle, roll on the fairway, and wind drift.
import fs from "node:fs";
import { Course } from "../shared/course.js";
import { CLUBS, flightNumbers, simulateShot, TRAJ } from "../shared/physics.js";
const c = await new Course(JSON.parse(fs.readFileSync("courses/bowden.json", "utf8")), { colors: false }).prepare();
const h = c.hole(0); h.pin = h.pins[0]; h.greenMu = 0.055; h.greenGive = 1;
const start = h.tee.slice(), yaw = Math.atan2(h.pins[0][0] - start[0], h.pins[0][1] - start[1]);
const MPH = 0.4889;   // yd/s
for (const club of [1, 6, 9, 12]) {
  console.log(`\n${CLUBS[club][0]}:`);
  for (const t of [-1, 0, 1]) {
    const f = flightNumbers(club, 1, 0, [0, 0], 0, t);
    const cross = flightNumbers(club, 1, 0, [15 * MPH, 0], 0, t);      // 15 mph left-to-right
    const head = flightNumbers(club, 1, 0, [0, -15 * MPH], 0, t);      // 15 mph into the face
    const r = simulateShot(h, start, yaw, club, 1, 0, [0, 0], 1, 0, t);
    console.log(`  ${TRAJ[t].name.padEnd(6)} launch ${f.launch.toFixed(1).padStart(4)}°  apex ${(f.apex * 3).toFixed(0).padStart(3)} ft  carry ${f.carry.toFixed(0)}  lands ${f.land.toFixed(0)}°  roll ${(r.total - r.carry).toFixed(1).padStart(4)} yds  ` +
                `15mph crosswind drifts ${cross.side.toFixed(1)} yds, into the wind carries ${head.carry.toFixed(0)}`);
  }
}
