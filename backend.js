// ブラウザの中でPythonを動かし、サーバーと同じ計算をする。画面を止めないよう別のスレッドで行う。
// 版は、Pythonの版(3.13)に合わせて固定する。
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.29.0/full/';
const FONTS = 'https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-jp@0.4.4/';
let py, app, call, fonts = null, chain = Promise.resolve();

async function read(url, what) {
  let r; try { r = await fetch(url); } catch { r = null; }
  if (!r?.ok) throw new Error(`Could not load ${what}. Check your network connection.`);
  return new Uint8Array(await r.arrayBuffer());
}
async function start(url) {
  const code = read(url, 'the program'); code.catch(() => {});
  const { loadPyodide } = await import(PYODIDE + 'pyodide.mjs').catch(() => { throw new Error('Could not load Python. Check your network connection.'); });
  py = await loadPyodide({ indexURL: PYODIDE });
  await py.loadPackage(['numpy', 'pillow', 'pydantic', 'pyyaml', 'packaging'], { messageCallback() {} });
  py.unpackArchive(await code, 'zip', { extractDir: '/app' });
  py.runPython('import sys; sys.path.insert(0, "/app")');
  const page = py.pyimport('animidi.live.page');
  app = page.Page('/work'); call = page.call;
}
async function letters() {                                   // 日本語の字形は大きいので、文字を出すときに初めて読む
  const [bold, plain] = await Promise.all(['700Bold/NotoSansJP_700Bold.ttf', '500Medium/NotoSansJP_500Medium.ttf'].map(f => read(FONTS + f, 'the fonts')));
  py.FS.writeFile('/bold.ttf', bold); py.FS.writeFile('/plain.ttf', plain);
  py.pyimport('animidi.live.page').use_fonts('/bold.ttf', '/plain.ttf');
}
async function run({ start: url, path, body }) {
  if (url) { await start(url); return null; }
  if (path.startsWith('/api/title')) await (fonts ||= letters().catch(e => { fonts = null; throw e; }));
  const bytes = body === undefined ? undefined : py.toPy(typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body)).tobytes();
  const r = bytes ? call(app, path, bytes) : call(app, path), [kind, data] = r.toJs(); r.destroy(); bytes?.destroy?.();
  if (kind === 'error') throw new Error(data);
  return kind === 'json' ? JSON.parse(data) : data.byteLength === data.buffer.byteLength ? data.buffer : data.slice().buffer;
}
onmessage = ({ data: { id, ...q } }) => {
  chain = chain.then(async () => {
    try { const value = await run(q); postMessage({ id, value }, value instanceof ArrayBuffer ? [value] : []); } catch (e) { console.error(e); postMessage({ id, error: String(e?.message || e) }); }
  });
};
