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

// Weather.  Rain: wet turf (the ball plugs and stops, greens play slower and softer) and mud
// balls: a ball that lands in the fairway or rough may pick up mud, and the next full shot
// with it curves away from the mud.  A ball on the green is marked and cleaned.
// Links Misery: tournament conditions on a seaside links that change hole to hole: lightning
// quick, firm greens (stimp 14.5-16.5), gale-force wind, and squalls of rain that blow
// through on some holes (wet turf, softer greens, mud balls).  It overrides the wind, green
// speed and firmness picks.
export const WEATHER = {
  dry:    { label: "Dry" },
  rain:   { label: "Rain (mud balls)" },
  misery: { label: "Links Misery" },
};
const MISERY_WIND = [20, 22, 25, 27, 30, 32, 35, 38, 40, 45];
export const stimpMu = (stimp) => 0.55 / stimp;   // the green speeds' rolling friction, from the stimp
// The conditions on one hole, drawn with rand() (the game's per-hole condition random, so a
// tournament's holes play the same for everyone).
export function holeConditions(settings, rand) {
  const s = cleanSettings(settings);
  return { ...weatherConditions(s, rand), tour: s.distance === "tour" };
}
function weatherConditions(s, rand) {
  if (s.weather === "misery") {
    const wet = rand() < 0.35;
    const stimp = Math.round((wet ? 13.5 + rand() * 1.5 : 14.5 + rand() * 2) * 2) / 2;
    const windMph = MISERY_WIND[Math.floor(rand() * MISERY_WIND.length)];
    return { wet, stimp, greenMu: stimpMu(stimp), greenGive: wet ? 1.0 : 0.6, windMph,
             label: `${wet ? "Rain squall" : "Dry and hard"} · wind ${windMph} mph · stimp ${stimp}` };
  }
  const g = GREEN_SPEEDS[s.greens], give = GREEN_FIRMNESS[s.firmness].give, choices = WIND_LEVELS[s.wind].mph;
  const windMph = choices[Math.floor(rand() * choices.length)];
  if (s.weather === "rain") {
    const stimp = Math.max(6, g.stimp - 1.5);
    return { wet: true, stimp, greenMu: stimpMu(stimp), greenGive: give * 1.25, windMph, label: "Rain" };
  }
  return { wet: false, stimp: g.stimp, greenMu: g.mu, greenGive: give, windMph, label: "" };
}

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
  match:  { label: "Match play" },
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

// Distances: the game's own club carries, or PGA Tour mode (about 15% past the tour averages)
export const DISTANCES = { standard: { label: "Standard" }, tour: { label: "PGA Tour (15% past tour averages)" } };
export const DEFAULT_SETTINGS = { distance: "standard",  wind: "normal", greens: "medium", firmness: "medium", mulligans: "off", scoring: "stroke", tapins: "off", holes: "all", picked: [], tees: "back", leon: "on", weather: "dry" };

export function cleanSettings(s = {}) {
  s = s || {};
  return { wind: WIND_LEVELS[s.wind] ? s.wind : DEFAULT_SETTINGS.wind,
           greens: GREEN_SPEEDS[s.greens] ? s.greens : DEFAULT_SETTINGS.greens,
           firmness: GREEN_FIRMNESS[s.firmness] ? s.firmness : DEFAULT_SETTINGS.firmness,
           mulligans: MULLIGAN_RULES[s.mulligans] ? s.mulligans : DEFAULT_SETTINGS.mulligans,
           scoring: SCORING[s.scoring] ? s.scoring : DEFAULT_SETTINGS.scoring,
           tapins: TAP_INS[s.tapins] ? String(s.tapins) : DEFAULT_SETTINGS.tapins,
           holes: HOLE_SETS[s.holes] ? s.holes : DEFAULT_SETTINGS.holes,
           tees: typeof s.tees === "string" && /^[a-z]{2,12}$/.test(s.tees) ? s.tees : "back",
           leon: s.leon === "off" ? "off" : "on",
           weather: WEATHER[s.weather] ? s.weather : "dry",
           distance: s.distance === "tour" ? "tour" : "standard",
           picked: [...new Set((Array.isArray(s.picked) ? s.picked : []).map(Number).filter(h => Number.isInteger(h) && h >= 1 && h <= 36))].sort((a, b) => a - b) };
}
export const describeSettings = (s, withMulligans = true) =>
  (s.weather === "misery" ? "Links Misery: gales, stimp 14.5+ greens, squalls, changing every hole"
   : `Wind: ${WIND_LEVELS[s.wind].label} \u00B7 Greens: ${GREEN_SPEEDS[s.greens].label} (stimp ${GREEN_SPEEDS[s.greens].stimp}), ${GREEN_FIRMNESS[s.firmness || "medium"].label.toLowerCase()}` +
     (s.weather === "rain" ? " \u00B7 Rain, mud balls" : "")) +
  (withMulligans ? ` \u00B7 Mulligans: ${s.mulligans === "off" ? "none" : MULLIGAN_RULES[s.mulligans].label.toLowerCase()}` : "") +
  (s.scoring === "skins" ? " \u00B7 Skins game" : s.scoring === "match" ? " \u00B7 Match play" : "") +
  (TAP_INS[s.tapins] && s.tapins !== "off" ? ` \u00B7 Tap-ins inside ${s.tapins} ft` : "") +
  (s.tees && s.tees !== "back" ? ` \u00B7 ${s.tees === "regular" ? "Regular" : s.tees.charAt(0).toUpperCase() + s.tees.slice(1)} tees` : "") +
  (s.leon === "off" ? " \u00B7 No Leon Mode" : "") +
  (s.distance === "tour" ? " \u00B7 PGA Tour distances" : "") +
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

// Match play from the scorecards.  Two players: a singles match.  Four: four-ball, the first two
// players against the last two, each side's better score counting on every hole.  Any other
// number: everyone plays a match against everyone else (round robin), a point for each match
// won and half for a halved one.  A hole goes to the lower score; equal scores halve it.  A
// singles or four-ball match is over once a side is more holes up than there are holes left
// (3 & 2), and is then marked decided so the round ends.  totalHoles: holes in the round.
export function matchResult(players, totalHoles) {
  const n = players.length;
  const name = (ids) => ids.map(i => players[i].name).join(" & ");
  const sideScore = (ids, h) => { const sc = ids.map(i => players[i].scores[h]).filter(v => v !== undefined); return sc.length ? Math.min(...sc) : null; };
  const played = Math.max(0, ...players.map(p => p.scores.length));
  if (n === 2 || n === 4) {
    const sides = n === 2 ? [[0], [1]] : [[0, 1], [2, 3]];
    const holes = [];   // per hole: { winner: 0 | 1 | null, lead } where lead > 0 is side 0 up
    let lead = 0, decidedAt = null;
    for (let h = 0; h < played && decidedAt === null; h++) {
      const a = sideScore(sides[0], h), b = sideScore(sides[1], h);
      const winner = a === null || b === null || a === b ? null : a < b ? 0 : 1;
      lead += winner === 0 ? 1 : winner === 1 ? -1 : 0;
      holes.push({ winner, lead });
      const left = totalHoles - (h + 1);
      if (Math.abs(lead) > left) decidedAt = h;
    }
    const thru = holes.length, left = totalHoles - thru, up = Math.abs(lead), leader = lead > 0 ? 0 : 1;
    const names = sides.map(name);
    let status, result = null;
    if (decidedAt !== null && left > 0) result = status = `${names[leader]} win${sides[leader].length > 1 ? "" : "s"} ${up} & ${left}`;
    else if (thru >= totalHoles) result = status = lead === 0 ? "Match halved" : `${names[leader]} win${sides[leader].length > 1 ? "" : "s"} ${up} up`;
    else if (!thru) status = "All square";
    else status = lead === 0 ? `All square thru ${thru}` : `${names[leader]} ${up} up thru ${thru}${up === left ? " (dormie)" : ""}`;
    return { kind: n === 2 ? "singles" : "fourball", sides, names, holes, lead, decided: result !== null, status, result };
  }
  // round robin: every pair's match over the holes played
  const rec = players.map(() => ({ w: 0, h: 0, l: 0 }));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    let lead = 0;
    for (let h = 0; h < played; h++) {
      const a = players[i].scores[h], b = players[j].scores[h];
      if (a !== undefined && b !== undefined && a !== b) lead += a < b ? 1 : -1;
    }
    if (lead > 0) { rec[i].w++; rec[j].l++; } else if (lead < 0) { rec[j].w++; rec[i].l++; } else { rec[i].h++; rec[j].h++; }
  }
  const pts = rec.map(r => r.w + r.h / 2);
  const order = players.map((p, i) => i).sort((a, b) => pts[b] - pts[a]);
  const status = order.map(i => `${players[i].name} ${pts[i]} pt${pts[i] === 1 ? "" : "s"} (${rec[i].w}-${rec[i].h}-${rec[i].l})`).join("    ");
  return { kind: "robin", records: rec, points: pts, decided: false, status, result: played >= totalHoles ? status : null };
}

// Mulligans a player has left on this hole, given what they've used.
export function mulligansLeft(settings, usedHole, usedRound) {
  const r = MULLIGAN_RULES[cleanSettings(settings).mulligans];
  return Math.max(0, Math.min(r.perHole - usedHole, r.perRound - usedRound));
}
