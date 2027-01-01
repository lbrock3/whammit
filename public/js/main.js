// Just Tap It In browser client.
import { Course, useTees, GREEN, FRINGE, SAND, TEE, ROUGH, STRAW, HEATHER, TERRAIN_NAMES, BASE_COLORS } from "/shared/course.js";
import { CLUBS, PUTTER, DEVASTATOR, DOUBLE_BOOST, devBoost, TRAJ, trajCarry, SURFACE, lieFor, lieName, suggestClub, suggestClubFor, suggestPutter, sideSlope, upSlope, isPutter, putterReach, simulateShot, PUNCH, punchOk, tourBoost } from "/shared/physics.js";
import { WIND_LEVELS, GREEN_SPEEDS, GREEN_FIRMNESS, WEATHER, holeConditions, MULLIGAN_RULES, SCORING, TAP_INS, HOLE_SETS, cleanSettings, describeSettings, mulligansLeft, skinsResult, matchResult } from "/shared/settings.js";
import { findPuttLine } from "/shared/puttline.js";
import { planDrive } from "/shared/drive_plan.js";
const DEV_RED = "#e01818";
import { Renderer, Camera, shotCamera, renderOverhead, contourColor, CONTOUR_STOPS } from "./render.js";
import { RendererPlus } from "./render_plus.js";
import { unlockAudio, play, playClip, stopClip } from "./audio.js";
import { Voice } from "./voice.js";
import { ChatWindow } from "./chatwin.js";
import { openBuilder } from "./builder.js";
import { loadPhotos } from "./photos.js";

const voice = new Voice();
window.__voiceRef = voice;   // for debugging

// The screen is SH = 480 game pixels tall; its width follows the window ("Screen: full"), from
// 4:3 (640) out to 2:1 (960), so the course view fills a widescreen monitor or phone.  The camera
// keeps its focal length, so a wider screen simply sees more to each side.  "Screen: 4:3" keeps
// the original Links 386 picture.
let SW = 640;
const SH = 480, VH = 480;
let WIDE = localStorage.getItem("fw386-wide") !== "0";
const GAUGE = { cx: SW - 84, cy: 380, R: 72, r: 49, t: 11 };   // cx follows the screen width

const WHITE = "#fff";
const PCOL = ["#ffffff", "#ffdc28", "#5ac8ff", "#ff7878", "#be8cff", "#78ffa0", "#ffaa50", "#ff8cdc"];
const FONT = (px, bold = true) => `${bold ? 600 : 400} ${px}px Inter, "Segoe UI", Verdana, sans-serif`;

const $ = (id) => document.getElementById(id);
const canvas = $("game");
const ctx = canvas.getContext("2d");
ctx.setTransform(2, 0, 0, 2, 0, 0);
// Two looks for the 3D view: "enhanced" (full resolution, lighting and shadows)
// and "classic" (the chunky 640x480 Links 386 style).  Menu > Graphics.
const viewCanvas = document.createElement("canvas");
const vctx = viewCanvas.getContext("2d");
let renderer = null, VS = 1;   // VS = view pixels per game pixel
const renderers = {};
function useGraphics(mode) {
  const enhanced = mode !== "classic";
  VS = enhanced ? 2 : 1;
  renderer = renderers[mode] ||= enhanced ? new RendererPlus(SW * 2, VH * 2) : new Renderer(SW, VH);
  viewCanvas.width = SW * VS; viewCanvas.height = VH * VS;
}
let GFX = localStorage.getItem("fw386-gfx") === "classic" ? "classic" : "enhanced";
useGraphics(GFX);
// the renderer's camera: the game camera scaled up to the view's resolution
const viewCam = (cam) => VS === 1 ? cam : new Camera(cam.x, cam.y, cam.z, cam.yaw, cam.horizon * VS, cam.f * VS);
// distance to whatever is drawn at a game pixel (Infinity for sky)
function depthAt(sx, sy) {
  const W = SW * VS;
  return renderer.zbuf[((sy * VS) | 0) * W + ((sx * VS) | 0)];
}

// ------------------------------------------------------------ swing meter
// The meter runs at the driver's speed for the Devastator and driver and slows
// evenly with each shorter club (about 6.2% per club: 7 iron 57%, lob wedge 26%).
// Putters are much slower still, at 18%, for a fine touch on the greens.
function meterSpeed(club) {
  if (isPutter(club)) return 0.36;
  // chips run on the putting meter's slow speed whatever the club, so a short one is easy to stop
  if (S.shape === 2 && club >= 4) return 0.36;
  return 1 - 0.8 * Math.max(0, club - 1) / 13;
}
class Swing {
  // the meter moves at one speed both ways: back after the first click, down after the second
  static BACK = 85; static DOWN = 85; static MAX = 120; static MIN = -15;
  constructor() { this.reset(); }
  reset() { this.state = "idle"; this.pos = 0; this.power = null; this.acc = null; }
  click() {
    if (this.state === "idle") { this.state = "back"; this.pos = 0; }
    else if (this.state === "back") { this.power = this.pos; this.state = "down"; }
    else if (this.state === "down") { this.acc = this.pos; this.state = "done"; }
  }
  update(dt, speed = 1) {
    dt *= speed;
    if (this.state === "back") {
      this.pos += Swing.BACK * dt;
      if (this.pos >= Swing.MAX) { this.pos = this.power = Swing.MAX; this.state = "down"; }
    } else if (this.state === "down") {
      this.pos -= Swing.DOWN * dt;
      if (this.pos <= Swing.MIN) { this.pos = this.acc = Swing.MIN; this.state = "done"; }
    }
  }
}

// ------------------------------------------------------------ app state
const S = {
  mode: "title",          // title | lobby | play
  socket: null,
  session: null,          // {code, clientId, token}
  myPids: new Set(),
  isHost: false,
  courses: [],
  course: null, courseFile: null,
  state: null, hole: null, holeIdx: null,
  view: null, cam: null, viewYaw: 0, turnKey: null,
  aimYaw: 0, club: 0, swing: new Swing(),
  anim: null, banner: null, pending: [],
  gridStyle: localStorage.getItem("fw386-gridstyle") === "contour" ? "contour" : "links",
  showMap: localStorage.getItem("fw386-map") !== "0", mapTimer: 0, menuOpen: false, hud: [], cardBottom: 100, bigMap: localStorage.getItem("fw386-bigmap") === "1", dragMap: false, showGrid: localStorage.getItem("fw386-grid") !== "0", showCard: false, overhead: null,
  remoteAim: null, remoteClub: null, waitingShot: false, shotFired: false,
  menuBg: null, notice: null, buttons: [],
  chat: [], chatOpen: false,
  showLine: localStorage.getItem("fw386-line") === "1", puttLine: null, puttLineKey: null,
};
window.__fairway = S;   // handy for debugging in the browser console
// The height you can really see (iPhone Safari's 100vh runs under its toolbars): the stage is
// sized from it so the whole 4:3 picture fits in landscape.
function fitStage() {
  const h = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
  const w = (window.visualViewport && window.visualViewport.width) || window.innerWidth;
  document.documentElement.style.setProperty("--app-h", `${Math.round(h)}px`);
  const sw = WIDE ? Math.max(640, Math.min(960, Math.round(SH * w / Math.max(1, h) / 8) * 8)) : 640;
  document.documentElement.style.setProperty("--ar", `${sw} / ${SH}`);
  document.documentElement.style.setProperty("--arn", `${sw / SH}`);
  if (sw !== SW) setScreenWidth(sw);
}
let fitTimer = 0;
function setScreenWidth(sw) {
  SW = sw;
  canvas.width = SW * 2; canvas.height = SH * 2;
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  GAUGE.cx = SW - 84;
  for (const k of Object.keys(renderers)) delete renderers[k];   // renderers are sized to the screen
  useGraphics(GFX);
  S.menuBg = null; S.overhead = null;
  clearTimeout(fitTimer);           // re-draw the course view once the window stops changing
  fitTimer = setTimeout(() => {
    if (S.mode === "title" || S.mode === "lobby") loadMenuBackground();
    else if (S.view && S.state && S.state.turn !== null && !S.anim) renderView();
  }, 120);
}
fitStage();
window.addEventListener("resize", fitStage);
window.visualViewport?.addEventListener("resize", fitStage);
window.addEventListener("orientationchange", () => setTimeout(fitStage, 250));
window.__fairwaySetupTurn = (p) => setupTurn(p);   // used by the screenshot tests

// ------------------------------------------------------------ networking
function connect() {
  if (S.socket) return S.socket;
  const sock = io({ reconnectionDelayMax: 4000 });
  S.socket = sock;
  sock.on("connect", () => {
    if (S.session) {
      sock.emit("rejoin", S.session, (r) => {
        if (!r.ok) { S.session = null; sessionStorage.removeItem("fw386"); localStorage.removeItem("fw386-resume"); toTitle("That game has ended."); }
        else { S.myPids = new Set(r.players); S.isHost = r.host; }
      });
    }
  });
  voice.attach(sock);
  sock.on("chat-history", (list) => { S.chat = list.map(m => ({ ...m, recv: 0 })); renderLobbyChat(); chatWin.setMessages(S.chat); });
  sock.on("chat", (m) => {
    S.chat.push({ ...m, recv: performance.now() });
    if (S.chat.length > 40) S.chat.shift();
    renderLobbyChat();
    chatWin.add(m);
    play("tick");
  });
  sock.on("lobby", (info) => showLobby(info));
  sock.on("state", (st) => { S.pending.push({ t: "state", st }); noteResume(st); if (S.mode !== "play") enterPlay(); });
  sock.on("shot", (m) => S.pending.push({ t: "shot", m }));
  sock.on("aim", (m) => {
    if (!S.state || m.pid !== S.state.turn) return;
    S.remoteAim = m.yaw; S.remoteClub = m.club; S.remoteAimDist = m.dist;
    // a watcher's view turns with the player when they rotate well away from it
    if (!S.myPids.has(m.pid) && S.view && !S.anim && Math.abs(angDiff(m.yaw, S.viewYaw)) > 0.42) { S.aimYaw = m.yaw; renderView(); }
  });
  sock.on("notice", (n) => { S.notice = [n, 4]; if (S.mode === "lobby") { $("lobby-msg").textContent = n; $("btn-start").disabled = false; } });
  sock.on("seat", (m) => { S.myPids = new Set(m.players || []); });
  sock.on("kicked", () => {
    voice.leave();
    S.chat = []; closeChat();
    S.session = null;
    sessionStorage.removeItem("fw386");
    localStorage.removeItem("fw386-resume");
    const u = new URL(location.href); u.searchParams.delete("room"); history.replaceState(null, "", u);
    toTitle("The host removed you from that game.");
  });
  sock.on("t-update", (t) => { if (S.tour && S.tour.code === t.code) showTourBoard(t); });
  sock.on("disconnect", () => { if (S.mode === "play") S.notice = ["Connection lost - reconnecting...", 3]; });
  return sock;
}

// Auto save: the round goes on on the server (it's saved there after every shot), and this
// device remembers its seat, so closing the laptop, the browser or the tab mid-round is fine:
// the title screen offers "Resume your round" and play carries on from the same shot.
function noteResume(st) {
  if (!S.session) return;
  if (st.phase === "round_done") { localStorage.removeItem("fw386-resume"); return; }
  const mine = st.players.filter(p => S.myPids.has(p.id)).map(p => p.name);
  const hole = (st.holes || []).indexOf(st.hole);
  try {
    localStorage.setItem("fw386-resume", JSON.stringify({ session: S.session, at: Date.now(), course: st.courseName,
      hole: hole >= 0 ? hole + 1 : null, holes: (st.holes || []).length, names: mine }));
  } catch { /* storage full or off: fine */ }
}
function resumeInfo() {
  try {
    const r = JSON.parse(localStorage.getItem("fw386-resume") || "null");
    if (r && r.session && Date.now() - r.at < 14 * 86400_000) return r;
  } catch { /* fine */ }
  return null;
}
function showResume() {
  const r = resumeInfo(), b = $("btn-resume");
  if (!b) return;
  if (!r) { b.classList.add("hidden"); return; }
  const ago = Date.now() - r.at, mins = Math.round(ago / 60000);
  const when = mins < 2 ? "just now" : mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} days ago`;
  b.textContent = `Resume your round  ·  ${r.course || "your course"}${r.hole ? `, hole ${r.hole} of ${r.holes}` : ""}  ·  ${when}`;
  b.classList.remove("hidden");
}
function resumeRound() {
  const r = resumeInfo();
  if (!r) return showResume();
  S.session = r.session;
  sessionStorage.setItem("fw386", JSON.stringify(S.session));
  $("title-msg").textContent = "Resuming your round...";
  if (S.socket && S.socket.connected) S.socket.emit("rejoin", S.session, (x) => {
    if (!x.ok) { S.session = null; sessionStorage.removeItem("fw386"); localStorage.removeItem("fw386-resume"); showResume(); $("title-msg").textContent = "That round can't be resumed any more."; }
    else { S.myPids = new Set(x.players); S.isHost = x.host; }
  });
  else connect();
}
function saveSession(r) {
  S.session = { code: r.code, clientId: r.clientId, token: r.token };
  sessionStorage.setItem("fw386", JSON.stringify(S.session));
  S.myPids = new Set(r.players);
  S.isHost = r.host;
  const u = new URL(location.href); u.searchParams.set("room", r.code);
  history.replaceState(null, "", u);
}

const DIFF = { wuss: { label: "Wuss", window: 5.0 }, normal: { label: "Normal", window: 2.5 }, bigdawwg: { label: "Big Dawwg", window: 1.2 } };
function difficulty() {
  const v = $("difficulty").value;
  localStorage.setItem("fw386-diff", v);
  return v;
}

function names() {
  const v = $("names").value.trim() || "Player";
  localStorage.setItem("fw386-names", v);
  return v.split(",").map(s => s.trim()).filter(Boolean);
}

$("btn-create").onclick = () => {
  unlockAudio();
  $("title-msg").textContent = "";
  connect().emit("create", { names: names(), course: $("course").value, difficulty: difficulty(), settings: savedSettings() }, (r) => {
    if (!r.ok) { $("title-msg").textContent = r.error; return; }
    saveSession(r);
  });
};
$("btn-join").onclick = () => {
  unlockAudio();
  const code = $("code").value.trim();
  if (!code) { $("title-msg").textContent = "Type the game code your friend sent you."; return; }
  connect().emit("join", { code, names: names(), difficulty: difficulty() }, (r) => {
    if (!r.ok) { $("title-msg").textContent = r.error; return; }
    saveSession(r);
  });
};
$("code").addEventListener("keydown", (e) => { if (e.key === "Enter") $("btn-join").click(); });
$("names").addEventListener("keydown", (e) => { if (e.key === "Enter") $("btn-create").click(); });
$("btn-start").onclick = () => { unlockAudio(); S.socket.emit("start"); $("btn-start").disabled = true; $("lobby-msg").textContent = "Loading the course..."; };
$("btn-leave").onclick = () => leaveGame();
$("btn-copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("share-link").value); $("lobby-msg").textContent = "Link copied. Send it to your friends."; }
  catch { $("share-link").select(); }
};
$("lobby-course").onchange = () => S.socket.emit("course", $("lobby-course").value);

// Wind and green speed: the host picks them in the lobby (remembered for the next game you host)
function savedSettings() { try { return cleanSettings(JSON.parse(localStorage.getItem("fw386-conditions")) || {}); } catch { return cleanSettings(); } }
$("lobby-wind").innerHTML = Object.entries(WIND_LEVELS).map(([k, v]) =>
  `<option value="${k}">${v.label}${v.mph.length > 1 ? ` (${Math.min(...v.mph)}–${Math.max(...v.mph)} mph)` : ""}</option>`).join("");
$("lobby-greens").innerHTML = Object.entries(GREEN_SPEEDS).map(([k, v]) =>
  `<option value="${k}">${v.label} (stimp ${v.stimp})</option>`).join("");
$("lobby-firm").innerHTML = Object.entries(GREEN_FIRMNESS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
$("lobby-weather").innerHTML = Object.entries(WEATHER).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
// Links Misery sets its own wind and greens, hole by hole
function weatherLocks(prefix) {
  const m = $(prefix + "-weather").value === "misery";
  for (const id of ["wind", "greens", "firm"]) $(prefix + "-" + id).disabled = m;
}
function sendSettings() {
  weatherLocks("lobby");
  const s = cleanSettings({ weather: $("lobby-weather").value, wind: $("lobby-wind").value, greens: $("lobby-greens").value, firmness: $("lobby-firm").value, mulligans: $("lobby-mull").value, scoring: $("lobby-scoring").value, tapins: $("lobby-tapins").value,
                         tees: $("lobby-tees").value, leon: $("lobby-leon").value, distance: $("lobby-distance").value, holes: $("lobby-holes").value, picked: [...document.querySelectorAll("#lobby-pick input:checked")].map(b => +b.value) });
  localStorage.setItem("fw386-conditions", JSON.stringify(s));
  S.socket.emit("settings", s);
}
$("lobby-mull").innerHTML = Object.entries(MULLIGAN_RULES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
$("lobby-wind").onchange = sendSettings;
$("lobby-weather").onchange = sendSettings;
$("lobby-greens").onchange = sendSettings;
$("lobby-firm").onchange = sendSettings;
$("lobby-mull").onchange = sendSettings;
$("lobby-scoring").innerHTML = Object.entries(SCORING).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
$("lobby-scoring").onchange = sendSettings;
$("lobby-diff").onchange = () => { if (S.socket) S.socket.emit("difficulty", $("lobby-diff").value); };
$("lobby-tapins").innerHTML = Object.entries(TAP_INS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
$("lobby-tapins").onchange = sendSettings;
$("lobby-tees").onchange = sendSettings;
$("lobby-leon").onchange = sendSettings;
$("lobby-distance").onchange = sendSettings;
$("lobby-holes").innerHTML = Object.entries(HOLE_SETS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
$("lobby-holes").onchange = () => {
  // picking starts with every hole ticked, so you untick the ones to skip
  if ($("lobby-holes").value === "pick" && !document.querySelector("#lobby-pick input:checked")) S.pickAll = true;
  sendSettings();
};
$("lobby-pick").addEventListener("change", sendSettings);
// the hole boxes for "Pick holes...", one per hole of the lobby's course
// the course's tee sets in the lobby's Tees menu (longest first), with each set's length
function fillTees(courseFile, cur) {
  const c = (S.courses || []).find(x => x.file === courseFile), sel = $("lobby-tees");
  const list = c && c.tees && c.tees.length ? c.tees : [["back", "Back", 0], ["regular", "Regular men's", 0]];
  const key = list.map(t => t.join(":")).join("|");
  if (sel.dataset.key !== key) {
    sel.dataset.key = key;
    sel.innerHTML = list.map(([id, name, yds]) => `<option value="${id}">${escapeHtml(name)}${/tees?$/i.test(name) ? "" : " tees"}${yds ? ` \u00B7 ${yds.toLocaleString()} yds` : ""}</option>`).join("");
  }
  sel.value = list.some(t => t[0] === cur) ? cur : list[0][0];
}

function drawPick(conds, courseFile) {
  const n = ((S.courses || []).find(c => c.file === courseFile) || {}).holes || 18;
  const box = $("lobby-pick");
  box.classList.toggle("hidden", conds.holes !== "pick");
  if (conds.holes !== "pick") return;
  let picked = new Set(conds.picked);
  if (S.pickAll) { S.pickAll = false; picked = new Set([...Array(n).keys()].map(i => i + 1)); setTimeout(sendSettingsFromPick, 0); }
  if (box.dataset.n !== String(n)) {
    box.dataset.n = String(n);
    box.innerHTML = [...Array(n).keys()].map(i => `<label><input type="checkbox" value="${i + 1}">${i + 1}</label>`).join("") +
      `<span class="lobby-pick-note">Untick the holes to skip.</span>`;
  }
  for (const b of box.querySelectorAll("input")) b.checked = picked.has(+b.value);
}
function sendSettingsFromPick() { for (const b of $("lobby-pick").querySelectorAll("input")) b.checked = true; sendSettings(); }
$("course").onchange = () => { S.menuBg = null; loadMenuBackground(); };

function leaveGame() {
  voice.leave();
  S.chat = []; closeChat();
  if (S.socket) { S.socket.emit("leave"); S.socket.disconnect(); S.socket = null; }
  S.session = null;
  sessionStorage.removeItem("fw386");
  localStorage.removeItem("fw386-resume");
  const u = new URL(location.href); u.searchParams.delete("room"); history.replaceState(null, "", u);
  toTitle("");
}

function toTitle(msg) {
  resetPlay();
  chatWin.setEnabled(false);
  hideChatLine();
  S.mode = "title";
  $("overlay").classList.remove("hidden");
  $("screen-title").classList.remove("hidden");
  $("screen-lobby").classList.add("hidden");
  $("screen-tour").classList.add("hidden");
  $("screen-builder").classList.add("hidden");
  $("title-msg").textContent = msg || "";
  showResume();
}

// ------------------------------------------------------------ chat + voice
function sendChat(text) {
  text = (text || "").trim();
  if (text && S.socket) S.socket.emit("chat", text);
}

function renderLobbyChat() {
  const box = $("lobby-chat");
  box.innerHTML = S.chat.slice(-30).map(m => `<div><b>${escapeHtml(m.from)}:</b> ${escapeHtml(m.text)}</div>`).join("");
  box.scrollTop = box.scrollHeight;
}

$("btn-lobby-send").onclick = () => { sendChat($("lobby-chat-input").value); $("lobby-chat-input").value = ""; };
$("lobby-chat-input").addEventListener("keydown", (e) => { if (e.key === "Enter") $("btn-lobby-send").click(); });

const chatWin = new ChatWindow({ stage: $("stage"), onSend: (t) => sendChat(t), colorFor: (i) => PCOL[i % 8] });
// Chat button / T: open the window (or bring it back from minimized); press again to minimize
function openChat() {
  if (S.chatStyle === "fade") { S.chatTyping ? hideChatLine() : showChatLine(); return; }
  if (chatWin.visible && !chatWin.min && document.activeElement !== $("cw-input")) chatWin.focus();
  else if (chatWin.visible && !chatWin.min) chatWin.setMin(true);
  else chatWin.summon();
}
function closeChat() { $("cw-input").blur(); hideChatLine(); }

// Chat style (Menu): "window" = the movable chat window, "fade" = lines that
// fade out over the view, with a one-line box to type in.
S.chatStyle = localStorage.getItem("fw386-chatstyle") === "fade" ? "fade" : "window";
S.chatTyping = false;
const chatLine = $("chatline"), chatLineInput = $("cl-input");
function chatWindowAllowed() { return S.mode === "play" && S.chatStyle === "window"; }
function setChatStyle(style) {
  S.chatStyle = style;
  localStorage.setItem("fw386-chatstyle", style);
  hideChatLine();
  chatWin.unread = 0;
  chatWin.setEnabled(chatWindowAllowed());
}
function showChatLine() {
  S.chatTyping = true;
  chatLine.classList.remove("hidden");
  setTimeout(() => chatLineInput.focus(), 0);
}
function hideChatLine() {
  S.chatTyping = false;
  chatLineInput.value = "";
  chatLine.classList.add("hidden");
  chatLineInput.blur();
}
chatLineInput.addEventListener("keydown", (e) => {
  e.stopPropagation();                       // typing never swings the club
  if (e.key === "Enter") { const t = chatLineInput.value.trim(); if (t) sendChat(t); hideChatLine(); }
  else if (e.key === "Escape") hideChatLine();
});
chatLineInput.addEventListener("blur", () => { if (S.chatTyping) setTimeout(() => { if (document.activeElement !== chatLineInput) hideChatLine(); }, 0); });
function chatLineTop() {   // top of the typing box, in game pixels
  const st = $("stage").getBoundingClientRect(), r = chatLine.getBoundingClientRect();
  return st.height ? (r.top - st.top) / st.height * SH : SH - 80;
}

async function toggleVoice() {
  unlockAudio();
  if (voice.on) { voice.leave(); updateVoiceUi(); return; }
  try { await voice.join(); }
  catch { S.notice = [voice.error || "Couldn't start voice chat", 5]; $("voice-status").textContent = voice.error; }
  updateVoiceUi();
}
function toggleMute() { voice.toggleMute(); updateVoiceUi(); }
$("btn-voice").onclick = toggleVoice;
$("btn-mute").onclick = toggleMute;

function updateVoiceUi() {
  $("btn-voice").textContent = voice.on ? "Leave voice" : "Join voice";
  $("btn-mute").classList.toggle("hidden", !voice.on);
  $("btn-mute").textContent = voice.muted ? "Unmute" : "Mute";
  const st = voice.status();
  const names = st.others.map(o => `${o.talking ? "\u{1F50A}" : o.muted ? "\u{1F507}" : "\u{1F508}"} ${o.name}`);
  if (voice.on) names.unshift(`${voice.muted ? "\u{1F507}" : st.talking ? "\u{1F50A}" : "\u{1F3A4}"} you`);
  $("voice-status").textContent = names.length ? names.join("   ") : (voice.error || "");
}

function showLobby(info) {
  S.mode = "lobby";
  S.isHost = info.host === S.session?.clientId;
  $("overlay").classList.remove("hidden");
  $("screen-title").classList.add("hidden");
  $("screen-tour").classList.add("hidden");
  $("screen-lobby").classList.remove("hidden");
  $("lobby-code").textContent = info.code;
  const u = new URL(location.origin); u.searchParams.set("room", info.code);
  $("share-link").value = u.href;
  $("lobby-players").innerHTML = info.players.map((p, i) =>
    `<li class="${p.connected ? "" : "away"}"><span class="dot" style="background:${PCOL[i % 8]}"></span>${escapeHtml(p.name)} <small>- ${(DIFF[p.difficulty] || DIFF.normal).label}</small>${p.connected ? "" : " (away)"}${S.isHost && canKick(info.players, p) ? ` <button class="btn kick" data-kick="${p.id}" title="Remove ${escapeHtml(p.name)} from the game">Remove</button>` : ""}</li>`).join("");
  for (const b of $("lobby-players").querySelectorAll("[data-kick]")) b.onclick = () => kickPlayer(+b.dataset.kick, info.players);
  const conds = cleanSettings(info.settings), tour = info.tournament;
  const canSet = S.isHost && !tour;
  $("lobby-settings-wrap").classList.toggle("hidden", !canSet);
  $("lobby-course-wrap").classList.toggle("hidden", !canSet);
  if (canSet) { $("lobby-weather").value = conds.weather; $("lobby-distance").value = conds.distance; weatherLocks("lobby"); $("lobby-wind").value = conds.wind; $("lobby-greens").value = conds.greens; $("lobby-firm").value = conds.firmness; $("lobby-mull").value = conds.mulligans; $("lobby-scoring").value = conds.scoring; $("lobby-tapins").value = conds.tapins; $("lobby-diff").value = info.difficulty || "normal"; $("lobby-holes").value = conds.holes; fillTees(info.courseFile, conds.tees); $("lobby-leon").value = conds.leon; }
  if (canSet) drawPick(conds, info.courseFile); else $("lobby-pick").classList.add("hidden");
  const ps = info.players, nP = ps.length;
  const matchNote = conds.scoring !== "match" || tour ? "" :
    nP === 2 ? `Match play: ${ps[0].name} v ${ps[1].name}, hole by hole. The round ends when the match is decided.` :
    nP === 4 ? `Four-ball match play: ${ps[0].name} & ${ps[1].name} v ${ps[2].name} & ${ps[3].name} (each side's better ball counts). The round ends when the match is decided.` :
    nP < 2 ? "Match play needs at least two players." : "Match play: everyone plays a match against everyone else, a point for each match won.";
  $("lobby-course-name").textContent = canSet ? [matchNote, conds.mulligans !== "off" ? "Rounds with mulligans are just for fun. For an official card, play a tournament round." : ""].filter(Boolean).join(" ")
    : `Course: ${info.courseName} \u00B7 ${describeSettings(conds)}${info.eachPicks ? "" : ` \u00B7 ${(DIFF[info.difficulty] || DIFF.normal).label} difficulty for everyone`}${matchNote ? ". " + matchNote : ""}`;
  $("lobby-tour").classList.toggle("hidden", !tour);
  if (tour) $("lobby-tour").textContent = `Official round in ${tour.name} (${tour.code}). The tournament host set the course and conditions, and every card goes on the leaderboard as you play. Friends can join this round with the game code above.`;
  if (S.isHost) $("lobby-course").value = info.courseFile;
  $("btn-start").classList.toggle("hidden", !S.isHost);
  $("btn-start").disabled = false;
  $("lobby-msg").textContent = S.isHost ? "Press Tee off when everyone is here." : "Waiting for the host to tee off...";
  if (info.courseFile !== $("course").value && S.courses.some(c => c.file === info.courseFile)) {
    $("course").value = info.courseFile; S.menuBg = null; loadMenuBackground();
  }
}

function escapeHtml(s) { return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

function enterPlay() {
  S.mode = "play";
  chatWin.setEnabled(chatWindowAllowed());
  $("overlay").classList.add("hidden");
}

// ------------------------------------------------------------ courses
const courseCache = new Map();
// the course menus (start screen, lobby, tournaments); builder copies are marked
async function refreshCourses() {
  try { S.courses = await (await fetch("/api/courses", { cache: "no-store" })).json(); } catch { S.courses = S.courses || []; }
  const label = (c) => `${escapeHtml(c.name)} (${c.holes} holes, par ${c.pars.reduce((a, b) => a + b, 0)})${c.custom ? " \u00B7 custom" : ""}`;
  const opts = S.courses.map(c => `<option value="${c.file}">${label(c)}</option>`).join("");
  for (const id of ["course", "lobby-course", "tour-course"]) {
    const el = $(id), was = el.value;
    el.innerHTML = opts;
    if (was && S.courses.some(c => c.file === was)) el.value = was;
  }
  return S.courses;
}
async function loadCourse(file) {
  const v = (S.courses || []).find(c => c.file === file)?.v;
  const key = `${file}?${v || ""}`;   // a course edited in the builder gets a new version
  if (!courseCache.has(key)) {
    courseCache.set(key, (async () => {
      const spec = await (await fetch(`/courses/${encodeURIComponent(file)}${v ? `?v=${v}` : ""}`)).json();
      await loadPhotos(spec);
      return new Course(spec).prepare();
    })());
  }
  return courseCache.get(key);
}

async function loadMenuBackground() {
  const file = $("course").value;
  if (!file) return;
  try {
    const c = await loadCourse(file);
    if ($("course").value !== file) return;
    const h = c.hole(0);
    const [tx, ty] = h.tee, [px, py] = h.pin;
    const cam = shotCamera(h, tx, ty, Math.atan2(px - tx, py - ty), false, VH);
    cam.horizon = Math.round(SH * 0.45);
    const k = GFX === "classic" ? 1 : 2;
    const r = k === 1 ? new Renderer(SW, SH, 420) : (renderers.title ||= new RendererPlus(SW * 2, SH * 2));
    const img = r.render(h, k === 1 ? cam : new Camera(cam.x, cam.y, cam.z, cam.yaw, cam.horizon * 2, cam.f * 2));
    const cv = document.createElement("canvas"); cv.width = SW * k; cv.height = SH * k;
    cv.getContext("2d").putImageData(img, 0, 0);
    S.menuBg = cv;
  } catch (e) { console.warn(e); }
}

async function initTitle() {
  $("names").value = localStorage.getItem("fw386-names") || "";
  if (DIFF[localStorage.getItem("fw386-diff")]) $("difficulty").value = localStorage.getItem("fw386-diff");
  $("swingstyle").value = S.swingStyle;
  $("swingstyle").addEventListener("change", e => setSwingStyle(e.target.value));
  const params = new URLSearchParams(location.search);
  if (params.get("room")) $("code").value = params.get("room");
  await refreshCourses();
  loadMenuBackground();
  const saved = sessionStorage.getItem("fw386");
  $("btn-resume").onclick = resumeRound;
  showResume();
  if (saved) { S.session = JSON.parse(saved); connect(); }
  else if (params.get("tour")) openTour(params.get("tour"));
}

// ------------------------------------------------------------ play: messages
function resetPlay() {
  Object.assign(S, { state: null, hole: null, holeIdx: null, view: null, cam: null, turnKey: null, anim: null,
    banner: null, pending: [], showMap: localStorage.getItem("fw386-map") !== "0", mapTimer: 0, showCard: false, overhead: null, remoteAim: null,
    remoteClub: null, waitingShot: false, shotFired: false, course: null, courseFile: null, devBanner: null, mullAsk: null, lastShotPid: null });
  S.swing.reset();
}

const busy = () => S.anim !== null || (S.banner !== null && S.banner[2]) || !!S.mullAsk || !!S.fly;
let processing = false;

async function processMessages() {
  if (processing) return;
  processing = true;
  try {
    while (S.pending.length && !busy()) {
      const m = S.pending.shift();
      if (m.t === "state") await applyState(m.st);
      else if (m.t === "shot") startAnim(m.m);
    }
  } finally { processing = false; }
}

async function applyState(st) {
  if (st.courseFile && st.courseFile !== S.courseFile) {
    S.notice = ["Loading course...", 30];
    S.course = await loadCourse(st.courseFile);
    S.courseFile = st.courseFile;
    S.notice = null;
  }
  S.state = st;
  if (!S.course) return;
  if (st.hole !== S.holeIdx) {
    S.holeIdx = st.hole;
    S.hole = useTees(S.course.hole(st.hole), cleanSettings(st.settings).tees);
    S.overhead = null;
    S.showCard = false;
    const h = S.hole;
    const cl = st.cond && st.cond.label && cleanSettings(st.settings).weather === "misery" ? st.cond.label : st.cond && st.cond.wet ? "Rain" : "";
    S.banner = [`Hole ${h.number}  -  ${h.name ? h.name + "  -  " : ""}Par ${h.par}, ${h.yardage} yds`, cl ? 4.0 : 3.0, false, cl];
    S.fly = null;
    if (S.showFly && st.phase === "playing" && st.players.every(q => q.strokes === 0)) startFlyover(h);
    if (st.hole === 0 && st.tournament) S.notice = [`Official round: ${st.tournament.name}. Your card goes on the leaderboard as you play.`, 5];
    const dbl = st.players.filter(p => p.devastator === 2).map(p => p.name);
    const dev = st.players.filter(p => p.devastator && p.devastator !== 2).map(p => p.name);
    const msgs = [];
    if (dbl.length) msgs.push(`${dbl.join(" & ")} earned the DOUBLE DEVASTATOR (+${Math.round((DOUBLE_BOOST - 1) * 100)}% power)`);
    if (dev.length) msgs.push(`${dev.join(" & ")} earned the DEVASTATOR`);
    if (msgs.length) {
      S.devBanner = [`${msgs.join("  \u00B7  ")} for this hole!`, 4.5];
      play("fanfare");
      if (dbl.length) setTimeout(() => play("fanfare"), 450);
    }
    // build the next hole in the background so it's ready
    const nextH = (st.holes || [])[(st.holes || []).indexOf(st.hole) + 1];
    if (nextH !== undefined) setTimeout(() => S.course.hole(nextH), 1500);
  }
  if (S.hole) {   // this hole's conditions, as the server set them up (older servers: from the settings)
    const c = st.cond || holeConditions(st.settings, () => 0.5);
    S.hole.greenMu = c.greenMu; S.hole.greenGive = c.greenGive; S.hole.wet = !!c.wet; S.hole.tour = !!c.tour;
  }

  S.hole.pin = st.pin;
  if (st.phase === "playing" && st.turn !== null) {
    const p = st.players[st.turn];
    const key = JSON.stringify([st.hole, p.id, p.ball, p.strokes]);
    if (key !== S.turnKey) { S.turnKey = key; setupTurn(p); }
  } else {
    S.turnKey = null;
    if (st.phase === "hole_done" || st.phase === "round_done") S.showCard = true;
  }
}

function ballInfo(p) {
  const h = S.hole, [bx, by] = p.ball, [px, py] = h.pin;
  return { bx, by, d: Math.hypot(px - bx, py - by), lie: h.terrainAt(bx, by), dh: h.heightAt(px, py) - h.heightAt(bx, by) };
}

// Leon Mode: this player's tee shot has to be the Ping Beryllium Copper 5 iron worm burner
const LEON_IRON = CLUBS.findIndex(c => c[0] === "5 Iron");
const leonNow = () => { const st = S.state; return !!(st && st.turn !== null && st.players[st.turn] && st.players[st.turn].leon); };
function setupTurn(p) {
  S.shape = 0;
  S.traj = 0;
  const { bx, by, d, lie, dh } = ballInfo(p);
  const [px, py] = S.hole.pin;
  S.aimYaw = Math.atan2(px - bx, py - by);
  S.remoteAimDist = null; S.dragPole = false; S.dragMap = false;
  const putting = lie === GREEN || (lie === FRINGE && d < 18);
  S.aimDist = putting ? d : null;
  // doglegs: the drive aims down the fairway at the hole's first corner (one at least 150 yds out,
  // where drives land); every other shot starts aimed at the pin
  const drive = p.strokes === 0 && S.hole.par > 3;
  if (!putting && drive) {
    const corner = (S.hole.route || []).find(([cx, cy]) =>
      Math.hypot(cx - bx, cy - by) >= 150 && Math.hypot(px - cx, py - cy) < d - 20);
    if (corner) {
      const cd = Math.hypot(corner[0] - bx, corner[1] - by);
      S.aimYaw = Math.atan2(corner[0] - bx, corner[1] - by);
      S.aimDist = cd;
    }
  }
  S.club = putting ? suggestPutter(d, S.hole) : suggestClubFor(S.hole, [bx, by], Math.atan2(px - bx, py - by), d, S.state.wind, !!p.devastator);
  // the drive's default aim: the ideal landing spot (the widest fairway, as close as it gets,
  // clear of trouble, in today's wind).  If it's a shorter drive, the gauge marks the power.
  S.drivePlan = null;
  if (!putting && drive) {
    try {
      const plan = planDrive(S.hole, p.ball, S.club, S.state.wind, S.aimYaw, devBoost(S.club, p.devastator || 0));
      if (plan) {
        S.aimYaw = plan.yaw;
        S.aimDist = Math.min(plan.dist, clubMax());
        S.drivePlan = { yaw: plan.yaw, power: plan.power, club: S.club };
      }
    } catch (e) { console.warn(e); }
  }
  if (p.leon) {
    // straight at the flag (or the corner), 150 yds out: that's as far as it's going
    S.club = LEON_IRON; S.drivePlan = null; S.aimDist = 150;
    const mine = S.myPids.has(p.id);
    S.devBanner = [mine ? "LEON MODE  -  Double bogey or worse: tee off with the Ping Beryllium Copper 5 iron" : `LEON MODE for ${p.name}  -  Ping Beryllium Copper 5 iron off the tee`, 4.5];
    if (mine) play("tick");
  }
  S.swing.reset();
  S.remoteAim = null; S.remoteClub = null; S.waitingShot = false; S.shotFired = false;
  renderView();
}

// A golf ball: white with a soft shadow and a faint rim so it shows on light grass.
function drawWhiteBall(c, x, y, r) {
  c.fillStyle = "rgba(0,0,0,0.28)";
  c.beginPath(); c.ellipse(x + r * 0.35, y + r * 0.75, r * 1.05, r * 0.45, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#ffffff";
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  if (r >= 2) { c.strokeStyle = "rgba(60,70,60,0.45)"; c.lineWidth = 0.6; c.stroke(); }
}

// The green's grid (and its break) shows for putts and for chips and pitches onto the green:
// any shot from within CHIP_GRID yards of the pin, whatever the club.
const CHIP_GRID = 60;
// the striped aiming pole (drag it on the ground, slope arrow at its foot): putts, and
// chips and pitches from off the green within CHIP_GRID yards of the pin
function poleMode(club, ball) {
  if (isPutter(club)) return true;
  if (!ball || !S.hole || S.hole.terrainAt(ball[0], ball[1]) === GREEN) return false;
  return Math.hypot(S.hole.pin[0] - ball[0], S.hole.pin[1] - ball[1]) <= CHIP_GRID;
}
function gridWanted(club, ball) {
  if (!S.showGrid || !S.hole) return false;
  if (isPutter(club)) return true;
  return !!ball && Math.hypot(S.hole.pin[0] - ball[0], S.hole.pin[1] - ball[1]) <= CHIP_GRID;
}

function renderView() {
  const st = S.state, p = st.players[st.turn];
  const [bx, by] = p.ball;
  const putting = isPutter(S.club);
  S.cam = shotCamera(S.hole, bx, by, S.aimYaw, putting, VH);
  const vc = viewCam(S.cam), VW = SW * VS, VHH = VH * VS;
  const img = renderer.render(S.hole, vc);
  // the Links grid exaggerates the slopes about a reference height: the ball's on the green,
  // the pin's when chipping from off it (the ball may be well below or above the green)
  const onGreenNow = S.hole.terrainAt(bx, by) === GREEN;
  if (gridWanted(S.club, p.ball)) renderer.drawGreenGrid(img, S.hole, vc, S.gridStyle === "links" && putting && onGreenNow ? S.hole.heightAt(bx, by) : S.hole.heightAt(...S.hole.pin), S.gridStyle);
  vctx.putImageData(img, 0, 0);
  // every ball still in play, including your own when it's in view: white
  for (const q of st.players) {
    if (q.holed) continue;
    const g = S.hole.heightAt(...q.ball);
    const pr = vc.project(q.ball[0], q.ball[1], g + 0.025, VW);
    if (!pr || pr[0] < 0 || pr[0] >= VW || pr[1] < 0 || pr[1] >= VHH) continue;
    if (renderer.zbuf[(pr[1] | 0) * VW + (pr[0] | 0)] < pr[2] - 1) continue;
    drawWhiteBall(vctx, pr[0], pr[1], Math.max(1.4 * VS, 0.04 / pr[2] * vc.f));
  }
  S.view = viewCanvas;
  S.viewYaw = S.aimYaw;
}

const myTurn = () => {
  const st = S.state;
  return st && st.phase === "playing" && S.myPids.has(st.turn) && !busy() && !S.waitingShot && !S.shotFired;
};

// ------------------------------------------------------------ animation
function startAnim(m) {
  const st = S.state, p = st.players[m.pid];
  if (!S.view || S.turnKey === null || JSON.parse(S.turnKey)[1] !== m.pid) {
    S.turnKey = JSON.stringify([st.hole, p.id, p.ball, p.strokes]);
    setupTurn(p);
  }
  if (!S.myPids.has(m.pid)) {
    S.aimYaw = m.yaw;
    if (Math.abs(angDiff(S.aimYaw, S.viewYaw)) > 0.3) renderView();
  }
  if (S.fly) endFlyover();
  S.anim = { m, path: m.result.path, i: 0, pid: m.pid };
  if (m.club === DEVASTATOR) { if (!S.eventSounds || !playClip("devastate_brutal")) play("boom"); }   // the Devastator and the Double Devastator
  else play(!isPutter(m.club) ? "hit" : "tick");
  S.waitingShot = false;
}

function finishAnim() {
  const m = S.anim.m, r = m.result;
  S.anim = null;
  const name = S.state.players[m.pid].name;
  let text, lead = "";
  if (r.outcome === "holed") { play("cup"); text = `${name}: in the hole!  ${m.scoreMsg || ""}`; }
  else if (r.outcome === "water") { play("splash"); text = `${name}: ${m.leon ? "worm-burned it into the water" : "in the water"} - 1 stroke penalty`; }
  else if (r.outcome === "woods") { play("tree"); text = `${name}: lost in the woods - drop, 1 stroke penalty`; }
  else {
    // like Links' post-shot panel: in the air, then total
    const d = (y) => (y >= 20 ? `${Math.round(y)} yds` : `${Math.round(y * 3)} ft`);
    lead = LIE_PHRASE[r.lie] || m.lieName || "";
    text = isPutter(m.club) ? `${d(r.total)}` : m.leon ? `Worm burner, ${d(r.total)} along the ground` : `${d(r.carry)} in the air, ${d(r.total)} total`;
    if (r.hitTree) { lead = "Hit a tree! " + lead; play("tree"); }
    if (r.bounceOut) { lead = "Bounced out of the cup! " + lead; play("rattle"); }
    if (r.relief) lead = "Off the cart path: free drop. " + lead;
    text += m.toPin >= 20 ? `  \u00B7  ${Math.round(m.toPin)} yds to pin` : `  \u00B7  ${Math.round(m.toPin * 3)} ft to pin`;
    if (m.scoreMsg) text += "  \u00B7  " + m.scoreMsg;
    if (m.tapIn) play("cup");
  }
  const clips = shotClips(m);
  if (clips && S.eventSounds) playClip(clips);
  S.banner = [text, 2.4, true, lead];
  S.lastShotPid = m.pid;
}

// The clip(s) for how a shot turned out, one event per shot (the first that fits):
// an ace; the water, or out of bounds; a Leon Mode drive; a drive in the rough or the woods;
// a drive of 300 yds or more; over the green;
// a bad shot; a good shot; a putt left short; a missed putt.  A list: one is picked at random.
const CLIP_SETS = {
  ace: "left_shoulder", water: "punch_yo_mama", reckless: "reckless_driving", over: "GL",
  bad: ["pos", "loins", "oof", "hat_flew_off", "top_came_off"], good: ["attention_getter", "near"],
  long: "whip", leon: "tbone",
  short: "lack_of_respect", missed: "monkey_nuts",
};
function shotClips(m) {
  const k = shotEvent(m);
  return k ? CLIP_SETS[k] : null;
}
function shotEvent(m) {
  const r = m.result, h = S.hole;
  if (!h || !h.pin || !r || !r.path || !r.path.length) return null;
  const s0 = r.path[0], startLie = h.terrainAt(s0[0], s0[1]);
  const e = r.outcome === "ok" && r.end ? r.end : r.path[r.path.length - 1];
  const [px, py] = h.pin, before = Math.hypot(px - s0[0], py - s0[1]), after = Math.hypot(px - e[0], py - e[1]);
  const putt = isPutter(m.club), drive = !putt && startLie === TEE && h.par >= 4;
  if (r.outcome === "holed" && m.scoreMsg === "Hole in one!") return "ace";
  if (r.outcome === "water" || (r.outcome === "woods" && !drive)) return "water";
  if (drive && m.leon) return "leon";                                          // a Leon Mode drive
  if (drive && (r.outcome === "woods" || r.lie === ROUGH || r.lie === STRAW || r.lie === HEATHER)) return "reckless";
  if (drive && r.outcome === "ok" && r.total >= 300) return "long";             // a drive of 300 yds or more
  if (putt) {
    if (r.outcome === "holed") return before * 3 >= 20 ? "good" : null;       // a long one dropped
    const ux = (px - s0[0]) / (before || 1), uy = (py - s0[1]) / (before || 1);
    if ((e[0] - px) * ux + (e[1] - py) * uy < -0.15) return "short";          // never reached the hole
    return before * 3 <= 30 ? "missed" : null;                                // a long lag past the hole isn't a miss
  }
  if (overTheGreen(m)) return "over";
  if (r.outcome === "holed") return "good";                                   // holed from off the green
  if (!m.leon) {
    // bad: off a tree, into a bunker, the pine straw or the heather, further from the pin than
    // before, or a full-ish swing that went well under half as far as it should (a duff)
    const full = m.shape !== 2 && m.shape !== 3 && m.shape !== 5;
    const want = CLUBS[m.club][1] * tourBoost(m.club, h) * (m.power || 1) * trajCarry(m.traj || 0);
    if (r.hitTree || r.lie === SAND || r.lie === STRAW || r.lie === HEATHER || (before > 10 && after > before + 1) ||
        (full && (m.power || 0) >= 0.5 && r.total < 0.45 * Math.min(want, before))) return "bad";
  }
  // good: an approach or chip that finishes on the green close to the pin
  if (r.lie === GREEN && after <= Math.max(3, 0.07 * before) && before > 15) return "good";
  return null;
}

// Did the shot go over the green?  Played from off the green, it finishes off the green (or in
// the water or the woods) behind it: past the green's back edge on the line from the ball to the
// pin, and not far off to one side.
function overTheGreen(m) {
  const r = m.result, h = S.hole;
  if (!h || !h.pin || isPutter(m.club) || m.leon || r.outcome === "holed" || !r.path || !r.path.length) return false;
  const s0 = r.path[0], e = r.outcome === "ok" && r.end ? r.end : r.path[r.path.length - 1];   // water, woods: where it went in
  if (h.terrainAt(s0[0], s0[1]) === GREEN) return false;
  if (r.outcome === "ok" && (r.lie === GREEN || h.terrainAt(e[0], e[1]) === GREEN)) return false;
  const [px, py] = h.pin, dx = px - s0[0], dy = py - s0[1], L = Math.hypot(dx, dy);
  if (L < 5) return false;
  const ux = dx / L, uy = dy / L;
  // the green's back edge beyond the pin, along the line (the fringe counts as green here)
  let back = 0;
  for (let t = 0; t < 60; t += 0.5) {
    const c = h.terrainAt(px + ux * t, py + uy * t);
    if (c === GREEN || c === FRINGE) back = t; else if (t - back > 2) break;
  }
  const ex = e[0] - px, ey = e[1] - py;
  const along = ex * ux + ey * uy, side = Math.abs(ex * uy - ey * ux);
  return along > back + 1 && side < 20 + 0.3 * along && along < 80;
}
S.overTheGreen = overTheGreen; S.shotEvent = shotEvent;   // for the tests

// where the ball finished, for the message after a shot
const LIE_PHRASE = ["In the rough", "In the fairway", "On the green", "In a bunker", "In the water", "On the tee", "On the fringe", "In the pine straw", "On the cart path"];

// After your own shot, if you have a mulligan, hold the view where the ball stopped and
// ask before moving on to the next shot.
function maybeAskMulligan() {
  const pid = S.lastShotPid;
  S.lastShotPid = null;
  if (pid === null || pid === undefined || !S.myPids.has(pid)) return;
  if (S.pending.some(x => x.t === "shot")) return;          // someone else has already hit
  const ps = [...S.pending].reverse().find(x => x.t === "state");
  const st = ps ? ps.st : S.state;
  if (!st || st.phase === "lobby" || st.mulliganFor !== pid) return;   // a tap-in that ended the hole can still be replayed
  const q = st.players[pid];
  S.mullAsk = { pid, text: S.lastBanner, lead: S.lastLead || "", left: mulligansLeft(st.settings, q.mullHole, q.mulligans), sent: false };
}
function mullAskTake() {
  const a = S.mullAsk;
  if (!a || a.sent) return;
  a.sent = true;
  S.socket.emit("mulligan", { pid: a.pid }, (ok) => {
    // the states queued from the shot are about to be replaced by the mulligan's
    if (ok) { S.pending = S.pending.filter(x => x.t !== "state"); S.turnKey = null; }
    S.mullAsk = null;
  });
  setTimeout(() => { if (S.mullAsk === a) S.mullAsk = null; }, 5000);
}
// A mulligan can also be taken while the ball is still flying or rolling (U, or the button):
// the shot is cut short and the ball goes back.  Returns the player who may take it, or null.
function earlyMullPid() {
  if (S.mullAsk || !(S.anim || (S.banner && S.banner[2]))) return null;
  const pid = S.anim ? S.anim.m.pid : S.lastShotPid;
  if (pid === null || pid === undefined || !S.myPids.has(pid)) return null;
  if (S.pending.some(x => x.t === "shot")) return null;            // someone else has already hit
  const ps = [...S.pending].reverse().find(x => x.t === "state");
  const st = ps ? ps.st : S.state;
  return st && st.phase !== "lobby" && st.mulliganFor === pid ? pid : null;
}
function earlyMulligan() {
  const pid = earlyMullPid();
  if (pid === null || S.earlyMullSent) return false;
  S.earlyMullSent = true;
  S.socket.emit("mulligan", { pid }, (ok) => {
    S.earlyMullSent = false;
    if (!ok) return;
    // stop the shot where it is; the queued states from it are replaced by the mulligan's
    S.anim = null; S.banner = null; S.lastShotPid = null; S.mullAsk = null;
    S.pending = S.pending.filter(x => x.t !== "state");
    S.turnKey = null;
  });
  return true;
}
function drawEarlyMull() {
  const pid = earlyMullPid();
  if (pid === null) return;
  const ps = [...S.pending].reverse().find(x => x.t === "state"), st = ps ? ps.st : S.state, q = st.players[pid];
  const n = mulligansLeft(st.settings, q.mullHole, q.mulligans);
  const left = Number.isFinite(n) ? ` (${n})` : "";
  button(`Mulligan${left}${TOUCH ? "" : "  [U]"}`, SW / 2 - 70, SH - 54, 140, 20, earlyMulligan, !S.earlyMullSent, "gold");
}
function mullAskKeep() { if (S.mullAsk && !S.mullAsk.sent) S.mullAsk = null; }
function drawMullAsk() {
  const a = S.mullAsk;
  drawBanner(a.text, 150, undefined, a.lead);
  const w = 250, x = SW / 2 - w / 2, y = 186;
  rrect(x, y, w, 50, 4, "rgba(9,18,30,0.92)");
  text("Take a mulligan and hit it again?", SW / 2, y + 6, WHITE, FONT(10), "center");
  const left = a.left === Infinity ? "" : ` (${a.left} left)`;
  button(`Mulligan${left}${TOUCH ? "" : "  [U]"}`, x + 10, y + 22, 120, 20, mullAskTake, !a.sent, "gold");
  button(`Keep shot${TOUCH ? "" : "  [K]"}`, x + 140, y + 22, 100, 20, mullAskKeep, !a.sent, "dark");
}

const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// ------------------------------------------------------------ input
// Swing style.  "links": the Links 386 way - press and HOLD for the backswing, let go to
// set the power, then press once more at the snap line.  "three": tap three times.
S.swingStyle = localStorage.getItem("fw386-swing") === "three" ? "three" : "links";
S.showGuide = localStorage.getItem("fw386-guide") !== "0";
function setSwingStyle(v) {
  S.swingStyle = v === "three" ? "three" : "links"; localStorage.setItem("fw386-swing", S.swingStyle);
  if (S.swing.state !== "done") S.swing.reset();
  const sel = document.getElementById("swingstyle"); if (sel) sel.value = S.swingStyle;
}
// press (key down / pointer down) and release (key up / pointer up) for the hold swing
function swingPress() {
  if (S.swingStyle !== "links") { swingClick(); return; }
  if (S.swing.state === "idle" || S.swing.state === "down") swingClick();
}
function swingRelease() {
  if (S.swingStyle === "links" && S.swing.state === "back" && myTurn()) swingClick();
}
function swingClick() {
  if (!myTurn()) return;
  if (S.swing.state === "idle") { play("tick"); checkAimInView(); }
  else if (S.swing.state === "down") play("whoosh");
  S.swing.click();
}

function checkAimInView(force = false) {
  if (S.cam && (force || Math.abs(angDiff(S.aimYaw, S.viewYaw)) > 0.42)) renderView();
}

function sendAim() {
  S.aimMovedAt = performance.now();
  if (S.socket && S.state && S.state.turn !== null)
    S.socket.emit("aim", { pid: S.state.turn, yaw: S.aimYaw, club: S.club, dist: S.aimDist });
}

// ---- dragging the aiming pole around the green
// The renderer's depth buffer tells us how far away the ground is under any
// pixel, so a screen point turns straight into a spot on the course.
function groundAt(sx, sy) {
  if (!S.cam || sx < 0 || sx >= SW || sy < 0 || sy >= VH) return null;
  const z = depthAt(sx, sy);
  if (!(z < 1e8)) return null;
  const u = ((sx | 0) - SW / 2 + 0.5) / S.cam.f;
  return [S.cam.x + (S.cam.fx + S.cam.rx * u) * z, S.cam.y + (S.cam.fy + S.cam.ry * u) * z];
}
let lastAimSent = 0;
function placePole(sx, sy) {
  const g = groundAt(sx, sy);
  if (!g) return;
  const [bx, by] = S.state.players[S.state.turn].ball;
  const dist = Math.hypot(g[0] - bx, g[1] - by);
  if (dist < 0.4) return;
  S.aimYaw = Math.atan2(g[0] - bx, g[1] - by);
  S.aimDist = Math.min(dist, clubMax());
  const now = performance.now();
  if (now - lastAimSent > 90) { lastAimSent = now; sendAim(); }
}
const toLogical = (e) => {
  const r = canvas.getBoundingClientRect();
  return [(e.clientX - r.left) / r.width * SW, (e.clientY - r.top) / r.height * SH];
};
canvas.addEventListener("pointermove", (e) => {
  if (S.dragPole) { e.preventDefault(); placePole(...toLogical(e)); }
  else if (S.dragMap) { e.preventDefault(); aimFromMap(...toLogical(e), true); }
});
const endDrag = () => {
  if (S.dragPole) { S.dragPole = false; sendAim(); }
  if (S.dragMap) { S.dragMap = false; checkAimInView(); sendAim(); }
};
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

function changeClub(d) {
  if (!myTurn() || S.swing.state !== "idle") return;
  if (leonNow()) { S.notice = ["Leon Mode: it's the Ping Beryllium Copper 5 iron or nothing", 2.5]; return; }
  const wasPutt = isPutter(S.club);
  const has = !!S.state.players[S.state.turn].devastator;
  do { S.club = (S.club + d + CLUBS.length) % CLUBS.length; } while (S.club === DEVASTATOR && !has);
  if (!shapeOk(S.shape || 0)) S.shape = 0;       // a flop needs a wedge, a chip an iron
  if (S.traj === PUNCH && !punchOk(S.club)) S.traj = -1;   // woods can't punch: the low shot instead
  if (wasPutt !== (isPutter(S.club))) {
    const p = S.state.players[S.state.turn];
    S.aimDist = isPutter(S.club) ? ballInfo(p).d : null;
    renderView();
  }
  clampAim(); sendAim(); play("tick");
}

function nudgeAim(deg) {
  if (!myTurn() || S.swing.state !== "idle") return;
  S.aimYaw += deg * Math.PI / 180;
  checkAimInView(); sendAim();
}

// Rotate 15 degrees at a time (Links 2001): the view turns with you, so you
// can face a gap in the trees and then fine-tune the aim.
function rotateAim(deg) {
  if (!myTurn() || S.swing.state !== "idle") return;
  S.aimYaw += deg * Math.PI / 180;
  renderView(); sendAim(); play("tick");
}
function facePin() {
  if (!myTurn() || S.swing.state !== "idle") return;
  const p = S.state.players[S.state.turn], { bx, by, d } = ballInfo(p);
  S.aimYaw = Math.atan2(S.hole.pin[0] - bx, S.hole.pin[1] - by);
  S.aimDist = isPutter(S.club) ? d : null;
  renderView(); sendAim(); play("tick");
}

function nextHole() {
  const st = S.state;
  if (!st || busy()) return;
  if (st.phase === "hole_done") { S.socket.emit("next"); S.showCard = false; }
  else if (st.phase === "round_done") leaveGame();
}
function toLeaderboard() {
  const code = S.state && S.state.tournament && S.state.tournament.code;
  leaveGame();
  if (code) openTour(code);
}
function takeMulligan() {
  const st = S.state;
  if (!st || busy() || st.phase !== "playing" || st.mulliganFor === null || !S.myPids.has(st.mulliganFor)) return;
  S.socket.emit("mulligan", { pid: st.mulliganFor });
}

window.addEventListener("keyup", (e) => {
  if (S.mode !== "play") return;
  if (e.key === " " || e.key === "Spacebar") swingRelease();
});
window.addEventListener("pointerup", () => { if (S.mode === "play") swingRelease(); });
window.addEventListener("pointercancel", () => { if (S.mode === "play") swingRelease(); });   // iPad/iPhone gestures
// touch screens (iPad, phones): name the gauge, not keys, in the hints
// Key hints ([U], [K], [N], ...) are shown wherever there's a keyboard: any mouse or trackpad
// (a Surface or a touch-screen laptop counts), or as soon as a key is pressed (an iPad keyboard).
const FINE = matchMedia("(any-pointer: fine)").matches || !(matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 1);
let TOUCH = !FINE;
window.addEventListener("keydown", () => { TOUCH = false; }, { capture: true });
window.addEventListener("keydown", (e) => {
  if (S.mode !== "play") return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
  if (S.fly) { e.preventDefault(); endFlyover(); return; }   // any key skips the flyover
  const k = e.key;
  if ((k === "u" || k === "U") && earlyMulligan()) return;
  if (S.mullAsk) {
    if (k === "u" || k === "U") mullAskTake();
    else if (k === "k" || k === "K" || k === "Enter" || k === "Escape" || k === " " || k === "Spacebar") { e.preventDefault(); mullAskKeep(); }
    return;
  }
  if (k === "?" || k === "/") { e.preventDefault(); toggleKeys(); return; }
  if (k === "t" || k === "T") { e.preventDefault(); openChat(); return; }
  if (k === " " || k === "Spacebar") { e.preventDefault(); if (!e.repeat) swingPress(); }
  else if (k === "ArrowUp" || k === "ArrowDown") { e.preventDefault(); changeClub(k === "ArrowUp" ? -1 : 1); }
  else if (k === "ArrowLeft" || k === "ArrowRight") { e.preventDefault(); nudgeAim((k === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 0.15 : 0.6)); }
  else if (k === "m" || k === "M") toggleMap();
  else if (k === "q" || k === "Q") rotateAim(-15);
  else if (k === "e" || k === "E") rotateAim(15);
  else if (k === "f" || k === "F") facePin();
  else if (k === "u" || k === "U") takeMulligan();
  else if (k === "Tab") { e.preventDefault(); S.showCard = !S.showCard; }
  else if (k === "l" || k === "L") { toggleLine(); }
  else if (k === "d" || k === "D") {
    // Straight -> Draw -> Fade -> Hook -> Slice -> Chip -> Flop -> Straight (skipping any this club can't play)
    if (!isPutter(S.club)) {
      const ring = [0, -1, 1, -2, 4, 2, 5].filter(v => shapeOk(v)), i = ring.indexOf(S.shape || 0);
      setShape(ring[(i + 1) % ring.length]);
    }
  }
  else if (k === "h" || k === "H") { if (!isPutter(S.club) && !ownFlight()) setTraj(punchOk(S.club) ? { "0": 1, "1": -1, "-1": PUNCH, "-2": 0 }[String(S.traj || 0)] : { "0": 1, "1": -1, "-1": 0, "-2": 0 }[String(S.traj || 0)]); }
  else if (k === "g" || k === "G") toggleGrid();
  else if (k === "v" || k === "V") { if (myTurn()) renderView(); }
  else if (k === "Enter") nextHole();
  else if (k === "n" || k === "N") { if (S.state && S.state.phase === "hole_done") nextHole(); }
  else if (k === "Escape") { if (S.swing.state === "back" || S.swing.state === "down") S.swing.reset(); else if (S.showKeys) S.showKeys = false; else if (S.menuOpen) S.menuOpen = false; else if (S.showCard) S.showCard = false; else { S.menuOpen = true; S.kickMenu = false; } }
});

canvas.addEventListener("pointerdown", (e) => {
  unlockAudio();
  voice.resume();
  if (document.activeElement === $("cw-input")) closeChat();
  if (S.mode !== "play") return;
  e.preventDefault();
  if (S.fly) { endFlyover(); return; }   // a click or tap skips the flyover
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * SW, y = (e.clientY - r.top) / r.height * SH;
  for (const b of [...S.buttons].reverse()) if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) { b.fn(); return; }
  if (S.menuOpen) { S.menuOpen = false; return; }
  const st = S.state;
  if (st && st.phase === "playing" && st.turn !== null && gaugeHit(x, y)) { swingPress(); return; }
  if (!(myTurn() && S.swing.state === "idle" && S.cam)) return;
  const mr = mapRect();
  if (S.showMap && mr && x >= mr.x && x < mr.x + mr.w && y >= mr.y && y < mr.y + mr.h) {
    aimFromMap(x, y, true);
    S.dragMap = true;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* fine */ }
    play("tick");
    return;
  }
  else if (S.hud.some(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)) return;   // tapped a panel
  else if (poleMode(S.club, S.state.players[S.state.turn].ball) && groundAt(x, y)) {
    placePole(x, y);
    S.dragPole = true;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* fine */ }
    return;
  }
  else S.aimYaw = S.cam.screenToYaw(x, SW);
  sendAim(); play("tick");
});

// Click or drag on the top view: aim at that exact spot (Links 2001 style).
function aimFromMap(x, y, dragging = false) {
  const o = getOverhead(), mr = mapRect();
  const wx = o.x0 + (x - mr.x) / o.scale, wy = o.y0 + (o.h - (y - mr.y)) / o.scale;
  const [bx, by] = S.state.players[S.state.turn].ball;
  const dist = Math.hypot(wx - bx, wy - by);
  if (dist < 0.5) return;
  S.aimYaw = Math.atan2(wx - bx, wy - by);
  S.aimDist = Math.min(dist, clubMax());
  S.aimMovedAt = performance.now();
  if (!dragging) checkAimInView();
  const now = performance.now();
  if (now - lastAimSent > 90) { lastAimSent = now; sendAim(); }
}

// ------------------------------------------------------------ main loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

let voiceUiTimer = 0;
function update(dt) {
  if (S.notice) { S.notice[1] -= dt; if (S.notice[1] <= 0) S.notice = null; }
  if (S.mode === "lobby" && (voiceUiTimer -= dt) <= 0) { voiceUiTimer = 0.2; updateVoiceUi(); }
  if (S.mode !== "play") return;
  processMessages();
  if (S.anim) {
    S.anim.i += dt * 50 * (!isPutter(S.anim.m.club) ? 1 : 0.8);
    if (S.anim.i >= S.anim.path.length - 1) finishAnim();
  }
  if (S.fly) updateFlyover(dt);
  if (S.banner && !S.fly) { S.lastBanner = S.banner[0]; S.lastLead = S.banner[3] || ""; S.banner[1] -= dt; if (S.banner[1] <= 0) { S.banner = null; maybeAskMulligan(); } }
  if (S.mullAsk && !S.mullAsk.sent && S.pending.some(x => x.t === "shot")) S.mullAsk = null;
  if (S.devBanner && !S.banner) { S.devBanner[1] -= dt; if (S.devBanner[1] <= 0) S.devBanner = null; }
  if (S.mapTimer > 0) { S.mapTimer -= dt; if (S.mapTimer <= 0) S.showMap = false; }
  const prev = S.swing.state;
  S.swing.update(dt, meterSpeed(S.club));
  if (S.swing.state === "done" && !S.shotFired && S.state && S.myPids.has(S.state.turn)) {
    if (prev === "down" && S.swing.acc === Swing.MIN) play("whoosh");
    fireShot();
  }
}

// Links 386 shot types: Draw starts right of the aim line and curves back left, Fade the
// opposite, Chip is a short low running shot (about 20 yards with a lob wedge, 50 with a
// long iron at full power).  Picked per shot (D cycles them); every turn starts on Straight.
// Hook and Slice are the big curves (a hook bends hard left and runs, a slice peels away right and
// comes up short), and the Flop is a wedge laid wide open: it pops straight up and stops dead.
const SHAPES = [[-2, "Hook"], [-1, "Draw"], [0, "Straight"], [1, "Fade"], [4, "Slice"], [2, "Chip"], [5, "Flop"]];
const FLOP_REACH = (club) => ({ 11: 57, 12: 40, 13: 27 })[club] || 27;   // full-flop carry, yd
const shapeOk = (v, club = S.club) => v === 2 ? club >= 4 : v === 5 ? club >= 11 && club <= 13 : true;
const ownFlight = (club = S.club) => (S.shape === 2 && club >= 4) || (S.shape === 5 && shapeOk(5, club));
const CHIP_REACH = (club) => Math.max(8, Math.min(25, 10 + (13 - club) * 1.3));   // full-chip carry, yd
// the farthest the selected club can go: the aiming pole is never placed beyond it
// the current player's Devastator level: 0, 1, or 2 for the Double Devastator
const devLevel = () => (S.state && S.state.turn !== null && S.state.players[S.state.turn] ? S.state.players[S.state.turn].devastator || 0 : 0);
// a club's full carry, with the Double Devastator's extra power
const trajOn = (club = S.club) => !isPutter(club) && !ownFlight(club) ? (S.traj || 0) : 0;
const carryOf = (club) => Math.round(CLUBS[club][1] * devBoost(club, devLevel()) * tourBoost(club, S.hole) * trajCarry(trajOn(club)));
function clubMax(club = S.club, shape = S.shape) {
  if (isPutter(club)) return putterReach(club, S.hole);
  return shape === 2 && club >= 4 ? CHIP_REACH(club) : shape === 5 && shapeOk(5, club) ? FLOP_REACH(club) : carryOf(club);
}
function clampAim() { if (S.aimDist != null) S.aimDist = Math.min(S.aimDist, clubMax()); }
function setShape(v) { if (myTurn() && S.swing.state === "idle") { S.shape = shapeOk(v) ? v : 0; clampAim(); sendAim(); play("tick"); } }
const shotShape = () => isPutter(S.club) || !shapeOk(S.shape || 0) ? 0 : (S.shape || 0);
// The ball's flight for each shape, from behind a right-handed golfer (up the icon is toward the
// target): [how far it starts off the aim line, where it finishes], as a share of the icon's width.
// A draw starts right and curves back left, a hook starts right and bends hard left; a fade and a
// slice the same the other way.
const SHAPE_BEND = { [-2]: [0.5, -0.5], [-1]: [0.34, -0.16], 0: [0, 0], 1: [-0.34, 0.16], 4: [-0.5, 0.5] };
function drawShapeIcon(v, x, y, w, h, color, lw = 1.3) {
  const [mid, end] = Array.isArray(v) ? v : SHAPE_BEND[v], cx = x + w / 2, x0 = cx, y0 = y + h - 1.5;
  const x2 = cx + end * w, y2 = y + 2, y1 = y + h * 0.5;
  // a quadratic curve whose middle passes through cx + mid * w
  const qx = 2 * (cx + mid * w) - (x0 + x2) / 2;
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = lw; ctx.lineCap = "round";
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(x0, y0);
  const flat = v === 0 || (Array.isArray(v) && !v[0] && !v[1]);
  if (flat) ctx.lineTo(x2, y2); else ctx.quadraticCurveTo(qx, y1, x2, y2);
  ctx.stroke();
  // the arrowhead, along the curve's direction at its end
  const ax = flat ? 0 : x2 - qx, ay = flat ? -1 : y2 - y1, al = Math.hypot(ax, ay) || 1, ux = ax / al, uy = ay / al;
  ctx.beginPath(); ctx.moveTo(x2 + ux * 1.2, y2 + uy * 1.2);
  ctx.lineTo(x2 - ux * 4 - uy * 2.6, y2 - uy * 4 + ux * 2.6); ctx.lineTo(x2 - ux * 4 + uy * 2.6, y2 - uy * 4 - ux * 2.6); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(x0, y0, 1.4, 0, 7); ctx.fill();   // the ball
}
// The lie's pull or push, as an arrow from the ball bending the way it will go, in three steps of
// severity so it reads at a glance: mild (under 6 yds) a gentle gold curve, moderate (6-14 yds)
// an orange bend, severe (15 yds and more) a hard red hook or slice with a thicker line.
const CURL_LEVELS = [[6, 0.42, null, 1.3], [15, 0.72, "#FF9A3C", 1.7], [Infinity, 1.0, "#FF5A4E", 2.2]];
function drawCurlIcon(dir, yds, x, y, w, h) {
  const [, k, col, lw] = CURL_LEVELS.find(([lim]) => yds < lim);
  drawShapeIcon([0.14 * dir * k, 0.55 * dir * k], x, y, w, h, col || GOLD, lw);   // (GOLD is defined further down)
}
function drawShapeButtons() {
  if (!myTurn() || isPutter(S.club) || leonNow()) return;
  const idle = S.swing.state === "idle";
  // the column grows upward from the bottom row, level with Low / To pin
  const list = SHAPES.filter(([v]) => shapeOk(v));
  list.forEach(([v, label], i) => {
    const y = 318 + (i - (list.length - 4)) * 22, on = (S.shape || 0) === v, en = idle || on;
    const icon = SHAPE_BEND[v] !== undefined;
    button(label, SW - 216, y, 56, 18, () => setShape(v), en, on ? "gold" : "dark", icon ? 5 : 0);
    if (icon) drawShapeIcon(v, SW - 216 + 3, y + 2, 12, 14, !en ? "#7b8798" : on ? INK : WHITE);
  });
  // trajectory: high / normal / low (not for chips or flops)
  if (ownFlight()) return;
  const tl = [[1, "High"], [0, "Normal"], [-1, "Low"]];
  if (punchOk(S.club)) tl.unshift([PUNCH, "Punch"]);   // irons and wedges: a low knockdown under the wind and the branches
  tl.forEach(([v, label], i) =>
    button(label, SW - 276, 318 + (i - (tl.length - 3)) * 22, 56, 18, () => setTraj(v), idle || (S.traj || 0) === v, (S.traj || 0) === v ? "gold" : "dark"));
}
// one tap points the shot straight at the flag (same as F)
function drawPinButton() {
  if (!myTurn()) return;
  button("To pin", SW - 276, 318 + 3 * 22, 56, 18, facePin, S.swing.state === "idle", "dark");
}
function setTraj(v) { if (myTurn() && S.swing.state === "idle") { S.traj = v; clampAim(); sendAim(); play("tick"); } }
function fireShot() {
  // send the raw snap-line miss; the server applies difficulty and overswing
  S.socket.emit("shot", { pid: S.state.turn, club: S.club, yaw: S.aimYaw, power: S.swing.power / 100, accuracy: S.swing.acc,
                          shape: shotShape(), traj: trajOn() });
  S.waitingShot = true; S.shotFired = true;
}

// ------------------------------------------------------------ drawing: Broadcast + Links 2001 HUD
// Everything is drawn in a 640x480 logical space (the canvas is 2x for sharp text).
const GOLD = "#F2C14E", INK = "#0E1B2C", SUB = "#c9d4e3";
const PANEL = "rgba(9,18,30,0.86)", PANEL2 = "rgba(14,27,44,0.78)";
const NUMF = (px, w = 700) => `${w} ${px}px "Space Grotesk", Verdana, sans-serif`;

function text(s, x, y, color = WHITE, font = FONT(10), align = "left") {
  ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "top"; ctx.fillText(s, x, y);
}
function textW(s, font) { ctx.font = font; return ctx.measureText(s).width; }
function shadowText(s, x, y, color, font, align = "center") { text(s, x + 1.5, y + 1.5, "#000", font, align); text(s, x, y, color, font, align); }
function rrect(x, y, w, h, r, fill) {
  ctx.fillStyle = fill; ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  ctx.fill();
}
function hit(x, y, w, h, fn) { S.buttons.push({ x, y, w, h, fn }); }
function hud(x, y, w, h) { S.hud.push({ x, y, w, h }); }
// flat broadcast button; kind: "dark" | "gold" | "green"
function button(label, x, y, w, h, fn, enabled = true, kind = "dark", dx = 0) {
  const bg = !enabled ? "rgba(9,18,30,0.5)" : kind === "gold" ? GOLD : kind === "green" ? "#8be08b" : PANEL;
  rrect(x, y, w, h, 3, bg);
  text(label, x + w / 2 + dx, y + (h - 9) / 2, !enabled ? "#7b8798" : kind === "dark" ? WHITE : INK, FONT(8.5), "center");
  if (enabled) hit(x, y, w, h, fn);
  hud(x, y, w, h);
}
function roundButton(label, cx, cy, r, fn, enabled, kind = "gold") {
  ctx.fillStyle = !enabled ? "rgba(255,255,255,0.25)" : kind === "gold" ? GOLD : "rgba(255,255,255,0.92)";
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
  text(label, cx, cy - 6.5, INK, FONT(12), "center");
  if (enabled) hit(cx - r, cy - r, 2 * r, 2 * r, fn);
}
const scoreStr = (d) => d === 0 ? "E" : d > 0 ? `+${d}` : `${d}`;
const ordinal = (n) => n + (["th", "st", "nd", "rd"][((n % 100) - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");
function relScore(st, p) {
  return p.scores.reduce((a, b) => a + b, 0) - st.pars.slice(0, p.scores.length).reduce((a, b) => a + b, 0);
}

// Rain falling across the view: thin slanted streaks, blown with the wind, moving every frame
function drawRain() {
  const t = performance.now() / 1000, wind = (S.state && S.state.wind) || [0, 0];
  const slant = Math.max(-0.5, Math.min(0.5, (wind[0] * Math.cos(S.viewYaw || 0) - wind[1] * Math.sin(S.viewYaw || 0)) * 0.04)) + 0.12;
  ctx.save();
  ctx.fillStyle = "rgba(70,78,90,0.10)"; ctx.fillRect(0, 0, SW, VH);   // the gloom
  ctx.strokeStyle = "rgba(210,220,232,0.35)"; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 160; i++) {
    const a = Math.sin(i * 12.9898) * 43758.5453, b = Math.sin(i * 78.233) * 12543.123;
    const fx = a - Math.floor(a), fy = b - Math.floor(b), sp = 0.9 + 0.6 * fx, len = 9 + 9 * fy;
    const y = ((fy * VH + t * 520 * sp) % (VH + 40)) - 20;
    const x = ((fx * SW + y * slant) % SW + SW) % SW;
    ctx.moveTo(x, y); ctx.lineTo(x + len * slant, y + len);
  }
  ctx.stroke();
  ctx.restore();
}

function draw() {
  S.buttons = [];
  S.hud = [];
  ctx.imageSmoothingEnabled = false;
  if (S.mode !== "play") {
    if (S.menuBg) ctx.drawImage(S.menuBg, 0, 0, SW, SH);
    else { ctx.fillStyle = "#285028"; ctx.fillRect(0, 0, SW, SH); }
    ctx.fillStyle = "rgba(4,10,20,0.35)"; ctx.fillRect(0, 0, SW, SH);
    return;
  }
  const st = S.state;
  if (S.fly && drawFlyover()) return;
  if (S.view) ctx.drawImage(S.view, 0, 0, SW, VH);
  else { ctx.fillStyle = "#285028"; ctx.fillRect(0, 0, SW, SH); }
  if (S.view && S.hole && S.hole.wet) drawRain();
  if (st && S.hole && S.cam) {
    drawAimMarker();
    drawPuttLine();
    if (S.anim) drawBallFlight();
  }
  if (st && S.hole) {
    drawHoleCard();
    if (S.showMap) drawMap();
    if (st.turn !== null && st.phase === "playing") {
      drawContourLegend();
      drawInfoStack();
      drawGauge();
      drawShapeButtons(); drawPinButton();
    }
  }
  drawChatAndVoice();
  drawBottomButtons();
  if (S.mullAsk) drawMullAsk();
  else if (S.banner) drawBanner(S.banner[0], 150, undefined, S.banner[3] || "");
  else if (S.devBanner) drawBanner(S.devBanner[0], 150, "rgba(150,20,10,0.9)");
  drawEarlyMull();
  if (st && !busy() && (S.showCard || st.phase === "hole_done" || st.phase === "round_done")) drawScorecard();
  if (S.menuOpen) drawMenu();
  if (S.showKeys) drawKeys();
  // the chat window and typing box are page elements on top of the canvas: step aside for the menu
  const under = S.menuOpen ? "hidden" : "";
  if (chatWin.el.style.visibility !== under) { chatWin.el.style.visibility = under; chatLine.style.visibility = under; }
  if (S.notice) drawBanner(S.notice[0], 300, "rgba(120,10,10,0.85)");
  if (!st) { rrect(SW / 2 - 90, SH / 2 - 14, 180, 28, 4, PANEL); text("Loading the course...", SW / 2, SH / 2 - 6, WHITE, FONT(11), "center"); }
}

// lead: an optional first part drawn in gold (after a shot: where the ball ended up)
function drawBanner(s, y, bg = "rgba(9,18,30,0.9)", lead = "") {
  let f = 13;
  const sep = lead ? "  \u00B7  " : "";
  const width = () => textW(lead, FONT(f)) + textW(sep + s, FONT(f));
  while (f > 9 && width() + 28 > SW - 20) f -= 0.5;        // long messages shrink to fit the screen
  const w = Math.min(SW - 20, width() + 28), x0 = SW / 2 - w / 2;
  rrect(x0, y - 7, w, 28, 3, bg);
  ctx.fillStyle = GOLD; ctx.fillRect(x0, y + 19, w, 2);
  if (!lead) { text(s, SW / 2, y + (13 - f) / 2, WHITE, FONT(f), "center"); return; }
  const lx = SW / 2 - width() / 2;
  text(lead, lx, y + (13 - f) / 2, GOLD, FONT(f));
  text(sep + s, lx + textW(lead, FONT(f)), y + (13 - f) / 2, WHITE, FONT(f));
}

// ---- top left: hole tag, current player, the field
function drawHoleCard() {
  const st = S.state, h = S.hole, x = 10, y = 10, w = 214;
  // gold hole badge + navy title block
  ctx.fillStyle = GOLD; ctx.fillRect(x, y, 34, 40);
  text("HOLE", x + 17, y + 5, INK, NUMF(6.5), "center");
  text(String(h.number), x + 17, y + 14, INK, NUMF(19), "center");
  ctx.fillStyle = "rgba(14,27,44,0.9)"; ctx.fillRect(x + 34, y, w - 34, 40);
  text(h.name || `Hole ${h.number}`, x + 44, y + 7, WHITE, FONT(11.5));
  let sub = `Par ${h.par} · ${h.yardage} yds · ${st.courseName}`;
  while (textW(sub, FONT(8, false)) > w - 52 && sub.length > 10) sub = sub.slice(0, -2);
  text(sub, x + 44, y + 24, SUB, FONT(8, false));
  let yy = y + 40;
  const cur = st.turn !== null ? st.players[st.turn] : null;
  if (cur) {
    ctx.fillStyle = "rgba(255,255,255,0.95)"; ctx.fillRect(x, yy, w, 22);
    ctx.fillStyle = PCOL[cur.id % 8]; ctx.beginPath(); ctx.arc(x + 10, yy + 11, 4.5, 0, 7); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.stroke();
    text(cur.name, x + 19, yy + 5.5, INK, FONT(10));
    const nw = textW(cur.name, FONT(10));
    text((DIFF[cur.difficulty] || DIFF.normal).label, x + 23 + nw, yy + 8, "#6b7a90", FONT(7, false));
    const { d } = ballInfo(cur);
    const shot = `${ordinal(cur.strokes + 1)} shot · ${d >= 20 ? Math.round(d) + " yds" : Math.round(d * 3) + " ft"}`;
    text(shot, x + w - 34, yy + 7.5, "#44536a", FONT(7.5, false), "right");
    const sc = relScore(st, cur);
    ctx.fillStyle = INK; ctx.fillRect(x + w - 28, yy + 3, 24, 16);
    text(scoreStr(sc), x + w - 16, yy + 5, sc < 0 ? "#ff8a7a" : WHITE, NUMF(10), "center");
    yy += 22;
  }
  const others = st.players.filter(p => !cur || p.id !== cur.id);
  if (others.length) {
    ctx.fillStyle = PANEL2; ctx.fillRect(x, yy, w, others.length * 13 + 6);
    others.forEach((p, i) => {
      const ry = yy + 4 + i * 13;
      text(p.name + (p.connected ? "" : " (away)"), x + 10, ry, p.connected ? SUB : "#7b8798", FONT(8, false));
      const state = p.holed ? (p.pickedUp ? "picked up" : `in · ${p.strokes}`) :
        st.phase === "playing" ? `${ordinal(p.strokes + 1)} shot` : "";
      text(`${scoreStr(relScore(st, p))}${state ? " · " + state : ""}`, x + w - 8, ry, WHITE, FONT(8), "right");
    });
    yy += others.length * 13 + 6;
  }
  const match = matchNow(st);
  if (match) {   // the match so far, under the players
    let m = match.kind === "robin" ? match.status : `Match: ${match.status}`;
    while (textW(m, FONT(7.5)) > w - 16 && m.length > 10) m = m.slice(0, -2);
    ctx.fillStyle = "rgba(242,193,78,0.92)"; ctx.fillRect(x, yy, w, 15);
    text(m, x + w / 2, yy + 3.5, INK, FONT(7.5), "center");
    yy += 15;
  }
  if (cur && cur.devastator) {
    ctx.fillStyle = "rgba(200,30,20,0.9)"; ctx.fillRect(x, yy, w, 15);
    text(cur.devastator === 2 ? "★★ DOUBLE DEVASTATOR UNLOCKED (+15% POWER)" : "★ DEVASTATOR UNLOCKED THIS HOLE", x + w / 2, yy + 3.5, WHITE, FONT(7.5), "center");
    yy += 15;
  }
  hud(x, y, w, yy - y);
  S.cardBottom = yy;
  // keyboard players: a small button under the card opens the list of keys (also ?)
  if (!TOUCH) button("Keys  [?]", x, yy + 4, 64, 15, toggleKeys, true, S.showKeys ? "gold" : "dark");
}

// ---- the keyboard shortcuts, on screen (? or the Keys button)
function toggleKeys() { S.showKeys = !S.showKeys; if (S.showKeys) S.menuOpen = false; play("tick"); }
const KEYS = [
  ["Swing", "Hold Space, let go for power, press at the snap line"],
  ["Aim", "Click the view or the map; \u2190 / \u2192 nudge (Shift: fine)"],
  ["Rotate 15\u00B0 left / right", "Q / E"],
  ["Aim at the pin", "F"],
  ["Change club", "\u2191 / \u2193"],
  ["Shot shape", "D: Draw, Fade, Hook, Slice, Chip, Flop"],
  ["High / Normal / Low", "H"],
  ["Mulligan", "U"],
  ["Keep shot", "K  (or Enter)"],
  ["Next hole (host)", "N  (or Enter)"],
  ["Hole map", "M"],
  ["Green grid", "G"],
  ["Putting line (Wuss)", "L"],
  ["Redraw the view", "V"],
  ["Scorecard", "Tab"],
  ["Chat", "T, type, Enter"],
  ["Menu", "Esc"],
  ["Show / hide this list", "?"],
];
function drawKeys() {
  const w = 380, rowH = 15, h = 44 + KEYS.length * rowH + 30, x = (SW - w) / 2, y = Math.max(8, (SH - h) / 2 - 10);
  rrect(x, y, w, h, 4, "rgba(9,18,30,0.95)");
  ctx.fillStyle = GOLD; ctx.fillRect(x, y, w, 3);
  text("KEYBOARD SHORTCUTS", x + 12, y + 12, GOLD, FONT(8));
  hud(x, y, w, h);
  KEYS.forEach(([what, key], i) => {
    const ry = y + 32 + i * rowH;
    if (i % 2 === 0) { ctx.fillStyle = "rgba(255,255,255,0.04)"; ctx.fillRect(x + 8, ry - 3, w - 16, rowH); }
    text(what, x + 14, ry, SUB, FONT(8, false));
    if (i === 0 && S.swingStyle !== "links") key = "Space three times: start, power, snap line";
    text(key, x + 150, ry, WHITE, FONT(8));
  });
  button("Close  [?]", x + w / 2 - 45, y + h - 26, 90, 18, toggleKeys, true, "gold");
}

// ---- top right: hole map (click it to aim)
// On an approach (the ball within APPROACH yds of the pin) the map closes in on the ball and the
// green: a box round both, at the map's shape, at least 70 yds tall.  The view stays put while a
// shot is in the air, and changes when the next player's turn comes.
const APPROACH = 260;
function mapView() {
  const st = S.state, h = S.hole;
  if (!st || st.turn === null || !h) return null;
  const [bx, by] = st.players[st.turn].ball, [px, py] = h.pin;
  if (Math.hypot(px - bx, py - by) > APPROACH) return null;
  const [mw, mh] = S.bigMap ? [200, 264] : [72, 156], ratio = mw / mh, m = 14;
  let x0 = Math.min(bx, px) - m, x1 = Math.max(bx, px) + m, y0 = Math.min(by, py) - m, y1 = Math.max(by, py) + m + 8;
  let vh = Math.max(70, y1 - y0, (x1 - x0) / ratio), vw = vh * ratio;
  if (vh >= h.L * 0.9) return null;   // close to the whole hole anyway
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  x0 = cx - vw / 2; y0 = cy - vh / 2;
  y0 = Math.max(0, Math.min(y0, h.L - vh));                       // keep it on the hole where it fits
  if (vw <= h.W) x0 = Math.max(0, Math.min(x0, h.W - vw));
  const r = (v) => Math.round(v);
  return { x0: r(x0), y0: r(y0), x1: r(x0) + r(vw), y1: r(y0) + r(vh) };
}
function getOverhead() {
  if (S.overhead && S.anim) return S.overhead;   // no jumping about mid-flight
  const v = mapView(), pin = S.hole.pin, key = (S.bigMap ? "big" : "small") + (v ? `|${v.x0},${v.y0},${v.x1},${v.y1}|${pin}` : "");
  if (!S.overhead || S.overhead.key !== key) {   // the approach close-up also shows the green's break
    S.overhead = S.bigMap ? renderOverhead(S.hole, 200, 264, v, v && pin) : renderOverhead(S.hole, 72, 156, v, v && pin);
    S.overhead.key = key;
  }
  return S.overhead;
}
function mapRect() {
  if (!S.hole) return null;
  const o = getOverhead();
  return { x: SW - o.canvas.width - 16, y: 26, w: o.canvas.width, h: o.canvas.height };
}
function drawMap() {
  const o = getOverhead(), r = mapRect();
  const pw = Math.max(r.w + 12, 86);
  ctx.fillStyle = "rgba(14,27,44,0.9)"; ctx.fillRect(r.x + r.w + 6 - pw, 10, pw, r.h + 22);
  text("HOLE MAP", r.x + r.w + 6 - pw + 6, 14, GOLD, FONT(6.5));
  hud(r.x + r.w + 6 - pw, 10, pw, r.h + 22);
  // enlarge / shrink
  const bxp = r.x + r.w - 12, byp = 11;
  rrect(bxp, byp, 16, 12, 2, "rgba(255,255,255,0.14)");
  text(S.bigMap ? "\u2013" : "\u2922", bxp + 8, byp + 1.5, WHITE, FONT(8), "center");
  hit(bxp - 2, byp - 1, 20, 14, toggleBigMap);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(o.canvas, r.x, r.y);
  ctx.imageSmoothingEnabled = false;
  const P = (x, y) => { const [a, b] = o.toPx(x, y); return [a + r.x, b + r.y]; };
  const st = S.state;
  ctx.save();
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();   // keep lines and markers on the map
  const [fx, fy] = P(...S.hole.pin);
  ctx.fillStyle = WHITE; ctx.fillRect(fx, fy - 8, 1, 8);
  ctx.fillStyle = GOLD; ctx.fillRect(fx + 1, fy - 8, 4, 3);
  if (st.turn !== null && !S.anim) {
    const [bx, by] = st.players[st.turn].ball;
    const mine = S.myPids.has(st.turn);
    const club = mine ? S.club : (S.remoteClub ?? S.club);
    const picked = mine ? S.aimDist : S.remoteAimDist;
    const d2 = Math.hypot(S.hole.pin[0] - bx, S.hole.pin[1] - by);
    const base = picked ?? (isPutter(club) ? d2 : Math.min(d2, carryOf(club)));
    const reach = Math.min(base, mine ? clubMax(club) : isPutter(club) ? putterReach(club, S.hole) : carryOf(club));
    const yaw = mine ? S.aimYaw : (S.remoteAim ?? S.aimYaw);
    const [mx, my] = P(bx + Math.sin(yaw) * reach, by + Math.cos(yaw) * reach);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 1; ctx.setLineDash([3, 2]);
    ctx.beginPath(); ctx.moveTo(...P(bx, by)); ctx.lineTo(mx, my); ctx.stroke();
    ctx.setLineDash([]);
    // the aiming marker: a tiny striped pole where you're aimed
    const ph = S.bigMap ? 14 : 10;
    ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.beginPath(); ctx.ellipse(mx, my, 3, 1.4, 0, 0, 7); ctx.fill();
    for (let k = 0; k < 5; k++) { ctx.fillStyle = k % 2 ? "#ffffff" : "#e02828"; ctx.fillRect(mx - 1, my - ph + ph * k / 5, 2, ph / 5 + 0.3); }
  }
  for (const q of st.players) {
    if (q.holed) continue;
    const [x, y] = P(...q.ball);
    ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(x, y, 2.8, 0, 7); ctx.fill();
    ctx.fillStyle = PCOL[q.id % 8]; ctx.beginPath(); ctx.arc(x, y, 1.9, 0, 7); ctx.fill();
  }
  if (S.anim) {
    const path = S.anim.path, n = Math.min(Math.floor(S.anim.i), path.length - 1);
    ctx.strokeStyle = S.anim.m.club === DEVASTATOR ? "#ff6a00" : PCOL[S.anim.pid % 8]; ctx.beginPath();
    for (let k = 0; k <= n; k += 3) { const [x, y] = P(path[k][0], path[k][1]); k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.restore();
}

// ---- bottom left: elevation profile, wind, lie (Links 2001 style)
function windWords(st, aim) {
  if (!st.windMph) return "Calm";
  const a = Math.atan2(st.wind[0], st.wind[1]) - aim;
  const along = Math.cos(a), cross = Math.sin(a), parts = [];
  if (Math.abs(cross) > 0.38) parts.push(cross > 0 ? "Left to right" : "Right to left");
  if (along > 0.38) parts.push("helping");
  else if (along < -0.38) parts.push("into you");
  const s = parts.join(", ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function drawInfoStack() {
  const st = S.state, p = st.players[st.turn], h = S.hole;
  const mine = S.myPids.has(st.turn);
  const club = mine ? S.club : (S.remoteClub ?? S.club);
  const aim = mine ? S.aimYaw : (S.remoteAim ?? S.aimYaw);
  const { bx, by, d, lie, dh } = ballInfo(p);
  const putting = isPutter(club);
  const x = 10, w = 152;
  const yLie = SH - 10 - 26, yWind = yLie - 5 - 26, yProf = yWind - 5 - 50;

  // elevation profile: side view from the ball to the flag
  ctx.fillStyle = PANEL; ctx.fillRect(x, yProf, w, 50);
  ctx.fillStyle = GOLD; ctx.fillRect(x, yProf, 2.5, 50);
  hud(x, yProf, w, 50);
  const [px, py] = h.pin, N = 24, hs = [];
  for (let i = 0; i <= N; i++) hs.push(h.heightAt(bx + (px - bx) * i / N, by + (py - by) * i / N));
  const h0 = hs[0], span = Math.max(0.6, ...hs.map(v => Math.abs(v - h0)));
  const gx = x + 9, gy = yProf + 8, gw = 64, gh = 34, base = gy + gh * 0.62;
  const Y = (v) => base - (v - h0) / span * gh * 0.55;
  ctx.fillStyle = "#4f9a3e"; ctx.beginPath(); ctx.moveTo(gx, gy + gh);
  hs.forEach((v, i) => ctx.lineTo(gx + gw * i / N, Y(v)));
  ctx.lineTo(gx + gw, gy + gh); ctx.fill();
  ctx.strokeStyle = "#9be07a"; ctx.lineWidth = 1; ctx.beginPath();
  hs.forEach((v, i) => i ? ctx.lineTo(gx + gw * i / N, Y(v)) : ctx.moveTo(gx, Y(v)));
  ctx.stroke();
  ctx.fillStyle = WHITE; ctx.beginPath(); ctx.arc(gx + 2, Y(hs[0]) - 2, 2.2, 0, 7); ctx.fill();
  const fyB = Y(hs[N]);
  ctx.fillStyle = WHITE; ctx.fillRect(gx + gw - 3, fyB - 16, 1, 16);
  ctx.fillStyle = GOLD; ctx.fillRect(gx + gw - 2, fyB - 16, 6, 4);
  const fmtRise = (yd) => {
    const big = Math.abs(yd) >= 1, v = Math.round(yd * (big ? 3 : 36)), unit = big ? " ft" : '"';
    return v === 0 ? `0${unit}` : `${v > 0 ? "+" : "\u2212"}${Math.abs(v)}${unit}`;
  };
  if (putting) {
    // split the putt into thirds, each with its own rise or fall (like Links)
    for (const k of [N / 3, 2 * N / 3]) {
      const i = Math.round(k), sx = gx + gw * i / N;
      ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.fillRect(sx, Y(hs[i]) - 3, 1, 6);
      text(fmtRise(hs[i] - h0), sx, gy - 6, SUB, FONT(6.5, false), "center");
    }
  }
  const tx = gx + gw + 10;
  text(fmtRise(dh), tx, yProf + 6, GOLD, NUMF(13));
  text(d >= 20 ? `${Math.round(d)} yds` : `${Math.round(d * 3)} ft`, tx, yProf + 21, WHITE, NUMF(11));
  if (!putting && d >= 20 && Math.abs(dh) > 0.5) text(`plays ${Math.round(d + dh)}`, tx, yProf + 36, SUB, FONT(7, false));

  // wind
  rrect(x, yWind, w, 26, 13, PANEL);
  hud(x, yWind, w, 26);
  const wx = x + 13, wy = yWind + 13;
  ctx.fillStyle = "#24572a"; ctx.beginPath(); ctx.arc(wx, wy, 10, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = 1; ctx.stroke();
  if (st.windMph) {
    const a = Math.atan2(st.wind[0], st.wind[1]) - aim;
    const ex = wx + Math.sin(a) * 7.5, ey = wy - Math.cos(a) * 7.5, sx = wx - Math.sin(a) * 7.5, sy = wy + Math.cos(a) * 7.5;
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.fillStyle = GOLD; ctx.beginPath(); ctx.moveTo(ex, ey);
    ctx.lineTo(ex + Math.sin(a + 2.5) * 5, ey - Math.cos(a + 2.5) * 5);
    ctx.lineTo(ex + Math.sin(a - 2.5) * 5, ey - Math.cos(a - 2.5) * 5); ctx.fill();
  }
  text(st.windMph ? `${st.windMph} mph` : "No wind", x + 28, yWind + 4, WHITE, FONT(9.5));
  text(windWords(st, aim), x + 28, yWind + 15, SUB, FONT(7, false));

  // lie
  let effect;
  const gs = GREEN_SPEEDS[cleanSettings(st.settings).greens], cnd = st.cond;
  const stimpNow = cnd ? cnd.stimp : gs.stimp;
  if (putting) effect = `${lie === GREEN ? "" : "Off the green \u00B7 "}${cnd && cnd.stimp !== gs.stimp ? (cnd.wet ? "Wet" : "Lightning") : gs.label} greens, stimp ${stimpNow}`;
  else {
    const name = CLUBS[club][0];
    let m = lieFor(lie, S.hole)[3];
    const explode = lie === SAND && (name === "S Wedge" || name === "L Wedge");
    if (explode) m = 0.85;
    const less = `about ${Math.round((1 - m) * 100)}% shorter`;
    effect = m >= 0.999 ? "Clean lie, full distance and spin"
      : explode ? `Explosion shot, ${less}`
      : lieFor(lie, S.hole)[0] < 0.9 ? `Less spin: ${less}, runs out` : `About ${Math.round((1 - m) * 100)}% less distance`;
  }
  // the slope of the lie, against the aim: ball above or below the feet, uphill or downhill
  let slopeTag = "", curl = null;   // curl: [-1 left / +1 right, yds] when the lie will move the ball off line
  if (!putting && lie !== null && lie !== TEE) {
    const [bx, by] = p.ball, yawNow = mine ? S.aimYaw : (S.remoteAim ?? S.aimYaw);
    const side = sideSlope(S.hole, bx, by, yawNow), up = upSlope(S.hole, bx, by, yawNow);
    const parts = [];
    if (Math.abs(side) >= 0.01) parts.push(`${Math.round(Math.abs(side) * 100)}% ${side > 0 ? "above" : "below"} feet`.replace(" feet", parts.length || Math.abs(up) >= 0.01 ? "" : " feet"));
    if (Math.abs(up) >= 0.01) parts.push(`${Math.round(Math.abs(up) * 100)}% ${up > 0 ? "up" : "down"}`);
    slopeTag = parts.join(" \u00B7 ") || "flat";
    if (Math.abs(side) >= 0.01 && !leonNow()) {
      const yds = Math.round(Math.abs(side) * 1.3 * (S.shape === 2 || S.shape === 5 ? 0.5 * clubMax(club) : carryOf(club)));
      if (yds >= 1) curl = [side > 0 ? -1 : 1, yds];
      if (yds >= 1) effect = `${side > 0 ? "Pulls left" : "Pushes right"} ~${yds} yd${yds === 1 ? "" : "s"}` + (effect.startsWith("Clean") ? "" : ` \u00B7 ${effect.replace(/^About /, "").replace(/^Less spin: about /, "").replace(/, runs out$/, "").replace(/ less distance$/, " shorter")}`);
    }
  }
  if (!putting && p.mud && lie !== TEE && lie !== GREEN && !leonNow())
    { effect = `Mud ball: squirts ${p.mud > 0 ? "right" : "left"}, a little shorter`; curl = [p.mud > 0 ? 1 : -1, 15]; }
  if (leonNow()) { effect = "Leon Mode: a worm burner, about 150 yds"; curl = null; }
  // the pill, a little wider when it carries the left / right arrow
  const lw = curl ? w + 20 : w;
  rrect(x, yLie, lw, 26, 13, PANEL);
  hud(x, yLie, lw, 26);
  const lx = x + 13, ly = yLie + 13;
  const lc = lie !== null ? BASE_COLORS[lie] : BASE_COLORS[0];
  ctx.fillStyle = `rgb(${lc[0]},${lc[1]},${lc[2]})`; ctx.beginPath(); ctx.arc(lx, ly, 10, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = WHITE; ctx.beginPath(); ctx.arc(lx, ly - 1, 4.5, 0, 7); ctx.fill();
  if (curl) drawCurlIcon(curl[0], curl[1], x + lw - 21, yLie + 5, 14, 16);
  const nm = lie !== null ? lieName(lie, S.hole) : "-";
  text(nm, x + 28, yLie + 4, WHITE, FONT(9.5));
  if (slopeTag) text(slopeTag, x + 28 + textW(nm, FONT(9.5)) + 6, yLie + 5, GOLD, FONT(7.5));
  text(effect, x + 28, yLie + 15, SUB, FONT(7, false));

  if (lineAllowed()) button(S.showLine ? "Hide putting line (L)" : "Show putting line (L)", x, yProf - 24, w, 18, toggleLine, true, S.showLine ? "dark" : "gold");
}

// ---- contour scale (all difficulties, while putting)
function toggleGrid() {
  S.showGrid = !S.showGrid;
  localStorage.setItem("fw386-grid", S.showGrid ? "1" : "0");
  if (S.view && S.state && S.state.turn !== null) renderView();
}
function toggleGridStyle() {
  S.gridStyle = S.gridStyle === "links" ? "contour" : "links";
  localStorage.setItem("fw386-gridstyle", S.gridStyle);
  if (S.view && S.state && S.state.turn !== null) renderView();
}
function drawContourLegend() {
  if (S.gridStyle === "links") return;
  const st = S.state;
  const mine = S.myPids.has(st.turn), club = mine ? S.club : (S.remoteClub ?? S.club);
  if (!S.hole || !gridWanted(club, st.players[st.turn] && st.players[st.turn].ball)) return;
  const x = 16, w = 9;
  const y = Math.max(140, (S.cardBottom || 100) + 34);
  const h = Math.max(60, Math.min(118, SH - 10 - 26 - 5 - 26 - 5 - 50 - 30 - 46 - y));
  const top = CONTOUR_STOPS[CONTOUR_STOPS.length - 1][0], bot = CONTOUR_STOPS[0][0];
  ctx.fillStyle = "rgba(9,18,30,0.7)"; ctx.fillRect(x - 6, y - 20, 62, h + 44);
  hud(x - 6, y - 20, 62, h + 44);
  text("HEIGHT", x - 1, y - 15, GOLD, FONT(6.5));
  for (let i = 0; i < h; i++) {
    const c = contourColor(top - (top - bot) * i / h);
    ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
    ctx.fillRect(x, y + i, w, 1);
  }
  for (const [v] of CONTOUR_STOPS) {
    const yy = y + (top - v) / (top - bot) * h;
    text(v === 0 ? "0 Pin" : `${v > 0 ? "+" : ""}${v}"`, x + w + 5, yy - 4, WHITE, FONT(7, v === 0));
  }
  const p = st.players[st.turn];
  const ballIn = (S.hole.heightAt(...p.ball) - S.hole.heightAt(...S.hole.pin)) * 36;
  const by = y + (top - Math.max(bot, Math.min(top, ballIn))) / (top - bot) * h;
  ctx.fillStyle = WHITE; ctx.beginPath(); ctx.moveTo(x - 5, by - 4); ctx.lineTo(x, by); ctx.lineTo(x - 5, by + 4); ctx.fill();
  text(`Ball ${ballIn >= 0 ? "+" : ""}${Math.round(ballIn)}"`, x - 2, y + h + 5, WHITE, FONT(7.5));
}

// ---- bottom right: Links-style ring swing gauge
// (GAUGE, the swing ring, is defined up top: its x follows the screen width)
const gA = (pct) => (90 + pct * 2.4) * Math.PI / 180;   // 0% at the bottom, clockwise, 100% at ~2 o'clock

function drawGauge() {
  const st = S.state, { cx, cy, R, r, t } = GAUGE, sw = S.swing;
  const mine = S.myPids.has(st.turn);
  const club = mine ? S.club : (S.remoteClub ?? S.club);
  ctx.fillStyle = PANEL; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5; ctx.stroke();
  hud(cx - R, cy - R, 2 * R, 2 * R);
  const arc = (a, b, col, width = t) => { ctx.strokeStyle = col; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(cx, cy, r, gA(a), gA(b)); ctx.stroke(); };
  arc(Swing.MIN, Swing.MAX, "rgba(255,255,255,0.15)");
  arc(0, 100, "#2e6b3a");
  arc(100, Swing.MAX, "#e8564b");
  arc(Swing.MIN, 0, GOLD);
  if (sw.state === "back") { arc(0, Math.min(sw.pos, 100), "#8be08b"); if (sw.pos > 100) arc(100, sw.pos, "#ff8a7a"); }
  else if (sw.power !== null) arc(0, Math.min(sw.power, 100), "#8be08b");
  // tick marks every 10%
  ctx.strokeStyle = "rgba(9,18,30,0.75)"; ctx.lineWidth = 1;
  for (let pc = 10; pc < 100; pc += 10) {
    const a = gA(pc); ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - t / 2), cy + Math.sin(a) * (r - t / 2));
    ctx.lineTo(cx + Math.cos(a) * (r + t / 2), cy + Math.sin(a) * (r + t / 2)); ctx.stroke();
  }
  const tick = (pc, col, width, inner, outer) => {
    const a = gA(pc); ctx.strokeStyle = col; ctx.lineWidth = width; ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - inner), cy + Math.sin(a) * (r - inner));
    ctx.lineTo(cx + Math.cos(a) * (r + outer), cy + Math.sin(a) * (r + outer)); ctx.stroke();
  };
  tick(0, WHITE, 3, 9, 10);        // snap line
  tick(100, WHITE, 2, 8, 9);       // full power
  const ideal = mine && sw.state !== "done" && S.showGuide && !leonNow() ? idealPower() : null;
  if (ideal !== null) {               // power guide: cyan mark plus a little pointer outside the ring
    tick(ideal, "#5ad1ff", 3, 9, 12);
    const a = gA(ideal), ox = cx + Math.cos(a) * (r + 15), oy = cy + Math.sin(a) * (r + 15);
    ctx.fillStyle = "#5ad1ff"; ctx.beginPath(); ctx.arc(ox, oy, 2.6, 0, 7); ctx.fill();
  }
  if (sw.power !== null) tick(sw.power, "#ff3b30", 3, 9, 10);
  if (sw.acc !== null) tick(sw.acc, "#fff000", 3, 9, 10);
  if (sw.state === "back" || sw.state === "down") tick(sw.pos, WHITE, 2, 13, 13);
  // centre: club, ball, numbers
  const dev = club === DEVASTATOR;
  const leon = leonNow();
  if (leon) { text("PING BeCu", cx, cy - 33, "#e8a25a", NUMF(8), "center"); text("5 IRON", cx, cy - 22, "#e8a25a", NUMF(10), "center"); }
  else text(dev ? (devLevel() === 2 ? "DBL DEVASTATOR" : "DEVASTATOR") : isPutter(club) ? "PUTTER" : CLUBS[club][0].toUpperCase(), cx, cy - 25, dev ? "#ff6a4a" : WHITE, NUMF(dev ? (devLevel() === 2 ? 7.2 : 9) : 11), "center");
  ctx.fillStyle = WHITE; ctx.beginPath(); ctx.arc(cx - 9, cy + 6, 11, 0, 7); ctx.fill();
  ctx.fillStyle = "#d5dbe3";
  for (const [dx, dy] of [[-4, -3], [1, -5], [4, 1], [-2, 3], [3, 6]]) { ctx.beginPath(); ctx.arc(cx - 9 + dx, cy + 6 + dy, 1.2, 0, 7); ctx.fill(); }
  const shown = sw.state === "back" ? sw.pos : sw.power;
  text(shown !== null ? `${Math.round(shown)}%` : "", cx + 19, cy - 1, shown > 100 ? "#ff8a7a" : GOLD, NUMF(11), "center");
  text(leon ? "~150 yds" : isPutter(club) ? `${CLUBS[club][0].split(" ")[0]} \u00B7 ${Math.round(putterReach(club, S.hole) * 3)} ft` : `${myTurn() && (S.shape === 2 || S.shape === 5) ? Math.round(clubMax(club)) : carryOf(club)} yds`, cx + 19, cy + 12, SUB, FONT(6.5, false), "center");
  if (sw.acc !== null) {
    const win = (DIFF[st.players[st.turn].difficulty] || DIFF.normal).window;
    const word = Math.abs(sw.acc) <= win ? "PERFECT" : sw.acc > 0 ? "HOOK" : "SLICE";
    text(word, cx, cy + 22, "#fff000", FONT(7.5), "center");
  }
  // club buttons on the rim
  const canClub = mine && myTurn() && sw.state === "idle";
  roundButton("−", cx + 34, cy - R + 4, 10, () => changeClub(1), canClub, "white");
  roundButton("+", cx + 60, cy - R + 22, 10, () => changeClub(-1), canClub, "gold");
  roundButton("\u21BA", cx - 60, cy - R + 22, 10, () => rotateAim(-15), canClub, "white");
  roundButton("\u21BB", cx - 34, cy - R + 4, 10, () => rotateAim(15), canClub, "white");
  // status under the gauge
  let label;
  if (myTurn() || (mine && sw.state !== "idle" && sw.state !== "done"))
    label = S.swingStyle === "links"
      ? { idle: TOUCH ? (isPutter(club) ? "Hold the gauge to putt" : "Hold the gauge to swing") : isPutter(club) ? "Hold Space or the gauge to putt" : "Hold Space or the gauge to swing",
          back: "Let go to set power", down: TOUCH ? "Tap at the snap line" : "Press at the snap line", done: "" }[sw.state]
      : { idle: isPutter(club) ? "Drag the pole to read the slope" : TOUCH ? "Tap the gauge to swing" : "Space or tap the gauge to swing", back: "Tap to set power", down: "Tap at the snap line", done: "" }[sw.state];
  else if (mine) label = "...";
  else label = `${st.players[st.turn].name} is swinging`;
  if (label) {
    const lw = textW(label, FONT(7.5)) + 14;
    rrect(cx - lw / 2, cy + R + 3, lw, 14, 3, PANEL);
    text(label, cx, cy + R + 6, WHITE, FONT(7.5), "center");
  }
}

// ---- power guide: where on the gauge a perfect swing gets the ball to the aimer, wherever it is
// pointed (the pin or not), or rolls a putt about a foot past the aimed spot.
S.guide = null; S.guideKey = null; S.guideAt = 0;
function idealPower() {
  const st = S.state;
  if (!st || st.phase !== "playing" || !myTurn() || S.anim || !S.hole) return null;
  const p = st.players[st.turn], [bx, by] = p.ball, [px, py] = S.hole.pin;
  const d = Math.hypot(px - bx, py - by), putt = isPutter(S.club);
  // the planned drive, while its aim and club are kept: full power, or less when the fairway runs out
  const dp = S.drivePlan;
  if (dp && p.strokes === 0 && dp.club === S.club && Math.abs(dp.yaw - S.aimYaw) < 1e-6 && (S.shape || 0) === 0 && !trajOn()) return Math.round(dp.power * 100);
  const shape = putt ? 0 : shotShape();
  const traj = trajOn();
  // the power that gets the ball to the aimer, wherever it is: the spot picked on the map or green,
  // else the pin's distance along the aim, or the club's full reach when the pin is beyond it
  // (drawAimer puts the marker in the same place)
  const full = S.shape === 2 ? CHIP_REACH(S.club) : S.shape === 5 && shapeOk(5) ? FLOP_REACH(S.club) : carryOf(S.club);
  const aimAt = putt ? d + 0.4 : Math.max(3, S.aimDist ?? Math.min(d, full));
  const key = JSON.stringify([st.hole, p.ball, S.hole.pin, S.club, S.aimYaw.toFixed(3), shape, traj, st.wind, aimAt.toFixed(2)]);
  const now = performance.now();
  if (key !== S.guideKey) { S.guideKey = key; S.guideAt = now; S.guide = undefined; }
  if (S.guide !== undefined) return S.guide;
  if (now - S.guideAt < 120) return null;            // wait for the aim to settle
  const target = putt && S.aimDist != null && poleMode(S.club, p.ball) ? S.aimDist + 0.4 : aimAt, wind = putt ? [0, 0] : st.wind;
  const reach = (pw) => {
    const r = simulateShot(S.hole, p.ball, S.aimYaw, S.club, pw, 0, wind, 0, shape, traj);
    if (r.outcome === "holed") return target;
    const e = r.end || r.path[r.path.length - 1];
    if (!e) return 0;
    // progress toward the pin along the aim
    return (e[0] - bx) * Math.sin(S.aimYaw) + (e[1] - by) * Math.cos(S.aimYaw);
  };
  let lo = 0.02, hi = 1.0;
  if (reach(hi) < target * 0.97) { S.guide = 100; return 100; }   // the club can't get there: full power is the most it has
  for (let i = 0; i < 13; i++) { const mid = (lo + hi) / 2; if (reach(mid) < target) lo = mid; else hi = mid; }
  S.guide = Math.round((lo + hi) * 50);
  return S.guide;
}

function gaugeHit(x, y) { return Math.hypot(x - GAUGE.cx, y - GAUGE.cy) <= GAUGE.R; }

// ---- bottom centre: chat, voice, scorecard, menu
function drawBottomButtons() {
  if (!S.state) return;
  const unread = S.chatStyle === "window" ? chatWin.unread : 0;
  const labels = [[unread ? `Chat (${unread})` : "Chat", openChat, unread || S.chatTyping ? "gold" : "dark"],
    [voice.on ? (voice.muted ? "Unmute" : "Mute") : "Voice", voice.on ? toggleMute : toggleVoice, voice.on && !voice.muted ? "green" : "dark"],
    ["Scorecard", () => { S.showCard = !S.showCard; }, "dark"],
    ["Menu", () => { S.menuOpen = !S.menuOpen; S.kickMenu = false; }, "dark"]];
  const st = S.state;
  if (st.phase === "playing" && st.mulliganFor !== null && st.mulliganFor !== undefined && S.myPids.has(st.mulliganFor) && !busy()) {
    const q = st.players[st.mulliganFor];
    const left = mulligansLeft(st.settings, q.mullHole, q.mulligans);
    labels.unshift([left === Infinity ? "Mulligan" : `Mulligan (${left})`, takeMulligan, "gold"]);
  }
  const bw = labels.length > 4 ? 50 : 52, gap = 5, total = labels.length * bw + (labels.length - 1) * gap;
  let x = SW / 2 - 2 - total / 2;
  for (const [l, fn, kind] of labels) { button(l, x, SH - 30, bw, 20, fn, true, kind); x += bw + gap; }
}

function drawChatAndVoice() {
  const x0 = 172, yBase = SH - 52;
  // who's on voice; green when talking
  const st = voice.status();
  const people = [];
  if (voice.on) people.push({ name: "You", talking: st.talking, muted: voice.muted });
  for (const o of st.others) people.push(o);
  let x = x0;
  for (const p of people) {
    const w = textW(p.name, FONT(7.5)) + 20;
    rrect(x, yBase, w, 15, 7, PANEL);
    ctx.fillStyle = p.muted ? "#7b8798" : p.talking ? "#3cff5a" : "#e0e0e0";
    ctx.beginPath(); ctx.arc(x + 8, yBase + 7.5, 3.5, 0, 7); ctx.fill();
    if (p.muted) { ctx.strokeStyle = "#ff5050"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x + 4, yBase + 11.5); ctx.lineTo(x + 12, yBase + 3.5); ctx.stroke(); }
    text(p.name, x + 14, yBase + 3.5, p.talking ? "#3cff5a" : WHITE, FONT(7.5));
    x += w + 3;
  }
  // recent chat lines (fade after 10 s; while typing, the last six stay up above the box)
  const now = performance.now();
  const typing = S.chatStyle === "fade" && S.chatTyping;
  const lines = chatWin.showingLog ? [] : typing ? S.chat.slice(-6) : S.chat.slice(-4).filter(m => now - m.recv < 10000);
  const firstY = typing ? chatLineTop() - 16 : yBase - 18;
  lines.reverse().forEach((m, i) => {
    const alpha = typing ? 1 : Math.max(0, Math.min(1, (10 - (now - m.recv) / 1000) / 2));
    const ly = firstY - i * 15;
    const fw = textW(m.from + ":", FONT(8));
    let msg = m.text;
    while (textW(msg, FONT(8, false)) > 280 - fw && msg.length > 4) msg = msg.slice(0, -2);
    if (msg !== m.text) msg += "…";
    ctx.globalAlpha = alpha;
    rrect(x0, ly - 2, Math.min(300, fw + textW(msg, FONT(8, false)) + 14), 13, 3, "rgba(9,18,30,0.75)");
    text(m.from + ":", x0 + 5, ly, PCOL[(m.color || 0) % 8], FONT(8));
    text(msg, x0 + 9 + fw, ly, WHITE, FONT(8, false));
    ctx.globalAlpha = 1;
  });
}

// ---- the host removes a player (lobby list, or Menu > Remove a player during the round)
// the host can't remove their own last player: that's what Leave is for
function canKick(players, p) {
  const me = S.session && S.session.clientId;
  return p.client !== me || players.filter(q => q.client === me).length > 1;
}
function kickPlayer(pid, players) {
  const p = players.find(q => q.id === pid);
  if (!p || !S.socket || !confirm(`Remove ${p.name} from the game?${S.mode === "play" ? " Their score so far goes with them." : ""}`)) return;
  S.socket.emit("kick", { pid }, (r) => {
    if (r && !r.ok) { if (S.mode === "lobby") $("lobby-msg").textContent = r.error; else S.notice = [r.error, 4]; }
  });
  S.menuOpen = false; S.kickMenu = false;
}
function drawKickMenu() {
  const st = S.state, list = st.players.filter(p => canKick(st.players, p));
  const rows = [...list.map(p => [`Remove ${p.name}`, () => kickPlayer(p.id, st.players)]), ["Back", () => { S.kickMenu = false; }]];
  const w = 220, h = 36 + rows.length * 26, x = (SW - w) / 2, y = Math.max(8, Math.min(44, SH - h - 8));
  rrect(x, y, w, h, 4, "rgba(9,18,30,0.95)");
  ctx.fillStyle = GOLD; ctx.fillRect(x, y, w, 3);
  text("REMOVE A PLAYER", x + 12, y + 12, GOLD, FONT(8));
  hud(x, y, w, h);
  rows.forEach(([l, fn], i) => button(l, x + 12, y + 30 + i * 26, w - 24, 21, fn, !S.anim || i === rows.length - 1, i === rows.length - 1 ? "gold" : "dark"));
}

// ---- menu popup
function drawMenu() {
  if (S.kickMenu) return drawKickMenu();
  const canAim = myTurn() && S.swing.state === "idle";
  const rows = [
    ["Rotate left 15\u00B0  (Q)", () => rotateAim(-15), canAim],
    ["Rotate right 15\u00B0  (E)", () => rotateAim(15), canAim],
    ["Face the pin  (F)", facePin, canAim],
    [`Hole map: ${S.showMap ? "on" : "off"}  (M)`, toggleMap],
    [`Large hole map: ${S.bigMap ? "on" : "off"}`, toggleBigMap],
    [`Green grid: ${S.showGrid ? "on" : "off"}  (G)`, toggleGrid],
    [`Grid style: ${S.gridStyle === "links" ? "Links 386 lines" : "height colours"}`, toggleGridStyle],
    [`Graphics: ${GFX === "classic" ? "classic 386" : "enhanced"}`, toggleGraphics],
    [`Screen: ${WIDE ? "full width" : "4:3 (Links 386)"}`, toggleWide],
    [`Chat: ${S.chatStyle === "fade" ? "fading lines" : "text box window"}`, () => setChatStyle(S.chatStyle === "fade" ? "window" : "fade")],
    [`Swing: ${S.swingStyle === "links" ? "hold and release (Links 386)" : "three clicks"}`, () => setSwingStyle(S.swingStyle === "links" ? "three" : "links"), S.swing.state === "idle"],
    ...(wussHere() ? [[`Putting line (Wuss): ${S.showLine ? "on" : "off"}  (L)`, () => setLinePref(!S.showLine)]] : []),
    ["Replay this hole's flyover", replayFlyover, !!S.hole && !busy() && S.swing.state === "idle" && !!S.state && S.state.phase === "playing"],   // not while a shot or its banner is playing
    [`Hole flyover before teeing off: ${S.showFly ? "on" : "off"}`, () => { S.showFly = !S.showFly; localStorage.setItem("fw386-fly", S.showFly ? "1" : "0"); if (!S.showFly && S.fly) endFlyover(); }, true],
    [`Event sounds: ${S.eventSounds ? "on" : "off"}`, () => { S.eventSounds = !S.eventSounds; localStorage.setItem("fw386-clips", S.eventSounds ? "1" : "0"); if (!S.eventSounds) stopClip(); }, true],
    [`Power guide on the gauge: ${S.showGuide ? "on" : "off"}`, () => { S.showGuide = !S.showGuide; localStorage.setItem("fw386-guide", S.showGuide ? "1" : "0"); }, true],
    ...(TOUCH ? [] : [["Keyboard shortcuts  (?)", toggleKeys]]),
    ...(S.isHost && S.state && S.state.players.some(p => canKick(S.state.players, p)) ? [["Remove a player...", () => { S.kickMenu = true; }]] : []),
    ["Leave the game", () => { S.menuOpen = false; leaveGame(); }],
    ["Close", () => { S.menuOpen = false; S.kickMenu = false; }],
  ];
  // one column, or two side by side when one won't fit the screen (Close always spans the bottom)
  const two = 36 + rows.length * 26 > SH - 16 && SW >= 470, last = rows.length - 1;
  const perCol = two ? Math.ceil(last / 2) : last;
  const colW = 220, w = two ? colW * 2 - 12 : colW, h = 36 + (perCol + 1) * 26;
  const x = (SW - w) / 2, y = Math.max(8, Math.min(44, SH - h - 8));
  rrect(x, y, w, h, 4, "rgba(9,18,30,0.95)");
  ctx.fillStyle = GOLD; ctx.fillRect(x, y, w, 3);
  text("MENU", x + 12, y + 12, GOLD, FONT(8));
  hud(x, y, w, h);
  rows.forEach(([l, fn, ok], i) => {
    if (i === last) return button(l, x + 12, y + 30 + perCol * 26, w - 24, 21, fn, ok !== false, "gold");
    const col = Math.floor(i / perCol), row = i % perCol;
    button(l, x + 12 + col * (colW - 12), y + 30 + row * 26, colW - 24, 21, fn, ok !== false, "dark");
  });
}
// ---- hole flyover: before anyone tees off on a hole, the camera flies the hole from above and
// behind the tee, along the line of play (round any doglegs), down to the green.  The 3D view
// takes far too long to draw for live motion, so it draws a string of stills along the flight
// (smaller than the screen, all of them before it starts moving), keeping each one's depth.  Every
// screen frame it then rebuilds the two stills either side of the camera as points in 3D and
// redraws them from the camera's true position in between (the path smoothed through the stills'
// cameras), so the ground, trees and greens move with real parallax.  Any key, click or tap
// skips it; the Menu turns it off.
S.showFly = localStorage.getItem("fw386-fly") !== "0";
S.eventSounds = localStorage.getItem("fw386-clips") !== "0";   // the recorded event clips (Menu)
S.fly = null;
const flyRenderers = {};
const FLY_RES = 0.75;   // the stills at 3/4 of the screen: quick enough to draw, and cheap to redraw in 3D every frame
const flyRes = () => FLY_RES;
const FLY_OVER = 0.84;   // the stills' focal length against the screen's: about 20% wider
const flyRenderer = () => flyRenderers[GFX + SW] ||= GFX === "classic" ? new Renderer(Math.round(SW * FLY_RES), Math.round(SH * FLY_RES)) : new RendererPlus(Math.round(SW * FLY_RES), Math.round(SH * FLY_RES));
const FLY_AT = 0.62;   // how far down the screen the camera looks (the point ahead it's aimed at)
function startFlyover(hole) {
  const pts = [hole.tee, ...hole.route, hole.pin].map(p => [p[0], p[1]]);
  const seg = []; let L = 0;
  for (let i = 0; i + 1 < pts.length; i++) { const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); seg.push(d); L += d; }
  if (L < 30) return;
  // a point along the line of play, s yds from the tee (before the tee and past the pin it runs on straight)
  const at = (sd) => {
    if (sd <= 0) { const [a, b] = pts, u = [(b[0] - a[0]) / seg[0], (b[1] - a[1]) / seg[0]]; return [a[0] + u[0] * sd, a[1] + u[1] * sd]; }
    for (let i = 0; i < seg.length; i++) {
      if (sd <= seg[i] || i === seg.length - 1) { const a = pts[i], b = pts[i + 1], t = sd / seg[i]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
      sd -= seg[i];
    }
  };
  const gz = (x, y) => hole.heightAt(Math.min(Math.max(x, 0), hole.W - 0.01), Math.min(Math.max(y, 0), hole.L - 0.01));
  const N = Math.max(6, Math.min(14, Math.round(L / 36) + 3));
  const s0 = -28, s1 = Math.max(L * 0.55, L - 55);
  const scale = Math.min(1, 0.55 + L / 650);   // a par 3 flies lower
  const cams = [];
  for (let k = 0; k < N; k++) {
    const u = k / (N - 1), sd = s0 + (s1 - s0) * u;
    const [x, y] = at(sd);
    const look = Math.min(L, sd + Math.max(70, Math.min(150, L * 0.4)));
    const [lx, ly] = at(look);
    const alt = (12 + 24 * Math.sin(Math.PI * Math.min(1, u * 1.1))) * scale + 6;
    const z = Math.max(gz(x, y), gz((x + lx) / 2, (y + ly) / 2) - 2) + alt;
    const d = Math.hypot(lx - x, ly - y), f = 430;
    const horizon = Math.max(6, SH * FLY_AT + (gz(lx, ly) - z) / d * f);
    cams.push(new Camera(x, y, z, Math.atan2(lx - x, ly - y), Math.round(horizon), f));
  }
  S.fly = { hole, cams, frames: [], t: 0, dur: Math.max(4, Math.min(7.5, 2.5 + L / 95)) };
  renderFlyFrame(); renderFlyFrame();   // the first two before it starts
}
// Menu > Replay this hole's flyover: the same flight, any time on the hole, under the hole's banner
function replayFlyover() {
  S.menuOpen = false;
  const h = S.hole; if (!h) return;
  S.banner = [`Hole ${h.number}  -  ${h.name ? h.name + "  -  " : ""}Par ${h.par}, ${h.yardage} yds`, 3.0, false, ""];
  startFlyover(h);
  if (!S.fly) S.banner = null;
}
function renderFlyFrame() {
  const F = S.fly; if (!F || F.frames.length >= F.cams.length) return;
  const c0 = F.cams[F.frames.length], r = flyRes(), R = flyRenderer();
  // the still is drawn a little wider than the screen (FLY_OVER), so as the camera turns between
  // stills there's picture at the edges to draw from
  const dcam = new Camera(c0.x, c0.y, c0.z, c0.yaw, c0.horizon * r, c0.f * r), yc = SH * r * FLY_AT;
  const cam = new Camera(c0.x, c0.y, c0.z, c0.yaw, Math.round(yc + (dcam.horizon - yc) * FLY_OVER), dcam.f * FLY_OVER);   // (a whole-pixel horizon: the classic sky needs one)
  const img = R.render(F.hole, cam);
  F.frames.push({ cam, dcam, rgba: new Uint32Array(img.data.slice().buffer), z: R.zbuf.slice(), W: img.width, H: img.height });
}
function updateFlyover(dt) {
  const F = S.fly, N = F.cams.length;
  const pos = F.t / F.dur * (N - 1), k = Math.floor(pos);
  // all the stills are drawn before the camera moves (one a screen frame, about a tenth of a second
  // each, while the first sits still under the hole's banner), so the flight itself never stutters
  if (F.frames.length < N) { renderFlyFrame(); return; }
  F.t += Math.min(dt, 0.05);
  if (F.t >= F.dur) endFlyover();
}
function endFlyover() {
  S.fly = null;
  if (S.banner && !S.banner[2]) S.banner[1] = Math.min(S.banner[1], 1.2);   // the hole's banner stays a moment after
}
// the camera between stills: a Catmull-Rom curve through their positions, heights, headings and
// horizons, so the flight has no kink at each still
function flyCam(F, pos) {
  const C = F.frames.map(f => f.dcam), n = C.length, k = Math.min(Math.floor(pos), n - 2), a = pos - k;
  const P = (i) => C[Math.max(0, Math.min(n - 1, i))];
  const cr = (g) => { const p0 = g(P(k - 1)), p1 = g(P(k)), p2 = g(P(k + 1)), p3 = g(P(k + 2));
    return 0.5 * (2 * p1 + (-p0 + p2) * a + (2 * p0 - 5 * p1 + 4 * p2 - p3) * a * a + (-p0 + 3 * p1 - 3 * p2 + p3) * a * a * a); };
  const yaw0 = C[k].yaw, un = (c) => yaw0 + angDiff(c.yaw, yaw0);   // headings unwrapped about this still's
  return new Camera(cr(c => c.x), cr(c => c.y), cr(c => c.z), cr(un), cr(c => c.horizon), cr(c => c.f));
}
// redraw stills k and k+1 from camera cam: each pixel back to a point in 3D, then forward again
function flyWarp(F, k, a, cam) {
  const f0 = F.frames[k], W = f0.W, H = f0.H;
  if (!F.out || F.out.width !== W) { F.out = new ImageData(W, H); F.oz = new Float32Array(W * H); F.oc = document.createElement("canvas"); F.oc.width = W; F.oc.height = H; }
  const out = new Uint32Array(F.out.data.buffer), oz = F.oz;
  out.fill(0); oz.fill(Infinity);
  const ofx = cam.fx, ofy = cam.fy, orx = cam.rx, ory = cam.ry, of = cam.f, ohz = cam.horizon, ocx = cam.x, ocy = cam.y, ocz = cam.z;
  for (const [fr, bias] of [[F.frames[k + 1], a < 0.5 ? 1.02 : 1], [f0, a < 0.5 ? 1 : 1.02]]) {   // the nearer still in time wins a tie
    if (!fr) continue;
    const c = fr.cam, z = fr.z, rgba = fr.rgba, hw = W / 2;
    for (let y = 0; y < H; y++) {
      const vy = (c.horizon - y) / c.f;
      for (let x = 0; x < W; x++) {
        const i = y * W + x; let d = z[i];
        const sky = d > 1e8; if (sky) d = 4e4;
        const u = (x - hw + 0.5) / c.f;
        const wx = c.x + (c.fx + c.rx * u) * d, wy = c.y + (c.fy + c.ry * u) * d, wz = c.z + vy * d;
        const dx = wx - ocx, dy = wy - ocy, dep = dx * ofx + dy * ofy;
        if (dep < 0.3) continue;
        const sx = hw + (dx * orx + dy * ory) / dep * of, sy = ohz - (wz - ocz) / dep * of;
        // a point comes closer as the camera flies on: splat it over the pixels it now covers
        const sz = Math.min(6, Math.max(1, Math.ceil((sky ? 1 : d / dep) * of / c.f * 1.15)));
        const x0 = Math.floor(sx), y0 = Math.floor(sy), zz = (sky ? 1e9 : dep) * bias, col = rgba[i];
        for (let yy = y0; yy < y0 + sz; yy++) {
          if (yy < 0 || yy >= H) continue;
          const row = yy * W;
          for (let xx = x0; xx < x0 + sz; xx++) {
            if (xx < 0 || xx >= W) continue;
            const o = row + xx;
            if (zz < oz[o]) { oz[o] = zz; out[o] = col; }
          }
        }
      }
    }
  }
  // any pixel nothing landed on takes a neighbour's colour: the nearest filled one along its row
  // (left or right), else the one above
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      if (out[row + x]) continue;
      let l = x - 1, r = x + 1;
      while (l >= 0 && !out[row + l] && x - l < 6) l--;
      while (r < W && !out[row + r] && r - x < 6) r++;
      const L = l >= 0 && out[row + l], Rr = r < W && out[row + r];
      out[row + x] = L && (!Rr || x - l <= r - x) ? out[row + l] : Rr ? out[row + r] : y > 0 ? out[row - W + x] : 0xff000000;
    }
  }
  F.oc.getContext("2d").putImageData(F.out, 0, 0);
  return F.oc;
}
function drawFlyover() {
  const F = S.fly, N = F.cams.length;
  if (F.frames.length < 2) return false;
  const pos = Math.min(N - 1, F.t / F.dur * (N - 1)), k = Math.min(Math.floor(pos), F.frames.length - 2), a = Math.min(1, pos - k);
  const cam = flyCam(F, k + a);
  const img = flyWarp(F, k, a, cam);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, 0, 0, SW, SH);
  ctx.imageSmoothingEnabled = false;
  if (S.state && S.hole) drawHoleCard();
  if (S.banner) drawBanner(S.banner[0], 150, undefined, S.banner[3] || "");
  text(TOUCH ? "Tap to skip" : "Click or press any key to skip", SW / 2, SH - 22, "rgba(255,255,255,0.8)", FONT(8), "center");
  return true;
}
function toggleGraphics() {
  GFX = GFX === "classic" ? "enhanced" : "classic";
  localStorage.setItem("fw386-gfx", GFX);
  useGraphics(GFX);
  S.menuBg = null;
  if (S.view && S.state && S.state.turn !== null) renderView();
}
function toggleWide() {
  WIDE = !WIDE;
  localStorage.setItem("fw386-wide", WIDE ? "1" : "0");
  fitStage();
}
function toggleBigMap() {
  S.bigMap = !S.bigMap;
  if (S.bigMap) S.showMap = true;
  localStorage.setItem("fw386-bigmap", S.bigMap ? "1" : "0");
}
function toggleMap() {
  S.showMap = !S.showMap;
  localStorage.setItem("fw386-map", S.showMap ? "1" : "0");
}

// ---- Wuss-mode putting line
function lineAllowed() {
  const st = S.state;
  if (!st || st.turn === null || !S.myPids.has(st.turn) || !isPutter(S.club)) return false;
  return st.players[st.turn].difficulty === "wuss";
}
// Wuss players on this device: the putting line can be switched on or off from the Menu at any time
const wussHere = () => !!S.state && S.state.players.some(p => S.myPids.has(p.id) && p.difficulty === "wuss");
function setLinePref(on) {
  S.showLine = on;
  localStorage.setItem("fw386-line", on ? "1" : "0");
  play("tick");
}
function toggleLine() { if (lineAllowed() || wussHere()) setLinePref(!S.showLine); }
function currentPuttLine() {
  const st = S.state, p = st.players[st.turn];
  const key = JSON.stringify([st.hole, p.ball, S.hole.pin, S.club]);
  if (S.puttLineKey !== key) { S.puttLine = findPuttLine(S.hole, p.ball, S.hole.pin, S.club); S.puttLineKey = key; }
  return S.puttLine;
}
function drawPuttLine() {
  if (!S.showLine || !lineAllowed() || S.anim || !S.cam) return;
  const line = currentPuttLine();
  if (!line) return;
  // The ball's real roll from where the putter is aimed now, at the suggested power: it bends
  // with the slope, so the player can see the break and steer the curve into the cup.
  const p = S.state.players[S.state.turn];
  const aimKey = JSON.stringify([S.puttLineKey, S.aimYaw.toFixed(4), line.power]);
  if (S.aimRollKey !== aimKey) {
    const r = simulateShot(S.hole, p.ball, S.aimYaw, S.club, line.power, 0, [0, 0], 0);
    S.aimRoll = { path: r.path, holed: r.outcome === "holed" }; S.aimRollKey = aimKey;
  }
  const onLine = Math.abs(angDiff(S.aimYaw, line.yaw)) < 0.002;
  // the holing line, dotted, while the aim is elsewhere
  if (!onLine && line.holed) {
    ctx.fillStyle = "rgba(127,224,255,0.7)";
    line.path.forEach(([x, y, z], k) => {
      if (k % 3) return;
      const pr = S.cam.project(x, y, z + 0.02, SW);
      if (!pr || pr[0] < 0 || pr[0] >= SW || pr[1] < 0 || pr[1] >= VH) return;
      if (depthAt(pr[0], pr[1]) < pr[2] - 0.5) return;
      ctx.beginPath(); ctx.arc(pr[0], pr[1], Math.max(1, 0.025 / pr[2] * S.cam.f), 0, 7); ctx.fill();
    });
  }
  // the curve the ball would take, drawn as a solid line along the green
  ctx.strokeStyle = S.aimRoll.holed ? "#7fe0ff" : "#ffd23f";
  ctx.lineWidth = 2.5; ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.beginPath();
  let pen = false;
  for (const [x, y, z] of S.aimRoll.path) {
    const pr = S.cam.project(x, y, z + 0.02, SW);
    const vis = pr && pr[0] > -SW && pr[0] < 2 * SW && pr[1] > -VH && pr[1] < 2 * VH &&
      !(pr[0] >= 0 && pr[0] < SW && pr[1] >= 0 && pr[1] < VH && depthAt(pr[0], pr[1]) < pr[2] - 0.5);
    if (!vis) { pen = false; continue; }
    if (pen) ctx.lineTo(pr[0], pr[1]); else { ctx.moveTo(pr[0], pr[1]); pen = true; }
  }
  ctx.stroke();
  const [bx, by] = S.state.players[S.state.turn].ball;
  const tx = bx + Math.sin(line.yaw) * line.dist, ty = by + Math.cos(line.yaw) * line.dist;
  const ar = S.cam.project(tx, ty, S.hole.heightAt(tx, ty) + 0.02, SW);
  if (ar) { ctx.strokeStyle = "#7fe0ff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(ar[0], ar[1], 9, 4, 0, 0, 7); ctx.stroke(); }
  const brk = Math.abs(line.breakDeg) < 0.3 ? "straight at the hole" :
    `${Math.abs(line.breakDeg).toFixed(1)}° ${line.breakDeg > 0 ? "right" : "left"} (blue ring)`;
  const tooShort = !line.holed && S.club !== PUTTER && line.dist > CLUBS[S.club][1] * tourBoost(S.club, S.hole) * 1.05;
  const msg = line.holed ? `Putting line: aim ${brk}, ${Math.round(line.power * 100)}% power` :
    tooShort ? "Too far for this putter - switch up with +" :
    `No sure line from here - closest: ${Math.round(line.power * 100)}% power`;
  const w = textW(msg, FONT(9.5)) + 18;
  rrect(SW / 2 - w / 2, 118, w, 20, 3, "rgba(9,40,70,0.88)");
  text(msg, SW / 2, 123, "#bff0ff", FONT(9.5), "center");
}

// ---- aim marker (gold crosshair; striped pole when putting or chipping)
function drawAimMarker() {
  const st = S.state;
  if (st.turn === null || S.anim) return;
  const p = st.players[st.turn], [bx, by] = p.ball;
  const mine = S.myPids.has(st.turn);
  const yaw = mine ? S.aimYaw : (S.remoteAim ?? S.aimYaw);
  const club = mine ? S.club : (S.remoteClub ?? S.club);
  const d = Math.hypot(S.hole.pin[0] - bx, S.hole.pin[1] - by);
  const poleDist = mine ? S.aimDist : S.remoteAimDist;   // the spot picked on the map or green, if any
  const full = mine && S.shape === 2 ? CHIP_REACH(club) : mine && S.shape === 5 && shapeOk(5, club) ? FLOP_REACH(club) : carryOf(club);   // a chip's full carry is short
  const reach = !isPutter(club) ? Math.max(3, poleDist ?? Math.min(d, full)) : Math.max(0.5, poleDist ?? d);
  let tx = bx + Math.sin(yaw) * reach, ty = by + Math.cos(yaw) * reach;
  tx = Math.min(Math.max(tx, 0), S.hole.W - 1); ty = Math.min(Math.max(ty, 0), S.hole.L - 1);
  const pr = S.cam.project(tx, ty, S.hole.heightAt(tx, ty), SW);
  if (!pr) return;
  const x = pr[0], y = Math.min(pr[1], VH - 4);
  if (poleMode(club, p.ball)) {
    const putt = isPutter(club);
    const ball = S.cam.project(bx, by, S.hole.heightAt(bx, by) + 0.02, SW);
    // with the putting line on, the curved roll replaces the straight aim line
    if (ball && !(putt && mine && S.showLine && lineAllowed())) {
      ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(Math.max(-SW, Math.min(2 * SW, ball[0])), Math.min(ball[1], VH + 200)); ctx.lineTo(x, y); ctx.stroke();
    }
    drawSlopeArrow(tx, ty);
    const top = S.cam.project(tx, ty, S.hole.heightAt(tx, ty) + 1.3, SW);
    const ph = top ? Math.max(14, y - top[1]) : 30, pw = Math.max(2, Math.min(5, ph / 14));
    for (let k = 0; k < 8; k++) {
      ctx.fillStyle = k % 2 ? "#ffffff" : "#e02828";
      ctx.fillRect(x - pw / 2, y - ph + ph * k / 8, pw, ph / 8 + 0.5);
    }
    // distance from the ball to the pole: feet on a putt, yards on a chip
    const pd = Math.hypot(tx - bx, ty - by);
    const lbl = putt ? `${Math.round(pd * 3)} ft` : `${Math.round(pd)} yds`;
    const lw = textW(lbl, FONT(8)) + 10;
    rrect(x - lw / 2, y - ph - 16, lw, 13, 3, "rgba(9,18,30,0.8)");
    text(lbl, x, y - ph - 14, WHITE, FONT(8), "center");
    return;
  }
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y - 13); ctx.lineTo(x, y - 8); ctx.moveTo(x, y + 8); ctx.lineTo(x, y + 13);
  ctx.moveTo(x - 13, y); ctx.lineTo(x - 8, y); ctx.moveTo(x + 8, y); ctx.lineTo(x + 13, y);
  ctx.stroke();
  // while it's being moved (and for a moment after): how far it is, and what that leaves to the pin
  const since = (performance.now() - (S.aimMovedAt || -1e9)) / 1000;
  if (mine && (since < 2.5 || S.dragMap)) {
    const fade = S.dragMap ? 1 : Math.min(1, (2.5 - since) / 0.6);
    const left = Math.round(Math.hypot(S.hole.pin[0] - tx, S.hole.pin[1] - ty));
    const lbl = `${Math.round(Math.hypot(tx - bx, ty - by))} yds` + (left >= 2 ? ` \u00B7 ${left} to pin` : "");
    const lw = textW(lbl, FONT(8.5)) + 12;
    ctx.globalAlpha = fade;
    rrect(x - lw / 2, y - 31, lw, 14, 3, "rgba(9,18,30,0.82)");
    text(lbl, x, y - 29, WHITE, FONT(8.5), "center");
    ctx.globalAlpha = 1;
  }
}

// Arrow on the ground at the pole's foot, pointing downhill (Links 2001).
// It grows with the slope and is labelled with the slope in percent.
function drawSlopeArrow(x, y) {
  const h = S.hole;
  const [gx, gy] = h.gradientAt(x, y);
  const slope = Math.hypot(gx, gy);
  const at = (wx, wy) => S.cam.project(wx, wy, h.heightAt(wx, wy) + 0.02, SW);
  const base = at(x, y);
  if (!base) return;
  if (slope < 0.003) {
    ctx.strokeStyle = "#fff000"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(base[0], base[1], 7, 3, 0, 0, 7); ctx.stroke();
    text("flat", base[0] + 10, base[1] - 4, "#fff000", FONT(7.5));
    return;
  }
  const dx = -gx / slope, dy = -gy / slope;           // downhill
  const L = 0.4 + Math.min(1.8, slope * 70);           // yards on the ground
  const tail = at(x - dx * L * 0.25, y - dy * L * 0.25), tip = at(x + dx * L, y + dy * L);
  if (!tail || !tip) return;
  const ang = Math.atan2(tip[1] - tail[1], tip[0] - tail[0]);
  const head = 7;
  for (const [col, wdt] of [["rgba(0,0,0,0.6)", 4.5], ["#fff000", 2.5]]) {
    ctx.strokeStyle = col; ctx.lineWidth = wdt; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(tail[0], tail[1]); ctx.lineTo(tip[0], tip[1]);
    ctx.moveTo(tip[0], tip[1]); ctx.lineTo(tip[0] - Math.cos(ang - 0.5) * head, tip[1] - Math.sin(ang - 0.5) * head);
    ctx.moveTo(tip[0], tip[1]); ctx.lineTo(tip[0] - Math.cos(ang + 0.5) * head, tip[1] - Math.sin(ang + 0.5) * head);
    ctx.stroke();
  }
  ctx.lineCap = "butt";
  const lbl = `${(slope * 100).toFixed(1)}%`;
  const lx = tip[0] + Math.cos(ang) * 6 + (Math.cos(ang) >= 0 ? 2 : -textW(lbl, FONT(7.5)) - 2);
  text(lbl, lx, tip[1] - 5, "#fff000", FONT(7.5));
}

function drawBallFlight() {
  const a = S.anim, path = a.path, i = Math.floor(a.i);
  const dev = a.m.club === DEVASTATOR;
  ctx.strokeStyle = dev ? "#ff6a00" : PCOL[a.pid % 8]; ctx.lineWidth = dev ? 2 : 1;
  // hidden where the view is in front of it: behind a hill, a tree or a building, the trace and
  // the ball aren't drawn (they come back if the ball flies out into view again)
  const seen = (pr) => !(pr[0] >= 0 && pr[0] < SW && pr[1] >= 0 && pr[1] < VH) || depthAt(pr[0], pr[1]) >= pr[2] - 0.6;
  let prev = null;
  ctx.beginPath();
  for (let k = 0; k <= Math.min(i, path.length - 1); k++) {
    const pr = S.cam.project(path[k][0], path[k][1], path[k][2], SW);
    if (!pr || !seen(pr)) { prev = null; continue; }
    if (prev && k % 2 === 0) { ctx.moveTo(prev[0], prev[1]); ctx.lineTo(pr[0], pr[1]); }
    prev = pr;
  }
  ctx.stroke();
  if (i < path.length) {
    const [x, y, z] = path[i];
    const g = S.hole.inside(x, y) ? S.hole.heightAt(x, y) : z;
    const sh = S.cam.project(x, y, g, SW), pr = S.cam.project(x, y, z, SW);
    if (sh && z - g > 0.3 && seen(sh)) { ctx.fillStyle = "#142814"; ctx.beginPath(); ctx.arc(sh[0], sh[1], 1.6, 0, 7); ctx.fill(); }
    if (pr && seen(pr)) drawWhiteBall(ctx, pr[0], pr[1], Math.max(1.6, 0.05 / pr[2] * S.cam.f));
  }
}

// match play in this round (never in tournament rounds), or null
function matchNow(st) {
  if (!st || !st.settings || st.settings.scoring !== "match" || st.tournament || st.players.length < 2) return null;
  return matchResult(st.players, (st.holes || []).length || st.pars.length);
}

// ---- scorecard (navy + gold), with the next-hole button under it
function drawScorecard() {
  const st = S.state, n = st.pars.length, players = st.players;
  const blocks = Math.ceil(n / 9), cols = Math.min(n, 9), cw = 30, rh = 18;
  const skins = st.settings && st.settings.scoring === "skins" && !st.tournament ? skinsResult(players) : null;
  const match = matchNow(st), mrow = match && match.kind !== "robin";
  const extra = skins || mrow ? 1 : 0;
  const w = 104 + cols * cw + 46, h = 34 + blocks * (rh * (players.length + 2 + extra) + 8) + 22 + (skins || match ? 14 : 0);
  const bx = (SW - w) / 2, byy = Math.max(70, (SH - h) / 2 - 30);
  rrect(bx, byy, w, h, 4, "rgba(9,18,30,0.95)");
  ctx.fillStyle = GOLD; ctx.fillRect(bx, byy, w, 3);
  text(`SCORECARD · ${st.courseName.toUpperCase()}`, bx + 12, byy + 11, GOLD, FONT(8));
  if (st.tournament) text(`OFFICIAL · ${st.tournament.name.toUpperCase()}`, bx + w - 12, byy + 11, WHITE, FONT(7), "right");
  else if (skins) text("SKINS GAME", bx + w - 12, byy + 11, WHITE, FONT(7), "right");
  else if (match) text(match.kind === "singles" ? "MATCH PLAY" : match.kind === "fourball" ? `FOUR-BALL: ${match.names[0].toUpperCase()} v ${match.names[1].toUpperCase()}` : "MATCH PLAY · EVERYONE v EVERYONE", bx + w - 12, byy + 11, WHITE, FONT(7), "right");
  else if (st.settings && st.settings.mulligans !== "off")
    text(`Mulligans: ${players.map(p => `${p.name} ${p.mulligans || 0}`).join(", ")}`, bx + w - 12, byy + 11, SUB, FONT(7, false), "right");
  hud(bx, byy, w, h);
  let y = byy + 28;
  for (let b = 0; b < blocks; b++) {
    const holes = [];
    for (let i = b * 9; i < Math.min(n, b * 9 + 9); i++) holes.push(i);
    const x0 = bx + 12;
    text("Hole", x0, y + 4, SUB, FONT(8, false)); text("Par", x0, y + rh + 4, SUB, FONT(8, false));
    holes.forEach((hi, j) => {
      const x = x0 + 92 + j * cw;
      text(String((st.holes && st.holes.length ? st.holes[hi] : hi) + 1), x + cw / 2, y + 4, WHITE, FONT(8), "center");
      text(String(st.pars[hi]), x + cw / 2, y + rh + 4, SUB, FONT(8, false), "center");
    });
    text("Tot", x0 + 92 + holes.length * cw + 6, y + 4, WHITE, FONT(8));
    players.forEach((p, i) => {
      const yy = y + rh * (i + 2);
      ctx.fillStyle = PCOL[p.id % 8]; ctx.beginPath(); ctx.arc(x0 + 4, yy + 8, 3.5, 0, 7); ctx.fill();
      text(p.name.slice(0, 12), x0 + 12, yy + 4, p.connected ? WHITE : "#7b8798", FONT(8, false));
      if (match && match.kind === "fourball") text(match.sides[0].includes(p.id) ? "A" : "B", x0 + 84, yy + 4, SUB, FONT(7, false), "right");
      let tot = 0;
      holes.forEach((hi, j) => {
        const x = x0 + 92 + j * cw;
        rrect(x + 2, yy + 1, cw - 4, rh - 3, 2, "rgba(255,255,255,0.93)");
        if (hi < p.scores.length) {
          const sc = p.scores[hi], par = st.pars[hi];
          tot += sc;
          const col = sc < par ? "#c0281c" : sc === par ? INK : "#2048b0";
          text(String(sc), x + cw / 2, yy + 4, col, FONT(8), "center");
          if (sc < par) { ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x + cw / 2, yy + 8.5, 6.5, 0, 7); ctx.stroke(); }
        }
      });
      if (tot) text(String(tot), x0 + 92 + holes.length * cw + 6, yy + 4, WHITE, FONT(8));
    });
    if (skins) {   // who took each hole's skin: their colour and how many it was worth, or a carry arrow
      const yy = y + rh * (players.length + 2);
      text("Skins", x0 + 12, yy + 4, GOLD, FONT(8));
      holes.forEach((hi, j) => {
        const r = skins.holes[hi], x = x0 + 92 + j * cw;
        if (!r) return;
        if (r.winner === null) { text("\u2192", x + cw / 2, yy + 3, SUB, FONT(9), "center"); return; }
        ctx.fillStyle = PCOL[r.winner % 8]; ctx.beginPath(); ctx.arc(x + cw / 2, yy + 8, 6.5, 0, 7); ctx.fill();
        text(String(r.value), x + cw / 2, yy + 4, INK, FONT(8), "center");
      });
      y += rh;
    }
    if (mrow) {   // the match after each hole: who's up and by how much (in the leading side's colour), AS when level
      const yy = y + rh * (players.length + 2);
      text("Match", x0 + 12, yy + 4, GOLD, FONT(8));
      holes.forEach((hi, j) => {
        const r = match.holes[hi], x = x0 + 92 + j * cw;
        if (!r) return;
        if (r.lead === 0) { text("AS", x + cw / 2, yy + 4, SUB, FONT(7.5), "center"); return; }
        const side = r.lead > 0 ? 0 : 1;
        ctx.fillStyle = PCOL[match.sides[side][0] % 8]; ctx.beginPath(); ctx.arc(x + cw / 2, yy + 8, 7, 0, 7); ctx.fill();
        text(`${Math.abs(r.lead)}\u2191`, x + cw / 2, yy + 4, INK, FONT(7.5), "center");
        if (r.winner !== null) { ctx.strokeStyle = WHITE; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x + cw / 2, yy + 8, 8.5, 0, 7); ctx.stroke(); }
      });
      y += rh;
    }
    y += rh * (players.length + 2) + 8;
  }
  if (skins) {
    const last = skins.holes.at(-1), done = st.phase === "round_done";
    let msg = "";
    const lastNo = st.holes && st.holes.length ? st.holes[skins.holes.length - 1] + 1 : skins.holes.length;
    if (last) msg = last.winner !== null ? `Hole ${lastNo}: ${players[last.winner].name} wins ${last.value} skin${last.value > 1 ? "s" : ""}`
                                          : `Hole ${lastNo} tied: ${last.value} skin${last.value > 1 ? "s" : ""} ${done ? "left unclaimed" : last.value > 1 ? "carry over" : "carries over"}`;
    text(msg, bx + 12, byy + h - 30, WHITE, FONT(8));
    const order = players.slice().sort((a, b) => skins.totals[b.id] - skins.totals[a.id]);
    text(order.map(p => `${p.name} ${skins.totals[p.id]}`).join("    ") + (skins.carry && !done ? `    (${skins.carry} riding)` : ""), bx + 12, byy + h - 16, GOLD, FONT(8));
  } else if (match) {
    const done = st.phase === "round_done";
    text(done && match.result ? `Final: ${match.result}` : match.status, bx + 12, byy + h - 30, WHITE, FONT(8.5));
    text(players.map(p => `${p.name} ${scoreStr(relScore(st, p))}`).join("    "), bx + 12, byy + h - 16, GOLD, FONT(8));
  } else
  text(players.map(p => `${p.name} ${scoreStr(relScore(st, p))}`).join("    "), bx + 12, byy + h - 16, GOLD, FONT(8));
  // what happens next
  const by2 = byy + h + 10;
  if (st.phase === "hole_done") {
    if (S.isHost) button(TOUCH ? "Next hole  ›" : "Next hole  [N]", SW / 2 - 60, by2, 120, 24, nextHole, !busy(), "gold");
    else { const m = "Waiting for the host to start the next hole"; const mw = textW(m, FONT(8.5)) + 20; rrect(SW / 2 - mw / 2, by2, mw, 20, 3, PANEL); text(m, SW / 2, by2 + 5.5, WHITE, FONT(8.5), "center"); }
  } else if (st.phase === "round_done" && st.tournament) {
    button("See the leaderboard", SW / 2 - 155, by2, 150, 24, toLeaderboard, !busy(), "gold");
    button(TOUCH ? "Back to the clubhouse" : "Back to the clubhouse  [Enter]", SW / 2 + 5, by2, 150, 24, nextHole, !busy(), "dark");
  } else if (st.phase === "round_done") button(TOUCH ? "Back to the clubhouse" : "Back to the clubhouse  [Enter]", SW / 2 - 75, by2, 150, 24, nextHole, !busy(), "gold");
  else button(TOUCH ? "Close" : "Close  [Tab]", SW / 2 - 40, by2, 80, 20, () => { S.showCard = false; }, true, "dark");
}

for (const f of ['400 10px Inter', '600 10px Inter', '700 10px "Space Grotesk"']) document.fonts?.load(f);
initTitle();
requestAnimationFrame(frame);

// ------------------------------------------------------------ tournaments
const TOUR_KEYS = "fw386-tourkeys";   // host keys for tournaments created on this device
const tourKeys = () => { try { return JSON.parse(localStorage.getItem(TOUR_KEYS)) || {}; } catch { return {}; } };
const DIFF_NAMES = { any: "each player picks", wuss: "Wuss", normal: "Normal", bigdawwg: "Big Dawwg" };
$("tour-wind").innerHTML = $("lobby-wind").innerHTML;
$("tour-greens").innerHTML = $("lobby-greens").innerHTML;
$("tour-firm").innerHTML = $("lobby-firm").innerHTML;
$("tour-weather").innerHTML = $("lobby-weather").innerHTML;
$("tour-weather").onchange = () => weatherLocks("tour");
{ const c = savedSettings(); $("tour-wind").value = c.wind; $("tour-greens").value = c.greens; $("tour-firm").value = c.firmness; $("tour-weather").value = c.weather; weatherLocks("tour"); }

function showTourScreen() {
  S.mode = "title";
  $("overlay").classList.remove("hidden");
  $("screen-title").classList.add("hidden");
  $("screen-lobby").classList.add("hidden");
  $("screen-tour").classList.remove("hidden");
  $("tour-msg").textContent = "";
}
function showTourPick() {
  S.tour = null;
  showTourScreen();
  $("tour-pick").classList.remove("hidden");
  $("tour-show").classList.add("hidden");
  $("tour-title").textContent = "Official rounds";
  const u = new URL(location.href); u.searchParams.delete("tour"); history.replaceState(null, "", u);
}
function openTour(code) {
  showTourScreen();
  $("tour-msg").textContent = "Loading...";
  connect().emit("t-get", { code }, (r) => {
    if (!r.ok) { showTourPick(); $("tour-code").value = code; $("tour-msg").textContent = r.error; return; }
    $("tour-msg").textContent = "";
    showTourBoard(r.tournament);
  });
}
const fmtPar = (v) => v === 0 ? "E" : v > 0 ? `+${v}` : `${v}`;
function showTourBoard(t) {
  S.tour = t;
  if (S.mode !== "title" || $("screen-tour").classList.contains("hidden")) return;   // live update while playing
  $("tour-pick").classList.add("hidden");
  $("tour-show").classList.remove("hidden");
  $("tour-title").textContent = t.name;
  $("tour-show-code").textContent = t.code;
  const u = new URL(location.origin); u.searchParams.set("tour", t.code);
  $("tour-link").value = u.href;
  const here = new URL(location.href); here.searchParams.set("tour", t.code); history.replaceState(null, "", here);
  $("tour-conds").textContent = `${t.courseName} (par ${t.par}) · ${describeSettings(t.settings, false)} · Difficulty: ${DIFF_NAMES[t.difficulty]} · No mulligans. Everyone gets the same pin positions and wind on each hole.`;
  const key = tourKeys()[t.code];
  $("tour-host-note").classList.toggle("hidden", !key);
  $("btn-tour-delete").classList.toggle("hidden", !key);
  $("btn-tour-delete").textContent = "Delete tournament";
  const showDiff = t.difficulty === "any";
  // positions: finished cards ranked by total, ties share a place
  let pos = 0, last = null;
  const rows = t.entries.map((e, i) => {
    let place = "";
    if (e.status === "done") { if (e.total !== last) { pos = i + 1; last = e.total; } place = String(pos); }
    const status = e.status === "done" ? "F" : e.status === "playing" ? (e.thru ? `thru ${e.thru} · playing` : "teeing off")
      : e.status === "withdrew" ? `WD (thru ${e.thru})` : `DNF (thru ${e.thru})`;
    const cls = e.toPar < 0 ? "under" : e.toPar > 0 ? "over" : "";
    const dim = e.status === "withdrew" || e.status === "dnf" ? ' class="muted"' : "";
    return `<tr${dim}><td class="num">${place}</td><td>${escapeHtml(e.name)}</td>` +
      (showDiff ? `<td>${DIFF_NAMES[e.difficulty] || ""}</td>` : "") +
      `<td class="num ${e.thru ? cls : ""}">${e.thru ? fmtPar(e.toPar) : "-"}</td><td>${status}</td><td class="num">${e.thru ? e.total : ""}</td>` +
      (key ? `<td><button class="x" data-id="${e.id}" title="Take ${escapeHtml(e.name)}'s card off the board" aria-label="Remove ${escapeHtml(e.name)}">×</button></td>` : "") + "</tr>";
  });
  $("tour-board").innerHTML = `<tr><th></th><th>Player</th>${showDiff ? "<th>Difficulty</th>" : ""}<th class="num">To par</th><th></th><th class="num">Total</th>${key ? "<th></th>" : ""}</tr>` +
    (rows.length ? rows.join("") : `<tr><td class="empty" colspan="7">No cards yet. Be the first to tee off.</td></tr>`);
  for (const b of $("tour-board").querySelectorAll("button.x")) b.onclick = () =>
    S.socket.emit("t-remove", { code: t.code, hostKey: key, id: b.dataset.id }, (r) => { if (!r.ok) $("tour-msg").textContent = "Could not remove that card."; });
}

$("btn-tours").onclick = () => { unlockAudio(); showTourPick(); };
$("btn-builder").onclick = () => {
  unlockAudio();
  $("screen-title").classList.add("hidden");
  openBuilder({ courses: () => S.courses, refreshCourses, loadCourse, startFile: $("course").value,
                onBack: (file) => { $("screen-title").classList.remove("hidden"); if (file) { $("course").value = file; S.menuBg = null; loadMenuBackground(); } } });
};
$("btn-tour-back").onclick = () => { S.tour = null; const u = new URL(location.href); u.searchParams.delete("tour"); history.replaceState(null, "", u); toTitle(""); };
$("btn-tour-other").onclick = () => showTourPick();
$("btn-tour-open").onclick = () => {
  const code = $("tour-code").value.trim();
  if (!code) { $("tour-msg").textContent = "Type the tournament code."; return; }
  openTour(code);
};
$("tour-code").addEventListener("keydown", (e) => { if (e.key === "Enter") $("btn-tour-open").click(); });
$("btn-tour-create").onclick = () => {
  const settings = { weather: $("tour-weather").value, wind: $("tour-wind").value, greens: $("tour-greens").value, firmness: $("tour-firm").value, distance: $("tour-distance").value };
  connect().emit("t-create", { name: $("tour-name").value, course: $("tour-course").value, settings, difficulty: $("tour-diff").value }, (r) => {
    if (!r.ok) { $("tour-msg").textContent = r.error; return; }
    localStorage.setItem(TOUR_KEYS, JSON.stringify({ ...tourKeys(), [r.tournament.code]: r.hostKey }));
    showTourBoard(r.tournament);
    openTour(r.tournament.code);   // also starts live updates
  });
};
$("btn-tour-copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("tour-link").value); $("tour-msg").textContent = "Link copied."; }
  catch { $("tour-link").select(); }
};
$("btn-tour-play").onclick = () => {
  unlockAudio();
  if (!S.tour) return;
  connect().emit("create", { names: names(), difficulty: difficulty(), tournament: S.tour.code }, (r) => {
    if (!r.ok) { $("tour-msg").textContent = r.error; return; }
    saveSession(r);
  });
};
$("btn-tour-delete").onclick = () => {
  const b = $("btn-tour-delete"), t = S.tour;
  if (!t) return;
  if (b.textContent !== "Click again to delete it for everyone") { b.textContent = "Click again to delete it for everyone"; return; }
  S.socket.emit("t-delete", { code: t.code, hostKey: tourKeys()[t.code] }, (r) => {
    if (!r.ok) { $("tour-msg").textContent = "Could not delete it."; return; }
    const k = tourKeys(); delete k[t.code]; localStorage.setItem(TOUR_KEYS, JSON.stringify(k));
    showTourPick(); $("tour-msg").textContent = `${t.name} was deleted.`;
  });
};
