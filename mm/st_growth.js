// 학생 · 내 성장(#growth, 2026-12-24): 반 평균과의 차이, 유형마다 맞고 틀린 흐름, 그때 틀린 문제와 최근 맞힌 문제. 판정은 약점보고서와 같은 weak.js를 쓴다.
import {esc, say, events} from './school.js';
import {N, day, head, empty} from './st_util.js';
import * as W from './weak.js';
import {sheet, STATE} from './st_request.js';

export async function screen(view, alive) {
  const [d, h] = await Promise.all([W.load(), sheet('home').catch(() => null)]); if (!alive()) return;
  const r = W.read(d); let asks = h?.requests || [];
  if (!r.E.length) { view.innerHTML = head('내 성장', '', 'more', '더보기') + '<section class="sec first">' + empty('시험을 내면 여기에 보여요.') + '</section>'; return; }
  const a = r.E[0].day, b = r.E.at(-1).day, X = W.recent(r), wrong = t => t.L.filter(i => !i.ok).at(-1), right = t => t.L.filter(i => i.ok).at(-1);
  const next = ['보완 중', '약점'].map(s => r.rows.find(t => t.st === s && wrong(t))).find(Boolean);   // 보완 중인 것부터 마저 푼다
  let open = r.rows.find(t => t.st === '해소' && wrong(t) && right(t))?.type || next?.type || '';
  view.innerHTML = head('내 성장', esc(day(a + 'T00:00:00+09:00') + (a === b ? '' : ' – ' + day(b + 'T00:00:00+09:00'))), 'more', '더보기')
    + '<div class="gw"><div class="gw-top"><div class="gw-c">' + W.chart(r.E) + '</div><dl class="gw-n">' + Object.entries(r.n).map(([k, v]) => '<div class="' + W.TONE[k] + '"><dd class="num">' + v + '</dd><dt>' + k + '</dt></div>').join('') + '</dl></div><div class="gw-list"></div><div class="gw-go"></div></div>';
  const list = view.querySelector('.gw-list'), bar = view.querySelector('.gw-go');
  const target = () => { const t = r.rows.find(t => t.type === open); return t && t.st !== '해소' && wrong(t) ? t : next; };
  function draw() {
    list.innerHTML = r.rows.map((t, k) => { const on = t.type === open, pair = [wrong(t), right(t)].filter(Boolean).sort((p, q) => p.x - q.x);
      return '<button type="button" class="gw-r" data-do="open:' + k + '" aria-expanded="' + on + '"><b>' + esc(t.type) + '</b><em class="' + (W.TONE[t.st] || '') + '">' + t.st + '</em><span class="wr-sp" role="img" aria-label="' + esc(W.say(t)) + '" style="--n:' + X.length + '">' + W.cells(t, X) + '</span></button>'
        + (on ? '<div class="gw-p">' + pair.map(i => '<figure>' + W.mark(i) + W.crop(i) + '</figure>').join('') + '</div>' : ''); }).join('');
    const t = target(), q = t && asks.find(q => q.kind === 'item' && !q.material && t.L.some(i => i.exam === q.exam && i.n === q.n));
    bar.innerHTML = t && h ? '<button type="button" class="gw-b" data-do="ask"' + (q ? ' disabled' : '') + '><b>' + (q ? esc(STATE[q.state]) : '문제 받기') + '</b><span>' + esc(t.type) + '</span></button>' : '';
    const box = list.querySelector('.gw-p'); if (box) W.paint(box, d);
  }
  draw();
  events(view, {
    open(k) { const t = r.rows[k].type, y = list.querySelectorAll('.gw-r')[k].getBoundingClientRect().top; open = open === t ? '' : t; draw(); scrollBy(0, list.querySelectorAll('.gw-r')[k].getBoundingClientRect().top - y); list.querySelectorAll('.gw-r')[k].focus({preventScroll: true}); },
    async ask() {
      const i = wrong(target()); await sheet('ask', {items: [{exam: i.exam, n: i.n}], concepts: [], text: '', how: h.how});
      asks = (await sheet('home')).requests; if (!alive()) return; draw(); say('요청을 보냈어요.', {err: false});
    },
  });
}
