import fs from "node:fs";
import { Course } from "../shared/course.js";
import { CLUBS, PUTTER, FIRST_PUTTER, isPutter, suggestPutter, suggestClub, simulateShot } from "../shared/physics.js";
import { findPuttLine } from "../shared/puttline.js";
import { Game } from "../server/game.js";
console.log("putters:", [FIRST_PUTTER, FIRST_PUTTER + 1, PUTTER].map(i => `${i}=${CLUBS[i][0]} (${CLUBS[i][1] * 3} ft)`).join(", "));
console.log("suggested for 4, 10, 20, 40 yd:", [4, 10, 20, 40].map(d => CLUBS[suggestPutter(d)][0]).join(" / "), "| on green via suggestClub(9):", CLUBS[suggestClub(9, 2)][0]);
const h = new Course(JSON.parse(fs.readFileSync("courses/pinecrest_hollow.json")), { colors: false }).hole(0);
h.height.fill(5);   // flat green for exact distances
const [px, py] = h.pin;
for (let c = FIRST_PUTTER; c <= PUTTER; c++) {
  const r = simulateShot(h, [px - 20, py - 50], 0, c, 1.0, 0, [0, 0]);
  const r2 = simulateShot(h, [px - 20, py - 50], 0, c, 0.5, 0, [0, 0]);
  console.log(`${CLUBS[c][0]}: 100% rolls ${(r.total * 3).toFixed(1)} ft, 50% rolls ${(r2.total * 3).toFixed(1)} ft`);
}
const h2 = new Course(JSON.parse(fs.readFileSync("courses/pinecrest_hollow.json")), { colors: false }).hole(0);
const ball = [h2.pin[0] + 1, h2.pin[1] - 4];
for (let c = FIRST_PUTTER; c <= PUTTER; c++) {
  const L = findPuttLine(h2, ball, h2.pin, c);
  const r = simulateShot(h2, ball, L.yaw, c, L.power, 0, [0, 0], 9);
  console.log(`line with ${CLUBS[c][0]} for a 12 ft putt: ${Math.round(L.power * 100)}% -> server ${r.outcome}`);
}
const g = new Game(); g.addPlayers("a", ["Leon"]);
await g.start(JSON.parse(fs.readFileSync("courses/pinecrest_hollow.json")), "x");
const out = g.shot(0, FIRST_PUTTER, 0, 0.5, 0);
console.log("server accepts short putter:", CLUBS[out.club][0]);
