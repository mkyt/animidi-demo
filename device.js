// 指で触る端末(iPhone、iPad、Androidなど)か。メモリと描画の余裕が小さいので、軽くする目印にする。
export const TOUCH = matchMedia('(pointer: coarse)').matches;
