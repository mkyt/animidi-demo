// 画面の操作。曲を開き、設定を変え、場面を受け取って描く。
import * as T from './three.js';
import { Engine, QUALITY } from './engine.js';
import { TOUCH } from './device.js';
import { Desk, Mixer } from './mixer.js';
import { Pace } from './pace.js';
import { Player } from './player.js';
import { SIZES, able, record } from './record.js';
import { KEYS, Keyboard, PADS, Performer, Sound } from './perform.js';
import { LANGS, getLang, instrumentTitle, setLang, soundTitle, tr } from './i18n.js';

const $ = id => document.getElementById(id), el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const NAMES = {
  neon_night: 'Neon night', foundry: 'Foundry', orbital: 'Orbital', glow_garden: 'Glow garden', cello_hall: 'Cello hall', hot_spring: 'Hot spring', deep_sea: 'Deep sea', night_carnival: 'Night carnival', ice_cavern: 'Ice cavern', white_gallery: 'White gallery', sky_garden: 'Sky garden', toy_room: 'Toy room', desert_oasis: 'Desert oasis', opera_house: 'Opera house', music_room: 'Music room', moon_lake: 'Moonlit lake', score_galaxy: 'Score galaxy', dark_studio: 'Dark studio',
  arc: 'Arc', terrace: 'Terrace', row: 'Row', mix: 'Fantasy', gm: 'Realistic', run: 'Marble run', piano: 'Real piano', auto: 'Auto', shots: 'Manual', landscape: 'Landscape', portrait: 'Portrait', square: 'Square', low: 'Low', mid: 'Medium', high: 'High',
};
const LIGHTS = { ambient: ['Whole stage', 2], spots: ['Instrument spotlights', 3], pulses: ['Note-driven lights', 3], beams: ['Moving lights', 3], rest: ['Resting instruments', 1], warmth: ['Warmth', 1] };
const GROOVE = { level: ['Overall intensity', 2], downbeat: ['Downbeat emphasis', 1], lights: ['Moving lights', 2], stage: ['Floor and scenery', 2], flash: ['Screen brightness', 2], bloom: ['Bloom', 2], zoom: ['Camera push', 2], ripple: ['Ripples when the song peaks', 2], fringe: ['Color fringing when the song peaks', 2] };
const MOVES = { static: 'Static', orbit: 'Orbit', dolly: 'Move in', crane: 'Look down', track: 'Follow the notes', swoop: 'Swoop in', reveal: 'Pull back', chase: 'Chase the ball', move: 'View to view' };
const FRAMES = { vista: 'Vista', wide: 'Wide', medium: 'Medium shot', close: 'Close-up' };
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('animidi.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('animidi.' + k, JSON.stringify(v)); } catch { /* 保存できない環境 */ } } };
const player = new Player(), clock = t => { const s = Math.max(0, Math.round(t)); return `${s / 60 | 0}:${String(s % 60).padStart(2, '0')}`; };

// ---- 言語 ----
setLang(store.get('lang', null) ?? (navigator.language?.startsWith('ja') ? 'ja' : 'en'));       // 選ぶまでは、ブラウザの言語に合わせる
const labels = new Map();                                    // 作り直さない要素の、元の英語。言語を替えたときに書き直す
function label(node, text, prop = 'textContent') { labels.set(node, { ...labels.get(node), [prop]: text }); node[prop] = tr(text); }
function labelPage() {
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeType === 3) { if (n.data.trim()) label(n, n.data.trim(), 'data'); } else for (const prop of ['ariaLabel', 'placeholder']) if (n[prop]) label(n, n[prop], prop);
}
function pageTitle() {
  if (!SITE) document.title = performer ? `${tr('Live performance')} - animidi` : state ? `${state.title} - animidi` : APP ? 'animidi' : tr('animidi live view');
}
function languages() {
  document.documentElement.lang = getLang();
  $('lang').replaceChildren(...Object.entries(LANGS).map(([k, name]) => { const b = opt(name, k === getLang(), () => { store.set('lang', k); setLang(k); relabel(); }); b.lang = k; return b; }));
}
function relabel() {
  for (const [node, props] of labels) for (const [prop, text] of Object.entries(props)) node[prop] = tr(text);
  languages(); sliders(); recordOptions(); pageTitle();
  if (options) list();
  if (performer) stageLabels(); else if (info) mixer.load(info, options);
  sync();
}

let engine, controls, options, state = null, info = null, version = null, free = false, blend = null, dirtyView = true, current = null, lineup = store.get('lineup', 'mix');

// ---- 通信 ----
const SITE = document.body.classList.contains('site');       // animidi web で書き出したページ。サーバーの代わりにファイルを読む
const APP = document.body.classList.contains('app');         // animidi web --app で書き出したページ。計算も音の合成もブラウザの中で行う
const PHONE = TOUCH && (SITE || APP);                         // 書き出したページを、指で触る端末で開いた。ミキサーは、音を分けるメモリが足りないので出さない
if (PHONE) document.body.classList.add('phone');
const local = APP ? await import('./local.js') : null;
async function file(path) {
  const u = new URL(path, location.origin), get = async f => { const r = await fetch(f); if (!r.ok) throw new Error(`Could not load ${f}`); return r; };
  if (u.pathname === '/api/options') return { stages: [], layouts: [], palettes: [], instruments: [], lineups: [], projects: [], midis: [], open: true };
  if (u.pathname === '/api/poll') return { version: 1 };
  if (u.pathname === '/api/audio') return (await (await get('site.json')).json()).audio;
  if (u.pathname === '/api/stems') return { stems: null };
  if (u.pathname === '/api/title') return (await get(`title-${u.searchParams.get('i')}.png`)).arrayBuffer();
  if (u.pathname === '/api/scene') return new Response((await get(+u.searchParams.get('k') ? `scene-${u.searchParams.get('k')}.dat` : 'scene.dat')).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  throw new Error('This is not available in an exported page');
}
async function api(path, body) {
  if (SITE) return file(path);
  if (APP) return local.api(path, body);
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', body: body instanceof ArrayBuffer ? body : JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `The server responded with ${res.status}`);
  return res.headers.get('Content-Type').startsWith('application/json') ? res.json() : res.arrayBuffer();
}
const mixer = new Mixer({ box: $('strips'), status: $('mixstatus'), reset: $('mixreset'), api, player, toast: (...a) => toast(...a), point: id => aim(id), changed: () => { dirtyView = true; } });
let toastTimer;
function toast(text, { bad = false, code } = {}) {
  const t = $('toast'); t.replaceChildren(tr(text), ...(code ? [el('code', { textContent: code })] : [])); t.className = bad ? 'bad' : ''; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, bad || code ? 12000 : 4000);
}
let busyN = 0, busyTimer;
async function busy(text, job) {
  busyN++; clearTimeout(busyTimer); busyTimer = setTimeout(() => { label($('busy').lastElementChild, text); $('busy').hidden = false; }, 250);
  try { return await job(); } catch (e) { toast(e.message, { bad: true }); return null; } finally { if (!--busyN) { clearTimeout(busyTimer); $('busy').hidden = true; } }
}
let chain = Promise.resolve();
const queue = job => chain = chain.then(job, job);

// ---- 場面 ----
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), waiting = new Map();
let ticket = 0;
worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); data.error ? w[1](new Error('Could not build the geometry.\n' + data.error.split('\n')[0])) : w[0](data); };
const shape = buffer => new Promise((ok, ng) => { const id = ++ticket; waiting.set(id, [ok, ng]); worker.postMessage({ id, buffer, foliage: engine.q.foliage, round: engine.q.round }, [buffer]); });

const shape9 = ([w, h], [a, b] = info.frame) => a > b ? [w, h] : a < b ? [h, w] : [h, h];     // 選んだ大きさを、画面の形に合わせる
async function lettering(c, i) {
  const [w, h] = shape9(SIZES['1080p']), d = new OffscreenCanvas(w, h).getContext('2d');
  d.drawImage(await createImageBitmap(new Blob([await api(`/api/title?i=${i}&w=${w}&h=${h}`)], { type: 'image/png' })), 0, 0);
  return { ...c, data: d.getImageData(0, 0, w, h) };
}
async function refresh(fresh = false) {
  const scene = await shape(await api('/api/scene'));
  const more = await Promise.all(scene.head.scenes.slice(1).map(async (_, i) => shape(await api(`/api/scene?k=${i + 1}`))));
  const h = info = scene.head, titles = await Promise.all(h.titles.map(lettering));
  engine.lift = h.play ? 0.13 : 0;                           // 鍵盤に隠れないよう、絵を上へずらす
  performer?.close(); performer = null; document.body.classList.toggle('performing', !!h.play);
  engine.load([scene, ...more]); engine.setTitles(titles); engine.sized = null; pace.before = null;
  state = h.state; version = (await api('/api/poll')).version;
  if (h.play) { stagePlay(); return; }
  player.range(h.time.t0, h.time.t1); if (fresh) player.seek(h.time.t0);
  dirtyView = true; $('hello').hidden = true;
  drawNotes(); mixer.load(info, options); sync();
  pageTitle();
  busy('Preparing the audio', () => player.load(() => api('/api/audio'), fresh)).then(() => mixer.prepare(true));          // 待たずに戻る。音がそろうまで、時刻は player が止めておく
}
const change = (q, text = 'Rebuilding the stage') => queue(() => busy(text, async () => { await api('/api/change', q); await refresh(); }));
const open = (what, run) => queue(() => busy('Opening the song', async () => { player.pause(); await run(); current = what; mixer.forget(); await refresh(true); setAuto(true); $('songs').hidden = true; sync(); if (navigator.userActivation?.hasBeenActive) await play(); else sync(); }));
const openSong = s => open(s.key, () => api('/api/open', { [s.kind]: s.name, lineup }));
const openFile = f => /\.midi?$/i.test(f.name) ? open(null, async () => api(`/api/midi?name=${encodeURIComponent(f.name)}&lineup=${lineup}`, await f.arrayBuffer())) : toast('Choose a MIDI file (.mid)', { bad: true });

// ---- 鍵盤での演奏 ----
let performer = null, keyboard = null, midi = null;
const sound = new Sound(), pressed = new Map();
function stagePlay() {
  const p = info.play;
  performer = new Performer(engine, p, sound); $('hello').hidden = true;
  const base = keyboard?.base ?? 60; keyboard = new Keyboard($('keys'), performer, p.low, p.high); keyboard.base = Math.min(Math.max(base, p.low), p.high - 12); if (p.high <= 64) keyboard.base = 36;
  performer.onkey = () => { keyboard.draw(); for (const b of $('pads').children) b.classList.toggle('on', !!performer.held.get('d' + b.dataset.pitch)?.pressed); };
  stageLabels(); sync(); keyboard.draw(); takeLabel(); pageTitle();
  api('/api/audio').then(a => sound.load(a.url, p)).catch(e => toast(e.message, { bad: true }));
}
function stageLabels() {                                     // 演奏の画面の、選ぶ欄とドラムのボタン
  const p = info.play, list = options.instruments.filter(i => !options.play.skip.includes(i.name)), here = list.find(i => i.name === p.instrument);
  const pick = (id, items, v, run) => { $(id).replaceChildren(...items.map(([k, x]) => el('option', { value: k, textContent: x }))); $(id).value = v; $(id).onchange = e => { change({ play: run(e.target.value) }, 'Building the instrument'); e.target.blur(); }; };
  pick('p-inst', list.map(i => [i.name, instrumentTitle(i)]), p.instrument, v => { store.set('p-inst', v); return { instrument: v }; });
  pick('p-model', (here?.models || []).map(m => [m, m]), p.model || here?.models[0], v => ({ model: v })); $('p-model').hidden = !here?.models.length;
  const sounds = Object.entries(options.play.sounds).map(([k, x]) => [k, soundTitle(k, x)]); if (!options.play.sounds[p.program]) sounds.push([p.program, `GM ${p.program + 1}`]);
  pick('p-sound', sounds.sort((a, b) => a[0] - b[0]), p.program, v => ({ program: +v }));
  $('pads').replaceChildren(...PADS.map(([n, name, code]) => { const b = el('button', { onpointerdown: () => performer.down(n, 105, true), onpointerup: () => performer.up(n, true), onpointerleave: () => performer.up(n, true) }, tr(name), el('kbd', { textContent: code === 'Minus' ? '-' : code.replace(/Key|Digit/, '') })); b.dataset.pitch = n; return b; }));
}
const takeLabel = () => { const on = !!performer?.take; label($('take'), on ? 'Finish and make a song' : 'Record performance'); $('take').ariaPressed = on; };
function takeUp() {
  if (!performer.take) { performer.begin(); takeLabel(); return; }
  const notes = performer.end(); takeLabel();
  if (!notes.length) { toast('No notes were recorded'); return; }
  open(null, () => api('/api/take', { notes }));
}
async function perform(on = !performer) {
  if (SITE) return;
  if (on) {
    sound.open(); sound.setVolume(player.volume); listenMidi();
    await queue(() => busy('Preparing the stage', async () => { pause(); setAuto(true); await api('/api/play', { instrument: store.get('p-inst', undefined) }); show('songs', 'song', false); await refresh(); }));
  } else await queue(() => busy('Returning to the song', async () => { const r = await api('/api/play', { off: true }); setAuto(true); if (r.open) await refresh(true); else location.reload(); }));
}
async function listenMidi() {
  const say = () => { const names = midi ? [...midi.inputs.values()].filter(i => i.state === 'connected').map(i => i.name) : []; label($('midi'), names.length ? `Connected to ${names.join(', ')}` : midi ? 'Connect a MIDI keyboard to play it right away' : 'Play with your computer keys or the on-screen keyboard'); };
  const wireUp = () => { for (const i of midi.inputs.values()) i.onmidimessage = e => performer?.message(e.data); say(); };
  if (!midi && navigator.requestMIDIAccess) try { midi = await navigator.requestMIDIAccess(); midi.onstatechange = wireUp; } catch { /* 許可されなかった */ }
  if (midi) wireUp(); else say();
}
function playKey(e) {                                        // 演奏中のキー操作。使ったら true
  const down = e.type === 'keydown', code = e.code;
  if (!down) { const on = pressed.get(code); pressed.delete(code); if (on === 'pedal') performer.setPedal(false); else if (on) performer.up(...on); return !!on; }
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input[type=search], input[type=text], select')) return false;
  if (pressed.has(code)) return true;
  const pad = PADS.find(p => p[2] === code);
  if (pad) { pressed.set(code, [pad[0], true]); performer.down(pad[0], 105, true); } else if (code in KEYS) { const n = keyboard.base + KEYS[code]; pressed.set(code, [n, false]); performer.down(n, 100); }
  else if (code === 'Space') { pressed.set(code, 'pedal'); performer.setPedal(true); } else if (code === 'ArrowUp' || code === 'ArrowDown') { if (e.target.matches('input')) return false; keyboard.base = Math.min(96, Math.max(24, keyboard.base + (code === 'ArrowUp' ? 12 : -12))); keyboard.draw(); }
  else return false;
  return true;
}

// ---- 再生 ----
let lock = null;
async function awake() {                                     // 再生中は、画面が暗くならないようにする
  if (!PHONE || lock || !navigator.wakeLock) return;
  try { const l = lock = await navigator.wakeLock.request('screen'); l.onrelease = () => { if (lock === l) lock = null; }; if (!player.playing) asleep(); } catch { lock = null; }
}
const asleep = () => { lock?.release().catch(() => {}); lock = null; };
async function play() {
  await player.play(); if (!player.playing) return;
  if (player.ctx.state !== 'running') { player.pause(); sync(); toast('Tap the play button to start'); return; }
  awake(); document.body.classList.add('playing'); label($('play'), 'Pause', 'ariaLabel'); wake(); }
function pause() { player.pause(); asleep(); document.body.classList.remove('playing'); label($('play'), 'Play', 'ariaLabel'); wake(); }
const toggle = () => { if (SITE) $('hello').hidden = true; return info && (player.playing ? pause() : play()); }, seek = t => { player.seek(t); dirtyView = true; };
const songs = () => [...options.projects.map(name => ({ kind: 'project', name })), ...options.midis.map(name => ({ kind: 'midi', name }))].map(s => ({ ...s, key: `${s.kind}:${s.name}` }));
function next() { const l = songs(); if (l.length) openSong(l[(l.findIndex(s => s.key === current) + 1) % l.length]); }

// ---- カメラ ----
// ミキサーを開いている間は自動で動かさず、舞台全体を見せる。行を指すと、そのパートの楽器に寄る
let gaze = null, home = null, parked = null, aimTimer;      // 寄っているパート、寄る前の自由な視点、ミキサーを開く前の自由な視点
const mixing = () => mixer.open && !performer, pose = () => ({ p: engine.cam.position.clone(), q: engine.cam.quaternion.clone() });
const glide = () => { blend = { at: performance.now(), ...pose() }; dirtyView = true; };
function aim(id, wait = 120) {                               // 通り過ぎただけの行には寄らない
  clearTimeout(aimTimer);
  aimTimer = setTimeout(() => {
    if (!mixing()) id = null; if (id === gaze || stopRecording) return;
    if (free) home ||= pose(); gaze = id; glide();
  }, wait);
}
function mixerView(on) {
  clearTimeout(aimTimer);
  for (const n of $('strips').querySelectorAll('.aim')) n.classList.remove('aim');
  if (on) { parked = free ? home || pose() : null; if (free) leaveFree(); } else if (!free && parked) { free = true; home = parked; $('camera').hidden = false; controls.enableDamping = true; }
  if (!on) parked = null;
  gaze = null; if (!free || home) glide();
}
function settle(dt) {                                        // 板をよける幅と、消音の度合いを、少しずつ目標へ近づける。動いている間は true
  const on = mixing() && !(free && gaze === null), box = on && $('mixer').getBoundingClientRect(), wide = engine.frame ? Math.min(innerWidth, innerHeight * engine.frame) : innerWidth, cover = on ? (box.right - (innerWidth - wide) / 2) / wide : 0;
  const to = cover > 0 && cover < 0.6 ? cover : 0, near = (a, b) => Math.abs(b - a) < 0.002 ? b : a + (b - a) * (1 - Math.exp(-dt / 160));
  let moving = engine.side !== to; engine.side = near(engine.side, to);
  for (const { part } of info?.parts_info || []) { const a = engine.hush.get(part) || 0, b = !performer && !mixer.level(part) ? 1 : 0; if (a !== b) { moving = true; engine.hush.set(part, near(a, b)); } }
  return moving;
}
function leaveFree() { free = false; home = null; $('camera').hidden = true; controls.enableDamping = false; }
function setAuto(now = false) { parked = null; if (!free) return; leaveFree(); if (now) { blend = null; dirtyView = true; } else glide(); }
// 今の画面の視点。見る先は、向いている方向の少し先に置く
function view() { const c = engine.cam, d = new T.Vector3(0, 0, -1).applyQuaternion(c.quaternion).multiplyScalar(6).add(c.position); return { t: player.now(), pos: c.position.toArray(), look: d.toArray() }; }
const shoot = (op, extra = {}) => { const v = op === 'view' || op === 'end' ? view() : {}; if (v.t !== undefined && player.playing) pause(); return change({ shot: { op, ...v, ...extra } }, 'Updating the camera work').then(() => setAuto(true)); };
let marked = -1;
function markShot(t) {
  const i = info.camera.shots.findLastIndex(s => s.t <= t + 1e-3); if (i === marked) return;
  marked = i; [...$('shots').children].forEach((e, k) => e.classList.toggle('on', k === i));
}
function listShots() {
  const pick = (o, v, run, name) => { const s = el('select', { onchange: e => run(e.target.value) }, ...o.map(([k, x]) => el('option', { value: k, textContent: x }))); s.value = v; s.ariaLabel = tr(name); return s; };
  $('cammode').replaceChildren(...['auto', 'shots'].map(m => opt(NAMES[m], m === state.camera, () => m === 'auto' ? change({ camera: 'auto' }) : shoot('set', { index: 0 }))));
  $('shots').replaceChildren(...info.camera.shots.map((s, i) => {
    const set = q => shoot('set', { index: s.src ?? i, ...q }), go = el('button', { className: 'text num', textContent: clock(s.t), title: tr('Go to this point'), onclick: () => { setAuto(true); seek(s.t + 0.02); } });
    const star = state.targets.some(x => x.endsWith('.ball')), kinds = Object.entries(MOVES).map(([k, x]) => [k, tr(x)]).filter(([k]) => k === s.type || (k !== 'move' && (k !== 'chase' || star)));
    const aim = v => v === 'chase' ? { type: v, target: state.targets.find(x => x.endsWith('.ball')) } : { type: v, ...(s.target.endsWith('.ball') && { target: 'stage' }) };
    return el('div', { className: 'shot' }, go, pick(kinds, s.type, v => set(aim(v)), 'Movement'), el('button', { className: 'text', textContent: tr('Delete'), disabled: info.camera.shots.length < 2, onclick: () => shoot('delete', { index: s.src ?? i }) }),
      ...(s.pos ? [el('p', { className: 'note', textContent: tr('Recorded view') })] : [el('div', {}, pick(state.targets.map(x => [x, x === 'stage' ? tr('Stage') : x]), s.target, v => set({ target: v }), 'Target'), pick(Object.entries(FRAMES).map(([k, x]) => [k, tr(x)]), s.framing, v => set({ framing: v }), 'Framing'))]));
  }));
  marked = -1; markShot(player.now());
}
// 曲の途中での、舞台の移り変わり
function listScenes() {
  const set = q => change({ scenes: q }, 'Preparing the stage'), pick = (o, v, run, name) => { const s = el('select', { onchange: e => run(e.target.value) }, ...o.map(([k, x]) => el('option', { value: k, textContent: x }))); s.value = v; s.ariaLabel = tr(name); return s; };
  $('touring').replaceChildren(...[['off', 'Off'], ['auto', 'Auto']].map(([k, name]) => opt(name, state.touring === k, () => set(k))));
  $('scenes').replaceChildren(...info.scenes.slice(1).map((s, i) => el('div', { className: 'shot' }, el('button', { className: 'text num', textContent: clock(s.t), title: tr('Go to this point'), onclick: () => seek(s.t - 1) }),
    pick(options.stages.map(x => [x, tr(NAMES[x])]), s.preset, v => set({ op: 'set', index: i, preset: v }), 'Next stage'), el('button', { className: 'text', textContent: tr('Delete'), onclick: () => set({ op: 'delete', index: i }) }),
    el('div', {}, pick(options.palettes.filter(p => !p.stage || p.stage === s.preset).map(p => [p.name, p.name]), s.palette, v => set({ op: 'set', index: i, palette: v }), 'Palette')))));
}
function setFree() {
  if (gaze !== null || home) { clearTimeout(aimTimer); free = false; gaze = home = null; }       // 寄っている途中でつかんだら、そこから動かす
  if (free || !engine.world) return;
  free = true; blend = null; $('camera').hidden = false;
  const c = engine.cam, d = new T.Vector3(0, 0, -1).applyQuaternion(c.quaternion), w = engine.world.centre;
  controls.target.copy(c.position).addScaledVector(d, Math.max(2, d.dot(w.clone().sub(c.position)))); controls.enableDamping = true; controls.update();
}

// ---- 毎フレーム ----
let last = performance.now(), shown = null;
function tick(now) {
  requestAnimationFrame(tick);
  const dt = now - last; if (PHONE && dt < 10) return;        // 120Hzの画面でも60fpsまでにして、電池と熱を抑える
  last = now;
  if (!engine.world || stopRecording) return;
  const w = PHONE ? $('view').clientWidth : innerWidth, h = PHONE ? $('view').clientHeight : innerHeight;
  if (engine.css?.[0] !== w || engine.css?.[1] !== h || engine.sized !== engine.scale + engine.quality) { engine.resize(w, h, devicePixelRatio); engine.sized = engine.scale + engine.quality; dirtyView = true; }
  const t = performer ? performer.step(Math.min(dt, 100) / 1000) : player.now();
  if (settle(Math.min(dt, 100))) dirtyView = true;
  const held = free && gaze === null && !home;               // 視点を手で動かしている
  if (held || home) engine.near = 1;
  if (held) { const p = engine.cam.position.clone(), q = engine.cam.quaternion.clone(); controls.update(); if (p.distanceToSquared(engine.cam.position) > 1e-9 || Math.abs(q.dot(engine.cam.quaternion)) < 1 - 1e-9) dirtyView = true; }
  if (!performer && !player.playing && !dirtyView && !blend) return;       // 止まっている間は描かない
  dirtyView = false;
  engine.update(t);
  if (!held) {
    const { camera, parts_info: parts } = engine.world.head, near = mixing() && parts.find(p => p.part === gaze)?.view;
    if (near) engine.stand(near); else if (home) { engine.cam.position.copy(home.p); engine.cam.quaternion.copy(home.q); } else if (mixing()) engine.stand(camera.wide); else engine.autoCamera(t);
    if (blend) { const k = Math.min(1, (now - blend.at) / 900), s = k * k * (3 - 2 * k); engine.cam.position.lerpVectors(blend.p, engine.cam.position.clone(), s); engine.cam.quaternion.copy(blend.q.clone().slerp(engine.cam.quaternion.clone(), s)); if (k >= 1) blend = null; }
    if (!blend && gaze === null) home = null;                // 自由な視点に戻り終えた
  }
  engine.render(!!performer || player.playing);
  if (performer) { adapt(dt, now); return; }
  if (!quiet) { drawLine(t); markShot(t); }
  mixer.draw(t);
  if (!player.playing) return;
  adapt(dt, now);
  if (t >= player.t1 - 0.02) { if (store.get('chain', false)) { player.pause(); next(); } else { pause(); } }
}
function adapt(dt, now) {
  const ms = pace.frame(dt, now); if (!ms) return;
  $('fps').textContent = `${Math.round(1000 / ms)} fps`;
  if (!$('panel').hidden) $('stats').textContent = tr(`${Math.round(1000 / ms)} fps, ${engine.size.join('×')}, ${(engine.world.triangles / 1e6).toFixed(2)}M triangles`);
}

// ---- 録画 ----
let stopRecording = null;
const wish = { size: store.get('recsize', '1080p'), fps: store.get('recfps', 60), span: 'all' };
function recordOptions() {
  const seg = (id, key, items) => $(id).replaceChildren(...items.map(([v, name]) => opt(name, wish[key] === v, () => { wish[key] = v; store.set(id, v); recordOptions(); })));
  seg('recsize', 'size', Object.keys(SIZES).map(k => [k, k])); seg('recfps', 'fps', [[30, '30fps'], [60, '60fps']]); seg('recspan', 'span', [['all', 'Whole song'], ['part', '30 s from here']]);
  $('rec').disabled = !able();
}
const startRecording = () => state && queue(async () => {
  pause(); setAuto(true); if (mixer.active && !mixer.ready) await mixer.prepare();
  const mix = mixer.gains(), at = player.now(), all = wish.span === 'all', fps = wish.fps, t0 = all || at > player.t1 - 1 ? player.t0 : at, end = all ? player.t1 : Math.min(player.t1, t0 + 30), frames = Math.max(1, Math.ceil((end - t0) * fps - 1e-6));
  clearTimeout(aimTimer); gaze = home = blend = null; engine.side = 0; settle(1e9); engine.side = 0;                             // 録画は、いつも決めたカメラワークで撮る
  const c = stopRecording = new AbortController(), box = $('record'), began = performance.now(), text = s => { box.firstElementChild.textContent = tr(s); };
  box.hidden = false; document.body.classList.add('recording'); controls.enabled = false; $('recstop').disabled = false; text('Preparing to record');
  try {
    const blob = await record(engine, { size: shape9(SIZES[wish.size]), fps, t0, frames }, k => {
      box.lastElementChild.value = k; const s = (performance.now() - began) / 1000; text(s > 2 ? `Recording ${Math.floor(k * 100)}%, ${clock(s / k * (1 - k))} left` : 'Recording…');
    }, c.signal);
    if (!blob) { toast('Recording canceled'); return; }
    $('recstop').disabled = true; text('Combining with the audio');
    const r = await api(`/api/record?fps=${fps}&t=${t0}&frames=${frames}${mix ? `&mix=${mix}` : ''}`, await blob.arrayBuffer());
    if (r.path) toast('Recording saved.', { code: r.path }); else { el('a', { href: r.url, download: r.name }).click(); toast(`Downloaded ${r.name}`); }
  } catch (e) { toast(e.message, { bad: true }); } finally {
    stopRecording = null; box.hidden = true; document.body.classList.remove('recording'); controls.enabled = true; engine.sized = null; dirtyView = true; wake();
  }
});

// ---- 時間の線 ----
const line = $('line'), sheet = document.createElement('canvas');
let hover = null;
const xOf = t => (t - player.t0) / (player.t1 - player.t0);
function drawNotes() {
  const k = devicePixelRatio, w = line.width = sheet.width = Math.max(1, line.clientWidth * k), h = line.height = sheet.height = Math.max(1, line.clientHeight * k), g = sheet.getContext('2d');
  if (!info) return;
  g.fillStyle = '#ffffff14'; g.fillRect(0, 0, w, h);
  info.acts.forEach(([t], i) => { if (i % 2) { g.fillStyle = '#ffffff0d'; g.fillRect(xOf(t) * w, 0, (xOf(info.acts[i + 1]?.[0] ?? player.t1) - xOf(t)) * w, h); } });
  const p = info.notes.map(n => n[2]), lo = Math.min(...p) - 1, hi = Math.max(...p) + 1, css = info.parts_info.map(({ color: c }) => { const m = Math.max(...c, 0.01); return `rgb(${c.map(x => Math.round(255 * (0.25 + 0.75 * (x / m) ** 0.45))).join()})`; });
  for (const [t, d, q, i] of info.notes) { g.fillStyle = css[i]; g.globalAlpha = 0.8; g.fillRect(xOf(t) * w, h * (1 - (q - lo) / (hi - lo)), Math.max(k, xOf(t + d) * w - xOf(t) * w), Math.max(1.5 * k, h / (hi - lo))); }
  g.globalAlpha = 1; g.fillStyle = '#f2b55c99'; for (const s of info.scenes.slice(1)) g.fillRect(xOf(s.t) * w, 0, 1.5 * k, h);
  g.fillStyle = '#ffffff66'; for (const s of info.camera.shots) g.fillRect(xOf(s.t) * w, h - 4 * k, k, 4 * k);
}
function drawLine(t = player.now()) {
  if (!info) return;
  const g = line.getContext('2d'), w = line.width, h = line.height, x = xOf(t) * w, k = devicePixelRatio;
  g.clearRect(0, 0, w, h); g.globalAlpha = 1; g.drawImage(sheet, 0, 0); g.globalCompositeOperation = 'source-atop'; g.fillStyle = '#0008'; g.fillRect(x, 0, w - x, h); g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#f2b55c'; g.fillRect(x - k, 0, 2 * k, h);
  if (hover !== null) { g.fillStyle = '#ffffff88'; g.fillRect(hover * w, 0, k, h); }
  const s = hover !== null ? player.t0 + hover * (player.t1 - player.t0) : t, text = `${clock(s)} / ${clock(player.t1)}`;
  if (shown !== text) { $('time').textContent = shown = text; line.ariaValueNow = Math.round(t); line.ariaValueMax = Math.round(player.t1); line.ariaValueText = clock(t); }
}
const at = e => { const r = line.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
line.onpointerdown = e => { line.setPointerCapture(e.pointerId); seek(player.t0 + at(e) * (player.t1 - player.t0)); };
line.onpointermove = e => { hover = at(e); if (e.buttons) seek(player.t0 + hover * (player.t1 - player.t0)); drawLine(); };
line.onpointerleave = () => { hover = null; drawLine(); };

// ---- 調整の画面 ----
const opt = (text, on, run, ...kids) => { const b = el('button', { className: 'opt', onclick: run }, ...kids, tr(text)); b.ariaPressed = on; return b; };
const css = c => `rgb(${c.map(x => Math.round(255 * Math.min(1, x) ** (1 / 2.2))).join()})`;
function slider(box, name, max, value, input, commit) {
  const out = el('output', { className: 'num', textContent: value.toFixed(2) }), i = el('input', { type: 'range', min: 0, max, step: 0.01, value });
  if (max < 0) { i.min = max; i.max = -max; i.value = value; }
  i.oninput = () => { out.textContent = (+i.value).toFixed(2); input?.(+i.value); }; i.onchange = () => commit?.(+i.value); i.ariaLabel = tr(name);
  box.append(el('label', { className: 'slider' }, tr(name), out, i));
}
function sync() {
  if (!state) return;
  $('name').textContent = performer ? tr('Live performance') : state.title; $('unsaved').hidden = !state.dirty; $('save').disabled = !state.dirty; $('revert').disabled = !state.dirty || state.temporary;
  $('stages').replaceChildren(...options.stages.map(s => opt(NAMES[s], s === state.preset, () => change({ preset: s, ...(options.palettes.find(p => p.name === state.palette)?.stage && { palette: options.palettes.find(p => p.stage === s)?.name || 'vivid' }) }))));
  const sw = p => opt(p.name, p.name === state.palette, () => change({ palette: p.name }), el('i', {}, ...p.colors.map(c => { const b = el('b'); b.style.background = css(c); return b; })));
  const own = options.palettes.filter(p => p.stage === state.preset); $('own').replaceChildren(...own.map(sw)); $('own').hidden = $('own').previousElementSibling.hidden = !own.length;
  $('common').replaceChildren(...options.palettes.filter(p => !p.stage).map(sw));
  $('layouts').replaceChildren(...options.layouts.map(l => opt(NAMES[l], l === state.layout, () => change({ layout: l }))));
  $('formats').replaceChildren(...['landscape', 'portrait', 'square'].map(f => opt(NAMES[f], f === state.format, () => change({ format: f }))));
  for (const k of ['text', 'sub', 'credit']) { const i = $('t-' + k); if (i !== document.activeElement) i.value = state.lettering[k] || ''; i.onchange = () => change({ title: { [k]: i.value } }, 'Updating the text'); }
  $('t-place').replaceChildren(...[['corner', 'Bottom left'], ['center', 'Center']].map(([k, name]) => opt(name, (state.lettering.place || 'corner') === k, () => change({ title: { place: k } }, 'Updating the text'))));
  $('lineups').replaceChildren(...options.lineups.map(l => opt(NAMES[l], l === lineup, () => { lineup = l; store.set('lineup', l); change({ redraft: { lineup: l, stage: false } }, 'Choosing instruments'); })));
  const color = Object.fromEntries(info.parts_info.map(p => [p.part, p.color]));
  $('parts').replaceChildren(...state.parts.map(p => {
    const dot = el('i'); dot.style.background = css(color[p.id] || [0.5, 0.5, 0.5]);
    const known = options.instruments.some(i => i.name === p.instrument), kind = el('select', { onchange: e => change({ part: { id: p.id, instrument: e.target.value } }, 'Building the instrument') }, ...(known ? [] : [el('option', { value: p.instrument, textContent: p.instrument })]), ...options.instruments.map(i => el('option', { value: i.name, textContent: instrumentTitle(i) })));
    kind.value = p.instrument; kind.ariaLabel = tr(`Instrument for ${p.id}`);
    const models = options.instruments.find(i => i.name === p.instrument)?.models || [], box = el('div', { className: 'part' }, dot, el('span', {}, p.id, ' ', el('small', { textContent: p.machine ? tr(`shares ${p.machine} with other parts`) : '' })), kind);
    if (models.length && !p.machine) { const m = el('select', { onchange: e => change({ part: { id: p.id, instrument: p.instrument, model: e.target.value } }, 'Building the instrument') }, ...models.map(x => el('option', { value: x, textContent: x }))); m.value = p.model || models[0]; m.ariaLabel = tr(`Model for ${p.id}`); box.append(m); }
    return box;
  }));
  $('humanize').parentElement.hidden = !!performer; $('humanize').replaceChildren(); slider($('humanize'), 'Natural variation', 2, state.humanize, null, v => change({ humanize: v }, 'Updating the motion'));
  $('lights').replaceChildren(); for (const [k, [name, max]] of Object.entries(LIGHTS)) slider($('lights'), name, max, state.lighting[k], null, v => change({ lighting: { [k]: v } }, 'Updating the lights'));
  $('groove').parentElement.hidden = !!performer; $('groove').replaceChildren(); for (const [k, [name, max]] of Object.entries(GROOVE)) slider($('groove'), name, max, state.groove[k], null, v => change({ groove: { [k]: v } }, 'Updating the beat effects'));
  $('zoomon').replaceChildren(...[['beat', 'Every beat'], ['downbeat', 'Downbeats only']].map(([k, name]) => opt(name, state.groove.zoom_on === k, () => change({ groove: { zoom_on: k } }, 'Updating the beat effects'))));
  $('safe').checked = state.groove.safe; $('safe').onchange = e => change({ groove: { safe: e.target.checked } }, 'Updating the beat effects');
  $('quality').replaceChildren(...Object.keys(QUALITY).map(q => opt(NAMES[q], q === engine.quality, () => { const f = engine.q.foliage; store.set('quality', q); engine.setQuality(q); pace.reset(); dirtyView = true; sync(); if (f !== engine.q.foliage) queue(() => busy('Changing the quality', () => refresh())); })));
  if (performer) return;
  listShots(); listScenes(); markSongs(); drawLine();
}
function sliders() {
  $('view-sliders').replaceChildren();
  slider($('view-sliders'), 'Brightness', -2, engine.exposure, v => { engine.exposure = v; dirtyView = true; });
  slider($('view-sliders'), 'Bloom', 3, engine.bloom, v => { engine.bloom = v; dirtyView = true; });
}
function list() {
  const q = $('find').value.toLowerCase(), all = songs().filter(s => s.name.toLowerCase().includes(q)), make = (k, title) => { const l = all.filter(s => s.kind === k); return l.length ? [el('h3', { textContent: tr(title) }), ...l.slice(0, 300).map(s => { const at = s.name.lastIndexOf('/') + 1, b = el('button', { onclick: () => openSong(s), title: s.name }, s.name.slice(at).replace(/\.midi?$/i, ''), el('small', { textContent: s.name.slice(0, Math.max(0, at - 1)) })); b.dataset.key = s.key; return b; }), ...(l.length > 300 ? [el('p', { className: 'note', textContent: tr(`${l.length - 300} more. Search by name to find them.`) })] : [])] : []; };
  const out = [...make('project', 'Projects'), ...make('midi', 'MIDI')]; $('list').replaceChildren(...(out.length ? out : [el('p', { className: 'note', textContent: tr(q ? 'No matches' : 'No songs yet. Drop a MIDI file here.') })])); markSongs();
}
const markSongs = () => { for (const b of $('list').querySelectorAll('button')) b.setAttribute('aria-current', b.dataset.key === current); };
const show = (id, by, on = $(id).hidden) => { $(id).hidden = !on; $(by).ariaExpanded = on; wake(); };
const showMixer = on => { if (performer || !info || PHONE) return; show('mixer', 'mix', on); const was = mixer.open; mixer.open = !$('mixer').hidden; if (was !== mixer.open) mixerView(mixer.open); if (mixer.open) { dirtyView = true; if (!mixer.ready && !mixer.waiting) mixer.prepare(); } };
const openSongs = on => { show('songs', 'song', on); if (!$('songs').hidden) { api('/api/options').then(o => { options = o; list(); }); $('find').focus(); } };

// ---- 自動で隠す ----
let idle, hidden = false, quiet = false;
const hushed = on => { document.body.classList.toggle('quiet', on); if (quiet && !on) { quiet = on; drawLine(); } quiet = on; };
function wake() {
  clearTimeout(idle); hushed(hidden); if (hidden) return;
  if (player.playing && $('panel').hidden && $('songs').hidden) idle = setTimeout(() => { if (!document.querySelector(TOUCH ? '.hud :focus-visible' : '.hud:hover, .hud :focus-visible')) hushed(true); }, 2500);      // 指で触る画面では、離したあとも hover が残る
}
function phone() {                                            // 指での操作。画面を軽くたたくと、操作の画面を出し入れする
  let tap = null;
  addEventListener('pointerdown', e => { tap = tap || e.target !== $('view') || !e.isPrimary ? null : { x: e.clientX, y: e.clientY, at: performance.now(), free, quiet }; }, true);
  addEventListener('pointercancel', () => { tap = null; }, true);
  addEventListener('pointerup', e => {
    const p = tap; tap = null; if (!p || performance.now() - p.at > 400 || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) return;
    if (free && !p.free) { leaveFree(); dirtyView = true; }     // たたいただけなら、自動のカメラのまま
    if (!$('panel').hidden) show('panel', 'tune', false); else if (!p.quiet && player.playing) { clearTimeout(idle); hushed(true); }
  });
  addEventListener('click', e => { if (e.target.closest('#song, #start, #sample, #play')) player.unlock(); }, true);
  // 見えない間は描けず、iPhoneでは音も途切れるので止める
  document.addEventListener('visibilitychange', () => { if (document.hidden && player.playing) pause(); });
}

async function save() { await queue(() => busy('Saving', async () => { const r = await api('/api/save', {}); await refresh(); if (APP) { await download(r.name); return; } options = await api('/api/options'); list(); const root = r.path.replace(/[\\/]show\.yaml$/, ''), q = root.includes('\\') ? '"' : "'"; toast('Saved. Render the video with this command:', { code: `animidi render ${/[^\w./\\:-]/.test(root) ? q + root + q : root} --preset final` }); })); }

async function download(name) {                              // ブラウザの中に保存した作業フォルダを、手元に渡す
  const url = URL.createObjectURL(new Blob([await api('/api/save/file')], { type: 'application/zip' }));
  el('a', { href: url, download: `${name}.zip` }).click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast('Downloaded show.yaml and the song data. Extract it into projects/ to render a video:', { code: `animidi render projects/${name} --preset final` });
}

function wire() {
  addEventListener('pointermove', wake); addEventListener('pointerdown', wake);
  addEventListener('resize', () => { dirtyView = true; if (performer) keyboard.draw(); else { drawNotes(); drawLine(); } });
  $('play').onclick = toggle; $('camera').onclick = () => setAuto(); $('tune').onclick = () => show('panel', 'tune'); $('mix').onclick = () => showMixer(); $('song').onclick = () => APP ? $('file').click() : openSongs(); $('start').onclick = () => APP ? $('file').click() : openSongs(true);
  if (PHONE) { phone(); $('file').removeAttribute('accept'); }       // Androidでは、種類で絞ると .mid を選べないことがある
  $('full').hidden = !document.fullscreenEnabled;
  $('rec').onclick = startRecording; $('recstop').onclick = () => stopRecording?.abort(); recordOptions();
  $('viewhere').onclick = () => state && shoot('view'); $('viewto').onclick = () => state && shoot('end');
  $('tourhere').onclick = () => state && change({ scenes: { op: 'add', t: player.now() } }, 'Preparing the stage');
  $('save').onclick = save; $('revert').onclick = () => queue(() => busy('Reverting', async () => { await api('/api/revert', {}); await refresh(); }));
  $('shuffle').onclick = shuffle; $('find').oninput = list; $('pick').onclick = () => $('file').click(); $('file').onchange = e => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ''; };
  $('perform').onclick = () => perform(); $('leave').onclick = () => perform(false); $('take').onclick = e => { takeUp(); e.target.blur(); };
  $('full').onclick = full; $('vol').value = player.volume = PHONE ? 0.9 : store.get('volume', 0.9);      // スマホにはつまみを出さないので、前に0で保存した音量を戻せない
  $('vol').oninput = e => { player.setVolume(+e.target.value); sound.setVolume(+e.target.value); $('mute').ariaPressed = false; store.set('volume', +e.target.value); };
  $('mute').onclick = () => { const on = $('mute').ariaPressed !== 'true'; $('mute').ariaPressed = on; player.setVolume(on ? 0 : +$('vol').value); sound.setVolume(on ? 0 : +$('vol').value); };
  $('chain').checked = store.get('chain', false); $('chain').onchange = e => store.set('chain', e.target.checked);
  for (const b of $('tabs').children) b.onclick = () => { for (const x of $('tabs').children) x.ariaSelected = x === b; for (const p of document.querySelectorAll('[data-page]')) p.hidden = p.dataset.page !== b.dataset.tab; $('fps').hidden = b.dataset.tab !== 'show'; };
  addEventListener('keydown', e => {
    if (stopRecording) { if (e.key === 'Escape') stopRecording.abort(); return; }
    if (performer) { if (playKey(e)) e.preventDefault(); else if (e.key === 'Escape') show('panel', 'tune', false); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input[type=search], input[type=text], select')) { if (e.key === 'Escape') openSongs(false); return; }
    if (e.key === ' ' && e.target.matches('button:not(#play)')) return;
    if (e.key.startsWith('Arrow') && e.target.matches('input')) return;
    const k = { ' ': toggle, ArrowLeft: () => seek(player.now() - 5), ArrowRight: () => seek(player.now() + 5), c: () => setAuto(), r: shuffle, n: () => SITE || APP || next(), f: full, m: () => showMixer(), h: () => { hidden = !hidden; wake(); }, Escape: () => { show('songs', 'song', false); show('panel', 'tune', false); showMixer(false); } }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (k) { e.preventDefault(); k(); if (!hidden) wake(); }
  });
  if (SITE) return;
  addEventListener('keyup', e => { if (performer) playKey(e); }); addEventListener('blur', () => { pressed.clear(); performer?.quiet(); performer?.setPedal(false); });
  let depth = 0; addEventListener('dragenter', e => { e.preventDefault(); depth++; $('drop').hidden = false; }); addEventListener('dragover', e => e.preventDefault()); addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').hidden = true; } });
  addEventListener('drop', e => { e.preventDefault(); depth = 0; $('drop').hidden = true; if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]); });
}
const shuffle = () => state && !SITE && change({ redraft: { lineup, shuffle: true, stage: false } }, 'Choosing instruments');
const full = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();

function site() {                                             // 見るためだけの画面にする
  $('song').disabled = true; $('hello').querySelector('h1').textContent = state.title; $('hello').hidden = false;
  label($('start'), 'Play'); $('start').onclick = () => { $('hello').hidden = true; play(); };
  [...$('tabs').children].at(-1).click(); label($('tune'), 'View'); sync();
}

async function boot() {                                      // Pythonの用意を待つ間にも、曲を選べるようにする
  const h = $('hello'), [title, note] = [h.querySelector('h1'), h.querySelector('p')];
  label($('name'), 'Open MIDI'); label($('save'), 'Download');
  label(title, 'Open a MIDI file'); label(note, PHONE ? 'Your file never leaves your browser.' : 'You can also drop it here. Your file never leaves your browser.'); label($('start'), 'Open MIDI'); h.hidden = false;
  $('sample').hidden = !local.demo;
  $('sample').onclick = () => open(null, async () => { const r = await fetch(local.demo); if (!r.ok) throw new Error('Could not load the demo song'); await api(`/api/midi?name=${encodeURIComponent(local.demo)}&lineup=${lineup}`, await r.arrayBuffer()); });
  await queue(() => busy('Getting ready', async () => {
    try { options = await api('/api/options'); } catch (e) {
      label(title, 'Could not get ready'); label(note, e.message); label($('start'), 'Reload'); $('sample').hidden = true; $('start').onclick = $('song').onclick = () => location.reload();
      throw e;
    }
  }));
}

async function poll() {                                      // エディタで show.yaml を直したら、自動で読み直す
  try {
    const p = document.hidden || busyN || stopRecording ? null : await api('/api/poll');
    if (p && state && p.version !== version && !busyN) await queue(() => busy('Loading the changed settings', () => refresh()));
    if (p?.conflict && !poll.told) { poll.told = true; toast('show.yaml was changed outside this page. Save overwrites it; Revert loads it.'); } else if (!p?.conflict) poll.told = false;
  } catch { /* サーバーが止まっている */ }
  setTimeout(poll, 1500);
}

labelPage(); languages();
try { engine = new Engine($('view')); engine.calm = (SITE || APP) && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { toast(e.message, { bad: true }); throw e; }
const usual = PHONE ? 'low' : 'mid', wanted = store.get('quality', usual); engine.setQuality(wanted in QUALITY ? wanted : usual);
const pace = new Pace(engine); engine.onrestore = () => { dirtyView = true; };
player.makeDesk = r => { const d = new Desk(player.open(), player.gain, r); d.set([1], true); return d; }; player.onstop = () => pause();
controls = new T.OrbitControls(engine.cam, $('view')); controls.dampingFactor = 0.08; controls.maxDistance = 80; controls.minDistance = 0.3; controls.addEventListener('start', setFree);
window.animidi = { get performer() { return performer; }, sound, engine, player, mixer, seek, play, pause, change, controls, get state() { return state; }, get info() { return info; } };
wire(); sliders(); pageTitle();
if (APP) await boot(); else {
  options = await api('/api/options'); list();
  if (options.open) await queue(() => busy('Opening the song', () => refresh(true))); else $('hello').hidden = false;
}
if (SITE && state) site();
requestAnimationFrame(tick); if (!SITE && !APP) poll();
