// Green speeds: same putt stroke on a flat green and a sloped putt; wind levels.
import fs from "node:fs";
import { Course, GREEN } from "../shared/course.js";
import { simulateShot, CLUBS, PUTTER, putterReach, suggestPutter } from "../shared/physics.js";
import { GREEN_SPEEDS, WIND_LEVELS } from "../shared/settings.js";
import { Game } from "../server/game.js";
const spec = JSON.parse(fs.readFileSync("courses/pinecrest_hollow.json", "utf8"));
const c = await new Course(spec, { colors: false }).prepare();
const h = c.hole(0);
const [px, py] = h.pins[0];
const ball = [px, py - 8];   // 8 yds short of the pin
for (const [k, g] of Object.entries(GREEN_SPEEDS)) {
  h.greenMu = g.mu;
  const r = simulateShot(h, ball, 0, PUTTER, 8 / CLUBS[PUTTER][1], 0, [0, 0], 0);
  const r2 = simulateShot(h, ball, Math.PI / 2, PUTTER, 8 / CLUBS[PUTTER][1], 0, [0, 0], 0);
  console.log(k.padEnd(11), `stimp ${g.stimp}`, "| 24-ft stroke rolls", (r.total * 3).toFixed(1), "ft | sideways", (r2.total * 3).toFixed(1),
    "ft | short putter reach", Math.round(putterReach(PUTTER - 2, h) * 3), "ft | putter for 25 ft:", CLUBS[suggestPutter(25 / 3, h)][0]);
}
const g = new Game(); g.rand = Math.random;
g.addPlayers("a", ["A"]);
for (const w of Object.keys(WIND_LEVELS)) {
  await g.start(spec, "pinecrest_hollow.json", { wind: w, greens: "fast" });
  const seen = new Set();
  for (let i = 0; i < 60; i++) { g.beginHole(); seen.add(g.windMph); }
  console.log(w.padEnd(7), "wind mph seen:", [...seen].sort((a, b) => a - b).join(","), "| snapshot:", JSON.stringify(g.snapshot().settings), "| greenMu", g.hole.greenMu);
}
await g.start(spec, "x", { wind: "hurricane", greens: "ice" });
console.log("bad values cleaned to:", JSON.stringify(g.settings));
