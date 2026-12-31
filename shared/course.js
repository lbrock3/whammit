// Course loading and terrain generation (shared by browser and server).
//
// A course is JSON describing each hole with simple shapes.  Each hole is
// rasterised into grids with RES cells per yard:
//   height  Float32Array  ground elevation in yards
//   terrain Uint8Array    surface type
//   colors  Uint8Array    pre-lit RGB (browser only)
// World coords are yards: x across the hole, y from tee (small) to green.
// Generation is fully deterministic (seeded PRNG) so the server and every
// browser build the exact same hole.

export const RES = 2;
export const ROUGH = 0, FAIRWAY = 1, GREEN = 2, SAND = 3, WATER = 4, TEE = 5, FRINGE = 6, STRAW = 7, CART = 8, HEATHER = 9;   // CART: a cart path (free relief); HEATHER: a links' deep rough, waist-high heather and fescue
export const TERRAIN_NAMES = ["Rough", "Fairway", "Green", "Bunker", "Water", "Tee", "Fringe", "Pine straw", "Cart path", "Heather"];
export const BASE_COLORS = [
  [44, 108, 36], [74, 158, 54], [92, 186, 70], [226, 210, 156],
  [38, 86, 168], [82, 166, 58], [64, 142, 48], [122, 92, 52],
  [170, 166, 158], [138, 124, 76],
];
// a seaside links: firm fescue turf, paler and more yellow than parkland grass
export const LINKS_COLORS = [
  [106, 122, 60], [128, 154, 70], [116, 164, 72], [222, 204, 160],
  [38, 86, 168], [126, 152, 68], [114, 144, 62], [122, 92, 52],
  [170, 166, 158], [138, 124, 76],
];
// on a links, ground steeper than this (rise over run) shows bare earth and rock: cliffs and dune faces
export const CLIFF_SLOPE = 0.95;
export const PINE = 0, OAK = 1, DOGWOOD = 2, AZALEA = 3, SPRUCE = 4, MAPLE = 5, BIG_OAK = 6, JMAPLE = 7, NPINE = 8, PHOTO = 9, PALM = 10;   // PALM: a sabal (cabbage) palm, a tall bare trunk under a round head of fronds
   // PHOTO: an object from a picture the builder user imported (t[5] is its image id)    // NPINE: a small northern pine (white / red / Scots), open whorled crown on a short trunk    // BIG_OAK: a lone specimen oak, short massive trunk under a huge spreading dome   // azaleas are flowering bushes (Augusta); spruces are the planted evergreens of Midwest courses
export const PLANT_NAMES = ["Pine", "Oak", "Dogwood", "Azalea", "Spruce", "Maple", "Specimen oak", "Japanese maple", "Northern pine", "Photo object", "Palm"];

// ------------------------------------------------------------ random

export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    random: next,
    uniform: (lo, hi) => lo + (hi - lo) * next(),
    normal: (mu, sd) => {
      const u = Math.max(next(), 1e-12), v = next();
      return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    int: (n) => Math.floor(next() * n),
  };
}

// ------------------------------------------------------------ helpers

export function valueNoise(rows, cols, cell, rng) {
  const gr = Math.floor(rows / cell) + 3, gc = Math.floor(cols / cell) + 3;
  const g = new Float32Array(gr * gc);
  for (let i = 0; i < g.length; i++) g[i] = rng.uniform(-1, 1);
  const out = new Float32Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    const y = r / cell, y0 = Math.floor(y);
    let fy = y - y0; fy = fy * fy * (3 - 2 * fy);
    for (let c = 0; c < cols; c++) {
      const x = c / cell, x0 = Math.floor(x);
      let fx = x - x0; fx = fx * fx * (3 - 2 * fx);
      const a = g[y0 * gc + x0], b = g[y0 * gc + x0 + 1];
      const cc = g[(y0 + 1) * gc + x0], d = g[(y0 + 1) * gc + x0 + 1];
      out[r * cols + c] = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
    }
  }
  return out;
}

export function boxBlur(src, rows, cols, r) {
  if (r <= 0) return Float32Array.from(src);
  const tmp = new Float32Array(rows * cols), out = new Float32Array(rows * cols);
  const n = 2 * r + 1;
  for (let y = 0; y < rows; y++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[y * cols + Math.min(cols - 1, Math.max(0, k))];
    for (let x = 0; x < cols; x++) {
      tmp[y * cols + x] = s / n;
      const add = Math.min(cols - 1, x + r + 1), sub = Math.max(0, x - r);
      s += src[y * cols + add] - src[y * cols + sub];
    }
  }
  for (let x = 0; x < cols; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(rows - 1, Math.max(0, k)) * cols + x];
    for (let y = 0; y < rows; y++) {
      out[y * cols + x] = s / n;
      const add = Math.min(rows - 1, y + r + 1), sub = Math.max(0, y - r);
      s += tmp[add * cols + x] - tmp[sub * cols + x];
    }
  }
  return out;
}

function distToPolyline(x, y, pts) {
  let d = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const vx = x2 - x1, vy = y2 - y1;
    const L2 = vx * vx + vy * vy || 1e-6;
    const t = Math.min(1, Math.max(0, ((x - x1) * vx + (y - y1) * vy) / L2));
    const dd = Math.hypot(x - (x1 + t * vx), y - (y1 + t * vy));
    if (dd < d) d = dd;
  }
  return d;
}

function ellipseR(x, y, e) {
  const [cx, cy] = e.center;
  const rx = e.rx || 8, ry = e.ry || 8, a = (e.angle || 0) * Math.PI / 180;
  const dx = x - cx, dy = y - cy;
  const u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a);
  return Math.sqrt((u / rx) ** 2 + (v / ry) ** 2);
}

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi) inside = !inside;
  }
  return inside;
}

function b64ToBytes(b64) {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
  const s = atob(b64);
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}

// Decompress zlib ("deflate") data in either Node or the browser.
export async function inflate(bytes) {
  if (typeof process !== "undefined" && process.versions && process.versions.node) {
    const zlib = await import("node:zlib");
    return new Uint8Array(zlib.inflateSync(bytes));
  }
  const ds = new DecompressionStream("deflate");
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(buf);
}

// ------------------------------------------------------------ hole

// Greens break on slopes of 1-4%, far too gentle to show in plain hill shading.  Shade
// greens (and, less, their fringes) as if the slopes were several times steeper, so the
// break reads at a glance; capped so collar banks don't turn black or white.
export function greenRelief(t, gx, gy) {
  const k = t === GREEN ? 12 : t === FRINGE ? 4 : 1;
  if (k === 1) return [gx, gy];
  gx *= k; gy *= k;
  const m = Math.hypot(gx, gy), cap = 0.5;
  return m > cap ? [gx * cap / m, gy * cap / m] : [gx, gy];
}

// Map colours (fairway stripes, green checks, hill shading) for rows r0..r1 and columns
// c0..c1 of a hole, written into hole.colors.  noise(t) gives the per-cell speckle.
export function colorRegion(hole, r0, r1, c0, c1, noise) {
  const { rows, cols, height: h, terrain, colors: col } = hole;
  const lx = -0.5, ly = -0.35, lz = 0.79;
  r0 = Math.max(0, r0); r1 = Math.min(rows, r1); c0 = Math.max(0, c0); c1 = Math.min(cols, c1);
  for (let r = r0; r < r1; r++) {
    const Y = (r + 0.5) / RES;
    for (let c = c0; c < c1; c++) {
      const X = (c + 0.5) / RES, i = r * cols + c;
      const t = terrain[i];
      let [R, G, B] = (hole.links ? LINKS_COLORS : BASE_COLORS)[t];
      let m = 1;
      if (t === FAIRWAY) m = (Math.floor(Y / 9) % 2 === 0) ? 1.08 : 0.94;
      else if (t === GREEN) m = (Math.floor((X + Y) / 3) % 2 === 0) ? 1.05 : 0.97;
      const cl = Math.max(0, c - 1), cr = Math.min(cols - 1, c + 1);
      const ru = Math.max(0, r - 1), rd = Math.min(rows - 1, r + 1);
      let gx = (h[r * cols + cr] - h[r * cols + cl]) / ((cr - cl) / RES);
      let gy = (h[rd * cols + c] - h[ru * cols + c]) / ((rd - ru) / RES);
      [gx, gy] = greenRelief(t, gx, gy);
      let shade = 1;
      if (t !== WATER) {
        const nl = Math.sqrt(gx * gx + gy * gy + 1);
        const s = (-gx * lx - gy * ly + lz) / nl;
        shade = Math.min(1.25, Math.max(0.55, 0.55 + 0.6 * (s - 0.6) * 2.2 + 0.25));
        if (hole.links && t !== GREEN && t !== SAND) {   // cliff and dune faces: bare earth and rock
          const k = sstepC(CLIFF_SLOPE * 0.8, CLIFF_SLOPE * 1.3, Math.hypot(gx, gy));
          R += (132 - R) * k; G += (118 - G) * k; B += (100 - B) * k;
        }
      }
      const d = noise(t, i);
      col[i * 3] = Math.max(0, Math.min(255, R * m * shade + d));
      col[i * 3 + 1] = Math.max(0, Math.min(255, G * m * shade + d));
      col[i * 3 + 2] = Math.max(0, Math.min(255, B * m * shade + d));
    }
  }
}

// Which tees a hole is played from: "back" (the course's own tee), a named set from the course's
// scorecard (spec.tee_sets, e.g. black, blue, white, green, red), or "regular" (the regular men's
// tees, where the course has them).  A set the hole doesn't have plays from the back tee.
// Sets hole.tee and hole.yardage.
export const TEE_SETS = { back: "Back tees", regular: "Regular men's tees" };
export function useTees(hole, set) {
  const s = hole.spec;
  if (!hole._backTee) hole._backTee = [hole.tee.slice(), hole.yardage];
  // any named set the course has (black, blue, white, red, green, gold...; regular for older courses)
  if (set && set !== "back" && s.tees && s.tees[set]) {
    hole.tee = s.tees[set].slice();
    hole.yardage = (s.yardages && s.yardages[set]) || hole.yardage;
  } else {
    hole.tee = hole._backTee[0].slice();
    hole.yardage = hole._backTee[1];
  }
  return hole;
}

const sstepC = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Hole {
  constructor(spec, number, seed, { colors = true, raw = null, links = false, rough = null } = {}) {
    this.spec = spec;
    this.links = links;   // a seaside links: open dunes beyond the holes, no woods, links colours
    this.rough = rough;   // "second_cut": Augusta's short, even ryegrass rough (a mild lie)
    this.number = number;
    this.par = spec.par;
    this.name = spec.name || "";
    this.W = spec.width;
    this.L = spec.length;
    this.rows = this.L * RES;
    this.cols = this.W * RES;
    this.tee = spec.tee.slice();
    const rng = makeRng(seed * 1000 + number);
    if (raw) this._fromRaw(spec, raw);
    else this._generate(spec, rng);
    this._placeTrees(spec, rng);
    if (colors) this._makeColors(rng);
    this.route = (spec.route || []).map(p => p.slice());   // dogleg corners from tee to green (imported courses)
    this.pins = (spec.pins && spec.pins.length) ? spec.pins.map(p => p.slice()) : this._autoPins(makeRng(seed * 7 + number));
    this.pin = this.pins[0];
    // imported courses give the yardage measured along the hole's line (doglegs); otherwise tee to pin
    this.yardage = spec.yardage || Math.round(Math.hypot(this.pins[0][0] - this.tee[0], this.pins[0][1] - this.tee[1]));
  }

  idx(x, y) { return Math.floor(y * RES) * this.cols + Math.floor(x * RES); }

  // What lies beyond the hole's edge on a seaside course: 1 the sea, 2 beach, 0 land
  // (spec.sea: a coarse map of the surroundings, cell yds a cell, from tools/royal_portrush/life.py)
  seaAt(x, y) {
    const s = this.spec.sea;
    if (!s) return 0;
    const c = Math.floor((x - s.x0) / s.cell), r = Math.floor((y - s.y0) / s.cell);
    if (c < 0 || r < 0 || c >= s.w || r >= s.h) return 0;
    return s.map.charCodeAt(r * s.w + c) - 48;
  }

  _generate(spec, rng) {
    const { rows, cols } = this;
    const N = rows * cols;
    const ter = new Uint8Array(N).fill(ROUGH);
    const edge = valueNoise(rows, cols, 14 * RES, rng);
    const fwDist = new Float32Array(N).fill(1e9);
    const greenR = new Float32Array(N);
    const g = spec.green;
    this.greenCenter = g.center.slice();
    const [tx, ty] = this.tee;
    for (let r = 0; r < rows; r++) {
      const Y = (r + 0.5) / RES;
      for (let c = 0; c < cols; c++) {
        const X = (c + 0.5) / RES, i = r * cols + c;
        const e = edge[i] * 3.0;
        let fd = 1e9;
        for (const fw of spec.fairway || []) fd = Math.min(fd, distToPolyline(X, Y, fw.path) - (fw.width || 34) / 2);
        fwDist[i] = fd;
        if (fd + e < 0) ter[i] = FAIRWAY;
        const gr = ellipseR(X, Y, g) + edge[i] * 3.0 * 0.02;
        greenR[i] = gr;
        if (gr < 1.25) ter[i] = FRINGE;
        if (gr < 1.0) ter[i] = GREEN;
        if (Math.abs(X - tx) < 6 && Math.abs(Y - ty) < 5) ter[i] = TEE;
      }
    }
    // elevation
    const el = spec.elevation || {};
    const roll = valueNoise(rows, cols, 45 * RES, rng);
    const bumps = valueNoise(rows, cols, 12 * RES, rng);
    let h = new Float32Array(N);
    const eTee = el.tee || 0, eGreen = el.green || 0;
    for (let r = 0; r < rows; r++) {
      const Y = (r + 0.5) / RES;
      let t = Math.min(1, Math.max(0, Y / this.L));
      t = t * t * (3 - 2 * t);
      for (let c = 0; c < cols; c++) {
        const X = (c + 0.5) / RES, i = r * cols + c;
        let v = eTee + (eGreen - eTee) * t + roll[i] * (el.roll ?? 1.8) + bumps[i] * (el.bumps ?? 0.35);
        for (const [hx, hy, hr, hh] of el.hills || []) v += hh * Math.exp(-((X - hx) ** 2 + (Y - hy) ** 2) / (2 * (hr / 2) ** 2));
        h[i] = v;
      }
    }
    // flatten tee
    const teeH = h[Math.floor(ty * RES) * cols + Math.floor(tx * RES)] + 0.3;
    for (let r = 0; r < rows; r++) {
      const Y = (r + 0.5) / RES;
      for (let c = 0; c < cols; c++) {
        const X = (c + 0.5) / RES, i = r * cols + c;
        const tw = Math.min(1, Math.max(0, 1 - (Math.max(Math.abs(X - tx) - 6, 0) + Math.max(Math.abs(Y - ty) - 5, 0)) / 4));
        h[i] = h[i] * (1 - tw) + teeH * tw;
      }
    }
    // green: raised, tilted, softly undulating
    const [gx, gy] = this.greenCenter;
    let gh = h[Math.min(Math.floor(gy * RES), rows - 1) * cols + Math.min(Math.floor(gx * RES), cols - 1)];
    const r0 = Math.max(0, Math.floor((gy - 120) * RES)), r1 = Math.max(1, Math.floor((gy - 25) * RES));
    if (r1 > r0) {
      const vals = Array.from(h.subarray(r0 * cols, r1 * cols)).sort((a, b) => a - b);
      // lift the green toward the approach so the flag shows, but never more
      // than a yard (a downhill hole would otherwise get a cliff-edged plateau)
      gh = Math.max(gh, Math.min(vals[Math.floor(vals.length * 0.6)], gh + 1.0));
    }
    gh += g.raise ?? 0.7;
    const [sx, sy] = g.slope || [0, 0.018];
    const und = valueNoise(rows, cols, 9 * RES, rng);
    for (let r = 0; r < rows; r++) {
      const Y = (r + 0.5) / RES;
      for (let c = 0; c < cols; c++) {
        const X = (c + 0.5) / RES, i = r * cols + c;
        const w = Math.min(1, Math.max(0, (1.45 - greenR[i]) / 0.45));
        if (w > 0) {
          const surf = gh + sx * (X - gx) + sy * (Y - gy) + und[i] * (g.undulation ?? 0.10);
          h[i] = h[i] * (1 - w) + surf * w;
        }
      }
    }
    // bunkers
    for (const b of spec.bunkers || []) {
      const bn = valueNoise(rows, cols, 4 * RES, rng);
      for (let r = 0; r < rows; r++) {
        const Y = (r + 0.5) / RES;
        for (let c = 0; c < cols; c++) {
          const X = (c + 0.5) / RES, i = r * cols + c;
          const br = ellipseR(X, Y, b) + bn[i] * 0.08;
          if (br > 1.6) continue;
          if (br < 1.0) ter[i] = SAND;
          h[i] += -Math.max(0, 1 - br) * (b.depth ?? 0.7) + Math.max(0, Math.min(1, 1.25 - Math.abs(br - 1.12) * 8)) * 0.15;
        }
      }
    }
    // water
    const water = new Uint8Array(N);
    let anyWater = false;
    for (const ws of spec.water || []) {
      for (let r = 0; r < rows; r++) {
        const Y = (r + 0.5) / RES;
        for (let c = 0; c < cols; c++) {
          const X = (c + 0.5) / RES, i = r * cols + c;
          const inW = ws.poly ? pointInPoly(X, Y, ws.poly) : ellipseR(X, Y, ws) + edge[i] * 3.0 * 0.03 < 1.0;
          if (inW) { water[i] = 1; anyWater = true; }
        }
      }
    }
    h = boxBlur(h, rows, cols, RES);
    if (anyWater) {
      let level = 1e9;
      for (let i = 0; i < N; i++) if (water[i] && h[i] < level) level = h[i];
      level -= 0.6;
      const near = boxBlur(Float32Array.from(water), rows, cols, 3 * RES);
      for (let i = 0; i < N; i++) {
        h[i] = h[i] * (1 - near[i]) + (level + 0.2) * near[i];
        if (water[i]) { h[i] = level; ter[i] = WATER; }
      }
    }
    this.height = h;
    this.terrain = ter;
    this.fwDist = fwDist;
    this.greenR = greenR;
  }

  _fromRaw(spec, raw) {
    const { rows, cols } = this;
    const N = rows * cols;
    const [lo, hi] = spec.height_range || [0, 20];
    const h = new Float32Array(N);
    const u16 = raw.height;  // Uint8Array, little-endian uint16, row 0 = tee end
    const delta = !!spec.height_delta;  // values are differences along each row
    for (let r = 0; r < rows; r++) {
      let acc = 0;
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c, v = u16[2 * i] | (u16[2 * i + 1] << 8);
        acc = delta ? (acc + v) & 0xffff : v;
        h[i] = lo + acc / 65535 * (hi - lo);
      }
    }
    this.height = h;
    this.terrain = raw.terrain;
    const g = spec.green;
    this.greenCenter = g.center.slice();
    const greenR = new Float32Array(N);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) greenR[r * cols + c] = ellipseR((c + 0.5) / RES, (r + 0.5) / RES, g);
    this.greenR = greenR;
    // "distance from the playing area" approximation for tree placement
    const clear = (spec.trees || {}).clearance ?? 14;
    const play = new Float32Array(N);
    for (let i = 0; i < N; i++) { const t = this.terrain[i]; play[i] = (t !== ROUGH && t !== STRAW && t !== HEATHER) ? 1 : 0; }
    const near = boxBlur(play, rows, cols, Math.round(clear * RES));
    this.fwDist = new Float32Array(N);
    for (let i = 0; i < N; i++) this.fwDist[i] = near[i] > 1e-3 ? 0 : clear + 12;
  }

  _placeTrees(spec, rng) {
    const trees = [];
    const tc = spec.trees || {};
    const density = tc.density ?? 0.55, clear = tc.clearance ?? 14, spacing = tc.spacing ?? 7;
    const [tx, ty] = this.tee;
    const line = [this.tee];
    for (const fw of spec.fairway || []) for (const p of fw.path) line.push(p);
    line.push(this.greenCenter);
    if (tc.random !== false) {
      for (let y = spacing / 2; y < this.L; y += spacing) {
        for (let x = spacing / 2; x < this.W; x += spacing) {
          const jx = x + rng.uniform(-spacing * 0.45, spacing * 0.45);
          const jy = y + rng.uniform(-spacing * 0.45, spacing * 0.45);
          // always draw the same number of randoms per cell so results stay deterministic
          const r1 = rng.uniform(-3, 5), r2 = rng.uniform(-2, 4), r3 = rng.random(), r4 = rng.random(), r5 = rng.random();
          const r6 = rng.random(), r7 = rng.random();
          if (!(jx > 1 && jx < this.W - 1 && jy > 1 && jy < this.L - 1)) continue;
          const i = this.idx(jx, jy);
          if (this.fwDist[i] < clear + r1) continue;
          if (distToPolyline(jx, jy, line) < (tc.corridor ?? 24) + r2) continue;
          const t = this.terrain[i];
          if (this.greenR[i] < 2.0 || t === WATER || t === SAND || t === GREEN || t === FRINGE) continue;
          if (Math.hypot(jx - tx, jy - ty) < 16) continue;
          if (jy < ty + 40 && Math.abs(jx - tx) < 18) continue;
          const edgeBias = Math.min(jx, this.W - jx) < 25 ? 1.0 : density;
          if (r3 > edgeBias) continue;
          const kind = r4 < 0.78 ? PINE : (r5 < 0.8 ? OAK : DOGWOOD);
          let th, rad;
          if (kind === PINE) { th = 16 + 11 * r6; rad = 2.6 + r7; }
          else if (kind === OAK) { th = 10 + 6 * r6; rad = 4.5 + 2 * r7; }
          else { th = 5 + 3 * r6; rad = 2.5 + r7; }
          trees.push([jx, jy, th, rad, kind]);
        }
      }
    }
    for (const t of spec.extra_trees || []) trees.push(t[4] === PHOTO ? [t[0], t[1], t[2], t[3] ?? 1, PHOTO, String(t[5] || "")] : [t[0], t[1], t[2], t[3] ?? 3, t[4] ?? PINE]);
    this.trees = trees;
    // pine straw under trees (generated holes only)
    if (trees.length && !spec.height_u16_z) {
      const under = new Float32Array(this.rows * this.cols);
      for (const [x, y, , rad] of trees) {
        const ra = Math.max(0, Math.floor((y - rad * 1.6) * RES)), rb = Math.min(this.rows, Math.floor((y + rad * 1.6) * RES));
        const ca = Math.max(0, Math.floor((x - rad * 1.6) * RES)), cb = Math.min(this.cols, Math.floor((x + rad * 1.6) * RES));
        for (let r = ra; r < rb; r++) for (let c = ca; c < cb; c++) under[r * this.cols + c] = 1;
      }
      const bl = boxBlur(under, this.rows, this.cols, 2 * RES);
      for (let i = 0; i < bl.length; i++) if (bl[i] > 0.55 && this.terrain[i] === ROUGH) this.terrain[i] = STRAW;
    }
    this.indexTrees();
  }

  _makeColors(rng) {
    this.colors = new Uint8Array(this.rows * this.cols * 3);
    colorRegion(this, 0, this.rows, 0, this.cols, (t) => rng.normal(0, 5) * (t === WATER ? 0.4 : 1));
  }

  // rebuild the lookup used for ball/tree collisions (after trees are added or removed)
  indexTrees() {
    this.treeGrid = new Map();
    this.trees.forEach((t, i) => {
      const k = Math.floor(t[0] / 10) + "," + Math.floor(t[1] / 10);
      if (!this.treeGrid.has(k)) this.treeGrid.set(k, []);
      this.treeGrid.get(k).push(i);
    });
  }

  _autoPins(rng) {
    const [gx, gy] = this.greenCenter;
    const g = this.spec.green;
    const rx = g.rx || 14, ry = g.ry || 16, a = (g.angle || 0) * Math.PI / 180;
    const pins = [];
    for (let k = 0; k < 4; k++) {
      for (let tries = 0; tries < 20; tries++) {
        const u = rng.uniform(-0.55, 0.55) * rx, v = rng.uniform(-0.55, 0.55) * ry;
        const p = [gx + u * Math.cos(a) - v * Math.sin(a), gy + u * Math.sin(a) + v * Math.cos(a)];
        if (this.terrainAt(p[0], p[1]) === GREEN || tries === 19) { pins.push(p); break; }
      }
    }
    return pins;
  }

  // ---- queries
  inside(x, y) { return x >= 0 && x < this.W && y >= 0 && y < this.L; }

  heightAt(x, y) {
    const fx = Math.min(Math.max(x * RES - 0.5, 0), this.cols - 1.001);
    const fy = Math.min(Math.max(y * RES - 0.5, 0), this.rows - 1.001);
    const c0 = Math.floor(fx), r0 = Math.floor(fy), tx = fx - c0, ty = fy - r0;
    const h = this.height, C = this.cols;
    const a = h[r0 * C + c0] * (1 - tx) + h[r0 * C + c0 + 1] * tx;
    const b = h[(r0 + 1) * C + c0] * (1 - tx) + h[(r0 + 1) * C + c0 + 1] * tx;
    return a * (1 - ty) + b * ty;
  }

  terrainAt(x, y) {
    if (!this.inside(x, y)) return null;
    return this.terrain[this.idx(x, y)];
  }

  gradientAt(x, y) {
    const e = 0.5 / RES;
    return [(this.heightAt(x + e, y) - this.heightAt(x - e, y)) / (2 * e),
            (this.heightAt(x, y + e) - this.heightAt(x, y - e)) / (2 * e)];
  }

  treesNear(x, y) {
    const gx = Math.floor(x / 10), gy = Math.floor(y / 10), out = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const l = this.treeGrid.get((gx + dx) + "," + (gy + dy));
      if (l) out.push(...l);
    }
    return out;
  }
}

export class Course {
  constructor(spec, { colors = true } = {}) {
    this.spec = spec;
    this.name = spec.name;
    this.seed = spec.seed || 1;
    this.holeSpecs = spec.holes;
    this.colors = colors;
    this._holes = new Map();
    this._raw = new Map();
  }

  get length() { return this.holeSpecs.length; }
  pars() { return this.holeSpecs.map(h => h.par); }

  // Decompress any imported (real-world) holes.  Call once before hole().
  async prepare() {
    for (let i = 0; i < this.holeSpecs.length; i++) {
      const s = this.holeSpecs[i];
      if (s.height_u16_z && !this._raw.has(i)) {
        const height = await inflate(b64ToBytes(s.height_u16_z));
        const terrain = await inflate(b64ToBytes(s.terrain_u8_z));
        this._raw.set(i, { height, terrain });
      }
    }
    return this;
  }

  // drop built holes other than this one (a hole holds several large grids)
  forget(keep) { for (const k of [...this._holes.keys()]) if (k !== keep) this._holes.delete(k); }

  hole(i) {
    if (!this._holes.has(i)) {
      const s = this.holeSpecs[i];
      if (s.height_u16_z && !this._raw.has(i)) throw new Error("call course.prepare() first");
      this._holes.set(i, new Hole(s, i + 1, this.seed, { colors: this.colors, raw: this._raw.get(i), links: !!this.spec.links, rough: this.spec.rough || null }));
    }
    return this._holes.get(i);
  }
}
