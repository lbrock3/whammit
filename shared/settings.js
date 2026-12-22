// Game conditions the host picks in the lobby.

// Wind: each hole draws a speed (mph) from the level's list, in a random direction.
export const WIND_LEVELS = {
  calm:   { label: "Calm",   mph: [0] },
  light:  { label: "Light",  mph: [0, 2, 3, 4, 5, 6] },
  normal: { label: "Normal", mph: [0, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15] },
  strong: { label: "Strong", mph: [10, 12, 14, 15, 16, 18, 20] },
  gale:   { label: "Gale",   mph: [18, 20, 22, 25, 28, 30] },
};

// Green speed: stimpmeter reading and the rolling friction that goes with it.
// Medium (stimp 10) is the speed the putters are rated at; on faster greens
// the same stroke rolls farther and the ball breaks more.
export const GREEN_SPEEDS = {
  slow:       { label: "Slow",       stimp: 8,  mu: 0.069 },
  medium:     { label: "Medium",     stimp: 10, mu: 0.055 },
  fast:       { label: "Fast",       stimp: 12, mu: 0.046 },
  tournament: { label: "Tournament", stimp: 14, mu: 0.039 },
};

// Green firmness (like Links' green hardness): how much the green gives when a
// ball lands.  Soft greens hold shots and let wedges spin back; firm ones make
// long irons release.  give scales the turf's give in the bounce model.
export const GREEN_FIRMNESS = {
  soft:   { label: "Soft",   give: 1.25 },
  medium: { label: "Medium", give: 1.0 },
  firm:   { label: "Firm",   give: 0.75 },
};

// Mulligans: replay your last shot as if it never happened.
// perHole / perRound = how many each player gets (Infinity = no limit).
export const MULLIGAN_RULES = {
  off:       { label: "No mulligans", perHole: 0,        perRound: 0 },
  hole1:     { label: "1 per hole",   perHole: 1,        perRound: Infinity },
  round3:    { label: "3 per round",  perHole: Infinity, perRound: 3 },
  unlimited: { label: "Unlimited",    perHole: Infinity, perRound: Infinity },
};

// Scoring: stroke play (lowest total), or skins (each hole is worth a skin; the one player
// with the lowest score on a hole wins it, and a tied hole carries its skin to the next).
export const SCORING = {
  stroke: { label: "Stroke play" },
  skins:  { label: "Skins" },
};

// Tap-ins (gimmes): a ball that stops this close to the hole is knocked in for one more
// stroke without having to putt it.  Never in tournament rounds.
export const TAP_INS = {
  off: { label: "Off", feet: 0 },
  "1": { label: "Inside 1 ft", feet: 1 },
  "2": { label: "Inside 2 ft", feet: 2 },
  "3": { label: "Inside 3 ft", feet: 3 },
};

// Which holes to play.  "pick" plays the hole numbers in picked (1 = the first hole), in
// course order.  On a course of 9 holes or fewer, front and back both mean all of them.
export const HOLE_SETS = {
  all:   { label: "All holes" },
  front: { label: "Front 9" },
  back:  { label: "Back 9" },
  pick:  { label: "Pick holes..." },
};
// the course hole indexes (0-based) a round plays, given the course's number of holes
export function holeOrder(settings, n) {
  const s = cleanSettings(settings), all = [...Array(n).keys()];
  if (s.holes === "front") return n > 9 ? all.slice(0, 9) : all;
  if (s.holes === "back") return n > 9 ? all.slice(9) : all;
  if (s.holes === "pick") { const k = s.picked.map(h => h - 1).filter(i => i < n); return k.length ? k : all; }
  return all;
}

// Leon Mode: a double bogey or worse earns a penalty on the next tee - the ball has to be hit
// with a Ping Beryllium Copper 5 iron, and it worm-burns along the ground for about 150 yds.
export const LEON_MODE = { on: { label: "On" }, off: { label: "Off" } };
export const LEON_CLUB = "Ping Beryllium Copper 5 iron";

export const DEFAULT_SETTINGS = { wind: "normal", greens: "medium", firmness: "medium", mulligans: "off", scoring: "stroke", tapins: "off", holes: "all", picked: [], tees: "back", leon: "on" };

export function cleanSettings(s = {}) {
  s = s || {};
  return { wind: WIND_LEVELS[s.wind] ? s.wind : DEFAULT_SETTINGS.wind,
           greens: GREEN_SPEEDS[s.greens] ? s.greens : DEFAULT_SETTINGS.greens,
           firmness: GREEN_FIRMNESS[s.firmness] ? s.firmness : DEFAULT_SETTINGS.firmness,
           mulligans: MULLIGAN_RULES[s.mulligans] ? s.mulligans : DEFAULT_SETTINGS.mulligans,
           scoring: SCORING[s.scoring] ? s.scoring : DEFAULT_SETTINGS.scoring,
           tapins: TAP_INS[s.tapins] ? String(s.tapins) : DEFAULT_SETTINGS.tapins,
           holes: HOLE_SETS[s.holes] ? s.holes : DEFAULT_SETTINGS.holes,
           tees: s.tees === "regular" ? "regular" : "back",
           leon: s.leon === "off" ? "off" : "on",
           picked: [...new Set((Array.isArray(s.picked) ? s.picked : []).map(Number).filter(h => Number.isInteger(h) && h >= 1 && h <= 36))].sort((a, b) => a - b) };
}
export const describeSettings = (s, withMulligans = true) =>
  `Wind: ${WIND_LEVELS[s.wind].label} \u00B7 Greens: ${GREEN_SPEEDS[s.greens].label} (stimp ${GREEN_SPEEDS[s.greens].stimp}), ${GREEN_FIRMNESS[s.firmness || "medium"].label.toLowerCase()}` +
  (withMulligans ? ` \u00B7 Mulligans: ${s.mulligans === "off" ? "none" : MULLIGAN_RULES[s.mulligans].label.toLowerCase()}` : "") +
  (s.scoring === "skins" ? " \u00B7 Skins game" : "") +
  (TAP_INS[s.tapins] && s.tapins !== "off" ? ` \u00B7 Tap-ins inside ${s.tapins} ft` : "") +
  (s.tees === "regular" ? " \u00B7 Regular tees" : "") +
  (s.leon === "off" ? " \u00B7 No Leon Mode" : "") +
  (s.holes === "front" ? " \u00B7 Front 9" : s.holes === "back" ? " \u00B7 Back 9" :
   s.holes === "pick" && s.picked && s.picked.length ? ` \u00B7 Holes ${s.picked.join(", ")}` : "");

// Skins from the scorecards: for each finished hole, who won it (or null when tied) and how
// many skins it was worth (1 plus any carried over).  Players without a score on a hole
// (they joined late) don't take part in it.
export function skinsResult(players) {
  const n = Math.max(0, ...players.map(p => p.scores.length));
  const holes = [], totals = Object.fromEntries(players.map(p => [p.id, 0]));
  let carry = 0;
  for (let h = 0; h < n; h++) {
    carry++;
    const sc = players.filter(p => h < p.scores.length).map(p => [p.id, p.scores[h]]);
    const best = Math.min(...sc.map(x => x[1]));
    const low = sc.filter(x => x[1] === best);
    if (low.length === 1 && sc.length > 1) { holes.push({ winner: low[0][0], value: carry }); totals[low[0][0]] += carry; carry = 0; }
    else holes.push({ winner: null, value: carry });
  }
  return { holes, totals, carry };
}

// Mulligans a player has left on this hole, given what they've used.
export function mulligansLeft(settings, usedHole, usedRound) {
  const r = MULLIGAN_RULES[cleanSettings(settings).mulligans];
  return Math.max(0, Math.min(r.perHole - usedHole, r.perRound - usedRound));
}
