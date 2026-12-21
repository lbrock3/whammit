// Birdie -> Devastator, eagle or better -> Double Devastator (+15% power) on the next hole.
import fs from "node:fs";
import { Game } from "../server/game.js";
import { DEVASTATOR, DRIVER, simulateShot } from "../shared/physics.js";
const g = new Game(); g.addPlayers("c", ["Birdie", "Eagle", "Par"]);
await g.start(JSON.parse(fs.readFileSync("courses/bowden.json", "utf8")), "bowden.json", {});
const par = g.hole.par;
[par - 1, par - 2, par].forEach((s, i) => { g.players[i].strokes = s; g.players[i].holed = true; });
g.finishHole(); g.nextHole();
console.log("hole 2 levels:", g.players.map(p => `${p.name}=${p.devastator}`).join(" "));
// same drive, same seed, from the tee: Devastator vs Double Devastator vs driver
const h = g.hole, tee = h.tee.slice(), yaw = Math.atan2(h.pins[0][0] - tee[0], h.pins[0][1] - tee[1]);
const out = {};
for (const [pid, club] of [[0, DEVASTATOR], [1, DEVASTATOR], [2, DEVASTATOR]]) {
  g.turn = pid; g.wind = [0, 0]; g.rand = () => 0.5;
  for (const q of g.players) { q.ball = tee.slice(); q.strokes = 0; q.holed = false; }
  const r = g.shot(pid, club, yaw, 1.0, 0, 0);
  out[g.players[pid].name] = `${r.club === DEVASTATOR ? "Devastator" : "Driver (no Devastator)"} carry ${r.result.carry} yds`;
}
console.log(out);
