// MIDIをFluidSynthで合成する。曲の全体を先に作るので、時刻の合わせ方は音声ファイルと変わらない。
// FluidSynthはLGPL 2.1。配布元から、中身を確かめて読み込む。
const FROM = 'https://cdn.jsdelivr.net/npm/js-synthesizer@1.13.0/';
const FILES = {
  sf2: ['externals/libfluidsynth-2.4.6.js', 'sha384-Kib9BwtbKTKP35fyurDeiGuSR7NcshMlEHrxanI0lKuA77oOR0ENqmO9pQNrMtos'],
  sf3: ['externals/libfluidsynth-2.4.6-with-libsndfile.js', 'sha384-WTg7oAh7Bh5C5L3oSoo/MkMtayJlNQadLqWit0eLoV/XrunUcOk+5XTj5W01yJS4'],
  js: ['dist/js-synthesizer.min.js', 'sha384-J6mDeMHhabxEMixWCCNMkhoZEcXIUtaoDdpy4UQO6NemQo1vfg76rGbnmfQAcBvI'],
};
const BLOCK = 8192, TAIL = 4;                                // 1回に作る長さ、曲の後に残す響きの上限(秒)
let font = null, loaded = null, chain = Promise.resolve();

async function read(url, options) {
  let r; try { r = await fetch(url, options); } catch { r = null; }
  if (!r?.ok) throw new Error('Could not load the synthesizer or SoundFont. Playing without sound.');
  return r;
}
async function script([path, integrity]) {
  const url = URL.createObjectURL(await (await read(FROM + path, { integrity })).blob());
  try { importScripts(url); } finally { URL.revokeObjectURL(url); }
}
async function bank(url) {                                   // 30MBほどあるので、2回目からは端末に残したものを使う。中身が変わるとURLも変わる
  let shelf = null; try { shelf = await caches.open('animidi-soundfont'); } catch { /* 保存できない環境 */ }
  const kept = await shelf?.match(url).catch(() => null); if (kept) return kept.arrayBuffer();
  const data = await (await read(url)).arrayBuffer();
  if (shelf) try { for (const old of await shelf.keys()) await shelf.delete(old); await shelf.put(url, new Response(data)); } catch { /* 空きがない */ }
  return data;
}
async function prepare(url) {
  const data = bank(url); data.catch(() => {});
  await script(FILES[new URL(url).pathname.endsWith('.sf3') ? 'sf3' : 'sf2']); await script(FILES.js);
  await JSSynth.waitForReady(); font = await data;
}
async function render(midi, rate, fixed) {                    // fixed は、パートごとの音を元の合成と同じ大きさにするときの倍率
  const s = new JSSynth.Synthesizer(); s.init(rate);
  try {
    s.setGain(0.4); await s.loadSFont(font); await s.addSMFDataToPlayer(midi); await s.playPlayer();
    const parts = []; let peak = 0, tail = 0;
    while (s.isPlayerPlaying() || (s.isPlaying() && tail++ < TAIL * rate / BLOCK)) {
      const p = [new Float32Array(BLOCK), new Float32Array(BLOCK)]; s.render(p); parts.push(p);
      for (const c of p) for (const v of c) { const a = Math.abs(v); if (a > peak) peak = a; }
    }
    if (!parts.length) throw new Error('There are no audible notes');
    const gain = fixed ?? (peak ? 10 ** (-1 / 20) / peak : 1);          // audio.py と同じく、最大を -1dB に揃える
    const [left, right] = [0, 1].map(k => { const out = new Float32Array(parts.length * BLOCK); parts.forEach((p, i) => out.set(p[k], i * BLOCK)); for (let i = 0; i < out.length; i++) out[i] *= gain; return out; });
    return { left, right, gain };
  } finally { s.close(); }
}
async function stream(midi, rate) {                          // 曲の全体を波形のまま持たず、少しずつBlobへ移しながら合成する
  const s = new JSSynth.Synthesizer(); s.init(rate);
  try {
    s.setGain(0.4); await s.loadSFont(font); await s.addSMFDataToPlayer(midi); await s.playPlayer();
    const pieces = []; let some = [], peak = 0, tail = 0, frames = 0;
    const flush = () => { if (some.length) pieces.push(new Blob(some)); some = []; };       // [左, 右] の BLOCK ずつの並び
    while (s.isPlayerPlaying() || (s.isPlaying() && tail++ < TAIL * rate / BLOCK)) {
      const p = [new Float32Array(BLOCK), new Float32Array(BLOCK)]; s.render(p); some.push(...p); frames += BLOCK;
      for (const c of p) for (let i = 0; i < BLOCK; i++) { const a = Math.abs(c[i]); if (a > peak) peak = a; }
      if (some.length >= 64) flush();
    }
    flush(); if (!frames) throw new Error('There are no audible notes');
    const gain = peak ? 10 ** (-1 / 20) / peak : 1, out = [];
    for (const [i, b] of pieces.entries()) {
      const d = new Float32Array(await b.arrayBuffer()), n = d.length / 2, left = new Float32Array(n), right = new Float32Array(n); pieces[i] = null;
      for (let k = 0; k < n; k += BLOCK) { left.set(d.subarray(2 * k, 2 * k + BLOCK), k); right.set(d.subarray(2 * k + BLOCK, 2 * k + 2 * BLOCK), k); }
      for (let k = 0; k < n; k++) { left[k] *= gain; right[k] *= gain; }
      out.push(pack({ left, right }));
    }
    return { blob: new Blob(out), frames };
  } finally { s.close(); }
}
function pack({ left, right }) {                              // 場所を取らないよう16bitにし、メモリの外にも置けるBlobにする
  const out = new Int16Array(left.length * 2), to = v => Math.max(-32768, Math.min(32767, Math.round(v * 32768)));
  for (let i = 0; i < left.length; i++) { out[2 * i] = to(left[i]); out[2 * i + 1] = to(right[i]); }
  return new Blob([out]);
}
onmessage = ({ data: { id, prepare: first, soundfont, midi, rate, gain, stream: slim } }) => {
  chain = chain.then(async () => {
    try {
      if (first) { await (loaded ||= prepare(soundfont).catch(e => { loaded = null; throw e; })); postMessage({ id, value: null }); return; }
      if (gain !== undefined) { postMessage({ id, value: pack(await render(midi, rate, gain)) }); return; }
      if (slim) { postMessage({ id, value: await stream(midi, rate) }); return; }
      const value = await render(midi, rate); postMessage({ id, value }, [value.left.buffer, value.right.buffer]);
    } catch (e) { console.error(e); postMessage({ id, error: String(e?.message || e) }); }
  });
};
