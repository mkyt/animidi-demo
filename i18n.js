// 画面の言語。英語の文をそのまま鍵にして、日本語を引く。サーバーやWorkerから届くエラーの文も、同じ辞書で訳す。
import { INSTRUMENTS, SOUNDS, TEXT } from './ja.js';

export const LANGS = { ja: '日本語', en: 'English' };
let lang = 'en';
export const setLang = l => { lang = l in LANGS ? l : 'en'; };
export const getLang = () => lang;

// {0} は任意の文字に当たる。{0*} は、当たった部分も訳す。決まった文字が多いものから試す
const HOLE = /\{(\d)(\*?)\}/g;
const forms = Object.entries(TEXT).filter(([k]) => k.search(HOLE) >= 0).map(([k, to]) => {
  const holes = [...k.matchAll(HOLE)].map(m => [m[1], !!m[2]]), fixed = k.split(/\{\d\*?\}/);
  return { to, holes, size: fixed.join('').length, re: new RegExp(`^${fixed.map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*?)')}$`) };
}).sort((a, b) => b.size - a.size);

function line(s) {
  if (Object.hasOwn(TEXT, s)) return TEXT[s];
  for (const f of forms) {
    const m = f.re.exec(s); if (!m) continue;
    const got = Object.fromEntries(f.holes.map(([n, deep], i) => [n, deep ? line(m[i + 1]) : m[i + 1]]));
    return f.to.replace(/\{(\d)\}/g, (_, n) => got[n]);
  }
  const m = /^(\s+|.+?: )(.+)$/.exec(s);                 // 字下げと「場所: 」は残し、続きを訳す
  return m ? m[1] + line(m[2]) : s;
}
export const tr = text => lang === 'en' ? text : Object.hasOwn(TEXT, text) ? TEXT[text] : text.split('\n').map(line).join('\n');
export const instrumentTitle = i => lang === 'ja' && INSTRUMENTS[i.name] || i.title;
export const soundTitle = (program, title) => lang === 'ja' && SOUNDS[program] || title;
