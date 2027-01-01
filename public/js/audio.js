// Tiny synthesized sound effects, plus a few recorded clips (public/sounds).
let ctx = null;
const CLIP_FILES = ["devastate_brutal", "GL", "left_shoulder", "pos", "loins", "oof", "hat_flew_off", "top_came_off",
  "reckless_driving", "punch_yo_mama", "monkey_nuts", "lack_of_respect", "attention_getter", "near", "whip", "tbone"];
const clipBuf = {};
let clipsLoading = false, current = null;
function loadClips() {
  if (clipsLoading || !ctx) return;
  clipsLoading = true;
  for (const k of CLIP_FILES)
    fetch(`/sounds/${k}.mp3`).then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no)))
      .then(buf => { clipBuf[k] = buf; }).catch(() => {});
}
// stop the clip that's playing, if any
export function stopClip() {
  if (current) { try { current.stop(); } catch (e) {} current = null; }
}
// Play one recorded clip: a name, or a list to pick one from at random.  Only one clip plays
// at a time (a new one cuts off the last).  False if none is loaded yet, so the caller can fall back.
export function playClip(names, vol = 1) {
  if (!ctx || ctx.state !== "running") return false;
  const ready = [].concat(names).filter(n => clipBuf[n]);
  if (!ready.length) return false;
  if (current) { try { current.stop(); } catch (e) {} current = null; }
  const src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = clipBuf[ready[Math.floor(Math.random() * ready.length)]]; g.gain.value = vol;
  src.connect(g).connect(ctx.destination);
  src.onended = () => { if (current === src) current = null; };
  src.start(); current = src;
  return true;
}

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
  }
  if (ctx.state === "suspended") ctx.resume();
  loadClips();
}

function noiseBuffer(sec) {
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function noise(sec, filterType, freq, gainEnv) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(sec);
  const f = ctx.createBiquadFilter();
  f.type = filterType; f.frequency.value = freq;
  const g = ctx.createGain();
  gainEnv(g.gain, ctx.currentTime);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start();
}

function tone(freq, sec, vol = 0.2, type = "sine", delay = 0) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  const t = ctx.currentTime + delay;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + sec + 0.02);
}

export function play(name) {
  if (!ctx || ctx.state !== "running") return;
  switch (name) {
    case "tick": tone(900, 0.05, 0.15); break;
    case "boom":
      tone(70, 0.6, 0.6, "sawtooth"); tone(45, 0.8, 0.5, "sine");
      noise(0.5, "lowpass", 500, (g, t) => { g.setValueAtTime(0.9, t); g.exponentialRampToValueAtTime(0.001, t + 0.5); });
      break;
    case "fanfare": [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.4]].forEach(([f, d]) => tone(f, 0.25, 0.18, "square", d)); break;
    case "hit":
      tone(1800, 0.06, 0.25, "triangle");
      noise(0.08, "highpass", 1500, (g, t) => { g.setValueAtTime(0.5, t); g.exponentialRampToValueAtTime(0.001, t + 0.08); });
      break;
    case "whoosh":
      noise(0.35, "bandpass", 700, (g, t) => { g.setValueAtTime(0.001, t); g.linearRampToValueAtTime(0.5, t + 0.17); g.linearRampToValueAtTime(0.001, t + 0.35); });
      break;
    case "cup": [[1200, 0], [900, 0.07], [1500, 0.13], [700, 0.2]].forEach(([f, d]) => tone(f, 0.06, 0.2, "sine", d)); break;
    case "splash":
      noise(0.6, "lowpass", 900, (g, t) => { g.setValueAtTime(0.7, t); g.exponentialRampToValueAtTime(0.001, t + 0.6); });
      break;
    case "rattle":   // the ball clattering off the back of the cup
      [[520, 0], [380, 0.05], [610, 0.09]].forEach(([f, d]) => tone(f, 0.05, 0.22, "triangle", d));
      noise(0.12, "bandpass", 1800, (g, t) => { g.setValueAtTime(0.3, t); g.exponentialRampToValueAtTime(0.001, t + 0.12); });
      break;
    case "tree":
      noise(0.3, "highpass", 2500, (g, t) => { g.setValueAtTime(0.35, t); g.exponentialRampToValueAtTime(0.001, t + 0.3); });
      break;
  }
}
