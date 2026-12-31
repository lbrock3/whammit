// Scenery beyond the playing area, such as a clubhouse: ground patches (lawn, parking, a pool
// deck, a pool) in a clearing where the woods aren't drawn, and buildings drawn as solid
// shaded walls and roofs into the renderer's picture and depth buffer, so trees, hills and the
// flag sort correctly in front of and behind them.  The data is hole.spec.scenery (written by
// tools/add_clubhouse_*.py), all in the hole's yards.  Nothing here affects play.
import { RES } from "/shared/course.js";

const SUN = (() => { const v = [-0.45, -0.55, 0.7]; const n = Math.hypot(...v); return v.map(x => x / n); })();
const KIND = { lawn: 0, asphalt: 1, deck: 2, pool: 3, building: 4, putting: 5 };
const GROUND = [[66, 122, 48], [70, 72, 76], [190, 178, 154], [72, 156, 196], [120, 112, 100], [86, 152, 62]];
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// per hole: the clearings' ground rasters (1 yd cells) and the buildings' faces
export function prepareScenery(hole) {
  const list = hole.spec && hole.spec.scenery;
  if (!list || !list.length) return null;
  const sites = list.map(sc => {
    const [x0, y0, x1, y1] = sc.clear, w = Math.ceil(x1 - x0), h = Math.ceil(y1 - y0);
    const kind = new Uint8Array(w * h);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const x = x0 + c + 0.5, y = y0 + r + 0.5;
      let k = KIND.lawn;
      for (const p of sc.patches || []) if (inPoly(x, y, p.poly)) k = KIND[p.kind] ?? k;
      for (const b of sc.buildings || []) if (inPoly(x, y, b.poly)) k = KIND.building;
      kind[r * w + c] = k;
    }
    return { sc, x0, y0, x1, y1, w, h, kind, faces: buildFaces(sc) };
  });
  // a coarse bucket grid so a hole with many sites (houses along it) stays quick to look up
  const B = 24, gx0 = Math.min(...sites.map(s => s.x0)) - 4, gy0 = Math.min(...sites.map(s => s.y0)) - 4;
  const gw = Math.ceil((Math.max(...sites.map(s => s.x1)) + 4 - gx0) / B) + 1, gh = Math.ceil((Math.max(...sites.map(s => s.y1)) + 4 - gy0) / B) + 1;
  const grid = Array.from({ length: gw * gh }, () => []);
  for (const s of sites)
    for (let r = Math.floor((s.y0 - 3 - gy0) / B); r <= Math.floor((s.y1 + 3 - gy0) / B); r++)
      for (let c = Math.floor((s.x0 - 3 - gx0) / B); c <= Math.floor((s.x1 + 3 - gx0) / B); c++) grid[r * gw + c].push(s);
  return { sites, W: hole.W, L: hole.L, B, gx0, gy0, gw, gh, grid };
}
const EMPTY = [];
function near(S, x, y) {
  const c = Math.floor((x - S.gx0) / S.B), r = Math.floor((y - S.gy0) / S.B);
  return c < 0 || r < 0 || c >= S.gw || r >= S.gh ? EMPTY : S.grid[r * S.gw + c];
}

// ground colour and height for a point outside the hole, or null when it isn't in a clearing.
// h is the height the renderer would use there; the site's own level takes over with distance.
export function sceneryGround(S, px, py, h) {
  for (const s of near(S, px, py)) {
    if (px < s.x0 || px >= s.x1 || py < s.y0 || py >= s.y1) continue;
    const c = (px - s.x0) | 0, r = (py - s.y0) | 0, k = s.kind[r * s.w + c];
    const out = Math.hypot(Math.max(0, -px, px - S.W), Math.max(0, -py, py - S.L));
    const t = sstep(0, 18, out);
    // soft edge to the woods round the clearing
    const edge = Math.min(px - s.x0, s.x1 - px, py - s.y0, s.y1 - py);
    if (edge < 4 && hash(Math.floor(px / 3), Math.floor(py / 3)) > edge / 4) continue;   // ragged edge: unless another clearing covers it
    let [R, G, B] = GROUND[k];
    const n = 0.92 + 0.16 * hash(Math.floor(px * 2), Math.floor(py * 2));
    if (k === KIND.putting) { const m = 0.97 + 0.05 * hash(Math.floor(px * 3), Math.floor(py * 3)); R *= m; G *= m; B *= m; }
    else if (k === KIND.lawn) { const m = 0.9 + 0.2 * hash(Math.floor(px / 4), Math.floor(py / 4)); R *= m * n; G *= m * n; B *= m * n; }
    else if (k === KIND.asphalt) {
      // parking bays and the odd parked car
      const bay = ((px * 0.37 + py * 0.93) % 2.9 + 2.9) % 2.9 < 0.12;
      if (bay) { R = G = B = 200; }
      else if (hash(Math.floor(px / 2.6), Math.floor(py / 5.5)) > 0.62) {
        const car = [[200, 200, 204], [40, 42, 48], [150, 30, 30], [90, 100, 120], [210, 210, 200]][Math.floor(hash(Math.floor(px / 2.6) + 3, Math.floor(py / 5.5)) * 5)];
        [R, G, B] = car;
      } else { R *= n; G *= n; B *= n; }
    } else { R *= n; G *= n; B *= n; }
    return { R, G, B, h: h + (s.sc.z - h) * t };
  }
  return null;
}

// a clearing covers this point (no woods, no filler trees there)
export function inClearing(S, x, y) {
  if (!S) return false;
  for (const s of near(S, x, y)) if (x >= s.x0 - 2 && x < s.x1 + 2 && y >= s.y0 - 2 && y < s.y1 + 2) return true;
  return false;
}

// ---- buildings as faces: [{ pts: [[x,y,z,u,v]...], n: [nx,ny,nz], color, kind }]
function area(poly) { let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
function triangulate(poly) {
  // ear clipping (the outlines are simple polygons)
  const pts = poly.slice(), idx = pts.map((_, i) => i), tris = [];
  const ccw = area(pts) > 0;
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let guard = 0;
  while (idx.length > 3 && guard++ < 5000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const a = pts[idx[(i + idx.length - 1) % idx.length]], b = pts[idx[i]], c = pts[idx[(i + 1) % idx.length]];
      const cv = cross(a, b, c);
      if (ccw ? cv <= 0 : cv >= 0) continue;
      let empty = true;
      for (const j of idx) {
        const p = pts[j];
        if (p === a || p === b || p === c) continue;
        const d1 = cross(a, b, p), d2 = cross(b, c, p), d3 = cross(c, a, p);
        if (ccw ? (d1 > 0 && d2 > 0 && d3 > 0) : (d1 < 0 && d2 < 0 && d3 < 0)) { empty = false; break; }
      }
      if (!empty) continue;
      tris.push([a, b, c]); idx.splice(i, 1); cut = true; break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) tris.push(idx.map(i => pts[i]));
  return tris;
}
// a fieldstone footbridge from b.a to b.b, like the ones over Rae's Creek: a humped deck
// (b.deck at the ends, b.hump higher in the middle) covered in turf, a low stone curb along each
// edge, and side walls down to b.base with b.arches arched openings the water shows through
function bridgeFaces(b, faces) {
  const [ax, ay] = b.a, [bx, by] = b.b, len = Math.hypot(bx - ax, by - ay);
  if (len < 0.5) return;
  const ex = (bx - ax) / len, ey = (by - ay) / len, nx = -ey, ny = ex, hw = (b.width || 2.4) / 2;
  const zd = b.deck, zb = b.base, hump = b.hump ?? Math.min(1.2, len * 0.05), cz = b.curb ?? 0.28, t = 0.32;
  const col = b.wall || [168, 156, 136], n = b.arches || 1;
  const P = (s, o) => [ax + ex * s + nx * o, ay + ey * s + ny * o];
  const Z = s => zd + hump * Math.sin(Math.PI * s / len);
  // the arches: n openings spread along the span, their crowns under the deck
  const span = len * (b.spanFrac ?? 0.8), first = (len - span) / 2, cell = span / n;
  const arch = { c: Array.from({ length: n }, (_, j) => first + cell * (j + 0.5)), w: cell * 0.44,
                 h: Z(len / 2) - zb - 0.45 };
  const K = 12;
  for (let k = 0; k < K; k++) {
    const s0 = len * k / K, s1 = len * (k + 1) / K, z0 = Z(s0), z1 = Z(s1);
    for (const side of [1, -1]) {
      const o = side * hw, p = P(s0, o), q = P(s1, o), nn = [nx * side, ny * side, 0];
      const pts = [[p[0], p[1], zb, s0, 0], [q[0], q[1], zb, s1, 0], [q[0], q[1], z1 + cz, s1, z1 + cz - zb], [p[0], p[1], z0 + cz, s0, z0 + cz - zb]];
      faces.push({ kind: "stone", color: col, n: nn, arch, pts: side > 0 ? pts : pts.reverse() });
      // the curb: its inner face and its top
      const pi = P(s0, o - side * t), qi = P(s1, o - side * t);
      faces.push({ kind: "stone", color: col, n: [-nn[0], -nn[1], 0], pts: [[pi[0], pi[1], z0, s0, 0], [qi[0], qi[1], z1, s1, 0], [qi[0], qi[1], z1 + cz, s1, cz], [pi[0], pi[1], z0 + cz, s0, cz]] });
      const up = [-(z1 - z0) / (s1 - s0) * ex, -(z1 - z0) / (s1 - s0) * ey, 1], ul = Math.hypot(...up);
      faces.push({ kind: "stone", color: col.map(v => Math.min(255, v + 14)), n: up.map(v => v / ul), pts: [[p[0], p[1], z0 + cz, s0, 0.9], [q[0], q[1], z1 + cz, s1, 0.9], [qi[0], qi[1], z1 + cz, s1, 1.2], [pi[0], pi[1], z0 + cz, s0, 1.2]] });
    }
    // the turf deck between the curbs
    const a1 = P(s0, hw - t), b1 = P(s1, hw - t), b2 = P(s1, -hw + t), a2 = P(s0, -hw + t);
    const up = [-(z1 - z0) / (s1 - s0) * ex, -(z1 - z0) / (s1 - s0) * ey, 1], ul = Math.hypot(...up);
    faces.push({ kind: "roof", color: b.deckColor || [82, 128, 60], n: up.map(v => v / ul), pts: [[a1[0], a1[1], z0], [b1[0], b1[1], z1], [b2[0], b2[1], z1], [a2[0], a2[1], z0]] });
  }
}
function buildFaces(sc) {
  const faces = [], z0 = sc.z - 0.6;
  for (const b of sc.bridges || []) bridgeFaces(b, faces);
  for (const p of sc.props || []) propFaces(p, faces);
  for (const f of sc.fences || []) fenceFaces(f, faces);
  for (const b of sc.buildings || []) {
    const poly = b.poly, ccw = area(poly) > 0, bz = z0 + (b.base || 0), top = bz + 0.6 + b.eave, wallTop = top + (b.roof === "flat" ? (b.parapet || 0) : 0);
    if (b.open) {
      // an open structure (a porch, a portico): white posts at the corners carry the roof
      for (const q of poly) hexa(post(q[0], q[1], b.post || 0.35, bz + 0.6, top), b.postColor || [238, 238, 232], faces);
    } else {
    // walls, with the distance along the wall (u) and the height (v) for the windows
    let u = 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.2) continue;
      const ex = (q[0] - p[0]) / len, ey = (q[1] - p[1]) / len, n = ccw ? [ey, -ex, 0] : [-ey, ex, 0];
      faces.push({ kind: "wall", color: b.wall, n, storeys: b.storeys || 1, eave: b.eave, texture: b.texture, shutters: b.shutters,
        pts: [[p[0], p[1], bz, u, 0], [q[0], q[1], bz, u + len, 0], [q[0], q[1], wallTop, u + len, wallTop - bz], [p[0], p[1], wallTop, u, wallTop - bz]] });
      u += len;
    }
    }
    let roofTop = top, unitArea = poly;
    if (b.roof === "gable" && poly.length === 4) {
      // a ridge along the longer pair of sides, two slopes, and the triangular gable ends
      // (white pediments, like the clubhouse portico)
      let [A, B, C, D] = poly;
      if (Math.hypot(B[0] - A[0], B[1] - A[1]) < Math.hypot(C[0] - B[0], C[1] - B[1])) [A, B, C, D] = [B, C, D, A];
      const rz = top + b.ridge, M1 = [(A[0] + D[0]) / 2, (A[1] + D[1]) / 2], M2 = [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2];
      roofTop = rz;
      const slope = (p, q, m2, m1) => {
        const v1 = [q[0] - p[0], q[1] - p[1], 0], v2 = [m1[0] - p[0], m1[1] - p[1], rz - top];
        let n = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]];
        if (n[2] < 0) n = n.map(x => -x);
        const l = Math.hypot(...n);
        faces.push({ kind: "roof", color: b.roofColor, n: n.map(x => x / l), pts: [[p[0], p[1], top], [q[0], q[1], top], [m2[0], m2[1], rz], [m1[0], m1[1], rz]] });
      };
      slope(A, B, M2, M1); slope(D, C, M2, M1);
      const ctr = poly.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]);
      for (const [p, q, m] of [[A, D, M1], [B, C, M2]]) {
        const ex = q[0] - p[0], ey = q[1] - p[1], l = Math.hypot(ex, ey);
        let n = [ey / l, -ex / l, 0];
        if ((m[0] - ctr[0]) * n[0] + (m[1] - ctr[1]) * n[1] < 0) n = n.map(x => -x);
        faces.push({ kind: "box", color: b.gableColor || b.wall || [236, 236, 230], n, pts: [[p[0], p[1], top], [q[0], q[1], top], [m[0], m[1], rz]] });
      }
    } else if (b.roof === "hip" || b.roof === "mansard") {
      // hipped: each eave slopes up to a small copy of the outline at the ridge; mansard: a
      // band of sloped roof round the edge up to a flat roof (b.inset in from the walls)
      const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cy = poly.reduce((a, p) => a + p[1], 0) / poly.length;
      const rad = poly.reduce((a, p) => a + Math.hypot(p[0] - cx, p[1] - cy), 0) / poly.length;
      const s = b.roof === "hip" ? (b.apex ? 0.02 : 0.38) : Math.max(0.4, 1 - (b.inset || 5) / rad);
      // a mansard on an irregular outline: the flat roof is the outline moved in by b.inset all
      // round (mitred corners), so the sloped band is the same width everywhere
      const inner = b.roof === "mansard" && b.miter ? insetPoly(poly, b.inset || 2, ccw) : poly.map(p => [cx + (p[0] - cx) * s, cy + (p[1] - cy) * s]), rz = top + b.ridge;
      roofTop = rz; unitArea = inner;      // rooftop units stand on the flat part, not the slopes
      for (let i = 0; i < poly.length; i++) {
        const j = (i + 1) % poly.length, a = poly[i], c = poly[j], d = inner[j], e = inner[i];
        // the slope's normal from two of its edges
        const v1 = [c[0] - a[0], c[1] - a[1], 0], v2 = [e[0] - a[0], e[1] - a[1], rz - top];
        let n = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]];
        if (n[2] < 0) n = n.map(x => -x);
        const l = Math.hypot(...n); n = n.map(x => x / l);
        faces.push({ kind: "roof", color: b.roofColor, n, pts: [[a[0], a[1], top], [c[0], c[1], top], [d[0], d[1], rz], [e[0], e[1], rz]] });
      }
      for (const t of triangulate(inner)) faces.push({ kind: "roof", color: b.flatColor || b.roofColor, n: [0, 0, 1], pts: t.map(p => [p[0], p[1], rz]) });
    } else {
      for (const t of triangulate(poly)) faces.push({ kind: "roof", color: b.roofColor, n: [0, 0, 1], pts: t.map(p => [p[0], p[1], top]) });
    }
    // rooftop units: small grey boxes
    for (const [ux, uy, w, d, hh] of b.units || []) {
      if (!inPoly(ux, uy, unitArea) || !inPoly(ux - w / 2, uy - d / 2, unitArea) || !inPoly(ux + w / 2, uy + d / 2, unitArea)) continue;
      const bx = [[ux - w / 2, uy - d / 2], [ux + w / 2, uy - d / 2], [ux + w / 2, uy + d / 2], [ux - w / 2, uy + d / 2]];
      const c = b.unitColor || [176, 178, 180], top = roofTop;
      for (let i = 0; i < 4; i++) {
        const p = bx[i], q = bx[(i + 1) % 4], ex = q[0] - p[0], ey = q[1] - p[1], l = Math.hypot(ex, ey);
        faces.push({ kind: "box", color: c, n: [ey / l, -ex / l, 0], pts: [[p[0], p[1], top], [q[0], q[1], top], [q[0], q[1], top + hh], [p[0], p[1], top + hh]] });
      }
      faces.push({ kind: "box", color: c, n: [0, 0, 1], pts: bx.map(p => [p[0], p[1], top + hh]) });
    }
  }
  return faces;
}

function insetPoly(poly, d, ccw) {
  const n = poly.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = poly[(i + n - 1) % n], b = poly[i], c = poly[(i + 1) % n];
    const e1 = [b[0] - a[0], b[1] - a[1]], e2 = [c[0] - b[0], c[1] - b[1]];
    const l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1;
    // inward normals of the two edges
    const n1 = ccw ? [-e1[1] / l1, e1[0] / l1] : [e1[1] / l1, -e1[0] / l1], n2 = ccw ? [-e2[1] / l2, e2[0] / l2] : [e2[1] / l2, -e2[0] / l2];
    let m = [n1[0] + n2[0], n1[1] + n2[1]]; const ml = Math.hypot(...m) || 1; m = [m[0] / ml, m[1] / ml];
    const k = Math.min(3 * d, d / Math.max(0.2, m[0] * n1[0] + m[1] * n1[1]));
    out.push([b[0] + m[0] * k, b[1] + m[1] * k]);
  }
  return out;
}
// ---- small solid pieces: a box from 8 corners (bottom 4 then top 4, counter-clockwise)
function hexa(c, color, faces) {
  const ctr = c.reduce((a, p) => [a[0] + p[0] / 8, a[1] + p[1] / 8, a[2] + p[2] / 8], [0, 0, 0]);
  for (const ix of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) {
    const q = ix.map(i => c[i]);
    const v1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], v2 = [q[3][0] - q[0][0], q[3][1] - q[0][1], q[3][2] - q[0][2]];
    let n = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]];
    const l = Math.hypot(...n) || 1; n = n.map(x => x / l);
    const m = q.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4, a[2] + p[2] / 4], [0, 0, 0]);
    if ((m[0] - ctr[0]) * n[0] + (m[1] - ctr[1]) * n[1] + (m[2] - ctr[2]) * n[2] < 0) n = n.map(x => -x);
    faces.push({ kind: "box", color, n, pts: q });
  }
}
function post(x, y, w, z0, z1) {
  const h = w / 2;
  return [[x - h, y - h, z0], [x + h, y - h, z0], [x + h, y + h, z0], [x - h, y + h, z0], [x - h, y - h, z1], [x + h, y - h, z1], [x + h, y + h, z1], [x - h, y + h, z1]];
}
// fences: { pts: [[x, y, z]...], style: "rail" | "picket" | "chain" | "wall", color, h }: posts every
// couple of yards with rails, a picket panel, chain-link wires, or a solid stone wall, along the line
function beam(ax, ay, bx, by, w, z0a, z1a, z0b = z0a, z1b = z1a) {   // a box along a segment
  const L = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / L * w / 2, ny = (bx - ax) / L * w / 2;
  return [[ax - nx, ay - ny, z0a], [ax + nx, ay + ny, z0a], [bx + nx, by + ny, z0b], [bx - nx, by - ny, z0b],
          [ax - nx, ay - ny, z1a], [ax + nx, ay + ny, z1a], [bx + nx, by + ny, z1b], [bx - nx, by - ny, z1b]];
}
function fenceFaces(f, faces) {
  const pts = f.pts || [], col = f.color || [240, 240, 236], style = f.style || "rail";
  const H = f.h || (style === "wall" ? 1.1 : style === "chain" ? 1.6 : style === "wire" ? 1.15 : 1.2);
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay, az] = pts[k - 1], [bx, by, bz] = pts[k], L = Math.hypot(bx - ax, by - ay);
    if (L < 0.1) continue;
    if (style === "wall") { hexa(beam(ax, ay, bx, by, 0.55, az - 0.3, az + H, bz - 0.3, bz + H), col, faces); continue; }
    if (style === "wire") {   // a stock fence: weathered wooden posts with plain wires strung between them
      const n = Math.max(1, Math.round(L / 3));
      for (let j = 0; j <= n; j++) {
        if (j === 0 && k > 1) continue;
        const t = j / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t;
        hexa(post(x, y, 0.09, z - 0.2, z + H + 0.04), col, faces);
      }
      for (const hh of [H, H * 0.72, H * 0.44, H * 0.18])
        hexa(beam(ax, ay, bx, by, 0.03, az + hh - 0.035, az + hh, bz + hh - 0.035, bz + hh), [92, 94, 96], faces);
      continue;
    }
    const n = Math.max(1, Math.round(L / (style === "chain" ? 3 : 2.5)));
    for (let j = 0; j <= n; j++) {
      if (j === 0 && k > 1) continue;
      const t = j / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t;
      hexa(post(x, y, style === "chain" ? 0.07 : 0.16, z - 0.2, z + H + 0.05), style === "chain" ? [150, 154, 158] : col, faces);
    }
    if (style === "picket") hexa(beam(ax, ay, bx, by, 0.05, az + 0.12, az + H - 0.1, bz + 0.12, bz + H - 0.1), col, faces);
    else for (const hh of style === "chain" ? [H, H * 0.66, H * 0.33] : [H * 0.82, H * 0.42])
      hexa(beam(ax, ay, bx, by, style === "chain" ? 0.04 : 0.1, az + hh - 0.06, az + hh, bz + hh - 0.06, bz + hh), style === "chain" ? [160, 164, 168] : col, faces);
  }
}

// props: { type: "chairs", at: [x, y], z, face: [dx, dy] (the way they look), n, gap, color }
// Adirondack chairs: a low seat sloping back, wide flat arms and a tall slanted back
function propFaces(p, faces) {
  if (p.type === "umbrella") {
    // a patio umbrella: a pole and an eight-sided canopy
    const [x, y] = p.at, z = p.z, r = p.r || 1.4, top = z + (p.h || 2.5), col = p.color || [44, 70, 54];
    hexa(post(x, y, 0.08, z, top), [200, 200, 196], faces);
    const rim = [...Array(8)].map((_, i) => { const a = i * Math.PI / 4; return [x + Math.cos(a) * r, y + Math.sin(a) * r, top - 0.45]; });
    for (let i = 0; i < 8; i++) {
      const A = rim[i], B = rim[(i + 1) % 8], m = [(A[0] + B[0]) / 2 - x, (A[1] + B[1]) / 2 - y];
      const l = Math.hypot(...m) || 1, nz = r / 0.45;
      const nn = [m[0] / l, m[1] / l, nz / l * 0 + 1.2]; const nl = Math.hypot(...nn);
      faces.push({ kind: "box", color: col, n: nn.map(v => v / nl), pts: [A, B, [x, y, top + 0.15]] });
      faces.push({ kind: "box", color: col.map(v => v * 0.7), n: [0, 0, -1], pts: [B, A, [x, y, top - 0.3]] });
    }
    return;
  }
  if (p.type !== "chairs") return;
  const fl = Math.hypot(...p.face) || 1, fx = p.face[0] / fl, fy = p.face[1] / fl;   // forward
  const sx = fy, sy = -fx;                                                            // to the chair's right
  const col = p.color || [244, 244, 240], n = p.n || 4, gap = p.gap || 1.3;
  for (let k = 0; k < n; k++) {
    const off = (k - (n - 1) / 2) * gap;
    const cx = p.at[0] + sx * off, cy = p.at[1] + sy * off, z = p.z;
    // a point in the chair's own frame: a across (right +), b forward, h up (yards)
    const P = (a, b, h) => [cx + sx * a + fx * b, cy + sy * a + fy * b, z + h];
    const slab = (a0, a1, b0, b1, h0, h1, back = 0) => [P(a0, b0, h0), P(a1, b0, h0), P(a1, b1, h0), P(a0, b1, h0),
      P(a0, b0 - back, h1), P(a1, b0 - back, h1), P(a1, b1 - back, h1), P(a0, b1 - back, h1)];
    hexa([P(-0.36, -0.3, 0.22), P(0.36, -0.3, 0.22), P(0.36, 0.42, 0.36), P(-0.36, 0.42, 0.36),
          P(-0.36, -0.3, 0.3), P(0.36, -0.3, 0.3), P(0.36, 0.42, 0.44), P(-0.36, 0.42, 0.44)], col, faces);   // seat
    hexa(slab(-0.38, 0.38, -0.36, -0.28, 0.26, 1.15, 0.32), col, faces);                                  // slanted back
    for (const s of [-1, 1]) {
      hexa(slab(s * 0.42 - 0.08, s * 0.42 + 0.08, -0.2, 0.55, 0.62, 0.66), col, faces);                    // wide arm
      hexa(slab(s * 0.42 - 0.04, s * 0.42 + 0.04, 0.42, 0.5, 0, 0.62), col, faces);                        // front leg
      hexa(slab(s * 0.42 - 0.04, s * 0.42 + 0.04, -0.3, -0.22, 0, 0.62), col, faces);                      // back leg
    }
  }
}

// draws the buildings into r.rgba / r.zbuf (same camera model as the terrain);
// fog(depth) gives the haze mix, haze its colour; plain: no fine texture (the classic look)
export function drawScenery(r, S, cam, fog, haze, plain = false) {
  if (!S) return;
  const { W, H, rgba, zbuf } = r;
  const NEAR = 0.6;
  for (const site of S.sites) for (const f of site.faces) {
    // facing away from the camera: skip (a mid point of the face against its normal)
    const m = f.pts.reduce((a, p) => [a[0] + p[0] / f.pts.length, a[1] + p[1] / f.pts.length, a[2] + p[2] / f.pts.length], [0, 0, 0]);
    if ((cam.x - m[0]) * f.n[0] + (cam.y - m[1]) * f.n[1] + (cam.z - m[2]) * f.n[2] <= 0) continue;
    // to camera space: depth, side, up (+ the face's own u, v)
    let poly = f.pts.map(p => {
      const dx = p[0] - cam.x, dy = p[1] - cam.y;
      return [dx * cam.fx + dy * cam.fy, dx * cam.rx + dy * cam.ry, p[2] - cam.z, p[3] || 0, p[4] || 0];
    });
    if (poly.every(p => p[0] > 1100)) continue;
    // clip against the near plane
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      if (a[0] >= NEAR) out.push(a);
      if ((a[0] >= NEAR) !== (b[0] >= NEAR)) { const t = (NEAR - a[0]) / (b[0] - a[0]); out.push(a.map((v, k) => v + (b[k] - v) * t)); }
    }
    if (out.length < 3) continue;
    // to the screen, keeping 1/depth and u/depth, v/depth for perspective-correct windows
    const sp = out.map(p => [W / 2 - 0.5 + p[1] / p[0] * cam.f, cam.horizon - p[2] / p[0] * cam.f, 1 / p[0], p[3] / p[0], p[4] / p[0]]);
    // light: sun on the face, sky light on the rest
    const lam = Math.max(0, f.n[0] * SUN[0] + f.n[1] * SUN[1] + f.n[2] * SUN[2]);
    const L = (f.kind === "roof" ? 0.55 : 0.5) + 0.62 * lam;
    for (let k = 1; k + 1 < sp.length; k++) tri(sp[0], sp[k], sp[k + 1], f, L);
  }
  function tri(a, b, c, f, L) {
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), maxX = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), maxY = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(den) < 1e-9 || minX > maxX || minY > maxY) return;
    const [R0, G0, B0] = f.color;
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5 - 0.5, py = y + 0.5;
      const w0 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / den;
      const w1 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / den;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const iz = w0 * a[2] + w1 * b[2] + w2 * c[2], depth = 1 / iz, p = y * W + x;
      if (zbuf[p] <= depth) continue;
      let R = R0, G = G0, B = B0, l = L;
      if (f.kind === "stone") {
        const u = (w0 * a[3] + w1 * b[3] + w2 * c[3]) * depth, v = (w0 * a[4] + w1 * b[4] + w2 * c[4]) * depth;
        if (f.arch) {                                     // the arches: see through them to the water
          let cut = false, ring = false;
          for (const c of f.arch.c) {
            const du = (u - c) / f.arch.w, dr = (u - c) / (f.arch.w + 0.3);
            if (du * du < 1 && v < f.arch.h * Math.sqrt(1 - du * du)) cut = true;
            else if (dr * dr < 1 && v < (f.arch.h + 0.3) * Math.sqrt(1 - dr * dr)) ring = true;
          }
          if (cut) continue;
          if (ring) { R *= 0.84; G *= 0.84; B *= 0.84; }        // the arch stones
        }
        if (!plain) {                                     // fieldstone: blocks of uneven tone
          // fieldstone: rounded stones of uneven size and tone set in mortar
          const vv = v * 3.4, row = Math.floor(vv), fv = vv - row;
          const cu = u * (2.0 + 0.9 * hash(row, 7)) + hash(row, 3) * 3, ci = Math.floor(cu), fu = cu - ci;
          const e = Math.min(fu, 1 - fu) * 2.2, f2 = Math.min(fv, 1 - fv) * 2;   // distance to the stone's edge
          const st = 0.74 + 0.36 * hash(ci, row), warm = (hash(ci + 5, row) - 0.5) * 26;
          const joint = Math.min(e, f2) < 0.22 ? 0.66 : 0.92 + 0.08 * Math.min(1, Math.min(e, f2) * 2);
          R = (R + warm) * st * joint; G = (G + warm * 0.6) * st * joint; B = (B - warm * 0.3) * st * joint;
        }
      } else if (f.kind === "wall") {
        const u = (w0 * a[3] + w1 * b[3] + w2 * c[3]) * depth, v = (w0 * a[4] + w1 * b[4] + w2 * c[4]) * depth;
        const sh = f.eave / f.storeys, s = v / sh, fs = s - Math.floor(s), wu = ((u % 3.2) + 3.2) % 3.2;
        if (v > f.eave + 0.05) { R = G = B = 236; }                                         // white parapet cap
        else if (v < 0.35) { R *= 0.72; G *= 0.72; B *= 0.72; }                              // foundation
        else if (f.shutters && s < f.storeys && fs > 0.28 && fs < 0.78 && ((wu > 0.38 && wu < 0.7) || (wu > 2.5 && wu < 2.82))) {
          [R, G, B] = f.shutters;                                                           // shutters beside the windows
        } else if (s < f.storeys && fs > 0.28 && fs < 0.78 && wu > 0.7 && wu < 2.5) {
          // windows: dark glass catching a little sky, white frames
          if (fs < 0.31 || fs > 0.75 || wu < 0.8 || wu > 2.4) { R = G = B = 232; }
          else { const k = 0.5 + 0.5 * (1 - fs); R = 52 + 40 * k; G = 64 + 48 * k; B = 78 + 60 * k; l = 1; }
        } else if (!plain && f.texture === "siding") {
          if (((v * 4) % 1 + 1) % 1 < 0.12) { R *= 0.9; G *= 0.9; B *= 0.9; }                 // lap siding lines
          if (fs > 0.96 || fs < 0.03) { R = G = B = 245; }                                    // white trim between floors
        } else if (!plain) {
          const br = hash(Math.floor(u * 3), Math.floor(v * 6)) * 0.12 + 0.94;            // brick texture
          R *= br; G *= br; B *= br;
        }
      } else if (f.kind === "roof" && !plain) {
        const n = 0.93 + 0.1 * hash(Math.floor(x / 2), Math.floor(y / 2)); R *= n; G *= n; B *= n;
      }
      const fg = fog(depth);
      const q = p * 4;
      rgba[q] = (R * l) * (1 - fg) + haze[0] * fg; rgba[q + 1] = (G * l) * (1 - fg) + haze[1] * fg; rgba[q + 2] = (B * l) * (1 - fg) + haze[2] * fg;
      zbuf[p] = depth;
    }
  }
}
