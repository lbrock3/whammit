// Tournaments: the host fixes the course and conditions (no mulligans), and
// players play their round whenever they like.  The server plays every shot,
// so it writes each player's card to the leaderboard itself as they go.
//
// Saved in DATA_DIR/tournaments.json (DATA_DIR defaults to ./data).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { cleanSettings } from "../shared/settings.js";

const WORDS = ["OPEN", "CUP", "CLASSIC", "INVITE", "SKINS", "MEDAL"];

export class Tournaments {
  constructor(dir) {
    this.file = path.join(dir, "tournaments.json");
    this.dir = dir;
    this.all = new Map();
    this.saveTimer = null;
    try {
      const list = JSON.parse(fs.readFileSync(this.file, "utf8"));
      for (const t of list) {
        // rounds that were being played when the server stopped can't be finished
        for (const e of t.entries) if (e.status === "playing") e.status = "dnf";
        this.all.set(t.code, t);
      }
    } catch (e) {
      if (e.code !== "ENOENT") console.log(`Could not read ${this.file}: ${e.message}`);
    }
  }

  save(now = false) {
    clearTimeout(this.saveTimer);
    const write = () => {
      try {
        fs.mkdirSync(this.dir, { recursive: true });
        const tmp = this.file + ".tmp";
        fs.writeFileSync(tmp, JSON.stringify([...this.all.values()], null, 1));
        fs.renameSync(tmp, this.file);
      } catch (e) { console.log(`Could not save tournaments: ${e.message}`); }
    };
    if (now) write(); else this.saveTimer = setTimeout(write, 300);
  }

  newCode() {
    for (;;) {
      const c = `${WORDS[crypto.randomInt(WORDS.length)]}-${crypto.randomInt(1000, 10000)}`;
      if (!this.all.has(c)) return c;
    }
  }

  usesCourse(file) { for (const t of this.all.values()) if (t.courseFile === file) return true; return false; }

  get(code) {
    return this.all.get(String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^([A-Z]+)(\d+)$/, "$1-$2")) || null;
  }

  create({ name, course, settings, difficulty }) {
    const code = this.newCode();
    const t = {
      code,
      name: String(name || "").replace(/\s+/g, " ").trim().slice(0, 40) || "Tournament",
      courseFile: course.file, courseName: course.name, pars: course.pars,
      settings: { ...cleanSettings(settings), mulligans: "off", scoring: "stroke", tapins: "off", holes: "all", picked: [], tees: "back" },   // official rounds: no mulligans or tap-ins, stroke play
      difficulty: ["wuss", "normal", "bigdawwg"].includes(difficulty) ? difficulty : "any",   // "any" = each player picks
      seed: crypto.randomInt(2 ** 31),                              // same pins and wind for everyone
      hostKey: crypto.randomUUID(),
      created: Date.now(),
      entries: [],
    };
    this.all.set(code, t);
    this.save(true);
    return t;
  }

  // What everyone may see (no host key).
  view(t) {
    const par = t.pars.reduce((a, b) => a + b, 0);
    const entries = t.entries.map(e => {
      const played = e.scores.length, total = e.scores.reduce((a, b) => a + b, 0);
      const parSoFar = t.pars.slice(0, played).reduce((a, b) => a + b, 0);
      return { id: e.id, name: e.name, difficulty: e.difficulty || "normal", status: e.status, scores: e.scores, total, thru: played,
               toPar: total - parSoFar, started: e.started, finished: e.finished || null };
    });
    entries.sort((a, b) => {
      const rank = (e) => e.status === "done" ? 0 : e.status === "playing" ? 1 : 2;
      return rank(a) - rank(b) || (a.status === "done" ? a.total - b.total : a.toPar - b.toPar || b.thru - a.thru) ||
             a.started - b.started;
    });
    return { code: t.code, name: t.name, courseFile: t.courseFile, courseName: t.courseName, pars: t.pars, par,
             settings: t.settings, difficulty: t.difficulty || "any", created: t.created, entries };
  }

  nameTaken(t, name) {
    const n = name.trim().toLowerCase();
    return t.entries.some(e => e.name.trim().toLowerCase() === n);
  }

  addEntry(t, name, difficulty) {
    const e = { id: crypto.randomUUID().slice(0, 8), name, difficulty, status: "playing", scores: [], started: Date.now() };
    t.entries.push(e);
    this.save();
    return e;
  }

  entry(t, id) { return t.entries.find(e => e.id === id) || null; }

  update(t, id, scores, status) {
    const e = this.entry(t, id);
    if (!e || e.status === "done" || e.status === "withdrew") return;
    e.scores = scores.slice();
    if (status) e.status = status;
    if (status === "done") e.finished = Date.now();
    this.save();
  }

  // host only: take a card off the board (lets that name play again)
  remove(t, hostKey, id) {
    if (!t || hostKey !== t.hostKey) return false;
    const n = t.entries.length;
    t.entries = t.entries.filter(e => e.id !== id);
    if (t.entries.length !== n) this.save();
    return t.entries.length !== n;
  }

  deleteTournament(t, hostKey) {
    if (!t || hostKey !== t.hostKey) return false;
    this.all.delete(t.code);
    this.save();
    return true;
  }
}
