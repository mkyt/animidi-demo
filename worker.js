// 受け取ったデータから、全部品を1つにまとめた頂点の列を作る。画面を止めないよう別のスレッドで行う。
import { build } from './geometry.js';

const CLEAR = new Set(['glass', 'light', 'column', 'haze', 'puff', 'beam', 'holo', 'cloud', 'falls', 'steam', 'jet']);     // 透ける質感

onmessage = ({ data: { id, buffer, foliage, round } }) => {
  try {
    const n = new DataView(buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)));
    const floats = new Float32Array(buffer, 4 + n), nums = floats.subarray(head.nums);
    const cache = head.shapes.map(() => null), layers = { solid: 0, clear: 0, shadow: 0 };
    let nv = 0;
    const draw = [];
    head.parts.forEach(([shape, mat], i) => {
      if (shape < 0 || mat < 0 || head.mats[mat][0] === 'mist') return;
      const g = cache[shape] ||= build(head.shapes[shape], foliage, round), layer = CLEAR.has(head.mats[mat][0]) ? 'clear' : 'solid', shade = layer === 'solid' && nums[i * 18 + 15] > 0;
      draw.push([i, g, layer, shade]);
      nv += g.pos.length / 3;
      layers[layer] += g.idx.length;
      if (shade) layers.shadow += g.idx.length;
    });
    const pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 4), part = new Float32Array(nv), idx = {}, at = { solid: 0, clear: 0, shadow: 0 };
    for (const k in layers) idx[k] = new Uint32Array(layers[k]);
    let v = 0;
    for (const [i, g, layer, shade] of draw) {
      pos.set(g.pos, v * 3); nor.set(g.nor, v * 4); part.fill(i, v, v + g.pos.length / 3);
      for (const k of shade ? [layer, 'shadow'] : [layer]) { const t = idx[k], a = at[k]; for (let j = 0; j < g.idx.length; j++) t[a + j] = g.idx[j] + v; at[k] += g.idx.length; }
      v += g.pos.length / 3;
    }
    postMessage({ id, head, buffer, floatsAt: 4 + n, pos, nor, part, idx }, [buffer, pos.buffer, nor.buffer, part.buffer, ...Object.values(idx).map(a => a.buffer)]);
  } catch (e) {
    postMessage({ id, error: String(e?.stack || e) });
  }
};
