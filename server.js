// Just Tap It In server: serves the browser game and runs multiplayer rooms.
//   npm start            (PORT comes from the host, default 3000)

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import { Game } from "./server/game.js";
import { cleanSettings, DEFAULT_SETTINGS } from "./shared/settings.js";
import { Tournaments } from "./server/tournaments.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const COURSE_DIR = path.join(ROOT, "courses");
const AWAY_PICKUP_MS = 60_000;      // an absent player's turn is skipped after this
const LOBBY_GRACE_MS = 30_000;      // time to come back after a refresh in the lobby
const ROOM_IDLE_MS = 30 * 60_000;   // empty rooms are deleted after this
// Tournament leaderboards are saved here.  On GoDaddy, point DATA_DIR at a folder
// outside the app so a new deploy doesn't replace it.
const TOURS = new Tournaments(process.env.DATA_DIR || path.join(ROOT, "data"));

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css",
               ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
               ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };

// ------------------------------------------------------------ courses

function listCourses() {
  const out = [];
  for (const f of fs.readdirSync(COURSE_DIR).sort()) {
    if (!f.endsWith(".json")) continue;
    try {
      const text = fs.readFileSync(path.join(COURSE_DIR, f), "utf8"), spec = JSON.parse(text);
      // version tag so browsers fetch a rebuilt course instead of a cached copy
      const v = crypto.createHash("sha1").update(text).digest("hex").slice(0, 10);
      out.push({ file: f, name: spec.name, holes: spec.holes.length, pars: spec.holes.map(h => h.par), v, hidden: !!spec.hidden });
    } catch (e) { console.log(`Could not read course ${f}: ${e.message}`); }
  }
  return out;
}
let COURSES = listCourses();
const safeCourse = (f) => COURSES.find(c => c.file === f) ? f : null;

// ------------------------------------------------------------ http
// GoDaddy's Cloudflare front tells browsers to keep .js and .css for a month, whatever we
// send, so a new release could go unseen for weeks.  Every script and style sheet is served
// under /v/<build>/..., a path that changes with each release (the page's import map sends
// "/js/..." and "/shared/..." imports there too), and only the page itself is never cached.
function buildId() {
  const h = crypto.createHash("sha1");
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, f.name);
      if (f.isDirectory()) { if (f.name !== "fonts") walk(full); }
      else if (/\.(js|css|html)$/.test(f.name)) h.update(f.name).update(fs.readFileSync(full));
    }
  };
  walk(path.join(ROOT, "public")); walk(path.join(ROOT, "shared"));
  return h.digest("hex").slice(0, 10);
}
const BUILD = buildId();
function indexHtml() {
  const v = `/v/${BUILD}`;
  return fs.readFileSync(path.join(ROOT, "public", "index.html"), "utf8")
    .replace('href="/style.css"', `href="${v}/style.css"`)
    .replace('<script type="module" src="/js/main.js"></script>',
      `<script type="importmap">${JSON.stringify({ imports: { "/js/": `${v}/js/`, "/shared/": `${v}/shared/` } })}</script>\n` +
      `<script type="module" src="${v}/js/main.js"></script>`);
}

function serveFile(res, file, immutable = false) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end("Not found"); return; }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
                         "Cache-Control": immutable ? "public, max-age=31536000, immutable"
                           : file.includes(`${path.sep}courses${path.sep}`) ? "public, max-age=3600" : "no-cache" });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  // keep the site out of Google and other search engines (it's a private family game)
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  const url = new URL(req.url, "http://x");
  let p = decodeURIComponent(url.pathname);
  if (p === "/api/courses") {
    COURSES = listCourses();
    res.writeHead(200, { "Content-Type": "application/json" });
    // hidden courses stay playable for old tournaments and tests, but aren't offered
    res.end(JSON.stringify(COURSES.filter(c => !c.hidden)));
    return;
  }
  if (p === "/healthz") { res.writeHead(200); res.end("ok"); return; }
  if (p === "/robots.txt") {
    // crawlers may fetch pages so they see the noindex and drop them; they're told not to index anything
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("User-agent: *\nAllow: /\n");
    return;
  }
  if (p === "/api/config") {
    // ICE servers for voice chat.  STUN is enough on most home networks; set
    // TURN_URL / TURN_USER / TURN_PASS if some players can't hear each other.
    const ice = [{ urls: "stun:stun.l.google.com:19302" }];
    if (process.env.TURN_URL) ice.push({ urls: process.env.TURN_URL, username: process.env.TURN_USER, credential: process.env.TURN_PASS });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ iceServers: ice }));
    return;
  }
  let immutable = false;
  const vm = p.match(/^\/v\/[0-9a-f]{6,40}(\/.*)$/);
  if (vm) { p = vm[1]; immutable = true; }
  if (p === "/" || p === "/index.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    res.end(indexHtml());
    return;
  }
  let base = path.join(ROOT, "public"), rel = p;
  if (p.startsWith("/shared/")) { base = path.join(ROOT, "shared"); rel = p.slice(7); }
  else if (p.startsWith("/courses/")) { base = COURSE_DIR; rel = p.slice(8); }
  if (rel === "/" || rel === "") rel = "/index.html";
  const file = path.normalize(path.join(base, rel));
  if (!file.startsWith(base)) { res.writeHead(403); res.end(); return; }
  serveFile(res, file, immutable);
});

// ------------------------------------------------------------ rooms

const io = new Server(server, { maxHttpBufferSize: 1e6, pingInterval: 20000, pingTimeout: 25000 });
const rooms = new Map();
// game codes: four digits, 1000-9999 (easy to read out and type on a phone)
function newCode() {
  for (let i = 0; i < 20000; i++) {
    const code = String(crypto.randomInt(1000, 10000));
    if (!rooms.has(code)) return code;
  }
  throw new Error("no free game codes");
}
const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^([A-Z]+)(\d+)$/, "$1-$2");

function roomInfo(room) {
  return { code: room.code, host: room.host, courseFile: room.courseFile, settings: room.settings,
           tournament: tourInfo(room),
           courseName: (COURSES.find(c => c.file === room.courseFile) || {}).name || "",
           players: room.game.players.map(p => ({ id: p.id, name: p.name, client: p.client, connected: p.connected,
                                                  difficulty: p.difficulty })) };
}

function broadcastLobby(room) { io.to(room.code).emit("lobby", roomInfo(room)); }
function broadcastState(room) {
  syncTournament(room);
  io.to(room.code).emit("state", { ...room.game.snapshot(), tournament: tourInfo(room) });
  scheduleAwayCheck(room);
}

// ---- tournaments
function tourInfo(room) {
  const t = room.tournament && TOURS.get(room.tournament);
  return t ? { code: t.code, name: t.name } : null;
}
function broadcastTour(t) { io.to(`tour:${t.code}`).emit("t-update", TOURS.view(t)); }
// copy each player's card to the leaderboard as the round goes
function syncTournament(room, status = null) {
  const t = room.tournament && TOURS.get(room.tournament);
  if (!t || room.game.phase === "lobby") return;
  const done = room.game.phase === "round_done";
  for (const p of room.game.players) {
    if (!p.entry) continue;
    TOURS.update(t, p.entry, p.scores, status || (done ? "done" : "playing"));
  }
  broadcastTour(t);
}

function scheduleAwayCheck(room) {
  clearTimeout(room.awayTimer);
  const g = room.game;
  if (g.phase !== "playing" || g.turn === null) return;
  const p = g.players[g.turn];
  if (p.connected) return;
  room.awayTimer = setTimeout(() => {
    if (g.phase === "playing" && g.turn === p.id && !p.connected) {
      g.pickUp(p.id);
      io.to(room.code).emit("notice", `${p.name} is away and picks up this hole`);
      broadcastState(room);
    }
  }, AWAY_PICKUP_MS);
}

function attach(socket, room, clientId) {
  socket.join(room.code);
  socket.data.room = room.code;
  socket.data.client = clientId;
  const c = room.clients.get(clientId);
  c.socketId = socket.id;
  c.connected = true;
  clearTimeout(c.dropTimer);
  room.game.setConnected(clientId, true);
  room.emptySince = null;
  socket.emit("chat-history", room.chat);
  socket.emit("voice-roster", [...room.voice].map(([id, v]) => ({ id, ...v })));
}

const clientName = (room, clientId) =>
  room.game.players.filter(p => p.client === clientId).map(p => p.name).join(" / ") || "?";

function voiceLeave(socket) {
  const room = rooms.get(socket.data.room);
  if (!room || !room.voice.has(socket.id)) return;
  room.voice.delete(socket.id);
  io.to(room.code).emit("voice-peer-left", { id: socket.id });
}

function mine(room, clientId) { return room.game.players.filter(p => p.client === clientId).map(p => p.id); }

function cleanNames(names) {
  const list = (Array.isArray(names) ? names : String(names || "").split(","))
    .map(n => String(n).trim().slice(0, 14)).filter(Boolean);
  return list.length ? list.slice(0, 8) : ["Player"];
}

io.on("connection", (socket) => {
  const getRoom = () => rooms.get(socket.data.room);

  socket.on("create", ({ names, course, difficulty, settings, tournament } = {}, ack = () => {}) => {
    let tour = null;
    if (tournament) {
      tour = TOURS.get(tournament);
      if (!tour) return ack({ ok: false, error: "No tournament with that code." });
      if (!safeCourse(tour.courseFile)) return ack({ ok: false, error: "This tournament's course isn't on the server any more." });
      course = tour.courseFile; settings = tour.settings;
      if (tour.difficulty && tour.difficulty !== "any") difficulty = tour.difficulty;
    }
    const code = newCode();
    const clientId = crypto.randomUUID(), token = crypto.randomUUID();
    const room = { code, game: new Game(), clients: new Map(), host: clientId, chat: [], voice: new Map(),
                   courseFile: safeCourse(course) || (COURSES.find(c => !c.hidden) || COURSES[0] || {}).file, emptySince: null,
                   settings: cleanSettings(settings || DEFAULT_SETTINGS), tournament: tour ? tour.code : null };
    if (tour) room.game.condSeed = tour.seed;
    rooms.set(code, room);
    room.clients.set(clientId, { token, socketId: null, connected: true });
    room.game.addPlayers(clientId, cleanNames(names), difficulty);
    attach(socket, room, clientId);
    ack({ ok: true, code, clientId, token, players: mine(room, clientId), host: true });
    broadcastLobby(room);
  });

  socket.on("join", ({ code, names, difficulty } = {}, ack = () => {}) => {
    const room = rooms.get(normCode(code));
    if (!room) return ack({ ok: false, error: "No game with that code. Check it and try again." });
    if (room.game.phase !== "lobby") return ack({ ok: false, error: "That game has already teed off." });
    if (room.game.players.length >= 8) return ack({ ok: false, error: "That game is full (8 players)." });
    const clientId = crypto.randomUUID(), token = crypto.randomUUID();
    room.clients.set(clientId, { token, socketId: null, connected: true });
    const tj = room.tournament && TOURS.get(room.tournament);
    if (tj && tj.difficulty && tj.difficulty !== "any") difficulty = tj.difficulty;
    room.game.addPlayers(clientId, cleanNames(names), difficulty);
    attach(socket, room, clientId);
    ack({ ok: true, code: room.code, clientId, token, players: mine(room, clientId), host: room.host === clientId });
    broadcastLobby(room);
  });

  socket.on("rejoin", ({ code, clientId, token } = {}, ack = () => {}) => {
    const room = rooms.get(normCode(code));
    const c = room && room.clients.get(clientId);
    if (!c || c.token !== token) return ack({ ok: false });
    attach(socket, room, clientId);
    ack({ ok: true, code: room.code, clientId, token, players: mine(room, clientId), host: room.host === clientId });
    if (room.game.phase === "lobby") broadcastLobby(room);
    else broadcastState(room);
  });

  socket.on("course", (file) => {
    const room = getRoom();
    if (!room || room.host !== socket.data.client || room.game.phase !== "lobby" || room.tournament) return;
    if (safeCourse(file)) { room.courseFile = file; broadcastLobby(room); }
  });

  // host only, in the lobby: wind severity and green speed
  socket.on("settings", (s = {}) => {
    const room = getRoom();
    if (!room || room.host !== socket.data.client || room.game.phase !== "lobby" || room.tournament) return;
    room.settings = cleanSettings({ ...room.settings, ...s });
    broadcastLobby(room);
  });

  socket.on("start", async () => {
    const room = getRoom();
    if (!room || room.host !== socket.data.client || room.game.phase !== "lobby" || room.starting) return;
    const tour = room.tournament && TOURS.get(room.tournament);
    if (room.tournament && !tour) return socket.emit("notice", "This tournament has been deleted.");
    if (tour) {
      const seen = new Set();
      for (const p of room.game.players) {
        const n = p.name.trim().toLowerCase();
        if (seen.has(n)) return socket.emit("notice", `Two players are called ${p.name}. Use different names for the leaderboard.`);
        seen.add(n);
        if (TOURS.nameTaken(tour, p.name)) return socket.emit("notice", `${p.name} already has a card in this tournament. Each name plays once.`);
      }
    }
    room.starting = true;
    try {
      const spec = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, room.courseFile), "utf8"));
      await room.game.start(spec, room.courseFile, room.settings);
      if (tour) for (const p of room.game.players) p.entry = TOURS.addEntry(tour, p.name, p.difficulty).id;
      broadcastState(room);
    } catch (e) {
      console.log(`Could not start game in ${room.code}: ${e.message}`);
      socket.emit("notice", "Could not load that course.");
    } finally { room.starting = false; }
  });

  socket.on("shot", (m = {}) => {
    const room = getRoom();
    if (!room) return;
    const g = room.game, p = g.players[m.pid];
    if (!p || p.client !== socket.data.client) return;
    const out = g.shot(m.pid, m.club, m.yaw, m.power, m.accuracy, m.shape);
    if (out) { io.to(room.code).emit("shot", out); broadcastState(room); }
  });

  socket.on("mulligan", (m = {}, ack) => {
    const done = typeof ack === "function" ? ack : () => {};
    const room = getRoom();
    if (!room) return done(false);
    const p = room.game.players[m.pid];
    if (!p || p.client !== socket.data.client || !room.game.mulligan(p.id)) return done(false);
    done(true);
    io.to(room.code).emit("notice", `${p.name} takes a mulligan`);
    broadcastState(room);
  });

  // ---- tournaments
  socket.on("t-create", ({ name, course, settings, difficulty } = {}, ack = () => {}) => {
    const c = COURSES.find(x => x.file === course);
    if (!c) return ack({ ok: false, error: "Pick a course." });
    const t = TOURS.create({ name, course: c, settings, difficulty });
    ack({ ok: true, tournament: TOURS.view(t), hostKey: t.hostKey });
  });
  socket.on("t-get", ({ code } = {}, ack = () => {}) => {
    const t = TOURS.get(code);
    if (!t) return ack({ ok: false, error: "No tournament with that code." });
    for (const r of socket.rooms) if (r.startsWith("tour:")) socket.leave(r);
    socket.join(`tour:${t.code}`);   // live leaderboard
    ack({ ok: true, tournament: TOURS.view(t) });
  });
  socket.on("t-remove", ({ code, hostKey, id } = {}, ack = () => {}) => {
    const t = TOURS.get(code);
    if (!TOURS.remove(t, hostKey, id)) return ack({ ok: false });
    ack({ ok: true }); broadcastTour(t);
  });
  socket.on("t-delete", ({ code, hostKey } = {}, ack = () => {}) => {
    const t = TOURS.get(code);
    ack({ ok: TOURS.deleteTournament(t, hostKey) });
  });

  socket.on("aim", (m = {}) => {
    const room = getRoom();
    if (!room) return;
    const p = room.game.players[m.pid];
    if (p && p.client === socket.data.client) socket.to(room.code).emit("aim", { pid: m.pid, yaw: m.yaw, club: m.club,
                                                                      dist: Number.isFinite(m.dist) ? m.dist : null });
  });

  socket.on("next", () => {
    const room = getRoom();
    if (!room) return;
    const hostHere = room.clients.get(room.host)?.connected;
    if (room.host !== socket.data.client && hostHere) return;
    if (room.game.nextHole()) broadcastState(room);
  });

  socket.on("chat", (text) => {
    const room = getRoom();
    if (!room) return;
    const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 140);
    if (!t) return;
    const who = room.game.players.find(p => p.client === socket.data.client);
    const msg = { from: clientName(room, socket.data.client), color: who ? who.id : 0, text: t, at: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > 40) room.chat.shift();
    io.to(room.code).emit("chat", msg);
  });

  // ---- voice chat: the server only introduces players; audio goes device to device
  socket.on("voice-join", (_m, ack = () => {}) => {
    const room = getRoom();
    if (!room) return ack({ ok: false });
    const peers = [...room.voice].filter(([id]) => id !== socket.id).map(([id, v]) => ({ id, ...v }));
    const me = { name: clientName(room, socket.data.client), muted: false };
    room.voice.set(socket.id, me);
    ack({ ok: true, peers, id: socket.id });
    socket.to(room.code).emit("voice-peer-joined", { id: socket.id, ...me });
  });
  socket.on("voice-signal", ({ to, data } = {}) => {
    const room = getRoom();
    if (room && room.voice.has(to) && room.voice.has(socket.id)) io.to(to).emit("voice-signal", { from: socket.id, data });
  });
  socket.on("voice-state", ({ muted } = {}) => {
    const room = getRoom();
    const v = room && room.voice.get(socket.id);
    if (!v) return;
    v.muted = !!muted;
    io.to(room.code).emit("voice-state", { id: socket.id, muted: v.muted });
  });
  socket.on("voice-leave", () => voiceLeave(socket));

  socket.on("leave", () => { voiceLeave(socket); dropClient(socket, true); });
  socket.on("disconnect", () => { voiceLeave(socket); dropClient(socket, false); });
});

function dropClient(socket, leaving) {
  const room = rooms.get(socket.data.room);
  if (!room) return;
  const clientId = socket.data.client;
  const c = room.clients.get(clientId);
  if (!c || c.socketId !== socket.id) return;  // an older socket after a rejoin
  c.connected = false;
  socket.leave(room.code);
  socket.data.room = null;
  const g = room.game;
  g.setConnected(clientId, false);
  const finish = () => {
    if (c.connected) return;
    if (g.phase === "lobby") {
      g.removeClient(clientId);
      room.clients.delete(clientId);
      if (room.host === clientId) room.host = [...room.clients.keys()][0] || null;
      broadcastLobby(room);
    }
  };
  if (g.phase === "lobby") {
    if (leaving) finish(); else c.dropTimer = setTimeout(finish, LOBBY_GRACE_MS);
  } else {
    if (leaving) {
      const t = room.tournament && TOURS.get(room.tournament);
      if (t && g.phase !== "round_done") {
        for (const p of g.players) if (p.client === clientId && p.entry) TOURS.update(t, p.entry, p.scores, "withdrew");
      }
      for (const p of g.players) if (p.client === clientId && !p.holed) g.pickUp(p.id);
    }
    broadcastState(room);
  }
  if ([...room.clients.values()].every(x => !x.connected)) room.emptySince = Date.now();
}

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) if (room.emptySince && now - room.emptySince > ROOM_IDLE_MS) {
    // an unfinished tournament round left alone: did not finish
    if (room.tournament && room.game.phase !== "round_done") syncTournament(room, "dnf");
    rooms.delete(code);
  }
}, 60_000).unref();

server.listen(PORT, () => {
  console.log(`Just Tap It In listening on port ${PORT} (${COURSES.length} course${COURSES.length === 1 ? "" : "s"})`);
});
