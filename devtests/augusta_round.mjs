import { io } from "socket.io-client";
import fs from "node:fs";
import { Course } from "/home/claude/fairway386-web/shared/course.js";
import { suggestClub, CLUBS, PUTTER, putterReach } from "/home/claude/fairway386-web/shared/physics.js";
const course = await new Course(JSON.parse(fs.readFileSync("/home/claude/fairway386-web/courses/augusta_national.json")), { colors: false }).prepare();
const emitAck = (s, ev, d) => new Promise(r => s.emit(ev, d, r));
const s = io("http://localhost:3111");
const t0 = Date.now();
await emitAck(s, "create", { names: ["Bot"], course: "augusta_national.json", difficulty: "wuss" });
let st = null, last = null, notes = {};
s.on("state", x => st = x);
s.on("shot", m => { const k = st ? st.hole + 1 : 0; (notes[k] ||= []).push(m.result.outcome + (m.result.penalty ? "+pen" : "") + ":" + (m.lieName || "")); });
s.emit("start");
while (Date.now() - t0 < 240000) {
  await new Promise(r => setTimeout(r, 15));
  if (!st) continue;
  if (st.phase === "round_done") break;
  if (st.phase === "hole_done") { if (last !== "h" + st.hole) { last = "h" + st.hole; s.emit("next"); } continue; }
  const p = st.players[st.turn], key = JSON.stringify([st.hole, p.strokes, p.ball]);
  if (key === last) continue; last = key;
  const h = course.hole(st.hole); h.pin = st.pin;
  const [bx, by] = p.ball, [px, py] = h.pin;
  let tx = px, ty = py; const d = Math.hypot(px - bx, py - by);
  const corner = (h.route || []).find(([cx, cy]) => Math.hypot(cx - bx, cy - by) > 40 && Math.hypot(px - cx, py - cy) < d - 20);
  if (corner) [tx, ty] = corner;
  const lie = h.terrainAt(bx, by), dt = Math.hypot(tx - bx, ty - by);
  const club = suggestClub(corner ? Math.min(dt, d) : d, lie, false, h);
  const power = club >= PUTTER - 2 ? Math.min(1.1, d / putterReach(club, h) * 1.04) : Math.min(1, dt / (CLUBS[club][1] * 1.0));
  s.emit("shot", { pid: p.id, club, yaw: Math.atan2(tx - bx, ty - by), power, accuracy: 0 });
}
const me = st.players[0];
console.log("round", st.phase, "in", Math.round((Date.now() - t0) / 1000), "s | scores", me.scores.join(" "), "| total", me.scores.reduce((a, b) => a + b, 0), "par", st.pars.reduce((a, b) => a + b, 0));
for (const [k, v] of Object.entries(notes)) if (v.some(x => /water|oob|pen/.test(x))) console.log(" hole", k, v.join(", "));
process.exit(0);
