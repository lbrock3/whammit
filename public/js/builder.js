// Course builder, modelled on the Arnold Palmer Course Designer in Links 2001.
// Edit a copy of any course: paint the terrain (fairway, rough, green, fringe, bunkers,
// water, tee boxes, pine straw) with a brush or by filling a shape, sculpt the elevation
// (raise, lower, smooth, flatten), place and remove trees and azaleas one at a time or
// with a brush, move tees, pins and the hole's aiming corners, add, delete and reorder
// holes, and look at the hole through the game's own camera.  Saving always writes a copy
// (a copy can then be saved again in place); the server checks the builder password.
import { Course, Hole, RES, ROUGH, FAIRWAY, GREEN, SAND, WATER, TEE, FRINGE, STRAW, CART, TERRAIN_NAMES, BASE_COLORS,
         PINE, OAK, DOGWOOD, AZALEA, SPRUCE, MAPLE, PLANT_NAMES, colorRegion } from "/shared/course.js";
import { RendererPlus } from "./render_plus.js";
import { Camera, shotCamera } from "./render.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const FT = 3;   // feet per yard (heights are stored in yards)

const B = {
  password: null, file: null, spec: null, info: null, opts: null,
  holes: [],          // [{ hole: Hole, src: index in the saved course or null (new), touched, grid }]
  cur: 0, tool: "tee", tab: "hole", terrainType: FAIRWAY, kind: PINE, view: null, mode: "terrain",
  img: null, imgCv: null, hRange: [0, 1], dirty: false,
  undo: [], redo: [], stroke: null, hover: null, shape: [], renderer: null,
};

const HELP = {
  tee: "Click where the chosen tee set's tee should be (pick the set above). Tees belong on a tee box.",
  teebox: "Click to lay a levelled tee box there, facing down the hole, and put the chosen set's tee on it. Trees on it are cleared. Use Brush size for its size; paint Tee box on the Terrain tab for other shapes.",
  pin: "Click on the green to add a hole location; click a flag to remove it. The game picks one for each round.",
  corner: "Aim corners bend the hole's line for doglegs (they set the yardage and where drives aim). Click to add one; click a corner to remove it.",
  camera: "Click anywhere to see the game's view from that spot toward the pin.",
  paint: "Paint the chosen surface. Drag to paint; use the brush slider for size.",
  shape: "Click around an area to outline it, then click the first point again (or double-click) to fill it with the chosen surface.",
  raise: "Hold and drag to build up the ground (mounds, ridges, elevated greens and tees).",
  lower: "Hold and drag to dig down (hollows, swales, bunker floors, ponds).",
  smooth: "Drag to soften bumps and sharp edges.",
  flatten: "Press on a spot and drag: the ground is levelled to the height where you started (tee boxes, landing areas).",
  plant: "Click to plant one of the chosen kind and size.",
  group: "Drag to plant a group: a stand of trees or a bed of azaleas. Strength sets how close together.",
  remove: "Click or drag over trees and bushes to remove them.",
  tpick: "Click a tree to pick it, then click a tree type above to change it, use Smaller / Bigger, or Delete. Drag a tree to move it.",
  retype: "Choose a tree type above, then click or drag over trees to change them all to that type (their sizes are kept).",
  bplace: "Choose what to build above, then click on the map to place it. Q and E turn it before you click.",
  bselect: "Click a building, chairs or umbrella to select it. Drag to move it; the buttons below turn it, resize it, change it or delete it. Delete key removes it.",
  pan: "Drag to move around the hole. The mouse wheel zooms.",
};
const TEE_COLOURS = { black: "#1b1b1b", blue: "#2f6fe0", white: "#ffffff", red: "#e0352b", green: "#2d9a3c", gold: "#e8b923", silver: "#c4c8cc", yellow: "#f2e14e", orange: "#f08a24", back: "#ffffff", regular: "#d8dde4" };
const BRUSH_TOOLS = new Set(["paint", "raise", "lower", "smooth", "flatten", "group", "remove", "retype"]);
const STRENGTH_TOOLS = new Set(["raise", "lower", "smooth", "flatten", "group"]);
const TAB_OF = { tee: "hole", pin: "hole", corner: "hole", camera: "hole", paint: "terrain", shape: "terrain",
                 teebox: "hole", raise: "elev", lower: "elev", smooth: "elev", flatten: "elev", plant: "plants", group: "plants", remove: "plants",
                 tpick: "plants", retype: "plants", bplace: "build", bselect: "build" };
const FIRST_TOOL = { hole: "tee", terrain: "paint", elev: "raise", plants: "tpick", build: "bplace" };
// [height, radius] for small / medium / large
const PLANT_SIZES = {
  [PINE]: [[14, 2.4], [20, 3], [27, 3.6]], [OAK]: [[9, 3.6], [13, 5], [17, 6.4]],
  [DOGWOOD]: [[5, 2], [7, 2.8], [9, 3.4]], [AZALEA]: [[1.2, 1.3], [1.8, 2], [2.6, 2.8]],
  [SPRUCE]: [[8, 2.2], [12, 3], [17, 3.8]], [MAPLE]: [[8, 3.4], [12, 4.6], [16, 5.8]], [6]: [[14, 8], [18, 11], [22, 14]], [7]: [[4, 3], [6, 4.2], [8, 5.5]], [8]: [[6, 2.2], [9, 3], [12, 3.8]],
};
const PLAYING = new Set([FAIRWAY, GREEN, SAND, WATER, TEE, FRINGE]);
const PAINT_ORDER = [FAIRWAY, ROUGH, GREEN, FRINGE, SAND, WATER, TEE, STRAW, CART];

// ------------------------------------------------------------ open / close / server
export function openBuilder(opts) {
  B.opts = opts;
  $("overlay").classList.remove("hidden");
  $("screen-builder").classList.remove("hidden");
  $("bld-msg0").textContent = "";
  if (B.password) showEditor(opts.startFile); else { $("bld-login").classList.remove("hidden"); $("bld-editor").classList.add("hidden"); $("bld-pass").focus(); }
}

function close(file) {
  $("screen-builder").classList.add("hidden");
  $("bld-preview").classList.add("hidden");
  B.opts.onBack(file || null);
}

async function post(action, body) {
  const r = await fetch(`/api/builder/${action}`, { method: "POST", headers: { "Content-Type": "application/json" },
                                                   body: JSON.stringify({ password: B.password, ...body }) });
  let j = {};
  try { j = await r.json(); } catch { /* fine */ }
  if (!r.ok || !j.ok) throw new Error(j.error || `Server error (${r.status})`);
  return j;
}

$("bld-unlock").onclick = async () => {
  B.password = $("bld-pass").value;
  try { await post("login", {}); }
  catch (e) { B.password = null; $("bld-msg0").textContent = e.message; return; }
  $("bld-pass").value = "";
  $("bld-msg0").textContent = "";
  showEditor(B.opts.startFile);
};
$("bld-pass").addEventListener("keydown", (e) => { if (e.key === "Enter") $("bld-unlock").click(); });
$("bld-back0").onclick = () => close();
$("bld-back").onclick = () => {
  if (B.dirty && !confirm("Leave the builder without saving your changes?")) return;
  close(B.file);
};

function fillCourseMenu(select) {
  const list = B.opts.courses().filter(c => !c.hidden);
  $("bld-course").innerHTML = list.map(c => `<option value="${esc(c.file)}">${esc(c.name)}${c.custom ? " (custom)" : ""}</option>`).join("");
  if (select && list.some(c => c.file === select)) $("bld-course").value = select;
}

async function showEditor(file) {
  $("bld-login").classList.add("hidden");
  $("bld-editor").classList.remove("hidden");
  fillCourseMenu(file);
  await loadForEdit($("bld-course").value);
}

$("bld-course").onchange = async () => {
  if (B.dirty && !confirm("Switch course and lose your unsaved changes?")) { $("bld-course").value = B.file; return; }
  await loadForEdit($("bld-course").value);
};

// The builder keeps its own copy of the course, so nothing changes in the game until it's saved.
async function loadForEdit(file) {
  msg("Loading course...");
  B.file = file;
  B.info = B.opts.courses().find(c => c.file === file);
  const v = B.info && B.info.v;
  B.spec = await (await fetch(`/courses/${encodeURIComponent(file)}${v ? `?v=${v}` : ""}`)).json();
  const course = await new Course(B.spec).prepare();
  B.holes = B.spec.holes.map((s, i) => ({ hole: course.hole(i), src: i, touched: false, grid: false }));
  B.undo = []; B.redo = [];
  B.dirty = false;
  const custom = !!(B.info && B.info.custom);
  $("bld-update").classList.toggle("hidden", !custom);
  $("bld-delete").classList.toggle("hidden", !custom);
  $("bld-copyname").value = custom ? B.info.name : `${B.spec.name} (my version)`;
  $("bld-save").textContent = custom ? "Save as a new copy" : "Save as a copy";
  msg(custom ? "This is a builder copy: Save changes updates it, or save another copy."
             : "Your changes are saved as a copy; the original course stays as it is.");
  fillHoleMenu();
  B.teeSet = teeIds()[0];
  fillTeeSets();
  setHole(0);
}

function fillHoleMenu() {
  $("bld-hole").innerHTML = B.holes.map((e, i) => `<option value="${i}">Hole ${i + 1}${e.src === null ? " (new)" : ""}${e.hole.name ? " \u00B7 " + esc(e.hole.name) : ""}</option>`).join("");
}

const H = () => B.holes[B.cur].hole;
const E = () => B.holes[B.cur];

function setHole(i) {
  B.cur = Math.max(0, Math.min(B.holes.length - 1, i));
  $("bld-hole").value = String(B.cur);
  const h = H();
  $("bld-name").value = h.name || "";
  $("bld-name").placeholder = `Hole ${B.cur + 1}`;
  $("bld-par").value = String(h.par);
  B.shape = []; B.tsel = null; B.bsel = null; showSel();
  computeRange();
  buildImage();
  fitView();
  draw();
}
$("bld-hole").onchange = () => setHole(+$("bld-hole").value);
$("bld-prev").onclick = () => setHole(B.cur - 1);
$("bld-next").onclick = () => setHole(B.cur + 1);
$("bld-name").oninput = () => { H().name = $("bld-name").value; touch(); };
$("bld-name").onchange = () => { fillHoleMenu(); $("bld-hole").value = String(B.cur); };
$("bld-par").onchange = () => { H().par = +$("bld-par").value; touch(); draw(); };
$("bld-undo").onclick = async () => { if (!B.dirty || confirm("Throw away all your changes to this course?")) await loadForEdit(B.file); };

function touch(grid) { E().touched = true; if (grid) E().grid = true; B.dirty = true; }

// ------------------------------------------------------------ tabs, tools, brush settings
for (const b of $("bld-tabs").querySelectorAll("[data-tab]")) b.onclick = () => setTab(b.dataset.tab);
function setTab(t, keepTool) {
  B.tab = t;
  for (const b of $("bld-tabs").querySelectorAll("[data-tab]")) b.classList.toggle("on", b.dataset.tab === t);
  for (const p of document.querySelectorAll(".bld-pane")) p.classList.toggle("on", p.dataset.pane === t);
  if (!keepTool) setTool(FIRST_TOOL[t]);
}
for (const b of document.querySelectorAll("#bld-editor [data-tool]")) b.onclick = () => setTool(b.dataset.tool);
function setTool(t) {
  B.tool = t;
  B.shape = [];
  if (t !== "tpick") B.tsel = null;
  if (t !== "bselect") B.bsel = null;
  if (typeof showSel === "function" && B.holes.length) showSel();
  for (const b of document.querySelectorAll("#bld-editor [data-tool]")) b.classList.toggle("on", b.dataset.tool === t);
  if (TAB_OF[t] && TAB_OF[t] !== B.tab) setTab(TAB_OF[t], true);
  $("bld-brush").classList.toggle("hidden", !BRUSH_TOOLS.has(t) && t !== "teebox");
  $("bld-strwrap").classList.toggle("hidden", !STRENGTH_TOOLS.has(t));
  $("bld-help").textContent = HELP[t] || "";
  $("bld-map").style.cursor = t === "pan" ? "grab" : "crosshair";
  if (B.view) draw();
}

// terrain swatches
$("bld-swatches").innerHTML = PAINT_ORDER.map(t => {
  const [r, g, b] = BASE_COLORS[t];
  return `<button data-ter="${t}" style="background: rgb(${r},${g},${b})">${TERRAIN_NAMES[t] === "Pine straw" ? "Straw" : TERRAIN_NAMES[t]}</button>`;
}).join("");
for (const b of $("bld-swatches").querySelectorAll("[data-ter]")) b.onclick = () => setTerrainType(+b.dataset.ter);
function setTerrainType(t) {
  B.terrainType = t;
  for (const b of $("bld-swatches").querySelectorAll("[data-ter]")) b.classList.toggle("on", +b.dataset.ter === t);
  if (B.tool !== "paint" && B.tool !== "shape") setTool("paint");
}
for (const b of $("bld-kinds").querySelectorAll("[data-kind]")) b.onclick = () => setKind(+b.dataset.kind);
function setKind(k) {
  B.kind = k;
  if (B.tool === "tpick" && B.tsel && B.tsel[4] !== k) { pushUndo(snapHole(E())); retype(B.tsel, k); touch(); showSel(); draw(); }
  for (const b of $("bld-kinds").querySelectorAll("[data-kind]")) b.classList.toggle("on", +b.dataset.kind === k);
  if (k === AZALEA && +$("bld-size").value > 8 && B.tool === "group") { $("bld-size").value = "5"; showBrush(); }
}
function showBrush() {
  $("bld-sizev").textContent = `${$("bld-size").value} yds`;
  $("bld-strv").textContent = $("bld-str").value;
  if (B.view) draw();
}
$("bld-size").oninput = showBrush;
$("bld-str").oninput = showBrush;
const brushR = () => +$("bld-size").value / 2;     // the slider is the brush's width
const strength = () => +$("bld-str").value;

setTab("hole");
setTerrainType(FAIRWAY);
setKind(PINE);
showBrush();

// ------------------------------------------------------------ the map picture
function computeRange() {
  const h = H().height;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < h.length; i++) { const v = h[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  B.hRange = [lo, Math.max(hi, lo + 0.5)];
}

const hashNoise = (t, i) => {
  let x = (i * 2654435761) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13;
  return ((x & 0xffff) / 65535 - 0.5) * 17 * (t === WATER ? 0.4 : 1);
};

function buildImage() {
  const h = H();
  B.imgCv = document.createElement("canvas");
  B.imgCv.width = h.cols; B.imgCv.height = h.rows;
  B.img = B.imgCv.getContext("2d").createImageData(h.cols, h.rows);
  paintImage(0, h.rows, 0, h.cols);
}

// writes rows r0..r1, cols c0..c1 of the picture (terrain colours or the elevation map)
function paintImage(r0, r1, c0, c1) {
  const h = H(), { rows, cols } = h;
  r0 = Math.max(0, r0); r1 = Math.min(rows, r1); c0 = Math.max(0, c0); c1 = Math.min(cols, c1);
  if (r1 <= r0 || c1 <= c0) return;
  const d = B.img.data;
  if (B.mode === "terrain") {
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
      const i = r * cols + c, o = ((rows - 1 - r) * cols + c) * 4;
      d[o] = h.colors[i * 3]; d[o + 1] = h.colors[i * 3 + 1]; d[o + 2] = h.colors[i * 3 + 2]; d[o + 3] = 255;
    }
  } else {
    const [lo, hi] = B.hRange, ht = h.height, ter = h.terrain;
    const ci = 1 / FT;   // a contour line every foot, darker every 5 ft
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
      const i = r * cols + c, o = ((rows - 1 - r) * cols + c) * 4, v = ht[i];
      const k = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
      // low = deep green, middle = tan, high = near white
      let R = k < 0.5 ? 40 + 300 * k : 190 + 120 * (k - 0.5);
      let G = k < 0.5 ? 92 + 180 * k : 182 + 120 * (k - 0.5);
      let Bl = k < 0.5 ? 58 + 60 * k : 88 + 300 * (k - 0.5);
      // hill shading
      const cl = Math.max(0, c - 1), cr = Math.min(cols - 1, c + 1), ru = Math.max(0, r - 1), rd = Math.min(rows - 1, r + 1);
      const gx = (ht[r * cols + cr] - ht[r * cols + cl]) * RES / (cr - cl), gy = (ht[rd * cols + c] - ht[ru * cols + c]) * RES / (rd - ru);
      const sh = Math.max(0.6, Math.min(1.3, 1 + 1.6 * (0.5 * gx + 0.35 * gy)));
      R *= sh; G *= sh; Bl *= sh;
      const vr = c + 1 < cols ? ht[i + 1] : v, vd = r + 1 < rows ? ht[i + cols] : v;
      const b0 = Math.floor(v / ci);
      if (Math.floor(vr / ci) !== b0 || Math.floor(vd / ci) !== b0) {
        const B5 = Math.floor(v / (5 * ci));
        const major = Math.floor(vr / (5 * ci)) !== B5 || Math.floor(vd / (5 * ci)) !== B5;
        const m = major ? 0.35 : 0.62; R *= m; G *= m; Bl *= m;
      }
      // outline the playing surfaces so you can see where the green and bunkers are
      const t = ter[i];
      if ((c + 1 < cols && ter[i + 1] !== t) || (r + 1 < rows && ter[i + cols] !== t)) { R = 250; G = 250; Bl = 250; }
      else if (t === WATER) { R = R * 0.5 + 30; G = G * 0.5 + 60; Bl = Bl * 0.5 + 110; }
      else if (t === SAND) { R = R * 0.6 + 96; G = G * 0.6 + 90; Bl = Bl * 0.6 + 70; }
      d[o] = R; d[o + 1] = G; d[o + 2] = Bl; d[o + 3] = 255;
    }
  }
  B.imgCv.getContext("2d").putImageData(B.img, 0, 0, c0, rows - r1, c1 - c0, r1 - r0);
}

// after the grids change in a region: new colours (with a margin for the shading) and picture
function refresh(r0, r1, c0, c1) {
  const h = H();
  colorRegion(h, r0 - 1, r1 + 1, c0 - 1, c1 + 1, hashNoise);
  paintImage(r0 - 1, r1 + 1, c0 - 1, c1 + 1);
}

$("bld-view").onclick = () => {
  B.mode = B.mode === "terrain" ? "elev" : "terrain";
  $("bld-view").textContent = B.mode === "terrain" ? "Elevation map" : "Terrain map";
  computeRange();
  paintImage(0, H().rows, 0, H().cols);
  draw();
};

// ------------------------------------------------------------ view: fit, zoom, pan
function fitView() {
  const h = H(), cv = $("bld-map");
  const box = 860;
  const s = box / Math.max(h.W, h.L * 0.8);
  cv.width = Math.max(560, Math.round(h.W * s)); cv.height = Math.round(h.L * s);
  B.view = { s, fit: s, x0: (h.W - cv.width / s) / 2, y1: h.L };
}
function zoomAt(f, px, py) {
  const v = B.view, cv = $("bld-map");
  if (px === undefined) { px = cv.width / 2; py = cv.height / 2; }
  const [wx, wy] = toWorld(px, py);
  v.s = Math.max(v.fit * 0.8, Math.min(v.fit * 40, v.s * f));
  v.x0 = wx - px / v.s; v.y1 = wy + py / v.s;
  draw();
}
$("bld-zin").onclick = () => zoomAt(1.6);
$("bld-zout").onclick = () => zoomAt(1 / 1.6);
$("bld-fit").onclick = () => { fitView(); draw(); };
$("bld-zoom").onclick = () => {
  const h = H(), cv = $("bld-map"), g = (h.spec.green && h.spec.green.center) || h.pins[0];
  B.view.s = Math.min(cv.width, cv.height) / 70;
  B.view.x0 = g[0] - cv.width / B.view.s / 2; B.view.y1 = g[1] + cv.height / B.view.s / 2;
  draw();
};
const toPx = (x, y) => [(x - B.view.x0) * B.view.s, (B.view.y1 - y) * B.view.s];
const toWorld = (px, py) => [px / B.view.s + B.view.x0, B.view.y1 - py / B.view.s];
$("bld-map").addEventListener("wheel", (ev) => {
  ev.preventDefault();
  const [px, py] = canvasPx(ev);
  zoomAt(ev.deltaY < 0 ? 1.25 : 0.8, px, py);
}, { passive: false });

// ------------------------------------------------------------ drawing
function routeYards(h) {
  const pts = [h.tee, ...(h.route || []), (h.spec.green && h.spec.green.center) || h.pins[0]];
  let y = 0; for (let k = 1; k < pts.length; k++) y += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return Math.round(y);
}
const PLANT_COLOR = { [8]: "rgb(34,72,48)", [7]: "rgb(150,40,30)", [6]: "rgb(58,108,38)", [PINE]: "rgb(26,80,36)", [OAK]: "rgb(62,112,40)", [DOGWOOD]: "rgb(214,170,196)", [AZALEA]: "rgb(222,62,150)", [SPRUCE]: "rgb(40,84,76)", [MAPLE]: "rgb(78,128,46)" };

function draw() {
  const h = H(), cv = $("bld-map"), g = cv.getContext("2d");
  const { s } = B.view;
  g.imageSmoothingEnabled = s < 2;
  g.fillStyle = "#123"; g.fillRect(0, 0, cv.width, cv.height);
  const [ix, iy] = toPx(0, h.L);
  g.drawImage(B.imgCv, ix, iy, h.W * s, h.L * s);
  // trees and bushes (only those in view)
  const [wx0, wy1] = toWorld(0, 0), [wx1, wy0] = toWorld(cv.width, cv.height);
  for (const t of h.trees) {
    if (t[0] < wx0 - 8 || t[0] > wx1 + 8 || t[1] < wy0 - 8 || t[1] > wy1 + 8) continue;
    const [cx, cy] = toPx(t[0], t[1]);
    g.fillStyle = PLANT_COLOR[t[4]] || PLANT_COLOR[PINE];
    g.globalAlpha = B.mode === "elev" ? 0.55 : 1;
    g.beginPath(); g.arc(cx, cy, Math.max(1.5, t[3] * s * 0.9), 0, 7); g.fill();
    if (s > 4) { g.strokeStyle = "rgba(0,0,0,.4)"; g.lineWidth = 1; g.stroke(); }
    g.globalAlpha = 1;
  }
  drawStructures(g);
  if (B.tsel) {
    const [cx, cy] = toPx(B.tsel[0], B.tsel[1]);
    g.strokeStyle = "#F2C14E"; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, Math.max(7, B.tsel[3] * s + 4), 0, 7); g.stroke();
  }
  // the line of the hole and its aim corners
  const gc = (h.spec.green && h.spec.green.center) || h.pins[0];
  g.setLineDash([6, 5]); g.strokeStyle = "rgba(255,255,255,.75)"; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(...toPx(...h.tee));
  for (const p of h.route || []) g.lineTo(...toPx(...p));
  g.lineTo(...toPx(...gc)); g.stroke(); g.setLineDash([]);
  for (const p of h.route || []) {
    const [px, py] = toPx(...p);
    g.fillStyle = "#F2C14E"; g.strokeStyle = "#0E1B2C"; g.lineWidth = 2;
    g.beginPath(); g.rect(px - 6, py - 6, 12, 12); g.fill(); g.stroke();
  }
  // the tees: every set in its colour, the chosen one larger with its initial
  const tees = teesOf(h), ids = teeIds();
  for (const id of [...ids].reverse()) {
    const q = tees[id]; if (!q) continue;
    const [tx, ty] = toPx(...q), on = id === B.teeSet, col = TEE_COLOURS[id] || "#9aa6b6", rad = on ? 11 : 7;
    g.fillStyle = col; g.strokeStyle = on ? "#F2C14E" : "#0E1B2C"; g.lineWidth = on ? 3 : 2;
    g.beginPath(); g.arc(tx, ty, rad, 0, 7); g.fill(); g.stroke();
    if (on) {
      const light = ["white", "back", "regular", "silver", "yellow", "gold"].includes(id) || !TEE_COLOURS[id];
      g.fillStyle = light ? "#0E1B2C" : "#fff"; g.font = "bold 12px Inter, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(teeName(id).charAt(0).toUpperCase(), tx, ty + 0.5);
    }
  }
  // pins
  h.pins.forEach((p, i) => {
    const [px, py] = toPx(...p);
    g.strokeStyle = "#fff"; g.lineWidth = 3; g.beginPath(); g.moveTo(px, py); g.lineTo(px, py - 30); g.stroke();
    g.fillStyle = "#e8564b"; g.fillRect(px + 1, py - 30, 17, 11);
    g.fillStyle = "#000"; g.beginPath(); g.arc(px, py, 4, 0, 7); g.fill();
    g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 3; g.font = "bold 15px Inter, sans-serif"; g.textAlign = "left";
    g.strokeText(String(i + 1), px + 21, py - 20); g.fillText(String(i + 1), px + 21, py - 20);
  });
  // a shape being outlined
  if (B.shape.length) {
    const [r, gg, b] = BASE_COLORS[B.terrainType];
    g.strokeStyle = "#F2C14E"; g.lineWidth = 2; g.fillStyle = `rgba(${r},${gg},${b},.35)`;
    g.beginPath(); g.moveTo(...toPx(...B.shape[0]));
    for (const p of B.shape.slice(1)) g.lineTo(...toPx(...p));
    if (B.hover) g.lineTo(...toPx(...B.hover));
    g.fill(); g.stroke();
    const [fx, fy] = toPx(...B.shape[0]);
    g.fillStyle = "#F2C14E"; g.beginPath(); g.arc(fx, fy, 6, 0, 7); g.fill();
  }
  // the brush outline
  if (B.hover && BRUSH_TOOLS.has(B.tool)) {
    const [px, py] = toPx(...B.hover);
    g.strokeStyle = "rgba(255,255,255,.9)"; g.lineWidth = 1.5;
    g.beginPath(); g.arc(px, py, Math.max(3, brushR() * s), 0, 7); g.stroke();
    g.strokeStyle = "rgba(0,0,0,.6)"; g.lineWidth = 1;
    g.beginPath(); g.arc(px, py, Math.max(3, brushR() * s) + 1.5, 0, 7); g.stroke();
  }
  info();
}

function info() {
  const h = H();
  const tees = teesOf(h);
  $("bld-teeyds").innerHTML = teeIds().map(id => tees[id] ? `<span style="color:${TEE_COLOURS[id] === "#1b1b1b" ? "#9aa6b6" : TEE_COLOURS[id] || "#c9d4e3"}">\u25CF</span> ${esc(teeName(id))} ${yardsFrom(h, tees[id])}` : "").filter(Boolean).join(" \u00B7 ") + " yds";
  const warn = [];
  const teeT = h.terrainAt(...h.tee);
  if (teeT === WATER || teeT === SAND || teeT === GREEN) warn.push(`The tee is in the ${TERRAIN_NAMES[teeT].toLowerCase()}.`);
  else if (teeT !== TEE) warn.push("The tee isn't on a tee box.");
  const offGreen = h.pins.filter(p => h.terrainAt(...p) !== GREEN).length;
  if (offGreen) warn.push(`${offGreen} pin${offGreen > 1 ? "s are" : " is"} off the green.`);
  if (h.trees.some(t => Math.hypot(t[0] - h.tee[0], t[1] - h.tee[1]) < t[3] + 2 && t[4] !== AZALEA)) warn.push("A tree is right on the tee.");
  const counts = PLANT_NAMES.map(() => 0);
  for (const t of h.trees) counts[t[4]] = (counts[t[4]] || 0) + 1;
  const plants = counts.map((n, k) => n ? `${n} ${PLANT_NAMES[k].toLowerCase()}${n > 1 ? "s" : ""}` : "").filter(Boolean).join(", ");
  $("bld-info").innerHTML = `<b>Hole ${B.cur + 1}</b> of ${B.holes.length} · par ${h.par} · <b>${routeYards(h)} yds</b> · ${h.pins.length} pin${h.pins.length > 1 ? "s" : ""}` +
    ` · ${h.W}×${h.L} yd area<br>${plants || "no trees"}` + (warn.length ? `<br><span class="warn">${warn.join(" ")}</span>` : "");
}

function readout(x, y) {
  const h = H();
  if (!h.inside(x, y)) { const st = hitStructure(x, y); $("bld-read").textContent = st ? structName(st) : ""; return; }
  const z = h.heightAt(x, y), zt = h.heightAt(...h.tee);
  const [gx, gy] = h.gradientAt(x, y), slope = Math.hypot(gx, gy) * 100;
  const dt = Math.hypot(x - h.tee[0], y - h.tee[1]);
  const rel = (z - zt) * FT;
  const tr = hitTree(x, y), st = hitStructure(x, y);
  const what = st ? `${structName(st)} · ` : tr ? `${PLANT_NAMES[tr[4]]}, ${Math.round(tr[2] * FT)} ft tall · ` : "";
  $("bld-read").textContent = `${what}${TERRAIN_NAMES[h.terrainAt(x, y)]} · ${rel >= 0 ? "+" : "\u2212"}${Math.abs(rel).toFixed(1)} ft vs the tee · slope ${slope.toFixed(1)}% · ${Math.round(dt)} yds from the tee`;
}

// ------------------------------------------------------------ undo / redo
const MAX_UNDO = 30;
function snapHole(e) {
  const h = e.hole;
  return { kind: "hole", e, height: h.height.slice(), terrain: h.terrain.slice(), colors: null,
           trees: h.trees.map(t => t.slice()), tee: h.tee.slice(), pins: h.pins.map(p => p.slice()),
           route: (h.route || []).map(p => p.slice()), par: h.par, name: h.name, touched: e.touched, grid: e.grid,
           scenery: JSON.stringify(h.spec.scenery || []), scen: e.scen, tees: JSON.stringify(h.spec.tees || null), sets: JSON.stringify(B.spec.tee_sets || null) };
}
function snapList() { return { kind: "list", list: B.holes.slice(), cur: B.cur }; }
function pushUndo(snap) {
  B.undo.push(snap);
  if (B.undo.length > MAX_UNDO) B.undo.shift();
  B.redo = [];
}
function restore(snap) {
  if (snap.kind === "multi") {   // a change to every hole (tee sets): undo each, back to the hole that was showing
    const cur = B.cur, now = { kind: "multi", snaps: snap.snaps.map(s => restore(s)) };
    setHole(Math.min(cur, B.holes.length - 1));
    return now;
  }
  if (snap.kind === "list") {
    const now = snapList();
    B.holes = snap.list.slice();
    fillHoleMenu();
    setHole(snap.cur);
    return now;
  }
  const e = snap.e, h = e.hole, now = snapHole(e);
  h.height.set(snap.height); h.terrain.set(snap.terrain);
  h.trees = snap.trees; h.indexTrees();
  h.tee = snap.tee; h.pins = snap.pins; h.pin = h.pins[0]; h.route = snap.route; h.par = snap.par; h.name = snap.name;
  e.touched = snap.touched; e.grid = snap.grid;
  if (snap.scenery !== undefined) { h.spec.scenery = JSON.parse(snap.scenery); e.scen = snap.scen; }
  if (snap.tees !== undefined) { const t = JSON.parse(snap.tees); if (t) h.spec.tees = t; else delete h.spec.tees; }
  if (snap.sets !== undefined) { const s = JSON.parse(snap.sets); if (s) B.spec.tee_sets = s; else delete B.spec.tee_sets; fillTeeSets(); }
  B.tsel = null; B.bsel = null; showSel();
  const k = B.holes.indexOf(e);
  if (k >= 0) {
    if (k !== B.cur) setHole(k);
    colorRegion(h, 0, h.rows, 0, h.cols, hashNoise);
    $("bld-name").value = h.name || ""; $("bld-par").value = String(h.par);
    computeRange(); paintImage(0, h.rows, 0, h.cols); draw();
  }
  return now;
}
function undo() { if (!B.undo.length) return msg("Nothing to undo."); B.redo.push(restore(B.undo.pop())); B.dirty = true; msg(""); }
function redo() { if (!B.redo.length) return msg("Nothing to redo."); B.undo.push(restore(B.redo.pop())); B.dirty = true; msg(""); }
$("bld-undo1").onclick = undo;
$("bld-redo").onclick = redo;
document.addEventListener("keydown", (ev) => {
  if ($("screen-builder").classList.contains("hidden") || $("bld-editor").classList.contains("hidden")) return;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement && document.activeElement.tagName)) return;
  const k = ev.key.toLowerCase();
  if ((ev.ctrlKey || ev.metaKey) && k === "z" && !ev.shiftKey) { ev.preventDefault(); undo(); }
  else if ((ev.ctrlKey || ev.metaKey) && (k === "y" || (k === "z" && ev.shiftKey))) { ev.preventDefault(); redo(); }
  else if (k === "escape" && B.shape.length) { B.shape = []; draw(); }
  else if (k === "escape" && (B.tsel || B.bsel)) { B.tsel = null; B.bsel = null; showSel(); draw(); }
  else if ((k === "delete" || k === "backspace") && B.tsel) { ev.preventDefault(); $("bld-tdel").click(); }
  else if ((k === "delete" || k === "backspace") && B.bsel) { ev.preventDefault(); $("bld-bdel").click(); }
  else if ((k === "q" || k === "e") && (B.bsel || B.tool === "bplace")) { const d = k === "q" ? 15 : -15; if (B.bsel) turnSel(d); else { B.placeAngle = (B.placeAngle || 0) + d; msg(`New buildings face ${((B.placeAngle % 360) + 360) % 360}\u00B0.`); } }
  else if (k === "enter" && B.shape.length > 2) fillShape();
});

// ------------------------------------------------------------ brushes
// cells within radius R of (x, y): calls f(i, w) with w the soft falloff (1 at the centre)
function forCells(x, y, R, f) {
  const h = H(), { rows, cols } = h;
  const r0 = Math.max(0, Math.floor((y - R) * RES)), r1 = Math.min(rows, Math.ceil((y + R) * RES));
  const c0 = Math.max(0, Math.floor((x - R) * RES)), c1 = Math.min(cols, Math.ceil((x + R) * RES));
  for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
    const d = Math.hypot((c + 0.5) / RES - x, (r + 0.5) / RES - y) / R;
    if (d < 1) f(r * cols + c, d);
  }
  return [r0, r1, c0, c1];
}
const soft = (d) => { const q = 1 - d * d; return q * q; };

function clearTreesIn(test) {
  const h = H(), n = h.trees.length;
  h.trees = h.trees.filter(t => !test(t));
  if (h.trees.length !== n) h.indexTrees();
  return n - h.trees.length;
}

function dab(x, y) {
  const h = H(), R = brushR(), st = strength(), t = B.tool;
  let box = null;
  if (t === "paint") {
    const T = B.terrainType;
    box = forCells(x, y, R, (i) => { h.terrain[i] = T; });
    if (PLAYING.has(T) && $("bld-cleartrees").checked) clearTreesIn(q => Math.hypot(q[0] - x, q[1] - y) < R);
    touch(true);
  } else if (t === "raise" || t === "lower") {
    const k = (t === "raise" ? 1 : -1) * 0.012 * st * Math.max(1, R / 4);   // yards a dab at the centre
    box = forCells(x, y, R, (i, d) => { h.height[i] += k * soft(d); });
    touch(true);
  } else if (t === "smooth") {
    // blur the patch (plus a margin) and move each cell part way toward the blurred value
    const { rows, cols } = h, m = 3;
    const r0 = Math.max(0, Math.floor((y - R) * RES) - m), r1 = Math.min(rows, Math.ceil((y + R) * RES) + m);
    const c0 = Math.max(0, Math.floor((x - R) * RES) - m), c1 = Math.min(cols, Math.ceil((x + R) * RES) + m);
    const w = c1 - c0, ht = h.height, tmp = new Float32Array((r1 - r0) * w);
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
      let sum = 0, n = 0;
      for (let dr = -m; dr <= m; dr++) for (let dc = -m; dc <= m; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
        sum += ht[rr * cols + cc]; n++;
      }
      tmp[(r - r0) * w + (c - c0)] = sum / n;
    }
    const a = 0.08 + 0.07 * st;
    box = forCells(x, y, R, (i, d) => {
      const r = Math.floor(i / cols), c = i - r * cols;
      ht[i] += (tmp[(r - r0) * w + (c - c0)] - ht[i]) * a * soft(d);
    });
    touch(true);
  } else if (t === "flatten") {
    const target = B.stroke.target, a = 0.1 + 0.08 * st;
    box = forCells(x, y, R, (i, d) => { h.height[i] += (target - h.height[i]) * Math.min(1, a * (d < 0.6 ? 1 : soft((d - 0.6) / 0.4))); });
    touch(true);
  } else if (t === "group") {
    plantGroup(x, y, R, st);
  } else if (t === "retype") {
    let n = 0;
    for (const q of h.trees) if (q[4] !== B.kind && Math.hypot(q[0] - x, q[1] - y) < Math.max(R, q[3] * 0.7)) { retype(q, B.kind); n++; }
    if (n) touch();
  } else if (t === "remove") {
    if (clearTreesIn(q => Math.hypot(q[0] - x, q[1] - y) < Math.max(R, q[3] * 0.7))) touch();
  }
  if (box) refresh(...box);
}

function plantSize(kind) {
  const [th, rad] = PLANT_SIZES[kind][+$("bld-psize").value];
  const j = 0.88 + 0.24 * Math.random();
  return [Math.round(th * j * 10) / 10, Math.round(rad * j * 10) / 10];
}
function canPlant(kind, x, y) {
  const h = H(), t = h.terrainAt(x, y);
  if (t === null || t === GREEN || t === TEE || t === WATER || t === SAND || t === FRINGE || t === CART) return false;
  if (t === FAIRWAY && kind !== AZALEA) return false;
  return true;
}
function plantGroup(x, y, R, st) {
  const h = H(), kind = B.kind;
  const rad = PLANT_SIZES[kind][+$("bld-psize").value][1];
  const gap = rad * (kind === AZALEA ? 1.5 : 2.4) * (1.5 - st * 0.08);   // strength packs them closer
  const tries = Math.max(3, Math.round(R * R / (gap * gap) * 1.5));
  let added = 0;
  for (let k = 0; k < tries; k++) {
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * R;
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    if (!h.inside(px, py) || !canPlant(kind, px, py)) continue;
    // keep clear of what's there: bushes may sit under the edge of a tree's crown
    const near = h.treesNear(px, py).some(i => { const q = h.trees[i], d = Math.hypot(q[0] - px, q[1] - py);
      return q[4] === kind ? d < gap : d < (kind === AZALEA || q[4] === AZALEA ? Math.max(q[3], rad) * 0.7 : (q[3] + rad) * 0.8); });
    if (near) continue;
    const [th, r] = plantSize(kind);
    h.trees.push([Math.round(px * 10) / 10, Math.round(py * 10) / 10, th, r, kind]);
    h.indexTrees();
    added++;
  }
  if (added) touch();
}

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi) inside = !inside;
  }
  return inside;
}
function fillShape() {
  const h = H(), poly = B.shape, T = B.terrainType;
  B.shape = [];
  pushUndo(snapHole(E()));
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
  const r0 = Math.max(0, Math.floor(Math.min(...ys) * RES)), r1 = Math.min(h.rows, Math.ceil(Math.max(...ys) * RES));
  const c0 = Math.max(0, Math.floor(Math.min(...xs) * RES)), c1 = Math.min(h.cols, Math.ceil(Math.max(...xs) * RES));
  for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++)
    if (pointInPoly((c + 0.5) / RES, (r + 0.5) / RES, poly)) h.terrain[r * h.cols + c] = T;
  if (PLAYING.has(T) && $("bld-cleartrees").checked) clearTreesIn(q => pointInPoly(q[0], q[1], poly));
  touch(true);
  refresh(r0, r1, c0, c1);
  draw();
  msg(`Filled with ${TERRAIN_NAMES[T].toLowerCase()}.`);
}

// ------------------------------------------------------------ clicks
function clickTool(x, y) {
  const h = H(), p = [Math.round(x * 10) / 10, Math.round(y * 10) / 10], t = h.terrainAt(x, y), tool = B.tool;
  const near = (q, px) => Math.hypot(q[0] - x, q[1] - y) < Math.max(1.5, px / B.view.s);
  if (tool === "tee") { pushUndo(snapHole(E())); setTee(h, B.teeSet, p); touch(); }
  else if (tool === "teebox") { layTeeBox(x, y); return; }
  else if (tool === "pin") {
    const k = h.pins.findIndex(q => near(q, 9));
    if (k >= 0) { if (h.pins.length === 1) return msg("A hole needs at least one pin."); pushUndo(snapHole(E())); h.pins.splice(k, 1); }
    else if (t !== GREEN) return msg("Pins go on the green. Paint a green first if there isn't one.");
    else if (h.pins.length >= 8) return msg("Eight pin positions is the most.");
    else { pushUndo(snapHole(E())); h.pins.push(p); }
    h.pin = h.pins[0];
    touch();
  } else if (tool === "corner") {
    const route = h.route || (h.route = []);
    const k = route.findIndex(q => near(q, 9));
    pushUndo(snapHole(E()));
    if (k >= 0) route.splice(k, 1);
    else {
      if (route.length >= 6) return msg("Six corners is the most.");
      // insert where it lengthens the line the least
      const gc = (h.spec.green && h.spec.green.center) || h.pins[0];
      const pts = [h.tee, ...route, gc];
      let best = 0, bd = Infinity;
      for (let j = 0; j < pts.length - 1; j++) {
        const add = Math.hypot(p[0] - pts[j][0], p[1] - pts[j][1]) + Math.hypot(p[0] - pts[j + 1][0], p[1] - pts[j + 1][1]) - Math.hypot(pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1]);
        if (add < bd) { bd = add; best = j; }
      }
      route.splice(best, 0, p);
    }
    touch();
  } else if (tool === "plant") {
    if (!canPlant(B.kind, x, y)) return msg(B.kind !== AZALEA && t === FAIRWAY ? "Trees can't go on the fairway (azaleas can)." : `Nothing can be planted on the ${TERRAIN_NAMES[t].toLowerCase()}.`);
    pushUndo(snapHole(E()));
    const [th, r] = plantSize(B.kind);
    h.trees.push([p[0], p[1], th, r, B.kind]);
    h.indexTrees();
    touch();
  } else if (tool === "camera") { preview(x, y); return; }
  msg("");
  draw();
}

// ------------------------------------------------------------ pointer handling
function canvasPx(ev) {
  const cv = $("bld-map"), r = cv.getBoundingClientRect();
  return [(ev.clientX - r.left) / r.width * cv.width, (ev.clientY - r.top) / r.height * cv.height];
}
const cv = $("bld-map");
cv.addEventListener("contextmenu", (ev) => ev.preventDefault());
cv.addEventListener("pointerdown", (ev) => {
  if (!B.holes.length) return;
  ev.preventDefault();
  cv.setPointerCapture(ev.pointerId);
  const [px, py] = canvasPx(ev), [x, y] = toWorld(px, py), h = H();
  if (B.tool === "pan" || ev.button === 1 || ev.button === 2) {
    B.stroke = { pan: true, px, py, x0: B.view.x0, y1: B.view.y1 };
    cv.style.cursor = "grabbing";
    return;
  }
  if (B.tool === "bplace") return placeStructure(x, y);
  if (B.tool === "bselect") {
    B.bsel = hitStructure(x, y); showSel(); draw();
    if (B.bsel) { pushUndo(snapHole(E())); B.stroke = { drag: "b", last: [x, y], moved: false }; }
    return;
  }
  if (B.tool === "tpick") {
    B.tsel = hitTree(x, y); showSel(); draw();
    if (B.tsel) { pushUndo(snapHole(E())); B.stroke = { drag: "t", last: [x, y], moved: false }; }
    return;
  }
  if (!h.inside(x, y)) return;
  if (B.tool === "shape") {
    if (B.shape.length > 2) {
      const [fx, fy] = toPx(...B.shape[0]);
      if (Math.hypot(px - fx, py - fy) < 10) return fillShape();
    }
    B.shape.push([x, y]);
    draw();
    return;
  }
  if (!BRUSH_TOOLS.has(B.tool)) return clickTool(x, y);
  pushUndo(snapHole(E()));
  B.stroke = { last: [x, y], target: h.heightAt(x, y), timer: null };
  dab(x, y);
  // raising, lowering and smoothing keep working while the button is held still
  if (B.tool === "raise" || B.tool === "lower" || B.tool === "smooth" || B.tool === "flatten")
    B.stroke.timer = setInterval(() => { if (B.stroke && B.stroke.last) { dab(...B.stroke.last); draw(); } }, 70);
  draw();
});
cv.addEventListener("pointermove", (ev) => {
  const [px, py] = canvasPx(ev), [x, y] = toWorld(px, py);
  B.hover = [x, y];
  readout(x, y);
  const st = B.stroke;
  if (st && st.pan) {
    B.view.x0 = st.x0 - (px - st.px) / B.view.s; B.view.y1 = st.y1 + (py - st.py) / B.view.s;
    draw();
    return;
  }
  if (st && st.drag) {
    const dx = x - st.last[0], dy = y - st.last[1];
    if (Math.abs(dx) + Math.abs(dy) > 0) {
      if (st.drag === "t" && B.tsel) {
        const nx = B.tsel[0] + dx, ny = B.tsel[1] + dy;
        if (H().inside(nx, ny)) { B.tsel[0] = Math.round(nx * 10) / 10; B.tsel[1] = Math.round(ny * 10) / 10; }
      } else if (st.drag === "b" && B.bsel) moveStructure(B.bsel, dx, dy);
      st.last = [x, y]; st.moved = true;
    }
    draw();
    return;
  }
  if (st && st.last) {
    // dabs spaced along the drag so fast strokes stay continuous
    const [lx, ly] = st.last, d = Math.hypot(x - lx, y - ly), step = Math.max(0.5, brushR() * 0.3);
    if (d >= step) {
      const n = Math.floor(d / step);
      for (let k = 1; k <= n; k++) dab(lx + (x - lx) * k / n, ly + (y - ly) * k / n);
      st.last = [x, y];
    }
  }
  if (BRUSH_TOOLS.has(B.tool) || B.shape.length || st) draw();
});
function endStroke() {
  const st = B.stroke;
  if (!st) return;
  if (st.timer) clearInterval(st.timer);
  B.stroke = null;
  if (st.pan) { cv.style.cursor = B.tool === "pan" ? "grab" : "crosshair"; return; }
  if (st.drag) {
    if (!st.moved) B.undo.pop();          // a click that only selected: nothing to undo
    else { if (st.drag === "t") H().indexTrees(); else settleStructure(B.bsel); touch(); if (st.drag === "b") E().scen = true; }
    showSel(); draw();
    return;
  }
  if (B.mode === "elev") { computeRange(); paintImage(0, H().rows, 0, H().cols); }
  draw();
}
cv.addEventListener("pointerup", endStroke);
cv.addEventListener("pointercancel", endStroke);
cv.addEventListener("pointerleave", () => { if (!B.stroke) { B.hover = null; $("bld-read").textContent = ""; draw(); } });
cv.addEventListener("dblclick", () => { if (B.tool === "shape" && B.shape.length > 2) fillShape(); });

// ------------------------------------------------------------ holes: add, delete, reorder
function blankHole(par) {
  const [W, L] = par === 3 ? [90, 230] : par === 5 ? [150, 600] : [130, 470];
  const tee = [W / 2, 14], gc = [W / 2, L - 32], pin = [W / 2, L - 30];
  const spec = { name: "", par, width: W, length: L, tee, pins: [pin], route: [], green: { center: gc, rx: 13, ry: 15, angle: 0 },
                 trees: { random: false, clearance: 14 }, extra_trees: [], height_range: [0, 1], height_u16_z: "new" };
  const rows = L * RES, cols = W * RES;
  const terrain = new Uint8Array(rows * cols).fill(ROUGH);
  const hole = new Hole(spec, B.holes.length + 1, 1, { raw: { height: new Uint8Array(rows * cols * 2), terrain } });
  // a starting layout to shape: tee box, fairway and a green with its fringe
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = (c + 0.5) / RES, y = (r + 0.5) / RES, i = r * cols + c;
    const g = Math.hypot((x - gc[0]) / 13, (y - gc[1]) / 15);
    if (g < 1) terrain[i] = GREEN;
    else if (g < 1.18) terrain[i] = FRINGE;
    else if (Math.abs(x - tee[0]) < 6 && Math.abs(y - tee[1]) < 5) terrain[i] = TEE;
    else if (par > 3 && y > L * 0.3 && y < gc[1] - 10 && Math.abs(x - W / 2) < 17) terrain[i] = FAIRWAY;
    // the green tilts gently toward the front
    hole.height[i] = g < 1.4 ? (y - gc[1] + 15) * 0.015 : 0;
  }
  colorRegion(hole, 0, rows, 0, cols, hashNoise);
  return hole;
}
$("bld-addhole").onclick = () => {
  if (B.holes.length >= 36) return msg("36 holes is the most.");
  pushUndo(snapList());
  const hole = blankHole(+$("bld-newpar").value);
  B.holes.splice(B.cur + 1, 0, { hole, src: null, touched: true, grid: true });
  B.dirty = true;
  fillHoleMenu();
  setHole(B.cur + 1);
  msg("Added a blank hole after the current one. Paint and shape it, then save.");
};
$("bld-delhole").onclick = () => {
  if (B.holes.length === 1) return msg("A course needs at least one hole.");
  if (!confirm(`Delete hole ${B.cur + 1} from this course? (Undo brings it back.)`)) return;
  pushUndo(snapList());
  B.holes.splice(B.cur, 1);
  B.dirty = true;
  fillHoleMenu();
  setHole(Math.min(B.cur, B.holes.length - 1));
};
function moveHole(d) {
  const j = B.cur + d;
  if (j < 0 || j >= B.holes.length) return;
  pushUndo(snapList());
  [B.holes[B.cur], B.holes[j]] = [B.holes[j], B.holes[B.cur]];
  B.dirty = true;
  fillHoleMenu();
  setHole(j);
  msg(`This is now hole ${j + 1}.`);
}
$("bld-moveup").onclick = () => moveHole(-1);
$("bld-movedn").onclick = () => moveHole(1);

// ------------------------------------------------------------ game cam
async function preview(x, y) {
  const h = H();
  h.pin = h.pins[0];
  const gc = (h.spec.green && h.spec.green.center) || h.pins[0];
  let tgt = h.pin;
  if (x === undefined) {
    [x, y] = h.tee;
    tgt = (h.route && h.route.length) ? h.route[0] : h.pin;
  } else if (Math.hypot(x - gc[0], y - gc[1]) < 3) tgt = h.tee;
  $("bld-preview").classList.remove("hidden");
  $("bld-pmsg").textContent = "Drawing the view...";
  const pc = $("bld-pcv");
  pc.getContext("2d").clearRect(0, 0, pc.width, pc.height);
  await new Promise(r => setTimeout(r, 30));
  try {
    B.renderer ||= new RendererPlus(1280, 960);
    B.renderer.hole = null;     // the hole may have changed since the last look
    const cam0 = shotCamera(h, x, y, Math.atan2(tgt[0] - x, tgt[1] - y), false, 480);
    const img = B.renderer.render(h, new Camera(cam0.x, cam0.y, cam0.z, cam0.yaw, cam0.horizon * 2, cam0.f * 2));
    pc.getContext("2d").putImageData(img, 0, 0);
    const d = Math.round(Math.hypot(h.pin[0] - x, h.pin[1] - y));
    $("bld-pmsg").textContent = `Hole ${B.cur + 1}: the view from ${x === h.tee[0] && y === h.tee[1] ? "the tee" : "here"}, ${d} yds to pin 1.`;
  } catch (e) { $("bld-pmsg").textContent = "Couldn't draw the view: " + e.message; }
}
$("bld-cam").onclick = () => preview();
$("bld-pclose").onclick = () => $("bld-preview").classList.add("hidden");

// ------------------------------------------------------------ saving
function b64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function deflate(bytes) {
  const cs = new CompressionStream("deflate");
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer());
}
// same encoding as the course importer: uint16 heights, as differences along each row
async function encodeGrid(h) {
  const { rows, cols, height } = h;
  let lo = Infinity, hi = -Infinity;
  for (const v of height) { if (v < lo) lo = v; if (v > hi) hi = v; }
  lo = Math.floor(lo * 1000) / 1000; hi = Math.max(lo + 0.01, Math.ceil(hi * 1000) / 1000);
  const u = new Uint8Array(rows * cols * 2);
  for (let r = 0; r < rows; r++) {
    let prev = 0;
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c, q = Math.round((height[i] - lo) / (hi - lo) * 65535);
      const dv = (q - prev) & 0xffff;
      prev = q;
      u[2 * i] = dv & 255; u[2 * i + 1] = dv >> 8;
    }
  }
  return { height_range: [lo, hi], height_u16_z: b64(await deflate(u)), terrain_u8_z: b64(await deflate(h.terrain)) };
}
async function collectEdits() {
  const holes = [];
  for (const e of B.holes) {
    const h = e.hole;
    if (!e.touched && e.src !== null) { holes.push({ src: e.src }); continue; }
    const out = { src: e.src, par: h.par, name: h.name || "", tee: h.tee, pins: h.pins, route: h.route || [],
                  trees: h.trees.map(t => [t[0], t[1], t[2], t[3], t[4]]) };
    if (e.src === null) { out.width = h.W; out.length = h.L; }
    if (e.scen) out.scenery = h.spec.scenery || [];
    out.tees = { ...teesOf(h), back: h.tee.slice() };
    if (e.grid || e.src === null) out.grid = await encodeGrid(h);
    holes.push(out);
  }
  return { holes, tee_sets: B.spec.tee_sets || null };
}

async function save(overwrite) {
  const name = $("bld-copyname").value.trim();
  if (!name) return msg("Give your copy a name.");
  if (!overwrite && B.opts.courses().some(c => c.name.toLowerCase() === name.toLowerCase()))
    return msg("There's already a course with that name. Pick another.");
  const noGreen = B.holes.findIndex(e => !e.hole.terrain.includes(GREEN));
  if (noGreen >= 0) return msg(`Hole ${noGreen + 1} has no green yet.`);
  $("bld-save").disabled = $("bld-update").disabled = true;
  msg("Saving...");
  try {
    const r = await post("save", { base: B.file, name, overwrite: !!overwrite, edits: await collectEdits() });
    await B.opts.refreshCourses();
    const keep = B.cur;
    fillCourseMenu(r.file);
    await loadForEdit(r.file);
    setHole(Math.min(keep, B.holes.length - 1));
    msg(`Saved "${r.name}". It's in the course list, ready to play.`);
  } catch (e) { msg(e.message); }
  finally { $("bld-save").disabled = $("bld-update").disabled = false; }
}
$("bld-save").onclick = () => save(false);
$("bld-update").onclick = () => save(true);
$("bld-delete").onclick = async () => {
  if (!B.info || !B.info.custom || !confirm(`Delete "${B.info.name}"? This can't be undone.`)) return;
  try {
    await post("delete", { file: B.file });
    await B.opts.refreshCourses();
    fillCourseMenu(B.info.base);
    await loadForEdit($("bld-course").value);
    msg("Deleted.");
  } catch (e) { msg(e.message); }
};

function msg(t) { $("bld-msg").textContent = t; }

// ------------------------------------------------------------ tee sets and tee boxes
// spec.tee_sets: { id: name } longest first; each hole's spec.tees: { id: [x, y] } (plus back,
// the hole's own tee, which is always the first set's).  A hole without a set plays it from its tee.
const teeIds = () => Object.keys(B.spec.tee_sets || { back: "Back" });
const teeName = (id) => ((B.spec.tee_sets || {})[id]) || (id === "back" ? "Back" : id.charAt(0).toUpperCase() + id.slice(1));
function teesOf(h) {
  const out = {}, s = h.spec.tees || {};
  teeIds().forEach((id, k) => { out[id] = (k === 0 ? h.tee : s[id] || h.tee).slice(); });
  return out;
}
function setTee(h, id, p) {
  const tees = h.spec.tees || (h.spec.tees = {}), first = teeIds()[0];
  if (id === first) {
    const old = h.tee.slice();
    for (const [k, q] of Object.entries(tees)) if (Array.isArray(q) && q[0] === old[0] && q[1] === old[1]) tees[k] = p.slice();   // sets sharing the tee move too
    h.tee = p.slice(); tees.back = p.slice();
  }
  tees[id] = p.slice();
}
function yardsFrom(h, tee) {
  const gc = (h.spec.green && h.spec.green.center) || h.pins[0];
  const pts = [tee, ...(h.route || []).filter(q => Math.hypot(q[0] - tee[0], q[1] - tee[1]) >= 60), gc];
  let y = 0; for (let k = 1; k < pts.length; k++) y += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return Math.round(y);
}
function fillTeeSets() {
  const ids = teeIds();
  if (!ids.includes(B.teeSet)) B.teeSet = ids[0];
  $("bld-teeset").innerHTML = ids.map((id, k) => `<option value="${id}">${esc(teeName(id))}${k === 0 ? " (the hole's tee)" : ""}</option>`).join("");
  $("bld-teeset").value = B.teeSet;
  $("bld-teedel").disabled = ids.length < 2 || B.teeSet === ids[0];
}
$("bld-teeset").onchange = () => { B.teeSet = $("bld-teeset").value; fillTeeSets(); if (B.tool !== "tee" && B.tool !== "teebox") setTool("tee"); draw(); };
function allHolesUndo() { pushUndo({ kind: "multi", snaps: B.holes.map(snapHole) }); }
$("bld-teeadd").onclick = () => {
  const name = (prompt("Name of the new tee set (a colour, such as Gold or Red):", "") || "").trim().slice(0, 20);
  if (!name) return;
  const id = name.toLowerCase().replace(/[^a-z]/g, "").slice(0, 12);
  if (id.length < 2 || id === "back" || teeIds().includes(id)) return msg("Pick a name of at least two letters that the course doesn't have yet.");
  if (teeIds().length >= 9) return msg("Nine tee sets is the most.");
  allHolesUndo();
  // the new set starts on the shortest set's tees on every hole; move each one where it belongs
  const last = teeIds().at(-1);
  for (const e of B.holes) { const t = teesOf(e.hole)[last]; (e.hole.spec.tees ||= {})[id] = t; e.touched = true; }
  B.spec.tee_sets = { ...(B.spec.tee_sets || { back: "Back" }), [id]: name };
  B.teeSet = id; B.dirty = true; fillTeeSets(); setTool("tee"); draw();
  msg(`Added ${name}. Its tee starts on the ${teeName(last)} tee on every hole: click to move it, or Lay tee box.`);
};
$("bld-teeren").onclick = () => {
  const name = (prompt("New name for this tee set:", teeName(B.teeSet)) || "").trim().slice(0, 20);
  if (!name) return;
  allHolesUndo();
  B.spec.tee_sets = { ...(B.spec.tee_sets || { back: "Back" }), [B.teeSet]: name };
  for (const e of B.holes) e.touched = true;
  B.dirty = true; fillTeeSets(); draw();
};
$("bld-teedel").onclick = () => {
  const id = B.teeSet, ids = teeIds();
  if (id === ids[0] || !confirm(`Delete the ${teeName(id)} tees from every hole of this course?`)) return;
  allHolesUndo();
  const sets = { ...B.spec.tee_sets }; delete sets[id]; B.spec.tee_sets = sets;
  for (const e of B.holes) { if (e.hole.spec.tees) delete e.hole.spec.tees[id]; e.touched = true; }
  B.teeSet = ids[0]; B.dirty = true; fillTeeSets(); draw();
  msg(`Deleted the ${teeName(id)} tees.`);
};
function layTeeBox(x, y) {
  const h = H(), t = h.terrainAt(x, y);
  if (t === GREEN || t === WATER || t === SAND || t === FRINGE) return msg(`A tee box can't go on the ${TERRAIN_NAMES[t].toLowerCase()}.`);
  pushUndo(snapHole(E()));
  // facing down the hole: toward the first aim corner far enough away, or the green
  const gc = (h.spec.green && h.spec.green.center) || h.pins[0];
  const ahead = (h.route || []).find(q => Math.hypot(q[0] - x, q[1] - y) > 40) || gc;
  const yaw = Math.atan2(ahead[0] - x, ahead[1] - y), fx = Math.sin(yaw), fy = Math.cos(yaw);
  const L = Math.max(2.5, Math.min(12, brushR() * 1.6)), W = L * 0.8, z0 = h.heightAt(x, y);
  const box = forCells(x, y, Math.hypot(L, W) + 1, (i) => {
    const r = Math.floor(i / h.cols), c = i - r * h.cols, dx = (c + 0.5) / RES - x, dy = (r + 0.5) / RES - y;
    const a = dx * fx + dy * fy, b = dx * fy - dy * fx, tt = h.terrain[i];
    if (Math.abs(a) <= L && Math.abs(b) <= W && tt !== GREEN && tt !== WATER && tt !== FRINGE) { h.terrain[i] = TEE; h.height[i] = z0; }
  });
  clearTreesIn(q => q[4] !== AZALEA && Math.hypot(q[0] - x, q[1] - y) < Math.hypot(L, W) + q[3] * 0.5);
  setTee(h, B.teeSet, [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  touch(true); refresh(...box); draw();
  msg(`Laid a tee box for the ${teeName(B.teeSet)} tees: ${yardsFrom(h, teesOf(h)[B.teeSet])} yds.`);
}

// ------------------------------------------------------------ trees: pick, change type, resize
function sizeClass(q) {   // which of the kind's small / medium / large sizes this tree is nearest
  const sz = PLANT_SIZES[q[4]] || PLANT_SIZES[PINE];
  let best = 0; for (let k = 1; k < 3; k++) if (Math.abs(sz[k][0] - q[2]) < Math.abs(sz[best][0] - q[2])) best = k;
  return [best, q[2] / sz[best][0]];
}
function retype(q, kind) {   // same size class and the same bit bigger or smaller, in the new kind's proportions
  const [k, f0] = sizeClass(q), f = Math.max(0.75, Math.min(1.3, f0)), [th, rad] = PLANT_SIZES[kind][k];
  q[2] = Math.round(th * f * 10) / 10; q[3] = Math.round(rad * f * 10) / 10; q[4] = kind;
}
function hitTree(x, y) {
  const h = H(); let best = null, bd = Infinity;
  for (const q of h.trees) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < Math.max(q[3] * 0.9, 6 / B.view.s) && d < bd) { bd = d; best = q; } }
  return best;
}
$("bld-tdel").onclick = () => {
  if (!B.tsel) return;
  pushUndo(snapHole(E()));
  const h = H(); h.trees = h.trees.filter(q => q !== B.tsel); h.indexTrees();
  B.tsel = null; touch(); showSel(); draw();
};
function scaleTree(f) {
  if (!B.tsel) return;
  pushUndo(snapHole(E()));
  B.tsel[2] = Math.round(Math.max(0.8, Math.min(40, B.tsel[2] * f)) * 10) / 10;
  B.tsel[3] = Math.round(Math.max(0.6, Math.min(9, B.tsel[3] * f)) * 10) / 10;
  H().indexTrees(); touch(); showSel(); draw();
}
$("bld-tsmaller").onclick = () => scaleTree(0.85);
$("bld-tbigger").onclick = () => scaleTree(1 / 0.85);
$("bld-psize").onchange = () => {
  if (!B.tsel) return;
  pushUndo(snapHole(E()));
  const [th, rad] = PLANT_SIZES[B.tsel[4]][+$("bld-psize").value];
  B.tsel[2] = th; B.tsel[3] = rad; H().indexTrees(); touch(); showSel(); draw();
};

// ------------------------------------------------------------ buildings, chairs and umbrellas
// Scenery lives in hole.spec.scenery as sites ({ name, z, clear, patches, buildings, props });
// a new building or prop gets a site of its own.  Nothing here affects play.
const WALLS = [[214, 204, 182], [236, 234, 226], [196, 196, 190], [170, 176, 178], [150, 84, 66], [178, 120, 90], [120, 132, 140], [92, 110, 92]];
const ROOFS = [[96, 103, 109], [70, 74, 80], [52, 54, 58], [112, 92, 76], [131, 129, 130], [70, 90, 70], [120, 60, 50], [236, 236, 232]];
const PRESETS = {
  house:    { label: "House",          w: 14, d: 11, b: { name: "house", eave: 3.4, roof: "hip", ridge: 2.6, storeys: 1, texture: "siding", wall: WALLS[0], roofColor: ROOFS[0] } },
  house2:   { label: "2-storey house", w: 15, d: 12, b: { name: "house", eave: 6.4, roof: "gable", ridge: 3.2, storeys: 2, texture: "siding", wall: WALLS[1], roofColor: ROOFS[1] } },
  bighouse: { label: "Big house",      w: 24, d: 16, b: { name: "house", eave: 6.6, roof: "hip", ridge: 3.8, storeys: 2, texture: "brick", wall: WALLS[4], roofColor: ROOFS[2] } },
  shed:     { label: "Shed / garage",  w: 7, d: 6, b: { name: "shed", eave: 2.7, roof: "gable", ridge: 1.4, storeys: 1, texture: "siding", wall: WALLS[5], roofColor: ROOFS[3] } },
  halfway:  { label: "Halfway house",  w: 9, d: 7, b: { name: "halfway house", eave: 3.2, roof: "hip", ridge: 2, storeys: 1, texture: "siding", wall: WALLS[1], roofColor: ROOFS[5] } },
  pavilion: { label: "Pavilion",       w: 8, d: 8, b: { name: "pavilion", eave: 3, roof: "hip", ridge: 2, open: true, post: 0.35, wall: WALLS[1], roofColor: ROOFS[1], postColor: [238, 238, 232] } },
  chairs:   { label: "Chairs",   prop: { type: "chairs", n: 4, gap: 1.3, color: [244, 244, 240] } },
  umbrella: { label: "Umbrella", prop: { type: "umbrella", r: 1.4, h: 2.5, color: [44, 70, 54] } },
};
B.preset = "house"; B.placeAngle = 0;
$("bld-presets").innerHTML = Object.entries(PRESETS).map(([k, p]) => `<button data-preset="${k}" class="btn">${p.label}</button>`).join("");
for (const b of $("bld-presets").querySelectorAll("[data-preset]")) b.onclick = () => { B.preset = b.dataset.preset; setTool("bplace"); showPreset(); };
function showPreset() { for (const b of $("bld-presets").querySelectorAll("[data-preset]")) b.classList.toggle("on", b.dataset.preset === B.preset); }
showPreset();
const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
const swatches = (id, list, apply) => {
  $(id).innerHTML = list.map((c, i) => `<button data-c="${i}" style="background:${rgb(c)}" title="${c.join(", ")}"></button>`).join("");
  for (const b of $(id).querySelectorAll("[data-c]")) b.onclick = () => apply(list[+b.dataset.c]);
};
function groundZ(x, y) {   // ground height there, or at the nearest point of the hole when it's outside
  const h = H();
  return h.heightAt(Math.max(0.3, Math.min(h.W - 0.3, x)), Math.max(0.3, Math.min(h.L - 0.3, y)));
}
function structCentre(s) {
  if (s.b) { const p = s.b.poly; return [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length]; }
  return s.p.at.slice();
}
function structName(s) {
  if (s.p) return s.p.type === "chairs" ? `${s.p.n || 4} Adirondack chair${(s.p.n || 4) > 1 ? "s" : ""}` : "Patio umbrella";
  const n = s.b.name || "building", nm = n.charAt(0).toUpperCase() + n.slice(1);
  return s.b.open ? nm : `${nm} (${s.b.storeys || 1} storey${(s.b.storeys || 1) > 1 ? "s" : ""}, ${s.b.roof || "flat"} roof)`;
}
function allStructures() {
  const out = [];
  for (const site of H().spec.scenery || []) {
    for (const b of site.buildings || []) out.push({ site, b });
    for (const p of site.props || []) out.push({ site, p });
  }
  return out;
}
function hitStructure(x, y) {
  let best = null, bd = Infinity;
  for (const s of allStructures()) {
    if (s.b) { if (pointInPoly(x, y, s.b.poly)) { const c = structCentre(s), d = Math.hypot(c[0] - x, c[1] - y); if (d < bd) { bd = d; best = s; } } }
    else { const d = Math.hypot(s.p.at[0] - x, s.p.at[1] - y); if (d < Math.max(2.2, 8 / B.view.s) && d < bd) { bd = d; best = s; } }
  }
  return best;
}
function siteBox(site) {   // the clearing round a site: everything in it plus a margin
  const pts = [];
  for (const b of site.buildings || []) pts.push(...b.poly);
  for (const p of site.patches || []) if (p.poly) pts.push(...p.poly);
  for (const p of site.props || []) pts.push(p.at);
  if (!pts.length) return site.clear;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), m = 4;
  const r = (v) => Math.round(v * 10) / 10;
  return [r(Math.min(...xs) - m), r(Math.min(...ys) - m), r(Math.max(...xs) + m), r(Math.max(...ys) + m)];
}
function clearTreesUnder(s) {   // trees standing inside a new or moved building go
  if (!s.b) return;
  clearTreesIn(q => q[4] !== AZALEA ? pointInPoly(q[0], q[1], s.b.poly) || s.b.poly.some(p => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.5) : false);
}
function settleStructure(s) {   // after a move: the site's clearing, and its ground level when it stands alone
  if (!s) return;
  const n = (s.site.buildings || []).length + (s.site.props || []).length;
  const [cx, cy] = structCentre(s), z = Math.round(groundZ(cx, cy) * 100) / 100;
  if (s.p) s.p.z = z;
  if (n === 1 && !(s.site.patches || []).length) s.site.z = z;
  s.site.clear = siteBox(s.site);
  clearTreesUnder(s);
  E().scen = true;
}
function placeStructure(x, y) {
  const P = PRESETS[B.preset], h = H(), a = (B.placeAngle || 0) * Math.PI / 180, r = (v) => Math.round(v * 100) / 100;
  pushUndo(snapHole(E()));
  const site = { name: P.label.toLowerCase(), z: r(groundZ(x, y)), clear: [0, 0, 0, 0], patches: [] };
  let s;
  if (P.b) {
    const hw = P.w / 2, hd = P.d / 2, c = Math.cos(a), sn = Math.sin(a);
    const poly = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => [r(x + u * c - v * sn), r(y + u * sn + v * c)]);
    site.buildings = [{ ...JSON.parse(JSON.stringify(P.b)), poly }];
    s = { site, b: site.buildings[0] };
  } else {
    site.buildings = [];
    site.props = [{ ...JSON.parse(JSON.stringify(P.prop)), at: [r(x), r(y)], z: site.z, face: [r(-Math.sin(a) * 5), r(Math.cos(a) * 5)] }];
    s = { site, p: site.props[0] };
  }
  (h.spec.scenery ||= []).push(site);
  settleStructure(s);
  touch(); E().scen = true;
  B.bsel = s; setTool("bselect"); B.bsel = s; showSel(); draw();
  msg(`Placed: ${structName(s)}. Drag it to move it; use the buttons to turn it or change it.`);
}
function moveStructure(s, dx, dy) {
  const r = (v) => Math.round(v * 100) / 100;
  if (s.b) s.b.poly = s.b.poly.map(p => [r(p[0] + dx), r(p[1] + dy)]);
  else s.p.at = [r(s.p.at[0] + dx), r(s.p.at[1] + dy)];
}
function editSel(f) {   // one change to the selected structure, with undo
  if (!B.bsel) return;
  pushUndo(snapHole(E()));
  f(B.bsel);
  settleStructure(B.bsel); touch(); showSel(); draw();
}
function turnSel(deg) {
  editSel(s => {
    const a = deg * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), [cx, cy] = structCentre(s), r = (v) => Math.round(v * 100) / 100;
    if (s.b) s.b.poly = s.b.poly.map(([x, y]) => [r(cx + (x - cx) * c - (y - cy) * sn), r(cy + (x - cx) * sn + (y - cy) * c)]);
    else s.p.face = [r(s.p.face[0] * c - s.p.face[1] * sn), r(s.p.face[0] * sn + s.p.face[1] * c)];
  });
}
function scaleSel(f) {
  editSel(s => {
    const [cx, cy] = structCentre(s), r = (v) => Math.round(v * 100) / 100;
    if (s.b) s.b.poly = s.b.poly.map(([x, y]) => [r(cx + (x - cx) * f), r(cy + (y - cy) * f)]);
    else if (s.p.type === "umbrella") s.p.r = r(Math.max(0.6, Math.min(4, (s.p.r || 1.4) * f)));
    else s.p.gap = r(Math.max(0.9, Math.min(3, (s.p.gap || 1.3) * f)));
  });
}
$("bld-brl").onclick = () => turnSel(15);
$("bld-brr").onclick = () => turnSel(-15);
$("bld-bsm").onclick = () => scaleSel(0.9);
$("bld-bbg").onclick = () => scaleSel(1 / 0.9);
$("bld-bstoreys").onchange = () => editSel(s => { if (!s.b) return; const n = +$("bld-bstoreys").value; s.b.storeys = n; s.b.eave = Math.round((0.3 + 3.1 * n) * 100) / 100; });
$("bld-broof").onchange = () => editSel(s => { if (!s.b) return; s.b.roof = $("bld-broof").value; if (s.b.roof !== "flat" && !s.b.ridge) s.b.ridge = 2.6; if (s.b.roof === "gable" && s.b.poly.length !== 4) s.b.roof = "hip"; });
$("bld-btex").onchange = () => editSel(s => { if (s.b) s.b.texture = $("bld-btex").value; });
$("bld-bn").onchange = () => editSel(s => { if (s.p) s.p.n = +$("bld-bn").value; });
swatches("#bld-bwall".slice(1), WALLS, (c) => editSel(s => { if (s.b) { s.b.wall = c.slice(); if (s.b.open) s.b.postColor = c.slice(); } else s.p.color = c.slice(); }));
swatches("#bld-broofc".slice(1), ROOFS, (c) => editSel(s => { if (s.b) s.b.roofColor = c.slice(); else s.p.color = c.slice(); }));
$("bld-bdel").onclick = () => {
  const s = B.bsel; if (!s) return;
  pushUndo(snapHole(E()));
  if (s.b) s.site.buildings = s.site.buildings.filter(b => b !== s.b); else s.site.props = s.site.props.filter(p => p !== s.p);
  const h = H();
  if (!(s.site.buildings || []).length && !(s.site.props || []).length && !(s.site.patches || []).length) h.spec.scenery = h.spec.scenery.filter(x => x !== s.site);
  else s.site.clear = siteBox(s.site);
  B.bsel = null; touch(); E().scen = true; showSel(); draw();
  msg("Deleted.");
};
function showSel() {
  const t = B.tsel, s = B.bsel;
  $("bld-tsel").classList.toggle("hidden", !t);
  if (t) $("bld-tseltext").innerHTML = `<b>${PLANT_NAMES[t[4]]}</b>, ${Math.round(t[2] * FT)} ft tall, ${Math.round(t[3] * 2 * FT)} ft across. Click a tree type above to change it.`;
  $("bld-bsel").classList.toggle("hidden", !s);
  if (!s) return;
  $("bld-bseltext").innerHTML = `<b>${esc(structName(s))}</b>`;
  $("bld-bhouse").classList.toggle("hidden", !s.b || !!s.b.open);
  $("bld-bchairs").classList.toggle("hidden", !(s.p && s.p.type === "chairs"));
  if (s.b) { $("bld-bstoreys").value = String(Math.min(3, s.b.storeys || 1)); $("bld-broof").value = ["hip", "gable", "flat"].includes(s.b.roof) ? s.b.roof : "flat"; $("bld-btex").value = s.b.texture === "siding" ? "siding" : "brick"; }
  if (s.p && s.p.type === "chairs") $("bld-bn").value = String(Math.min(6, s.p.n || 4));
}
function drawStructures(g) {
  const list = allStructures();
  if (!list.length) return;
  for (const s of list) {
    const sel = B.bsel && (B.bsel.b ? B.bsel.b === s.b : B.bsel.p === s.p);
    if (s.b) {
      g.beginPath(); s.b.poly.forEach((p, i) => { const [px, py] = toPx(...p); i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.closePath();
      g.fillStyle = s.b.open ? "rgba(238,238,232,.35)" : rgb(s.b.roofColor || [120, 120, 120]); g.globalAlpha = B.mode === "elev" ? 0.6 : 0.95; g.fill(); g.globalAlpha = 1;
      g.strokeStyle = sel ? "#F2C14E" : rgb(s.b.wall || [230, 230, 230]); g.lineWidth = sel ? 3 : 1.5; g.stroke();
    } else {
      const [px, py] = toPx(...s.p.at), r = Math.max(4, (s.p.type === "umbrella" ? (s.p.r || 1.4) : 1.2 * (s.p.n || 4) * 0.5) * B.view.s);
      g.fillStyle = rgb(s.p.color || [244, 244, 240]); g.beginPath(); g.arc(px, py, r, 0, 7); g.fill();
      g.strokeStyle = sel ? "#F2C14E" : "rgba(0,0,0,.6)"; g.lineWidth = sel ? 3 : 1; g.stroke();
    }
  }
}

// ------------------------------------------------------------ download the saved course
$("bld-download").onclick = async () => {
  if (B.dirty && !confirm("You have unsaved changes; the download is the course as last saved. Download anyway?")) return;
  try {
    const v = B.info && B.info.v, r = await fetch(`/courses/${encodeURIComponent(B.file)}${v ? `?v=${v}` : ""}`, { cache: "no-store" });
    const blob = new Blob([await r.text()], { type: "application/json" }), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = B.file; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    msg(`Downloaded ${B.file}.`);
  } catch (e) { msg("Couldn't download: " + e.message); }
};

// hooks for the automated tests
window.__bldView = () => ({ ...B.view, cw: $("bld-map").width });
window.__bldTrees = () => H().trees.map(t => t.slice());
window.__bldScen = () => JSON.parse(JSON.stringify(H().spec.scenery || []));
window.__bldH = (x, y) => H().heightAt(x, y);
window.__bldT = (x, y) => H().terrainAt(x, y);
window.__bldHole = () => { const h = H(); return { n: B.cur + 1, W: h.W, L: h.L, green: (h.spec.green && h.spec.green.center) || h.pins[0],
  trees: h.trees.length, azaleas: h.trees.filter(t => t[4] === AZALEA).length }; };
