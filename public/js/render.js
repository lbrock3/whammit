// Links-386-style renderer: a heightfield ray-caster drawn into an RGBA
// buffer, pixel-art tree sprites with a depth test, flag and cup, and a
// pre-drawn sky.  The scene is rendered once per shot, like the original.

import { photoPic } from "./photos.js";
import { prepareScenery, sceneryGround, drawScenery } from "./scenery.js";
import { RES, GREEN, FRINGE, WATER, SAND, PINE, OAK, DOGWOOD, AZALEA, SPRUCE, MAPLE, BIG_OAK, JMAPLE, NPINE, PHOTO, PALM, makeRng, valueNoise } from "/shared/course.js";

const DRY_HAZE = [168, 188, 204], WET_HAZE = [140, 146, 152];
const HAZE = DRY_HAZE.slice();   // set for each render: grey murk when it's raining
const WOODS = [30, 66, 30];
const DUNES = [134, 122, 76];   // heather and marram grass beyond a links' holes

export class Camera {
  constructor(x, y, z, yaw, horizon, f) {
    Object.assign(this, { x, y, z, yaw, horizon, f });
    this.fx = Math.sin(yaw); this.fy = Math.cos(yaw);
    this.rx = Math.cos(yaw); this.ry = -Math.sin(yaw);
  }
  project(x, y, z, W) {
    const dx = x - this.x, dy = y - this.y;
    const depth = dx * this.fx + dy * this.fy;
    if (depth < 0.3) return null;
    const side = dx * this.rx + dy * this.ry;
    return [W / 2 + side / depth * this.f, this.horizon - (z - this.z) / depth * this.f, depth];
  }
  screenToYaw(sx, W) { return this.yaw + Math.atan((sx - W / 2) / this.f); }
}

export function shotCamera(hole, bx, by, yaw, putting, viewH) {
  const back = putting ? 4.5 : 3.0;
  const cx = bx - Math.sin(yaw) * back, cy = by - Math.cos(yaw) * back;
  const gz = Math.max(hole.heightAt(cx, cy), hole.heightAt(bx, by));
  if (putting) return new Camera(cx, cy, gz + 2.6, yaw, Math.round(viewH * 0.16), 470);
  return new Camera(cx, cy, gz + 2.0, yaw, Math.round(viewH * 0.40), 520);
}

// ------------------------------------------------------------ sprites

function blobCanopy(w, h, rng, base, n, cxr, cyr, rr) {
  const a = new Float32Array(w * h * 4);
  for (let k = 0; k < n; k++) {
    const cx = rng.uniform(...cxr) * w, cy = rng.uniform(...cyr) * h, r = rng.uniform(...rr) * w;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (Math.hypot(x - cx, y - cy) >= r) continue;
      const light = 1 + 0.35 * Math.max(-1, Math.min(1, ((cx - x) + (cy - y)) / (r + 1e-3)));
      const i = (y * w + x) * 4;
      a[i] = base[0] * light; a[i + 1] = base[1] * light; a[i + 2] = base[2] * light; a[i + 3] = 255;
    }
  }
  for (let i = 0; i < w * h; i++) {
    const d = rng.normal(0, 9);
    for (let c = 0; c < 3; c++) a[i * 4 + c] = Math.max(0, Math.min(255, a[i * 4 + c] + d));
    if (a[i * 4 + 3] > 0 && rng.random() < 0.12) a[i * 4 + 3] = 0;
  }
  return a;
}

function makeSprite(kind, variant) {
  const rng = makeRng(kind * 31 + variant * 7 + 5);
  let w, h, a;
  const put = (x, y, r, g, b) => { const i = (y * w + x) * 4; a[i] = r; a[i + 1] = g; a[i + 2] = b; a[i + 3] = 255; };
  if (kind === PINE) {
    w = 28; h = 72;
    a = blobCanopy(w, h, rng, [36, 84, 34], 26, [0.2, 0.8], [0.04, 0.46], [0.12, 0.26]);
    const tx = (w >> 1) + rng.int(3) - 1;
    for (let y = Math.floor(h * 0.3); y < h; y++) for (let x = tx - 1; x < tx + 2; x++)
      if (a[(y * w + x) * 4 + 3] === 0 || y > h * 0.5) { const s = x < tx ? 1.15 : 0.85; put(x, y, 92 * s, 66 * s, 44 * s); }
  } else if (kind === OAK) {
    w = 44; h = 40;
    a = blobCanopy(w, h, rng, [48, 98, 36], 30, [0.18, 0.82], [0.12, 0.6], [0.12, 0.24]);
    const tx = w >> 1;
    for (let y = Math.floor(h * 0.55); y < h; y++) for (let x = tx - 2; x < tx + 2; x++)
      if (a[(y * w + x) * 4 + 3] === 0 || y > h * 0.75) put(x, y, 86, 62, 40);
  } else if (kind === BIG_OAK) {   // the lone specimen oak: a wide dome on a short, thick trunk
    w = 66; h = 42;
    a = blobCanopy(w, h, rng, [50, 98, 36], 60, [0.06, 0.94], [0.06, 0.58], [0.1, 0.2]);
    const tx = w >> 1;
    for (let y = Math.floor(h * 0.5); y < h; y++) { const hw = 3 + Math.round(3 * Math.pow((y - h * 0.5) / (h * 0.5), 4)); for (let x = tx - hw; x < tx + hw; x++)
      if (a[(y * w + x) * 4 + 3] === 0 || y > h * 0.62) put(x, y, 86, 62, 40); }
  } else if (kind === JMAPLE) {    // Japanese maple: a low, wide red crown
    w = 40; h = 30;
    a = blobCanopy(w, h, rng, [[150, 40, 30], [132, 30, 34], [168, 58, 34]][variant], 30, [0.12, 0.88], [0.14, 0.6], [0.12, 0.22]);
    const tx = w >> 1;
    for (let y = Math.floor(h * 0.6); y < h; y++) for (let x = tx - 1; x < tx + 2; x++)
      if (a[(y * w + x) * 4 + 3] === 0 || y > h * 0.8) put(x, y, 86, 62, 40);
  } else if (kind === PALM) {      // sabal palm: thin bare trunk, a round head of fronds on top
    w = 26; h = 52;
    a = new Float32Array(w * h * 4);
    const base = [[70, 104, 46], [62, 98, 44], [84, 112, 52]][variant];
    for (let f = 0; f < 12; f++) {
      const ang = f / 12 * Math.PI * 2;
      for (let s = 0; s <= 10; s++) {
        const t = s / 10, x = Math.round(w / 2 + Math.cos(ang) * w * 0.46 * t), y = Math.round(h * 0.18 - Math.sin(ang) * h * 0.08 * t + h * 0.12 * t * t);
        for (const [ox, oy] of [[0, 0], [1, 0], [0, 1]]) if (x + ox >= 0 && x + ox < w && y + oy >= 0 && y + oy < h) {
          const l = 1 + 0.3 * Math.cos(ang + 2.2) - 0.2 * t, i = ((y + oy) * w + x + ox) * 4;
          a[i] = base[0] * l; a[i + 1] = base[1] * l; a[i + 2] = base[2] * l; a[i + 3] = 255;
        }
      }
    }
    for (let y = Math.floor(h * 0.2); y < h; y++) { put(w >> 1, y, 110, 90, 66); put((w >> 1) - 1, y, 92, 74, 54); }
  } else if (kind === NPINE) {     // small northern pine: open whorls of dark tufts on a short trunk
    w = 30; h = 44;
    a = blobCanopy(w, h, rng, [[34, 72, 46], [30, 64, 42], [52, 84, 48]][variant], 26, [0.08, 0.92], [0.04, 0.8], [0.1, 0.2]);
    for (let y = 0; y < h * 0.82; y++) if (((y / h * 7) | 0) % 2 && rng.random() < 0.6) for (let x = 0; x < w; x++) if (Math.abs(x - w / 2) > w * 0.12 * (1 + y / h)) a[(y * w + x) * 4 + 3] = 0;   // gaps between whorls
    const tx = w >> 1;
    for (let y = Math.floor(h * 0.2); y < h; y++) put(tx, y, 86, 62, 40);
  } else if (kind === SPRUCE) {    // a dense cone to the ground
    w = 26; h = 56;
    const base = [[30, 70, 44], [36, 76, 50], [76, 110, 110]][variant];
    a = new Float32Array(w * h * 4);
    for (let y = 1; y < h - 2; y++) {
      const half = (w / 2 - 1) * Math.pow(y / h, 0.95) * (0.82 + 0.18 * ((y % 5) / 4));
      for (let x = 0; x < w; x++) {
        const u = (x - w / 2 + 0.5) / (half + 0.5);
        if (Math.abs(u) > 1 || rng.random() < 0.08) continue;
        const light = 1.15 - 0.4 * (u + 1) / 2 + rng.normal(0, 0.07);
        const i = (y * w + x) * 4;
        a[i] = base[0] * light; a[i + 1] = base[1] * light; a[i + 2] = base[2] * light; a[i + 3] = 255;
      }
    }
    for (let y = h - 3; y < h; y++) { put(w >> 1, y, 80, 58, 40); put((w >> 1) - 1, y, 92, 66, 44); }
  } else if (kind === MAPLE) {
    w = 42; h = 42;
    a = blobCanopy(w, h, rng, [[58, 104, 36], [68, 114, 40], [54, 96, 34]][variant], 34, [0.16, 0.84], [0.12, 0.66], [0.13, 0.25]);
    const tx = w >> 1;
    for (let y = Math.floor(h * 0.62); y < h; y++) for (let x = tx - 2; x < tx + 2; x++)
      if (a[(y * w + x) * 4 + 3] === 0 || y > h * 0.8) put(x, y, 86, 62, 40);
  } else if (kind === AZALEA) {
    w = 40; h = 16;
    a = blobCanopy(w, h, rng, [42, 86, 34], 22, [0.12, 0.88], [0.45, 0.95], [0.1, 0.18]);
    const bloom = [[226, 58, 150], [236, 84, 92], [246, 236, 240]][variant];
    for (let i = 0; i < w * h; i++) if (a[i * 4 + 3] > 0 && rng.random() < 0.55) { a[i * 4] = bloom[0]; a[i * 4 + 1] = bloom[1]; a[i * 4 + 2] = bloom[2]; }
  } else {
    w = 30; h = 26;
    a = blobCanopy(w, h, rng, [64, 112, 44], 16, [0.2, 0.8], [0.15, 0.65], [0.15, 0.3]);
    const pink = rng.random() < 0.5;
    for (let i = 0; i < w * h; i++) if (a[i * 4 + 3] > 0 && rng.random() < 0.28) {
      a[i * 4] = pink ? 236 : 244; a[i * 4 + 1] = pink ? 140 : 244; a[i * 4 + 2] = pink ? 180 : 236;
    }
    const tx = w >> 1;
    for (let y = Math.floor(h * 0.7); y < h; y++) { put(tx - 1, y, 86, 62, 40); put(tx, y, 86, 62, 40); }
  }
  return { w, h, data: Uint8ClampedArray.from(a) };
}

// ------------------------------------------------------------ renderer

export class Renderer {
  constructor(W = 640, H = 352, steps = 560, zmax = 900) {
    this.W = W; this.H = H; this.S = steps; this.zmax = zmax;
    this.zs = new Float32Array(steps);
    for (let i = 0; i < steps; i++) this.zs[i] = 0.35 * Math.pow(zmax / 0.35, i / (steps - 1));
    this.fog = this.zs.map(z => Math.min(0.8, Math.max(0, (z - 160) / 700)));
    this.sprites = {};
    for (const k of [PINE, OAK, DOGWOOD, AZALEA, SPRUCE, MAPLE, BIG_OAK, JMAPLE, NPINE, PALM]) this.sprites[k] = [0, 1, 2].map(v => makeSprite(k, v));
    this._makeSky();
    this.rgba = new Uint8ClampedArray(W * H * 4);
    this.zbuf = new Float32Array(W * H);
  }

  _makeSky(wet = false) {
    const w = 2048, h = 2 * this.H, H = this.H;
    const rng = makeRng(7);
    const n1 = valueNoise(h, w, 48, rng), n2 = valueNoise(h, w, 16, rng);
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    const sky = new Uint8ClampedArray(w * h * 3);
    for (let y = 0; y < h; y++) {
      const t = Math.pow(Math.min(1, y / H), 1.3);
      const base = wet ? [96 + (150 - 96) * t, 100 + (156 - 100) * t, 112 + (162 - 112) * t]   // rain: a low grey overcast
                       : [58 + (176 - 58) * t, 104 + (204 - 104) * t, 196 + (232 - 196) * t];
      const fade = wet ? 0.8 : Math.max(0, Math.min(1, 1.2 - t * 1.6));
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const c = Math.max(0, Math.min(1, (n1[i] + 0.5 * n2[i] - 0.55) * 2.5)) * fade;
        const d = (bayer[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 6;
        for (let k = 0; k < 3; k++) sky[i * 3 + k] = wet ? base[k] * (1 - 0.25 * c) + 128 * 0.25 * c + d : base[k] * (1 - c) + 250 * c + d;
      }
    }
    if (wet) { this.wetSky = sky; return; }
    this.sky = sky; this.skyW = w;
  }

  render(hole, cam) {
    const { W, H, S, zs, fog } = this;
    HAZE.splice(0, 3, ...(hole.wet ? WET_HAZE : DRY_HAZE));
    if (hole.wet && !this.wetSky) this._makeSky(true);
    const sky = hole.wet ? this.wetSky : this.sky;
    const rgba = this.rgba, zbuf = this.zbuf;
    const hm = hole.height, colors = hole.colors, rows = hole.rows, cols = hole.cols;
    if (this._scenHole !== hole) { this.scen = prepareScenery(hole); this._scenHole = hole; }
    const scen = this.scen;
    const skyOff = Math.floor(((cam.yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (2 * Math.PI) * this.skyW);
    const skyShift = this.H - cam.horizon;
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
        let h = (hm[k] * (1 - tx) + hm[k + 1] * tx) * (1 - ty) + (hm[k + cols] * (1 - tx) + hm[k + cols + 1] * tx) * ty;
        let R, G, B, sg = null, sk = 0;
        if (inside) {
          const ci = (Math.round(gy) * cols + Math.round(gx)) * 3;
          R = colors[ci]; G = colors[ci + 1]; B = colors[ci + 2];
        } else if (scen && (sg = sceneryGround(scen, px, py, h))) {
          R = sg.R; G = sg.G; B = sg.B; h = sg.h;
        } else if (hole.links && (sk = hole.seaAt(px, py))) {   // the sea and the beach
          if (sk === 1) { h = hole.spec.sea.z; R = 58; G = 104; B = 132; }
          else { h = Math.min(h, hole.spec.sea.z + 1.2); R = 214; G = 198; B = 160; }
        } else if (hole.links) {   // open dunes and marram grass, not woods
          h += 1.5 + 1.5 * Math.sin(px * 0.07) * Math.cos(py * 0.06) + 0.8 * Math.sin(px * 0.23 + py * 0.19);
          let hash = Math.sin(px * 12.9898 + py * 78.233) * 43758.5453;
          hash -= Math.floor(hash);
          const m = 0.85 + 0.3 * hash;
          R = DUNES[0] * m; G = DUNES[1] * m; B = DUNES[2] * m;
        } else {
          h += 13 + 4 * Math.sin(px * 0.21) * Math.cos(py * 0.17) + 2 * Math.sin(px * 0.9 + py * 0.7);
          let hash = Math.sin(px * 12.9898 + py * 78.233) * 43758.5453;
          hash -= Math.floor(hash);
          const m = 0.75 + 0.5 * hash;
          R = WOODS[0] * m; G = WOODS[1] * m; B = WOODS[2] * m;
        }
        let sy = cam.horizon - (h - cam.z) / z * cam.f;
        const top = Math.max(0, Math.ceil(sy - 0.5));
        if (top < ybuf) {
          const fg = fog[s];
          R = R * (1 - fg) + HAZE[0] * fg; G = G * (1 - fg) + HAZE[1] * fg; B = B * (1 - fg) + HAZE[2] * fg;
          for (let y = top; y < ybuf; y++) {
            const p = y * W + c, q = p * 4;
            rgba[q] = R; rgba[q + 1] = G; rgba[q + 2] = B; rgba[q + 3] = 255;
            zbuf[p] = z;
          }
          ybuf = top;
        }
      }
      // sky for the rest of the column, with a distant tree line at the horizon
      const xx = c + skyOff;
      const band = 5 + 3 * Math.sin(xx * 0.05) + 2 * Math.sin(xx * 0.17 + 1) + 1.5 * Math.sin(xx * 0.53);
      const sc = xx % this.skyW;
      for (let y = 0; y < ybuf; y++) {
        const sr = Math.min(2 * this.H - 1, Math.max(0, y + skyShift));
        const si = (sr * this.skyW + sc) * 3, q = (y * W + c) * 4;
        let R = sky[si], G = sky[si + 1], B = sky[si + 2];
        if (!hole.links && y > cam.horizon - band && y <= cam.horizon + 2) { R = R * 0.35 + 70 * 0.65; G = G * 0.35 + 100 * 0.65; B = B * 0.35 + 92 * 0.65; }
        rgba[q] = R; rgba[q + 1] = G; rgba[q + 2] = B; rgba[q + 3] = 255;
        zbuf[y * W + c] = 1e9;
      }
    }
    drawScenery(this, scen, cam, (z) => Math.min(0.8, Math.max(0, (z - 160) / 700)), HAZE, true);
    this._drawTrees(hole, cam);
    this._drawFlag(hole, cam);
    return new ImageData(new Uint8ClampedArray(rgba), W, H);
  }

  _drawTrees(hole, cam) {
    const { W, H, rgba, zbuf } = this;
    const items = [];
    const halfFov = W / 2 / cam.f;
    hole.trees.forEach((t, i) => {
      const dx = t[0] - cam.x, dy = t[1] - cam.y;
      const depth = dx * cam.fx + dy * cam.fy;
      if (depth < 1 || depth > 880) return;
      const side = dx * cam.rx + dy * cam.ry;
      if (Math.abs(side) > depth * halfFov + t[3] * 2) return;
      items.push([depth, side, i]);
    });
    items.sort((a, b) => b[0] - a[0]);
    for (const [depth, side, i] of items) {
      const [x, y, th, rad, kind] = hole.trees[i];
      const g = hole.heightAt(x, y);
      const sp = kind === PHOTO ? photoPic(hole.trees[i][5]) : this.sprites[kind][i % 3];
      if (!sp) continue;
      const hpx = th / depth * cam.f;
      if (hpx < 2 || hpx > 4 * H) continue;
      const wpx = Math.max(1, Math.round(kind === PHOTO ? hpx * sp.w / sp.h : kind === PINE || kind === SPRUCE ? rad * 2.4 / depth * cam.f : hpx * sp.w / sp.h * (rad * 2.6 / th) * (sp.h / sp.w)));
      const hpi = Math.max(1, Math.round(hpx));
      const sx = W / 2 + side / depth * cam.f;
      const baseY = cam.horizon - (g - cam.z) / depth * cam.f;
      const x0 = Math.round(sx - wpx / 2), y0 = Math.round(baseY - hpi);
      if (x0 >= W || y0 >= H || x0 + wpx <= 0 || y0 + hpi <= 0) continue;
      const fg = Math.min(0.8, Math.max(0, (depth - 160) / 700));
      const ya = Math.max(0, y0), yb = Math.min(H, y0 + hpi), xa = Math.max(0, x0), xb = Math.min(W, x0 + wpx);
      for (let yy = ya; yy < yb; yy++) {
        const sy = Math.min(sp.h - 1, ((yy - y0) * sp.h / hpi) | 0);
        for (let xx = xa; xx < xb; xx++) {
          const p = yy * W + xx;
          if (zbuf[p] <= depth) continue;
          const sx2 = Math.min(sp.w - 1, ((xx - x0) * sp.w / wpx) | 0);
          const si = (sy * sp.w + sx2) * 4;
          if (sp.data[si + 3] < 128) continue;
          const q = p * 4;
          rgba[q] = sp.data[si] * (1 - fg) + HAZE[0] * fg;
          rgba[q + 1] = sp.data[si + 1] * (1 - fg) + HAZE[1] * fg;
          rgba[q + 2] = sp.data[si + 2] * (1 - fg) + HAZE[2] * fg;
          zbuf[p] = depth;
        }
      }
    }
  }

  _drawFlag(hole, cam) {
    const { W, H, rgba, zbuf } = this;
    const [px, py] = hole.pin;
    const g = hole.heightAt(px, py);
    const base = cam.project(px, py, g, W), top = cam.project(px, py, g + 2.4, W);
    if (!base || !top) return;
    const depth = base[2];
    const set = (xx, yy, c) => {
      if (xx < 0 || xx >= W || yy < 0 || yy >= H) return;
      const p = yy * W + xx;
      if (zbuf[p] <= depth - 0.5) return;
      rgba[p * 4] = c[0]; rgba[p * 4 + 1] = c[1]; rgba[p * 4 + 2] = c[2];
    };
    const cw = 0.06 / depth * cam.f;
    if (cw >= 0.8) {
      const ch = Math.max(1, cw * 0.35 * (cam.z - g) / Math.max(depth, 0.5) * 3);
      for (let yy = Math.floor(base[1] - ch); yy <= Math.floor(base[1] + ch); yy++)
        for (let xx = Math.floor(base[0] - cw); xx <= Math.floor(base[0] + cw); xx++) set(xx, yy, [20, 30, 18]);
    }
    const x = Math.floor(base[0]);
    let y0 = Math.floor(top[1]); const y1 = Math.floor(base[1]);
    if (y1 - y0 < 3) y0 = y1 - 3;
    const pw = Math.max(1, Math.floor(0.06 / depth * cam.f));
    for (let yy = y0; yy < y1; yy++) for (let xx = x; xx < x + pw; xx++) set(xx, yy, [236, 236, 236]);
    const fw = Math.max(3, Math.floor(0.7 / depth * cam.f)), fh = Math.max(2, Math.floor(0.45 / depth * cam.f));
    for (let yy = y0; yy < y0 + fh; yy++) for (let xx = x + pw; xx < x + pw + fw; xx++) set(xx, yy, [250, 214, 40]);
  }

  // Contour grid draped over the green, Links-2001 style: lines every yard,
  // coloured by height relative to the cup (see contourColor).
  // style "links": Links 386's grid - plain light lines on the green with the height
  // exaggerated (EXAG times, measured from the ball) so the tilt of each square shows the break; "contour": the
  // lines coloured by height against the cup.
  drawGreenGrid(img, hole, cam, refH, style = "links") {
    const { W, H } = this;
    const links = style === "links", EXAG = 3;
    // the mesh covers the putting surface only
    const [gx, gy] = hole.pin;
    const R = 34, step = 1;
    const onGreen = (x, y) => hole.terrainAt(x, y) === GREEN;
    const plot = (sx, sy, depth, c) => {
      sx |= 0; sy |= 0;
      if (sx < 0 || sx >= W || sy < 0 || sy >= H) return;
      const p = sy * W + sx;
      if (this.zbuf[p] < depth - (links ? 2.5 : 0.4)) return;
      const q = p * 4, a = links ? 0.6 : 0.75;
      img.data[q] = img.data[q] * (1 - a) + c[0] * a;
      img.data[q + 1] = img.data[q + 1] * (1 - a) + c[1] * a;
      img.data[q + 2] = img.data[q + 2] * (1 - a) + c[2] * a;
    };
    const seg = (x0, y0, x1, y1) => {
      if (!onGreen(x0, y0) || !onGreen(x1, y1)) return;
      let h0 = hole.heightAt(x0, y0), h1 = hole.heightAt(x1, y1);
      if (links) { h0 = refH + (h0 - refH) * EXAG; h1 = refH + (h1 - refH) * EXAG; }
      // split each yard into short pieces so the colour follows the slope
      const n = 4;
      for (let k = 0; k < n; k++) {
        const ta = k / n, tb = (k + 1) / n;
        const xa = x0 + (x1 - x0) * ta, ya = y0 + (y1 - y0) * ta, xb = x0 + (x1 - x0) * tb, yb = y0 + (y1 - y0) * tb;
        const ha = h0 + (h1 - h0) * ta, hb = h0 + (h1 - h0) * tb;
        const a = cam.project(xa, ya, ha + 0.02, W), b = cam.project(xb, yb, hb + 0.02, W);
        if (!a || !b) continue;
        const c = links ? [235, 245, 255] : contourColor(((ha + hb) / 2 - refH) * 36);   // yards -> inches
        const dx = b[0] - a[0], dy = b[1] - a[1], m = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
        if (m > 400) continue;
        const thick = 0.025 / Math.min(a[2], b[2]) * cam.f > 1.5 || W > 900;
        for (let i = 0; i <= m; i++) {
          const t = i / m, sx = a[0] + dx * t, sy = a[1] + dy * t, dep = a[2] + (b[2] - a[2]) * t;
          plot(sx, sy, dep, c);
          if (thick) plot(sx, sy + 1, dep, c);
        }
      }
    };
    for (let i = -R; i <= R; i += step) for (let j = -R; j < R; j += step) {
      seg(gx + i, gy + j, gx + i, gy + j + step);   // lines running up/down the hole
      seg(gx + j, gy + i, gx + j + step, gy + i);   // lines running across
    }
  }
}

// Height (inches, relative to the cup) -> colour, matching the on-screen scale.
export const CONTOUR_STOPS = [
  [-12, [70, 40, 170]], [-8, [40, 90, 230]], [-4, [40, 200, 230]], [0, [90, 230, 70]],
  [4, [250, 230, 60]], [8, [255, 140, 40]], [12, [235, 50, 120]],
];
export function contourColor(inch) {
  const s = CONTOUR_STOPS;
  if (inch <= s[0][0]) return s[0][1];
  for (let i = 1; i < s.length; i++) {
    if (inch <= s[i][0]) {
      const t = (inch - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
      return s[i - 1][1].map((v, k) => v + (s[i][1][k] - v) * t);
    }
  }
  return s[s.length - 1][1];
}

// Top-down hole map (green at the top) as a canvas.
// The top view of a hole, at most maxW x maxH px.  With view = { x0, y0, x1, y1 } (yards) it shows
// just that part of the hole, at that box's shape (the approach-shot close-up of the green).
// With a view and a pin it also shows the green's break: the green tinted by height against the
// hole (the putting contour colours) and arrows pointing downhill, longer where it's steeper.
export function renderOverhead(hole, maxW, maxH, view = null, pin = null) {
  const V = view || { x0: 0, y0: 0, x1: hole.W, y1: hole.L }, vw = V.x1 - V.x0, vh = V.y1 - V.y0;
  const scale = Math.min(maxW / vw, maxH / vh);
  const w = Math.max(1, Math.round(vw * scale)), h = Math.max(1, Math.round(vh * scale));
  let src = hole._overheadSrc;   // the hole's surface at full resolution, made once
  if (!src) {
    src = hole._overheadSrc = document.createElement("canvas");
    src.width = hole.cols; src.height = hole.rows;
    const sctx = src.getContext("2d");
    const img = sctx.createImageData(hole.cols, hole.rows);
    for (let r = 0; r < hole.rows; r++) for (let c = 0; c < hole.cols; c++) {
      const i = (r * hole.cols + c) * 3, q = ((hole.rows - 1 - r) * hole.cols + c) * 4;
      img.data[q] = hole.colors[i]; img.data[q + 1] = hole.colors[i + 1]; img.data[q + 2] = hole.colors[i + 2]; img.data[q + 3] = 255;
    }
    sctx.putImageData(img, 0, 0);
  }
  const out = document.createElement("canvas");
  out.width = w; out.height = h;
  const ctx = out.getContext("2d");
  ctx.fillStyle = hole.links ? "rgb(122,132,80)" : "rgb(30,62,28)"; ctx.fillRect(0, 0, w, h);   // beyond the hole's edge: woods (dunes on a links)
  ctx.imageSmoothingEnabled = true;
  const k = hole.cols / hole.W;   // source px per yard
  if (hole.links && hole.spec.sea) {   // the sea and beach around a links hole on the map
    const s = hole.spec.sea;
    for (let r = 0; r < s.h; r++) for (let c = 0; c < s.w; c++) {
      const v = s.map.charCodeAt(r * s.w + c) - 48; if (!v) continue;
      const x = s.x0 + c * s.cell, y = s.y0 + r * s.cell;
      if (x + s.cell < V.x0 || x > V.x1 || y + s.cell < V.y0 || y > V.y1) continue;
      ctx.fillStyle = v === 1 ? "rgb(52,96,124)" : "rgb(210,194,152)";
      ctx.fillRect((x - V.x0) * scale - 0.5, h - (y + s.cell - V.y0) * scale - 0.5, s.cell * scale + 1, s.cell * scale + 1);
    }
  }
  ctx.drawImage(src, V.x0 * k, (hole.L - V.y1) * k, vw * k, vh * k, 0, 0, w, h);
  const toPx = (x, y) => [(x - V.x0) * scale, h - (y - V.y0) * scale];
  for (const [x, y, , rad, kind] of hole.trees) {
    const [cx, cy] = toPx(x, y);
    ctx.fillStyle = kind === PINE ? "rgb(22,58,24)" : kind === OAK ? "rgb(40,80,30)" : kind === AZALEA ? "rgb(214,60,150)" : kind === SPRUCE ? "rgb(30,66,56)" : kind === MAPLE ? "rgb(52,94,32)" : kind === JMAPLE ? "rgb(150,40,30)" : kind === NPINE ? "rgb(28,62,40)" : kind === PALM ? "rgb(76,108,50)" : "rgb(200,120,160)";
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(1, rad * scale * 0.9), 0, Math.PI * 2); ctx.fill();
  }
  if (view && pin) drawBreak(ctx, hole, V, scale, w, h, pin);
  return { canvas: out, toPx, scale, h, x0: V.x0, y0: V.y0 };
}
function drawBreak(ctx, hole, V, scale, w, h, pin) {
  const refH = hole.heightAt(pin[0], pin[1]);
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const x = V.x0 + (px + 0.5) / scale, y = V.y0 + (h - py - 0.5) / scale;
    if (!hole.inside(x, y) || hole.terrainAt(x, y) !== GREEN) continue;
    const c = contourColor((hole.heightAt(x, y) - refH) * 36), q = (py * w + px) * 4;   // yards -> inches
    for (let k = 0; k < 3; k++) d[q + k] = d[q + k] * 0.45 + c[k] * 0.55;
  }
  ctx.putImageData(img, 0, 0);
  // downhill arrows on a grid about 9 px apart
  const step = Math.max(2, 9 / scale), gx0 = Math.ceil(V.x0 / step) * step, gy0 = Math.ceil(V.y0 / step) * step;
  ctx.lineWidth = scale > 2 ? 1.2 : 1; ctx.lineCap = "round";
  for (let y = gy0; y <= V.y1; y += step) for (let x = gx0; x <= V.x1; x += step) {
    if (!hole.inside(x, y) || hole.terrainAt(x, y) !== GREEN) continue;
    const [gx, gy] = hole.gradientAt(x, y), g = Math.hypot(gx, gy);
    if (g < 0.004) continue;   // flat: under 0.4%
    const len = Math.min(1, g / 0.035) * step * scale * 0.8 + 2;   // px, full length at 3.5%
    const ux = -gx / g, uy = gy / g;   // downhill, in canvas px (canvas y points down the hole)
    const cx = (x - V.x0) * scale, cy = h - (y - V.y0) * scale;
    const ax = cx - ux * len / 2, ay = cy - uy * len / 2, bx = cx + ux * len / 2, by = cy + uy * len / 2;
    ctx.strokeStyle = g > 0.025 ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.7)";
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
    const hl = Math.min(3, len * 0.45);
    ctx.moveTo(bx, by); ctx.lineTo(bx - ux * hl - uy * hl * 0.6, by - uy * hl + ux * hl * 0.6);
    ctx.moveTo(bx, by); ctx.lineTo(bx - ux * hl + uy * hl * 0.6, by - uy * hl - ux * hl * 0.6);
    ctx.stroke();
  }
}
