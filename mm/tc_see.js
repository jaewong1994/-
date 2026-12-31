// 학생 화면 보기(원장 전용): 학생이 로그인했을 때 보는 화면을 그 크기 그대로 연다. 보기 전용.
import {esc, rpc} from './school.js';

const SIZE = {phone: ['휴대폰', 390, 780], tablet: ['태블릿', 800, 1180], wide: ['태블릿 가로', 1180, 800]};
let size = 'phone', off = null;
export function leave() { off?.(); off = null; }

export async function render(view, page, {alive, lay, director}) {
  const id = page.split('/')[1] || '';
  if (!director || !/^[0-9a-f-]{36}$/.test(id)) { location.replace('#students'); return; }
  const me = await rpc('mm_see', 'open', {person: id}); if (!alive()) return;
  const pc = lay === 'pc';
  view.innerHTML = '<div class="see' + (pc ? '' : ' ph') + '"><header class="see-h"><a class="back" href="#students">‹ 학생</a><h1>' + esc(me?.name || '') + ' 학생 화면</h1><span class="lab">보기 전용</span>'
    + (pc ? '<span class="see-s">' + Object.entries(SIZE).map(([k, [l]]) => '<button type="button" data-size="' + k + '" aria-pressed="' + (k === size) + '">' + l + '</button>').join('') + '</span>' : '')
    + '<button type="button" class="tb ghost" data-again>새로 고침</button></header><div class="see-b"><iframe title="' + esc(me?.name || '') + ' 학생 화면" src="/mm/?see=' + id + '#home" allow="fullscreen; encrypted-media; picture-in-picture"></iframe></div></div>';
  const box = view.querySelector('.see-b'), f = view.querySelector('iframe');
  const fit = () => {
    const h = Math.max(320, innerHeight - box.getBoundingClientRect().top - scrollY - (pc ? 16 : (document.querySelector('.nav')?.offsetHeight || 0)));
    if (!pc) { box.style.height = h + 'px'; return; }
    const [, w, t] = SIZE[size], k = Math.min(1, h / t, box.clientWidth / w);
    f.style.cssText = 'width:' + w + 'px;height:' + t + 'px;transform:scale(' + k + ');margin-left:' + Math.max(0, (box.clientWidth - w * k) / 2) + 'px'; box.style.height = t * k + 'px';
  };
  view.querySelector('.see-h').onclick = e => {
    if (e.target.closest('[data-again]')) { f.contentWindow.location.reload(); return; }
    const b = e.target.closest('[data-size]'); if (!b) return; size = b.dataset.size;
    view.querySelectorAll('[data-size]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); fit();
  };
  addEventListener('resize', fit); off = () => removeEventListener('resize', fit); fit();
}
