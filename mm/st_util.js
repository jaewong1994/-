// 학생 화면 공용 작은 도구. school.js와 서로 불러오므로 맨 위에서 school.js export를 바로 쓰지 않는다(함수 안에서만).
import {esc, rpc} from './school.js';

const pad = n => String(n).padStart(2, '0');
export const hm = s => Math.floor(s / 3600) + ':' + pad(Math.floor(s / 60) % 60);                                   // 2:14
export const ms = s => (s >= 3600 ? Math.floor(s / 3600) + ':' + pad(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + pad(s % 60); // 38:24
export const N = v => '<span class="num">' + esc(v) + '</span>';
const kst = stamp => new Date(new Date(stamp).getTime() + 9 * 3600000);
export const day = stamp => { const d = kst(stamp); return isNaN(d) ? '' : (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일'; };
export const md = stamp => { const d = kst(stamp); return isNaN(d) ? '' : (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); };
export const wall = (t = Date.now()) => { const d = kst(t); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); };
export const CIRCLE = ['①', '②', '③', '④', '⑤'];
export const shown = (v, format) => v == null ? '?' : v === '' ? '빈칸' : format === 'choice' && CIRCLE[+v - 1] ? CIRCLE[+v - 1] : esc(v);
export const shared = () => sessionStorage.getItem('mm.shared') === 'yes';
export const nb = (op, data = {}) => rpc('mm_notebook', op, data);
export const followup = (op, data = {}) => rpc('mm_followup', op, data);
export const total = e => e.items.reduce((n, x) => n + x.points, 0);
// 화면 머리: 뒤로 링크(있으면) + 제목 + 오른쪽 한 줄
export const head = (title, side = '', to = '', label = '', small = false) =>
  '<header class="hd">' + (to ? '<a class="back" href="#' + esc(to) + '">‹ ' + esc(label) + '</a>' : '')
  + '<div class="row sp base' + (to ? ' hd-gap' : '') + '"><h1 class="' + (small ? 'h1-s' : 'h1') + '">' + esc(title) + '</h1>' + (side ? '<span class="lab">' + side + '</span>' : '') + '</div></header>';
export const empty = text => '<p class="lab st-empty">' + esc(text) + '</p>';
// 점 진행선(0·20·…·100%)
export const prog = ratio => {
  const p = Math.max(0, Math.min(100, Math.round(ratio * 1000) / 10));
  return '<div class="prog" aria-hidden="true"><i class="prog-track"></i><i class="prog-fill" style="width:' + p + '%"></i>'
    + [0, 20, 40, 60, 80, 100].map(x => '<i class="prog-dot' + (x <= p ? ' on' : '') + '" style="left:' + x + '%"></i>').join('') + '<i class="prog-now" style="left:' + p + '%"></i></div>';
};
