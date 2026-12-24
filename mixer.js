// ミキサー。パートごとのソロ、消音、音量と、鳴っている音の表示。
import { instrumentTitle, tr } from './i18n.js';

const CHUNK = 4, AHEAD = 8;                                  // 一度に読む長さと、先に読んでおく長さ(秒)
const KNEE = 0.9;                                            // これより大きい音は、割れないように丸める。audio.py と同じ
const soft = v => { const a = Math.abs(v); return a <= KNEE ? v : Math.sign(v) * (KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE))); };

// パートごとの音を重ねて鳴らす。全部を載せると1GBを超える曲があるので、数秒ずつ読んでつなぐ
export class Desk {
  constructor(ctx, out, { v, rate, gain, stems }) {
    Object.assign(this, { ctx, v, rate, stems, live: new Set(), run: null });
    const shape = this.shape = ctx.createWaveShaper(); this.bus = ctx.createGain(); this.bus.gain.value = gain / 4;      // 4倍の大きさまで受ける
    shape.curve = Float32Array.from({ length: 8001 }, (_, i) => soft((i / 4000 - 1) * 4)); this.bus.connect(shape).connect(out);
    this.strips = stems.map(() => { const g = ctx.createGain(); g.connect(this.bus); return g; });
    this.end = Math.max(...stems.map(s => s.frames));
  }
  set(levels, now = false) { levels.forEach((v, i) => { const g = this.strips[i].gain; if (now) g.value = v; else g.setTargetAtTime(v, this.ctx.currentTime, 0.015); }); }
  load(p) { return this.read(Math.round(p * this.rate)); }
  read(from) {                                               // 読めなかったところは無音にする
    const n = CHUNK * this.rate;
    return Promise.all(this.stems.map(async (s, k) => {
      const a = Math.max(0, from), b = Math.min(from + n, s.frames); if (a >= b) return null;
      try {
        const d = new Int16Array(await s.read(a, b - a)); if (!d.some(x => x)) return null;
        const buffer = this.ctx.createBuffer(2, n, this.rate);
        for (const c of [0, 1]) { const out = buffer.getChannelData(c); for (let i = 0, o = a - from; 2 * i < d.length; i++) out[o + i] = d[2 * i + c] / 32768; }
        return buffer;
      } catch (e) { console.error(e, k); return null; }
    }));
  }
  put(buffers, at) {
    const late = Math.max(0, this.ctx.currentTime + 0.01 - at); if (late >= CHUNK) return;
    buffers.forEach((b, i) => {
      if (!b) return;
      const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.strips[i]); this.live.add(s);
      s.onended = () => { s.disconnect(); this.live.delete(s); }; s.start(at + late, late);
    });
  }
  async begin(at, p, first) {                                // first は、load(p) で読んだもの
    const run = this.run = {}, from = Math.round(p * this.rate); this.put(first, at);
    for (let k = 1; from + k * CHUNK * this.rate < this.end; k++) {
      const due = at + k * CHUNK;
      while (this.run === run && this.ctx.currentTime < due - AHEAD) await new Promise(ok => setTimeout(ok, 500));
      if (this.run !== run) return;
      const next = await this.read(from + k * CHUNK * this.rate);
      if (this.run !== run) return;
      this.put(next, due);
    }
  }
  stop(at = 0) { this.run = null; for (const s of this.live) try { s.stop(at); } catch { /* もう終わっている */ } }
}

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const KEYS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const DRUMS = { 35: 'Kick', 36: 'Kick', 37: 'Rim', 38: 'Snare', 39: 'Clap', 40: 'Snare', 41: 'Tom', 42: 'Hi-hat', 43: 'Tom', 44: 'Hi-hat', 45: 'Tom', 46: 'Hi-hat', 47: 'Tom', 48: 'Tom', 49: 'Crash', 50: 'Tom', 51: 'Ride', 52: 'Crash', 53: 'Ride', 55: 'Crash', 57: 'Crash', 59: 'Ride' };
const noteName = (p, drums) => drums ? tr(DRUMS[p] || 'Percussion') : KEYS[p % 12] + (Math.floor(p / 12) - 1);
const FADE = 0.22, MAX = 1.5;                                // 鳴り終えた印を消すまでの秒数、音量の上限

export class Mixer {
  constructor({ box, status, reset, api, player, toast, point, changed }) {
    Object.assign(this, { box, status, resetButton: reset, api, player, toast, onchange: changed, marks: new Map(), rows: [], open: false, able: true, waiting: null, key: null });
    reset.onclick = () => { this.clear(); };
    // 指した行のパート。指で触る画面では、音量を動かすたびに視点が飛ばないよう何もしない
    // 指した行は、背景を明るくして、どの楽器に寄っているかを示す
    const hover = id => { for (const r of this.rows) r.node.classList.toggle('aim', r.id === id); point(id); };
    box.onpointerover = e => { if (e.pointerType !== 'touch') hover(this.rows.find(r => r.node.contains(e.target))?.id ?? null); };
    box.onpointerleave = () => hover(null);
  }
  mark(id) { if (!this.marks.has(id)) this.marks.set(id, { solo: false, mute: false, gain: 1 }); return this.marks.get(id); }
  level(id) { const m = this.marks.get(id), any = [...this.marks.values()].some(x => x.solo); return m ? m.mute || any && !m.solo ? 0 : m.gain : any ? 0 : 1; }
  get active() { return [...this.marks.values()].some(m => m.solo || m.mute || m.gain !== 1); }

  // ---- 音 ----
  // 分けた音は、元の合成を分けただけなので、何も変えていないうちは1本の音のままでよい
  async prepare(loaded = false) {                             // loaded は、曲の音の用意が終わった直後
    const p = this.player; if (loaded) { this.able = !!p.url; this.show(); }
    if (!this.able || !(this.open || this.active) || !p.url || p.held) return;
    const token = this.waiting = {}, url = p.url; this.say('Preparing the tracks…');
    try {
      const r = await this.api('/api/stems'); if (this.waiting !== token || p.url !== url) return;
      this.able = !!r.stems;
      if (r.stems && p.desk?.v !== r.v) { for (const [k, s] of r.stems.entries()) s.read ||= (at, n) => this.api(`/api/stems/file?v=${r.v}&k=${k}&at=${at}&n=${n}`); this.ready = r; } else if (r.stems) this.ready = r;
      this.waiting = null; this.show(); this.apply();
    } catch (e) { if (this.waiting === token) { this.waiting = null; this.show(); this.toast(e.message, { bad: true }); } }
  }
  apply() {
    const p = this.player, r = this.ready;
    if (r && p.desk?.v !== r.v && (this.active || p.desk)) {
      const d = new Desk(p.open(), p.gain, r), old = p.desk; d.set(r.stems.map(s => this.level(s.part)), true); p.use(d);
      if (old) setTimeout(() => old.shape.disconnect(), 2000);
    } else p.desk?.set(p.desk.stems.map(s => this.level(s.part)));
  }
  gains() { return this.active && this.ready ? this.ready.stems.map(s => this.level(s.part).toFixed(2)).join() : null; }

  // ---- 画面 ----
  forget() { this.marks.clear(); this.waiting = this.ready = null; this.able = true; }          // 別の曲を開いた
  clear() { this.marks.clear(); this.show(); this.apply(); }
  changed() { this.show(); if (this.ready) this.apply(); else if (!this.waiting) this.prepare(); }
  load(info, options) {
    const ids = new Set(info.parts_info.map(p => p.part)), others = info.state.others;
    if (others) ids.add(null);
    for (const k of this.marks.keys()) if (!ids.has(k)) this.marks.delete(k);
    const notes = info.parts_info.map(() => []); for (const [t, d, p, i, v] of info.notes) notes[i].push([t, d, p, v]);
    this.rows = info.parts_info.map((p, i) => this.row(p.part, p.part, instrumentTitle(options.instruments.find(x => x.name === p.type) || { name: p.type, title: p.type.replaceAll('_', ' ') }), p, notes[i].sort((a, b) => a[0] - b[0])));
    if (others) this.rows.push(this.row(null, tr('Other notes'), tr('Not on stage'), { color: [0.5, 0.5, 0.5] }, []));
    this.box.replaceChildren(...this.rows.map(r => r.node)); this.show();
  }
  row(id, name, sub, { color, drums }, notes) {
    const top = Math.max(...color, 0.01), css = `rgb(${color.map(x => Math.round(255 * (0.25 + 0.75 * (x / top) ** 0.45))).join()})`;      // 時間の線と同じ色
    const flip = (k, text, title) => { const b = el('button', { className: `flip ${k}`, textContent: text, ariaLabel: title, title, onclick: () => { const m = this.mark(id); m[k] = !m[k]; this.changed(); } }); return b; };
    const solo = flip('solo', 'S', tr(`Solo ${name}`)), mute = flip('mute', 'M', tr(`Mute ${name}`)), dot = el('i'); dot.style.background = css;
    const gain = el('input', { type: 'range', min: 0, max: MAX, step: 0.05, value: 1, ariaLabel: tr(`Volume of ${name}`), oninput: () => { this.mark(id).gain = +gain.value; this.changed(); }, ondblclick: () => { this.mark(id).gain = 1; this.changed(); } });
    const canvas = el('canvas'), names = el('span', { className: 'names num' }), ps = notes.map(n => n[2]);
    let lo = Math.min(...ps), hi = Math.max(...ps); const wide = Math.max(0, 24 - (hi - lo)) / 2; lo = Math.floor(lo - wide); hi = Math.ceil(hi + wide);
    canvas.ariaHidden = true;
    const node = el('div', { className: 'strip' }, dot, el('span', { className: 'who', title: `${name}\n${sub}` }, name, el('small', { textContent: sub })), canvas, names, solo, mute, gain);
    return { id, node, solo, mute, gain, canvas, names, css, drums, notes, lo, hi, long: Math.max(0, ...notes.map(n => n[1])) + FADE, text: '', lit: true };
  }
  say(text) { this.status.textContent = text && tr(text); }
  show() {                                                   // 設定を画面に映す
    this.onchange();
    for (const r of this.rows) {
      const m = this.marks.get(r.id) || { solo: false, mute: false, gain: 1 };
      r.solo.ariaPressed = m.solo; r.mute.ariaPressed = m.mute; if (+r.gain.value !== m.gain) r.gain.value = m.gain;
      r.gain.title = `${Math.round(m.gain * 100)}%`; r.gain.ariaValueText = r.gain.title; r.node.classList.toggle('off', !this.level(r.id)); r.solo.disabled = r.mute.disabled = r.gain.disabled = !this.able;
    }
    this.resetButton.disabled = !this.active;
    this.say(this.waiting ? 'Preparing the tracks…' : this.able ? '' : 'This audio cannot be split into tracks');
  }
  draw(t) {
    if (!this.open) return;
    const k = devicePixelRatio;
    for (const r of this.rows) {
      let a = 0, b = r.notes.length; while (a < b) { const m = (a + b) >> 1; if (r.notes[m][0] <= t) a = m + 1; else b = m; }
      const on = new Map();
      for (let i = a - 1; i >= 0 && r.notes[i][0] > t - r.long; i--) { const [at, d, p, v] = r.notes[i], left = 1 - (t - at - d) / FADE; if (left > 0) on.set(p, Math.max(on.get(p) || 0, Math.min(1, left) * (0.4 + 0.6 * v))); }
      const text = [...new Set([...on.keys()].sort((x, y) => x - y).map(p => noteName(p, r.drums)))].join(' '); if (text !== r.text) r.names.textContent = r.text = text;
      const c = r.canvas, w = Math.round(c.clientWidth * k), h = Math.round(c.clientHeight * k), sized = c.width !== w || c.height !== h;
      if (!on.size && !r.lit && !sized || !w) continue;
      if (sized) { c.width = w; c.height = h; }
      r.lit = on.size > 0;
      const g = c.getContext('2d'), u = w / (r.hi - r.lo + 1); g.clearRect(0, 0, w, h);
      g.fillStyle = '#ffffff1c'; for (let p = Math.ceil(r.lo / 12) * 12; p <= r.hi; p += 12) g.fillRect(Math.round((p - r.lo) * u), 0, k, h);          // ドの位置
      g.fillStyle = r.css; for (const [p, v] of on) { g.globalAlpha = 0.25 + 0.75 * v; const x = (p - r.lo) * u, bw = Math.max(u, 3 * k); g.fillRect(x + (u - bw) / 2, h * (1 - v), bw, h * v); }
      g.globalAlpha = 1;
    }
  }
}
