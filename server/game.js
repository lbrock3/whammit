// Game rules for one room.  The server is the referee: it simulates every
// shot so all players see exactly the same ball flight.

import { useTees, Course, TERRAIN_NAMES, FAIRWAY, FRINGE, ROUGH, STRAW, GREEN } from "../shared/course.js";
import { WIND_LEVELS, GREEN_SPEEDS, GREEN_FIRMNESS, TAP_INS, holeConditions, holeOrder, cleanSettings, DEFAULT_SETTINGS, mulligansLeft, LEON_CLUB, matchResult } from "../shared/settings.js";
import { simulateShot, shotToWire, MPH, CLUBS, DEVASTATOR, DRIVER, isPutter, devBoost, cleanTraj, PUNCH, punchOk, lieName } from "../shared/physics.js";

export const MAX_STROKES = 10;
const LEON_IRON = CLUBS.findIndex(c => c[0] === "5 Iron");

// How much a mistimed third click hurts.  window = % of the meter around the
// snap line that still counts as perfect; mult scales the hook/slice.
export const DIFFICULTY = {
  wuss: { label: "Wuss", window: 5.0, mult: 0.25 },
  normal: { label: "Normal", window: 2.5, mult: 0.7 },
  bigdawwg: { label: "Big Dawwg", window: 1.2, mult: 1.3 },
};
export const MAX_POWER = 1.2;

// Turn the raw snap-line miss (in % of the meter, >0 early = hook) into the
// hook/slice the physics uses.  Swinging past 100% makes misses worse:
// at 120% a miss curves 1.6 times as much.
export function effectiveAccuracy(raw, power, difficulty) {
  const d = DIFFICULTY[difficulty] || DIFFICULTY.normal;
  let e = Math.sign(raw) * Math.max(0, Math.abs(raw) - d.window) * d.mult;
  if (power > 1) e *= 1 + (power - 1) * 3;
  return Math.max(-45, Math.min(45, e));
}

export function scoreName(strokes, par) {
  if (strokes === 1) return "Hole in one!";
  const d = strokes - par;
  return { "-3": "Albatross!", "-2": "Eagle!", "-1": "Birdie!", "0": "Par", "1": "Bogey",
           "2": "Double bogey", "3": "Triple bogey" }[String(d)] || (d > 0 ? `+${d}` : `${d}`);
}

// put a hole's conditions on the hole the physics plays
export function applyCond(h, c) { h.greenMu = c.greenMu; h.greenGive = c.greenGive; h.wet = !!c.wet; h.tour = !!c.tour; }

export class Game {
  constructor() {
    this.players = [];
    this.course = null;
    this.courseFile = null;
    this.phase = "lobby";
    this.holeIdx = 0;
    this.turn = null;
    this.wind = [0, 0];
    this.windMph = 0;
    this.settings = { ...DEFAULT_SETTINGS };
    this.honors = [];
    this.pins = [];
    this.rand = Math.random;
    this.condSeed = null;   // tournaments: same pins and wind on each hole for everyone
    this.lastShot = null;   // what a mulligan would undo
  }

  // pins and wind: random, or fixed per hole when a tournament seed is set
  condRand() {
    if (this.condSeed === null) return this.rand;
    let a = (this.condSeed + this.holeIdx * 7919) >>> 0;
    return () => {   // mulberry32
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  addPlayers(clientId, names, difficulty = "normal") {
    if (!DIFFICULTY[difficulty]) difficulty = "normal";
    const ids = [];
    for (let n of names) {
      n = String(n || "Player").trim().slice(0, 14) || "Player";
      if (this.players.length >= 8) break;
      const id = this.players.length;
      this.players.push({ id, name: n, client: clientId, scores: [], strokes: 0, ball: null,
                          holed: false, lie: null, connected: true, pickedUp: false, difficulty,
                          devastator: false, devastatorNext: false });
      ids.push(id);
    }
    return ids;
  }

  removeClient(clientId) {  // lobby only
    this.players = this.players.filter(p => p.client !== clientId);
    this.players.forEach((p, i) => { p.id = i; });
  }

  // The host removes a player, in the lobby or mid-round: the rest renumber (ids are indexes),
  // the honor order and whose turn it is follow, and the last shot can no longer be taken back.
  removePlayer(pid) {
    const gone = this.players[pid];
    if (!gone) return false;
    const turnWas = this.turn, keep = this.players.filter(p => p !== gone), map = new Map();
    keep.forEach((p, i) => { map.set(p.id, i); p.id = i; });
    this.players = keep;
    this.honors = (this.honors || []).filter(id => map.has(id)).map(id => map.get(id));
    this.lastShot = null;
    if (this.phase === "playing") {
      if (turnWas === pid || turnWas === null || !map.has(turnWas)) this.advanceTurn();
      else this.turn = map.get(turnWas);
    }
    return true;
  }

  setConnected(clientId, on) {
    for (const p of this.players) if (p.client === clientId) p.connected = on;
  }

  async start(courseSpec, courseFile, settings = DEFAULT_SETTINGS) {
    this.settings = cleanSettings(settings);
    this.course = new Course(courseSpec, { colors: false });
    await this.course.prepare();
    // the decompressed grids are kept; the course file's compressed copies aren't needed again
    for (const h of this.course.holeSpecs) if (h.height_u16_z) { h.height_u16_z = h.terrain_u8_z = "loaded"; }
    this.courseFile = courseFile;
    this.order = holeOrder(this.settings, this.course.length);   // the course holes this round plays
    this.pos = 0;
    this.holeIdx = this.order[0];
    for (const p of this.players) { p.scores = []; p.devastator = p.devastatorNext = false; p.mulligans = 0; p.leon = p.leonNext = false; }
    this.honors = this.players.map(p => p.id);
    this.beginHole();
  }

  get hole() { return this.course.hole(this.holeIdx); }

  beginHole() {
    this.course.forget(this.holeIdx);   // only the hole being played stays built
    const h = useTees(this.hole, this.settings.tees);
    const cr = this.condRand();
    h.pin = h.pins[Math.floor(cr() * h.pins.length)];
    // this hole's conditions: green speed and firmness, rain, the wind's strength
    this.cond = holeConditions(this.settings, cr);
    applyCond(h, this.cond);
    this.windMph = this.cond.windMph;
    const dir = cr() * 2 * Math.PI, w = this.windMph * MPH;
    this.lastShot = null;
    this.wind = [Math.sin(dir) * w, Math.cos(dir) * w];
    for (const p of this.players) {
      p.ball = h.tee.slice();
      p.strokes = 0;
      p.holed = false;
      p.pickedUp = false;
      p.lie = h.terrainAt(...h.tee);
      p.mullHole = 0;
      p.mud = 0;
      p.devastator = p.devastatorNext;   // earned on the previous hole: 1 for a birdie, 2 (Double) for an eagle or better
      p.devastatorNext = 0;
      p.leon = !!p.leonNext;             // Leon Mode: a double bogey or worse on the previous hole
      p.leonNext = false;
    }
    this.phase = "playing";
    this.advanceTurn();
  }

  dist(p) { const [px, py] = this.hole.pin; return Math.hypot(p.ball[0] - px, p.ball[1] - py); }

  advanceTurn() {
    const left = this.players.filter(p => !p.holed);
    if (!left.length) { this.finishHole(); return; }
    const onTee = left.filter(p => p.strokes === 0);
    if (onTee.length) {
      const order = new Map(this.honors.map((id, i) => [id, i]));
      onTee.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
      this.turn = onTee[0].id;
    } else {
      left.sort((a, b) => this.dist(b) - this.dist(a));
      this.turn = left[0].id;
    }
  }

  finishHole() {
    // a tap-in can still be taken back with a mulligan, so remember how things stood
    if (this.lastShot && this.lastShot.tapIn)
      this.lastShot.finish = { honors: this.honors.slice(), devNext: this.players.map(p => p.devastatorNext), leonNext: this.players.map(p => p.leonNext) };
    this.turn = null;
    for (const p of this.players) {
      p.scores.push(p.strokes);
      // birdie: the Devastator; eagle or better: the Double Devastator (+15% power)
      p.devastatorNext = p.pickedUp || p.strokes >= this.hole.par ? 0 : p.strokes <= this.hole.par - 2 ? 2 : 1;
      p.leonNext = this.leonOn() && p.strokes >= this.hole.par + 2;
    }
    const prev = new Map(this.honors.map((id, i) => [id, i]));
    this.honors = this.players.slice()
      .sort((a, b) => (a.scores.at(-1) - b.scores.at(-1)) || (prev.get(a.id) - prev.get(b.id)))
      .map(p => p.id);
    this.phase = this.pos >= this.order.length - 1 || this.matchOver() ? "round_done" : "hole_done";
  }

  // match play (never in tournament rounds): the round ends once the match is decided
  matchOn() { return this.settings.scoring === "match" && this.condSeed === null; }
  matchOver() { return this.matchOn() && matchResult(this.players, this.order.length).decided; }

  nextHole() {
    if (this.phase !== "hole_done") return false;
    this.pos++;
    this.holeIdx = this.order[this.pos];
    this.beginHole();
    return true;
  }

  // A player who is away picks up so everyone else can keep playing.
  pickUp(pid) {
    const p = this.players[pid];
    if (!p || p.holed || this.phase !== "playing") return false;
    p.holed = true;
    p.pickedUp = true;
    p.strokes = Math.max(p.strokes, this.hole.par + 2);
    if (this.turn === pid) this.advanceTurn();
    return true;
  }

  // Leon Mode is on in this round (never in tournament rounds)
  leonOn() { return this.settings.leon !== "off" && this.condSeed === null; }
  // this player's next shot is the Leon Mode tee shot
  leonShot(p) { return !!p.leon && p.strokes === 0 && this.leonOn(); }

  shot(pid, club, yaw, power, accuracy, shape = 0, traj = 0) {
    if (this.phase !== "playing" || pid !== this.turn) return null;
    const p = this.players[pid], h = this.hole;
    club = Math.max(0, Math.min(CLUBS.length - 1, club | 0));
    if (club === DEVASTATOR && !p.devastator) club = DRIVER;
    power = Math.max(0, Math.min(MAX_POWER, Number(power) || 0));
    const rawAcc = Math.max(-25, Math.min(25, Number(accuracy) || 0));
    accuracy = effectiveAccuracy(rawAcc, power, p.difficulty);
    yaw = Number(yaw);
    if (!Number.isFinite(yaw)) yaw = 0;
    this.lastShot = { pid, ball: p.ball.slice(), lie: p.lie, strokes: p.strokes, mud: p.mud || 0 };
    // -2 hook, -1 draw, 0 straight, 1 fade, 4 slice, 2 chip, 5 flop
    shape = isPutter(club) ? 0 : [-2, -1, 0, 1, 2, 4, 5].includes(Math.round(Number(shape))) ? Math.round(Number(shape)) : 0;
    if (shape === 2 && club < 4) shape = 0;          // chips are for irons and wedges
    if (shape === 5 && club < 11) shape = 0;         // flops are for the wedges
    traj = isPutter(club) || shape === 2 || shape === 5 ? 0 : cleanTraj(traj);   // -2 punch, -1 low, 0 normal, 1 high
    if (traj === PUNCH && !punchOk(club)) traj = -1;   // the punch is for irons and wedges
    const seed = Math.floor(this.rand() * 2 ** 30);
    let res, leon = false;
    if (this.leonShot(p)) {
      // Leon Mode: the Ping Beryllium Copper 5 iron, worm-burned about 150 yds whatever the
      // swing; the timing of the snap still sends it left or right
      leon = true; club = LEON_IRON; shape = 3; traj = 0;
      const want = 150 + (this.rand() * 2 - 1) * 8;
      res = simulateShot(h, p.ball.slice(), yaw, club, want, accuracy, this.wind, seed, 3, 0);
      power = 1;
    } else
      res = simulateShot(h, p.ball.slice(), yaw, club, power * devBoost(club, p.devastator), accuracy, this.wind, seed, shape, traj, isPutter(club) ? 0 : p.mud || 0);
    p.strokes += 1 + res.penalty;
    p.ball = res.end.slice();
    p.lie = res.lie;
    // mud balls: in the rain, a ball that comes down in the fairway or rough may pick up a
    // clump of mud on one side (more often in the rough); one on the green is marked and cleaned
    p.mud = isPutter(club) && res.lie !== GREEN ? p.mud || 0 : 0;
    if (this.cond && this.cond.wet && !isPutter(club) && !res.penalty && res.carry > 25 && [FAIRWAY, FRINGE, ROUGH, STRAW].includes(res.lie)) {
      const r = this.rand();
      if (r < (res.lie === FAIRWAY || res.lie === FRINGE ? 0.35 : 0.5)) p.mud = Math.round((this.rand() < 0.5 ? -1 : 1) * (0.5 + 0.5 * this.rand()) * 100) / 100;
    }
    let msg = null;
    let tapIn = false;
    if (res.outcome === "holed") { p.holed = true; msg = scoreName(p.strokes, h.par); }
    else if (!this.condSeed && this.dist(p) * 3 < (TAP_INS[this.settings.tapins] || TAP_INS.off).feet && p.strokes + 1 < MAX_STROKES) {
      // close enough for a tap-in: one more stroke and the ball is in
      p.strokes += 1; p.holed = true; tapIn = true;
      this.lastShot.tapIn = true;
      msg = `Tapped in: ${scoreName(p.strokes, h.par)}`;
    }
    else if (p.strokes >= MAX_STROKES) { p.holed = true; p.pickedUp = true; p.strokes = MAX_STROKES; msg = "Picked up"; }
    const out = { pid, club, power, accuracy, rawAccuracy: rawAcc, yaw, shape, traj, result: shotToWire(res), scoreMsg: msg, tapIn, leon: leon ? LEON_CLUB : undefined,
                  lieName: res.lie !== null && res.lie !== undefined ? lieName(res.lie, h) : "",
                  toPin: Math.round(this.dist(p) * 10) / 10 };
    this.advanceTurn();
    return out;
  }

  // Can this player take back the shot they just hit?
  canMulligan(pid) {
    const p = this.players[pid], ls = this.lastShot;
    // a shot that was tapped in can be taken back, even when the tap-in finished the hole
    const ok = ls && ls.tapIn ? (this.phase === "playing" || ls.finish) : (this.phase === "playing" && !p.holed);
    return !!(p && ls && ls.pid === pid && ok && mulligansLeft(this.settings, p.mullHole || 0, p.mulligans || 0) > 0);
  }

  mulligan(pid) {
    if (!this.canMulligan(pid)) return false;
    const p = this.players[pid], ls = this.lastShot;
    if (ls.finish) {   // the tap-in ended the hole: reopen it
      for (const q of this.players) q.scores.pop();
      this.players.forEach((q, i) => { q.devastatorNext = ls.finish.devNext[i]; q.leonNext = (ls.finish.leonNext || [])[i] || false; });
      this.honors = ls.finish.honors;
      this.phase = "playing";
    }
    p.ball = ls.ball; p.lie = ls.lie; p.strokes = ls.strokes; p.mud = ls.mud || 0;
    p.holed = false; p.pickedUp = false;
    p.mullHole = (p.mullHole || 0) + 1;
    p.mulligans = (p.mulligans || 0) + 1;
    this.turn = pid;
    this.lastShot = null;
    return true;
  }

  // ---- auto save: everything needed to carry on the round after the server restarts
  toSave() {
    return { phase: this.phase, holeIdx: this.holeIdx, pos: this.pos, order: this.order, turn: this.turn,
             wind: this.wind, windMph: this.windMph, settings: this.settings, honors: this.honors,
             condSeed: this.condSeed, lastShot: this.lastShot, cond: this.cond, pin: this.course ? this.hole.pin : null,
             players: this.players.map(p => ({ ...p })) };
  }
  async restore(d, courseSpec, courseFile) {
    this.settings = cleanSettings(d.settings);
    this.course = new Course(courseSpec, { colors: false });
    await this.course.prepare();
    for (const h of this.course.holeSpecs) if (h.height_u16_z) { h.height_u16_z = h.terrain_u8_z = "loaded"; }
    this.courseFile = courseFile;
    this.order = d.order; this.pos = d.pos; this.holeIdx = d.holeIdx;
    this.condSeed = d.condSeed ?? null;
    // the hole as it was set up: tees, pin, green speed and firmness
    this.course.forget(this.holeIdx);
    const h = useTees(this.hole, this.settings.tees);
    h.pin = d.pin || h.pins[0];
    this.cond = d.cond || holeConditions(this.settings, () => 0.5);
    applyCond(h, this.cond);
    this.phase = d.phase; this.turn = d.turn; this.wind = d.wind; this.windMph = d.windMph;
    this.honors = d.honors; this.lastShot = d.lastShot || null;
    this.players = d.players.map(p => ({ ...p, connected: false }));
  }

  snapshot() {
    const h = this.course ? this.hole : null;
    return {
      phase: this.phase, hole: this.holeIdx, pin: h ? h.pin : null, turn: this.turn,
      wind: this.wind.map(v => Math.round(v * 1000) / 1000), windMph: this.windMph, settings: this.settings, cond: this.cond || null,
      mulliganFor: this.lastShot && this.canMulligan(this.lastShot.pid) ? this.lastShot.pid : null,
      players: this.players.map(p => ({ id: p.id, name: p.name, client: p.client, scores: p.scores,
        strokes: p.strokes, ball: p.ball, holed: p.holed, lie: p.lie, connected: p.connected, pickedUp: p.pickedUp,
        difficulty: p.difficulty, devastator: p.devastator, devastatorNext: p.devastatorNext,
        mulligans: p.mulligans || 0, mullHole: p.mullHole || 0, mud: p.mud || 0, leon: this.leonShot(p), leonNext: !!p.leonNext })),
      // scores line up with holes: the course hole indexes played, in order
      holes: this.course ? this.order : [],
      pars: this.course ? this.order.map(i => this.course.holeSpecs[i].par) : [],
      courseName: this.course ? this.course.name : "",
      courseFile: this.courseFile,
    };
  }
}
