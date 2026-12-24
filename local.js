// サーバーなしのページで、サーバーの代わりをする。計算は backend.js のPython、音は synth.js のFluidSynthに頼む。
import { TOUCH } from './device.js';

const conf = await (await fetch('app.json')).json();

function remote(worker, what) {                              // Workerへの頼みごとを、1回ずつの約束にする
  const waiting = new Map(); let n = 0, dead = null;
  worker.onmessage = ({ data: { id, error, value } }) => { const w = waiting.get(id); waiting.delete(id); error ? w[1](new Error(error)) : w[0](value); };
  worker.onerror = e => { dead = new Error(`Could not run the ${what}. ${e.message || ''}`); for (const w of waiting.values()) w[1](dead); waiting.clear(); };
  const ask = (data, move = []) => new Promise((ok, ng) => { if (dead) { ng(dead); return; } waiting.set(++n, [ok, ng]); worker.postMessage({ id: n, ...data }, move); });
  ask.stop = () => { worker.terminate(); dead = Object.assign(new Error('Stopped'), { name: 'AbortError' }); for (const w of waiting.values()) w[1](dead); waiting.clear(); };      // 待っている側は、黙ってやめる
  return ask;
}
const python = remote(new Worker(new URL('./backend.js', import.meta.url), { type: 'module' }), 'Python worker');
let synth = null;
const sing = (data, move) => (synth ||= remote(new Worker(new URL('./synth.js', import.meta.url)), 'synthesizer'))(data, move);
const hush = () => { synth?.stop(); synth = null; };      // SoundFontの分のメモリを返す
const prepare = () => sing({ prepare: true, soundfont: new URL(conf.soundfont, location.href).href });

export const demo = conf.demo;                               // 手元にMIDIが無い人のための曲
export const ready = python({ start: new URL(conf.python, location.href).href });
ready.catch(() => {});                                       // 失敗は、待っている側で知らせる

let turn = 0, kept = null;                                   // 開いた曲の数、作り終えたパートごとの音
let tuned = { gain: 1 };                                     // 曲の全体を合成したときの、音の大きさの倍率
export async function api(path, body) {
  const { pathname } = new URL(path, location.origin);
  if (pathname === '/api/stems' && !conf.soundfont) return { stems: null };
  if (pathname === '/api/audio' && !conf.soundfont) return { url: null };
  if (pathname === '/api/midi') { turn++; kept = null; if (TOUCH) hush(); }              // 前の曲の合成が残っていたら、やめる
  if (pathname === '/api/midi' && conf.soundfont) prepare().catch(() => {});       // 大きいので、場面を作る間に読み始める
  await ready;
  const r = await python({ path, body: body === undefined || body instanceof ArrayBuffer ? body : JSON.stringify(body) });
  // スマホでは、5分の曲で100MBを超える波形をメモリに載せると、画面ごと落とされる。Blobに置いて、数秒ずつ読む
  if (pathname === '/api/audio' && TOUCH) r.get = async rate => {
    const mine = turn; await prepare(); const { blob, frames } = await sing({ midi: await api(r.url), rate, stream: true });
    if (mine === turn) hush();
    return { v: r.url, rate, gain: 1, stems: [{ frames, read: (at, n) => blob.slice(at * 4, (at + n) * 4).arrayBuffer() }] };
  };
  else if (pathname === '/api/audio') r.get = async rate => {
    await prepare();
    const { left, right, gain } = await sing({ midi: await api(r.url), rate }), b = new AudioBuffer({ length: left.length, numberOfChannels: 2, sampleRate: rate });
    tuned = { gain }; b.copyToChannel(left, 0); b.copyToChannel(right, 1); return b;
  };
  if (pathname === '/api/stems') {
    if (kept?.v === r.v) return kept;
    const mine = turn; await prepare(); Object.assign(r, { rate: 48000, gain: 1 });
    for (const [k, s] of r.stems.entries()) {
      if (mine !== turn) throw new Error('Those tracks are no longer available');           // 別の曲を開いた。続きは作らない
      const b = await sing({ midi: await api(`/api/stems/file?k=${k}&v=${r.v}`), rate: r.rate, gain: tuned.gain });
      s.frames = b.size / 4; s.read = (at, n) => b.slice(at * 4, (at + n) * 4).arrayBuffer();
    }
    if (mine === turn) kept = r;
  }
  return r;
}
