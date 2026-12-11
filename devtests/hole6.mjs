import fs from "node:fs";
import { Course, TERRAIN_NAMES } from "../shared/course.js";
import { simulateShot, suggestClub, CLUBS, PUTTER } from "../shared/physics.js";
const c = new Course(JSON.parse(fs.readFileSync("courses/pinecrest_hollow.json")), { colors: false });
const h = c.hole(5);
console.log("hole 6:", h.name, "par", h.par, "map", h.W, "x", h.L, "green", h.greenCenter);
for (const pin of h.pins) {
  h.pin = pin;
  let ball = h.tee.slice(), strokes = 0, log = [];
  while (strokes < 10) {
    const [bx, by] = ball, [px, py] = pin, d = Math.hypot(px - bx, py - by), dh = h.heightAt(px, py) - h.heightAt(bx, by);
    const lie = h.terrainAt(bx, by);
    const club = (lie === 2) ? PUTTER : suggestClub(d + dh, lie);
    const pw = club === PUTTER ? Math.min(1.1, d / 30 * 1.04) : Math.min(1, (d + dh) / CLUBS[club][1]);
    const r = simulateShot(h, ball, Math.atan2(px - bx, py - by), club, pw, 0, [0, 0], strokes);
    strokes += 1 + r.penalty; ball = r.end;
    log.push(`${CLUBS[club][0]}->${r.outcome === "ok" ? TERRAIN_NAMES[r.lie] : r.outcome}`);
    if (r.outcome === "holed") break;
  }
  console.log(`pin ${pin.map(v => v.toFixed(0))}: ${strokes} strokes | ${log.join(", ")}`);
}
