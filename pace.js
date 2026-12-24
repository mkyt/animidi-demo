// 描く大きさの調節。遅いときは解像度を下げ、余裕が続けば戻す。
const FLOOR = 0.5, STEP = 0.85, SAMPLES = 45;

export class Pace {
  constructor(engine) { this.engine = engine; this.reset(); }
  reset() { Object.assign(this, { frames: [], slow: 0, raised: 0, calm: 0, ceiling: 1, before: null, steady: 0 }); this.engine.scale = 1; }
  // dt は前の1枚からの時間。45枚ごとに、その中央の値[ms]を返す
  frame(dt, now) {
    if (dt > 400) return null;
    this.frames.push(dt); if (this.frames.length < SAMPLES) return null;
    const e = this.engine, ms = [...this.frames].sort((a, b) => a - b)[SAMPLES >> 1]; this.frames = [];
    if (ms < 21) this.steady = 0;
    this.slow = ms > Math.max(21, this.steady * 1.1) ? this.slow + 1 : 0;
    if (this.slow >= 2) {
      this.slow = 0;
      if (e.scale > FLOOR) {
        this.before ||= { ms, scale: e.scale };
        e.scale = Math.max(FLOOR, e.scale * STEP); if (now - this.raised < 6000) this.ceiling = e.scale; this.raised = 0; this.calm = now;
      } else if (this.before && ms > this.before.ms * 0.93) {
        // 下げ切っても速くならない。省電力で30fpsに抑えられているときなど。粗くするだけ損なので、元の大きさに戻す
        e.scale = this.before.scale; this.steady = ms; this.before = null;
      }
    } else if (ms < 17.5) {
      this.before = null;
      if (e.scale < this.ceiling && now - this.calm > 8000) { e.scale = Math.min(1, e.scale / STEP); this.raised = this.calm = now; }
    }
    return ms;
  }
}
