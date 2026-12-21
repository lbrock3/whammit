// Back vs regular men's tees: where each hole starts, its yardage, and totals per course.
import fs from "node:fs";
import { Game } from "../server/game.js";
for (const f of ["augusta_national", "bowden", "woodland"]) {
  const tot = {};
  for (const tees of ["back", "regular"]) {
    const g = new Game(); g.addPlayers("c", ["A"]);
    await g.start(JSON.parse(fs.readFileSync(`courses/${f}.json`, "utf8")), `${f}.json`, { tees });
    let y = 0, moved = 0;
    while (true) {
      const h = g.hole, sp = g.course.holeSpecs[g.holeIdx];
      y += h.yardage;
      if (Math.hypot(h.tee[0] - sp.tee[0], h.tee[1] - sp.tee[1]) > 1) moved++;
      if (g.players[0].ball[0] !== h.tee[0] || g.players[0].ball[1] !== h.tee[1]) throw new Error("ball not on the tee");
      g.players[0].holed = true; g.finishHole();
      if (g.phase === "round_done") break;
      g.nextHole();
    }
    tot[tees] = `${y} yds (${moved} holes from a different tee)`;
  }
  console.log(`${f}: back ${tot.back} | regular ${tot.regular}`);
}
