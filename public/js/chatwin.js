// Floating chat window for the game screen: drag it by its title bar,
// resize it from the corner handle, minimize it to a bar or close it.
// Position and size are stored as fractions of the game area, so the
// window keeps its place when the browser window changes size, and they
// are remembered between games.

const KEY = "fw386-chatwin";
const MIN_W = 200, MIN_H = 130;

export class ChatWindow {
  constructor({ stage, onSend, colorFor }) {
    this.stage = stage;
    this.onSend = onSend;
    this.colorFor = colorFor;
    this.el = document.getElementById("chatwin");
    this.log = document.getElementById("cw-log");
    this.input = document.getElementById("cw-input");
    this.badge = document.getElementById("cw-unread");
    this.unread = 0;
    const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
    this.box = { x: 0.27, y: 0.5, w: 0.36, h: 0.27, ...saved.box };
    this.open = saved.open ?? false;
    this.min = saved.min ?? false;
    this.enabled = false;   // only on the course, not on the title screen or lobby

    document.getElementById("cw-min").onclick = () => this.setMin(!this.min);
    document.getElementById("cw-close").onclick = () => this.setOpen(false);
    document.getElementById("cw-send").onclick = () => this.send();
    this.input.addEventListener("keydown", (e) => {
      e.stopPropagation();   // typing never swings the club
      if (e.key === "Enter") this.send();
      else if (e.key === "Escape") this.input.blur();
    });
    this._drag(document.getElementById("cw-head"), "move");
    this._drag(document.getElementById("cw-grip"), "resize");
    document.getElementById("cw-head").addEventListener("dblclick", (e) => {
      if (e.target.closest("button")) return;
      this.setMin(!this.min);
    });
    window.addEventListener("resize", () => this.layout());
    this.render();
  }

  save() { localStorage.setItem(KEY, JSON.stringify({ box: this.box, open: this.open, min: this.min })); }

  get visible() { return this.enabled && this.open; }
  get showingLog() { return this.visible && !this.min; }

  setEnabled(on) { this.enabled = on; this.render(); }
  setOpen(on) { this.open = on; if (on) this.min = false; this.save(); this.render(); }
  setMin(on) { this.min = on; this.save(); this.render(); if (!on) this.focus(); }

  // Chat button / T key: open (or restore) and put the cursor in the box.
  summon() {
    if (!this.open || this.min) { this.open = true; this.min = false; this.save(); this.render(); }
    this.focus();
  }
  focus() { setTimeout(() => this.input.focus(), 0); }

  send() {
    const t = this.input.value.trim();
    if (t) this.onSend(t);
    this.input.value = "";
  }

  setMessages(list) {
    this.log.innerHTML = "";
    for (const m of list) this._append(m);
    this.unread = 0;
    this.render();
  }

  add(m) {
    this._append(m);
    if (!this.showingLog) this.unread++;
    this.render();
  }

  _append(m) {
    const row = document.createElement("div");
    const who = document.createElement("b");
    who.textContent = m.from + ": ";
    who.style.color = this.colorFor(m.color || 0);
    row.append(who, document.createTextNode(m.text));
    this.log.append(row);
    while (this.log.children.length > 60) this.log.firstChild.remove();
    this.log.scrollTop = this.log.scrollHeight;
  }

  render() {
    this.el.classList.toggle("hidden", !this.visible);
    this.el.classList.toggle("min", this.min);
    if (this.showingLog) this.unread = 0;
    this.badge.textContent = String(this.unread);
    this.badge.classList.toggle("hidden", this.unread === 0);
    document.getElementById("cw-min").textContent = this.min ? "▢" : "–";
    document.getElementById("cw-min").setAttribute("aria-label", this.min ? "Restore chat" : "Minimize chat");
    this.layout();
    if (this.showingLog) this.log.scrollTop = this.log.scrollHeight;
  }

  layout() {
    const r = this.stage.getBoundingClientRect();
    if (!r.width) return;
    const b = this.box;
    b.w = Math.min(Math.max(b.w, MIN_W / r.width), 1);
    b.h = Math.min(Math.max(b.h, MIN_H / r.height), 1);
    b.x = Math.min(Math.max(b.x, 0), 1 - b.w);
    b.y = Math.min(Math.max(b.y, 0), 1 - (this.min ? 32 / r.height : b.h));
    Object.assign(this.el.style, {
      left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`,
      height: this.min ? "auto" : `${b.h * 100}%`,
    });
  }

  _drag(handle, kind) {
    handle.addEventListener("pointerdown", (e) => {
      if (kind === "move" && e.target.closest("button")) return;
      e.preventDefault();
      e.stopPropagation();
      const r = this.stage.getBoundingClientRect();
      const start = { px: e.clientX, py: e.clientY, ...this.box };
      handle.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const dx = (ev.clientX - start.px) / r.width, dy = (ev.clientY - start.py) / r.height;
        if (kind === "move") { this.box.x = start.x + dx; this.box.y = start.y + dy; }
        else { this.box.w = start.w + dx; this.box.h = start.h + dy; }
        this.layout();
      };
      const up = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
        this.save();
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
  }
}
