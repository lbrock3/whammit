import fs from "node:fs";
import { Game } from "../server/game.js";
import { CLUBS, DEVASTATOR, DRIVER, clubTable, simulateShot, suggestClub } from "../shared/physics.js";
import { Course, TEE } from "../shared/course.js";
const spec = JSON.parse(fs.readFileSync("courses/pinecrest_hollow.json"));
// distances on an open field
const h = new Course(spec, { colors: false }).hole(0); h.trees = []; h.treeGrid = new Map();
for (const [c, pw] of [[DRIVER, 1], [DEVASTATOR, 1], [DEVASTATOR, 1.2]]) {
  const r = simulateShot(h, h.tee, 0, c, pw, 0, [0, 0], 1);
  console.log(`${CLUBS[c][0].padEnd(10)} ${pw * 100}%: carry ${Math.round(r.carry)}, total ${Math.round(r.total)}`);
}
console.log("suggest 420yd tee with/without:", CLUBS[suggestClub(420, TEE, true)][0], "/", CLUBS[suggestClub(420, TEE, false)][0]);
// rules: Leon birdies hole 1, Buddy pars
const g = new Game(); g.addPlayers("a", ["Leon"]); g.addPlayers("b", ["Buddy"]);
await g.start(spec, "pinecrest_hollow.json");
const par = g.hole.par;
g.players[0].strokes = par - 1; g.players[0].holed = true;
g.players[1].strokes = par; g.players[1].holed = true;
g.advanceTurn();
console.log("after hole 1:", g.phase, g.players.map(p => `${p.name} ${p.scores} next=${p.devastatorNext}`).join(" | "));
g.nextHole();
console.log("hole 2 unlocked:", g.players.map(p => `${p.name}=${p.devastator}`).join(" "), "| honors: first up =", g.players[g.turn].name);
const s1 = g.shot(g.turn, DEVASTATOR, 0, 1, 0);
console.log(`${g.players[s1.pid].name} swings Devastator -> server used ${CLUBS[s1.club][0]}, carry ${s1.result.carry}`);
const s2 = g.shot(g.turn, DEVASTATOR, 0, 1, 0);
console.log(`${g.players[s2.pid].name} tries Devastator -> server used ${CLUBS[s2.club][0]}, carry ${s2.result.carry}`);
// finish hole 2 with pars for both: Devastator should be gone on hole 3
for (const p of g.players) { p.strokes = g.hole.par; p.holed = true; } g.advanceTurn(); g.nextHole();
console.log("hole 3 unlocked:", g.players.map(p => `${p.name}=${p.devastator}`).join(" "));
