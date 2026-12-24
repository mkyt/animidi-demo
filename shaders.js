// 全部品を1つのシェーダーで描く。質感は blender/materials.py、finishes.py、nightfinishes.py の式を、軽くして移したもの。
export const KINDS = ['chrome', 'orb', 'brass', 'metal', 'matte', 'glass', 'glow', 'light', 'neon', 'skypane', 'string', 'column', 'haze', 'felt', 'pearl', 'concrete', 'wet', 'building', 'mist', 'lacquer',
  'panel', 'deck', 'strip', 'puff', 'skin', 'wood', 'iron', 'ebony', 'hazard', 'meter', 'screen', 'eye', 'enamel', 'duo', 'beam', 'visual', 'brick', 'molten', 'dial', 'planet', 'moss', 'leaf', 'cap', 'skin_soft',
  'glassy', 'felt_black', 'ivory', 'plank', 'plastic', 'gloss', 'marble', 'stripes', 'cloud', 'grass', 'water', 'damask', 'timber', 'painted', 'parquet', 'rug', 'wallpaper', 'book', 'ashlar', 'stone', 'compass', 'slab', 'gilt',
  'stained', 'gem', 'rockface', 'leafy', 'blade', 'turf', 'cumulus', 'falls', 'cloth', 'floret', 'vortex', 'grating', 'glyphs', 'interior', 'wares', 'plaster', 'hexdeck', 'hull', 'runes', 'holo', 'ember', 'steam', 'jet'];
export const AIRY = ['skypane', 'holo', 'ember', 'light', 'column', 'haze', 'puff', 'beam', 'mist', 'neon', 'steam', 'jet'];
export const HOLES = ['cumulus'];                                                       // 透けない物として描くが、網点で抜いて薄くする質感
export const GROUPS = ['metal', 'trim', 'wood', 'grass', 'plate', 'stone'];         // 画面側で染める仕上げ
const defs = KINDS.map((k, i) => `#define K_${k} ${i}`).join('\n');

const FETCH = `
uniform highp sampler2D tState, tPart;
vec4 st(int i, int k) { int x = i * 4 + k; return texelFetch(tState, ivec2(x & 1023, x >> 10), 0); }
vec4 pt(int i, int k) { int x = i * 4 + k; return texelFetch(tPart, ivec2(x & 1023, x >> 10), 0); }
`;

export const VERT = `precision highp float; precision highp int;
in vec3 position; in vec4 normal; in float part;
uniform mat4 uVP;
${FETCH}
out vec3 vL, vW, vN, vNL, vGen; flat out int vPart; flat out float vFlip;
invariant gl_Position;                                  // 奥行きの先描きと、同じ深さになるようにする
void main() {
  int i = int(part + 0.5);
  vec4 a = st(i, 0), b = st(i, 1), c = st(i, 2), lo = pt(i, 0), hi = pt(i, 1);
  vec4 p = vec4(position, 1.0);
  vW = vec3(dot(a, p), dot(b, p), dot(c, p));
  vec3 x = vec3(a.x, b.x, c.x), y = vec3(a.y, b.y, c.y), z = vec3(a.z, b.z, c.z), n = normal.xyz;
  float det = dot(x, cross(y, z));
  vN = (cross(y, z) * n.x + cross(z, x) * n.y + cross(x, y) * n.z) * sign(det);
  vFlip = det < 0.0 ? -1.0 : 1.0;
  vL = position; vNL = n; vPart = i;
  vGen = (position - lo.xyz) / max(hi.xyz - lo.xyz, vec3(1e-4));
  gl_Position = uVP * vec4(vW, 1.0);
#ifdef PRE
  if (pt(i, 3).x > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);        // 抜ける所の奥が消えないよう、先描きから外す
#endif
}`;

export const SHADOW_FRAG = `precision highp float; void main() {}`;

const SKY = `
uniform vec3 uHor, uZen, uGnd, uStars, uSunDir, uGlare, uDisc, uWisp; uniform float uHasSun, uHasCirrus, uHasAurora, uHasStars;
float h13(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vn(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1, 0, 0)), f.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), f.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return 0.5 + (vn(p) * 0.57 + vn(p * 2.03 + 7.1) * 0.29 + vn(p * 4.1 + 3.7) * 0.14 - 0.5) * 0.92; }
vec3 ramp3(float z) {
  float t = z * 0.5 + 0.5; vec3 m = (uHor + 3.0 * uZen) / 4.0;
  return t < 0.5 ? mix(uGnd, uHor, t * 2.0) : t < 0.72 ? mix(uHor, m, (t - 0.5) / 0.22) : mix(m, uZen, (t - 0.72) / 0.28);
}
vec3 skyLow(vec3 d) {
  vec3 c = ramp3(d.z);
  if (uHasSun > 0.5) { float s = dot(d, uSunDir); c += uGlare * smoothstep(0.55, 1.0, s) + uDisc * smoothstep(0.985, 1.0, s); }
  return c;
}
vec3 skyFull(vec3 d) {
  vec3 c = skyLow(d);
  if (uHasAurora > 0.5) for (int k = 0; k < 2; k++) {
    float o = k == 0 ? 0.0 : 5.3, n = fbm(d * vec3(3.2, 3.2, 0.35) * 1.6 + o + 0.6 * vn(d * 5.0 + o));
    c += (k == 0 ? vec3(0.03, 0.5, 0.22) : vec3(0.16, 0.06, 0.5)) * smoothstep(0.48, 0.72, n) * smoothstep(0.03, 0.16, d.z) * mix(0.75, 0.0, smoothstep(0.2, 0.62, d.z));
  }
  if (uHasStars > 0.5) {
    vec3 q = d * 130.0, i = floor(q), f = q - i; float s = 0.0;
    for (int k = 0; k < 8; k++) { vec3 o = vec3(k & 1, (k >> 1) & 1, k >> 2) - step(f, vec3(0.5)), h = h33(i + o); s = max(s, (1.0 - smoothstep(0.05, 0.16, length(o + h - f))) * smoothstep(0.55, 1.0, h.z)); }
    c += uStars * vec3(0.8, 0.88, 1.0) * s * 0.9;
  }
  if (uHasCirrus > 0.5) {
    vec2 p = d.xy / mix(0.12, 1.2, smoothstep(-0.1, 1.0, d.z)) * vec2(0.55, 1.5) * 1.7;
    float n = fbm(vec3(p + 0.5 * vn(vec3(p * 1.3, 2.0)), 0.0)) + 0.12 * (vn(vec3(p * 9.0, 4.0)) - 0.5);
    c = mix(c, uWisp, 0.75 * smoothstep(0.47, 0.75, n) * smoothstep(0.02, 0.2, d.z));
  }
  return c;
}
`;

export const SKY_VERT = `precision highp float; in vec3 position; uniform mat4 uInvVP; uniform vec3 uEye; out vec3 vD;
void main() { gl_Position = vec4(position.xy, 1.0, 1.0); vec4 p = uInvVP * vec4(position.xy, 1.0, 1.0); vD = p.xyz / p.w - uEye; }`;
export const SKY_FRAG = `precision highp float; in vec3 vD; out vec4 o; ${SKY} void main() { o = vec4(min(skyFull(normalize(vD)), vec3(40.0)), 0.0); }`;

// lights は、uL に入れられる光の数。端末によっては64灯分の場所がない
export const frag = (clear, lights = 64) => `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
${defs}
in vec3 vL, vW, vN, vNL, vGen; flat in int vPart; flat in float vFlip;
out vec4 outColor;
uniform sampler2D tMat; uniform sampler2DShadow tShadow;
uniform mat4 uShadowVP; uniform vec3 uEye, uTint[6], uAir, uHaze, uFill; uniform vec4 uAirRange; uniform float uFillK, uHasTint[6], uPale, uMood, uAmbient, uRoom, uShadowSun, uShadowTexel, uDetail;
uniform int uLights; uniform vec4 uL[${lights * 4}];
${FETCH}
${SKY}
float px;                                               // 1画素が覆う長さ[m]。細かすぎる模様をならすのに使う
vec4 A, B, C, D; vec3 dimv, base, emit; float rnd, kind, hit, hue, metal, rough, coat, alpha, spec, height, mirror, wrap;
#define sat(x) clamp(x, 0.0, 1.0)
float ramp(float x, float a, float b) { return smoothstep(a, b, x); }
float ramp(float x, float a, float b, float lo, float hi) { return mix(lo, hi, a < b ? smoothstep(a, b, x) : 1.0 - smoothstep(b, a, x)); }
float noise(float s) { return mix(fbm(vL * s + rnd * vec3(37, 91, 13)), 0.5, sat(px * s * 1.4 - 0.25)); }
float noise(float s, vec3 k) { return mix(fbm(vL * k * s + rnd * vec3(37, 91, 13)), 0.5, sat(px * s * max(k.x, max(k.y, k.z)) * 1.4 - 0.25)); }
float cells(float u, float v, float w) { return h13(vec3(floor(u), floor(v), floor(w)) + 0.5 + 100.0); }
float cells(float u, float v) { return cells(u, v, 0.0); }
float line(float x, float w) { float f = max(fwidth(x), 1e-5), d = abs(fract(x) - 0.5); return min(1.0, w * 2.0 / f) * (1.0 - smoothstep(w * 0.6, max(w, w * 0.6 + f), d)); }
float gt(float a, float b) { float f = max(fwidth(a), 1e-5); return sat((a - b) / f + 0.5); }
float between(float q, float lo, float hi) { return gt(q, lo) * (1.0 - gt(q, hi)); }
vec3 k3(vec3 c, float f) { return min(c * f, vec3(1.0)); }
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 dye(vec3 c, vec3 t, float level) { return min(vec3(1.0), t * pow(max(lum(c), 1e-4) / level, 0.6)); }
vec3 green(vec3 c) { return uHasTint[3] > 0.5 ? dye(c, uTint[3], 0.3) : c; }
vec2 planar() { vec3 n = abs(vNL); float ax = n.x > 0.6 ? 1.0 : 0.0, az = n.z > 0.6 ? 1.0 : 0.0; return vec2(mix(vL.x, vL.y, ax), mix(vL.z, vL.y, az)); }
float edge() {
  if (kind < 0.5) return 1.0;
  vec3 e = abs(dimv - abs(vL));
  if (kind < 1.5) return max(min(e.x, e.y), min(max(e.x, e.y), e.z));
  return max(abs(dimv.x - length(vL.xy)), e.z);
}
float circuit(float scale, float width) {
  vec2 p = planar() * scale; float r = cells(p.x, p.y, rnd * 9.0), a = line(p.x, width), b = line(p.y, width);
  float wire = r > 0.45 ? a : b, d = length(fract(p) - 0.5), pad = (1.0 - smoothstep(0.17, 0.23, d)) * step(0.84, r);
  return max(wire * step(0.3, fract(r * 7.0)), pad) * (1.0 - sat(px * scale * 1.2 - 0.5));
}
void weather(vec3 c, float moss, float ro) {
  float big = noise(1.1), fine = noise(38.0), up = vN.z; bool clean = moss < 0.0;
  float streak = ramp(noise(5.0, vec3(1, 1, 0.09)), 0.5, 0.75) * ramp(up, 0.2, 0.6, 1.0, 0.0);
  base = mix(base, mix(base, c * vec3(0.75, 0.66, 0.52), 0.5), ramp(big, 0.3, 0.72));
  base = mix(base, c * 0.55, max(fine - 0.35, 0.0) * 0.5);
  base = mix(base, c * vec3(0.34, 0.27, 0.19), clean ? 0.0 : 0.4 * streak);
  base = mix(base, k3(c, 1.22), ramp(edge(), 0.002, 0.012, 1.0, 0.0) * ramp(noise(16.0), 0.4, 0.6));
  if (!clean) { vec3 q = vL * 1.6 + rnd * 20.0; q += 0.35 * vec3(vn(q * 5.0), vn(q * 5.0 + 9.0), vn(q * 5.0 + 17.0)); float k = abs(vn(q) - 0.5); base = mix(base, c * 0.12, 0.65 * (1.0 - smoothstep(0.0, 0.007 + px, k)) * min(1.0, 0.007 / max(px, 1e-4)) * ramp(big, 0.5, 0.62)); }
  height += fine * 0.18 + noise(9.0) * 0.35;
  if (moss > 0.0) { float g = ramp(up * 0.22 + noise(2.1), 0.98 - 0.36 * moss, 1.1 - 0.34 * moss); base = mix(base, mix(green(vec3(0.035, 0.09, 0.018)), green(vec3(0.16, 0.25, 0.05)), noise(24.0)), g); height += g * noise(60.0) * 1.2; }
  rough = ro + (fine - 0.5) * 0.3;
}
float strokes(float u, float v, float seed) {
  float fu = fract(u), fv = fract(v), o = 0.0, f = max(fwidth(u), fwidth(v));
  for (int i = 0; i < 6; i++) {
    bool hz = i < 3; float at = i == 0 ? 0.22 : i == 1 || i == 4 ? 0.5 : i == 2 ? 0.78 : i == 3 ? 0.27 : 0.73, r = cells(u, v, seed + 3.7 * float(i)), a = hz ? fv : fu, b = hz ? fu : fv;
    o = max(o, sat((0.05 - abs(a - at)) / max(f, 0.01) + 0.5) * step(0.17, b) * step(b, 0.55 + r * 0.4) * step(0.42, fract(r * 9.0)));
  }
  return o;
}
void plate(float v, vec2 size, out vec2 uv, out float tone, out float seam) {
  vec3 gain = uHasTint[4] > 0.5 ? uTint[4] : vec3(1.0), c = v * vec3(1.0, 1.08, 1.28) * gain;
  vec2 p = planar(); p.y /= size.y; p.x = p.x / size.x + floor(p.y) * 0.37; uv = p;
  seam = max(line(p.x, 0.012), line(p.y, 0.019)); tone = cells(p.x + 0.5, p.y + 0.5);
  vec2 f = (abs(fract(p) - 0.5) - vec2(0.06, 0.1)) * size; float rivet = 1.0 - smoothstep(0.004, 0.009, length(f)), dirt = noise(3.0);
  if (uPale > 0.5) {
    c = vec3(0.60, 0.555, 0.47) * gain; coat = 0.5;
    base = mix(mix(c * 0.82, c, tone), vec3(0.33, 0.25, 0.16), dirt * 0.25); float gold = max(seam, ramp(edge(), 0.005, 0.009, 1.0, 0.0));
    base = mix(base, vec3(0.82, 0.5, 0.16), gold); metal = gold; rough = ramp(dirt, 0.3, 0.7, 0.22, 0.42); height = -seam; return;
  }
  float chip = ramp(edge(), 0.003, 0.016, 1.0, 0.0) * ramp(noise(24.0), 0.42, 0.58), scratch = ramp(noise(30.0, vec3(1, 0.05, 0.12)), 0.70, 0.76, 0.0, 0.5), bare = max(chip, scratch);
  base = mix(c * 0.45, c * 1.7, tone * 0.5 + dirt * 0.5); base = mix(base, vec3(0.004), seam * 0.85);
  base = mix(base, vec3(0.42, 0.44, 0.48), max(bare, rivet * 0.6)); metal = 0.8; rough = ramp(dirt, 0.3, 0.7, 0.27, 0.55) - bare * 0.12; height = rivet * 0.8 - seam;
}
void air(vec3 c, float k) { if (uPale > 0.5) { if (k <= 0.0) discard; alpha = min(0.9, k * 0.32); emit = c * 1.1; } else { alpha = 0.0; emit = c * k; } }
float facing(vec3 N, vec3 V, float blend) { float c = sat(abs(dot(N, V))); return 1.0 - pow(c, blend < 0.5 ? 2.0 * blend : 0.5 / (1.0 - blend)); }
void compass(vec3 c, float R, vec3 c2, float wear) {
  float q = length(vL.xy) / R, a = atan(vL.y, vL.x) / 6.2831853, ring = q * 9.0, row = floor(ring), n = floor((row + 2.0) / 2.0) * 12.0, t = a * n + row * 0.5, w = n * 0.0096 / max(R, 1.0) / max(q, 0.05), fq = max(px / R, 1e-5);
  float joint = max(step(0.5 - w, abs(fract(t) - 0.5)), step(0.487, abs(fract(ring) - 0.5))) * sat(1.6 - px * 40.0), tone = cells(t, ring);
  base = mix(c * 0.74, k3(c, 1.08), tone);
  float band = max(between(q, 0.889, 0.966), between(q, 0.445, 0.555));
  base = mix(base, mix(c2 * 0.6, c2, tone), band * (0.55 + step(0.42, tone) * 0.4));
  float s8 = abs(fract(a * 8.0 + 0.5) - 0.5), sq = q + s8 * 0.74, gold = sat((0.006 - abs(sq - 0.42)) / fq + 0.5);
  base = mix(base, fract(a * 8.0) > 0.5 ? vec3(0.5, 0.33, 0.16) : c2, 0.8 * step(sq, 0.42));
  for (int i = 0; i < 4; i++) { float z = i == 0 ? 0.445 : i == 1 ? 0.555 : i == 2 ? 0.889 : 0.966; gold = max(gold, sat((0.0035 - abs(q - z)) / fq + 0.5)); }
  base = mix(base, c * 0.25, joint * 0.75); height = tone * 0.3 - joint; weather(c, wear, wear > 0.0 ? 0.42 : 0.22);
  base = mix(base, vec3(0.95, 0.55, 0.13), gold); metal = gold * 0.6; rough = mix(rough, 0.25, gold); mirror = wear > 0.0 ? 0.35 : 0.8;
}
void timber(vec3 c, float gloss) {
  float along, r = rnd * 31.0; if (dimv.z > max(dimv.x, dimv.y)) along = vL.z; else along = dimv.y > dimv.x ? vL.y : vL.x;
  float across = vL.x + vL.y * 0.8 + vL.z * 0.9 - along, n = fbm(vec3(along * 0.7 + r, across * 5.0, r) * 1.6), grain = fract(n * 9.0), por = mix(vn(vec3(along * 5.0, across * 120.0, r) * 5.0), 0.5, sat(px * 400.0 - 0.3));
  float f = mix(ramp(grain, 0.0, 0.8), 0.5, sat(px * 60.0 - 0.3)) * 0.7 + (por - 0.3) * 0.6;
  base = mix(k3(c, 0.5), k3(c, 1.12), f); base = mix(base, k3(c, 1.6), ramp(edge(), 0.003, 0.02, 1.0, 0.0) * 0.55);
  coat = 0.35; rough = gloss + f * 0.15; height = f * 0.6;
}
void painted(vec3 c) {
  float n = noise(4.0), fine = noise(42.0, vec3(1, 1, 0.12)), chip = ramp(edge(), 0.004, 0.022, 1.0, 0.0) * ramp(noise(13.0), 0.46, 0.56);
  base = mix(c * 0.9, c * 0.6, n); base = mix(base, c * 0.45, fine * 0.25); base = mix(base, mix(vec3(0.55, 0.36, 0.2), vec3(0.38, 0.22, 0.11), fine), chip);
  coat = 0.5; rough = ramp(n, 0.3, 0.7, 0.26, 0.46); height = fine * 0.4 - chip;
}
float petalAt(float a, float q, float n, float at, float h, float w) { float t = abs(fract(a * n) - 0.5), d = abs((q - at) / h); return step(t * 2.0 / w + d * d, 1.0); }

void shade(int k, vec3 N, vec3 V) {
  vec3 a = vec3(A.yzw), b = B.xyz; float n, m, q;
  switch (k) {
    case K_chrome: base = vec3(0.72, 0.75, 0.8); metal = 1.0; rough = ramp(noise(7.0), 0.35, 0.7, 0.1, 0.18) + noise(90.0, vec3(1, 1, 0.06)) * 0.08; if (uHasTint[0] > 0.5) base = dye(base, uTint[0], 0.75); break;
    case K_orb: base = 0.45 + 0.55 * a; metal = 0.3; rough = 0.15; emit = base * 0.75; break;
    case K_brass: case K_gilt: {
      n = noise(k == K_brass ? 4.0 : 7.0); base = mix(vec3(1.0, 0.68, 0.27), uPale > 0.5 || k == K_gilt ? vec3(0.88, 0.52, 0.15) : vec3(0.5, 0.26, 0.09), ramp(n, 0.4, 0.68)); base = mix(base, vec3(1.0, 0.75, 0.42), ramp(edge(), 0.004, 0.012, 0.8, 0.0));
      metal = 1.0; rough = ramp(n, 0.35, 0.7, 0.14, 0.34); if (uHasTint[1] > 0.5) base = dye(base, uTint[1], 0.62);
      if (uPale > 0.5 && k == K_brass) { metal = 0.6; emit = (uHasTint[1] > 0.5 ? uTint[1] : vec3(1.0, 0.5, 0.1)) * 0.07; } if (k == K_gilt) height = noise(26.0) * 0.5; } break;
    case K_metal: { vec2 u; float t, s; plate(A.y, vec2(0.42, 0.26), u, t, s); } break;
    case K_deck: { vec2 u; float t, s; plate(A.y, vec2(1.3, 0.7), u, t, s); mirror = 0.4; } break;
    case K_panel: {
      vec2 u; float t, s, gain = B.y > 0.0 ? B.y : 1.0; plate(B.x > 0.0 ? B.x : 0.05, vec2(0.5, 0.24), u, t, s);
      float wire = circuit(26.0, 0.06) * step(0.66, t) * (1.0 - s); vec2 l = u * vec2(11.0, 5.0), f = abs(fract(l) - 0.5); float r2 = cells(l.x, l.y), dot_ = step(f.x, 0.2) * step(f.y, 0.17) * step(0.62, r2) * step(t, 0.13) * sat(2.0 - px * 80.0);
      if (uPale > 0.5) base = mix(base, 0.1 + 0.8 * a, min(1.0, wire * 0.6 + dot_ * 0.9)); else emit = mix(a, vec3(1.0, 0.35, 0.05), dot_ * step(0.84, r2)) * (wire * 0.55 + dot_ * 1.5) * gain; } break;
    case K_matte: base = uPale > 0.5 && max(a.x, max(a.y, a.z)) < 0.1 ? vec3(0.5, 0.5, 0.52) : a; rough = 0.7; break;
    case K_glass: { vec3 c = A.y + A.z + A.w > 0.0 ? a : vec3(0.3, 0.45, 0.55); base = 0.15 * c; rough = 0.05; alpha = ramp(facing(N, V, 0.35), 0.2, 1.0, 0.05, 0.8); } break;
    case K_glow: {
      if (uPale > 0.5) { n = noise(11.0); float rim = ramp(edge(), 0.006, 0.010, 1.0, 0.0); base = mix(0.02 + 0.62 * a, 0.16 * a, facing(N, V, 0.4) * 0.7 + n * 0.3); base = mix(base, vec3(0.85, 0.53, 0.18), rim); metal = rim; coat = 1.0; rough = ramp(n, 0.3, 0.7, 0.16, 0.34); emit = (0.12 + 0.88 * a) * (1.0 - rim) * (0.05 + hit * 2.0); break; }
      float w = min(min(dimv.x, dimv.y) * 0.11, 0.014); q = edge() / max(w, 0.0005); float ring = ramp(q, 0.7, 1.0) * ramp(q, 1.9, 2.3, 1.0, 0.0), wire = circuit(22.0, 0.07) * ramp(q, 3.0, 3.4), rim = pow(facing(N, V, 0.3), 3.0);
      n = noise(9.0); metal = 0.65; base = mix(0.012 + 0.07 * a, 0.03 + 0.2 * a, n); rough = ramp(n, 0.3, 0.7, 0.16, 0.4); emit = a * (ring * 0.95 + wire * 0.2 + rim * 0.22 + 0.035 + hit * 5.0 * (0.62 + max(ring, wire) * 0.55)); } break;
    case K_light: air(a, hit * 5.0); break;
    case K_neon: { float s = B.x > 0.0 ? B.x : 1.0; base = uPale > 0.5 ? 0.05 + 0.85 * a : vec3(0.02); emit = a * s * (uPale > 0.5 ? 0.35 : 1.0); } break;
    case K_ember: base = vec3(0.02); emit = a * (B.x > 0.0 ? B.x : 1.0); break;
    case K_strip: base = uPale > 0.5 ? 0.05 + 0.8 * a : vec3(0.02); emit = a * (0.06 + hit) * (B.x > 0.0 ? B.x : 1.0) * (uPale > 0.5 ? 0.5 : 1.0); break;
    case K_string: base = vec3(0.6); metal = 1.0; rough = 0.25; emit = a * (0.06 + hit * 5.0); break;
    case K_column: { float f = facing(N, V, 0.35), co = uPale > 0.5 ? 0.1 : 0.35; air(mix(co + (1.0 - co) * a, a, f), hit * 5.0); } break;
    case K_haze: air(a, hit * 0.35); break;
    case K_puff: air(a, smoothstep(0.02, 0.2, length(vec3(st(vPart, 0).z, st(vPart, 1).z, st(vPart, 2).z))) * hit * 1.6 * pow(1.0 - vGen.z, 2.0) * pow(1.0 - facing(N, V, 0.5), 1.5)); break;
    case K_steam: { float f = abs(dot(N, V)), e = fbm(vL * 1.7 + rnd * vec3(37, 91, 13)) - 0.5; base = a; alpha = gl_FrontFacing == (vFlip > 0.0) ? min(0.8, hit * smoothstep(0.04, 1.0, f * f * 0.95 + e * 1.1)) : 0.0; } break;
    case K_jet: { float f = abs(dot(N, V)), z = vGen.z, w = fbm(vec3(vNL.xy * 1.3, z * 3.2 - hue) + rnd * 31.0) - 0.5; base = a; alpha = gl_FrontFacing == (vFlip > 0.0) ? min(0.85, hit * smoothstep(0.0, 0.8, f * 0.9 + w * 1.2) * pow(1.0 - z, 0.8) * smoothstep(0.0, 0.03, z)) : 0.0; } break;
    case K_duo: base = vec3(0.02); emit = mix(a, b, hue) * (0.1 + hit * 7.0); break;
    case K_beam: { float z = sat(vGen.z), soft = pow(1.0 - facing(N, V, 0.5), 2.2), dust = ramp(noise(0.7), 0.25, 0.75, 0.55, 1.15); air(mix(a, b, hue), hit * 0.8 * smoothstep(3.0, 10.0, distance(uEye, vW)) * (pow(z, 5.0) * 0.75 + pow(z, 1.3) * 0.16) * soft * dust); } break;
    case K_holo: { float rim = pow(facing(N, V, 0.35), 2.5), scan = 0.35 + 0.65 * line(vL.z * 7.0, 0.4), pic = rim;
      if (B.x < 0.5) { float g = atan(vL.y, vL.x) / 6.2831853, la = acos(clamp(1.0 - 2.0 * vGen.z, -1.0, 1.0)) / 3.14159; pic = rim * 0.5 + max(line(g * 24.0, 0.035), line(la * 12.0, 0.035)) * 0.45 + ramp(noise(0.55), 0.52, 0.54) * max(line(g * 96.0, 0.28), line(la * 48.0, 0.28)) * 0.55; } air(a, pic * scan * hit * 0.9); } break;
    case K_cloud: base = vec3(0.86); rough = 1.0; spec = 0.0; emit = mix(vec3(0.42, 0.56, 0.8), vec3(1.0, 0.98, 0.95), ramp(N.z, -0.7, 0.6)) * 0.32; alpha = ramp(facing(N, V, 0.5) + (noise(1.3) - 0.5) * 0.35, 0.55, 0.92, 1.0, 0.0); break;
    case K_skypane: { vec3 c = vec3(B.xyz), d = vec3(B.w, C.xy); vec3 e = mix(a, c, sat(uMood * 2.0)); if (C.w > 0.5) e = mix(a, mix(c, D.xyz, ramp(vGen.z, 0.25, 1.0)), sat(uMood * 2.0)); base = vec3(0.02); spec = 0.0; rough = 0.6; emit = mix(e, d, sat(uMood * 2.0 - 1.0)) * mix(0.75, 1.0, ramp(vGen.z, 0.0, 1.0)) * (C.z > 0.0 ? C.z : 1.0); } break;
    case K_felt: n = noise(70.0); base = mix(vec3(0.7, 0.64, 0.58), vec3(0.34, 0.3, 0.27), n); rough = 0.95; height = n; break;
    case K_felt_black: n = noise(70.0); base = mix(vec3(0.02, 0.019, 0.024), vec3(0.007), n); rough = 0.9; spec = 0.4; height = n * 0.7; break;
    case K_pearl: base = vec3(0.8, 0.78, 0.72); break;
    case K_ivory: base = vec3(0.2, 0.19, 0.17); rough = 0.35; spec = 0.6; break;
    case K_concrete: { float s = noise(6.0, vec3(1, 1, 0.08)); n = noise(5.0); base = mix(vec3(0.06, 0.062, 0.07), vec3(0.014, 0.015, 0.02), ramp(s, 0.4, 0.65) * ramp(n, 0.3, 0.7)); if (uHasTint[5] > 0.5) base *= uTint[5]; rough = ramp(s, 0.4, 0.65, 0.8, 0.35); height = n * 2.0; } break;
    case K_wet: n = fbm(vW * 0.6); base = vec3(0.008, 0.009, 0.013); spec = 1.8; rough = ramp(n, 0.44, 0.58, 0.06, 0.34); mirror = 1.0 - ramp(n, 0.44, 0.62, 0.0, 0.7); height = fbm(vW * 14.0) * ramp(n, 0.46, 0.6, 0.0, 0.5); break;
    case K_building: { float s = A.y, u = (vL.x + vL.y) / (0.62 + 0.3 * s), v = vL.z / 1.15, fu = fract(u), fv = fract(v), win = step(0.2, fu) * step(fu, 0.84) * step(0.32, fv) * step(fv, 0.78), r1 = cells(u, v, s * 97.0), r2 = cells(u, v, s * 97.0 + 11.0), r3 = cells(u, v, s * 97.0 + 23.0);
      float lit = max(step(0.76 + 0.12 * s, r1), step(0.86, cells(0.0, v, s * 31.0)) * step(0.25, r1)) * step(0.32 + r3 * 0.3, fv) * step(abs(vNL.z), 0.5); vec3 warm = mix(vec3(1.0, 0.52, 0.18), r2 > 0.7 ? vec3(0.35, 0.65, 1.0) : vec3(1.0, 0.78, 0.5), r2);
      vec3 c = mix(vec3(0.05, 0.045, 0.055), vec3(0.012), noise(0.25) * 0.8); c = mix(c, vec3(0.1, 0.1, 0.12), step(fv, 0.1) * 0.5); base = mix(c, vec3(0.006, 0.007, 0.01), win); rough = mix(0.85, 0.15, win); spec = 0.6; vec3 sky_ = uMood < 0.5 ? mix(vec3(0.9, 0.35, 0.25), vec3(0.55, 0.25, 0.75), uMood * 2.0) : mix(vec3(0.55, 0.25, 0.75), vec3(0.45, 0.45, 0.75), uMood * 2.0 - 1.0);
      emit = win * lit > 0.5 ? warm * (0.12 + r3 * 0.55) : sky_ * 0.05 * ramp(vW.z, -25.0, 14.0, 1.0, 0.0) * (1.0 - win); } break;
    case K_lacquer: { if (uPale > 0.5) { q = max(a.x, max(a.y, a.z)); vec3 c = 0.62 * (q > 0.1 ? a * max(1.0, 0.85 / q) : vec3(0.72, 0.71, 0.69)); n = noise(3.0); base = mix(c, 0.55 * c, n); base = mix(base, vec3(0.9, 0.8, 0.6), ramp(noise(170.0), 0.6, 0.7) * 0.35); coat = 1.0; metal = 0.35; rough = ramp(n, 0.3, 0.7, 0.2, 0.38); break; }
      float u = atan(vL.y, vL.x) * 42.0, v = vL.z * 110.0, t = mix(step(0.4, fract((floor(u) + floor(v)) * 0.25)), 0.5, sat(px * 110.0 - 0.3)); metal = 0.7; coat = 1.0; base = mix(0.6 * a, min(vec3(1.0), 1.2 * a + 0.01), t); rough = mix(0.45, 0.24, t); } break;
    case K_skin: { q = length(vL.xy) / max(dimv.x > 0.0 ? dimv.x : length(vGen), 0.001); if (kind < 0.5) q = length(vGen.xy * 2.0 - 1.0); float ring = ramp(q, 0.84, 0.86) * ramp(q, 0.9, 0.92, 1.0, 0.0), worn = ramp(q, 0.05, 0.5, 1.0, 0.0) * ramp(noise(14.0), 0.35, 0.65); base = mix(vec3(0.34, 0.315, 0.27), vec3(0.11), worn * 0.7); rough = 0.5; emit = (0.12 + 0.88 * a) * (ring + hit * ramp(q, 0.0, 1.0, 3.2, 1.3)); } break;
    case K_wood: { vec3 p = vL * vec3(3, 3, 0.35); float w = 0.5 + 0.5 * sin(p.x * 30.0 + (fbm(p * 2.4) - 0.5) * 34.0), g = mix(w, 0.5, sat(px * 70.0 - 0.3)) * 0.65 + noise(80.0, vec3(1, 1, 0.05)) * 0.35, d = length(vGen.xz - vec2(0.5, 0.45)); base = mix(mix(vec3(0.62, 0.24, 0.05), vec3(0.25, 0.065, 0.015), g), mix(a * 0.5, a * 0.12, g), ramp(d, 0.16, 0.42)); coat = 1.0; rough = ramp(g, 0.2, 0.8, 0.3, 0.45); } break;
    case K_iron: { if (uPale > 0.5) { base = 0.42 + 0.5 * a; rough = 0.3; coat = 0.5; break; } float f = noise(45.0), r = ramp(noise(4.0) * 0.8 + f * 0.2, 0.55, 0.64); base = mix(mix(a, a * 0.5, noise(1.5)), mix(vec3(0.2, 0.065, 0.02), vec3(0.05, 0.022, 0.014), f), r); metal = mix(0.55, 0.1, r); rough = mix(0.3, 0.8, r); height = f * 0.5; } break;
    case K_ebony: n = noise(50.0, vec3(1, 1, 0.04)); base = mix(vec3(0.03, 0.017, 0.012), vec3(0.085, 0.045, 0.028), n); rough = 0.4; break;
    case K_hazard: { vec2 p = planar(); float s = gt(fract((p.x + p.y) * 7.0), 0.5), w = ramp(noise(18.0), 0.5, 0.62); base = mix(mix(vec3(0.85, 0.45, 0.06), uPale > 0.5 ? vec3(0.75) : vec3(0.012), s), uPale > 0.5 ? vec3(0.7) : vec3(0.1), w); metal = 0.3; } break;
    case K_meter: { float dx = max(dimv.x, 0.001), u = abs(vL.x) / dx, s = ramp(abs(fract(vL.x * 16.0) - 0.5), 0.28, 0.34, 1.0, 0.0) * step(abs(fract(vL.z * 30.0 + 0.5) - 0.5), 0.4), on = step(floor(abs(vL.x) * 16.0) / max(dx * 16.0, 0.1), hit * 1.05); base = vec3(0.006); rough = 0.15; emit = mix(a, vec3(1.0, 0.12, 0.04), ramp(u, 0.6, 0.85)) * s * (0.07 + on * 2.6); } break;
    case K_screen: { float y = (fbm(vec3(vL.x * 9.0 + rnd * 40.0, 0.0, 0.0)) - 0.5) * (0.12 + hit * 0.5), w = 1.0 - smoothstep(0.004, 0.012 + px, abs(vL.z - y)); base = vec3(0.004); rough = 0.1; emit = a * (w * 2.0 + max(line(vL.x * 12.0, 0.03), line(vL.z * 12.0, 0.03)) * 0.12 + 0.03) * (0.6 + hit * 1.5); } break;
    case K_eye: base = vec3(0.01); rough = 0.08; coat = 1.0; emit = a * (2.2 + hit * 4.0); break;
    case K_enamel: { float chip = ramp(edge(), 0.002, 0.014, 1.0, 0.0) * ramp(noise(20.0), 0.45, 0.6), dirt = noise(3.5), wear = ramp(noise(11.0), 0.62, 0.68), s = max(line(vL.z * 4.0 + 0.3, 0.018), line(atan(vL.y, vL.x) * 0.955, 0.008)), bare = max(chip, wear * 0.8); base = mix(mix(a, a * 0.45, dirt), vec3(0.3), bare); base = mix(base, vec3(0.01), s * 0.9); coat = 0.6; metal = bare * 0.9; rough = ramp(dirt, 0.3, 0.7, 0.24, 0.45); height = -s; } break;
    case K_visual: { float t = hue, u = vL.x / max(dimv.x, 0.01), v = vL.z / max(dimv.z, 0.01), pic, mf, s = B.w;
      if (s < 0.5) { float top = -1.25 + fbm(vec3(floor(vL.x * 5.0) * 0.71, t * 2.2, 0.0) * 5.0) * (1.7 + hit * 1.3); pic = step(abs(fract(vL.x * 5.0) - 0.5), 0.38) * step(abs(fract(vL.z * 7.0) - 0.5), 0.34) * (0.05 + step(v, top)); mf = ramp(v, -0.8, 0.7); }
      else if (s < 1.5) { float d = length(vL.xz), r = d * 1.6 - t * 4.0; pic = max(line(r, 0.09), line(r * 3.0, 0.12) * 0.25) * ramp(d, 0.1, 2.8, 1.0, 0.25); mf = ramp(d, 0.2, 1.8); }
      else if (s < 2.5) { float dep = 0.6 / max(0.1 - v, 0.03), g = max(line(u * dep * 1.3 + 0.5, 0.06), line(dep + t * 4.0, 0.07)) * step(v, 0.02) * ramp(v, 0.05, -0.3, 0.1, 1.0), sv = (v - 0.36) * dimv.z, sun = step(length(vec2(vL.x, sv)), 0.72) * step(ramp(v, 0.6, 0.05, 0.1, 0.75), fract(v * 11.0)); pic = g + sun * step(0.02, v); mf = ramp(v, 0.0, 0.8); }
      else { vec2 p = abs(fract(vL.xz * 1.5) - 0.5); pic = line((p.x + p.y) * 2.0 + t * 2.0, 0.13); mf = ramp(v, -0.7, 0.7); }
      float dots = mix(line(vL.x * 26.0, 0.42) * line(vL.z * 26.0, 0.42), 0.6, sat(px * 40.0)); base = vec3(0.003); rough = 0.25; emit = mix(a, b, mf) * pic * (0.45 + dots * 0.55) * (0.28 + hit * 0.75); } break;
    case K_brick: { vec2 p = planar() * 3.2; float row = floor(p.y * 4.0), u = p.x * 2.0 + row * 0.5, m2 = max(line(u + 0.5, 0.018), line(p.y * 4.0 + 0.5, 0.05)); base = mix(a, a * 0.45, cells(u, p.y * 4.0)); base = mix(base, vec3(0.018, 0.016, 0.015), m2); base = mix(base, vec3(0.012, 0.01, 0.01), ramp(noise(0.8), 0.35, 0.7)); rough = 0.85; height = -m2 * 1.5; } break;
    case K_molten: n = noise(3.0); base = vec3(0.02, 0.01, 0.005); rough = 0.7; emit = mix(a * vec3(1, 0.75, 0.5), vec3(1.0, 0.36, 0.035), ramp(n, 0.4, 0.65)) * ramp(n, 0.3, 0.7, 0.3, 1.25) * (0.55 + hit * 0.8); break;
    case K_dial: { q = length(vL.xy) / dimv.x; float an = atan(vL.y, vL.x) / 6.2831853, ink = max(line(an * 12.0 + 0.5, 0.07) * between(q, 0.725, 0.905), line(an * 60.0 + 0.5, 0.1) * between(q, 0.845, 0.905)); ink = max(ink, max(between(q, 0.925, 0.955), between(q, 0.4, 0.42))); base = vec3(0.05, 0.04, 0.03); rough = 0.4; emit = a * (1.0 - ink * 0.97) * ramp(noise(1.5), 0.3, 0.7, 0.28, 0.6); } break;
    case K_planet: { vec3 g = vNL; float s = dot(N, vec3(uMood * 1.35 - 0.75, uMood * 0.75 - 0.35, uMood * 0.35 + 0.45)), bb = fbm(vL * 0.02 * vec3(0.25, 0.25, 2.6)) * 0.6 + fbm(vL * 0.06 * vec3(0.5, 0.5, 1.6)) * 0.4; vec3 c = mix(a, a * vec3(0.25, 0.2, 0.35) + vec3(0.05, 0.02, 0.06), ramp(bb, 0.38, 0.62)); base = vec3(0.0); spec = 0.0; emit = mix(c, vec3(0.35, 0.6, 1.0), pow(facing(N, V, 0.25), 2.5)) * (0.012 + ramp(s, -0.15, 0.75) * 0.5); } break;
    case K_moss: n = noise(1.2); base = mix(a * vec3(0.018, 0.02, 0.022), vec3(0.004, 0.009, 0.008), n); rough = ramp(n, 0.35, 0.6, 0.25, 0.9); emit = a * ramp(noise(9.0), 0.74, 0.8) * 0.7; height = noise(22.0) * 4.0; break;
    case K_leaf: { float v = max(line(vL.x + 0.5, 0.012), line((vL.z - abs(vL.x)) * 6.0, 0.05) * 0.5); base = mix(vec3(0.01, 0.07, 0.035), vec3(0.02, 0.028, 0.05), noise(5.0)); rough = 0.45; emit = a * (0.015 + v * (0.22 + hit * 1.6)); } break;
    case K_cap: { vec3 p = vL * 4.0, i = floor(p); float d = 9.0; for (int j = 0; j < 27; j++) { vec3 o = vec3(j % 3, (j / 3) % 3, j / 9) - 1.0; d = min(d, length(i + o + h33(i + o) - p)); } base = mix(0.05 + 0.3 * a, 0.02 + 0.1 * a, noise(4.0)); coat = 0.6; rough = 0.3; emit = a * ((1.0 - smoothstep(0.2, 0.27, d)) * 0.8 + facing(N, V, 0.4) * 0.22 + hit * 1.8); } break;
    case K_skin_soft: base = mix(vec3(0.42, 0.4, 0.44), vec3(0.16, 0.15, 0.2), noise(12.0, vec3(1, 1, 0.15))); rough = 0.55; emit = (0.4 + 0.6 * a) * ramp(vGen.z, 0.3, 1.0, 0.015, 0.13); break;
    case K_glassy: base = vec3(0.004, 0.012, 0.016); rough = 0.03; spec = 2.0; mirror = 1.0; height = noise(3.0) * 0.6; break;
    case K_plank: { vec2 p = planar(); n = noise(14.0, vec3(0.12, 1, 1)); float r = floor(p.y * 3.2), s = max(line(p.y * 3.2 + 0.5, 0.03), line(p.x * 0.5 + r * 0.37, 0.004)); base = mix(a, a * 0.35, n * 0.6 + cells(p.x * 0.5 + r * 0.37, p.y * 3.2) * 0.4); base = mix(base, vec3(0.002), s); if (uHasTint[2] > 0.5) base = dye(base, uTint[2], 0.28); rough = 0.48; height = -s; mirror = 0.3; } break;
    case K_plastic: if (uPale > 0.5) painted(a); else { base = mix(a, a * 0.86, noise(6.0)); coat = 0.6; rough = 0.32; } break;
    case K_gloss: base = mix(a, a * 0.86, noise(6.0)); coat = 0.6; rough = 0.32; break;
    case K_painted: painted(a); break;
    case K_marble: { vec2 p = planar(); float v = abs(noise(0.7, vec3(1, 1.6, 1)) - 0.5); n = noise(0.9); base = mix(a, a * 0.88, n); base = mix(base, a * 0.47, ramp(v, 0.0, 0.035, 0.45, 0.0)); base = mix(base, a * 0.36, max(line(p.x * 0.7, 0.0035), line(p.y * 0.7, 0.0035)) * 0.4); rough = 0.2; mirror = 0.6; } break;
    case K_stripes: { float c = B.w > 0.0 ? B.w : 12.0; q = (kind > 0.5 && kind < 1.5 ? vL.x : atan(vL.y, vL.x) / 6.2831853) * c / 2.0; base = mix(a, b, gt(fract(q), 0.5)); rough = 0.55; } break;
    case K_grass: base = mix(a, a * vec3(0.45, 0.55, 0.4), noise(1.3) * 0.6 + noise(30.0) * 0.4); rough = 0.9; height = noise(30.0) * 3.0; break;
    case K_water: if (uPale > 0.5) { base = mix(a * 0.8, a * 0.15, facing(N, V, 0.4)); rough = 0.06; coat = 1.0; emit = (0.15 + 0.85 * a) * (ramp(facing(N, V, 0.4), 0.0, 0.8, 0.45, 0.05) + hit * 3.0); } else { base = a; rough = 0.05; emit = (0.15 + 0.85 * a) * (0.25 + hit * 4.0); } break;
    case K_gem: base = mix(a * 0.8, a * 0.15, facing(N, V, 0.4)); rough = 0.06; coat = 1.0; emit = (0.15 + 0.85 * a) * (ramp(facing(N, V, 0.4), 0.0, 0.8, 0.45, 0.05) + hit * 3.0); break;
    case K_damask: { float u = vL.x * 5.2, v = vL.z * 3.4 + floor(u + 0.5) * 0.5, au = abs(fract(u + 0.5) - 0.5), av = abs(fract(v + 0.5) - 0.5); q = au * (1.0 + sin(av * 15.0) * 0.55) + av * 0.72; float p = max(ramp(q, 0.28, 0.30) * ramp(q, 0.335, 0.355, 1.0, 0.0), max(ramp(q, 0.13, 0.15, 1.0, 0.0), ramp(q, 0.19, 0.2) * ramp(q, 0.215, 0.225, 1.0, 0.0))); base = mix(mix(a * 0.32, a * 0.75, noise(2.0, vec3(1, 1, 0.2))), vec3(0.92, 0.6, 0.2), p); metal = p * 0.75; rough = 0.45; emit = a * (1.0 - p) * (0.04 + hit * 1.8); height = p * 0.6; } break;
    case K_timber: timber(a, B.x > 0.0 ? B.x : 0.35); if (uHasTint[2] > 0.5) base = dye(base, uTint[2], 0.28); break;
    case K_parquet: { vec2 u = vL.xy / 0.95; bool odd = fract((floor(u.x) + floor(u.y)) * 0.5) > 0.25; float p = odd ? u.y : u.x, r = odd ? u.x : u.y, s = fract(p) * 5.0, t = cells(floor(p) * 5.0 + s, r, odd ? 1.0 : 0.0), g = max(line(s + 0.5, 0.03), line(r + 0.5, 0.008)); base = mix(a * 0.45, k3(a, 1.2), fbm(vec3(p * 26.0, r * 2.0 + t * 40.0, 0.0) * 1.5) * 0.6 + t * 0.4); base = mix(base, a * 0.08, g * 0.85); if (uHasTint[2] > 0.5) base = dye(base, uTint[2], 0.28); coat = 0.5; rough = 0.34; height = -g * 0.5; mirror = 0.4; } break;
    case K_rug: { float R = B.w, an = atan(vL.y, vL.x) / 6.2831853; q = length(vL.xy) / R; vec3 cream = vec3(0.72, 0.60, 0.42), gold = vec3(0.85, 0.52, 0.12); base = q < 0.4 ? a : cream; base = mix(base, cream, petalAt(an, q, 16.0, 0.27, 0.12, 0.8)); base = mix(base, b, petalAt(an, q, 16.0, 0.27, 0.085, 0.5)); base = mix(base, gold, petalAt(an, q, 8.0, 0.09, 0.09, 0.8)); base = mix(base, a, petalAt(an, q, 48.0, 0.52, 0.055, 0.8)); base = mix(base, gold, petalAt(an, q, 48.0, 0.52, 0.03, 0.45)); base = mix(base, b, petalAt(an, q, 24.0, 0.655, 0.05, 0.55)); base = mix(base, b, step(0.74, q) * step(q, 0.93)); base = mix(base, cream, petalAt(an, q, 40.0, 0.835, 0.075, 0.8)); base = mix(base, a, petalAt(an, q, 40.0, 0.835, 0.045, 0.45));
      for (int i = 0; i < 5; i++) { float z = i == 0 ? 0.405 : i == 1 ? 0.6 : i == 2 ? 0.735 : i == 3 ? 0.935 : 0.975; base = mix(base, gold, step(abs(q - z), 0.006)); } base = mix(base, vec3(0.1, 0.06, 0.04), noise(95.0) * 0.45 + noise(1.3) * 0.3); rough = 0.95; spec = 0.2; height = noise(95.0) * 2.0; } break;
    case K_wallpaper: { float u = vL.x * 1.6, v = vL.z * 1.1 + floor(u) * 0.5; vec2 f = vec2((fract(u) - 0.5) / 1.6, (fract(v) - 0.5) / 1.1); float d = length(f), t = atan(fract(v) - 0.5, fract(u) - 0.5); base = mix(a, k3(a, 0.8), gt(fract(vL.x * 0.8), 0.5) * 0.5); base = mix(base, vec3(0.75, 0.55, 0.25), line(u, 0.012)); base = mix(base, b, step(d, 0.075 + sin(t * 5.0) * 0.028)); base = mix(base, vec3(0.9, 0.65, 0.2), step(d, 0.024)); base = mix(base, a * 0.5, noise(0.6) * 0.3); rough = 0.8; } break;
    case K_book: { float z = vGen.z, bd = max(step(abs(z - 0.14), 0.014), step(abs(z - 0.82), 0.014)); n = noise(30.0); base = mix(a * 0.75, a * 0.4, n); base = mix(base, a * 0.12, step(0.55, z) * step(z, 0.72)); base = mix(base, vec3(0.9, 0.58, 0.18), bd); metal = bd * 0.7; rough = 0.48; height = n * 0.5; } break;
    case K_ashlar: { float w = B.x > 0.0 ? B.x : 0.62, h = B.y > 0.0 ? B.y : 0.3; vec2 p = planar(); p.y /= h; p.x = p.x / w + floor(p.y) * 0.5; float j = max(line(p.x, 0.014), line(p.y, 0.014 * w / h)), t = cells(p.x + 0.5, p.y + 0.5); base = mix(a * 0.72, k3(a, 1.1), t); base = mix(base, a * vec3(0.3, 0.25, 0.19), j * 0.8); height = t * 0.5 - j * 1.4; weather(a, C.x > 0.5 ? B.z : 0.3, 0.62); } break;
    case K_stone: base = mix(a * 0.86, a, noise(2.3)); weather(a, C.x > 0.5 ? B.x : 0.2, 0.62); break;
    case K_compass: compass(a, B.x, C.w > 0.5 ? vec3(B.yzw) : vec3(0.10, 0.22, 0.30), C.w > 0.5 ? C.x : 0.12); break;
    case K_runes: { float R = B.w, an = atan(vL.y, vL.x) / 6.2831853, o = 0.0; compass(a, R, a * vec3(0.6, 0.75, 0.9), 0.55); q = length(vL.xy) / R; o = max(strokes(an * 40.0, (q - 0.585) / 0.07, 40.0) * between(q, 0.585, 0.655), strokes(an * 56.0, (q - 0.8) / 0.075, 56.0) * between(q, 0.8, 0.875));
      for (int i = 0; i < 5; i++) { float z = i == 0 ? 0.57 : i == 1 ? 0.67 : i == 2 ? 0.785 : i == 3 ? 0.89 : 0.3; o = max(o, step(abs(q - z), 0.0035) * 0.8); } float f = abs(fract(an * 6.0) - 0.5); o = max(o, step(abs(q + f * 0.52 - 0.56), 0.005) * between(q, 0.3, 0.57)); emit = mix(b, 0.04 + 0.96 * vec3(b.z, b.x, b.y), ramp(q, 0.3, 0.9)) * o * ramp(noise(0.5), 0.3, 0.7, 0.35, 1.0) * (0.35 + hit * 1.5); } break;
    case K_slab: { vec2 p = planar(); float wear = B.w, e = min(dimv.x - abs(vL.x), dimv.y - abs(vL.y)), top = step(0.5, N.z), inside = top * step(0.1, e), j = max(line(p.x / 0.62, 0.011), line(p.y / 0.62, 0.011)) * inside, t = cells(p.x / 0.62 + 0.5, p.y / 0.62 + 0.5); base = mix(a * 0.7, k3(a, 1.05), t); base = mix(base, a * 0.25, j * 0.75); base = mix(base, fract((p.x + p.y) * 5.0) > 0.5 ? b * 0.5 : b, inside * step(e, 0.2)); height = t * 0.3 - j; weather(a, wear, wear >= 0.0 ? 0.36 : 0.2); float g = top * max(step(abs(e - 0.1), 0.007), step(abs(e - 0.2), 0.007)); base = mix(base, vec3(0.95, 0.55, 0.13), g); metal = g * 0.6; } break;
    case K_stained: { vec2 p = vL.xz * 5.5, i = floor(p), best = vec2(0.0), bo = vec2(0.0); float d1 = 9.0, ed = 9.0; vec3 id = vec3(0.0);
      for (int j = 0; j < 9; j++) { vec2 o = vec2(j % 3, j / 3) - 1.0; vec3 h = h33(vec3(i + o, 3.0)); vec2 v = o + h.xy - (p - i); float d = dot(v, v); if (d < d1) { d1 = d; id = h; best = v; bo = o; } }
      for (int j = 0; j < 25; j++) { vec2 o = bo + vec2(j % 5, j / 5) - 2.0, v = o + h33(vec3(i + o, 3.0)).xy - (p - i), w = v - best; if (dot(w, w) > 1e-5) ed = min(ed, dot((best + v) * 0.5, normalize(w))); }
      float lead = 1.0 - smoothstep(0.03, 0.045 + px * 4.0, ed); vec3 c = mix(a * 0.55, 0.06 + 0.94 * a, id.x); if (id.y > 0.8) c = vec3(1.0, 0.72, 0.3); base = mix(c * 0.5, vec3(0.05), lead); rough = 0.12; coat = 0.5; emit = c * (1.0 - lead) * (0.3 + hit * 3.2); height = lead; } break;
    case K_rockface: { n = noise(0.55); float f = noise(6.0); base = mix(a, a * vec3(0.52, 0.45, 0.40), ramp(fract(vL.z * 0.42 + n * 1.5), 0.2, 0.8)); base = mix(base, a * 0.28, f * 0.55); base = mix(base, mix(green(vec3(0.05, 0.13, 0.02)), green(vec3(0.2, 0.3, 0.06)), f), ramp(N.z + noise(1.6) * 0.5, 0.62, 0.85)); spec = 0.4; rough = 0.9; height = f * 6.0 + noise(2.0) * 12.0; } break;
    case K_leafy: case K_blade: { bool fl = a.y < 0.95 * max(a.x, a.z); vec3 root = fl ? a * 0.32 : a * vec3(0.1, 0.14, 0.11), tip = mix(a, a * vec3(1.3, 0.92, 0.8), rnd) * (fl ? 0.72 : 0.6); float g = k == K_blade ? ramp(vGen.z, 0.0, 0.8) : ramp(distance(vGen, vec3(0.5, 0.5, 0.42)), 0.2, 0.46) * (0.45 + noise(5.0)); base = mix(root, tip, sat(g)); rough = 0.6; spec = 0.3; wrap = 0.25; } break;
    case K_turf: { n = noise(0.8) * 0.5 + noise(28.0) * 0.5; base = mix(a * vec3(0.35, 0.4, 0.35), a, n); base = mix(base, vec3(0.13, 0.08, 0.04), ramp(noise(1.7), 0.6, 0.72) * 0.8); rough = 0.95; spec = 0.2; height = noise(28.0) * 4.0; } break;
    case K_cumulus: { vec3 e = uMood < 0.5 ? mix(vec3(0.55, 0.68, 0.92), vec3(0.95, 0.36, 0.20), uMood * 2.0) : mix(vec3(0.95, 0.36, 0.20), vec3(0.10, 0.14, 0.32), uMood * 2.0 - 1.0); base = vec3(0.93); rough = 1.0; spec = 0.0; wrap = 0.3; emit = e * ramp(vGen.z, 0.0, 0.8, 0.42, 0.24); alpha = ramp(facing(N, V, 0.5) + (noise(4.5) - 0.5) * 0.45, 0.5, 0.95, 1.0, 0.0); } break;
    case K_falls: { float f = ramp(fbm(vec3(vGen.x * 9.0, vGen.z * 1.6 + hue, 0.0) * 2.0), 0.32, 0.68); vec3 e = uMood < 0.5 ? mix(vec3(0.7, 0.85, 1.0), vec3(1.0, 0.6, 0.4), uMood * 2.0) : mix(vec3(1.0, 0.6, 0.4), vec3(0.25, 0.4, 0.8), uMood * 2.0 - 1.0); base = mix(vec3(0.35, 0.58, 0.72), vec3(0.95, 0.97, 1.0), f); rough = 0.35; emit = e * 0.25; alpha = ramp(vGen.x, 0.0, 0.16) * ramp(vGen.x, 0.84, 1.0, 1.0, 0.0) * ramp(vGen.z, 0.0, 0.45) * (0.5 + f * 0.5); } break;
    case K_cloth: { float x = abs(vGen.x - 0.5), ex = 0.5 - x, d = x + abs(vGen.z - 0.6) * 2.4, g = max(step(0.06, ex) * step(ex, 0.11), max(step(abs(d - 0.3), 0.025), step(d, 0.1))); n = noise(2.0, vec3(3, 3, 0.25)); base = mix(mix(a * 0.35, a * 0.9, n), vec3(0.85, 0.55, 0.18), g); metal = g * 0.8; rough = 0.8; height = n * 8.0; } break;
    case K_floret: { float u = abs(vGen.x - 0.5), v = max(line(u / (0.25 + vGen.z * 0.6) * 6.0 + 0.5, 0.09), step(u, 0.012)); base = mix(0.03 + 0.25 * a, mix(0.10 + 0.55 * a, 0.25 + 0.6 * a, noise(3.0, vec3(1, 1, 0.3))), vGen.z); rough = 0.4; emit = mix(vec3(1.0, 0.8, 0.45), a, ramp(vGen.z, 0.0, 0.5)) * (v * (0.35 + hit * 0.9) + 0.05 + ramp(vGen.z, 0.0, 1.0, 1.0, 0.25) * hit * 0.8); } break;
    case K_vortex: { q = length(vL.xy) / dimv.x; float an = atan(vL.y, vL.x) / 6.2831853, s = an * 3.0 + sqrt(q) * 2.6 + hue, f = ramp(abs(fract(s) - 0.5), 0.0, 0.42) * ramp(fbm(vec3(sin(s * 6.2831853) * 1.2, q * 5.0, hue) * 2.2), 0.28, 0.72, 0.3, 1.3), co = ramp(q, 0.02, 0.34, 1.0, 0.0); base = vec3(0.0); spec = 0.0; emit = mix(mix(a, b, q), vec3(0.9, 0.95, 1.0), co) * (f * 0.9 + co * 2.2) * (0.55 + hit); } break;
    case K_grating: { vec2 p = planar(), g = p / 1.25; float t = cells(g.x + 0.5, g.y + 0.5), r2 = cells(g.x + 0.5, g.y + 0.5, 5.0), s = max(line(g.x, 0.012), line(g.y, 0.012)); vec2 f = abs(fract(g + 0.5) - 0.5); float grid = step(0.78, r2) * step(max(f.x, f.y), 0.41), hole = grid * (1.0 - max(line(p.x * 17.0, 0.17), line(p.y * 4.2, 0.05))); q = length(vL.xy) / B.x; float worn = ramp(noise(11.0), 0.42, 0.6), wet = ramp(noise(0.55), 0.46, 0.60), dirt = noise(3.0);
      base = mix(vec3(0.018, 0.02, 0.026), vec3(0.075, 0.08, 0.095), t * 0.5 + dirt * 0.5); base = mix(base, vec3(0.55, 0.27, 0.02), between(q, 0.925, 0.965) * step(0.5, fract((p.x + p.y) * 1.6)) * worn); base = mix(base, vec3(0.002), max(s, hole)); base = mix(base, vec3(0.006, 0.007, 0.01), wet * 0.6); if (uHasTint[4] > 0.5) base *= uTint[4]; metal = 0.55; spec = 1.6; rough = mix(0.42, 0.05, wet); mirror = 0.25 + 0.75 * wet; emit = a * hole * ramp(q, 0.1, 1.0, 1.0, 0.35) * (0.07 + hit * 0.5); height = -(s + hole) * (1.0 - wet * 0.85); } break;
    case K_glyphs: { float s = B.x > 0.0 ? B.x : 0.5, ink = strokes((vL.x + dimv.x) / s, (vL.z + dimv.z) / s, rnd * 50.0), e = min(dimv.x - abs(vL.x), dimv.z - abs(vL.z)); base = vec3(0.006); rough = 0.12; emit = mix(a, 0.25 + 0.75 * a, ink) * (0.10 + line(vL.z * 60.0, 0.3) * 0.04 + max(ink * 1.6, between(e, 0.03 * s, 0.09 * s))) * (0.55 + hit * 1.3) * (B.y > 0.0 ? B.y : 1.0); } break;
    case K_interior: { float s = rnd * 40.0, z = vL.z * 3.6, c = floor(vL.x * 11.0), goods = step(fract(z + 0.5), cells(c, z + 0.5, s) * 0.85) * step(vGen.z, 0.72); vec3 it = mix(a * 0.12, mix(vec3(0.7, 0.16, 0.08), vec3(0.1, 0.35, 0.45), cells(c, z, s + 7.0)), cells(c, z, s + 2.0)); base = vec3(0.01); rough = 0.08; coat = 0.5; emit = mix(a, it, goods) * (1.0 - line(z, 0.05) * 0.85) * ramp(noise(1.3, vec3(1, 1, 0.2)), 0.35, 0.7, 0.55, 1.25) * mix(0.45, 1.1, sat(vGen.z)) * (0.75 + hit * 0.6) * (B.x > 0.0 ? B.x : 1.0); } break;
    case K_wares: { vec2 p = vL.xz * vec2(13.0, 6.5), f = fract(p); float can = step(0.18, f.x) * step(f.x, 0.82) * step(0.16, f.y) * step(f.y, 0.82), h1 = cells(p.x, p.y, rnd * 30.0), h2 = cells(p.x, p.y, rnd * 30.0 + 4.0); vec3 c = mix(mix(vec3(0.9, 0.08, 0.05), vec3(0.05, 0.45, 0.85), h2), mix(vec3(0.95, 0.7, 0.1), vec3(0.15, 0.7, 0.3), h2), h1); base = vec3(0.02); rough = 0.06; coat = 1.0; emit = mix(0.5 + 0.5 * a, mix(c, vec3(0.9), step(0.4, f.y) * step(f.y, 0.55)), can) * max(can * 0.7, 0.32 + step(0.88, f.y) * step(f.y, 0.96)) * (0.8 + hit * 0.8); } break;
    case K_plaster: { vec2 p = planar() * 8.0; float t = max(line(p.x, 0.05), line(p.y, 0.05)), on = ramp(noise(0.9), 0.47, 0.5); base = mix(a, mix(a * 0.7, a * vec3(0.8, 1.1, 1.25), cells(p.x + 0.5, p.y + 0.5)), on); base = mix(base, a * 0.15, t * on * 0.8); height = -t * on; weather(a, 0.0, 0.5); } break;
    case K_hexdeck: { float v = A.y; vec3 c = vec3(A.zw, B.x); float s = 0.72; vec2 g = vec2(s, s * 1.7320508), p0 = (fract(vL.xy / g) - 0.5) * g, p1 = (fract(vL.xy / g + 0.5) - 0.5) * g, p = dot(p0, p0) < dot(p1, p1) ? p0 : p1, ce = vL.xy - p; float d = s / 2.0 - max(abs(p.x), abs(p.x) * 0.5 + abs(p.y) * 0.8660254), id = cells(ce.x * 2.0 / s + 0.25, ce.y * 2.0 / s + 0.25), i2 = cells(ce.x * 2.0 / s + 0.25, ce.y * 2.0 / s + 0.25, 4.0); q = length(ce) / B.y;
      float se = sat((0.012 - d) / max(px, 1e-4) + 0.5) * min(1.0, 0.024 / px), ins = sat((0.0055 - abs(d - 0.0605)) / max(px, 1e-4) + 0.5) * min(1.0, 0.011 / px), dirt = noise(4.0), wave = ramp(abs(q - (1.05 - hit)), 0.0, 0.3, 1.0, 0.0); base = mix(v * vec3(0.5, 0.53, 0.6), v * vec3(1.1, 1.13, 1.2), id * 0.7 + dirt * 0.3); if (id > 0.965) base = 0.16 * c + 0.01; base = mix(base, vec3(0.004), max(se, ins)); if (uHasTint[4] > 0.5) base *= uTint[4]; metal = 0.35; rough = ramp(dirt, 0.3, 0.7, 0.18, 0.4) + id * 0.12; mirror = 0.6; emit = c * (se * (0.12 + wave * 0.95) + step(0.72, i2) * ins * 1.3); height = -max(se, ins * 0.5); } break;
    case K_hull: { float v = A.y; vec2 p = planar(); float w = p.y / 0.34, u = p.x / 0.5 + 0.3 + floor(w) * 0.41, big = cells(u + 0.5, w + 0.5), s = max(line(u, 0.009), line(w, 0.013)), sp = step(0.62, big), fi = max(line(u * 3.0 + 0.5, 0.02), line(w * 3.0 + 0.5, 0.03)) * sp, t = cells(u * 3.0, w * 3.0) * sp + big * 0.5, dirt = noise(2.6), str = ramp(noise(7.0, vec3(1, 1, 0.07)), 0.5, 0.75); vec3 c = v * vec3(1.0, 1.01, 1.03); base = mix(c * 0.88, c, t); if (t > 0.972) base = v * vec3(0.45, 0.46, 0.5); base = mix(base, v * vec3(0.42, 0.37, 0.31), (dirt * 0.5 + str * 0.5) * 0.38); float g = max(s, fi * 0.7); base = mix(base, vec3(0.008), g * 0.9); if (uHasTint[4] > 0.5) base *= uTint[4]; metal = 0.1; rough = ramp(dirt, 0.3, 0.7, 0.28, 0.5); height = t * 0.25 - g; } break;
    default: base = a;
  }
}

float shadowAt(vec3 p, vec3 N) {
  vec4 q = uShadowVP * vec4(p + N * uShadowTexel * 1.6, 1.0); vec3 c = q.xyz * 0.5 + 0.5;
  if (any(lessThan(c.xy, vec2(0.0))) || any(greaterThan(c.xy, vec2(1.0))) || c.z > 1.0) return 1.0;
  float s = 0.0, r = 1.4 / float(textureSize(tShadow, 0).x), an = h13(vec3(gl_FragCoord.xy, 1.0)) * 6.28; mat2 m = mat2(cos(an), sin(an), -sin(an), cos(an));
  for (int i = 0; i < 6; i++) { float a = float(i) * 2.39996, k = sqrt((float(i) + 0.5) / 6.0); s += texture(tShadow, vec3(c.xy + m * vec2(cos(a), sin(a)) * k * r * 1.6, c.z - 0.0006)); }
  return s / 6.0;
}
float D_GGX(float nh, float a) { float d = nh * nh * (a * a - 1.0) + 1.0; return a * a / (3.14159 * d * d); }
float V_S(float nl, float nv, float a) { float k = a * 0.5; return 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)); }

void main() {
  px = length(fwidth(vL)); if (px <= 0.0) px = 1e-4;
  vec4 p0 = pt(vPart, 0), p1 = pt(vPart, 1), p2 = pt(vPart, 2), s = st(vPart, 3);
  int mi = int(p0.w + 0.5) * 4; A = texelFetch(tMat, ivec2(mi & 1023, mi >> 10), 0); B = texelFetch(tMat, ivec2((mi + 1) & 1023, mi >> 10), 0); C = texelFetch(tMat, ivec2((mi + 2) & 1023, mi >> 10), 0); D = texelFetch(tMat, ivec2((mi + 3) & 1023, mi >> 10), 0);
  kind = p1.w; dimv = p2.xyz; rnd = p2.w; hit = s.x; hue = s.y;
  int k = int(A.x + 0.5);
  vec3 V = normalize(uEye - vW), N = normalize(vN) * (gl_FrontFacing == (vFlip > 0.0) ? 1.0 : -1.0);
  base = vec3(0.5); emit = vec3(0.0); metal = 0.0; rough = 0.5; coat = 0.0; alpha = 1.0; spec = 1.0; height = 0.0; mirror = 0.0; wrap = 0.0;
  shade(k, N, V);
  float dist = distance(uEye, vW);
${clear ? `
  vec3 col = emit;
  if (k == K_glass) { vec3 R = reflect(-V, N); col = skyLow(R) * 0.6 + base * 0.2; for (int i = 0; i < uLights; i++) { vec4 l0 = uL[i * 4], l1 = uL[i * 4 + 1]; vec3 L = l0.w < 0.5 ? l1.xyz : normalize(l0.xyz - vW); col += uL[i * 4 + 2].xyz * pow(max(dot(R, L), 0.0), 200.0) * (l0.w < 0.5 ? 8.0 : 0.02); } }
  else if (k == K_falls) { col = emit + base * (ramp3(0.5) * 0.8 + uL[2].xyz * step(uL[0].w, 0.5) * 0.1); }
  else if (k == K_steam || k == K_jet) {                       // 湯気。まわりの照明をやわらかく受ける
    vec3 l = ramp3(N.z) * 1.4 + 0.05; for (int i = 0; i < uLights; i++) { vec4 l0 = uL[i * 4], l1 = uL[i * 4 + 1], l2 = uL[i * 4 + 2], l3 = uL[i * 4 + 3]; vec3 L = l1.xyz; float e = 1.0;
      if (l0.w > 0.5) { vec3 d = l0.xyz - vW; float r2 = dot(d, d); L = d / sqrt(r2); e = 1.0 / (r2 + l2.w * l2.w * 0.25); if (l0.w > 2.5) e *= max(dot(L, l1.xyz), 0.0); else if (l0.w > 1.5) e *= smoothstep(l1.w, mix(l1.w, 1.0, max(l3.x, 0.02)), dot(L, l1.xyz)); }
      l += l2.xyz * e * (0.62 + 0.38 * dot(N, L)) * 0.22; }
    col = base * min(l, vec3(1.6)); if (alpha <= 0.002) discard; }
  else if (k == K_cloud) col = emit + base * ramp3(N.z) * 0.5;
  col *= 1.0 - 0.85 * s.z;
  bool add = alpha <= 0.0; if (add) { outColor = vec4(min(col, vec3(30.0)), 0.0); return; }
  outColor = vec4(min(col, vec3(30.0)) * alpha, alpha);
` : `
  if (alpha < 0.999 && alpha < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
  if (height != 0.0 && uDetail > 0.5) {                        // 凹凸
    float fade = 1.0 - sat(px * 90.0); vec3 dx = dFdx(vW), dy = dFdy(vW), r1 = cross(dy, N), r2 = cross(N, dx); float det = dot(dx, r1);
    vec3 g = sign(det) * (clamp(dFdx(height), -0.6, 0.6) * r1 + clamp(dFdy(height), -0.6, 0.6) * r2) * 0.0035; N = normalize(abs(det) * N - g * fade);
  }
  rough = clamp(rough, 0.045, 1.0); base = max(base, vec3(0.0));
  float nv = max(abs(dot(N, V)), 1e-3), al = rough * rough; vec3 F0 = mix(vec3(0.04 * spec), base, metal), dif = base * (1.0 - metal), col = emit;
  float sh = shadowAt(vW, normalize(vN) * (gl_FrontFacing == (vFlip > 0.0) ? 1.0 : -1.0));
  for (int i = 0; i < uLights; i++) {
    vec4 l0 = uL[i * 4], l1 = uL[i * 4 + 1], l2 = uL[i * 4 + 2], l3 = uL[i * 4 + 3]; vec3 L; float e = 1.0;
    if (l0.w < 0.5) L = l1.xyz;                                 // 平行光
    else {
      vec3 d = l0.xyz - vW; float r2 = dot(d, d); L = d / sqrt(r2); e = 1.0 / (r2 + l2.w * l2.w * 0.25);
      if (l0.w > 2.5) e *= max(dot(L, l1.xyz), 0.0);            // 面光源
      else if (l0.w > 1.5) e *= smoothstep(l1.w, mix(l1.w, 1.0, max(l3.x, 0.02)), dot(L, l1.xyz));
    }
    float nl = dot(N, L); if (l3.z > 0.5) e *= mix(1.0, sh, l3.z > 1.5 ? 1.0 : 0.8);
    float dl = wrap > 0.0 ? max(nl, 0.0) * (1.0 - wrap) + max(-nl, 0.0) * wrap + wrap * 0.15 : max(nl, 0.0);
    if (e * dl <= 0.0) continue;
    vec3 rad = l2.xyz * e, H = normalize(L + V); float nh = max(dot(N, H), 0.0), vh = max(dot(V, H), 0.0), a2 = min(1.0, al + l3.w); vec3 F = F0 + (1.0 - F0) * pow(1.0 - vh, 5.0);
    col += rad * dl * dif / 3.14159;
    if (nl > 0.0) { col += rad * nl * l3.y * F * D_GGX(nh, a2) * V_S(nl, nv, a2) * pow(al / a2, 2.0); if (coat > 0.0) col += rad * nl * l3.y * coat * 0.04 * D_GGX(nh, 0.03 + l3.w) * V_S(nl, nv, 0.03); }
  }
  vec3 R = reflect(-V, N), amb = mix(ramp3(N.z * 0.75), (uHor + uZen + uGnd) / 3.0, 0.35);
  amb = mix(amb, uFill, uFillK);
  vec3 env = mix(uHasSun > 0.5 ? min(skyLow(R), vec3(3.0)) : ramp3(R.z), amb, al); env = mix(env, uFill, uFillK);
  vec4 r = rough * vec4(-1, -0.0275, -0.572, 0.022) + vec4(1, 0.0425, 1.04, -0.04); float a4 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; vec2 ab = vec2(-1.04, 1.04) * a4 + r.zw;
  float open = mix(uRoom, 1.0, smoothstep(0.15, 0.9, R.z));     // 横を向いた映り込みは、まわりの物に隠れる
  col += (dif * amb * uAmbient + env * (F0 * ab.x + ab.y * min(1.0, spec)) * mix(1.0, open, 1.0 - metal) + ramp3(R.z) * coat * 0.04 * open);
  col *= 1.0 - 0.85 * s.z;                                     // 消音した楽器
  if (uAirRange.z > 0.5 && k != K_skypane && k != K_ember && k != K_neon) col = mix(col, uAir, 0.8 * smoothstep(uAirRange.x, uAirRange.y, dist));
  col += uHaze * (1.0 - exp(-dist * uAirRange.w));
  float m = mirror * step(0.7, N.z) * (0.04 + 0.96 * pow(1.0 - nv, 5.0) + metal * 0.35) * (1.0 - rough * 0.6);
  outColor = vec4(min(max(col, vec3(0.0)), vec3(60.0)), sat(m * 2.0));
`}
}`;

export const POST_VERT = `precision highp float; in vec3 position; out vec2 uv; void main() { uv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// サンプラーの精度は、指定しないと lowp になる。スマホでは本当に粗くなり、奥行きや明るい色が壊れる
const P = `precision highp float; precision highp sampler2D; in vec2 uv; out vec4 o; uniform sampler2D tA, tB, tD, tAO; uniform vec2 uPx; uniform float uK;\n`;
export const DOWN = P + `uniform float uThr; void main() { vec3 c = vec3(0.0); float w = 0.0; for (int i = 0; i < 4; i++) { vec2 d = vec2(i & 1, i >> 1) * 2.0 - 1.0; vec3 s = texture(tA, uv + d * uPx * 0.5).rgb; float l = max(s.r, max(s.g, s.b)), q = uThr > 0.0 ? 1.0 / (1.0 + l * 0.15) : 1.0; if (uThr > 0.0) { float k = clamp(l - uThr + 0.4, 0.0, 0.8); s *= max(k * k / 1.6, l - uThr) / max(l, 1e-4); } c += s * q; w += q; } o = vec4(c / w, 1.0); }`;
export const UP = P + `void main() { vec3 c = texture(tA, uv).rgb * 4.0; for (int i = 0; i < 4; i++) { vec2 d = vec2(i & 1, i >> 1) * 2.0 - 1.0; c += texture(tA, uv + d * uPx).rgb; } c += 2.0 * (texture(tA, uv + vec2(uPx.x, 0)).rgb + texture(tA, uv - vec2(uPx.x, 0)).rgb + texture(tA, uv + vec2(0, uPx.y)).rgb + texture(tA, uv - vec2(0, uPx.y)).rgb); o = vec4(c / 16.0 * uK, 1.0); }`;
export const AO = P + `uniform mat4 uProj, uInvProj;
vec3 at(vec2 q) { vec4 p = uInvProj * vec4(q * 2.0 - 1.0, texture(tD, q).r * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
void main() {
  float d = texture(tD, uv).r; if (d >= 1.0) { o = vec4(1.0); return; }
  vec3 p = at(uv), r = at(uv + vec2(uPx.x, 0)) - p, l = p - at(uv - vec2(uPx.x, 0)), u = at(uv + vec2(0, uPx.y)) - p, b = p - at(uv - vec2(0, uPx.y)); vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  float a0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.283, occ = 0.0;
  for (int k = 0; k < 2; k++) { float R = k == 0 ? 0.28 : 1.1, s = min(R * uProj[1][1] * 0.5 / -p.z, 0.25);
    for (int i = 0; i < 7; i++) { float a = a0 + float(i) * 2.39996 + float(k), q = (float(i) + 0.6) / 7.0; vec2 c = uv + vec2(cos(a) * uPx.x / uPx.y, sin(a)) * q * s; vec3 v = at(c) - p; float L = length(v); occ += max(dot(n, v) / (L + 1e-4) - 0.12, 0.0) * smoothstep(R * 1.6, R * 0.4, L); } }
  o = vec4(pow(clamp(1.0 - occ / 14.0 * 2.3, 0.0, 1.0), 1.25), 0.0, 0.0, 1.0);
}`;
export const FINAL = P + `uniform mat4 uProj, uInvProj; uniform mat3 uView; uniform float uExp, uBloom, uPunch, uAO, uSSR, uFringe;
vec3 at(vec2 q, float d) { vec4 p = uInvProj * vec4(q * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
vec3 agx(vec3 c) {
  c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104) * c;
  c = (clamp(log2(max(c, 1e-10)), -12.47393, 4.026069) + 12.47393) / 16.5; vec3 x = c * c, y = x * x;
  c = 15.5 * y * x - 40.14 * y * c + 31.96 * y - 6.868 * x * c + 0.4298 * x + 0.1191 * c - 0.00232;
  if (uPunch > 0.5) { float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = pow(max(c, 0.0), vec3(1.2)); l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = l + 1.25 * (c - l); }
  c = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c;
  return clamp(c, 0.0, 1.0);
}
void main() {
  vec4 s = texture(tA, uv); vec3 c = s.rgb;
  if (uFringe > 0.0) { vec2 q = (uv - 0.5) * 2.0 * uFringe; c.r = texture(tA, uv - q).r; c.b = texture(tA, uv + q).b; }      // 端ほど、赤は外へ、青は内へずれる
  float d = texture(tD, uv).r;
  if (uAO > 0.0 && d < 1.0) { float a = 0.0; for (int i = 0; i < 4; i++) a += texture(tAO, uv + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * uPx).r; float l = max(c.r, max(c.g, c.b)); c *= mix(1.0, a / 4.0, uAO * (1.0 - smoothstep(1.0, 3.0, l))); }
  if (uSSR > 0.5 && s.a > 0.03 && d < 1.0) {                    // 床の映り込み
    vec3 p = at(uv, d), n = uView * vec3(0, 0, 1), r = reflect(normalize(p), n); float t = 0.06, last = 0.0, h = 0.0; vec2 q = uv;
    for (int i = 0; i < 36; i++) {
      vec3 x = p + r * t; vec4 e = uProj * vec4(x, 1.0); q = e.xy / e.w * 0.5 + 0.5; if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0 || e.w < 0.0) break;
      float g = at(q, texture(tD, q).r).z - x.z;
      if (g > 0.0 && g < 0.2 + (t - last) * 1.5) { float lo = last, hi = t; for (int k = 0; k < 6; k++) { float m = (lo + hi) * 0.5; x = p + r * m; e = uProj * vec4(x, 1.0); q = e.xy / e.w * 0.5 + 0.5; if (at(q, texture(tD, q).r).z > x.z) hi = m; else lo = m; } h = 1.0 - smoothstep(6.0, 22.0, t); break; }
      last = t; t = t * 1.14 + 0.04;
    }
    vec2 f = smoothstep(vec2(0.0), vec2(0.12), q) * smoothstep(vec2(0.0), vec2(0.12), 1.0 - q); vec3 m = mix(texture(tB, q).rgb * 0.5, texture(tA, q).rgb, 0.75); c += min(m, vec3(6.0)) * h * f.x * f.y * s.a * 0.75;
  }
  c += texture(tB, uv).rgb * uBloom;
  c = agx(c * uExp); vec2 v = uv - 0.5; c *= 1.0 - dot(v, v) * 0.22;
  o = vec4(c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0, dot(c, vec3(0.299, 0.587, 0.114)));
}`;
// 縁を滑らかにする。明るさは alpha に入っている。
// 描き終えた画に重ねる文字。画像は枠の形で作ってあるので、窓の形が違うときは、はみ出さない大きさに合わせる
export const TITLE = P + `uniform vec4 uFit; void main() { vec2 q = (uv - uFit.zw) * uFit.xy + uFit.zw; q.y = 1.0 - q.y; vec4 c = texture(tA, clamp(q, 0.0, 1.0)); c.a *= uK; o = vec4(c.rgb * c.a, c.a); }`;
export const FXAA = P + `
float L(vec2 q) { return textureLod(tA, q, 0.0).a; }
void main() {
  float m = L(uv), n = L(uv + vec2(0, uPx.y)), s = L(uv - vec2(0, uPx.y)), e = L(uv + vec2(uPx.x, 0)), w = L(uv - vec2(uPx.x, 0)), hi = max(m, max(max(n, s), max(e, w))), lo = min(m, min(min(n, s), min(e, w))), range = hi - lo;
  if (range < max(0.035, hi * 0.11)) { o = vec4(texture(tA, uv).rgb, 1.0); return; }
  float nw = L(uv + vec2(-uPx.x, uPx.y)), ne = L(uv + uPx), sw = L(uv - uPx), se = L(uv + vec2(uPx.x, -uPx.y));
  bool hz = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e) >= abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m) + abs(sw + se - 2.0 * s);
  float l1 = hz ? s : w, l2 = hz ? n : e, g1 = abs(l1 - m), g2 = abs(l2 - m), len = hz ? uPx.y : uPx.x, g = 0.25 * max(g1, g2), avg; if (g1 >= g2) { len = -len; avg = 0.5 * (l1 + m); } else avg = 0.5 * (l2 + m);
  vec2 c = uv + (hz ? vec2(0, len * 0.5) : vec2(len * 0.5, 0)), st = hz ? vec2(uPx.x, 0) : vec2(0, uPx.y), a = c, b = c; float da = 0.0, db = 0.0; bool ra = false, rb = false;
  for (int i = 0; i < 10; i++) { float k = i < 4 ? 1.0 : i < 7 ? 2.0 : 5.0; if (!ra) { a -= st * k; da = L(a) - avg; ra = abs(da) >= g; } if (!rb) { b += st * k; db = L(b) - avg; rb = abs(db) >= g; } if (ra && rb) break; }
  float d1 = hz ? uv.x - a.x : uv.y - a.y, d2 = hz ? b.x - uv.x : b.y - uv.y, off = 0.5 - min(d1, d2) / (d1 + d2); if (((d1 < d2 ? da : db) < 0.0) == (m < avg)) off = 0.0;
  float sub = clamp(abs((2.0 * (n + s + e + w) + nw + ne + sw + se) / 12.0 - m) / range, 0.0, 1.0); sub = (3.0 - 2.0 * sub) * sub * sub; off = max(off, sub * sub * 0.75);
  o = vec4(textureLod(tA, uv + (hz ? vec2(0, off * len) : vec2(off * len, 0)), 0.0).rgb, 1.0);
}`;
