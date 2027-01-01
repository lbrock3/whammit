// Enhanced renderer: the same heightfield ray-caster as the classic one, but
// at full screen resolution, with sun lighting, soft tree shadows, aerial
// haze, clouds, procedural grass detail, reflective water and hand-shaded
// tree sprites with mipmaps.  Like the classic renderer it draws one still
// picture per shot, so it can afford the extra work.

import { RES, ROUGH, FAIRWAY, GREEN, SAND, WATER, TEE, FRINGE, STRAW, CART, HEATHER, CLIFF_SLOPE, PINE, OAK, DOGWOOD, AZALEA, SPRUCE, MAPLE, BIG_OAK, JMAPLE, NPINE, PHOTO, PALM, makeRng, greenRelief } from "/shared/course.js";
import { Renderer } from "./render.js";
import { photoSprite } from "./photos.js";
import { prepareScenery, sceneryGround, inClearing, drawScenery } from "./scenery.js";

// ---- noise
function hash(ix, iy) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y, o = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s / (1 - Math.pow(0.5, o)); };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// sun: from the left and a little behind the golfer, 38 degrees up
const SUN_EL = 38 * Math.PI / 180, SUN_AZ = Math.atan2(-0.8, -0.45);   // direction the light comes FROM (x, y)
const SUN = [Math.cos(SUN_EL) * Math.cos(SUN_AZ), Math.cos(SUN_EL) * Math.sin(SUN_AZ), Math.sin(SUN_EL)];
const DRY_HAZE = [178, 199, 214], WET_HAZE = [146, 152, 158];
const HAZE = DRY_HAZE.slice();   // set for each render: grey murk when it's raining

const ALBEDO = {
  [ROUGH]: [50, 102, 38], [FAIRWAY]: [84, 150, 56], [GREEN]: [92, 168, 68], [SAND]: [226, 212, 168],
  [WATER]: [40, 78, 112], [TEE]: [86, 154, 60], [FRINGE]: [72, 136, 50], [STRAW]: [124, 92, 56],
  [CART]: [176, 172, 162], [HEATHER]: [132, 116, 70],
};
// a seaside links: firm fescue, paler and yellower than parkland grass
const ALBEDO_LINKS = Object.assign({}, ALBEDO, {
  [ROUGH]: [94, 108, 50], [FAIRWAY]: [118, 142, 62], [GREEN]: [104, 152, 62], [TEE]: [116, 142, 62], [FRINGE]: [102, 132, 54],
  [SAND]: [220, 200, 156],
});
// heather and long fescue: golden-brown seed heads over darker heather, with purple and green in it
function heatherColor(X, Y) {
  const a = fbm(X * 0.11, Y * 0.11, 3), b = fbm(X * 0.6 + 9, Y * 0.6, 2), p = sstep(0.62, 0.8, fbm(X * 0.05 + 4, Y * 0.05, 3));
  let R = 96 + 62 * a, G = 88 + 46 * a, B = 56 + 22 * a;             // dark heather to pale fescue
  R += (108 - R) * p * 0.6; G += (78 - G) * p * 0.6; B += (96 - B) * p * 0.6;   // patches of heather in flower
  const g = sstep(0.55, 0.75, b) * 0.35; R += (90 - R) * g; G += (110 - G) * g; B += (54 - B) * g;   // green grass among it
  return [R, G, B];
}

// Heather and long fescue stand 3-5 ft tall in clumps with gaps between them.  clump() is the
// height (yd) of the grass at a spot, before the fade at the heather's edge.
const HEATHER_H = 1.45;
// `z` (distance) brings in the fine, spiky blade tips close up, where they can be seen.
function clump(px, py, z = 999) {
  const c = vnoise(px * 1.7, py * 1.7), f = vnoise(px * 4.3 + 5, py * 4.3);
  let h = 0.38 + 0.4 * sstep(0.2, 0.8, c) + 0.1 * f;
  if (z < 70) { const sp = vnoise(px * 11 + 2, py * 11); h += 0.28 * sp * sp * (1 - z / 70); }   // wispy blades and seed stalks
  return HEATHER_H * h;
}
const STEM = [78, 86, 48];   // olive-green stems and old growth low down
const SEED = [206, 184, 122], SEED_PALE = [226, 212, 160];   // fescue seed heads catching the light

const AZALEA_BLOOM = [[226, 58, 150], [236, 84, 92], [246, 236, 240]];

// ---- tree sprites: clumps shaded as little spheres, lit from the sun side
function sprite(kind, variant) {
  const rng = makeRng(1000 + kind * 37 + variant * 11);
  const N = (s) => rng.normal(0, s);
  let w, h, clumps = [], trunk;
  if (kind === PINE) {        // loblolly: tall bare trunk, crown in the top third
    w = 110; h = 300;
    trunk = { x: w / 2 + N(2), top: h * 0.12, w0: 8, w1: 3 };
    // a few branch tufts, each made of many small needle clusters
    // (kept inside the picture, so no tuft is sliced off flat at its edge, and each joined to the
    // trunk by a branch, so none floats in the air)
    const lim = w * 0.5 - w * 0.075 - 2;
    trunk.branches = [];
    for (let b = 0; b < 9; b++) {
      const by = h * (0.03 + 0.36 * rng.random());
      const bx = w / 2 + Math.max(-lim * 0.72, Math.min(lim * 0.72, N(w * 0.1 + w * 0.13 * (by / (h * 0.4)))));
      trunk.branches.push([bx, by]);
      for (let i = 0; i < 16; i++) {
        const r = w * rng.uniform(0.035, 0.075);
        const x = Math.max(r + 1, Math.min(w - r - 1, bx + N(w * 0.06)));
        clumps.push({ x, y: Math.max(r + 1, by + N(h * 0.02)), r, z: rng.uniform(0, 10) });
      }
    }
  } else if (kind === OAK) {
    w = 220; h = 190;
    trunk = { x: w / 2 + N(3), top: h * 0.45, w0: 16, w1: 7 };
    for (let i = 0; i < 170; i++) {
      const a = rng.uniform(0, Math.PI * 2), d = Math.sqrt(rng.random());
      clumps.push({ x: w / 2 + Math.cos(a) * d * w * 0.38, y: h * 0.36 + Math.sin(a) * d * h * 0.3, r: w * rng.uniform(0.035, 0.075), z: rng.uniform(0, 10) });
    }
  } else if (kind === SPRUCE) {   // Norway / blue spruce: a dense cone of drooping tiers, skirted to the ground
    w = 120; h = 260;
    trunk = { x: w / 2, top: h * 0.86, w0: 7, w1: 4 };
    const tiers = 18;
    for (let t = 0; t < tiers; t++) {
      const ty = h * (0.03 + 0.88 * t / (tiers - 1)), tr = w * 0.47 * Math.pow((ty + h * 0.04) / h, 0.95);
      for (let i = 0; i < 16 + t * 3; i++) {
        const u = rng.uniform(-1, 1), d = Math.sqrt(Math.abs(u)) * Math.sign(u);
        clumps.push({ x: w / 2 + d * tr, y: ty + h * 0.03 * Math.abs(d) + N(h * 0.014), r: w * rng.uniform(0.05, 0.085), z: rng.uniform(0, 10) * (1 - Math.abs(d) * 0.5) });
      }
    }
  } else if (kind === PALM) {    // sabal palm: a tall, slightly leaning bare trunk under a round head of drooping fronds
    w = 150; h = 300;
    const lean = N(6);
    trunk = { x: w / 2 + lean, top: h * 0.2, w0: 9, w1: 8, branches: [] };
    const cx = w / 2 + lean, cy = h * 0.2;
    for (let f = 0; f < 26; f++) {                      // fronds: a stiff rib out from the crown, leaflets either side, tips drooping
      const a = (f / 26) * Math.PI * 2 + N(0.12), len = w * rng.uniform(0.32, 0.44), up = Math.sin(a), ca = Math.cos(a);
      for (let s = 0; s <= 26; s++) {
        const t = s / 26, dx = ca * len * t, dy = -up * len * 0.3 * t + h * 0.15 * t * t;
        const x = cx + dx, y = cy + dy, z = 6 - 4 * t + (up < 0 ? 3 : 0);
        clumps.push({ x, y, r: w * 0.011, z: z + 0.5 });
        if (s > 2) for (const side of [-1, 1]) {        // leaflets fan out and hang down
          const lx = x - up * side * w * 0.035 * (1 - 0.5 * t), ly = y + ca * side * w * 0.02 + w * 0.025 * (0.4 + t);
          clumps.push({ x: lx, y: ly, r: w * (0.016 - 0.007 * t), z });
        }
      }
    }
    for (let i = 0; i < 18; i++) clumps.push({ x: cx + N(w * 0.03), y: cy + h * 0.02 + Math.abs(N(h * 0.03)), r: w * rng.uniform(0.025, 0.04), z: 8 });   // the boot of old frond bases
  } else if (kind === NPINE) {   // small northern pine (white / red / Scots): open whorls of flat needle tufts on a short trunk
    w = 150; h = 210;
    trunk = { x: w / 2 + N(2), top: h * 0.04, w0: 9, w1: 3, branches: [] };
    const whorls = 7, lim = w / 2 - 4;
    for (let t = 0; t < whorls; t++) {
      const f = t / (whorls - 1), wy = h * (0.06 + 0.66 * f) + N(h * 0.015);
      const span = w * (0.12 + 0.34 * Math.pow(f, 0.8));   // wider whorls lower down, a few gaps
      for (const side of [-1, 1]) {
        if (t > 0 && rng.random() < 0.18) continue;
        const bx = w / 2 + side * span * rng.uniform(0.55, 1), by = wy + rng.uniform(-3, 5);
        const cx = Math.max(-lim, Math.min(lim, bx - w / 2)) + w / 2;
        trunk.branches.push([cx, by]);
        for (let i = 0; i < 26; i++) {   // a flat, wide tuft hanging off the branch end
          const r = w * rng.uniform(0.03, 0.055), dx = N(span * 0.3), x = Math.max(r + 1, Math.min(w - r - 1, (cx + w / 2) / 2 + (cx - w / 2) * 0.5 + dx));
          clumps.push({ x, y: Math.max(r + 1, by + N(h * 0.018) - Math.abs(dx) * 0.08), r, z: rng.uniform(0, 9) });
        }
      }
      for (let i = 0; i < 10; i++) { const r = w * rng.uniform(0.03, 0.05); clumps.push({ x: w / 2 + N(w * 0.05), y: wy + N(h * 0.02), r, z: rng.uniform(0, 9) }); }
    }
    for (let i = 0; i < 14; i++) { const r = w * rng.uniform(0.03, 0.05); clumps.push({ x: w / 2 + N(w * 0.035), y: Math.max(r + 1, h * 0.03 + rng.random() * h * 0.06), r, z: rng.uniform(0, 9) }); }
  } else if (kind === BIG_OAK) {  // a lone old oak (Woodland's 1st): short, massive, flared trunk under a dome far wider than tall
    w = 330; h = 210;
    trunk = { x: w / 2, top: h * 0.55, w0: 46, w1: 26, flare: true, branches: [] };
    // the big limbs fan out of the trunk into the crown
    for (const [bx, by] of [[0.2, 0.42], [0.33, 0.3], [0.44, 0.2], [0.56, 0.2], [0.67, 0.3], [0.8, 0.42], [0.5, 0.26]]) trunk.branches.push([w * bx, h * by]);
    for (let i = 0; i < 560; i++) {
      // a dome: flat-ish underside that hangs lower at the sides, lumpy top
      const u = rng.uniform(-1, 1), d = Math.sign(u) * Math.pow(Math.abs(u), 0.8), ad = Math.abs(d);
      let top = h * (0.05 + 0.2 * d * d + 0.04 * Math.abs(Math.sin(d * 7.3 + 1))), bot = h * (0.6 + 0.08 * d * d);
      if (ad > 0.75) { const k = Math.sqrt(Math.max(0, 1 - ((ad - 0.75) / 0.25) ** 2)), mid = (top + bot) / 2; top = mid + (top - mid) * k; bot = mid + (bot - mid) * k; }   // rounded ends
      const r = w * rng.uniform(0.028, 0.06), y = top + (bot - top) * Math.pow(rng.random(), 0.85);
      clumps.push({ x: Math.max(r + 1, Math.min(w - r - 1, w / 2 + d * w * 0.46)), y: Math.max(r + 1, y), r, z: rng.uniform(0, 12) * (1 - Math.abs(d) * 0.4) });
    }
  } else if (kind === JMAPLE) {   // Japanese maple: low, wide, layered crown of deep red leaves on a short, forked trunk
    w = 200; h = 150;
    trunk = { x: w / 2, top: h * 0.62, w0: 10, w1: 5, branches: [[w * 0.3, h * 0.5], [w * 0.7, h * 0.48], [w * 0.5, h * 0.4]] };
    for (let i = 0; i < 230; i++) {
      const a = rng.uniform(0, Math.PI * 2), d = Math.sqrt(rng.random());
      clumps.push({ x: w / 2 + Math.cos(a) * d * w * 0.43, y: h * 0.42 + Math.sin(a) * d * h * 0.3 - Math.abs(Math.cos(a)) * 6, r: w * rng.uniform(0.035, 0.06), z: rng.uniform(0, 10) });
    }
  } else if (kind === MAPLE) {    // sugar / red maple: a full rounded crown on a short trunk
    w = 210; h = 210;
    trunk = { x: w / 2 + N(2), top: h * 0.6, w0: 13, w1: 6 };
    for (let i = 0; i < 210; i++) {
      const a = rng.uniform(0, Math.PI * 2), d = Math.sqrt(rng.random());
      clumps.push({ x: w / 2 + Math.cos(a) * d * w * 0.42, y: h * 0.4 + Math.sin(a) * d * h * 0.37, r: w * rng.uniform(0.04, 0.075), z: rng.uniform(0, 10) });
    }
  } else if (kind === AZALEA) {   // a low, wide mound of leaves covered in blooms, no trunk
    w = 180; h = 76;
    trunk = { x: w / 2, top: h, w0: 0, w1: 0 };
    for (let i = 0; i < 150; i++) {
      const a = rng.uniform(Math.PI, Math.PI * 2), d = Math.sqrt(rng.random()), r = w * rng.uniform(0.03, 0.06);
      clumps.push({ x: w / 2 + Math.cos(a) * d * w * 0.44, y: Math.min(h - r * 0.6, h * 0.98 + Math.sin(a) * d * h * 0.8), r, z: rng.uniform(0, 8) });
    }
  } else {
    w = 120; h = 100;
    trunk = { x: w / 2, top: h * 0.55, w0: 7, w1: 4 };
    for (let i = 0; i < 34; i++) {
      const a = rng.uniform(0, Math.PI * 2), d = Math.sqrt(rng.random());
      clumps.push({ x: w / 2 + Math.cos(a) * d * w * 0.34, y: h * 0.38 + Math.sin(a) * d * h * 0.26, r: w * rng.uniform(0.08, 0.14), z: rng.uniform(0, 6) });
    }
  }
  const data = new Float32Array(w * h * 4), zb = new Float32Array(w * h).fill(-1e9);
  const L = [-0.62, -0.45, 0.64];   // light in sprite space (x right, y down, z toward viewer)
  // trunk
  for (let y = Math.floor(trunk.top); y < h; y++) {
    const t = (y - trunk.top) / (h - trunk.top), tw = (trunk.w1 + (trunk.w0 - trunk.w1) * t) * (trunk.flare ? 1 + 0.9 * Math.pow(t, 5) : 1);
    for (let x = Math.floor(trunk.x - tw / 2); x <= Math.ceil(trunk.x + tw / 2); x++) {
      if (x < 0 || x >= w) continue;
      const u = (x - trunk.x) / (tw / 2 + 0.01);
      if (Math.abs(u) > 1) continue;
      const nz = Math.sqrt(1 - u * u), lit = 0.45 + 0.75 * Math.max(0, u * L[0] + nz * L[2]);
      const bark = 0.85 + 0.3 * vnoise(x * 0.9, y * 0.18 + variant * 9);
      const i = (y * w + x) * 4;
      data[i] = 92 * lit * bark; data[i + 1] = 70 * lit * bark; data[i + 2] = 52 * lit * bark; data[i + 3] = 1;
      zb[y * w + x] = -5;
    }
  }
  // pine branches: from the trunk out to each tuft
  for (const [bx, by] of trunk.branches || []) {
    const ty = Math.max(trunk.top, by + 8), n = Math.ceil(Math.abs(bx - trunk.x) + Math.abs(ty - by)) + 1, bw = trunk.flare ? 5 : 1;
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = Math.round(trunk.x + (bx - trunk.x) * t), yc = ty + (by - ty) * t;
      for (let y = Math.floor(yc - bw); y <= Math.ceil(yc + bw); y++) for (let xx = x - (bw >> 1); xx <= x + (bw >> 1); xx++) {
        if (xx < 0 || xx >= w || y < 0 || y >= h) continue;
        const i = (y * w + xx) * 4; data[i] = 74; data[i + 1] = 56; data[i + 2] = 42; data[i + 3] = 1; zb[y * w + xx] = -6;
      }
    }
  }
  const base = kind === PALM ? [[70, 104, 46], [62, 98, 44], [84, 112, 52]][variant]
    : kind === NPINE ? [[34, 68, 44], [30, 62, 40], [52, 82, 46]][variant]      // two white pines, one Scots
    : kind === SPRUCE ? [[30, 64, 44], [36, 70, 48], [60, 94, 90]][variant]      // two Norway, one blue
    : kind === MAPLE ? [[60, 106, 36], [72, 116, 42], [56, 96, 36]][variant]
    : kind === AZALEA ? [44, 86, 34] : kind === DOGWOOD ? [70, 112, 46] : kind === OAK ? [56, 98, 38] : kind === BIG_OAK ? [[58, 100, 40], [54, 96, 38], [62, 104, 42]][variant] : kind === JMAPLE ? [[150, 40, 30], [132, 30, 34], [168, 58, 34]][variant] : [42, 80, 40];
  for (const c of clumps) {
    for (let y = Math.max(0, Math.floor(c.y - c.r)); y < Math.min(h, Math.ceil(c.y + c.r)); y++)
      for (let x = Math.max(0, Math.floor(c.x - c.r)); x < Math.min(w, Math.ceil(c.x + c.r)); x++) {
        const dx = (x - c.x) / c.r, dy = (y - c.y) / c.r, d2 = dx * dx + dy * dy;
        const rag = 0.6 + 0.5 * vnoise(x * 0.7 + c.x, y * 0.7 + c.y);   // ragged edges
        if (d2 > rag * rag || hash(x * 13 + kind, y * 7 + variant) < 0.07) continue;   // gaps between needles
        const nz = Math.sqrt(Math.max(0, 1 - d2)), z = c.z + nz * c.r;
        const p = y * w + x;
        if (z <= zb[p]) continue;
        zb[p] = z;
        const lam = Math.max(0, dx * L[0] + dy * L[1] + nz * L[2]);
        const depthShade = 0.75 + 0.25 * (1 - y / h);                  // crown darker underneath
        const needles = 0.62 + 0.7 * hash(x * 3 + variant, y * 5 + kind) * (0.6 + 0.4 * vnoise(x * 0.5, y * 0.5));
        let lit = (0.34 + 0.9 * lam) * depthShade * needles;
        let col = base;
        if (kind === DOGWOOD && hash(x, y * 7 + variant) < 0.3) col = variant % 2 ? [240, 238, 228] : [236, 160, 190];
        if (kind === AZALEA && hash(x * 5 + 1, y * 3 + variant) < 0.62) {   // blooms: magenta, coral red or white
          col = AZALEA_BLOOM[variant];
          lit = Math.max(lit, 0.55) * (0.9 + 0.2 * hash(x, y));
        }
        const i = p * 4;
        data[i] = col[0] * lit; data[i + 1] = col[1] * lit * 1.02; data[i + 2] = col[2] * lit; data[i + 3] = 1;
      }
  }
  // mip chain (premultiplied 2x2 averages) so distant trees don't sparkle
  const levels = [{ w, h, d: data }];
  let cur = levels[0];
  while (cur.w > 4 && cur.h > 4) {
    const nw = cur.w >> 1, nh = cur.h >> 1, nd = new Float32Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const i = ((y * 2 + oy) * cur.w + x * 2 + ox) * 4, al = cur.d[i + 3];
        r += cur.d[i] * al; g += cur.d[i + 1] * al; b += cur.d[i + 2] * al; a += al;
      }
      const i = (y * nw + x) * 4;
      if (a > 0) { nd[i] = r / a; nd[i + 1] = g / a; nd[i + 2] = b / a; }
      nd[i + 3] = a / 4;
    }
    cur = { w: nw, h: nh, d: nd }; levels.push(cur);
  }
  return { w, h, levels };
}

export class RendererPlus {
  constructor(W = 1280, H = 960) {
    this.W = W; this.H = H;
    this.S = 1500; this.zmax = 1100;
    this.zs = new Float32Array(this.S);
    for (let i = 0; i < this.S; i++) this.zs[i] = 0.3 * Math.pow(this.zmax / 0.3, i / (this.S - 1));
    this.sprites = {};
    for (const k of [PINE, OAK, DOGWOOD, AZALEA, SPRUCE, MAPLE, BIG_OAK, JMAPLE, NPINE, PALM]) this.sprites[k] = [0, 1, 2].map(v => sprite(k, v));
    this.rgba = new Uint8ClampedArray(W * H * 4);
    this.zbuf = new Float32Array(W * H);
  }

  // per-hole grids: albedo and light (sun + soft tree shadows)
  prepare(hole) {
    const { rows, cols, terrain, height } = hole;
    const n = rows * cols;
    const alb = new Float32Array(n * 3), occ = new Float32Array(n);
    // tree shadows, cast away from the sun
    const tanEl = Math.tan(SUN_EL), sdx = -Math.cos(SUN_AZ), sdy = -Math.sin(SUN_AZ);
    for (const [x, y, th, rad, kind] of hole.trees) {
      const ch = kind === PALM ? th * 0.85 : kind === PINE ? th * 0.82 : kind === SPRUCE ? th * 0.45 : kind === NPINE ? th * 0.5 : th * 0.6, cr = kind === PINE ? rad * 1.25 : rad * 1.1;
      const off = ch / tanEl, stretch = 1 / Math.sin(SUN_EL);
      const cx = x + sdx * off, cy = y + sdy * off;
      const R = cr * stretch + 1;
      for (let r = Math.max(0, Math.floor((cy - R) * RES)); r < Math.min(rows, Math.ceil((cy + R) * RES)); r++)
        for (let c = Math.max(0, Math.floor((cx - R) * RES)); c < Math.min(cols, Math.ceil((cx + R) * RES)); c++) {
          const px = (c + 0.5) / RES - cx, py = (r + 0.5) / RES - cy;
          const along = px * sdx + py * sdy, across = -px * sdy + py * sdx;
          const d = Math.hypot(along / stretch, across) / cr;
          const v = (1 - sstep(0.55, 1.05, d)) * (0.75 + 0.25 * vnoise(c * 0.6, r * 0.6));
          if (v > occ[r * cols + c]) occ[r * cols + c] = v;
        }
      // trunk shadow line
      for (let t = 0; t < off; t += 0.5) {
        const c = Math.floor((x + sdx * t) * RES), r = Math.floor((y + sdy * t) * RES);
        if (r >= 0 && r < rows && c >= 0 && c < cols) occ[r * cols + c] = Math.max(occ[r * cols + c], 0.8);
      }
    }
    // sand mask for bunker lips
    const sand = new Float32Array(n);
    for (let i = 0; i < n; i++) sand[i] = terrain[i] === SAND ? 1 : 0;
    const sandB = blur(sand, rows, cols, 3);
    const light = new Float32Array(n);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c, t = terrain[i];
      const X = c / RES, Y = r / RES;
      let [R, G, B] = t === HEATHER ? heatherColor(X, Y) : (hole.links ? ALBEDO_LINKS : ALBEDO)[t];
      if (hole.links && t !== GREEN && t !== SAND && t !== WATER) {   // cliff and dune faces: bare earth and rock
        const c1 = Math.max(0, c - 1), c2 = Math.min(cols - 1, c + 1), r1 = Math.max(0, r - 1), r2 = Math.min(rows - 1, r + 1);
        const sl = Math.hypot((height[r * cols + c2] - height[r * cols + c1]) / ((c2 - c1) / RES), (height[r2 * cols + c] - height[r1 * cols + c]) / ((r2 - r1) / RES));
        const k = sstep(CLIFF_SLOPE * 0.8, CLIFF_SLOPE * 1.3, sl);
        if (k > 0) {
          const v = 0.8 + 0.4 * fbm(X * 0.7, Y * 0.7 + 3, 3), dk = fbm(X * 0.25 + 7, Y * 0.25, 2);
          const rr = (dk > 0.55 ? 112 : 146) * v, rg = (dk > 0.55 ? 104 : 130) * v, rb = (dk > 0.55 ? 96 : 104) * v;   // dark basalt and sandy earth
          R += (rr - R) * k; G += (rg - G) * k; B += (rb - B) * k;
        }
      }
      const big = 0.9 + 0.2 * fbm(X * 0.08, Y * 0.08, 3);   // large patchy variation
      let m = big;
      if (t === STRAW) { const k = fbm(X * 0.5, Y * 0.5, 3); R *= 0.85 + 0.3 * k; G *= 0.85 + 0.3 * k; B *= 0.8 + 0.3 * k; }
      if (t === SAND && sandB[i] < 0.8) m *= 0.8 + 0.25 * (sandB[i] / 0.8);   // shaded face of the lip
      if (t !== SAND && sandB[i] > 0.05) { R *= 0.92; G *= 0.95; }             // longer grass around bunkers
      alb[i * 3] = R * m; alb[i * 3 + 1] = G * m; alb[i * 3 + 2] = B * m;
      const cl = Math.max(0, c - 1), cr = Math.min(cols - 1, c + 1), ru = Math.max(0, r - 1), rd = Math.min(rows - 1, r + 1);
      const [gx, gy] = greenRelief(t, (height[r * cols + cr] - height[r * cols + cl]) / ((cr - cl) / RES),
                                   (height[rd * cols + c] - height[ru * cols + c]) / ((rd - ru) / RES));
      const nl = Math.hypot(gx, gy, 1);
      const lam = Math.max(0, (-gx * SUN[0] - gy * SUN[1] + SUN[2]) / nl);
      const sh = 1 - 0.78 * occ[i];
      light[i] = t === WATER ? 1 - 0.35 * occ[i] : 0.42 * (1 - 0.25 * occ[i]) + 0.95 * lam * sh;
    }
    // how deep into the heather each cell is (0 at its edge, 1 two yards in): the tufts grow in
    // over that, so the edge of the deep rough is a soft bank of grass, not a wall
    const hm = new Float32Array(n);
    for (let i = 0; i < n; i++) hm[i] = terrain[i] === HEATHER ? 1 : 0;
    const hb = blur(hm, rows, cols, 10);
    for (let i = 0; i < n; i++) hm[i] = hm[i] ? sstep(0.35, 0.95, hb[i]) : 0;
    this.tuft = hm;
    this.alb = alb; this.light = light; this.hole = hole;
    this.scen = prepareScenery(hole);     // a clubhouse and its grounds, where the course has one
    // real trees in a band just outside the hole, so nearby woods aren't a flat wall
    const rng = makeRng(977 * (hole.number || 1) + 13), extra = [];
    // the band matches the hole's own woods: mostly pines in Georgia, mostly hardwoods in Indiana
    const woody = hole.trees.filter(t => t[4] !== AZALEA);
    const oakShare = woody.length ? woody.filter(t => t[4] === OAK).length / woody.length : 0.15;
    const local = woody.filter(t => t[4] === SPRUCE || t[4] === MAPLE || t[4] === NPINE).length > woody.length * 0.1;   // courses with their own tree mix
    const BAND = 26, area = (hole.W + 2 * BAND) * (hole.L + 2 * BAND) - hole.W * hole.L;
    for (let k = 0; k < (hole.links ? 0 : area / 26); k++) {   // a links has no woods around it
      const x = rng.uniform(-BAND, hole.W + BAND), y = rng.uniform(-BAND, hole.L + BAND);
      const r1 = rng.random(), r2 = rng.random(), r3 = rng.random();
      if (x >= -1 && x <= hole.W + 1 && y >= -1 && y <= hole.L + 1) continue;
      if (inClearing(this.scen, x, y)) continue;
      if (local) {   // copy a random tree of the hole's own, so the band has the same species and sizes
        const t = woody[Math.floor(r3 * woody.length)];
        extra.push([x, y, t[2] * (0.85 + 0.3 * r1), t[3] * (0.85 + 0.3 * r2), t[4]]);
      } else extra.push(r3 >= Math.max(0.15, oakShare) ? [x, y, 16 + 11 * r1, 2.6 + r2, PINE] : [x, y, 10 + 6 * r1, 4.5 + 2 * r2, OAK]);
    }
    this.trees = hole.trees.concat(extra);
    this.BAND = BAND;
  }

  render(hole, cam) {
    if (this.hole !== hole) this.prepare(hole);
    const wet = !!hole.wet, dim = wet ? 0.8 : 1;   // rain: an overcast sky and flatter, darker light
    HAZE.splice(0, 3, ...(wet ? WET_HAZE : DRY_HAZE));
    const { W, H, S, zs, rgba, zbuf, alb, light } = this;
    const hm = hole.height, rows = hole.rows, cols = hole.cols;
    const t0 = performance.now();
    for (let c = 0; c < W; c++) {
      const u = (c - W / 2 + 0.5) / cam.f;
      const dx = cam.fx + cam.rx * u, dy = cam.fy + cam.ry * u;
      let ybuf = H;
      for (let s = 0; s < S && ybuf > 0; s++) {
        const z = zs[s];
        const px = cam.x + dx * z, py = cam.y + dy * z;
        const inside = px >= 0 && px < hole.W && py >= 0 && py < hole.L;
        let gx = px * RES - 0.5, gy = py * RES - 0.5;
        gx = gx < 0 ? 0 : (gx > cols - 1.001 ? cols - 1.001 : gx);
        gy = gy < 0 ? 0 : (gy > rows - 1.001 ? rows - 1.001 : gy);
        const c0 = gx | 0, r0 = gy | 0, tx = gx - c0, ty = gy - r0;
        const k = r0 * cols + c0;
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        let h = hm[k] * w00 + hm[k + 1] * w10 + hm[k + cols] * w01 + hm[k + cols + 1] * w11;
        let R, G, B, wood = false, grass = 0, g0 = h, sg = null, sk = 0;
        if (inside) {
          const k3 = k * 3, kc = (k + cols) * 3;
          R = alb[k3] * w00 + alb[k3 + 3] * w10 + alb[kc] * w01 + alb[kc + 3] * w11;
          G = alb[k3 + 1] * w00 + alb[k3 + 4] * w10 + alb[kc + 1] * w01 + alb[kc + 4] * w11;
          B = alb[k3 + 2] * w00 + alb[k3 + 5] * w10 + alb[kc + 2] * w01 + alb[kc + 5] * w11;
          const L = light[k] * w00 + light[k + 1] * w10 + light[k + cols] * w01 + light[k + cols + 1] * w11;
          const t = hole.terrain[Math.round(gy) * cols + Math.round(gx)];
          let m = 1;
          const tf = this.tuft[k] * w00 + this.tuft[k + 1] * w10 + this.tuft[k + cols] * w01 + this.tuft[k + cols + 1] * w11;
          if (tf > 0) {   // 3-5 ft clumps, parted round the ball (3 yds in front of the camera) so its lie stays in view
            const db = Math.hypot(px - cam.x - cam.fx * 3, py - cam.y - cam.fy * 3);
            const gh = clump(px, py, z) * tf * sstep(1.2, 3.5, db);
            h += gh; grass = gh;
            m *= 0.72 + 0.28 * gh / HEATHER_H;   // seen from above, the gaps between clumps are in shade
          }
          if (t === HEATHER) {
            if (z < 140) m *= 1 + (1 - z / 140) * 0.28 * (vnoise(px * 4.5, py * 4.5) * 0.5 + vnoise(px * 11, py * 11) * 0.5 - 0.5);   // tussocks and seed heads
          }
          if (t === WATER) {
            // sky reflected at a grazing angle, deeper colour looking down, small ripples
            const down = (cam.z - h) / z;
            const fres = Math.min(0.85, 0.12 + 0.75 * Math.exp(-down * 7));
            const rip = 1 + 0.1 * (vnoise(px * 1.2, py * 3.1) - 0.5) + (z < 60 ? 0.08 * (vnoise(px * 6, py * 9) - 0.5) : 0);
            R = (R * L * (1 - fres) + 196 * fres) * rip; G = (G * L * (1 - fres) + 214 * fres) * rip; B = (B * L * (1 - fres) + 230 * fres) * rip;
          } else {
          if (t === FAIRWAY || t === TEE) m = 0.94 + 0.12 * sstep(-0.25, 0.25, Math.sin(py * Math.PI / 9));   // mowing stripes
          else if (t === GREEN) m = 0.97 + 0.06 * sstep(-0.3, 0.3, Math.sin((px + py) * Math.PI / 3));
          if (z < 90) {   // close-up grass/sand grain, faded out with distance
            const amp = (1 - z / 90) * (t === SAND ? 0.08 : t === STRAW ? 0.22 : t === GREEN ? 0.07 : 0.16);
            m *= 1 + amp * (vnoise(px * 6, py * 6) * 0.6 + vnoise(px * 17, py * 17) * 0.4 - 0.5) * 2;
          }
          m *= L * dim;
          R *= m; G *= m; B *= m;
          }
        } else if (this.scen && (sg = sceneryGround(this.scen, px, py, h))) {
          // the clubhouse grounds: lawn, parking, the pool deck
          R = sg.R * 0.92; G = sg.G * 0.92; B = sg.B * 0.92; h = sg.h;
        } else if (hole.links && (sk = hole.seaAt(px, py))) {
          if (sk === 1) {   // the sea: sky reflected at a grazing angle, swell and a little foam
            h = hole.spec.sea.z;
            const down = (cam.z - h) / z, fres = Math.min(0.88, 0.14 + 0.75 * Math.exp(-down * 7));
            const sw = vnoise(px * 0.08 + py * 0.03, py * 0.11), rip = 1 + 0.09 * (sw - 0.5) + (z < 120 ? 0.06 * (vnoise(px * 1.3, py * 2.9) - 0.5) : 0);
            R = (30 * (1 - fres) + 190 * fres) * rip; G = (64 * (1 - fres) + 208 * fres) * rip; B = (82 * (1 - fres) + 226 * fres) * rip;
            if (sw > 0.86 && z < 400) { R = G = B = 236; }
          } else {          // the beach
            h = Math.min(h, hole.spec.sea.z + 1.2) + 0.4 * vnoise(px * 0.2, py * 0.2);
            const k = 0.9 + 0.12 * vnoise(px * 0.7, py * 0.7);
            R = 222 * k; G = 206 * k; B = 168 * k;
          }
        } else if (hole.links) {
          // open dunes beyond a links' holes: low lumpy ground in marram grass
          const detail = Math.max(0, 1 - z / 700);
          const cn = fbm(px * 0.05, py * 0.05, 3), fine = fbm(px * 0.5, py * 0.5, 2);
          h += 2.5 * cn + 1.2 * Math.sin(px * 0.06) * Math.cos(py * 0.05);
          const k = (0.78 + 0.3 * cn) * (1 + 0.12 * (fine - 0.5) * detail);
          const hc = heatherColor(px, py);   // the same heather and marram as the deep rough
          R = hc[0] * k; G = hc[1] * k; B = hc[2] * k;
          const out = Math.hypot(Math.max(0, -px, px - hole.W), Math.max(0, -py, py - hole.L));
          g0 = h;
          const gh = clump(px, py, z) * sstep(0, 3, out);
          h += gh; grass = gh;
          const sh = 0.72 + 0.28 * gh / HEATHER_H; R *= sh; G *= sh; B *= sh;
        } else if (Math.hypot(Math.max(0, -px, px - hole.W), Math.max(0, -py, py - hole.L)) < this.BAND) {
          // forest floor under the trees just outside the hole
          const k = 0.5 + 0.35 * fbm(px * 0.4, py * 0.4, 3);
          R = 104 * k; G = 80 * k; B = 50 * k;
        } else {
          // the woods beyond the hole: a lumpy canopy of tree crowns over shaded trunks
          const detail = Math.max(0, 1 - z / 700);                         // fewer, softer lumps far away
          const cn = fbm(px * 0.22, py * 0.22, detail > 0.3 ? 3 : 2);
          h += 14 + 3 * Math.sin(px * 0.11) * Math.cos(py * 0.09) + 4.5 * cn * (0.4 + 0.6 * detail);
          const lit = 0.5 + 0.75 * sstep(0.3, 0.8, cn) * (0.5 + 0.5 * detail);
          R = 36 * lit; G = 72 * lit; B = 34 * lit;
          wood = true;
        }
        const sy = cam.horizon - (h - cam.z) / z * cam.f;
        const top = Math.max(0, Math.ceil(sy - 0.5));
        if (top < ybuf) {
          const fg = Math.min(0.92, 1 - Math.exp(-z / 560));
          R = R * (1 - fg) + HAZE[0] * fg; G = G * (1 - fg) + HAZE[1] * fg; B = B * (1 - fg) + HAZE[2] * fg;
          // the face of the tree line: crowns on top, trunks and shade below
          const crownBase = g0 + 7.5, trunkLine = vnoise(px * 1.7 + py * 1.7, 3.3) > 0.62;
          const tr = 70 * (1 - fg) + HAZE[0] * fg, tg = 56 * (1 - fg) + HAZE[1] * fg, tb = 40 * (1 - fg) + HAZE[2] * fg;
          const ur = 26 * (1 - fg) + HAZE[0] * fg, ug = 40 * (1 - fg) + HAZE[1] * fg, ub = 24 * (1 - fg) + HAZE[2] * fg;
          for (let y = top; y < ybuf; y++) {
            const p = y * W + c, q = p * 4;
            let r = R, g = G, b = B;
            if (grass > 0.08) {
              // the face of the grass: shaded, darker stems low down, lit blades higher up and
              // pale seed heads at the tips, in streaks (each screen column is a different blade)
              const wh = cam.z + (cam.horizon - y) * z / cam.f;
              const fr = Math.max(0, Math.min(1, (wh - g0) / grass));
              const near = 1 - fg;
              const blade = z < 90 ? 0.74 + 0.52 * vnoise(c * 0.83 + s * 0.17, y * 0.03 + s * 0.9) : 1;
              const low = (1 - sstep(0.05, 0.6, fr)) * near * 0.65;   // olive stems in the shade at the bottom
              r += (STEM[0] * dim - r) * low; g += (STEM[1] * dim - g) * low; b += (STEM[2] * dim - b) * low;
              const gp = sstep(0.52, 0.78, vnoise(px * 0.19 + 7, py * 0.19)) * near * 0.5;   // patches of greener grass among the fescue
              r += (104 * dim - r) * gp; g += (118 * dim - g) * gp; b += (64 * dim - b) * gp;
              const mul = 1 + ((0.5 + 0.6 * sstep(0, 0.85, fr)) * blade - 1) * near;
              r *= mul; g *= mul; b *= mul;
              const tip = sstep(0.78, 1, fr) * (0.3 + 0.7 * vnoise(px * 6.3, py * 6.3 + y * 0.02)) * near * 0.45;
              const sc = vnoise(px * 2.1 + 3, py * 2.1) > 0.5 ? SEED : SEED_PALE;
              r += (sc[0] * dim - r) * tip; g += (sc[1] * dim - g) * tip; b += (sc[2] * dim - b) * tip;
            } else if (wood) {
              const wh = cam.z + (cam.horizon - y) * z / cam.f;   // height of this pixel on the wall
              if (wh < crownBase) { if (trunkLine) { r = tr; g = tg; b = tb; } else { r = ur; g = ug; b = ub; } }
              else if (wh < crownBase + 2) { const k = (wh - crownBase) / 2; r = ur + (R - ur) * k; g = ug + (G - ug) * k; b = ub + (B - ub) * k; }
            }
            rgba[q] = r; rgba[q + 1] = g; rgba[q + 2] = b; rgba[q + 3] = 255;
            zbuf[p] = z;
          }
          ybuf = top;
        }
      }
      // sky with clouds on a high plane, fading into haze at the horizon
      const az = cam.yaw + Math.atan(u);
      for (let y = 0; y < ybuf; y++) {
        const e = Math.atan((cam.horizon - y) / cam.f);
        const t = Math.max(0, e) / 0.6;
        let R = 200 - 135 * Math.min(1, t * 1.3), G = 218 - 100 * Math.min(1, t * 1.3), B = 232 - 32 * Math.min(1, t * 1.3);
        if (wet) {   // low, heavy rain clouds right across the sky, darker overhead, with ragged lighter patches
          R = 150 - 50 * Math.min(1, t); G = 155 - 50 * Math.min(1, t); B = 162 - 46 * Math.min(1, t);
          if (e > 0.005) {
            const dist = 1 / Math.tan(e), cx = Math.sin(az) * dist * 3, cy = Math.cos(az) * dist * 3;
            const n = fbm(cx * 0.12 + 7, cy * 0.12, 5), k = 0.8 + 0.35 * n;
            const fade = sstep(0.0, 0.1, e);
            R = R * (1 - fade) + R * k * fade; G = G * (1 - fade) + G * k * fade; B = B * (1 - fade) + B * k * fade;
          }
        } else if (e > 0.01) {
          const dist = 1 / Math.tan(e);
          const cx = Math.sin(az) * dist * 3, cy = Math.cos(az) * dist * 3;
          const d = sstep(0.5, 0.78, fbm(cx * 0.18 + 3, cy * 0.18, 5));
          const shade = 0.78 + 0.22 * sstep(0.4, 0.8, fbm(cx * 0.18 + 3.1, cy * 0.18 - 0.08, 4));
          const fade = sstep(0.02, 0.12, e);
          const a = d * fade * 0.95;
          R = R * (1 - a) + 250 * shade * a; G = G * (1 - a) + 250 * shade * a; B = B * (1 - a) + 252 * shade * a;
        }
        const q = (y * W + c) * 4;
        rgba[q] = R; rgba[q + 1] = G; rgba[q + 2] = B; rgba[q + 3] = 255;
        zbuf[y * W + c] = 1e9;
      }
    }
    drawScenery(this, this.scen, cam, (z) => Math.min(0.92, 1 - Math.exp(-z / 560)), HAZE);
    this._drawTrees(hole, cam);
    if (this._drawFlag) this._drawFlag(hole, cam);
    this.ms = performance.now() - t0;
    return new ImageData(new Uint8ClampedArray(rgba), W, H);
  }

  _drawTrees(hole, cam) {
    const { W, H, rgba, zbuf } = this;
    const items = [];
    const halfFov = W / 2 / cam.f;
    const trees = this.trees || hole.trees;
    trees.forEach((t, i) => {
      const dx = t[0] - cam.x, dy = t[1] - cam.y, depth = dx * cam.fx + dy * cam.fy;
      if (depth < 1 || depth > 1000) return;
      const side = dx * cam.rx + dy * cam.ry;
      if (Math.abs(side) > depth * halfFov + t[3] * 3) return;
      items.push([depth, side, i]);
    });
    items.sort((a, b) => b[0] - a[0]);
    for (const [depth, side, i] of items) {
      const [x, y, th, rad, kind] = trees[i];
      const sp = kind === PHOTO ? photoSprite(trees[i][5]) : this.sprites[kind][i % 3];
      if (!sp) continue;
      // broadleaf crowns keep the picture's own proportions, so tall oaks don't get squeezed into lollipops
      const widthY = kind === PHOTO ? th * sp.w / sp.h : kind === PINE ? rad * 3.0 : kind === SPRUCE ? rad * 2.3 : kind === NPINE ? rad * 2.6 : kind === PALM ? rad * 2.4 : kind === AZALEA ? rad * 2.3 : Math.max(rad * 2.5, th * sp.w / sp.h * 0.95);
      const flip = kind !== PHOTO && (i * 2654435761 >>> 0) % 2 === 1;   // (a photo is never mirrored: signs have writing)   // mirror half the trees so neighbours differ
      const hpx = th / depth * cam.f, wpx = widthY / depth * cam.f;
      if (hpx < 2) continue;
      const lv = Math.max(0, Math.min(sp.levels.length - 1, Math.floor(Math.log2(sp.h / hpx))));
      const L = sp.levels[lv];
      const g = hole.heightAt(x, y);
      const sx = W / 2 + side / depth * cam.f, baseY = cam.horizon - (g - cam.z) / depth * cam.f;
      const x0 = sx - wpx / 2, y0 = baseY - hpx;
      const fg = Math.min(0.92, 1 - Math.exp(-depth / 560));
      const ya = Math.max(0, Math.floor(y0)), yb = Math.min(H, Math.ceil(y0 + hpx)), xa = Math.max(0, Math.floor(x0)), xb = Math.min(W, Math.ceil(x0 + wpx));
      const smooth = hpx > L.h * 1.3;   // enlarged past the picture's resolution: blend neighbouring texels
      for (let yy = ya; yy < yb; yy++) {
        const fy = (yy + 0.5 - y0) / hpx * L.h - 0.5;
        const sy = Math.min(L.h - 1, Math.max(0, Math.round(fy)));
        for (let xx = xa; xx < xb; xx++) {
          const p = yy * W + xx;
          if (zbuf[p] <= depth) continue;
          const fx0 = (xx + 0.5 - x0) / wpx * L.w - 0.5, fx = flip ? L.w - 1 - fx0 : fx0;
          let cr, cg, cb, a;
          if (smooth) {
            const x0i = Math.max(0, Math.min(L.w - 2, Math.floor(fx))), y0i = Math.max(0, Math.min(L.h - 2, Math.floor(fy)));
            const tx = Math.min(1, Math.max(0, fx - x0i)), ty = Math.min(1, Math.max(0, fy - y0i));
            cr = 0; cg = 0; cb = 0; a = 0;
            for (const [ox, oy, wt] of [[0, 0, (1 - tx) * (1 - ty)], [1, 0, tx * (1 - ty)], [0, 1, (1 - tx) * ty], [1, 1, tx * ty]]) {
              const i = ((y0i + oy) * L.w + x0i + ox) * 4, al = L.d[i + 3] * wt;
              cr += L.d[i] * al; cg += L.d[i + 1] * al; cb += L.d[i + 2] * al; a += al;
            }
            if (a < 0.04) continue;
            cr /= a; cg /= a; cb /= a;
            a = Math.min(1, a * 1.15);
          } else {
            const sx2 = Math.min(L.w - 1, Math.max(0, Math.round(fx)));
            const si = (sy * L.w + sx2) * 4;
            a = L.d[si + 3];
            if (a < 0.04) continue;
            cr = L.d[si]; cg = L.d[si + 1]; cb = L.d[si + 2];
          }
          const q = p * 4;
          const r = cr * (1 - fg) + HAZE[0] * fg, gg = cg * (1 - fg) + HAZE[1] * fg, b = cb * (1 - fg) + HAZE[2] * fg;
          rgba[q] = rgba[q] * (1 - a) + r * a; rgba[q + 1] = rgba[q + 1] * (1 - a) + gg * a; rgba[q + 2] = rgba[q + 2] * (1 - a) + b * a;
          if (a > 0.5) zbuf[p] = depth;
        }
      }
    }
  }
}

function blur(a, rows, cols, r) {
  const tmp = new Float32Array(a.length), out = new Float32Array(a.length);
  for (let y = 0; y < rows; y++) { let s = 0; for (let x = -r; x < cols + r; x++) { if (x + r < cols) s += a[y * cols + Math.min(cols - 1, x + r)]; if (x - r - 1 >= 0) s -= a[y * cols + x - r - 1]; if (x >= 0 && x < cols) tmp[y * cols + x] = s / (2 * r + 1); } }
  for (let x = 0; x < cols; x++) { let s = 0; for (let y = -r; y < rows + r; y++) { if (y + r < rows) s += tmp[Math.min(rows - 1, y + r) * cols + x]; if (y - r - 1 >= 0) s -= tmp[(y - r - 1) * cols + x]; if (y >= 0 && y < rows) out[y * cols + x] = s / (2 * r + 1); } }
  return out;
}

// flag and the putting-green contour grid are shared with the classic renderer
RendererPlus.prototype._drawFlag = Renderer.prototype._drawFlag;
RendererPlus.prototype.drawGreenGrid = Renderer.prototype.drawGreenGrid;
