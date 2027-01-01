// Ball flight, bounce and roll (yards, seconds).  Runs on the server, which
// is the single source of truth for every shot; the browser only uses the
// club table to suggest clubs.
//
// The model follows what Links 2001 set out to do: a real golf ball, not a
// parabola.
//  * Flight: drag and lift from the ball's speed and spin (Magnus effect),
//    spin that decays in the air, and a spin axis that tilts when the face
//    is open or closed, so hooks and slices curve the way real ones do and
//    react to the wind.  The coefficients are fitted to TrackMan PGA Tour
//    averages (carry, apex and landing angle, driver through wedge): see
//    tools/fit_aero.mjs.
//  * Landing: Penner's model of a spinning ball hitting turf (a rigid bounce
//    against a surface tilted toward the ball by the turf's give), so a
//    driver lands and runs, a 7 iron hops and checks, and a high-spinning
//    wedge can bite and spin back on a firm green.
//  * Roll: a sliding phase (friction turns backspin into roll, or the ball
//    spins back) followed by rolling resistance set by the turf; greens use
//    the stimpmeter.  Slopes pull the ball the whole way.

import { ROUGH, FAIRWAY, GREEN, SAND, WATER, TEE, FRINGE, STRAW, CART, HEATHER, TERRAIN_NAMES, makeRng } from "./course.js";

export const G = 10.73;                 // yd/s^2
const DT = 1 / 90;                      // output sample spacing (s)
const SUB = 2;                          // integration sub-steps per sample
export const CUP_R = 0.059;             // yd (4.25 in cup)
const CAPTURE_SPEED = 1.75;             // yd/s: faster than this and the ball won't stay in
export const MPH = 0.4889;              // yd/s per mph
const YD = 0.9144;                      // m per yd
const BALL_R = 0.021335 / YD;           // ball radius in yd
const MPS_TO_RPM = 60 / (2 * Math.PI);

// Aerodynamics (SI inside), fitted to tour data by tools/fit_aero.mjs.
//  Cd = CD0 + CD1*S + CDV*max(0, 1 - v/75 m/s)   (drag rises as the ball slows)
//  Cl = CLA*S / (CLB + S)                        (lift saturates at high spin)
//  S  = r*omega / v (spin ratio), spin decays exp(-t/TAU)
const RHO = 1.194, MASS = 0.04593, AREA = Math.PI * 0.021335 ** 2;
const KAERO = 0.5 * RHO * AREA / MASS * YD;     // per yard of travel, so accel in yd/s^2 = KAERO*Cd*v_yd^2
const CD0 = 0.151, CD1 = 0.1448, CDV = 0.2847, CLA = 0.4805, CLB = 0.1869, TAU = 35.75;

// name, carry (yd), launch (deg), spin at full swing (rpm), spin loft (deg, sets how much a face error tilts the spin axis)
// Launch and spin follow TrackMan PGA Tour averages; carries are the game's own (a little shorter than the tour).
// The Devastator is a bonus driver, unlocked for one hole by a birdie or better.  An eagle or
// better unlocks the Double Devastator: the same club with DOUBLE_BOOST more power.
export const CLUBS = [
  ["Devastator", 300, 10.5, 2300, 12],
  ["Driver", 250, 11.0, 2700, 14], ["3 Wood", 228, 10.0, 3650, 17], ["5 Wood", 212, 10.5, 4350, 20],
  ["3 Iron", 198, 11.0, 4630, 22], ["4 Iron", 188, 12.0, 4840, 24], ["5 Iron", 178, 13.0, 5360, 27],
  ["6 Iron", 167, 14.5, 6230, 30], ["7 Iron", 156, 16.5, 7100, 33], ["8 Iron", 145, 18.5, 8000, 36],
  ["9 Iron", 133, 21.0, 8650, 39], ["P Wedge", 120, 24.5, 9300, 42], ["S Wedge", 95, 29.0, 10000, 48],
  ["L Wedge", 75, 33.0, 10400, 53],
  // three putters: a full stroke rolls 20, 50 or 100 ft on a flat medium green, so each tick
  // on the meter (10%) is 2, 5 or 10 ft - Links 386 counts 10 ft per mark on the long putter
  ["Short putter", 20 / 3, 0, 0, 0], ["Mid putter", 50 / 3, 0, 0, 0], ["Long putter", 100 / 3, 0, 0, 0],
];
// Spin and launch on a part swing.  With the irons and woods spin scales with ball speed.  A wedge
// keeps more of its spin on a mid-length pitch than it loses in speed: 50-yard pitches measure
// about 6,700 to 8,500 rpm and a tour player's 58-degree wedge from 60 yds about 9,300 (full:
// about 10,400).  On a short pitch it falls away again: pros' 30-yard pitches median 4,660 rpm.
// And a pitch launches higher than the full swing (the 30-yard median: 33 degrees, with the
// club swung steeply down, about 49 degrees of dynamic loft), so it comes down steeply and checks.
export const spinScale = (name, f) => (name.endsWith("Wedge") && f < 1 ? f * (1 + 1.8 * Math.max(0, f - 0.4) * (1 - f)) : f);
export const launchScale = (name, launch, f) => (name.endsWith("Wedge") && f < 1 ? launch + 7 * (1 - Math.max(0.3, f)) : launch);
// A chip's spin follows its launch (TrackMan's chipping study: a low 6-degree chip spins about
// 1,000 rpm, a high 35-degree one about 3,750), a little less on the smallest taps.
export const chipRpm = (launch, f) => Math.max(700, Math.min(3900, 1000 + 95 * (launch - 6))) * (0.7 + 0.3 * Math.min(1, f / 0.35));
// The flop: the face laid wide open, so the ball slides up the face and spins less than a pitch
// of the same speed (a tour pro's 30-yard flop: 51-degree launch, about 4,100 rpm); it stops
// because it falls so steeply, not from spin.
export const FLOP_SPIN = 0.75;
export const FIRST_PUTTER = CLUBS.length - 3;
export const PUTTER = CLUBS.length - 1;            // the long putter
export const isPutter = (c) => c >= FIRST_PUTTER;
// Putters are rated on a medium (stimp 10) green; hole.greenMu holds the speed in play.
export const BASE_GREEN_MU = 0.055;
export const greenMu = (hole) => (hole && hole.greenMu) || BASE_GREEN_MU;
export const putterReach = (club, hole) => CLUBS[club][1] * BASE_GREEN_MU / greenMu(hole);
// the shortest putter that still reaches comfortably
export function suggestPutter(dist, hole = null) {
  for (let i = FIRST_PUTTER; i < CLUBS.length; i++) if (putterReach(i, hole) * 0.85 >= dist) return i;
  return PUTTER;
}
export const DEVASTATOR = 0, DRIVER = 1;
export const DOUBLE_BOOST = 1.15;
// the power multiplier for a club, given the player's Devastator level (0 none, 1, 2 = double)
export const devBoost = (club, level) => (club === DEVASTATOR && level === 2 ? DOUBLE_BOOST : 1);
// PGA Tour mode: every full swing carries about 15% past the tour average (TrackMan's tour
// averages, published 2024: driver 282, 3 wood 249, 5 wood 236, 3 iron 218, 4 iron 209,
// 5 iron 199, 6 iron 188, 7 iron 176, 8 iron 164, 9 iron 152, pitching wedge 142; sand and
// lob wedges about 102 and 82).  The targets below allow for the flight falling a yard or
// three short of a club's nominal carry.  The Devastator keeps its lead over the driver;
// the putters stay as they are.
export const TOUR_CARRY = [375, 327, 289, 273, 253, 242, 231, 217, 203, 190, 176, 163, 118, 94];
export const tourBoost = (club, hole) =>
  (hole && hole.tour && club >= 0 && club < TOUR_CARRY.length ? TOUR_CARRY[club] / CLUBS[club][1] : 1);

// Lies: [spin multiplier, launch change (deg), random spread, ball-speed multiplier].
// The HUD reads slot 3 as the distance multiplier.  Out of the rough, grass gets between
// face and ball: less spin, so the ball comes out as a "flyer" and runs.
export const SURFACE = {
  [TEE]: [1.00, 0, 0.010, 1.00], [FAIRWAY]: [1.00, 0, 0.012, 1.00], [FRINGE]: [0.90, 0, 0.012, 0.97],
  [GREEN]: [1.00, 0, 0.012, 1.00], [ROUGH]: [0.75, 1.5, 0.04, 0.86], [STRAW]: [0.75, 1.0, 0.06, 0.80],
  [SAND]: [0.70, 2.0, 0.05, 0.68], [CART]: [1.00, 0, 0.010, 1.00],
  [HEATHER]: [0.55, 4.0, 0.10, 0.58],   // waist-high heather: you hack it out, short and wild
};
// Augusta National's "second cut" (a course with rough: "second_cut"): perennial ryegrass mown at
// 1 3/8 in, a fairway height plus an inch.  A mild lie: some grass gets between face and ball, so
// a little less spin (a flyer that runs out) and a touch less control, but nearly full distance.
export const SECOND_CUT = [0.82, 0.6, 0.02, 0.96];
const secondCut = (t, hole) => t === ROUGH && hole && hole.rough === "second_cut";
export const lieFor = (t, hole = null) => secondCut(t, hole) ? SECOND_CUT : (SURFACE[t] || SURFACE[ROUGH]);
export const lieName = (t, hole = null) => secondCut(t, hole) ? "Second cut" : TERRAIN_NAMES[t];
const lieOf = lieFor;

// Turf, per surface: Penner contact-angle scale (give), restitution scale, sliding friction,
// rolling resistance (fraction of g).  Greens take their rolling resistance from the stimp.
export const TURF = {
  [GREEN]:   { give: 1.04, rest: 0.80, slide: 0.40, roll: null },   // slide: Penner's green friction, about 0.4
  [FRINGE]:  { give: 1.45, rest: 0.90, slide: 0.36, roll: 0.12 },
  [FAIRWAY]: { give: 1.25, rest: 0.80, slide: 0.32, roll: 0.085 },
  [TEE]:     { give: 1.25, rest: 0.80, slide: 0.32, roll: 0.085 },
  [ROUGH]:   { give: 1.90, rest: 0.55, slide: 0.60, roll: 0.30 },
  [STRAW]:   { give: 1.60, rest: 0.60, slide: 0.55, roll: 0.32 },
  [SAND]:    { give: 3.20, rest: 0.15, slide: 0.90, roll: 0.95 },
  [CART]:    { give: 0.70, rest: 0.95, slide: 0.22, roll: 0.045 },   // concrete: a big bounce and a long run
  [HEATHER]: { give: 2.60, rest: 0.30, slide: 0.85, roll: 0.75 },   // the ball dies where it lands
};
// the second cut is short and even: firmer than ordinary rough, the ball bounces and runs more
const SECOND_CUT_TURF = { give: 1.50, rest: 0.70, slide: 0.42, roll: 0.15 };
const turfOf = (t, hole) => secondCut(t, hole) ? SECOND_CUT_TURF : (TURF[t] || TURF[ROUGH]);
// Rain (hole.wet): soft, wet turf off the greens takes more of the ball's speed when it lands,
// bounces it less and stops it sooner; the greens' wet speed and softness come from the stimp
// and greenGive the game sets.
const WET = new Map();
const turfAt = (t, hole) => {
  const d = turfOf(t, hole);
  if (!hole || !hole.wet || t === GREEN || t === CART) return d;
  if (!WET.has(d)) WET.set(d, { give: d.give * 1.25, rest: d.rest * 0.75, slide: d.slide * 1.15, roll: d.roll === null ? null : d.roll * 1.6 });
  return WET.get(d);
};
// extra rolling resistance (fraction of g per yd/s above PLOW_FROM) for a ball that
// arrived from the air; putts never plow, so the stimp alone sets their speed
export const ROLLING = { plow: 0.6, from: 2.5 };
let PLOW = ROLLING.plow, PLOW_FROM = ROLLING.from;
export function setPlow(p, from = PLOW_FROM) { PLOW = p; PLOW_FROM = from; }
// Green firmness (host setting) scales how much the green gives: soft greens hold, firm ones release.
export const greenGive = (hole) => (hole && hole.greenGive) || 1;

// ------------------------------------------------------------ flight

// v0 (yd/s), launch (deg), spin (rpm), aim = unit vector of start direction,
// tilt = spin-axis tilt (rad, + curves right), wind (yd/s).
function fly(v0, launchDeg, rpm, aim = [0, 1], tilt = 0, wind = [0, 0], z0 = 0, ground = null, record = false) {
  const la = launchDeg * Math.PI / 180;
  const [ax, ay] = aim;
  let vx = v0 * Math.cos(la) * ax, vy = v0 * Math.cos(la) * ay, vz = v0 * Math.sin(la);
  let x = 0, y = 0, z = z0, t = 0;
  const w0 = rpm / MPS_TO_RPM;                              // rad/s
  const pts = record ? [[x, y, z]] : null;
  const [wx, wy] = wind;
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const h = DT / SUB;
  let apex = z0;
  for (let n = 0; n < 14 * 90; n++) {
    for (let s = 0; s < SUB; s++) {
      // wind blows on a ball in the air: weaker near the ground
      const hw = Math.min(1, Math.max(0.35, (z - z0 + 3) / 12));
      const rvx = vx - wx * hw, rvy = vy - wy * hw, rvz = vz;
      const v = Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz) + 1e-9;
      const vm = v * YD;
      const w = w0 * Math.exp(-t / TAU);
      const S = (0.021335 * w) / vm;
      const cd = CD0 + CD1 * S + CDV * Math.max(0, 1 - vm / 75);
      const cl = CLA * S / (CLB + S);
      const k = KAERO * v;                                   // times Cd*v_vec gives yd/s^2
      // lift is perpendicular to the velocity: "up" (backspin) rotated by the spin-axis tilt
      const hv = Math.sqrt(rvx * rvx + rvy * rvy) + 1e-9;
      const ux = -rvz * rvx / hv / v, uy = -rvz * rvy / hv / v, uz = hv / v;   // up, normal to v
      const rx = rvy / hv, ry = -rvx / hv;                                      // right of travel
      const lx = ct * ux + st * rx, ly = ct * uy + st * ry, lz = ct * uz;
      const axx = -k * cd * rvx + k * cl * v * lx;
      const ayy = -k * cd * rvy + k * cl * v * ly;
      const azz = -k * cd * rvz + k * cl * v * lz - G;
      vx += axx * h; vy += ayy * h; vz += azz * h;
      x += vx * h; y += vy * h; z += vz * h; t += h;
    }
    apex = Math.max(apex, z);
    if (record) pts.push([x, y, z]);
    const gz = ground ? ground(x, y) : 0;
    if (vz < 0 && z <= gz) {
      if (record) pts[pts.length - 1] = [x, y, gz];
      return { pts, vel: [vx, vy, vz], end: [x, y, gz], t, rpm: rpm * Math.exp(-t / TAU), apex: apex - z0 };
    }
  }
  return { pts, vel: [vx, vy, vz], end: [x, y, z], t, rpm: rpm * Math.exp(-t / TAU), apex: apex - z0 };
}

// Trajectory: low (a punch: lower launch, less spin, a little shorter, runs out and rides
// under the wind) or high (higher launch, more spin, lands steep and stops).  Full power with
// any trajectory carries `carry` times the club's normal distance.
export const TRAJ = {
  "-1": { name: "Low", launch: 0.72, spin: 0.75, carry: 0.94 },
  "0": { name: "Normal", launch: 1, spin: 1, carry: 1 },
  "1": { name: "High", launch: 1.25, spin: 1.15, carry: 0.98 },
  // the punch (irons and wedges): ball back in the stance, hands ahead, a three-quarter
  // swing - it comes out about half as high with little spin, stays under the wind and
  // branches, and lands running
  "-2": { name: "Punch", launch: 0.5, spin: 0.55, carry: 0.8 },
};
export const PUNCH = -2, IRON_MIN = 4;   // the 3 iron (club 4) through the lob wedge
export const punchOk = (club) => club >= IRON_MIN && club < FIRST_PUTTER;
export const cleanTraj = (t) => { const r = Math.round(Number(t)); return [-2, -1, 1].includes(r) ? r : 0; };
export const trajCarry = (t) => TRAJ[String(cleanTraj(t))].carry;

// Each club: carry as a function of ball speed (spin scales with speed, launch stays put),
// so the swing meter's power maps linearly onto carry.  One table per trajectory.
const TABLES = {};
export function clubTable(traj = 0) {
  traj = cleanTraj(traj);
  if (TABLES[traj]) return TABLES[traj];
  const T = TRAJ[String(traj)];
  return (TABLES[traj] = CLUBS.map(([name, carry, launch0, rpm0]) => {
    if (name.endsWith("putter")) return null;
    const launch = Math.min(52, launch0 * T.launch), rpm = rpm0 * T.spin;
    // find the full-swing ball speed that carries `carry`
    let lo = 20, hi = 140;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const { end } = fly(mid, launch, rpm);
      if (Math.hypot(end[0], end[1]) < carry) lo = mid; else hi = mid;
    }
    const vFull = (lo + hi) / 2;
    const speeds = [], carries = [];
    let best = 0;
    for (let k = 0; k <= 70; k++) {
      const f = 0.04 + (1.3 - 0.04) * k / 70;     // covers 120% swings
      const v = vFull * f;
      const { end } = fly(v, launchScale(name, launch, f), rpm * spinScale(name, f));
      best = Math.max(best, Math.hypot(end[0], end[1]));
      speeds.push(f); carries.push(best);
    }
    // beyond a 130% swing (the Double Devastator, and PGA Tour mode's longer swings)
    // (kept only while the carry still grows: past its longest carry a club balloons, so a
    // swing asking for more is flown at the speed of that longest carry)
    for (let f = 1.32; f <= 2.2; f += 0.02) {
      const { end } = fly(vFull * f, launchScale(name, launch, f), rpm * spinScale(name, f));
      const c = Math.hypot(end[0], end[1]);
      if (c <= best + 0.05) break;
      best = c; speeds.push(f); carries.push(best);
    }
    return { speeds, carries, carry, vFull, rpm, launch };
  }));
}

function interp(x, xs, ys) {
  if (x <= xs[0]) return ys[0] * x / Math.max(xs[0], 1e-9);
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) {
      const t = (x - xs[i - 1]) / ((xs[i] - xs[i - 1]) || 1e-9);
      return ys[i - 1] + t * (ys[i] - ys[i - 1]);
    }
  }
  return ys[ys.length - 1];
}

// swing fraction of a full shot (ball speed and spin scale together)
function speedFrac(club, power, traj = 0) {
  const { speeds, carries, carry } = clubTable(traj)[club];
  return interp(carry * trajCarry(traj) * power, carries, speeds);
}

export function suggestClub(dist, lie, hasDevastator = false, hole = null) {
  if (lie === GREEN) return suggestPutter(dist, hole);
  const mult = lieOf(lie, hole)[3];
  let best = null;
  for (let i = 0; i < FIRST_PUTTER; i++) {
    if ((i === DRIVER || i === DEVASTATOR) && lie !== TEE) continue;
    if (i === DEVASTATOR && !hasDevastator) continue;
    if (best === null || CLUBS[i][1] * tourBoost(i, hole) * mult * 1.04 >= dist) best = i;
  }
  return best;
}

// The club for a full shot of `dist` yards, as it plays today: each club's full-power carry is
// flown from the ball along the aim in the wind, from the lie (rough, sand, pine straw, a
// sidehill or a buried-face bunker all cost distance) and over the ground (uphill or down),
// trees left out.  The shortest club that carries far enough is chosen.
export function suggestClubFor(hole, ball, yaw, dist, wind = [0, 0], hasDevastator = false) {
  const lie = hole.terrainAt(ball[0], ball[1]);
  if (lie === GREEN) return suggestPutter(dist, hole);
  const open = Object.create(hole); open.treesNear = () => [];
  let best = null, longest = null, longestCarry = -1, swCarry = null;
  for (let i = 0; i < FIRST_PUTTER; i++) {
    if ((i === DRIVER || i === DEVASTATOR) && lie !== TEE) continue;
    if (i === DEVASTATOR && !hasDevastator) continue;
    const r = simulateShot(open, ball, yaw, i, 1, 0, wind, 0, 0, 0);
    if (i === SW_CLUB) swCarry = r.carry;
    if (r.carry > longestCarry) { longestCarry = r.carry; longest = i; }
    if (r.carry * 1.03 >= dist) best = i;
  }
  // out of a bunker the sand wedge is the club, whenever it can reach (the lob wedge's or an
  // iron's suggestion is only kept for a fairway bunker too far for it)
  if (lie === SAND && swCarry !== null && swCarry * 1.03 >= dist) return SW_CLUB;
  return best === null ? longest : best;
}
const SW_CLUB = CLUBS.findIndex(c => c[0] === "S Wedge");

// ------------------------------------------------------------ full shot

// accuracy: the snap miss after difficulty (+ = early = hook left, - = late = slice right).
// A miss closes or opens the face: the ball starts that way and the spin axis tilts the same way,
// more with long clubs (little spin loft) than with wedges.
// shape: Links 386's Draw / Straight / Fade.  -1 = draw (starts right of the aim line and
// curves back left), +1 = fade (starts left, curves right), 0 = straight.
// Codes on the wire: -2 hook, -1 draw, 0 straight, 1 fade, 4 slice (2 chip, 3 worm burner, 5 flop).
// A hook starts well right and bends hard left, low with less spin, so it runs; a slice starts
// left and peels away right, higher with more spin, so it comes up short.
export const HOOK = -2, SLICE = 4, FLOP = 5, WEDGE_MIN = 11;   // flops: pitching, sand and lob wedges
export const curveOf = (shape) => shape === SLICE ? 3.6 : shape === HOOK ? -4.4 : Math.max(-1, Math.min(1, Math.round(shape) || 0));
export const SHAPE_START = 1.8, SHAPE_TILT = 0.13;
export const SIDEHILL = 1.6, SIDEHILL_START = 0.36;
export const MUD_TILT = 0.2;   // spin-axis tilt (rad) from a full mud ball: about a slice's worth on a long iron
// the lie's slope square to the aim (rise per yard to the right; + = ball above your feet) and
// along it (+ = uphill), capped at 15%
export function sideSlope(hole, x, y, yaw) {
  const [gx, gy] = hole.gradientAt(x, y);
  return Math.max(-0.15, Math.min(0.15, gx * Math.cos(yaw) - gy * Math.sin(yaw)));
}
export function upSlope(hole, x, y, yaw) {
  const [gx, gy] = hole.gradientAt(x, y);
  return Math.max(-0.15, Math.min(0.15, gx * Math.sin(yaw) + gy * Math.cos(yaw)));
}
export const CHIP_SPEED = 0.42, FLOP_SPEED = 0.62;   // a full chip's ball speed, as a share of the club's full swing     // spin-axis tilt (rad) per unit of side slope
export function launchFor(club, accuracy, shape = 0) {
  const acc = Math.max(-45, Math.min(45, accuracy));
  shape = curveOf(shape);   // (2 = chip and 5 = flop are handled before here)
  const face = -acc * 0.20;                         // face angle to target, deg (+ = open/right)
  const path = -acc * 0.06;                         // club path follows a little
  const start = (0.8 * face + 0.2 * path - SHAPE_START * shape) * Math.PI / 180;
  const ftp = face - path;                          // face to path, deg
  const sl = CLUBS[club][4] || 30;
  const tilt = Math.atan2(ftp, sl) * 0.8 + SHAPE_TILT * shape;   // spin-axis tilt, rad (+ = slice)
  return { start, tilt };
}

// mud: a mud ball (rain), -1..1: the side the mud is on; the ball curves away from it
// (+ = mud on the left, it moves right) and flies a little shorter.  Ignored for putts and
// off the tee or green, where the ball is clean.
export function simulateShot(hole, start, yaw, club, power, accuracy, wind, seed = 0, shape = 0, traj = 0, mud = 0) {
  const rng = makeRng(seed);
  const res = { path: [], end: null, outcome: "ok", penalty: 0, carry: 0, total: 0, lie: null, hitTree: false };
  const [sx, sy] = start;
  let lie = hole.terrainAt(sx, sy);
  if (lie === null) lie = ROUGH;
  const gz0 = hole.heightAt(sx, sy);
  const ax = Math.sin(yaw), ay = Math.cos(yaw);
  if (isPutter(club)) return putt(hole, start, yaw, power, accuracy, res, club);

  if (shape === 3) return wormBurner(hole, start, yaw, power, accuracy, rng, res);
  const [name] = CLUBS[club];
  if (shape !== 2 && shape !== FLOP) power *= tourBoost(club, hole);   // chips and flops stay the same
  if (shape === 2 || shape === FLOP) traj = 0;        // a chip or a flop has its own flight
  if (shape === FLOP && club < WEDGE_MIN) shape = 0;
  traj = cleanTraj(traj);
  if (traj === PUNCH && !punchOk(club)) traj = -1;
  const tab = clubTable(traj)[club];
  if (lie === TEE || lie === GREEN) mud = 0;
  mud = Math.max(-1, Math.min(1, Number(mud) || 0));
  let [spinMult, dLaunch, jitter, mult] = lieOf(lie, hole);
  const explode = lie === SAND && (name === "S Wedge" || name === "L Wedge");
  if (explode) { mult = 0.85; spinMult = 0.55; dLaunch = 4; }
  const pwr = Math.max(0.02, power * mult * (1 - 0.05 * Math.abs(mud)) * (1 + rng.uniform(-jitter, jitter)));
  // Links 386's Chip: a short, low, punchy swing - the meter runs the same, but a full chip
  // only goes a third of the club's speed, launches lower and spins less, so it lands and runs.
  // Pick the distance with the club (a lob wedge chip barely rolls, a 7 iron chip runs).
  const chip = shape === 2, flop = shape === FLOP;
  // the flop: the face laid wide open and a full, fast swing - the ball pops almost straight
  // up, lands steep and soft and stops; about half the wedge's distance at full power
  // (a chip's distance grows more slowly at the bottom of the meter, so a 5-yard chip is a
  // comfortable quarter swing rather than a flick of a few per cent)
  const f = chip ? CHIP_SPEED * Math.min(1.1, 0.82 + 0.03 * (13 - club)) * Math.pow(pwr, 0.75) : flop ? FLOP_SPEED * Math.sqrt(pwr) : speedFrac(club, pwr, traj);   // chip distance roughly follows the power
  const v0 = tab.vFull * f;
  const curve = curveOf(shape), wild = Math.abs(curve) > 1.5;
  const launch = flop ? Math.min(66, (tab.launch + dLaunch) * 1.75) : (chip ? (tab.launch + dLaunch) * 0.75 : launchScale(name, tab.launch, f) + dLaunch) + (wild ? (curve > 0 ? 1.5 : -1.5) : 0);
  const baseRpm = chip ? chipRpm(launch, f) * (tab.rpm / CLUBS[club][3]) : flop ? tab.rpm * f * FLOP_SPIN : tab.rpm * spinScale(name, f);   // (tab.rpm / full: the trajectory's spin change)
  const rpm = baseRpm * spinMult * (wild ? (curve > 0 ? 1.18 : 0.8) : 1) * (1 + rng.uniform(-0.04, 0.04));

  let { start: off, tilt } = launchFor(club, chip ? accuracy * 0.5 : flop ? accuracy * 0.8 : accuracy, chip || flop ? 0 : shape);
  // Sidehill lies, as in Links 386: with the ball above your feet (ground rising to the right
  // of the aim line, for a right-hander) the face sits closed, so the ball starts left and
  // draws; below your feet it starts right and fades.  About 8 yards on a 150-yard shot from a
  // 4% side slope; half that for a chip or a flop.
  if (lie !== TEE) {
    const side = sideSlope(hole, sx, sy, yaw) * (chip || flop ? 0.5 : 1);
    tilt -= SIDEHILL * side;
    off -= SIDEHILL_START * side;
  }
  if (mud) { tilt += MUD_TILT * mud * (chip || flop ? 0.4 : 1); off += 0.012 * mud; }
  const ca = Math.cos(off), sa = Math.sin(off);
  const aim = [ax * ca + ay * sa, -ax * sa + ay * ca];
  const ground = (x, y) => hole.inside(sx + x, sy + y) ? hole.heightAt(sx + x, sy + y) : -50;
  const fl = fly(v0, launch, rpm, aim, tilt, wind, gz0, ground, true);
  let path = fl.pts.map(([x, y, z]) => [sx + x, sy + y, z]);
  let vel = fl.vel;
  let hit = treeCheck(hole, path, vel, rng, res);
  path = hit.path; vel = hit.vel;
  res.path = path;
  const [lx, ly, lz] = path[path.length - 1];
  res.carry = Math.hypot(lx - sx, ly - sy);
  // backspin at landing, about the horizontal axis square to travel (tree hits kill it)
  const spinIn = res.hitTree ? 0 : fl.rpm * Math.cos(tilt) / MPS_TO_RPM;
  afterLanding(hole, res, [lx, ly, lz], vel, start, spinIn);
  return res;
}

// Leon Mode's worm burner: thinned off the bottom of the face, it never gets more than a foot
// or two off the ground - a few skips, then it scuttles along the turf and dies about `dist`
// yards out (power is the distance here).  Rough and pine straw grab it, a bunker or the water
// stops it, a tree trunk in the way knocks it back.  A mistimed snap still pulls it left or
// right, and it curls a little the same way.
function wormBurner(hole, start, yaw, dist, accuracy, rng, res) {
  const [sx, sy] = start;
  const { start: off } = launchFor(6, accuracy * 0.6, 0);
  let dir = yaw + off;
  const curl = -off * 0.9 / Math.max(60, dist);          // rad per yd: keeps going the way it started
  const D = Math.max(20, dist) * 1.05, v0 = Math.sqrt(2 * 4.2 * D) * 1.0;   // constant drag, yd/s
  const dec = v0 * v0 / (2 * D);
  let x = sx, y = sy, v = v0, s = 0, budget = D;
  const path = [[x, y, hole.heightAt(x, y)]];
  // skips: short low hops over the first third
  const hops = [];
  for (let k = 0, a = 0, len = 9 + rng.uniform(0, 5), h = 0.55; k < 5 && a < D * 0.35; k++, a += len, len *= 0.72, h *= 0.6) hops.push([a, a + len, h]);
  for (let i = 0; i < 4000 && v > 0.05; i++) {
    const step = v * DT;
    const ter = hole.terrainAt(x, y);
    const drag = ter === HEATHER ? 2.5 : ter === ROUGH || ter === STRAW ? 1.15 : 1;
    v = Math.max(0, v - dec * drag * DT);
    dir += curl * step;
    x += Math.sin(dir) * step; y += Math.cos(dir) * step; s += step;
    let z = hole.inside(x, y) ? hole.heightAt(x, y) : -50;
    for (const [a, b, h] of hops) if (s > a && s < b) { const t = (s - a) / (b - a); z += 4 * h * t * (1 - t); }
    path.push([x, y, z]);
    if (!hole.inside(x, y) || hole.terrainAt(x, y) === WATER) break;
    if (hole.terrainAt(x, y) === SAND && s > 3) break;          // buries itself in the face of the bunker
    // a tree trunk in the way: knocked back a few yards
    let hit = false;
    for (const ti of hole.treesNear(x, y)) {
      const [tx, ty] = hole.trees[ti];
      if (Math.hypot(x - tx, y - ty) < 0.6 && s > 4) { hit = true; break; }
    }
    if (hit) {
      res.hitTree = true;
      const back = Math.min(6, v * 0.25);
      for (let k = 1; k <= 12; k++) { const t = k / 12; const bx = x - Math.sin(dir) * back * t, by = y - Math.cos(dir) * back * t; path.push([bx, by, hole.heightAt(bx, by)]); }
      [x, y] = path[path.length - 1];
      break;
    }
  }
  res.path = path;
  res.carry = 8;
  if (checkHazard(hole, res, x, y, start)) { res.total = Math.hypot(x - sx, y - sy); return res; }
  const [px, py] = hole.pin;
  if (Math.hypot(x - px, y - py) < CUP_R * 2) { res.outcome = "holed"; res.end = hole.pin.slice(); path.push([px, py, hole.heightAt(px, py) - 0.1]); }
  else res.end = [x, y];
  res.total = Math.hypot(x - sx, y - sy);
  res.lie = res.outcome === "holed" ? GREEN : hole.terrainAt(...res.end);
  return res;
}

function dropFrom(hole, path, x, y, z, vx, vy, vz) {
  for (let k = 0; k < 2000; k++) {
    vz -= G * DT; x += vx * DT; y += vy * DT; z += vz * DT;
    const gz = hole.inside(x, y) ? hole.heightAt(x, y) : -50;
    if (z <= gz) { path.push([x, y, gz]); break; }
    path.push([x, y, z]);
  }
  return { path, vel: [vx, vy, vz] };
}

function treeCheck(hole, path, vel, rng, res) {
  for (let i = 6; i < path.length; i++) {
    const [x, y, z] = path[i];
    for (const ti of hole.treesNear(x, y)) {
      const [tx, ty, th, rad, kind] = hole.trees[ti];
      const d = Math.hypot(x - tx, y - ty);
      if (d > rad * 0.85) continue;
      const gz = hole.heightAt(tx, ty);
      const lo = gz + (kind === 0 ? th * 0.45 : kind === 3 ? 0 : kind === 4 ? th * 0.05 : kind === 8 ? th * 0.12 : kind === 9 ? 0 : th * 0.25);   // azalea bushes and spruces are leafy to the ground
      if (z > lo && z < gz + th) {
        if (rng.random() < 0.55) {
          res.hitTree = true;
          const ang = rng.uniform(0, 2 * Math.PI), sp = rng.uniform(1, 5);
          return dropFrom(hole, path.slice(0, i + 1), x, y, z, Math.cos(ang) * sp, Math.sin(ang) * sp, -2);
        }
      } else if (z < lo && d < 0.6 && rng.random() < 0.7) {
        res.hitTree = true;
        const p5 = path[Math.max(0, i - 4)];
        const dx = x - p5[0], dy = y - p5[1], n = Math.hypot(dx, dy) + 1e-9;
        return dropFrom(hole, path.slice(0, i + 1), x, y, z, -dx / n * 6, -dy / n * 6, 2);
      }
    }
  }
  return { path, vel };
}

function checkHazard(hole, res, x, y, start) {
  if (!hole.inside(x, y)) {
    res.outcome = "woods"; res.penalty = 1;
    let last = start;
    for (const [px, py] of res.path) if (hole.inside(px, py)) last = [px, py];
    res.end = [Math.min(Math.max(last[0], 4), hole.W - 4), Math.min(Math.max(last[1], 4), hole.L - 4)];
    if (hole.terrainAt(...res.end) === WATER) res.end = start.slice();
    res.lie = hole.terrainAt(...res.end);
    return true;
  }
  if (hole.terrainAt(x, y) === WATER) {
    res.outcome = "water"; res.penalty = 1;
    res.end = waterDrop(hole, res.path, start);
    res.lie = hole.terrainAt(...res.end);
    return true;
  }
  return false;
}

function waterDrop(hole, path, start) {
  let last = null;
  for (const [x, y] of path) if (hole.inside(x, y) && hole.terrainAt(x, y) !== WATER) last = [x, y];
  if (!last) return start.slice();
  const [px, py] = hole.pin, [lx, ly] = last;
  const d = Math.hypot(px - lx, py - ly) + 1e-9;
  for (let k = 4; k < 40; k++) {
    const t = k * 0.5, cx = lx - (px - lx) / d * t, cy = ly - (py - ly) / d * t;
    if (hole.inside(cx, cy) && hole.terrainAt(cx, cy) !== WATER) return [cx, cy];
  }
  return last;
}

// ------------------------------------------------------------ bounce

// Penner's bounce of a spinning ball on turf.  v = incoming velocity (yd/s),
// n = surface normal, wb = backspin (rad/s, about the axis square to travel),
// returns the outgoing velocity and backspin.
export function penner(v, n, wb, turf, give = 1) {
  const [vx, vy, vz] = v, [nx, ny, nz] = n;
  const vn = vx * nx + vy * ny + vz * nz;                    // < 0 coming in
  let tx = vx - vn * nx, ty = vy - vn * ny, tz = vz - vn * nz;
  const vt = Math.hypot(tx, ty, tz);
  if (vt > 1e-6) { tx /= vt; ty /= vt; tz /= vt; } else { tx = 0; ty = 1; tz = 0; }
  // the axis square to the plane of incidence, to carry the side motion through
  const sx = ty * nz - tz * ny, sy = tz * nx - tx * nz, sz = tx * ny - ty * nx;
  const vs = vx * sx + vy * sy + vz * sz;
  const speed = Math.hypot(vx, vy, vz) * YD;                 // m/s
  const theta = Math.atan2(-vn, vt) * 180 / Math.PI;         // incidence from the surface, deg
  // the turf gives under the ball: bounce off a surface tilted back toward it (Penner 2002).
  // Penner fitted the tilt to full shots, where it grows with landing speed; a soft pitch
  // still sinks into the turf, so below full-shot speeds it falls off only as speed^0.3
  // (linear made a 50-yard pitch skid on like a putt instead of checking).
  const sf = speed >= 18.6 ? speed / 18.6 : Math.pow(speed / 18.6, 0.3);
  const thc = Math.min(40, 15.4 * sf * (theta / 44.4) * turf.give * give) * Math.PI / 180;
  const c = Math.cos(thc), s = Math.sin(thc);
  let ux = vt * c + vn * s;                                  // along the tilted surface
  let uy = vn * c - vt * s;                                  // into it (< 0)
  const sm = Math.min(speed, 20.7);
  const e = Math.max(0.04, Math.min(0.6, (0.510 - 0.0375 * sm + 0.000903 * sm * sm) * turf.rest));
  const mu = turf.slide;
  const slip = ux + BALL_R * wb;                             // contact-point speed
  const J = mu * (1 + e) * Math.abs(uy);
  let ox, ow;
  if (J < (2 / 7) * Math.abs(slip)) {                        // slides all the way through
    ox = ux - J * Math.sign(slip);
    ow = wb - 2.5 * J * Math.sign(slip) / BALL_R;
  } else {                                                   // grips: leaves rolling
    ox = (5 * ux - 2 * BALL_R * wb) / 7;
    ow = -ox / BALL_R;
  }
  const oy = -e * uy;
  // back to the real surface
  const outT = ox * c - oy * s, outN = ox * s + oy * c;
  const keepSide = 0.7;
  return {
    v: [outT * tx + outN * nx + vs * keepSide * sx, outT * ty + outN * ny + vs * keepSide * sy, outT * tz + outN * nz + vs * keepSide * sz],
    wb: ow,
  };
}

function normalAt(hole, x, y) {
  const [gx, gy] = hole.gradientAt(x, y);
  const nl = Math.sqrt(gx * gx + gy * gy + 1);
  return [-gx / nl, -gy / nl, 1 / nl];
}

function afterLanding(hole, res, land, vel, start, wb) {
  let [x, y, z] = land;
  if (checkHazard(hole, res, x, y, start)) { res.total = res.carry; return; }
  let [vx, vy, vz] = vel;
  const [px, py] = hole.pin;
  if (Math.hypot(x - px, y - py) < CUP_R * 1.5 && Math.abs(vz) < 18) {
    res.outcome = "holed"; res.end = hole.pin.slice();
    res.path.push([px, py, hole.heightAt(px, py) - 0.1]);
    res.total = res.carry; return;
  }
  for (let bounces = 0; ; bounces++) {
    const ter = hole.terrainAt(x, y);
    const turf = turfAt(ter, hole);
    const n = normalAt(hole, x, y);
    const out = penner([vx, vy, vz], n, wb, turf, ter === GREEN ? greenGive(hole) : 1);
    [vx, vy, vz] = out.v; wb = out.wb;
    const vnOut = vx * n[0] + vy * n[1] + vz * n[2];
    if (vnOut < 0.9 || bounces > 8) break;                    // too small a hop to leave the turf
    for (let k = 0; k < 2000; k++) {
      vz -= G * DT; x += vx * DT; y += vy * DT; z += vz * DT;
      if (!hole.inside(x, y)) {
        res.path.push([x, y, z]);
        checkHazard(hole, res, x, y, start);
        res.total = Math.hypot(x - start[0], y - start[1]);
        return;
      }
      const gz = hole.heightAt(x, y);
      if (z <= gz) { z = gz; res.path.push([x, y, z]); break; }
      res.path.push([x, y, z]);
    }
    if (checkHazard(hole, res, x, y, start)) { res.total = Math.hypot(x - start[0], y - start[1]); return; }
    if (ter === SAND && hole.terrainAt(x, y) === SAND && bounces >= 0) { vx *= 0.3; vy *= 0.3; vz = 0; break; }
  }
  // spin vector for the ground phase: backspin about the horizontal axis square to travel
  const hs = Math.hypot(vx, vy) + 1e-9;
  roll(hole, res, x, y, vx, vy, start, wb * vy / hs, -wb * vx / hs, true);
}

// ------------------------------------------------------------ ground

// The ball on the ground.  (wx, wy) = horizontal spin (rad/s); the contact point slides at
// v + w x (-R z).  While it slides, friction trades speed for spin (or spins it back); once it
// rolls, rolling resistance and the slope take over.
function roll(hole, res, x, y, vx, vy, start, wx = null, wy = null, plow = false) {
  const [px, py] = hole.pin;
  if (wx === null) { wx = -vy / BALL_R; wy = vx / BALL_R; }   // a putt: rolling from the start
  let t = 0, step = 0;
  let rolling = false, bounced = false;
  while (t < 40) {
    const ter = hole.terrainAt(x, y);
    if (ter === null || ter === WATER) {
      res.path.push([x, y, hole.heightAt(x, y)]);
      checkHazard(hole, res, x, y, start);
      res.total = Math.hypot(x - start[0], y - start[1]);
      return;
    }
    const turf = turfAt(ter, hole);
    // Rolling resistance: the stimp (greens) or the turf's own value, plus "plowing" for a
    // ball that came down from the air and is still running fast: it digs into the grass,
    // so approach shots release a few yards, as in Links 2001.
    const spd = Math.hypot(vx, vy);
    const mu = (ter === GREEN ? greenMu(hole) : turf.roll) + (plow ? PLOW * Math.max(0, spd - PLOW_FROM) : 0);
    const [gx, gy] = hole.gradientAt(x, y);
    // contact-point slip
    const ux = vx - BALL_R * wy, uy = vy + BALL_R * wx;
    const slipSp = Math.hypot(ux, uy);
    if (!rolling && slipSp > 0.15) {
      // sliding: full slope pull, kinetic friction on the contact point
      const f = turf.slide * G;
      const ex = ux / slipSp, ey = uy / slipSp;
      const ax = -G * gx - f * ex, ay = -G * gy - f * ey;
      vx += ax * DT; vy += ay * DT;
      wx += -2.5 * f * ey / BALL_R * DT;
      wy += 2.5 * f * ex / BALL_R * DT;
      // sliding also feels the turf drag
      const sp = Math.hypot(vx, vy);
      if (sp > 1e-6) { const d = Math.min(sp, mu * G * DT * 0.5); vx -= vx / sp * d; vy -= vy / sp * d; }
    } else {
      rolling = true;
      let sp = Math.hypot(vx, vy);
      const sax = -G * gx * 5 / 7, say = -G * gy * 5 / 7;
      if (sp < 0.05) {
        if (Math.hypot(sax, say) < mu * G * 1.15) break;
        sp = 1e-6;
      }
      const fr = mu * G;
      const ax = sax - fr * vx / Math.max(sp, 1e-6), ay = say - fr * vy / Math.max(sp, 1e-6);
      const nvx = vx + ax * DT, nvy = vy + ay * DT;
      if (sp > 0.05 && nvx * vx + nvy * vy < 0 && Math.hypot(sax, say) < fr) break;
      vx = nvx; vy = nvy;
    }
    const ox = x, oy = y;
    x += vx * DT; y += vy * DT; t += DT;
    const v = Math.hypot(vx, vy);
    // closest the ball came to the hole during this step (a fast ball covers more than the cup's width)
    const sx = x - ox, sy = y - oy, sl = sx * sx + sy * sy;
    const u = sl > 0 ? Math.max(0, Math.min(1, ((px - ox) * sx + (py - oy) * sy) / sl)) : 1;
    const cx = ox + sx * u, cy = oy + sy * u, d = Math.hypot(cx - px, cy - py);
    if (d < CUP_R + 0.01 && v < CAPTURE_SPEED) {
      res.outcome = "holed";
      res.path.push([px, py, hole.heightAt(px, py) - 0.1]);
      res.end = hole.pin.slice();
      res.total = Math.hypot(px - start[0], py - start[1]);
      return;
    }
    if (!bounced && d < CUP_R * 0.8 && v >= CAPTURE_SPEED) {
      // far too hard: the ball drops in, hits the back of the cup and pops up and out,
      // knocked a little sideways by how far off centre it came in
      bounced = true;
      res.bounceOut = true;
      const dir = Math.atan2(vx, vy);
      const side = ((cx - px) * Math.cos(dir) - (cy - py) * Math.sin(dir)) / CUP_R;   // -1..1 across the cup
      const out = dir + side * 0.45, sp = v * 0.45;
      res.path.push([cx, cy, hole.heightAt(cx, cy) - 0.03]);
      // the hop: up off the back edge, a couple of inches high, landing just past the hole
      const hopH = Math.min(0.09, 0.025 + 0.008 * v), hopL = Math.min(0.6, 0.12 + 0.06 * v);
      const bx0 = px + Math.sin(dir) * CUP_R, by0 = py + Math.cos(dir) * CUP_R;
      for (let k = 1; k <= 8; k++) {
        const f = k / 8, hx = bx0 + Math.sin(out) * hopL * f, hy = by0 + Math.cos(out) * hopL * f;
        res.path.push([hx, hy, hole.heightAt(hx, hy) + hopH * 4 * f * (1 - f)]);
      }
      x = bx0 + Math.sin(out) * hopL; y = by0 + Math.cos(out) * hopL;
      vx = Math.sin(out) * sp; vy = Math.cos(out) * sp;
      rolling = true; t += 0.15;
      continue;
    }
    if (Math.hypot(x - px, y - py) < CUP_R && v < 3.0) {      // catches the lip
      const ang = Math.atan2(y - py, x - px);
      vx += Math.cos(ang) * 0.4; vy += Math.sin(ang) * 0.4;
      vx *= 0.92; vy *= 0.92;
    }
    if (++step % 3 === 0) res.path.push([x, y, hole.heightAt(x, y)]);
  }
  res.path.push([x, y, hole.heightAt(x, y)]);
  res.end = [x, y];
  res.lie = hole.terrainAt(x, y);
  res.total = Math.hypot(x - start[0], y - start[1]);
  if (res.lie === CART) {                     // free relief: the nearest spot off the path, no nearer the hole
    res.relief = "cart path";
    res.end = cartRelief(hole, x, y);
    res.lie = hole.terrainAt(...res.end);
  }
}

export function cartRelief(hole, x, y) {
  const [px, py] = hole.pin, d0 = Math.hypot(px - x, py - y);
  const ok = (cx, cy) => { const t = hole.inside(cx, cy) ? hole.terrainAt(cx, cy) : null;
    return t !== null && t !== CART && t !== WATER && t !== SAND && t !== GREEN && Math.hypot(px - cx, py - cy) >= d0 - 0.05; };
  for (let r = 0.5; r <= 12; r += 0.5) {
    let best = null;
    for (let k = 0; k < 32; k++) {
      const a = k * Math.PI / 16, cx = x + Math.cos(a) * r, cy = y + Math.sin(a) * r;
      // a yard clear of the path's edge, so the stance is off it too
      if (ok(cx, cy) && ok(cx + Math.cos(a) * 1, cy + Math.sin(a) * 1)) {
        const dd = Math.hypot(px - cx, py - cy);
        if (!best || dd < best[2]) best = [cx, cy, dd];
      }
    }
    if (best) return [best[0] + (best[0] - x) / r, best[1] + (best[1] - y) / r];
  }
  return [x, y];
}

function putt(hole, start, yaw, power, accuracy, res, club = PUTTER) {
  const [sx, sy] = start;
  // putter power = distance the ball would roll on a flat green
  // the stroke is rated on a medium green; faster greens make the same stroke roll farther
  const dist = CLUBS[club][1] * Math.max(0.01, power);
  const v0 = Math.sqrt(2 * BASE_GREEN_MU * G * dist);
  const a = yaw - Math.max(-45, Math.min(45, accuracy)) * 0.18 * Math.PI / 180;
  res.path = [[sx, sy, hole.heightAt(sx, sy)]];
  roll(hole, res, sx, sy, Math.sin(a) * v0, Math.cos(a) * v0, start);
  return res;
}

// Compact form sent to browsers: every 2nd point, rounded.
export function shotToWire(res) {
  const pts = res.path.filter((_, i) => i % 2 === 0);
  if (res.path.length) pts.push(res.path[res.path.length - 1]);
  const r2 = (v) => Math.round(v * 100) / 100;
  return {
    path: pts.map(([a, b, c]) => [r2(a), r2(b), r2(c)]),
    end: res.end.map(v => Math.round(v * 1000) / 1000),
    outcome: res.outcome, penalty: res.penalty, carry: Math.round(res.carry * 10) / 10,
    total: Math.round(res.total * 10) / 10, lie: res.lie, hitTree: res.hitTree, bounceOut: !!res.bounceOut, relief: res.relief || undefined,
  };
}

// Numbers for a shot, for tests and the range: carry, apex, landing angle, spin.
export function flightNumbers(club, power = 1, accuracy = 0, wind = [0, 0], shape = 0, traj = 0) {
  const tab = clubTable(traj)[club];
  const f = speedFrac(club, power, traj);
  const { start, tilt } = launchFor(club, accuracy, shape);
  const sp = tab.rpm * spinScale(CLUBS[club][0], f);
  const la = launchScale(CLUBS[club][0], tab.launch, f);
  const fl = fly(tab.vFull * f, la, sp, [Math.sin(start), Math.cos(start)], tilt, wind);
  const [vx, vy, vz] = fl.vel;
  return { ballMph: tab.vFull * f / MPH, launch: la, rpm: Math.round(sp), carry: Math.hypot(fl.end[0], fl.end[1]),
           side: fl.end[0], apex: fl.apex, land: Math.atan2(-vz, Math.hypot(vx, vy)) * 180 / Math.PI, time: fl.t, landRpm: fl.rpm };
}
