// 場面の描画。受け取った形・質感・曲線から、指定の時刻の1枚を描く。
import * as T from './three.js';
import { Curve, local, mul } from './curves.js';
import { AO, DOWN, FINAL, FXAA, GROUPS, HOLES, KINDS, POST_VERT, SHADOW_FRAG, SKY_FRAG, SKY_VERT, TITLE, UP, VERT, frag } from './shaders.js';

const W = 1024, LIGHTS = 64, PART = 18, TURN = 2 * Math.PI;
export const QUALITY = {
  low: { lights: 16, ao: false, ssr: false, shadow: 1024, every: 3, foliage: 0.25, round: 0.6, detail: 0, max: 1280 },
  mid: { lights: 32, ao: true, ssr: true, shadow: 2048, every: 2, foliage: 0.5, detail: 1, max: 1600 },
  high: { lights: 64, ao: true, ssr: true, shadow: 4096, every: 1, foliage: 1, detail: 1, max: 2560, over: 1.5 },
};
const tex = (data, w, h) => { const t = new T.DataTexture(data, w, h, T.RGBAFormat, T.FloatType); t.needsUpdate = true; return t; };
const square = n => { const h = Math.max(1, Math.ceil(n * 4 / W)); return [new Float32Array(W * h * 4), W, h]; };
const num = x => x === true ? 1 : typeof x === 'number' ? x : 0;

// 質感の引数を16個の数にする。省いてもよい引数には、有無の印を付ける。
export function encode(spec) {
  const [kind, ...raw] = spec, a = raw.flat().map(num), o = new Float32Array(16);
  if (kind === 'ashlar') { const [r, g, b, w = 0.62, h = 0.3, m = 0.3] = a; a.splice(0, 9, r, g, b, w, h, m, 0, 1); }
  else if (kind === 'stone') { a[3] ??= 0.2; a[4] = a[5] = a[6] = 0; a[7] = 1; }
  else if (kind === 'compass' && a.length > 4) { a[7] ??= 0.12; a[8] = a[9] = 0; a[10] = 1; }
  else if (kind === 'skypane') { const dusk = a.slice(10, 13); a.length = Math.min(a.length, 10); a[9] ??= 1; if (dusk.length === 3) a.push(1, ...dusk); }
  o[0] = KINDS.indexOf(kind);
  if (o[0] < 0) throw new Error(`Unknown material: ${kind}`);
  for (let i = 0; i < Math.min(15, a.length); i++) o[i + 1] = a[i] ?? 0;
  return o;
}

export class Engine {
  constructor(canvas) {
    const r = this.r = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    r.autoClear = false; r.outputColorSpace = T.LinearSRGBColorSpace; r.info.autoReset = false;
    if (!['EXT_color_buffer_float', 'EXT_color_buffer_half_float'].map(x => r.extensions.get(x)).some(Boolean)) throw new Error('This browser does not support a required graphics feature (EXT_color_buffer_float)');
    r.extensions.get('OES_texture_float_linear');
    // 描画先は、スマホで別のアプリに移ったときなどに失われる。中身は three.js が送り直すので、影と画を描き直せばよい
    this.onrestore = null; canvas.addEventListener('webglcontextrestored', () => { this.count = 0; this.onrestore?.(); });
    const gl = r.getContext(); this.room = Math.min(LIGHTS, Math.floor((gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) - 64) / 4));      // 光以外にも、約50個の場所を使う
    this.cam = new T.PerspectiveCamera(40, 16 / 9, 0.1, 1500); this.cam.up.set(0, 0, 1); this.cam.matrixAutoUpdate = true;
    this.sun = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 200); this.sun.up.set(0, 0, 1);
    this.flat = new T.Camera(); this.world = null; this.count = 0; this.scale = 1; this.exposure = 0; this.bloom = 1; this.calm = false; this.near = 1; this.side = 0; this.hush = new Map();      // side: 左を隠している板の幅の割合。hush: パートごとの、消音の度合い(0〜1)
    this.quad = new T.Mesh(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))); this.quad.frustumCulled = false;
    this.post = new T.Scene(); this.post.add(this.quad);
    const v = () => new T.Vector3();
    this.shared = {
      uVP: { value: new T.Matrix4() }, uShadowVP: { value: new T.Matrix4() }, uInvVP: { value: new T.Matrix4() }, uEye: { value: v() }, tShadow: { value: null },
      uHor: { value: v() }, uZen: { value: v() }, uGnd: { value: v() }, uStars: { value: v() }, uSunDir: { value: new T.Vector3(0, 0, 1) }, uGlare: { value: v() }, uDisc: { value: v() }, uWisp: { value: v() },
      uHasSun: { value: 0 }, uHasCirrus: { value: 0 }, uHasAurora: { value: 0 }, uHasStars: { value: 0 }, uAir: { value: v() }, uHaze: { value: v() }, uFill: { value: v() }, uFillK: { value: 0 }, uAirRange: { value: new T.Vector4() },
      uTint: { value: GROUPS.map(() => new T.Vector3(1, 1, 1)) }, uHasTint: { value: GROUPS.map(() => 0) }, uPale: { value: 0 }, uMood: { value: 0 }, uAmbient: { value: 1 }, uRoom: { value: 0.4 }, uShadowSun: { value: 0 }, uShadowTexel: { value: 0.02 },
      uDetail: { value: 1 }, uLights: { value: 0 }, uL: { value: new Float32Array(LIGHTS * 16) },
    };
    const mat = (vs, fs, o = {}, u = {}) => new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: { ...this.shared, ...u }, depthTest: false, depthWrite: false, ...o });
    this.skyMat = mat(SKY_VERT, SKY_FRAG);
    const pass = (fs, u) => mat(POST_VERT, fs, {}, Object.fromEntries(['tA', 'tB', 'tD', 'tAO', 'uPx', 'uK', ...u].map(k => [k, { value: k === 'uPx' ? new T.Vector2() : k === 'uK' ? 1 : null }])));
    this.down = pass(DOWN, ['uThr']); this.up = pass(UP, []); this.smooth = pass(FXAA, []); this.over = pass(TITLE, ['uFit']); Object.assign(this.over, { transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor }); this.over.uniforms.uFit.value = new T.Vector4(); this.titles = []; this.ao = pass(AO, ['uProj', 'uInvProj']); this.final = pass(FINAL, ['uProj', 'uInvProj', 'uView', 'uExp', 'uBloom', 'uPunch', 'uAO', 'uSSR', 'uFringe']);
    this.make = (vs, fs, o, u) => mat(vs, fs, { side: T.DoubleSide, depthTest: true, ...o }, u);
    this.setQuality('mid');
  }

  setQuality(name) {
    this.q = QUALITY[name]; this.quality = name; this.shared.uDetail.value = this.q.detail;
    this.shadow?.dispose(); this.targets?.forEach(t => t.dispose()); this.targets = null;
    const d = new T.DepthTexture(this.q.shadow, this.q.shadow, T.UnsignedIntType); d.compareFunction = T.LessEqualCompare; d.minFilter = d.magFilter = T.LinearFilter;
    this.shadow = new T.WebGLRenderTarget(this.q.shadow, this.q.shadow, { depthTexture: d, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
    this.shared.tShadow.value = d; this.count = 0;
  }

  // 縦長や正方形のときは、窓の中にその形で収める
  inFrame(w, h, dpr) {
    const a = this.frame; if (!a) return null;
    const ch = Math.min(h, w / a), k = Math.min(Math.max(dpr, this.q.over || 1), Math.sqrt(this.q.max ** 2 * 9 / 16 / (ch * ch * a))) * this.scale;
    return [ch * a, ch].map(v => Math.max(2, Math.round(v * k)));
  }

  resize(w, h, dpr) {
    this.css = [w, h];
    // 幅だけで抑えると、縦長の画面では画素が数倍になる。面積でも抑える
    const full = Math.min(w * Math.max(dpr, this.q.over || 1), this.q.max, this.q.max * Math.sqrt(0.625 * w / h)), k = full / w * this.scale, [x, y] = this.fixed || this.inFrame(w, h, dpr) || [w, h].map(v => Math.max(2, Math.round(v * k)));
    if (this.targets && this.size[0] === x && this.size[1] === y) return;
    this.size = [x, y]; this.r.setPixelRatio(1); this.r.setSize(x, y, false);
    this.targets?.forEach(t => t.dispose());
    const depth = new T.DepthTexture(x, y, T.UnsignedIntType), o = { type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter };
    this.hdr = new T.WebGLRenderTarget(x, y, { ...o, depthBuffer: true, depthTexture: depth });
    this.aoT = new T.WebGLRenderTarget(x >> 1 || 1, y >> 1 || 1, { ...o, type: T.UnsignedByteType });
    this.chain = []; let a = x, b = y;
    for (let i = 0; i < 6 && Math.min(a, b) > 8; i++) { a = Math.max(1, a >> 1); b = Math.max(1, b >> 1); this.chain.push([new T.WebGLRenderTarget(a, b, o), new T.WebGLRenderTarget(a, b, o)]); }
    this.ldr = new T.WebGLRenderTarget(x, y, { ...o, type: T.UnsignedByteType });
    this.targets = [this.hdr, this.ldr, this.aoT, ...this.chain.flat()];
  }

  // ---- 場面 ----
  // 途中で舞台が替わる曲では、先に全部の舞台を用意しておき、その時刻のものを描く
  load(list) {
    const old = this.worlds || []; this.worlds = []; this.world = null;
    for (const data of [list].flat()) this.worlds.push({ from: this.worlds.length ? data.head.scenes[this.worlds.length].t : -Infinity, ...this.build(data) });
    for (const w of old) { for (const o of w.meshes) { o.geometry.dispose(); o.material.dispose(); } w.tState.dispose(); w.tPart.dispose(); w.tMat.dispose(); }
    this.enter(this.worlds[0]);
  }
  enter(w) { this.world = w; this.look(w.head); this.count = 0; }

  build({ head, buffer, floatsAt, pos, nor, part, idx }) {
    this.frame = head.frame[0] <= head.frame[1] ? head.frame[0] / head.frame[1] : 0;
    const floats = new Float32Array(buffer, floatsAt), nums = floats.slice(head.nums, head.nums + head.parts.length * PART), n = head.parts.length;
    const [state, w, h] = square(n), [pd] = square(n), [md, mw, mh] = square(head.mats.length);
    head.mats.forEach((m, i) => md.set(encode(m), i * 16));
    head.parts.forEach(([, mat], i) => {
      const a = nums.subarray(i * PART), d = [0, 1, 2].map(k => (a[12 + k] - a[9 + k]) / 2);
      pd.set([a[9], a[10], a[11], Math.max(0, mat), a[12], a[13], a[14], a[16], ...d, (Math.sin(i * 12.9898 + 4.1) * 43758.5453 % 1 + 1) % 1, HOLES.includes(head.mats[mat]?.[0]) ? 1 : 0], i * 16);
    });
    const tracks = head.tracks.map(([p, prop, i, at, k]) => [p, prop, i, new Curve(floats, at, k)]);
    const moving = new Uint8Array(n);
    for (const [p, prop] of tracks) if (prop < 3) moving[p] = 1;
    head.parts.forEach(([, , parent], i) => { if (parent >= 0 && moving[parent]) moving[i] = 1; });
    // どの楽器の部品か。舞台装置は -1。楽器を載せる台は、その楽器に含める
    const crew = [...new Set(head.parts_info.map(p => p.machine))].map(m => head.parts_info.filter(p => p.machine === m).map(p => p.part)), own = new Int16Array(n), fronts = new Map(head.fronts); let group = -2;
    head.parts.forEach(([, , parent], i) => { if (parent < 0) group++; own[i] = fronts.get(i) ?? (parent < 0 ? group : own[parent]); });
    const curves = l => l.map(([prop, i, at, k]) => [prop, i, new Curve(floats, at, k)]);
    const base = { pos: new T.BufferAttribute(pos, 3), nor: new T.BufferAttribute(nor, 4, true), part: new T.BufferAttribute(part, 1) };
    const tState = tex(state, w, h), tPart = tex(pd, w, h), tMat = tex(md, mw, mh), u = { tState: { value: tState }, tPart: { value: tPart }, tMat: { value: tMat } };
    const index = Object.fromEntries(Object.entries(idx).map(([k, a]) => [k, new T.BufferAttribute(a, 1)]));       // 奥行きの先描きと本番で、同じものを使う
    const mesh = (index, m, order = 0) => {
      const g = new T.BufferGeometry(); g.setAttribute('position', base.pos); g.setAttribute('normal', base.nor); g.setAttribute('part', base.part); g.setIndex(index);
      const o = new T.Mesh(g, m), s = new T.Scene(); o.frustumCulled = false; o.renderOrder = order; s.add(o); return s;
    };
    const sw = {
      crew, own, dim: crew.map(() => 0), head, floats, nums, state, tState, tPart, tMat, moving, order: [...moving.keys()].filter(i => moving[i]), colors: tracks.filter(x => x[1] === 3), poses: tracks.filter(x => x[1] < 3),
      lights: head.lights.map(l => ({ kind: 'AREA', loc: [0, 0, 0], rot: [0, 0, 0], energy: 100, color: [1, 1, 1], ...l, tracks: curves(l.tracks), m: new Float32Array(12), p: new Float32Array(9) })), cam: head.camera.tracks.map(([prop, i, at, k]) => [prop, i, new Curve(floats, at, k)]), mood: new Curve(floats, ...head.mood), veil: new Curve(floats, ...head.veil), pump: Object.fromEntries(Object.entries(head.pump).map(([k, c]) => [k, new Curve(floats, ...c)])),
      solid: mesh(index.solid, this.make(VERT, frag(false, this.room), { depthWrite: true }, u)), clear: mesh(index.clear, this.make(VERT, frag(true, this.room), { transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor }, u)),
      shade: mesh(index.shadow, this.make(VERT, SHADOW_FRAG, { depthWrite: true, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 }, { ...u, uVP: this.shared.uShadowVP })),
      // 見えない面の質感と光を計算しないよう、先に奥行きだけを描く
      depth: mesh(index.solid, this.make('#define PRE\n' + VERT, SHADOW_FRAG, { depthWrite: true, colorWrite: false }, u), -2),
      triangles: (idx.solid.length + idx.clear.length) / 3,
    };
    // 奥行き、空、物、透ける物を1回で描く。途中で画面を読み書きし直さずに済む
    const sky = new T.Mesh(this.quad.geometry, this.skyMat); sky.frustumCulled = false; sky.renderOrder = -1;
    sw.all = new T.Scene(); sw.meshes = [sw.solid, sw.clear, sw.shade, sw.depth].map(x => x.children[0]); sw.all.add(sw.meshes[3], sky, sw.meshes[0], sw.meshes[1]);
    const m = new Float32Array(12);
    for (let i = 0; i < n; i++) this.place(sw, i, m);
    this.extent(sw); return sw;
  }

  place(w, i, m) {
    const parent = w.head.parts[i][2], o = i * 16;
    local(w.nums, i * PART, m);
    if (parent >= 0) mul(w.state, parent * 16, m, w.state, o); else w.state.set(m, o);
  }

  extent(w) {                                               // 楽器のある範囲。影の地図はここに合わせる
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let group = -1;
    w.head.parts.forEach(([shape, , parent], i) => {
      if (parent < 0) group++;
      if (group < 1 || shape < 0) return;
      for (let k = 0; k < 3; k++) { const x = w.state[i * 16 + k * 4 + 3]; lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); }
    });
    if (lo[0] > hi[0]) { lo.fill(-4); hi.fill(4); }
    w.centre = new T.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (Math.max(0, lo[2]) + hi[2]) / 2);
    w.radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + 3;
  }

  look(head) {
    const u = this.shared, l = head.look, sky = l.sky || [];
    u.uPale.value = head.pale ? 1 : 0;
    u.uHasSun.value = +sky.includes('sun'); u.uHasCirrus.value = +sky.includes('cirrus'); u.uHasAurora.value = +sky.includes('aurora'); u.uHasStars.value = +sky.includes('stars');
    GROUPS.forEach((g, i) => { const c = head.tints[g]; u.uHasTint.value[i] = c ? 1 : 0; u.uTint.value[i].set(...(c || [1, 1, 1])); });
    const d = l.haze?.density || 0;
    u.uAirRange.value.set(l.air?.[1] ?? 1e6, l.air?.[2] ?? 2e6, l.air ? 1 : 0, d * 0.55);
    u.uHaze.value.set(...(l.haze?.color || [0, 0, 0])).multiplyScalar(0.07);
    const sky_ = head.stage.preset === 'sky_garden'; u.uAmbient.value = sky_ ? 0.8 : head.pale ? 0.5 : 0.58; u.uRoom.value = sky_ ? 0.6 : 0.3;
  }

  // ---- 1枚 ----
  update(t) {
    this.t = t;
    const now = this.worlds.findLast(w => w.from <= t); if (now !== this.world) this.enter(now);
    const w = this.world, { state, nums } = w, m = this.tmp ||= new Float32Array(12), at = this.live || ((c, t) => c.value(t));      // live: 演奏中は、曲線の読み方を差し替える
    const dim = w.crew.map(ids => Math.min(...ids.map(id => this.hush.get(id) || 0)));                                       // 1台を何人かで鳴らす機械は、全員が消音のときだけ止まる
    if (dim.some((k, i) => k !== w.dim[i])) { w.dim = dim; w.own.forEach((g, p) => { state[p * 16 + 14] = dim[g] || 0; }); }
    // 消音した楽器は、最初の姿勢へ戻して止める。回転は、何周していても近い方へ戻す
    const pose = (p, c, turn) => { const v = at(c, t), k = dim[w.own[p]]; if (!k) return v; const d = c.f[c.at + 1] - v; return v + (turn ? d - Math.round(d / TURN) * TURN : d) * k; };
    for (const [p, prop, i, c] of w.poses) nums[p * PART + prop * 3 + i] = pose(p, c, prop === 1);
    for (const [p, , i, c] of w.colors) if (i < 2) state[p * 16 + 12 + i] = pose(p, c);
    for (const i of w.order) this.place(w, i, m);
    w.tState.needsUpdate = true;
    this.sky(w, w.mood.value(t));
    this.light(w, t);
  }

  sky(w, mood) {
    const u = this.shared, l = w.head.look, k = mood < 0.5 ? [1 - mood * 2, mood * 2, 0] : [0, 2 - mood * 2, mood * 2 - 1], mix = (cs, i) => cs[0][i] * k[0] + cs[1][i] * k[1] + cs[2][i] * k[2], set = (v, cs) => v.set(mix(cs, 0), mix(cs, 1), mix(cs, 2));
    u.uMood.value = mood;
    set(u.uHor.value, l.horizon); set(u.uZen.value, l.zenith); set(u.uGnd.value, l.ground); set(u.uGlare.value, l.glare); set(u.uDisc.value, l.disc); set(u.uWisp.value, l.wisp); set(u.uSunDir.value, l.sun).normalize();
    const s = l.stars || [1, 1, 1]; u.uStars.value.setScalar(s[0] * k[0] + s[1] * k[1] + s[2] * k[2]);
    if (l.air) set(u.uAir.value, Array.isArray(l.air[0][0]) ? l.air[0] : [l.air[0], l.air[0], l.air[0]]);
    if (l.fill) { set(u.uFill.value, l.fill); u.uFillK.value = mix(l.fill, 3); } else u.uFillK.value = 0;
  }

  light(w, t) {
    const at = this.live || ((c, t) => c.value(t)), u = this.shared, out = u.uL.value, c = this.focus || w.centre, list = []; let sun = null;
    for (const l of w.lights) {
      const p = l.p; p[0] = l.loc[0]; p[1] = l.loc[1]; p[2] = l.loc[2]; p[3] = l.rot[0]; p[4] = l.rot[1]; p[5] = l.rot[2]; p[6] = p[7] = p[8] = 1;
      let e = l.energy, col = [...l.color];
      for (const [prop, i, cv] of l.tracks) { const v = at(cv, t); if (prop === 'energy') e = v; else if (prop === 'color') col[i] = v; else p[3 + i] = v; }
      e *= 1 - (l.part !== undefined ? this.hush.get(l.part) || 0 : w.dim[w.own[Math.max(0, l.parent)]] || 0);
      const top = Math.max(...col);
      if (!(e * top > 1e-4)) continue;
      local(p, 0, l.m); const g = l.world ||= new Float32Array(12); mul(w.state, Math.max(0, l.parent) * 16, l.m, g, 0);
      const z = Math.hypot(g[2], g[6], g[10]) || 1, d2 = Math.max(4, (g[3] - c.x) ** 2 + (g[7] - c.y) ** 2 + (g[11] - c.z) ** 2);
      const type = { SUN: 0, POINT: 1, SPOT: 2, AREA: 3 }[l.kind], gain = type === 0 ? e : type === 3 ? e / Math.PI : e / (4 * Math.PI);
      list.push([type === 0 ? 1e9 : gain * top / d2, l, type, gain, col, [g[2] / z, g[6] / z, g[10] / z], [g[3], g[7], g[11]]]);
      if (type === 0 && e > 0.02) sun = [g[2] / z, g[6] / z, g[10] / z];
    }
    list.sort((a, b) => b[0] - a[0]);
    const n = u.uLights.value = Math.min(list.length, this.q.lights, this.room);
    for (let i = 0; i < n; i++) {
      const [, l, type, gain, col, d, p] = list[i], size = l.size ?? 1;
      const shade = (l.shadow ?? true) ? type === 0 ? 2 : sun ? 0 : type >= 2 ? 1 : 0 : 0;
      out.set([...p, type, ...d, Math.cos((l.angle ?? 0.8) / 2), col[0] * gain, col[1] * gain, col[2] * gain, type ? size : 0, l.blend ?? 0.5, l.specular ?? 1, shade, type === 3 ? 0.18 : 0.02], i * 16);
    }
    const dir = sun || [-0.35, -1, 1.25], s = this.sun, r = w.radius * (sun ? 1.8 : 1.25);
    s.left = s.bottom = -r; s.right = s.top = r; s.near = 1; s.far = 140;
    const len = Math.hypot(...dir), texel = 2 * r / this.q.shadow; s.position.set(w.centre.x + dir[0] / len * 70, w.centre.y + dir[1] / len * 70, w.centre.z + dir[2] / len * 70); s.lookAt(w.centre);
    s.updateProjectionMatrix(); s.updateMatrixWorld(true); u.uShadowTexel.value = texel;
    this.shadowVP ||= new T.Matrix4(); this.shadowVP.multiplyMatrices(s.projectionMatrix, s.matrixWorldInverse);
  }

  // 曲名など。[{a, b, fade: [現れる, 消える], place, data: ImageData}]
  setTitles(list) {
    this.titles.forEach(x => x.tex.dispose());
    this.titles = list.map(({ data, ...x }) => { const t = new T.DataTexture(data.data, data.width, data.height, T.RGBAFormat, T.UnsignedByteType); t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; return { ...x, tex: t, ratio: data.width / data.height }; });
  }

  autoCamera(t) {
    this.near = this.beat('zoom', t);
    const c = this.cam, p = [0, 0, 0], e = [0, 0, 0];
    for (const [prop, i, cv] of this.world.cam) (prop ? e : p)[i] = cv.value(t);
    c.position.set(...p); c.rotation.set(e[0], e[1], e[2], 'ZYX');
    return e;
  }

  // 決めた視点から見る。view は [位置, 注視点]
  // 拍に合わせた画面全体の効果。calm: 見る人の端末が、動きを減らす設定になっている
  beat(kind, t) { return this.calm ? +(kind === 'bloom' || kind === 'zoom') : this.world.pump[kind].value(t); }

  stand([p, q]) { this.near = 1; this.cam.position.set(...p); this.cam.lookAt(...q); }

  fit() {                                                   // 横に広い窓では、上下が切れないように縦の画角を保つ
    const a = this.size[0] / this.size[1], h = 18 / this.world.head.camera.lens / this.near, f = this.side, full = this.frame ? h / a : a > 16 / 9 ? h * 9 / 16 : h / Math.max(a, 0.9), v = full / Math.min(1, (1 - f) * Math.max(1, full * a / h));      // 隠れていない所に、横幅が収まるまで引く
    this.cam.fov = 2 * Math.atan(v) * 180 / Math.PI; this.cam.aspect = a; const [x, y] = this.size; if (this.lift || f) this.cam.setViewOffset(x, y, -x * f / 2, y * (this.lift || 0), x, y); else this.cam.clearViewOffset(); this.cam.updateProjectionMatrix();
  }

  pass(mat, target, set) {
    for (const k in set) { const v = mat.uniforms[k].value; if (k === 'uPx') v.set(...set[k]); else mat.uniforms[k].value = set[k]; }
    this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.post, this.flat);
  }

  render(moved = true) {
    const { r, cam, world: w, shared: u, q } = this;
    if (!w) return;
    r.info.reset(); this.fit(); cam.updateMatrixWorld(true);
    if (!moved || this.count++ % q.every === 0) {           // 止まっているときは、影も必ずその時刻に合わせる
      u.uShadowVP.value.copy(this.shadowVP); r.setRenderTarget(this.shadow); r.clear(true, true, false); r.render(w.shade, this.flat); }
    u.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.uInvVP.value.copy(u.uVP.value).invert(); u.uEye.value.setFromMatrixPosition(cam.matrixWorld);
    r.setRenderTarget(this.hdr); r.clear(true, true, false);
    r.render(w.all, this.flat);
    const [x, y] = this.size, d = this.hdr.depthTexture, p = cam.projectionMatrix, ip = cam.projectionMatrixInverse, l = w.head.look;
    if (q.ao) this.pass(this.ao, this.aoT, { tD: d, uPx: [1 / this.aoT.width, 1 / this.aoT.height], uProj: p, uInvProj: ip });
    let src = this.hdr.texture, sx = x, sy = y;
    for (const [i, [a]] of this.chain.entries()) { this.pass(this.down, a, { tA: src, uPx: [1 / sx, 1 / sy], uThr: i ? 0 : l.bloom ?? 0.9 }); src = a.texture; sx = a.width; sy = a.height; }
    let up = src;
    for (let i = this.chain.length - 2; i >= 0; i--) {
      const [a, b] = this.chain[i], s = this.chain[i + 1][0];
      this.up.blending = T.NoBlending; this.pass(this.up, b, { tA: up, uPx: [1 / s.width, 1 / s.height], uK: 0.75 });
      this.up.blending = T.AdditiveBlending; this.up.transparent = true; this.pass(this.up, b, { tA: a.texture, uPx: [0, 0], uK: 0.55 });
      up = b.texture;
    }
    this.pass(this.final, this.ldr, { tA: this.hdr.texture, tB: up, tD: d, tAO: this.aoT.texture, uPx: [1 / this.aoT.width, 1 / this.aoT.height], uProj: p, uInvProj: ip, uView: (this.view3 ||= new T.Matrix3()).setFromMatrix4(cam.matrixWorldInverse),
      uExp: 2 ** ((l.exposure || 0) + this.exposure + w.veil.value(this.t) + this.beat('flash', this.t)), uFringe: this.beat('fringe', this.t), uBloom: 0.2 * this.bloom * this.beat('bloom', this.t), uPunch: +/Punchy/.test(l.contrast || ''), uAO: q.ao ? (w.head.pale ? 0.85 : 0.6) : 0, uSSR: +q.ssr });
    this.pass(this.smooth, null, { tA: this.ldr.texture, uPx: [1 / x, 1 / y] });
    for (const c of this.titles) {
      const k = Math.min(1, (this.t - c.a) / c.fade[0], (c.b - this.t) / c.fade[1]), wide = x / y / c.ratio, s = Math.min(1, wide);
      if (k <= 0) continue;
      this.over.uniforms.uFit.value.set(wide / s, 1 / s, ...(c.place === 'center' ? [0.5, 0.5] : [0, 0])); this.pass(this.over, null, { tA: c.tex, uK: k });
    }
  }
}
