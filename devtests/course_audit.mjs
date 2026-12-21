// Course audit: things that spoil play.  For every hole of every course:
//  - trees on or crowding the tee, or in the opening of the tee shot (first 70 yds of the line)
//  - trees standing on fairway, green, fringe, tee box, bunker or water
//  - tee not on a tee box, pins off the green
//  - a straight, well-struck tee shot along the hole's line clipping a tree
// usage: node devtests/course_audit.mjs [course.json ...]
import fs from "node:fs";
import { Course, useTees, TERRAIN_NAMES, FAIRWAY, GREEN, FRINGE, TEE, SAND, WATER, AZALEA } from "../shared/course.js";
import { simulateShot, suggestClub, DRIVER, CLUBS } from "../shared/physics.js";
import { planDrive } from "../shared/drive_plan.js";
const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync("courses").filter(f => f.endsWith(".json")).map(f => "courses/" + f);
const segDist = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return [Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t * Math.sqrt(L2)];
};
let total = 0; const info = [];
for (const f of files) {
  const spec = JSON.parse(fs.readFileSync(f, "utf8"));
  const c = await new Course(spec, { colors: false }).prepare();
  console.log(`\n== ${spec.name} (${f})`);
  for (let i = 0; i < c.length; i++) {
    for (const teeSet of c.holeSpecs[i].tees ? ["back", "regular"] : ["back"]) {
    const h = useTees(c.hole(i), teeSet), issues = [];
    const gc = (h.spec.green && h.spec.green.center) || h.pins[0];
    // the drive aims where the game aims it: the first corner at least 150 yds out, else the green
    const corner = h.par > 3 && (h.route || []).find(p => Math.hypot(p[0] - h.tee[0], p[1] - h.tee[1]) >= 150);
    const target = corner || (h.par > 3 ? gc : h.pins[0]);
    let yaw = Math.atan2(target[0] - h.tee[0], target[1] - h.tee[1]);
    h.pin = h.pins[0]; h.greenMu = 0.055; h.greenGive = 1;
    let planPw = 0.95;
    if (h.par > 3) { const pl = planDrive(h, h.tee, DRIVER, [0, 0], yaw); if (pl) { yaw = pl.yaw; planPw = pl.power * 0.95; } }   // where the game aims the drive
    if (h.terrainAt(...h.tee) !== TEE) issues.push(`tee is on ${TERRAIN_NAMES[h.terrainAt(...h.tee)]}`);
    h.pins.forEach((p, k) => { if (h.terrainAt(...p) !== GREEN) issues.push(`pin ${k + 1} on ${TERRAIN_NAMES[h.terrainAt(...p)]}`); });
    // (the game ignores corners nearer than 150 yds to the tee being played, so check the back tees only)
    if (teeSet === "back") (h.route || []).forEach(p => { const d = Math.hypot(p[0] - h.tee[0], p[1] - h.tee[1]); if (d < 150) issues.push(`aim corner only ${d.toFixed(0)} yds from the tee`); });
    h.trees.forEach((t, k) => {
      const ter = h.terrainAt(t[0], t[1]);
      if (t[4] !== AZALEA && [GREEN, FRINGE, TEE, SAND, WATER, FAIRWAY].includes(ter)) issues.push(`tree #${k} at (${t[0]}, ${t[1]}) standing on ${TERRAIN_NAMES[ter].toLowerCase()}`);
      const d = Math.hypot(t[0] - h.tee[0], t[1] - h.tee[1]), [off, along] = segDist(t, h.tee, target);
      if (t[4] !== AZALEA && along > 0 && along < 25 && off < t[3] * 0.6 + 1.5) issues.push(`tree #${k} trunk right in front of the tee`);
    });
    // straight, well-struck tee shots with the game's ball physics: where do they meet a tree?
    const club = h.par === 3 ? suggestClub(Math.hypot(h.pins[0][0] - h.tee[0], h.pins[0][1] - h.tee[1]), TEE) : DRIVER;
    const pw = h.par === 3 ? Math.min(1, Math.max(0.6, Math.hypot(h.pins[0][0] - h.tee[0], h.pins[0][1] - h.tee[1]) / CLUBS[club][1])) : planPw;
    let hits = 0, early = 0; const N = 30;
    for (let sd = 0; sd < N; sd++) {
      const r = simulateShot(h, h.tee.slice(), yaw, club, pw, 0, [0, 0], sd * 7919 + 1, 0);
      if (!r.hitTree) continue;
      hits++;
      let at = Infinity;
      for (let q = 2; q < r.path.length; q++) {
        const A = r.path[q - 2], B = r.path[q - 1], C = r.path[q], v1 = [B[0] - A[0], B[1] - A[1]], v2 = [C[0] - B[0], C[1] - B[1]];
        if ((v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) + 1e-9) < 0.8 && Math.hypot(...v1) > 0.05) { at = Math.hypot(B[0] - h.tee[0], B[1] - h.tee[1]); break; }
      }
      if (h.par === 3 || at < 0.6 * CLUBS[club][1] * pw) early++;
    }
    if (early) issues.push(`a straight ${CLUBS[club][0]} off the tee is stopped by a tree in its path ${early}/${N} times`);
    else if (hits) info.push(`hole ${i + 1}: a straight drive at the aim point can reach trees beyond the landing area (${hits}/${N}); that's the dogleg`);
    if (issues.length) { total += issues.length; console.log(` hole ${i + 1} (par ${h.par}, ${teeSet} tees):`); for (const s of issues) console.log("   - " + s); }
    }
  }
}
console.log(info.length ? "\nnot problems, just doglegs:\n  " + info.join("\n  ") : ""); console.log(`\n${total} issue(s)`);
