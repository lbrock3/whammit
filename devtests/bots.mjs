import { io } from "socket.io-client";
import fs from "node:fs";
import { Course } from "/home/claude/fairway386-web/shared/course.js";
import { suggestClub, CLUBS, PUTTER } from "/home/claude/fairway386-web/shared/physics.js";
const URL = "http://localhost:3111";
const emitAck = (s, ev, d) => new Promise(r => s.emit(ev, d, r));
const a = io(URL, { transports: process.env.POLL ? ["polling"] : undefined }), b = io(URL);
const ra = await emitAck(a, "create", { names: ["Leon"], course: "pinecrest_hollow.json" });
console.log("created", ra.code);
const rb = await emitAck(b, "join", { code: ra.code.toLowerCase().replace("-", " "), names: "Buddy, Buddy2" });
console.log("joined", rb.ok, rb.players);
const course = new Course(JSON.parse(fs.readFileSync("courses/pinecrest_hollow.json")), { colors: false });
let state = null, shotsA = [], shotsB = [];
a.on("state", s => state = s); a.on("shot", m => shotsA.push(m)); b.on("shot", m => shotsB.push(m));
a.on("notice", n => console.log("notice:", n));
const mine = { a: new Set(ra.players), b: new Set(rb.players) };
a.emit("start");
const t0 = Date.now(); let lastKey = null, holes = 0;
let reconnected = false;
while (Date.now() - t0 < 120000) {
  await new Promise(r => setTimeout(r, 15));
  if (!state) continue;
  if (state.phase === "round_done") { console.log("ROUND", state.players.map(p => [p.name, p.scores.join(" "), p.scores.reduce((x, y) => x + y, 0)])); break; }
  if (state.phase === "hole_done") { const k = "h" + state.hole; if (k !== lastKey) { lastKey = k; holes++; a.emit("next"); } continue; }
  // test reconnect once: b disconnects and rejoins mid-round
  if (!reconnected && state.hole === 2) {
    reconnected = true; b.disconnect(); await new Promise(r => setTimeout(r, 300));
    b.connect(); const rr = await emitAck(b, "rejoin", { code: rb.code, clientId: rb.clientId, token: rb.token }); console.log("rejoin", rr.ok, rr.players);
  }
  const key = JSON.stringify([state.hole, state.turn, state.players.map(p => p.strokes)]);
  if (key === lastKey || state.turn === null) continue;
  lastKey = key;
  const p = state.players[state.turn], h = course.hole(state.hole); h.pin = state.pin;
  const [bx, by] = p.ball, [px, py] = h.pin, d = Math.hypot(px - bx, py - by);
  const club = suggestClub(d, h.terrainAt(bx, by));
  const power = club === PUTTER ? Math.min(1.1, d / 30 * 1.04) : Math.min(1, d / CLUBS[club][1]);
  (mine.a.has(p.id) ? a : b).emit("shot", { pid: p.id, club, yaw: Math.atan2(px - bx, py - by), power, accuracy: (Math.random() - 0.5) * 4 });
}
console.log("shots seen a/b", shotsA.length, shotsB.length, "identical", JSON.stringify(shotsA.slice(-5)) === JSON.stringify(shotsB.slice(-5)));
// bad input checks
const bad = await emitAck(io(URL), "join", { code: "NOPE-0000", names: ["x"] }); console.log("bad code ->", bad.error);
const late = await emitAck(io(URL), "join", { code: ra.code, names: ["late"] }); console.log("late join ->", late.error);
process.exit(0);
