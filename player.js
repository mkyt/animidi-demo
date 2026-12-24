// 音と時刻。時刻は AudioContext の時計から取り、耳に届く瞬間に合わせる。
export class Player {
  constructor() { this.ctx = null; this.buffer = null; this.offset = 0; this.t = 0; this.t0 = 0; this.t1 = 1; this.playing = false; this.volume = 0.9; this.url = null; this.pending = null; this.held = false; this.desk = null; this.old = null; this.run = null; this.makeDesk = null; this.onstop = null; }      // makeDesk: 少しずつ読む音から Desk を作る。onstop: 電話などで音が止められたとき
  range(t0, t1) { this.t0 = t0; this.t1 = t1; if (this.t < t0 || this.t > t1) this.seek(t0); }
  open() {
    if (!this.ctx) { this.ctx = new AudioContext({ latencyHint: 'playback', sampleRate: 48000 }); this.gain = this.ctx.createGain(); this.gain.gain.value = this.volume; this.gain.connect(this.ctx.destination);
      try { if (globalThis.navigator?.audioSession) navigator.audioSession.type = 'playback'; } catch { /* 古いSafari */ }       // iPhoneの消音スイッチが入っていても、音楽アプリと同じく鳴らす
      let ran = false; this.ctx.onstatechange = () => { if (this.ctx.state === 'running') ran = true; else if (ran && this.playing) this.onstop?.(); };
    }
    return this.ctx;
  }
  // iPhoneでは、指で触れた処理の中で動かし始めないと、音も時計も動かない。曲の用意は長いので、触れたときに済ませておく
  unlock() { const c = this.open(); if (c.state !== 'running') c.resume().catch(() => {}); }
  // 音の用意ができるまで、時刻を止めて待つ。先に進めると、曲の頭が無音になる。
  hold() { if (this.held) return; this.t = this.now(); this.held = true; this.stop(); }
  release() { if (!this.held) return; this.held = false; if (this.playing) this.start(); }
  async load(find, fresh = false) {                          // find は音のありかを返す。合成に数秒かかることがある。fresh は、別の曲を開いたとき
    const token = this.token = {};
    if (fresh) this.hold();
    try {
      const { url, offset = 0, get } = await find();         // get は、ファイルを読む代わりに音を作る
      if (this.token !== token) return;
      if (url !== this.url || offset !== this.offset) {
        this.hold(); this.desk?.shape?.disconnect(); this.buffer = this.desk = null; this.url = url; this.offset = offset;
        this.pending = !url ? null : get ? get(this.open().sampleRate) : this.read(url);
      }
      const buffer = await this.pending;                     // 読み込みの途中で設定が変わっても、同じ音なら続きを待つ
      if (this.token === token) { if (!buffer?.stems) this.buffer = buffer; else this.desk ||= this.makeDesk(buffer); }
    } catch (e) {
      if (this.token !== token) return;
      if (this.held) { this.url = this.pending = this.buffer = null; }
      if (e.name !== 'AbortError') throw e;
    } finally { if (this.token === token) this.release(); }  // 失敗したときは、音なしで進める
  }
  async read(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Could not load the audio');
    return this.open().decodeAudioData(await res.arrayBuffer());
  }
  setVolume(v) { this.volume = v; if (this.gain) this.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }
  stop() { this.run = null; this.desk?.stop(); this.old?.stop(); this.old = null; if (this.node) { this.node.onended = null; try { this.node.stop(); } catch { /* まだ始まっていない */ } this.node.disconnect(); this.node = null; } }
  start() {
    if (this.held) return;
    const c = this.ctx; this.stop(); this.from = this.t; this.at = c.currentTime + 0.06;
    const run = this.run = {}, desk = this.desk;
    if (desk) {                                              // 最初の部分を読み終えるまで、時刻を止めて待つ
      const p = this.t + this.offset; this.at = Infinity;
      desk.load(p).then(first => { if (this.run === run) { this.at = c.currentTime + 0.06; desk.begin(this.at, p, first); } });
      return;
    }
    if (!this.buffer) return;
    const n = this.node = c.createBufferSource(), p = this.t + this.offset; n.buffer = this.buffer; n.connect(this.gain);
    if (p >= 0) { if (p < this.buffer.duration) n.start(this.at, p); } else n.start(this.at - p, 0);
  }
  // パートごとの音(mixer.js の Desk)に替える。同じ時刻の続きを先に読み、途切れずに入れ替える
  async use(desk) {
    const from = this.desk, c = this.ctx, run = this.run; this.desk = desk;
    if (!this.playing || this.held) return;
    if (!run || this.at === Infinity) { this.old = from; this.start(); return; }
    const at = c.currentTime + 0.5, p = this.from + this.offset + at - this.at; this.old = from;
    const first = await desk.load(p);
    if (this.run !== run || this.desk !== desk) return;
    if (c.currentTime > at - 0.03) { this.t = this.now(); this.start(); return; }
    from?.stop(at); try { this.node?.stop(at); } catch { /* 音がまだ無い */ }
    desk.begin(at, p, first);
  }
  async play() { this.open(); if (this.t >= this.t1 - 0.05) this.t = this.t0; this.playing = true; await Promise.race([this.ctx.resume(), new Promise(ok => setTimeout(ok, 1500))]); if (this.playing) this.start(); }      // 許しが出るまで resume が終わらないことがあるので、待ち続けない
  pause() { if (!this.playing) return; this.t = this.now(); this.playing = false; this.stop(); }
  seek(t) { this.t = Math.min(this.t1, Math.max(this.t0, t)); if (this.playing) this.start(); }
  now() {
    if (!this.playing || this.held) return this.t;
    const c = this.ctx, s = c.getOutputTimestamp?.();
    let heard = c.currentTime - (c.outputLatency || c.baseLatency || 0);
    if (s?.contextTime > 0) { const e = s.contextTime + (performance.now() - s.performanceTime) / 1000; if (Math.abs(e - heard) < 0.5) heard = e; }
    return Math.min(this.t1, Math.max(this.from, this.from + heard - this.at));
  }
}
