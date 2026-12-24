// 鍵盤での演奏。手本の曲に高さごとに入っている動きと音を、弾いた瞬間から再生する。
const LEAD = 0.05, KIT = 1.4;                                // 発音の少し前の動きから始める。KITはドラム1打の長さ
const smooth = k => { const x = Math.min(1, Math.max(0, k)); return x * x * (3 - 2 * x); };
const near = (p, lo, hi) => { while (p < lo) p += 12; while (p > hi) p -= 12; return Math.max(lo, p); };       // 舞台にない高さは、同じ音名の鍵で代わりに動かす

export class Performer {
  constructor(engine, play, sound) {
    Object.assign(this, { engine, p: play, sound, voices: [], clock: 0, held: new Map(), later: new Set(), pedal: false, take: null, onkey: null });
    this.at = new Map([...Object.entries(play.notes), ...Object.entries(play.kit).map(([k, v]) => ['d' + k, v])]);
    this.prepare(engine.world); engine.live = (c, t) => this.value(c, t);
  }
  close() { this.quiet(); this.engine.live = null; }

  // ---- 動き ----
  // 曲線ごとに、どの音で動くかを調べておく。舞台装置は手本の時刻では動かさず、光だけを音に合わせる
  prepare(w) {
    const group = []; let g = -1;
    w.head.parts.forEach(([, , parent], i) => { if (parent < 0) g++; group[i] = g; });
    const spans = [...this.at].map(([k, t]) => [k, t - LEAD, t + (k[0] === 'd' ? KIT : this.p.hold + this.p.tail)]);
    const scan = (c, mode, snap = false) => {
      c.mode = mode; c.snap = snap; c.moves = new Set();
      if (mode === 'still') return;
      const { f, at, n } = c, q = (i, k) => f[at + i * 5 + k];
      for (const [key, a, b] of spans) {
        let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (q(m, 0) <= a) lo = m + 1; else hi = m; }
        const v = c.value(a); let on = Math.abs(c.value(b) - v) > 1e-4;
        for (let i = lo; !on && i < n && q(i, 0) < b; i++) on = Math.abs(q(i, 1) - v) > 1e-4 || Math.abs(q(i, 3)) > 1e-3 || Math.abs(q(i, 4)) > 1e-3;
        if (on) c.moves.add(key);
      }
    };
    for (const [p, prop, , c] of w.poses) scan(c, group[p] ? 'mix' : 'still', prop === 0);
    for (const [p, , , c] of w.colors) scan(c, group[p] ? 'mix' : 'max');
    // 音の前に置き場所だけを変えてある部品(球など)は、同じ部品のほかの動きと一緒に読む
    const mine = new Map(), rest = this.p.quiet[0];
    for (const [p, , , c] of [...w.poses, ...w.colors]) if (group[p]) { if (!mine.has(p)) mine.set(p, []); mine.get(p).push(c); }
    for (const cs of mine.values()) for (const [key, a] of spans) if (cs.some(c => c.moves.has(key))) for (const c of cs) if (Math.abs(c.value(a) - c.value(rest)) > 1e-4) c.moves.add(key);
    for (const l of w.lights) for (const [prop, , c] of l.tracks) scan(c, prop === 'energy' ? 'max' : 'still');
  }

  value(c, t) {
    let v = c.value(t);
    if (!c.moves || c.mode === 'still') return v;
    for (const o of this.voices) {
      if (!c.moves.has(o.key)) continue;
      const x = c.value(o.at + o.s);
      if (c.mode === 'max') v = Math.max(v, v + (x - v) * o.w);
      else if (c.snap && Math.abs(x - v) > 0.8) { if (o.w > 0.3) v = x; }              // 球などの瞬間移動は、間を通さない
      else v += (x - v) * o.w;
    }
    return v;
  }

  // 1コマ進めて、舞台装置の時刻を返す。無音の区間を行き来する
  step(dt) {
    this.clock += dt;
    const { hold, tail, sustain, quiet: [a, b] } = this.p, from = 0.35 * hold, to = 0.9 * hold, u = this.clock % (2 * (b - a));
    for (const o of this.voices) {
      const drum = o.key[0] === 'd';
      o.age += dt; o.s += dt * o.dir;
      if (!drum && (sustain || !o.free)) {                   // 押している間は、鳴っている所を行き来する。減っていく音は、鳴り終わる前で待つ
        if (!sustain) o.s = Math.min(o.s, to);
        else if (o.s > to) { o.s = 2 * to - o.s; o.dir = -1; } else if (o.dir < 0 && o.s < from) { o.s = 2 * from - o.s; o.dir = 1; }
      }
      if (o.free) o.gone += o.age > 0.3 ? dt : 0;
      const left = drum ? (KIT - o.s) / 0.35 : Math.min(1 - o.gone / (sustain ? 0.35 : 0.9), (hold + tail - o.s) / 0.35);
      o.w = smooth(o.age / LEAD) * smooth(left); o.done = left <= 0;
    }
    this.voices = this.voices.filter((o, i) => !o.done && !this.voices.some((q, j) => j > i && q.key === o.key && q.age > LEAD));
    this.sound?.tick();
    return a + (u < b - a ? u : 2 * (b - a) - u);
  }

  // ---- 弾く ----
  down(pitch, vel = 100, drum = false) {
    const id = (drum ? 'd' : '') + pitch;
    if (this.held.has(id)) this.release(id);
    const key = drum ? 'd' + (this.p.kit[pitch] ? pitch : this.p.near[pitch]) : String(near(pitch, this.p.low, this.p.high)), at = this.at.get(key);
    const voice = at === undefined ? null : { key, at, s: -LEAD, dir: 1, age: 0, gone: 0, w: 0, free: drum };
    if (voice) { this.voices.push(voice); if (this.voices.length > 24) this.voices.shift(); }
    const note = this.take && { t: performance.now() / 1000 - this.take.t0, pitch, vel, drum };
    if (note) this.take.notes.push(note);
    this.later.delete(id); this.held.set(id, { voice, note, tone: this.sound?.start(pitch, vel, drum), pressed: true }); this.onkey?.();
  }
  up(pitch, drum = false) {
    const id = (drum ? 'd' : '') + pitch, h = this.held.get(id);
    if (!h) return;
    h.pressed = false; this.onkey?.();
    if (this.pedal && !drum) this.later.add(id); else this.release(id);
  }
  release(id) {
    const h = this.held.get(id); this.held.delete(id); this.later.delete(id);
    if (h.voice) h.voice.free = true;
    if (h.note) h.note.d = performance.now() / 1000 - this.take?.t0 - h.note.t || 0.1;
    if (h.tone) this.sound.stop(h.tone);
  }
  setPedal(on) { this.pedal = on; if (!on) for (const id of [...this.later]) this.release(id); }
  quiet() { for (const id of [...this.held.keys()]) this.release(id); this.onkey?.(); }

  // MIDI機器からの信号
  message([status, a, b]) {
    const kind = status >> 4, drum = (status & 15) === 9;
    if (kind === 9 && b) this.down(a, b, drum);
    else if (kind === 9 || kind === 8) this.up(a, drum);
    else if (kind === 11 && a === 64) this.setPedal(b >= 64);
    else if (kind === 11 && (a === 120 || a === 123)) this.quiet();
    else if (kind === 14) this.sound?.setBend(((b << 7 | a) - 8192) / 8192 * 2);
  }

  // ---- 記録 ----
  begin() { this.quiet(); this.take = { t0: performance.now() / 1000, notes: [] }; }
  end() { this.quiet(); const l = this.take?.notes || []; this.take = null; return l.map(n => [n.t, n.d ?? 0.1, n.pitch, n.vel, n.drum]); }
}

// 音。とびとびの高さの素材から、近いものを速さを変えて鳴らす
export class Sound {
  constructor() { this.ctx = null; this.tones = new Set(); this.bend = 0; this.volume = 0.9; }
  open() {
    if (!this.ctx) {
      const c = this.ctx = new AudioContext({ latencyHint: 'interactive' }), limit = c.createDynamicsCompressor();
      this.out = c.createGain(); this.out.gain.value = this.volume * 0.5; limit.threshold.value = -9; limit.ratio.value = 8; this.out.connect(limit).connect(c.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }
  async load(url, play) {
    this.play = play;
    if (url === this.url) return;
    this.url = url; this.buffer = null;
    if (!url) return;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Could not load the sound samples');
    const b = await this.open().decodeAudioData(await res.arrayBuffer());
    if (this.url === url) this.buffer = b;
  }
  setVolume(v) { this.volume = v; if (this.ctx) this.out.gain.setTargetAtTime(v * 0.5, this.ctx.currentTime, 0.02); }
  setBend(v) { this.bend = v; for (const t of this.tones) if (!t.drum) for (const n of t.nodes) n.src.playbackRate.setTargetAtTime(t.rate * 2 ** (v / 12), this.ctx.currentTime, 0.01); }
  start(pitch, vel, drum) {
    this.open();
    if (!this.buffer) return null;
    const s = this.play.sample, i = Math.round((Math.min(s.high, Math.max(s.low, pitch)) - s.low) / s.every);
    const at = drum ? s.kit[pitch] : i * s.step;
    if (at === undefined) return null;
    const t = { drum, at, rate: drum ? 1 : 2 ** ((pitch - s.low - i * s.every) / 12), level: (vel / 127) ** 1.6, nodes: [] };
    this.tones.add(t); this.node(t, 0, 0.002, drum ? 1.95 : s.step - 0.1);
    return t;
  }
  node(t, from, rise, length) {
    const c = this.ctx, src = c.createBufferSource(), gain = c.createGain(), now = c.currentTime;
    src.buffer = this.buffer; src.playbackRate.value = t.rate * (t.drum ? 1 : 2 ** (this.bend / 12)); src.connect(gain).connect(this.out);
    gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(t.level, now + rise);
    const n = { src, gain, from, began: now }; t.nodes.push(n); src.start(now, t.at + from, length - from);
    src.onended = () => { gain.disconnect(); t.nodes = t.nodes.filter(x => x !== n); if (!t.nodes.length) this.tones.delete(t); };
  }
  tick() {                                                   // 長く押したら、素材の中ほどへ重ねながら戻って鳴らし続ける
    if (!this.play?.sustain) return;
    const s = this.play.sample, now = this.ctx?.currentTime;
    for (const t of this.tones) {
      const n = t.nodes.at(-1);
      if (t.drum || t.off || !n || n.from + (now - n.began) * n.src.playbackRate.value < s.hold - 0.7) continue;
      n.gain.gain.cancelScheduledValues(now); n.gain.gain.setValueAtTime(t.level, now); n.gain.gain.linearRampToValueAtTime(0, now + 0.4); n.src.stop(now + 0.45);
      this.node(t, 1.5, 0.4, s.step - 0.1);
    }
  }
  stop(t) {
    t.off = true;
    if (t.drum || this.play.ring) return;
    const now = this.ctx.currentTime;
    for (const n of t.nodes) { n.gain.gain.cancelScheduledValues(now); n.gain.gain.setTargetAtTime(0, now, this.play.sustain ? 0.07 : 0.1); n.src.stop(now + 0.8); }
  }
}

// PCのキーを、鍵盤とドラムに割り当てる。[キーの位置, 半音]
export const KEYS = Object.fromEntries([...'ZSXDCVGBHNJM'].map((k, i) => ['Key' + k, i]).concat(['KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU', 'KeyI'].map((k, i) => [k, i + 12])));
export const PADS = [[36, 'Kick', 'Digit1'], [38, 'Snare', 'Digit4'], [42, 'Hi-hat', 'Digit8'], [46, 'Open', 'Digit9'], [45, 'Low tom', 'KeyO'], [50, 'High tom', 'KeyP'], [49, 'Crash', 'Digit0'], [51, 'Ride', 'Minus']];
const BLACK = new Set([1, 3, 6, 8, 10]);

// 画面の鍵盤。押している鍵を光らせ、指やマウスで弾けるようにする
export class Keyboard {
  constructor(canvas, performer, low, high) {
    Object.assign(this, { canvas, performer, low, high, base: 60, touch: new Map() });
    const hit = e => { const r = canvas.getBoundingClientRect(); return this.pick((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); };
    const lift = e => { const p = this.touch.get(e.pointerId); if (p !== undefined) { this.performer.up(p); this.touch.delete(e.pointerId); } };
    canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); const [p, y] = hit(e); if (p === null) return; this.touch.set(e.pointerId, p); this.performer.down(p, Math.round(60 + 60 * y)); };
    canvas.onpointermove = e => { if (!this.touch.has(e.pointerId)) return; const [p, y] = hit(e); if (p !== null && p !== this.touch.get(e.pointerId)) { lift(e); this.touch.set(e.pointerId, p); this.performer.down(p, Math.round(60 + 60 * y)); } };
    canvas.onpointerup = canvas.onpointercancel = lift;
  }
  boxes() {
    const out = [], white = []; for (let p = this.low; p <= this.high; p++) if (!BLACK.has(p % 12)) white.push(p);
    const w = 1 / white.length; let k = 0;
    for (let p = this.low; p <= this.high; p++) if (BLACK.has(p % 12)) out.push([p, k * w - 0.31 * w, 0.62 * w, 0.62]); else out.push([p, k++ * w, w, 1]);
    return out.sort((a, b) => b[3] - a[3]);
  }
  pick(x, y) { const b = this.boxes().findLast(([, l, w, h]) => x >= l && x < l + w && y < h); return b && y >= 0 ? [b[0], Math.min(1, Math.max(0, y / b[3]))] : [null, 0]; }
  draw() {
    const c = this.canvas, k = devicePixelRatio, w = c.width = Math.max(1, c.clientWidth * k), h = c.height = Math.max(1, c.clientHeight * k), g = c.getContext('2d');
    const names = new Map(Object.entries(KEYS).map(([code, i]) => [this.base + i, code.replace(/Key|Digit/, '')])); names.delete(undefined);
    g.textAlign = 'center'; g.font = `${11 * k}px system-ui, sans-serif`;
    for (const [p, x, bw, bh] of this.boxes()) {
      const on = this.performer.held.get(String(p))?.pressed, black = bh < 1;
      g.fillStyle = on ? '#f2b55c' : black ? '#1b1c1f' : '#e6e3dc'; g.fillRect(x * w + (black ? 0 : 0.5 * k), 0, bw * w - (black ? 0 : k), bh * h);
      if (bw * w < 12 * k) continue;
      g.fillStyle = on ? '#1c1408' : black ? '#a5a39e' : '#6a6862'; if (names.has(p)) g.fillText(names.get(p), (x + bw / 2) * w, bh * h - 8 * k);
    }
  }
}
