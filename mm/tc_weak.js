// 강사 · 약점 자세히(#counsel/<학생>/weak, 2026-12-24): 약점 유형 안에서 어떤 문제를 틀리는지, 과목을 넘어 함께 틀리는 문제는 무엇인지. 판정은 weak.js(약점보고서와 같은 식), 학습지 요청은 지금 있는 mm_insight sheet를 쓴다.
import {esc, say, events} from './school.js';
import {insight, STEP} from './tc_insight.js';
import * as W from './weak.js';

const miss = o => '<span class="wk-m"><b class="num">' + o.miss + '</b>/' + o.n + ' 틀림</span>';
export async function render(view, id, {alive, lay}) {
  view.innerHTML = '<div class="p2 ' + (lay === 'pc' ? 'lay-pc' : 'lay-phone') + '"><p class="lab">불러오는 중…</p></div>';
  const box = view.firstElementChild, [d, m] = await Promise.all([W.load(id), insight('misses', {student: id})]); if (!alive()) return;
  const r = W.read(d), t = W.detail(d, r), key = i => i.exam + '/' + i.n; let asks = new Map(), how = m.how || 'pdf';
  const mark = x => { asks = new Map((x.asks || []).map(a => [a.exam + '/' + a.n, a.state])); }; mark(m);
  // 약점(없으면 보완 중) 유형마다 가장 최근에 틀린 문항 하나 → 같은 유형 5문항씩, 한 번에 세 유형까지. 이미 요청한 유형은 뺀다
  const busy = L => L.map(i => asks.get(key(i))).find(s => s && s !== 'sent'), base = t.types.some(x => x.st === '약점') ? t.types.filter(x => x.st === '약점') : t.types.filter(x => x.st === '보완 중');
  const want = () => base.filter(x => !busy(x.L)).slice(0, 3).map(x => x.L.filter(i => !i.ok).at(-1)).filter(Boolean);
  const go = () => { const n = want().length, s = base.map(x => busy(x.L)).filter(Boolean); return (s.length ? '<span class="lab">학습지 ' + [...new Set(s)].map(k => s.filter(x => x === k).length * 5 + '문항 ' + esc(STEP[k])).join(' · ') + '</span>' : '') + (n ? '<button type="button" class="tb h40" data-do="ask">약점보완 학습지 ' + n * 5 + '문항</button>' : ''); };
  box.innerHTML = '<div class="wk"><a class="back" href="#counsel/' + esc(id) + '">‹ 상담</a><header class="wk-hd"><h1>' + esc(d.name) + ' <small>' + esc(d.groups.join(' · ')) + '</small></h1><div class="wk-go">' + go() + '</div></header>'
    + (t.types.length ? t.types.map(x => '<section><h2>' + esc(x.type) + '</h2>' + x.asks.map(a => '<div class="wk-q"><figure>' + W.crop(a.one, a.ask ? 'ask:' + a.ask : '') + '</figure><div class="wk-i"><b>' + esc(a.ask) + '</b><span class="wr-mk" role="img" aria-label="' + esc(W.say({type: a.ask, L: a.L})) + '">' + a.L.slice(-12).map(i => '<i class="' + (i.ok ? 'y' : 'n') + '"></i>').join('') + '</span>' + miss({miss: a.miss, n: a.L.length}) + '<em class="' + (W.TONE[a.st] || '') + '">' + a.st + '</em></div></div>').join('') + '</section>').join('')
      : '<p class="p2-empty">' + (r.E.length ? '약점으로 나온 유형이 없습니다.' : '아직 본 시험이 없습니다.') + '</p>')
    + (r.el.length || t.rest.length || t.few.length ? '<section><h2>' + (r.el.length ? (n => n > 1 ? ['', '', '두', '세', '네'][n] + ' 과목에서' : '여러 유형에서')(new Set(r.el.flatMap(e => e.S.map(s => s.s))).size) + ' 함께 틀리는 문제' : '문제 모양별') + '</h2>'
      + r.el.map(e => '<div class="wk-e"><h3>' + esc(e.name) + miss({miss: e.miss, n: e.L.length}) + '</h3><div class="wk-3">' + e.S.map(s => '<figure><figcaption>' + esc(s.s) + ' <b class="num">' + s.miss + '</b>/' + s.n + '</figcaption>' + W.crop(s.one, 'trait:' + e.f) + '</figure>').join('') + '</div></div>').join('')
      + t.rest.map(e => '<p class="wk-l"><span>' + esc(e.name) + '</span>' + miss(e) + '</p>').join('') + (t.few.length ? '<p class="wk-few">확인 부족: ' + esc(t.few.join(', ')) + '</p>' : '') + '</section>' : '') + '</div>';
  const redo = async () => { mark(await insight('misses', {student: id})); if (alive()) box.querySelector('.wk-go').innerHTML = go(); };
  events(view, {async ask() {
    const ids = await insight('sheet', {student: id, how, items: want().map(i => ({exam: i.exam, n: i.n}))}); await redo();
    say('학습지 요청에 넣었습니다. 오늘 화면에서 만듭니다.', {err: false, undo: async () => { await insight('sheet-undo', {ids}); await redo(); }});
  }});
  await W.paint(box, d);
}
