// 録画。再生を撮るのではなく、1コマずつ時刻を指定して描き、H.264にする。遅い機械でもコマは落ちない。
export const SIZES = { '720p': [1280, 720], '1080p': [1920, 1080] };

export const able = () => typeof VideoEncoder === 'function' && typeof VideoFrame === 'function';

export class NoCodec extends Error {}
export class Lost extends Error {}

// 描画先が失われると、エラーは出ずに真っ黒な画が続く。描き終えた分がGPUまで届くのを待って確かめる。
export async function alive(engine) {
  const gl = engine.r.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  await new Promise(ok => setTimeout(ok, 20));               // 失われた知らせは、少し遅れて届く
  if (gl.isContextLost()) throw new Lost('The graphics context was lost. Please try again.');
}

export async function record(engine, { size: [w, h], fps, t0, frames }, step, signal) {
  const config = { codec: 'avc1.640034', width: w, height: h, framerate: fps, bitrate: Math.round(w * h * fps * (fps > 30 ? 0.13 : 0.2)), latencyMode: 'quality', avc: { format: 'annexb' } };
  if (!able() || !(await VideoEncoder.isConfigSupported(config)).supported) throw new NoCodec('This browser does not support H.264 recording. Try a recent version of Chrome or Safari.');
  const chunks = []; let failed = null, wake = null;
  const enc = new VideoEncoder({ output: c => { const b = new Uint8Array(c.byteLength); c.copyTo(b); chunks.push(b); }, error: e => { failed = new NoCodec(`H.264 encoding failed: ${e.message}`); wake?.(); } });
  enc.configure(config); enc.ondequeue = () => wake?.();
  const css = engine.css, breath = new MessageChannel(), rest = () => new Promise(ok => { breath.port1.onmessage = ok; breath.port2.postMessage(0); });
  engine.fixed = [w, h]; engine.resize(...css, 1);
  try {
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) return null;
      if (failed) throw failed;
      if (i % 30 === 0) await alive(engine);
      const t = t0 + i / fps;
      engine.update(t); engine.autoCamera(t); engine.render(false);
      const f = new VideoFrame(engine.r.domElement, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
      enc.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close();
      while (enc.encodeQueueSize > 4 && !failed) await new Promise(ok => { wake = ok; });
      wake = null; step((i + 1) / frames); await rest();
    }
    await alive(engine); await enc.flush();
    if (failed) throw failed;
    return new Blob(chunks);
  } finally {
    if (enc.state !== 'closed') enc.close();
    engine.fixed = null; breath.port1.close();
  }
}
