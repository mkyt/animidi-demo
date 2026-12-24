// 形の指定("box"、"tube" など)から頂点と面を作る。blender/meshes.py と同じ形になるよう合わせてある。
import { ShapeUtils, Vector2 } from './three.js';

const TAU = Math.PI * 2;

export function rng(seed) {
  let a = (seed * 2654435761 + 1013904223) >>> 0;
  const f = () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.gauss = () => Math.sqrt(-2 * Math.log(f() + 1e-12)) * Math.cos(TAU * f());
  f.uniform = (lo, hi) => lo + (hi - lo) * f();
  return f;
}

const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x, y, z) {                                  // -1〜1 の勾配雑音
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = [x - X, y - Y, z - Z], s = f.map(t => t * t * t * (t * (t * 6 - 15) + 10));
  let out = 0;
  for (let i = 0; i < 8; i++) {
    const a = i & 1, b = (i >> 1) & 1, c = i >> 2, h = Math.floor(hash(X + a, Y + b, Z + c) * 12), u = f[0] - a, v = f[1] - b, w = f[2] - c;
    const g = h < 4 ? (h & 1 ? -u : u) + (h & 2 ? -v : v) : h < 8 ? (h & 1 ? -u : u) + (h & 2 ? -w : w) : (h & 1 ? -v : v) + (h & 2 ? -w : w);
    out += g * (a ? s[0] : 1 - s[0]) * (b ? s[1] : 1 - s[1]) * (c ? s[2] : 1 - s[2]);
  }
  return out;
}
const cell = (x, y, z) => hash(Math.floor(x), Math.floor(y), Math.floor(z));
function ridged(x, y, z) {
  let out = 0, w = 1, k = 1, amp = 1;
  for (let i = 0; i < 4; i++) { let n = 1 - Math.abs(noise(x * k, y * k, z * k)); n *= n * w; out += n * amp; w = Math.min(1, n * 2); k *= 2.1; amp *= 0.53; }
  return out;
}

class Poly {
  constructor() { this.v = []; this.f = []; }              // v: 数値の列、f: 頂点番号の列
  at(x, y, z) { this.v.push(x, y, z); return this.v.length / 3 - 1; }
  face(...q) { const p = q.filter((a, i) => a !== q[(i + 1) % q.length]); if (p.length > 2) this.f.push(p); }
  grid(rings, close = true) {
    for (let j = 0; j + 1 < rings.length; j++) {
      const a = rings[j], b = rings[j + 1], n = a.length;
      for (let i = 0; i < (close ? n : n - 1); i++) this.face(a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]);
    }
  }
  cap(ring, flip) { const c = [0, 0, 0]; for (const i of ring) for (let k = 0; k < 3; k++) c[k] += this.v[i * 3 + k] / ring.length; const m = this.at(...c), n = ring.length; for (let i = 0; i < n; i++) flip ? this.face(m, ring[(i + 1) % n], ring[i]) : this.face(m, ring[i], ring[(i + 1) % n]); }
}

function chamfer(p, sx, sy, sz, b, cx = 0, cy = 0, cz = 0, yaw = 0) {      // 角を落とした箱
  const h = [sx / 2, sy / 2, sz / 2], c = Math.cos(yaw), s = Math.sin(yaw);
  const put = (x, y, z) => p.at(cx + x * c - y * s, cy + x * s + y * c, cz + z);
  if (!(b > 1e-4)) {
    const q = [];
    for (let i = 0; i < 8; i++) q.push(put(i & 1 ? h[0] : -h[0], i & 2 ? h[1] : -h[1], i & 4 ? h[2] : -h[2]));
    for (const f of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) p.f.push(f.map(i => q[i]));
    return;
  }
  const q = {};
  for (let i = 0; i < 8; i++) for (let a = 0; a < 3; a++) {            // 角iの、軸aの面に乗る頂点
    const w = [0, 1, 2].map(k => ((i >> k) & 1 ? 1 : -1) * (h[k] - (k === a ? 0 : b)));
    q[i * 3 + a] = put(...w);
  }
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3, v = (a + 2) % 3;
    for (const s1 of [0, 1]) {
      const k = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => (s1 << a) | (x << u) | (y << v));
      p.f.push((s1 ? k : [...k].reverse()).map(i => q[i * 3 + a]));
      for (const s2 of [0, 1]) {                                       // 軸aと軸uの面の間の、軸vに沿った辺
        const i0 = (s1 << a) | (s2 << u), i1 = i0 | (1 << v), e = [q[i0 * 3 + a], q[i0 * 3 + u], q[i1 * 3 + u], q[i1 * 3 + a]];
        p.f.push(s1 === s2 ? e : e.reverse());
      }
    }
  }
  for (let i = 0; i < 8; i++) { const odd = ((i & 1) + ((i >> 1) & 1) + (i >> 2)) % 2, t = [q[i * 3], q[i * 3 + 1], q[i * 3 + 2]]; p.f.push(odd ? t : t.reverse()); }
}

function lathe(p, prof, seg) {
  p.grid(prof.map(([r, z]) => r < 1e-5 ? Array(seg).fill(p.at(0, 0, z)) : Array.from({ length: seg }, (_, i) => p.at(r * Math.cos(TAU * i / seg), r * Math.sin(TAU * i / seg), z))));
}

function outlineArea(o) { let a = 0; for (let i = 0; i < o.length; i++) { const q = o[(i + 1) % o.length]; a += o[i][0] * q[1] - q[0] * o[i][1]; } return a / 2; }

const interp = (x, xs, ys) => { let i = 0; while (i < xs.length - 2 && x > xs[i + 1]) i++; const t = Math.min(1, Math.max(0, (x - xs[i]) / Math.max(1e-9, xs[i + 1] - xs[i]))); return ys[i] + (ys[i + 1] - ys[i]) * t; };
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const MAKE = {
  box(p, x, y, z, b) { chamfer(p, x, y, z, b); },
  cyl(p, r1, r2, h, seg, b) {
    const H = h / 2, c = b > 1e-4 ? b : 0;
    lathe(p, c ? [[0, -H], [Math.max(r1 - c, 0), -H], [r1, -H + c], [r2, H - c], [Math.max(r2 - c, 0), H], [0, H]] : [[0, -H], [r1, -H], [r2, H], [0, H]], seg);
  },
  sphere(p, r, seg) { const n = Math.max(seg >> 1, 6); lathe(p, Array.from({ length: n + 1 }, (_, i) => [i % n ? r * Math.sin(Math.PI * i / n) : 0, -r * Math.cos(Math.PI * i / n)]), seg); },
  lathe,
  tube(p, pts, radii, seg) {
    const n = pts.length, tan = pts.map((_, i) => norm([0, 1, 2].map(k => pts[Math.min(i + 1, n - 1)][k] - pts[Math.max(i - 1, 0)][k])));
    let u = cross(tan[0], Math.abs(tan[0][2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
    const rings = pts.map((c, i) => {
      const t = tan[i], d = u[0] * t[0] + u[1] * t[1] + u[2] * t[2];
      u = norm(u.map((x, k) => x - t[k] * d));
      const w = cross(t, u);
      return Array.from({ length: seg }, (_, k) => { const a = TAU * k / seg; return p.at(...[0, 1, 2].map(j => c[j] + radii[i] * (Math.cos(a) * u[j] + Math.sin(a) * w[j]))); });
    });
    p.grid(rings); p.cap(rings[0], true); p.cap(rings[n - 1], false);
  },
  quads(p, faces) { for (const f of faces) p.f.push(f.map(v => p.at(...v))); },
  gear(p, r, teeth, depth, h, hole) {
    const o = [];
    for (let k = 0; k < teeth; k++) for (const [f, q] of [[0, r], [0.22, r], [0.34, r + depth], [0.66, r + depth], [0.78, r]]) { const a = TAU * (k + f) / teeth; o.push([Math.cos(a), Math.sin(a), q]); }
    const rings = [[1, -h / 2], [1, h / 2], [0, h / 2], [0, -h / 2]].map(([out, z]) => o.map(([c, s, q]) => p.at(c * (out ? q : hole), s * (out ? q : hole), z)));
    p.grid([...rings, rings[0]]);
  },
  torus(p, R, r, seg, seg2) {
    const rings = Array.from({ length: seg }, (_, i) => { const a = TAU * i / seg; return Array.from({ length: seg2 }, (_, k) => { const b = TAU * k / seg2, q = R + r * Math.cos(b); return p.at(q * Math.cos(a), q * Math.sin(a), r * Math.sin(b)); }); });
    p.grid([...rings, rings[0]]);
  },
  plate(p, outline, depth, bevel) {
    const o = outlineArea(outline) < 0 ? [...outline].reverse() : outline, n = o.length, H = depth / 2, b = bevel > 1e-4 ? bevel : 0;
    const inset = o.map((c, i) => {                                    // 縁を内側へ寄せた輪郭
      const a = o[(i + n - 1) % n], d = o[(i + 1) % n], e1 = norm([c[0] - a[0], c[1] - a[1]]), e2 = norm([d[0] - c[0], d[1] - c[1]]), m = norm([-(e1[1] + e2[1]), e1[0] + e2[0]]);
      return [c[0] + m[0] * b, c[1] + m[1] * b];
    });
    const ring = (c, y) => c.map(([x, z]) => p.at(x, y, z));
    const rings = b ? [ring(inset, -H), ring(o, -H + b), ring(o, H - b), ring(inset, H)] : [ring(o, -H), ring(o, H)];
    p.grid(rings.map(r => [...r].reverse()));
    for (const t of ShapeUtils.triangulateShape(o.map(c => new Vector2(...c)), [])) { p.f.push(t.map(i => rings[0][i])); p.f.push([...t].reverse().map(i => rings[rings.length - 1][i])); }
  },
  boxes(p, items, b) { for (const [s, c, a] of items) chamfer(p, ...s, Math.min(b, Math.min(...s) * 0.4) > 0.003 ? Math.min(b, Math.min(...s) * 0.4) : 0, ...c, a); },
  fluted(p, r, h, n, taper) {
    const seg = n * 8, rings = [0, 0.03, 0.06, 0.3, 0.6, 0.94, 0.97, 1].map(u => {
      const q = r * (1 - taper * u + 0.05 * Math.sin(Math.PI * u)), d = u < 0.04 || u > 0.96 ? 0 : 0.11;
      return Array.from({ length: seg }, (_, i) => { const k = q * (1 - d * Math.abs(Math.sin(Math.PI * i / 8)) ** 0.7), a = TAU * i / seg; return p.at(k * Math.cos(a), k * Math.sin(a), u * h); });
    });
    p.grid(rings); p.cap(rings[0], true); p.cap(rings[rings.length - 1], false);
  },
  rock(p, prof, amp, freq, seed, seg, round = 1) {
    const d = [0]; for (let i = 1; i < prof.length; i++) d.push(d[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
    const rows = Math.round(Math.max(prof.length * 7, 24) * round), big = Math.max(...prof.map(q => q[0])), rings = [];
    for (let j = 0; j < rows; j++) {
      const x = d[d.length - 1] * j / (rows - 1), r = interp(x, d, prof.map(q => q[0])), z = interp(x, d, prof.map(q => q[1]));
      rings.push(Array.from({ length: seg }, (_, i) => {
        const a = TAU * i / seg, X = r * Math.cos(a), Y = r * Math.sin(a), f = freq / big, qx = X * f + seed * 7.3, qy = Y * f + seed * 3.1, qz = z * f;
        const k = ridged(qx * 1.6, qy * 1.6, qz * 0.55) - 1, s = 1 + amp * (0.55 * k + 0.22 * (cell(qx * 3, qy * 3, qz * 1.2) * 2 - 1));
        return p.at(X * s, Y * s, z + amp * big * 0.12 * noise(qx * 4, qy * 4, qz * 4) * Math.min(1, r / big * 3));
      }));
    }
    p.grid(rings);
  },
  leaves(p, rx, ry, rz, n, size, seed, keep = 1) {
    const g = rng(seed + 1), m = Math.round(n * keep), big = size / Math.sqrt(keep), nor = p.n = [];
    for (let k = 0; k < m; k++) {
      const o = norm([g.gauss(), g.gauss(), g.gauss()]), q = (1 + 0.28 * noise(o[0] * 2.3 + seed * 5, o[1] * 2.3, o[2] * 2.3)) * (0.72 + 0.32 * g() ** 0.6);
      const c = [o[0] * rx * q, o[1] * ry * q, o[2] * rz * q], up = norm(o.map(x => x + g.gauss() * 0.45)), t = norm(cross(up, [g.gauss(), g.gauss(), g.gauss()]));
      const a = big * (0.7 + 0.6 * g()), w = cross(up, t).map(x => x * big * 0.42), lift = up.map(x => x * big * 0.12), at = (i, j) => { const v = c.map((x, e) => x + t[e] * a * i + w[e] * j + lift[e] * Math.abs(j)); nor.push(norm([v[0] * 0.8, v[1] * 0.8, v[2] * 0.8 + 0.3 * Math.hypot(...v)])); return p.at(...v); };
      p.f.push([at(-1, 0), at(0, 1), at(1, 0), at(0, -1)]);
    }
  },
  blades(p, w, d, n, h, seed, keep = 1) {
    const g = rng(seed + 7), nor = p.n = [];
    for (let k = 0; k < Math.round(n * keep); k++) {
      const x = g.uniform(-w / 2, w / 2), y = g.uniform(-d / 2, d / 2), a = g() * 6.28, q = g.uniform(0.45, 1), b = g.uniform(0, 0.6), c = Math.cos(a), s = Math.sin(a), t = (0.011 + 0.008 * q) / Math.sqrt(keep), bx = -s * b * h * q, by = c * b * h * q;
      const at = (...v) => { nor.push(norm([v[0] * 0.3, v[1] * 0.3, 1])); return p.at(...v); };
      const lo = [-1, 1].map(i => at(x + c * t * i, y + s * t * i, 0)), mid = [-1, 1].map(i => at(x + c * t * i * 0.8 + bx * 0.35, y + s * t * i * 0.8 + by * 0.35, h * q * 0.6)), top = at(x + bx, y + by, h * q);
      p.f.push([lo[0], lo[1], mid[1], mid[0]], [mid[0], mid[1], top]);
    }
  },
  puff(p, seed, n) {
    const g = rng(seed + 3), C = Array.from({ length: n }, () => { const x = g.uniform(-0.75, 0.75), r = (0.52 - 0.34 * Math.abs(x)) * g.uniform(0.75, 1.15); return [x, g.uniform(-0.22, 0.22), r * 0.55 + g.uniform(0, 0.16) - 0.2, r]; });
    const rows = 40, seg = 88, rings = [];
    let far = [];
    const dir = (j, i) => { const t = Math.PI * j / rows, f = TAU * i / seg; return [Math.sin(t) * Math.cos(f), Math.sin(t) * Math.sin(f), Math.cos(t)]; };
    for (let j = 0; j <= rows; j++) { const row = []; for (let i = 0; i < seg; i++) { const u = dir(j, i); let m = 0.12; for (const [x, y, z, r] of C) { const b = u[0] * x + u[1] * y + u[2] * z, q = b * b - (x * x + y * y + z * z) + r * r; if (q > 0) m = Math.max(m, b + Math.sqrt(q)); } row.push(m); } far.push(row); }
    for (let k = 0; k < 4; k++) far = far.map((row, j) => row.map((v, i) => (v * 2 + row[(i + 1) % seg] + row[(i + seg - 1) % seg] + far[Math.max(j - 1, 0)][i] + far[Math.min(j + 1, rows)][i]) / 6));
    for (let j = 0; j <= rows; j++) {
      const ring = [];
      for (let i = 0; i < seg; i++) {
        const u = dir(j, i), b = u.map((x, k) => x * far[j][i] + (k === 2 ? 0.2 : 0));
        let f = -0.08; for (const [k, a] of [[4, 0.2], [9, 0.09], [19, 0.04]]) f += Math.abs(noise(b[0] * k + seed * 11, b[1] * k, b[2] * k)) * a;
        const q = b.map((x, k) => x + u[k] * f); if (q[2] < 0) q[2] *= 0.3;
        ring.push(j % rows === 0 && i ? ring[0] : p.at(...q));
      }
      rings.push(ring);
    }
    p.grid(rings); p.smooth = true;
  },
  petal(p, L, w) {
    const rings = [];
    for (let i = 0; i <= 16; i++) {
      const u = i / 16, half = i < 16 ? w * (Math.sin(Math.PI * Math.min(u * 1.02, 1) ** 0.8) ** 0.75 * (1 - 0.15 * u) + 0.12 * (1 - u)) : 0.004, bow = L * (0.2 * Math.sin(Math.PI * u * 0.9) - 0.05 * u * u);
      rings.push(Array.from({ length: 13 }, (_, j) => { const v = (j - 6) / 6; return p.at(half * v, bow - 0.35 * half * v * v + 0.012 * L * Math.cos(9 * v) * u, L * u); }));
    }
    p.grid(rings, false);
  },
};
export const SHAPES = Object.keys(MAKE);

// 面の角度が35度を超える所を角として残し、ほかは滑らかにつなぐ
function outward(p) {                                    // 閉じた形の面を、すべて外向きにする
  const { v, f } = p;
  let vol = 0;
  for (const q of f) for (let k = 1; k + 1 < q.length; k++) { const [a, b, c] = [q[0] * 3, q[k] * 3, q[k + 1] * 3]; vol += v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) - v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]); }
  if (vol < 0) for (const q of f) q.reverse();
}

function finish(p) {
  const { v, f } = p, nf = f.length, fn = new Float32Array(nf * 3), use = new Uint32Array(v.length / 3 + 1);
  f.forEach((q, i) => {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < q.length; k++) { const a = q[k] * 3, b = q[(k + 1) % q.length] * 3; x += (v[a + 1] - v[b + 1]) * (v[a + 2] + v[b + 2]); y += (v[a + 2] - v[b + 2]) * (v[a] + v[b]); z += (v[a] - v[b]) * (v[a + 1] + v[b + 1]); use[q[k] + 1]++; }
    fn[i * 3] = x; fn[i * 3 + 1] = y; fn[i * 3 + 2] = z;
  });
  for (let i = 1; i < use.length; i++) use[i] += use[i - 1];
  const at = use.slice(), adj = new Uint32Array(use[use.length - 1]);
  f.forEach((q, i) => q.forEach(k => { adj[at[k]++] = i; }));
  const len = new Float32Array(nf); for (let i = 0; i < nf; i++) len[i] = Math.hypot(fn[i * 3], fn[i * 3 + 1], fn[i * 3 + 2]) || 1e-12;
  const pos = [], nor = [], idx = [], lim = p.smooth ? -2 : Math.cos(35 * Math.PI / 180), made = Array.from({ length: v.length / 3 }, () => null);
  f.forEach((q, i) => {
    const w = q.map(k => {
      let x, y, z;
      if (p.n) [x, y, z] = p.n[k];
      else {
        x = y = z = 0;
        for (let e = use[k]; e < use[k + 1]; e++) { const j = adj[e], c = (fn[i * 3] * fn[j * 3] + fn[i * 3 + 1] * fn[j * 3 + 1] + fn[i * 3 + 2] * fn[j * 3 + 2]) / (len[i] * len[j]); if (c >= lim) { x += fn[j * 3]; y += fn[j * 3 + 1]; z += fn[j * 3 + 2]; } }
        const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
      }
      const X = Math.round(x * 127), Y = Math.round(y * 127), Z = Math.round(z * 127), key = (X + 128) * 65536 + (Y + 128) * 256 + Z + 128, m = made[k] ||= new Map();
      let id = m.get(key);
      if (id === undefined) { id = pos.length / 3; m.set(key, id); pos.push(v[k * 3], v[k * 3 + 1], v[k * 3 + 2]); nor.push(X, Y, Z, 0); }
      return id;
    });
    for (let k = 1; k + 1 < w.length; k++) idx.push(w[0], w[k], w[k + 1]);
  });
  return { pos: new Float32Array(pos), nor: new Int8Array(nor), idx: new Uint32Array(idx) };
}

// 丸い形の、分け方の数が入っている引数の位置と、それ以上は減らさない数。12より少ないと、面の角度が35度を超えて角張る
const ROUND = { cyl: [[3, 12]], sphere: [[1, 12]], lathe: [[1, 12]], tube: [[2, 12]], torus: [[2, 16], [3, 12]], rock: [[5, 16]] };

// foliage: 葉や草を描く割合。減らした分だけ1枚を大きくする。round: 丸い形と岩の細かさの割合
export function build(shape, foliage = 1, round = 1) {
  const p = new Poly(), [kind, ...a] = shape;
  if (kind === 'leaves' || kind === 'blades') a.push(foliage);
  if (kind === 'rock') a.push(round);
  if (round < 1) for (const [i, least] of ROUND[kind] || []) if (a[i] > least) a[i] = Math.max(least, Math.round(a[i] * round / 2) * 2);
  if (!MAKE[kind]) throw new Error(`Unknown shape: ${kind}`);
  MAKE[kind](p, ...a);
  if (!['quads', 'leaves', 'blades', 'petal'].includes(kind)) outward(p);
  return finish(p);
}
