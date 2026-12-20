// All / front 9 / back 9 / picked holes: which holes are played, in what order, and when the round ends.
import fs from "node:fs";
import { Game } from "../server/game.js";
const spec = () => JSON.parse(fs.readFileSync("courses/bowden.json", "utf8"));
for (const s of [{ holes: "all" }, { holes: "front" }, { holes: "back" }, { holes: "pick", picked: [3, 7, 12, 18] }, { holes: "pick", picked: [] }, { holes: "pick", picked: [5, 40] }]) {
  const g = new Game(); g.addPlayers("c", ["A"]);
  await g.start(spec(), "bowden.json", s);
  const seen = [];
  while (true) {
    seen.push(g.holeIdx + 1);
    g.players[0].strokes = g.hole.par; g.players[0].holed = true; g.finishHole();
    if (g.phase === "round_done") break;
    g.nextHole();
  }
  const snap = g.snapshot();
  console.log(`${JSON.stringify(s)} -> played ${seen.join(",")} | scorecard holes ${snap.holes.map(i => i + 1).join(",")} pars ${snap.pars.join("")} scores ${snap.players[0].scores.join("")}`);
}
