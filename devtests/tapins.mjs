// Tap-ins: a ball left inside the chosen distance is knocked in for one stroke; never in tournaments.
import fs from "node:fs";
import { Game } from "../server/game.js";
import { PUTTER } from "../shared/physics.js";
const spec = () => JSON.parse(fs.readFileSync("courses/bowden.json", "utf8"));
async function trial(tapins, feetAway, tournament = false) {
  const g = new Game(); g.addPlayers("c", ["A"]);
  if (tournament) g.condSeed = 12345;
  await g.start(spec(), "bowden.json", { tapins });
  const p = g.players[0], [px, py] = g.hole.pin;
  p.ball = [px + feetAway / 3, py]; p.strokes = 2; p.lie = g.hole.terrainAt(...p.ball);
  const out = g.shot(0, PUTTER, Math.PI, 0.0005, 0);   // a feather of a putt: the ball barely moves
  return `ended ${(g.dist(p)*3).toFixed(2)} ft | ${tapins} ft rule, ${feetAway} ft away${tournament ? " (tournament)" : ""}: holed=${p.holed} strokes=${p.strokes} msg=${out.scoreMsg} tapIn=${out.tapIn}`;
}
for (const [t, f, tour] of [["off", 0.8], ["1", 0.8], ["1", 1.5], ["2", 1.5], ["3", 2.7], ["3", 3.4], ["3", 2.0, true]]) console.log(await trial(t, f, tour));
