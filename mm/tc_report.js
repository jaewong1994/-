// 강사 PC · 성적 보고서: 반의 최근 시험 결과로 학생별 보고서 지면을 만들어 인쇄·PDF로 낸다.
// 쓰는 값: 시험별 점수·등수·틀린 문항·고친 문항(mm_followup report), 문항 유형(mm_notebook assets). 순공·상담 메모는 강사가 읽는 서버 통로가 없어 넣지 않는다.
import {esc, say, go, who, ask} from './school.js';
import * as D from './tc_exam_data.js';
import * as W from './weak.js';
import {counsel} from './tc_counsel.js';

const RANGES = [[5, '최근 5회'], [10, '최근 10회'], [20, '최근 20회']];
const PARTS = [['scores', '시험 점수·등수'], ['kinds', '유형별 정답률'], ['recovery', '리커버리'], ['note', '선생님 한마디']];
let st = null;

export async function render(view, page, ctx) {
  const [, a, b] = page.split('/');
  if (a === 'weak') return weak(view, b || '', ctx);
  if (/^[0-9a-f-]{36}$/.test(a || '')) { go('exam/' + a); return; }   // 예전 주소 #report/<시험> = 응시 결과
  const base = await D.loadBase();
  if (!ctx.alive()) return;
  const classes = D.latestByClass(base.exams).map(x => ({key: x.owner + '|' + x.group, owner: x.owner, group: x.group, teacher: x.teacher, mine: x.mine}));
  st = {base, classes, key: st?.key && classes.some(c => c.key === st.key) ? st.key : classes[0]?.key, range: st?.range || 5, at: 0, parts: st?.parts || new Set(PARTS.map(p => p[0])), notes: st?.notes || new Map(), data: null};
  if (!classes.length) { view.innerHTML = '<div class="x"><div class="pc-title"><h1>성적 보고서</h1><nav class="in-seg wr-tabs" aria-label="보고서 종류"><a href="#report/weak">약점보고서</a><a href="#report" aria-current="page">성적 보고서</a></nav></div><p class="lab">등록한 시험이 없습니다. <a class="x-link" href="#exam">시험</a>을 올리고 학생이 내면 보고서를 만들 수 있습니다.</p></div>'; return; }
  await load(view, ctx);
  view.onclick = async e => {
    const b = e.target.closest('[data-do]'); if (!b || b.disabled) return;
    const [op, arg] = b.dataset.do.split(':');
    try {
      if (op === 'class') { st.key = st.classes[Number(arg)].key; st.at = 0; await load(view, ctx); }
      else if (op === 'range') { st.range = Number(arg); await load(view, ctx); }
      else if (op === 'pick') { st.at = Number(arg); draw(view); D.reveal(view.querySelector('.pc-detail')); }
      else if (op === 'step') { st.at = (st.at + Number(arg) + st.data.people.length) % st.data.people.length; draw(view); }
      else if (op === 'print') {
        const all = arg === 'all', P = st.data.people, how = all && P.length > 1 ? await choose(st.data.cls.group + ' ' + P.length + '명 성적 보고서') : true;
        if (how === 'other') await separate(b, P.length, tick => W.save('성적 보고서', P, pages, tick)); else if (how) print(view, all);
      }
    } catch (err) { say(err.message); }
  };
  view.onchange = e => {
    if (e.target.name === 'part') { if (e.target.checked) st.parts.add(e.target.value); else st.parts.delete(e.target.value); draw(view); }
  };
  view.oninput = e => { if (e.target.name === 'note') st.notes.set(st.key + '|' + st.data.people[st.at].key, e.target.value); };
}

async function load(view, ctx) {
  const cls = st.classes.find(c => c.key === st.key);
  view.querySelector('.x-wait')?.removeAttribute('hidden');
  const exams = st.base.exams.filter(x => x.owner === cls.owner && x.group === cls.group).slice(0, st.range).reverse();   // 오래된 것부터
  const results = (await Promise.all(exams.map(x => D.loadResult(x, st.base).catch(() => null)))).filter(Boolean).filter(r => r.takers);
  if (!ctx.alive()) return;
  const by = new Map();
  for (const [i, r] of results.entries()) for (const s of r.students) {
    const key = s.name + '\u0001' + (s.nickname || ''), p = by.get(key) || {key, name: s.name, nickname: s.nickname, rows: []};
    p.rows.push({i, r, s}); by.set(key, p);
  }
  const people = [...by.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  for (const p of people) {
    const sc = p.rows.map(x => x.s.score);
    p.avg = Math.round(sc.reduce((a, b) => a + b, 0) / sc.length); p.best = Math.max(...sc);
    p.classAvg = Math.round(p.rows.reduce((a, x) => a + x.r.average, 0) / p.rows.length);
    p.wrong = p.rows.reduce((a, x) => a + x.s.wrong.length, 0); p.fixed = p.rows.reduce((a, x) => a + x.s.corrected.length, 0);
    const kinds = new Map();
    for (const {r, s} of p.rows) for (const it of r.items) {
      const k = kinds.get(it.kind || '유형 없음') || {kind: it.kind || '유형 없음', n: 0, miss: 0, cls: 0};
      k.n++; k.miss += s.wrong.includes(it.n) ? 1 : 0; k.cls += it.rate; kinds.set(k.kind, k);
    }
    p.kinds = [...kinds.values()].map(k => ({...k, rate: Math.round(100 * (k.n - k.miss) / k.n), cls: Math.round(k.cls / k.n)})).sort((a, b) => a.rate - b.rate || b.n - a.n);
  }
  st.data = {cls, results, people};
  if (st.at >= people.length) st.at = 0;
  draw(view);
}

function chart(p, results) {   // 점수 꺾은선: 학생 실선, 반 평균 점선
  const W = 560, H = 140, L = 34, R = 16, T = 22, B = 24, n = results.length, top = Math.max(100, ...results.map(r => r.top));
  const x = i => n === 1 ? (L + W - R) / 2 : L + 14 + (W - L - R - 28) * i / (n - 1), y = v => T + (H - T - B) * (1 - v / top);
  const mine = p.rows.map(o => [x(o.i), y(o.s.score), o.s.score]);
  const grid = [0, top / 2, top].map(v => '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="g"/><text x="' + (L - 6) + '" y="' + (y(v) + 3) + '" text-anchor="end" class="x-ax">' + v + '</text>').join('');
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="x-chart" role="img" aria-label="시험 점수와 반 평균">' + grid
    + '<polyline class="a" points="' + results.map((r, i) => x(i) + ',' + y(r.average)).join(' ') + '"/>'
    + '<polyline class="m" points="' + mine.map(m => m[0] + ',' + m[1]).join(' ') + '"/>'
    + mine.map(m => '<circle cx="' + m[0] + '" cy="' + m[1] + '" r="3" class="d"/><text x="' + m[0] + '" y="' + (m[1] - 7) + '" text-anchor="middle" class="x-ax">' + m[2] + '</text>').join('')
    + results.map((r, i) => '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle" class="x-ax">' + (i + 1) + '회</text>').join('') + '</svg>';
}
function paper(p, edit) {
  const {cls, results} = st.data, on = k => st.parts.has(k), note = st.notes.get(st.key + '|' + p.key) || '';
  const [, m, d] = D.today().split('-').map(Number);
  return '<article class="paper x-paper"><div class="x-ptop"><span>MM 학습 보고서</span><span>' + esc(results.length + '회 시험 · ' + m + '월 ' + d + '일 만듦') + '</span></div>'
    + '<div class="x-pname">' + esc(p.name) + '<small>' + esc([p.nickname, cls.group].filter(Boolean).join(' · ')) + '</small></div>'
    + '<div class="d-sum">응시 ' + D.num(p.rows.length) + '회 · 평균 ' + D.num(p.avg) + '점 (반 ' + D.num(p.classAvg) + ') · 최고 ' + D.num(p.best) + '점'
    + (on('recovery') ? ' · 틀린 ' + D.num(p.wrong) + '문항 중 ' + D.num(p.fixed) + '문항 고침' : '') + '</div>'
    + (on('scores') ? '<h3 class="x-h3">시험 점수 <span class="lab"><i class="legend-line"></i> ' + esc(p.name) + ' &nbsp; <i class="legend-dash"></i> 반 평균</span></h3>' + chart(p, results)
      + '<table class="t x-pt"><thead><tr><th>회</th><th>시험</th><th>점수</th><th>반 평균</th><th>등수</th><th>틀린 문항</th></tr></thead><tbody>'
      + p.rows.map(o => '<tr><td>' + D.num(o.i + 1) + '</td><td>' + esc(o.r.title) + '</td><td>' + D.num(o.s.score) + '</td><td>' + D.num(o.r.average) + '</td><td class="x-nw">' + (o.s.tie ? '공동 ' : '') + D.num(o.s.rank + ' / ' + o.r.takers) + '</td><td>'
        + (o.s.wrong.length ? D.num(D.nums(o.s.wrong)) : '—') + '</td></tr>').join('') + '</tbody></table>' : '')
    + (on('kinds') && p.kinds.length ? '<h3 class="x-h3">유형별 정답률</h3><table class="t x-pt"><thead><tr><th>유형</th><th>문항</th><th>정답률</th><th>반</th></tr></thead><tbody>'
      + p.kinds.slice(0, 8).map(k => '<tr><td>' + esc(k.kind) + '</td><td>' + D.num(k.n) + '</td><td class="' + (k.rate < k.cls ? 'is-bad' : '') + '">' + D.num(k.rate + '%') + '</td><td>' + D.num(k.cls + '%') + '</td></tr>').join('') + '</tbody></table>' : '')
    + (on('note') ? '<h3 class="x-h3">선생님 한마디</h3>' + (edit ? '<textarea class="memo x-note-in" name="note" maxlength="600" placeholder="이 학생에게 전할 말. 인쇄하면 이 자리에 그대로 들어갑니다.">' + esc(note) + '</textarea>' : '')
      + '<p class="x-note-out">' + esc(note).replace(/\n/g, '<br>') + '</p><p class="x-sign">' + esc(who().me?.name || '') + '</p>' : '')
    + '</article>';
}
function draw(view) {
  const {cls, results, people} = st.data, p = people[st.at], split = st.classes.some(c => !c.mine);
  view.innerHTML = '<div class="x"><div class="pc-title x-noprint"><h1>성적 보고서</h1><nav class="in-seg wr-tabs" aria-label="보고서 종류"><a href="#report/weak">약점보고서</a><a href="#report" aria-current="page">성적 보고서</a></nav></div>'
    + '<div class="pc-body"><div class="pc-list x-noprint">'
    + '<section><h2 class="h2">만들 보고서</h2><div class="x-kv"><span class="lab">반</span><span class="x-opts">' + st.classes.map((c, i) => '<button type="button" class="x-opt' + (c.key === st.key ? ' on' : '') + '" data-do="class:' + i + '">' + esc(c.group) + (split ? ' <small>' + esc(c.teacher) + '</small>' : '') + '</button>').join('') + '</span></div>'
    + '<div class="x-kv"><span class="lab">범위</span><span class="x-opts">' + RANGES.map(([n, l]) => '<button type="button" class="x-opt' + (n === st.range ? ' on' : '') + '" data-do="range:' + n + '">' + l + '</button>').join('') + '</span></div>'
    + '<div class="x-kv"><span class="lab">넣을 것</span><span class="x-opts">' + PARTS.map(([k, l]) => '<label class="x-check"><input type="checkbox" name="part" value="' + k + '"' + (st.parts.has(k) ? ' checked' : '') + '> ' + l + '</label>').join('') + '</span></div>'
    + '<p class="lab">시험 날짜와 순공 시간은 강사 화면으로 오지 않아 넣지 않습니다. 범위는 최근 시험 횟수로 고릅니다.</p></section>'
    + '<section><h2 class="h2">' + esc(cls.group) + ' · ' + people.length + '명 · 시험 ' + results.length + '회</h2>' + (people.length ? '<div class="wrap"><table class="t"><thead><tr><th scope="col">학생</th><th scope="col">응시</th><th scope="col">평균</th><th scope="col">반 평균</th><th scope="col">틀린 문항</th></tr></thead><tbody>'
      + people.map((q, i) => '<tr' + (i === st.at ? ' class="sel"' : '') + '><th scope="row"><button type="button" class="x-pick" data-do="pick:' + i + '">' + D.person(q) + '</button></th><td>' + D.num(q.rows.length) + '</td><td>' + D.num(q.avg) + '</td><td>' + D.num(q.classAvg) + '</td><td>' + D.num(q.wrong) + '</td></tr>').join('')
      + '</tbody></table></div><p class="x-acts"><button class="tb" data-do="print:all">' + people.length + '명 인쇄 · PDF 묶음</button><button class="tb ghost" data-do="print:one">이 학생만 인쇄 · PDF</button></p>'
      + '<p class="lab">인쇄 창에서 ‘PDF로 저장’을 고르면 파일로 남습니다. 학생 휴대폰으로 보내기는 아직 서버에 받는 곳이 없습니다.</p>'
      : '<p class="lab">이 범위에 낸 학생이 있는 시험이 없습니다. 범위를 넓히거나 다른 반을 고르세요.</p>') + '</section>'
    + '</div><div class="pc-detail">' + (p ? '<div class="sec-hd x-noprint"><h2 class="h2">미리보기 · ' + (st.at + 1) + ' / ' + people.length + '</h2><span class="x-acts"><button type="button" class="x-link" data-do="step:-1">‹ ' + esc(people[(st.at - 1 + people.length) % people.length].name) + '</button>'
      + '<button type="button" class="x-link" data-do="step:1">' + esc(people[(st.at + 1) % people.length].name) + ' ›</button></span></div><div class="x-papers">' + paper(p, true) + '</div>' : '') + '</div></div></div>';
}
const choose = (title, body = '') => ask({title, body, other: '개별 파일', ok: '한 파일', cancel: '취소'});
async function separate(b, n, run) {   // 학생마다 파일 하나씩. 단추에 몇 번째인지 보인다
  const label = b.textContent; b.disabled = true;
  try { await run(i => { b.textContent = i + ' / ' + n; }); say('개별 파일 ' + n + '개를 저장했습니다.'); } finally { b.textContent = label; b.disabled = false; }
}
function pages(box, p) {   // 성적 보고서 한 명 → A4 쪽들. 넘치면 제목·표의 줄 사이에서 나누고 표 머리는 다시 넣는다
  box.innerHTML = '<div class="x">' + paper(p, false) + '</div>'; const x = box.firstChild, src = x.firstChild, out = [];
  const page = () => { const a = src.cloneNode(false); a.style.cssText = 'width:794px;max-width:none;height:1123px;margin:0;padding:38px;box-shadow:none;border:0;box-sizing:border-box;overflow:hidden'; x.append(a); out.push(a); return a; };
  const over = a => a.lastElementChild.getBoundingClientRect().bottom > a.getBoundingClientRect().bottom - 38;
  const next = a => { const h = a.lastElementChild?.matches('h3') && a.lastElementChild; const b = page(); if (h) b.append(h); return b; };
  src.querySelectorAll('.x-note-out').forEach(n => { n.style.display = 'block'; }); let a = page();
  for (const el of [...src.children]) {
    a.append(el); if (!over(a)) continue;
    if (!el.matches('table')) { if (a.children.length > 1) { el.remove(); a = next(a); a.append(el); } continue; }
    const rows = [...el.tBodies[0].rows]; let t = el; rows.forEach(r => r.remove());
    for (const r of rows) {
      t.tBodies[0].append(r); if (!over(a)) continue;
      r.remove(); const empty = !t.tBodies[0].rows.length, n = t.cloneNode(true); n.tBodies[0].replaceChildren(r); if (empty) t.remove(); a = next(a); a.append(n); t = n;
    }
  }
  const n = a.querySelector('.x-note-out');   // 빈 한마디 칸 때문에 쪽이 늘지는 않게 한다
  if (out.length > 1 && n && !n.textContent.trim()) { [n.previousElementSibling, n.nextElementSibling, n].forEach(e => e?.remove()); if (!a.children.length) { a.remove(); out.pop(); } }
  src.remove(); return out;
}
function print(view, all) {
  const box = view.querySelector('.x-papers'); if (!box) return;
  box.innerHTML = (all ? st.data.people : [st.data.people[st.at]]).map(q => paper(q, false)).join('');
  document.body.classList.add('x-printing');
  const done = () => { document.body.classList.remove('x-printing'); removeEventListener('afterprint', done); draw(view); };
  addEventListener('afterprint', done);
  window.print();
}

/* ───────── 약점보고서(#report/weak, #report/weak/<학생>) ───────── */
let grp = '';
async function weak(view, id, ctx) {
  const all = (await counsel('overview')).students; if (!ctx.alive()) return;
  const G = [...new Set(all.flatMap(s => s.groups || []))].sort((a, b) => a.localeCompare(b, 'ko')), me = all.find(s => s.id === id);
  if (grp && !G.includes(grp)) grp = ''; if (me && !(me.groups || []).includes(grp)) grp = me.groups?.[0] || ''; if (!grp && !me) grp = G[0] || '';
  const L = all.filter(s => !grp || (s.groups || []).includes(grp)).sort((a, b) => a.name.localeCompare(b.name, 'ko')), sel = me || L[0];
  view.innerHTML = '<div class="x"><div class="pc-title"><h1>약점보고서</h1><nav class="in-seg wr-tabs" aria-label="보고서 종류"><a href="#report/weak" aria-current="page">약점보고서</a><a href="#report">성적 보고서</a></nav></div>'
    + (all.length ? '<div class="wr-two"><div>' + (G.length > 1 ? '<div class="in-seg" role="group" aria-label="반">' + G.map((g, i) => '<button type="button" data-do="grp:' + i + '" aria-pressed="' + (g === grp) + '">' + esc(g) + '</button>').join('') + '</div>' : '')
      + '<ul class="wr-list">' + L.map(s => '<li><a href="#report/weak/' + esc(s.id) + '"' + (s === sel ? ' aria-current="page"' : '') + '>' + esc(s.name) + '</a></li>').join('') + '</ul></div>'
      + '<div><p class="x-acts"><button type="button" class="tb" data-do="one" disabled>인쇄 · PDF</button><button type="button" class="tb ghost" data-do="all">' + esc(grp || '모두') + ' ' + L.length + '명 인쇄 · PDF</button></p><div class="wr-sheet" id="wr-sheet"></div></div></div>' : '<p class="lab">재원 학생이 없습니다.</p>') + '</div>';
  let d = null;
  view.onchange = view.oninput = null;
  view.onclick = async e => {
    const b = e.target.closest('[data-do]'); if (!b || b.disabled) return; const [op, v] = b.dataset.do.split(':');
    if (op === 'grp') { grp = G[v]; if (id) go('report/weak'); else weak(view, '', ctx); return; }
    b.disabled = true;
    try {
      const S = op === 'one' ? [d] : (await Promise.all(L.map(s => W.load(s.id)))).filter(x => x.exams.length);
      if (!S.length) throw Error('시험을 본 학생이 없습니다.');
      const how = S.length > 1 && await choose((grp || '모두') + ' ' + S.length + '명 약점보고서', S.length < L.length ? '시험을 안 본 학생 ' + (L.length - S.length) + '명은 빠집니다.' : '');
      if (S.length > 1 && !how) return;
      if (how === 'other') await separate(b, S.length, tick => W.files(S, tick));
      else await W.print(S);
    } catch (err) { say(err.message, {err: true}); } finally { b.disabled = false; }
  };
  if (!sel) return;
  const box = view.querySelector('#wr-sheet');
  try { d = await W.load(sel.id); } catch (err) { if (ctx.alive() && box.isConnected) box.innerHTML = '<p class="x-p">' + esc(err.message) + '</p>'; return; }
  if (!ctx.alive() || !box.isConnected) return;
  box.innerHTML = W.html(W.read(d)); view.querySelector('[data-do=one]').disabled = !d.exams.length; await W.paint(box, d);
}
