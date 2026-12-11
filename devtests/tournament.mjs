// Mulligans in a normal game, then a tournament played as two separate rounds.
import { io } from "socket.io-client";
import fs from "node:fs";
import { Course } from "/home/claude/fairway386-web/shared/course.js";
import { suggestClub, CLUBS, PUTTER, putterReach } from "/home/claude/fairway386-web/shared/physics.js";
import { GREEN_SPEEDS } from "/home/claude/fairway386-web/shared/settings.js";
const URL = "http://localhost:3111";
const emitAck = (s, ev, d) => new Promise(r => s.emit(ev, d, r));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const course = new Course(JSON.parse(fs.readFileSync("courses/pinecrest_hollow.json")), { colors: false });

function aimShot(state) {
  const p = state.players[state.turn], h = course.hole(state.hole); h.pin = state.pin;
  h.greenMu = GREEN_SPEEDS[state.settings.greens].mu;
  const [bx, by] = p.ball, [px, py] = h.pin, d = Math.hypot(px - bx, py - by);
  const club = suggestClub(d, h.terrainAt(bx, by), false, h);
  const power = club >= PUTTER - 2 ? Math.min(1.1, d / putterReach(club, h) * 1.04) : Math.min(1, d / CLUBS[club][1]);
  return { pid: p.id, club, yaw: Math.atan2(px - bx, py - by), power, accuracy: (Math.random() - 0.5) * 4 };
}

// play a whole round with one socket; onShot(state) may return "mulligan"
async function playRound(s, opts = {}) {
  let state = null, lastKey = null, holeInfo = [];
  s.on("state", st => state = st);
  s.on("notice", n => opts.log && console.log("  notice:", n));
  s.emit("start");
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    await sleep(10);
    if (!state) continue;
    if (state.phase === "round_done") break;
    if (state.phase === "hole_done") { const k = "h" + state.hole; if (k !== lastKey) { lastKey = k; s.emit("next"); } continue; }
    const key = JSON.stringify([state.hole, state.turn, state.players.map(p => [p.strokes, p.ball])]);
    if (key === lastKey || state.turn === null) continue;
    if (opts.onState && await opts.onState(state, s)) { lastKey = null; continue; }
    lastKey = key;
    if (!holeInfo[state.hole]) holeInfo[state.hole] = { pin: state.pin, wind: state.wind };
    s.emit("shot", aimShot(state));
  }
  s.removeAllListeners("state");
  return { state, holeInfo };
}

// ---- 1. mulligans: 1 per hole
{
  const s = io(URL);
  const r = await emitAck(s, "create", { names: ["Leon"], course: "pinecrest_hollow.json", settings: { mulligans: "hole1" } });
  let taken = 0, refused = 0, before = null;
  const res = await playRound(s, {
    async onState(st, sock) {
      const me = st.players[0];
      // after the tee shot on each hole, take the mulligan once, then try a second one
      if (st.mulliganFor === 0 && me.strokes === 1 && me.mullHole === 0) {
        before = me.strokes; sock.emit("mulligan", { pid: 0 }); taken++; await sleep(150); return true;
      }
      if (me.strokes === 1 && me.mullHole === 1 && st.mulliganFor === 0) { refused--; }   // should never be offered again this hole
      if (me.strokes === 1 && me.mullHole === 1 && !st._tried) { st._tried = true; sock.emit("mulligan", { pid: 0 }); refused++; }
      return false;
    } });
  const me = res.state.players[0];
  console.log("mulligans 1/hole: asked", taken, "| used", me.mulligans, "| second try per hole refused:", refused === taken, "| scores", me.scores.join(" "));
  // mulligans off: offer never appears
  const s2 = io(URL);
  await emitAck(s2, "create", { names: ["Leon"], course: "pinecrest_hollow.json" });
  let offered = false;
  await playRound(s2, { async onState(st, sock) { if (st.mulliganFor !== null) offered = true; if (st.hole === 0) sock.emit("mulligan", { pid: 0 }); return false; } });
  console.log("mulligans off: ever offered?", offered);
  s.close(); s2.close();
}

// ---- 2. tournament
const host = io(URL);
const tc = await emitAck(host, "t-create", { name: "Brock Family Open", course: "pinecrest_hollow.json", settings: { wind: "strong", greens: "fast", mulligans: "unlimited" } });
console.log("tournament", tc.tournament.code, JSON.stringify(tc.tournament.settings));
const watcher = io(URL); let updates = 0;
watcher.on("t-update", () => updates++);
await emitAck(watcher, "t-get", { code: tc.tournament.code.toLowerCase() });

const rounds = [];
for (const name of ["Leon", "Olivia"]) {
  const s = io(URL);
  const r = await emitAck(s, "create", { names: [name], course: "some_other.json", tournament: tc.tournament.code, settings: { mulligans: "unlimited" } });
  s.emit("settings", { mulligans: "unlimited", wind: "calm" });   // must be ignored
  await sleep(100);
  let mullOffered = false;
  const res = await playRound(s, { async onState(st) { if (st.mulliganFor !== null) mullOffered = true; return false; } });
  console.log(` ${name}: settings in play ${JSON.stringify(res.state.settings)} | mulligan offered: ${mullOffered} | card ${res.state.players[0].scores.join(" ")} | tournament tag ${JSON.stringify(res.state.tournament)}`);
  rounds.push(res.holeInfo); s.close();
}
const same = rounds[0].every((h, i) => JSON.stringify(h) === JSON.stringify(rounds[1][i]));
console.log("same pins and wind on every hole for both players:", same, "| strong wind mph range ok:",
  rounds[0].every(h => { const m = Math.hypot(...h.wind) / 0.4889; return m > 9 && m < 21; }));
await sleep(500);
const board = await emitAck(watcher, "t-get", { code: tc.tournament.code });
console.log("leaderboard:", board.tournament.entries.map(e => `${e.name} ${e.total} (${e.toPar >= 0 ? "+" : ""}${e.toPar}) ${e.status} thru ${e.thru}`).join(" | "), "| live updates seen:", updates);

// same name again is refused; a withdrawn round shows up
{
  const s = io(URL); let notice = "";
  s.on("notice", n => notice = n);
  await emitAck(s, "create", { names: ["leon"], tournament: tc.tournament.code });
  s.emit("start"); await sleep(400);
  console.log("same name again ->", notice);
  const s2 = io(URL);
  await emitAck(s2, "create", { names: ["Buddy"], tournament: tc.tournament.code });
  let st = null; s2.on("state", x => st = x); s2.emit("start"); await sleep(600);
  s2.emit("shot", aimShot(st)); await sleep(800); s2.emit("leave"); await sleep(400);
  const b2 = await emitAck(watcher, "t-get", { code: tc.tournament.code });
  console.log("after Buddy quits:", b2.tournament.entries.map(e => `${e.name}:${e.status}`).join(" "));
  // host removes Buddy's card; wrong key does nothing
  const bud = b2.tournament.entries.find(e => e.name === "Buddy");
  const wrong = await emitAck(watcher, "t-remove", { code: tc.tournament.code, hostKey: "nope", id: bud.id });
  const right = await emitAck(host, "t-remove", { code: tc.tournament.code, hostKey: tc.hostKey, id: bud.id });
  console.log("remove with wrong key:", wrong.ok, "| with host key:", right.ok);
  s.close(); s2.close();
}
const saved = JSON.parse(fs.readFileSync("data/tournaments.json", "utf8")).find(t => t.code === tc.tournament.code);
console.log("saved to disk:", saved.entries.map(e => `${e.name}:${e.status}:${e.scores.length} holes`).join(" "));
const missing = await emitAck(watcher, "t-get", { code: "OPEN-0000" }); console.log("bad code ->", missing.error);
process.exit(0);
