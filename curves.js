// 曲線の評価。キーは (時刻, 値, 補間, 左の傾き, 右の傾き) の並び。補間は 0=一定 1=直線 2=3次。
export class Curve {
  constructor(floats, at, n) { this.f = floats; this.at = at; this.n = n; this.i = 0; }
  value(t) {
    const { f, at, n } = this;
    let i = this.i;
    if (i > 0 && f[at + i * 5] > t) {                       // 巻き戻し: 二分探索
      let lo = 0, hi = i;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (f[at + m * 5] <= t) lo = m; else hi = m; }
      i = lo;
    } else if (i + 1 < n && f[at + i * 5 + 5] <= t) {
      let lo = i + 1, step = 1;
      while (lo + step < n && f[at + (lo + step) * 5] <= t) { lo += step; step *= 2; }
      let hi = Math.min(n, lo + step);
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (f[at + m * 5] <= t) lo = m; else hi = m; }
      i = lo;
    }
    this.i = i;
    const a = at + i * 5, v = f[a + 1];
    if (i + 1 >= n || t <= f[a]) return v;
    const mode = f[a + 2], w = f[a + 6];
    if (mode === 0) return v;
    const h = f[a + 5] - f[a], u = Math.min(1, (t - f[a]) / h);
    if (mode === 1) return v + (w - v) * u;
    const u2 = u * u, u3 = u2 * u;
    return v * (2 * u3 - 3 * u2 + 1) + w * (3 * u2 - 2 * u3) + h * (f[a + 4] * (u3 - 2 * u2 + u) + f[a + 8] * (u3 - u2));
  }
}

// 部品の姿勢。行列は行ごとに12個(x軸 y軸 z軸 位置 を横に並べる)。
export function local(p, o, m) {
  const cx = Math.cos(p[o + 3]), sx = Math.sin(p[o + 3]), cy = Math.cos(p[o + 4]), sy = Math.sin(p[o + 4]), cz = Math.cos(p[o + 5]), sz = Math.sin(p[o + 5]);
  const a = p[o + 6], b = p[o + 7], c = p[o + 8];
  m[0] = cz * cy * a; m[1] = (cz * sy * sx - sz * cx) * b; m[2] = (cz * sy * cx + sz * sx) * c; m[3] = p[o];
  m[4] = sz * cy * a; m[5] = (sz * sy * sx + cz * cx) * b; m[6] = (sz * sy * cx - cz * sx) * c; m[7] = p[o + 1];
  m[8] = -sy * a; m[9] = cy * sx * b; m[10] = cy * cx * c; m[11] = p[o + 2];
}
export function mul(a, i, b, out, o) {
  for (let r = 0; r < 12; r += 4) {
    const x = a[i + r], y = a[i + r + 1], z = a[i + r + 2];
    out[o + r] = x * b[0] + y * b[4] + z * b[8];
    out[o + r + 1] = x * b[1] + y * b[5] + z * b[9];
    out[o + r + 2] = x * b[2] + y * b[6] + z * b[10];
    out[o + r + 3] = x * b[3] + y * b[7] + z * b[11] + a[i + r + 3];
  }
}
