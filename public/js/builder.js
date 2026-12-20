// Course builder, stage 1: edit a copy of a course.
// Per hole you can move the tee, place pin positions, change par and name, and add or
// remove trees.  Saving always writes a copy (a copy can then be saved again in place).
// The builder password is checked by the server on every save.
import { GREEN, TEE, WATER, SAND, FRINGE, TERRAIN_NAMES, PINE, OAK } from "/shared/course.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const B = { password: null, file: null, course: null, info: null, hole: 0, edits: [], tool: "tee", zoom: false,
            view: null, terrainImg: null, ctx: null, opts: null, dirty: false };

const HELP = {
  tee: "Click where the tee should be. It's best on a tee box (light green).",
  pin: "Click on the green to add a hole location; click a flag to remove it. The game picks one of them for each round.",
  pine: "Click to plant a pine.",
  oak: "Click to plant an oak.",
  remove: "Click a tree to remove it.",
};

export function openBuilder(opts) {
  B.opts = opts;
  $("overlay").classList.remove("hidden");
  $("screen-builder").classList.remove("hidden");
  $("bld-msg0").textContent = "";
  if (B.password) showEditor(opts.startFile); else { $("bld-login").classList.remove("hidden"); $("bld-editor").classList.add("hidden"); $("bld-pass").focus(); }
}

function close(file) {
  $("screen-builder").classList.add("hidden");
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
  const pw = $("bld-pass").value;
  B.password = pw;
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

async function loadForEdit(file) {
  msg("Loading course...");
  B.file = file;
  B.info = B.opts.courses().find(c => c.file === file);
  B.course = await B.opts.loadCourse(file);
  B.edits = B.course.holeSpecs.map((h, i) => {
    const hole = B.course.hole(i);
    return { tee: h.tee.slice(), pins: hole.pins.map(p => p.slice()), par: h.par, name: h.name || "",
             trees: (h.extra_trees || []).map(t => t.slice()), touched: false, treesTouched: false };
  });
  B.dirty = false;
  $("bld-hole").innerHTML = B.course.holeSpecs.map((h, i) => `<option value="${i}">Hole ${i + 1}</option>`).join("");
  const custom = !!(B.info && B.info.custom);
  $("bld-update").classList.toggle("hidden", !custom);
  $("bld-delete").classList.toggle("hidden", !custom);
  $("bld-copyname").value = custom ? B.info.name : `${B.course.name} (my version)`;
  $("bld-save").textContent = custom ? "Save as a new copy" : "Save as a copy";
  msg(custom ? "This is a builder copy: Save changes updates it, or save another copy."
             : "Your changes are saved as a copy; the original course stays as it is.");
  setHole(0);
}

function setHole(i) {
  B.hole = Math.max(0, Math.min(B.course.length - 1, i));
  $("bld-hole").value = String(B.hole);
  const e = B.edits[B.hole];
  $("bld-name").value = e.name;
  $("bld-name").placeholder = `Hole ${B.hole + 1}`;
  $("bld-par").value = String(e.par);
  B.zoom = false; $("bld-zoom").textContent = "Zoom to green";
  makeTerrainImage();
  fitView();
  draw();
}
$("bld-hole").onchange = () => setHole(+$("bld-hole").value);
$("bld-prev").onclick = () => setHole(B.hole - 1);
$("bld-next").onclick = () => setHole(B.hole + 1);
$("bld-name").oninput = () => { const e = B.edits[B.hole]; e.name = $("bld-name").value; e.touched = true; B.dirty = true; };
$("bld-par").onchange = () => { const e = B.edits[B.hole]; e.par = +$("bld-par").value; e.touched = true; B.dirty = true; draw(); };
$("bld-zoom").onclick = () => { B.zoom = !B.zoom; $("bld-zoom").textContent = B.zoom ? "Whole hole" : "Zoom to green"; fitView(); draw(); };
$("bld-undo").onclick = async () => { if (!B.dirty || confirm("Throw away all your changes to this course?")) await loadForEdit(B.file); };

for (const b of $("bld-tools").querySelectorAll("[data-tool]")) b.onclick = () => setTool(b.dataset.tool);
function setTool(t) {
  B.tool = t;
  for (const b of $("bld-tools").querySelectorAll("[data-tool]")) b.classList.toggle("on", b.dataset.tool === t);
  $("bld-help").textContent = HELP[t];
}
setTool("tee");

// ---- drawing
function makeTerrainImage() {
  const h = B.course.hole(B.hole);
  const c = document.createElement("canvas");
  c.width = h.cols; c.height = h.rows;
  const g = c.getContext("2d"), img = g.createImageData(h.cols, h.rows);
  for (let r = 0; r < h.rows; r++) for (let q = 0; q < h.cols; q++) {
    const i = (r * h.cols + q) * 3, o = ((h.rows - 1 - r) * h.cols + q) * 4;
    img.data[o] = h.colors[i]; img.data[o + 1] = h.colors[i + 1]; img.data[o + 2] = h.colors[i + 2]; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  B.terrainImg = c;
}

function fitView() {
  const h = B.course.hole(B.hole), cv = $("bld-map");
  let x0 = 0, y0 = 0, w = h.W, l = h.L;
  if (B.zoom) {
    const gc = (h.spec.green && h.spec.green.center) || h.pins[0];
    w = l = 70; x0 = Math.max(0, Math.min(h.W - w, gc[0] - w / 2)); y0 = Math.max(0, Math.min(h.L - l, gc[1] - l / 2));
    w = Math.min(w, h.W); l = Math.min(l, h.L);
  }
  const box = 820;                        // longest side of the canvas, in pixels
  const s = box / Math.max(w, l * 0.75);   // a bit wider than tall pictures stay readable
  cv.width = Math.round(w * s); cv.height = Math.round(l * s);
  B.view = { x0, y1: y0 + l, s };
}
const toPx = (x, y) => [(x - B.view.x0) * B.view.s, (B.view.y1 - y) * B.view.s];
const toWorld = (px, py) => [px / B.view.s + B.view.x0, B.view.y1 - py / B.view.s];

function yardage(e, h) {
  const pts = [e.tee, ...(h.route || []), (h.spec.green && h.spec.green.center) || e.pins[0]];
  let y = 0; for (let k = 1; k < pts.length; k++) y += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return Math.round(y);
}

function draw() {
  const h = B.course.hole(B.hole), e = B.edits[B.hole], cv = $("bld-map"), g = cv.getContext("2d");
  const { s } = B.view;
  g.imageSmoothingEnabled = false;
  g.fillStyle = "#123"; g.fillRect(0, 0, cv.width, cv.height);
  const [ix, iy] = toPx(0, h.L);
  g.drawImage(B.terrainImg, ix, iy, h.W * s, h.L * s);
  // trees: the course's own random ones (fixed) and the placed ones you can edit
  const nPlaced = (h.spec.extra_trees || []).length;
  const fixed = h.trees.slice(0, h.trees.length - nPlaced);
  const tree = (t, editable) => {
    const [cx, cy] = toPx(t[0], t[1]);
    g.fillStyle = t[4] === OAK ? (editable ? "rgb(70,120,40)" : "rgb(44,74,30)") : (editable ? "rgb(30,92,40)" : "rgb(20,52,26)");
    g.beginPath(); g.arc(cx, cy, Math.max(1.5, t[3] * s * 0.9), 0, 7); g.fill();
    if (editable && s > 4) { g.strokeStyle = "rgba(0,0,0,.35)"; g.lineWidth = 1; g.stroke(); }
  };
  for (const t of fixed) tree(t, false);
  for (const t of e.trees) tree(t, true);
  // the line of the hole
  const gc = (h.spec.green && h.spec.green.center) || e.pins[0];
  g.setLineDash([6, 5]); g.strokeStyle = "rgba(255,255,255,.75)"; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(...toPx(...e.tee));
  for (const p of h.route || []) g.lineTo(...toPx(...p));
  g.lineTo(...toPx(...gc)); g.stroke(); g.setLineDash([]);
  // tee
  const [tx, ty] = toPx(...e.tee);
  g.fillStyle = "#fff"; g.strokeStyle = "#0E1B2C"; g.lineWidth = 2;
  g.beginPath(); g.arc(tx, ty, 11, 0, 7); g.fill(); g.stroke();
  g.fillStyle = "#0E1B2C"; g.font = "bold 13px Inter, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("T", tx, ty + 0.5);
  // pins (pin 1 is the one shown first on the scorecard map)
  e.pins.forEach((p, i) => {
    const [px, py] = toPx(...p);
    g.strokeStyle = "#fff"; g.lineWidth = 3; g.beginPath(); g.moveTo(px, py); g.lineTo(px, py - 30); g.stroke();
    g.fillStyle = "#e8564b"; g.fillRect(px + 1, py - 30, 17, 11);
    g.fillStyle = "#000"; g.beginPath(); g.arc(px, py, 4, 0, 7); g.fill();
    g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 3; g.font = "bold 15px Inter, sans-serif"; g.textAlign = "left";
    g.strokeText(String(i + 1), px + 21, py - 20); g.fillText(String(i + 1), px + 21, py - 20);
  });
  // info and checks
  const warn = [];
  const teeT = h.terrainAt(...e.tee);
  if (teeT === WATER || teeT === SAND || teeT === GREEN) warn.push(`The tee is in the ${TERRAIN_NAMES[teeT].toLowerCase()}.`);
  else if (teeT !== TEE) warn.push("The tee isn't on a tee box.");
  const offGreen = e.pins.filter(p => h.terrainAt(...p) !== GREEN).length;
  if (offGreen) warn.push(`${offGreen} pin${offGreen > 1 ? "s are" : " is"} off the green.`);
  const nearTee = e.trees.concat(fixed).filter(t => Math.hypot(t[0] - e.tee[0], t[1] - e.tee[1]) < t[3] + 2).length;
  if (nearTee) warn.push("A tree is right on the tee.");
  $("bld-info").innerHTML = `<b>Hole ${B.hole + 1}</b> · par ${e.par} · <b>${yardage(e, h)} yds</b> · ${e.pins.length} pin${e.pins.length > 1 ? "s" : ""} · ${e.trees.length} placed trees` +
    (fixed.length ? ` (+${fixed.length} the course grows itself)` : "") +
    (warn.length ? `<br><span class="warn">${warn.join(" ")}</span>` : "");
}

// ---- editing
function canvasPoint(ev) {
  const cv = $("bld-map"), r = cv.getBoundingClientRect();
  return toWorld((ev.clientX - r.left) / r.width * cv.width, (ev.clientY - r.top) / r.height * cv.height);
}
$("bld-map").addEventListener("pointerdown", (ev) => {
  if (!B.course) return;
  ev.preventDefault();
  const h = B.course.hole(B.hole), e = B.edits[B.hole];
  const [x, y] = canvasPoint(ev);
  if (x < 0.5 || y < 0.5 || x > h.W - 0.5 || y > h.L - 0.5) return;
  const p = [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  const t = h.terrainAt(x, y);
  if (B.tool === "tee") { e.tee = p; e.touched = true; }
  else if (B.tool === "pin") {
    const k = e.pins.findIndex(q => Math.hypot(q[0] - x, q[1] - y) < Math.max(2, 9 / B.view.s));
    if (k >= 0) { if (e.pins.length === 1) return msg("A hole needs at least one pin."); e.pins.splice(k, 1); }
    else if (t !== GREEN) return msg("Pins go on the green.");
    else if (e.pins.length >= 8) return msg("Eight pin positions is the most.");
    else e.pins.push(p);
    e.touched = true;
  } else if (B.tool === "pine" || B.tool === "oak") {
    if (t === GREEN || t === TEE || t === WATER || t === SAND || t === FRINGE) return msg(`Trees can't go on the ${TERRAIN_NAMES[t].toLowerCase()}.`);
    const pine = B.tool === "pine";
    e.trees.push([p[0], p[1], pine ? 20 : 13, pine ? 3 : 5, pine ? PINE : OAK]);
    e.treesTouched = true;
  } else if (B.tool === "remove") {
    let best = -1, bd = 1e9;
    e.trees.forEach((q, i) => { const d = Math.hypot(q[0] - x, q[1] - y); if (d < q[3] + Math.max(1.5, 6 / B.view.s) && d < bd) { bd = d; best = i; } });
    if (best < 0) {
      const nPlaced = (h.spec.extra_trees || []).length;
      const fixedHit = h.trees.slice(0, h.trees.length - nPlaced).some(q => Math.hypot(q[0] - x, q[1] - y) < q[3]);
      return msg(fixedHit ? "That's one of the trees the course grows on its own; those can't be removed yet." : "No tree there.");
    }
    e.trees.splice(best, 1);
    e.treesTouched = true;
  }
  B.dirty = true;
  msg("");
  draw();
});

function collectEdits() {
  const holes = [];
  B.edits.forEach((e, i) => {
    if (!e.touched && !e.treesTouched) return;
    const out = { i, tee: e.tee, pins: e.pins, par: e.par, name: e.name };
    if (e.treesTouched) out.trees = e.trees;
    holes.push(out);
  });
  return { holes };
}

async function save(overwrite) {
  const name = $("bld-copyname").value.trim();
  if (!name) return msg("Give your copy a name.");
  if (!overwrite && B.opts.courses().some(c => c.name.toLowerCase() === name.toLowerCase()))
    return msg("There's already a course with that name. Pick another.");
  $("bld-save").disabled = $("bld-update").disabled = true;
  msg("Saving...");
  try {
    const r = await post("save", { base: B.file, name, overwrite: !!overwrite, edits: collectEdits() });
    await B.opts.refreshCourses();
    fillCourseMenu(r.file);
    await loadForEdit(r.file);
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
