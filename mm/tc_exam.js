// 강사 PC · 시험. #exam = 장부(세션에서 온 시험·등록한 시험·반별 최근 시험), #exam/<시험> = 결과와 문항 자료,
// #exam/intake/<접수> = 세션에서 온 시험 하나, #publish = 폴더 직접 올리기, #assets/<시험> = 결과 화면의 문항 자료 자리.
import {esc, say, go, session, classroom, rpc, form, ask, navCounts} from './school.js';
import {deliverFile} from './tc_recovery.js';
import * as D from './tc_exam_data.js';
import * as IN from './tc_exam_intake.js';
import {tags, seg, attach, attachFix, cross, circle, causeTable} from './tc_insight.js';

let timer = null, st = null;
export function leave() { clearInterval(timer); timer = null; }

export async function render(view, page, ctx) {
  leave();
  const [sec, a, b] = page.split('/');
  if (sec === 'publish') return publish(view, ctx);
  if (sec === 'exam' && a && b === 'tags') return tags(view, a, ctx, say);
  if ((sec === 'assets' || sec === 'exam') && a && a !== 'intake') return result(view, a, ctx, sec === 'assets');
  return ledger(view, a === 'intake' ? b : null, ctx);
}

/* ───────── 강사별로 나눈 표(원장 화면): 내 것 먼저, 그다음 강사 이름순. 강사 이름은 그 강사의 첫 줄에만 적는다 ───────── */
function teacherTable(rows, head, cells, split) {
  const th = '<thead><tr>' + (split ? '<th scope="col">강사</th>' : '') + head.map(h => '<th scope="col">' + h + '</th>').join('') + '</tr></thead>';
  if (!split) return th + '<tbody>' + rows.map(x => '<tr>' + cells(x) + '</tr>').join('') + '</tbody>';
  const sorted = [...rows].sort((a, b) => (b.mine - a.mine) || a.teacher.localeCompare(b.teacher, 'ko') || String(a.owner).localeCompare(String(b.owner)));
  const blocks = [];
  for (const x of sorted) { if (!blocks.length || blocks.at(-1)[0].owner !== x.owner) blocks.push([]); blocks.at(-1).push(x); }
  return th + blocks.map(b => '<tbody class="x-grp">' + b.map((x, i) => '<tr>' + (i ? '' : '<th scope="rowgroup" rowspan="' + b.length + '" class="x-who">' + esc(x.teacher) + '</th>') + cells(x) + '</tr>').join('') + '</tbody>').join('');
}

/* ───────── 장부 ───────── */
async function ledger(view, pickId, ctx) {
  st = {list: null, sel: pickId || st?.sel || null, edit: null, ask: null, confirm: null, checked: null, sig: '', base: null, stats: new Map(), all: false};
  IN.bind(st);
  const io = {redraw: () => draw(view, ctx), reload: () => load(view, ctx)};
  await load(view, ctx, !pickId);
  if (!ctx.alive()) return;
  const actions = {
    ...IN.actions,
    refresh: () => load(view, ctx),
    more: () => { st.all = true; draw(view, ctx); },
    pick: (_, id) => {
      if (st.sel === id) return;
      st.sel = id; st.edit = null; st.confirm = null;
      if (st.ask && st.ask.id !== id) st.ask = null;
      const j = st.list.intakes.find(x => x.id === id);
      if (j) IN.initChecked(j);
      draw(view, ctx);
      D.reveal(view.querySelector('.pc-detail'));
    },
  };
  view.onclick = async e => {
    const b = e.target.closest('[data-do]');
    if (!b || !view.contains(b) || b.disabled) return;
    if (b.tagName === 'TR' && e.target.closest('a,button,input,label')) return;   // 줄 안의 단추는 단추가 처리
    const [op, ...rest] = b.dataset.do.split(':');
    if (!actions[op]) return;
    b.disabled = true;
    try { await actions[op](io, ...rest); } catch (err) { say(err.message); } finally { b.disabled = false; }
  };
  view.onchange = e => IN.onCheck(view, e.target);
  view.onsubmit = async e => {
    const f = e.target.closest('form[data-form]');
    if (!f) return;
    e.preventDefault();
    const [op, ...rest] = f.dataset.form.split(':'), b = f.querySelector('button:not([type=button])');
    if (b?.disabled) return;
    if (b) b.disabled = true;
    try { await IN.submits[op](io, ...rest, f.elements.text?.value ?? ''); } catch (err) { say(err.message); } finally { if (b) b.disabled = false; }
  };
  if (!st.base.intake.off) timer = setInterval(async () => {   // 세션에서 새 시험이 오면 20초 안에 보인다. 쓰는 중에는 건드리지 않는다
    if (!ctx.alive()) { leave(); return; }
    if (document.hidden || st.edit || st.ask || st.confirm || (view.contains(document.activeElement) && document.activeElement.matches('input,textarea'))) return;
    try {
      const list = await D.intakeStaff('list');
      if (ctx.alive() && JSON.stringify(list) !== st.sig) { const y = scrollY; st.sig = JSON.stringify(list); st.list = IN.prep(list); draw(view, ctx); scrollTo(0, y); }
    } catch {}
  }, 20000);
}
async function load(view, ctx, auto = false) {
  const base = await D.loadBase();
  if (!ctx.alive()) return;
  st.base = base; st.sig = JSON.stringify({intakes: base.intake.intakes, groups: base.intake.groups}); st.list = IN.prep(base.intake);
  const ids = new Set(st.list.intakes.map(j => j.id));
  if (!ids.has(st.sel)) {
    const pick = auto ? (st.list.intakes.find(j => j.status === 'passed') || st.list.intakes.find(j => j.status === 'needs_check')) : null;
    st.sel = pick?.id || null; st.checked = null;
  }
  const j = st.list.intakes.find(x => x.id === st.sel);
  if (j && !st.checked) IN.initChecked(j);
  draw(view, ctx);
  // 반별 최근 시험의 제출·평균은 시험마다 따로 받아 채운다
  for (const x of D.latestByClass(base.exams).slice(0, 12)) {
    if (st.stats.has(x.id)) continue;
    D.loadResult(x, base).then(r => { st.stats.set(x.id, r); if (ctx.alive() && st.base === base) fillClasses(view); }).catch(() => {});
  }
}
function classRows() {
  const rows = D.latestByClass(st.base.exams), split = rows.some(x => !x.mine);
  if (!rows.length) return '<tbody><tr><td class="lab">등록한 시험이 없습니다.</td></tr></tbody>';
  return teacherTable(rows, ['반', '최근 시험', '제출', '평균', '아직 안 냄'], x => {
    const r = st.stats.get(x.id);
    return '<th scope="row">' + esc(x.group) + '</th><td><a class="x-link" href="#exam/' + esc(x.id) + '">' + esc(x.title) + '</a></td>'
      + (r ? '<td>' + D.num(r.takers + (r.known ? ' / ' + (r.takers + r.missing.length) : '')) + '</td><td>' + D.num(r.average ?? '–') + '</td><td' + (r.missing.length ? ' class="is-bad"' : '') + '>'
        + (r.missing.length ? r.missing.map(p => esc(D.personText(p))).join(' · ') : r.known ? '모두 냄' : '–') + '</td>'
        : '<td class="lab" colspan="3">세는 중</td>');
  }, split);
}
function fillClasses(view) { const t = view.querySelector('#x-classes'); if (t) t.innerHTML = classRows(); }
function draw(view, ctx) {
  const L = st.list.intakes, c = s => L.filter(j => j.status === s).length, X = st.base.exams, off = st.base.intake.off;
  const split = X.some(x => !x.mine), shownX = st.all ? X : X.slice(0, 20), week = IN.weekTable();
  const inbox = off
    ? '<p class="lab">세션 자동 등록은 서버 준비가 끝나면 이 자리에 뜹니다. 지금은 아래 ‘폴더 올리기’로 등록하세요.</p>'
    : '<p class="lab">세션에 "된오름 미적분Ⅰ 10회 일일테스트 만들어 줘"라고 하면 시험지·정답·해설이 이 목록으로 들어옵니다.</p>'
      + (L.length ? '<div class="wrap"><table class="t x-inbox"><thead><tr><th scope="col">시험</th><th scope="col">정답 대조</th><th scope="col">들어옴</th><th scope="col">상태</th></tr></thead><tbody>' + IN.listRows() + '</tbody></table></div>'
        : '<p class="lab">아직 세션에서 온 시험이 없습니다.</p>');
  const detail = IN.detail() || '<div class="x-empty"><div class="d-title">시험을 고르세요</div><p class="d-sub">‘등록한 시험’에서 이름을 누르면 등수·문항 정답률·틀린 학생이 열리고, 문항마다 손풀이와 리커버리를 올릴 수 있습니다.</p>'
    + '<p class="d-sub">‘세션에서 온 시험’을 누르면 정답과 자동 대조를 보고 반에 배정합니다. 배정하는 순간 학생에게 보입니다.</p></div>';
  view.innerHTML = '<div class="x"><div class="pc-title"><h1>시험</h1><span class="sum">등록한 시험 ' + D.num(X.length) + (off ? '' : ' · 세션에서 온 시험 ' + D.num(L.filter(j => j.status !== 'withdrawn').length)
    + ' · 배정 전 ' + D.num(c('passed')) + ' · 확인 필요 <b class="' + (c('needs_check') ? 'is-warn' : '') + '">' + c('needs_check') + '</b>') + '</span>'
    + '<span class="x-acts x-right"><a class="tb ghost" href="#publish">폴더 올리기</a><a class="tb ghost" href="#videos">수업영상</a><button class="tb ghost" data-do="refresh">새로고침</button></span></div>'
    + '<div class="pc-body"><div class="pc-list">'
    + '<section><h2 class="h2">세션에서 온 시험</h2>' + inbox + '</section>' + IN.pendingBlocks()
    + '<section><h2 class="h2">등록한 시험</h2>' + (X.length ? '<div class="wrap"><table class="t x-exams">'
      + teacherTable(shownX, ['시험', '반', '문항', '날짜'], x => '<td><a class="x-link" href="#exam/' + esc(x.id) + '">' + esc(x.title) + '</a>' + (x.kind ? '<div class="lab">' + esc(x.kind) + '</div>' : '') + '</td><td>' + esc(x.group)
        + '</td><td>' + D.num(x.count) + '</td><td>' + D.num(D.dayShort(x.day)) + '</td>', split)
      + '</table></div>' + (X.length > shownX.length ? '<button class="tb ghost x-more" data-do="more">나머지 ' + (X.length - shownX.length) + '개 더 보기</button>' : '')
      : '<p class="lab">등록한 시험이 없습니다. ‘폴더 올리기’로 첫 시험을 올리세요.</p>') + '</section>'
    + '<section><h2 class="h2">반별 최근 시험</h2><div class="wrap"><table class="t" id="x-classes">' + classRows() + '</table></div></section>'
    + (week ? '<section><h2 class="h2">이번 주 반별 시험</h2><table class="t">' + week + '</table><p class="lab">세션에서 온 시험만 셉니다. 리커버리는 틀린 문항 수입니다.</p></section>' : '')
    + '<section><h2 class="h2">직접 올리기</h2><p class="lab">세션을 거치지 않을 때는 시험지 PDF·정답표가 든 폴더를 올립니다. 이 길은 자동 대조를 거치지 않습니다.</p><p><a class="tb ghost" href="#publish">폴더 올리기</a></p></section>'
    + '</div><div class="pc-detail" aria-live="polite">' + detail + '</div></div></div>';
  const focus = view.querySelector('.x-fix input, form.x-ask textarea');
  if (focus) { focus.focus(); focus.select?.(); }
}

/* ───────── 결과: 등수·닉네임 순위·문항 정답률·틀린 학생·안 낸 학생 + 문항별 손풀이·리커버리 ───────── */
async function result(view, id, ctx, toAssets) {
  let r, base, asks = [], sib = [], key = null;
  const v = {st: '', sort: 'rank', dir: 1, q: 0, all: false, why: null};
  const pull = async () => { base = await D.loadBase(); [r, asks, key] = await Promise.all([D.loadResult(id, base), D.followup('requests').catch(() => []), rpc('mm_exam_key', 'answers', {exam: id}).catch(() => null)]);
    // 같은 접수에서 여러 반에 나간 시험: 반을 바꿔 보거나 한 표로 모아 본다
    const me = base.exams.find(x => x.id === id); sib = me ? base.exams.filter(x => x.owner === me.owner && (x.id === id || (me.intake ? x.intake === me.intake : x.title === me.title && x.count === me.count && x.day === me.day))).sort((a, b) => a.group.localeCompare(b.group, 'ko')) : [];
    if (new Set(sib.map(x => x.group)).size < sib.length) sib = [];
    const ids = new Set(v.all ? sib.map(x => x.id) : [id]); asks = asks.filter(x => ids.has(x.exam));
    if (v.all) { const R = await Promise.all(sib.map(x => x.id === id ? r : D.loadResult(x, base))), one = r;
      r = D.grade(id, {title: one.title, group: sib.map(x => x.group).join(' · '), students: R.flatMap(x => x.students)}, one.hasAssets ? {items: one.items, mine: one.mine, owner: one.owner} : null, null, me);
      r.missing = R.flatMap(x => x.missing); r.known = R.every(x => x.known); }
    r.key = key; const E = v.all ? sib.map(x => x.id) : [id]; await Promise.all([attach(r, E), attachFix(r, E)]);
  };
  try { await pull(); } catch { if (!ctx.alive()) return; view.innerHTML = '<div class="x"><a class="back" href="#exam">‹ 시험</a><p class="x-p">이 시험을 열 수 없습니다. 시험 목록에서 다시 고르세요.</p></div>'; return; }
  if (!ctx.alive()) return;
  const paint = () => { view.innerHTML = resultHtml(r, asks, v, sib.length > 1 ? seg([['*', '전체'], ...sib.map(x => [x.id, x.group])], v.all ? '*' : id, 'cls') : '', id); };
  const regrid = () => { const g = view.querySelector('#x-grid'); if (g) g.outerHTML = gridHtml(r, asks, v); const h = view.querySelector('#x-heat'); if (h) h.outerHTML = heatHtml(r, v); const s = view.querySelector('#x-st'); if (s) s.value = v.st; };
  paint();
  if (toAssets) view.querySelector('#x-items')?.scrollIntoView({block: 'start'});
  const again = async () => { const y = scrollY; await pull(); if (ctx.alive()) { paint(); scrollTo(0, y); } };
  view.onclick = async e => {
    const b = e.target.closest('[data-do]');
    if (!b || !view.contains(b) || b.disabled) return;
    const [op, ...rest] = b.dataset.do.split(':');
    b.disabled = true;
    try {
      if (op === 'cls') { if (rest[0] === '*') { v.all = true; v.st = ''; v.q = 0; await again(); } else if (rest[0] !== id) go('exam/' + rest[0]); else if (v.all) { v.all = false; await again(); } }
      else if (op === 'open') await D.openFile(rest.join(':'));
      else if (op === 'sort') { const k = rest[0]; v.dir = v.sort === k ? -v.dir : (k === 'score' ? -1 : 1); v.sort = k; regrid(); }
      else if (op === 'st') { v.st = rest[0]; v.q = 0; regrid(); view.querySelector('#x-grid')?.scrollIntoView({block: 'nearest'}); }
      else if (op === 'why') { const n = Number(rest[0]), k = rest[1]; v.why = v.why?.n === n && v.why.k === k ? null : {n, k}; view.querySelector('#x-why').outerHTML = causeTable(r, v.why); view.querySelector('#x-why [data-do="' + b.dataset.do + '"]')?.focus({preventScroll: true}); }
      else if (op === 'heat') { const q = Number(rest[0]); v.q = v.q === q ? 0 : q; regrid(); }
      else if (op === 'fix' || op === 'unfix') {
        const s = r.students.find(x => x.fix?.student === rest[0]), n = Number(rest[1]), on = op === 'fix', q = r.key?.items[n - 1]; if (!s) return;
        const call = way => rpc('mm_answer_fix', way, {exam: s.fix.exam, student: s.fix.student, n}), my = s.why?.get(n);
        const row = [...(on && my ? [['학생 답', D.answerText(r.items[n - 1].format, my.ans) || '빈칸']] : []), ...(q ? [['정답', D.answerText(q.format, q.answer)], ['점수', s.score + '점 → ' + (s.score + (on ? 1 : -1) * q.points) + '점']] : [])];
        if (!await ask({title: s.name + ' ' + n + (on ? '번을 정답 처리할까요?' : '번 정답 처리를 되돌릴까요?'), rows: row, ok: on ? '정답 처리' : '되돌리기'})) return;
        const got = await call(on ? 'accept' : 'undo'); navCounts(true);
        say(s.name + ' ' + n + '번을 ' + (on ? '정답 처리했습니다. ' : '되돌렸습니다. ') + got.score + '점', on ? {undo: async () => { await call('undo'); navCounts(true); await again(); }} : undefined);
        await again();
      }
      else if (op === 'send') {
        const q = asks.find(x => x.id === rest[0]); if (!q?.recovery) return;
        await D.followup('deliver', {id: q.id, path: q.recovery}); navCounts(true);
        say(q.student + ' 학생에게 ' + q.n + '번 리커버리를 보냈습니다.', {undo: async () => { await D.followup('undeliver', {id: q.id}); navCounts(true); await again(); }});
        await again();
      } else if (op === 'detach') {
        const [n, kind] = rest;
        if (!await ask({title: n + '번 ' + D.KIND[kind] + ' 파일을 뺄까요?', body: '학생 화면에서 이 파일이 사라집니다.', rows: [['처음 올린 PDF', '있으면 그 파일로 돌아감'], ['되돌리기', '다시 올리면 됨']], ok: '빼기', danger: true})) return;
        await D.detachAsset(id, Number(n), kind); say(n + '번 ' + D.KIND[kind] + '를 뺐습니다.'); await again();
      } else if (op === 'paper') await D.openFile(r.owner + '/' + id + '/paper.pdf');
      else if (op === 'solutions') await D.openFile(r.owner + '/' + id + '/solutions.pdf');
      else if (op === 'quick') await D.openAnswers(r.title, r.key.items);
      else if (op === 'refresh') await again();
    } catch (err) { say(err.message); } finally { b.disabled = false; }
  };
  view.onsubmit = async e => {
    const f = e.target.closest('form[data-request]'); if (!f) return;
    e.preventDefault();
    const b = f.querySelector('button'); if (b.disabled) return; b.disabled = true;
    try { const q = asks.find(x => x.id === f.dataset.request); await deliverFile(q.id, f.querySelector('input').files[0]); navCounts(true);
      say(q.student + ' 학생에게 PDF를 보냈습니다.', {undo: async () => { await D.followup('undeliver', {id: q.id}); navCounts(true); await again(); }}); await again(); }
    catch (err) { say(err.message); } finally { b.disabled = false; }
  };
  view.onchange = async e => {
    if (e.target.id === 'x-st') { v.st = e.target.value; v.q = 0; regrid(); return; }
    const f = e.target.closest('input[type=file][data-kind]');
    if (!f || !f.files[0]) return;
    const n = Number(f.dataset.n), kind = f.dataset.kind, label = f.closest('label');
    label?.classList.add('x-busy');
    try { await D.uploadAsset(id, r.items[n - 1], kind, f.files[0]); say(n + '번 ' + D.KIND[kind] + '를 올렸습니다.'); await again(); }
    catch (err) { say(err.message); f.value = ''; label?.classList.remove('x-busy'); }
  };
}
function assetCell(r, it, kind) {
  const path = it[kind];
  return '<td class="x-asset">' + (path ? '<button type="button" class="x-link" data-do="open:' + esc(path) + '">보기</button>' : '<span class="lab">없음</span>')
    + (r.mine ? '<label class="tb ghost x-up">' + (path ? '바꾸기' : '올리기') + '<input type="file" data-n="' + it.n + '" data-kind="' + kind + '" accept="' + (kind === 'hand' ? 'application/pdf,image/png,image/jpeg' : 'application/pdf') + '" hidden></label>' : '')
    + (r.mine && D.detachable(path) ? '<button type="button" class="x-link" data-do="detach:' + it.n + ':' + kind + '">빼기</button>' : '') + '</td>';
}
const ST = {done: '제출', miss: '미제출', print: '출력 대기', ask: '요청 대기', sent: '전달 끝', out: '출력함'};
const REASON = {모름: '풀이를 모르겠어요', 찍음: '찍어서 맞혔어요', 다시: '한 번 더 풀고 싶어요'};
function rows(r, asks) {   // 낸 학생 + 안 낸 학생을 한 표로. 상태: 요청 대기 > 출력 대기 > 전달 끝 > 출력함 > 제출
  const mine = s => asks.filter(q => q.student === s.name);
  return r.students.map(s => {
    const q = mine(s), st = q.some(x => !x.material) ? 'ask' : s.wrong.length && !s.printed ? 'print' : q.length ? 'sent' : s.wrong.length ? 'out' : 'done';
    return {...s, st};
  }).concat(r.known ? r.missing.map(p => ({name: p.name, nickname: p.nickname, rank: null, score: null, wrong: [], st: 'miss', p})) : []);
}
const ORDER = {ask: 0, print: 1, sent: 2, out: 3, done: 4, miss: 5};
function gridHtml(r, asks, v) {
  let L = rows(r, asks).filter(s => (!v.st || s.st === v.st || (v.st === 'done' && s.score != null)) && (!v.q || s.wrong.includes(v.q)));
  const key = {rank: s => s.rank ?? 1e9, name: s => s.name, score: s => s.score ?? -1, min: s => s.minutes ?? (v.dir > 0 ? 1e9 : -1), st: s => ORDER[s.st]}[v.sort];
  L = L.sort((a, b) => { const x = key(a), y = key(b); return (x > y ? 1 : x < y ? -1 : 0) * v.dir || (v.sort === 'rank' ? 0 : String(a.name).localeCompare(String(b.name), 'ko')); });   // 같은 등수는 서버 순서(닉네임순) 그대로
  const th = (k, l) => '<th scope="col"' + (v.sort === k ? ' aria-sort="' + (v.dir > 0 ? 'ascending' : 'descending') + '"' : '') + '><button type="button" data-do="sort:' + k + '">' + l + '<span class="ar">' + (v.sort === k ? (v.dir > 0 ? '↑' : '↓') : '↕') + '</span></button></th>';
  const N = r.items.length, sub = L.filter(s => s.score != null), W = r.timed ? 6 : 5, T = sub.filter(s => s.minutes != null);
  return '<div class="x-grid" id="x-grid"><table><thead><tr>' + th('rank', '등수') + '<th scope="col">닉네임</th>' + th('name', '이름') + th('score', '점수') + (r.timed ? th('min', '시간') : '') + th('st', '상태')
    + r.items.map(it => '<th scope="col" class="q">' + it.n + '</th>').join('') + '</tr></thead><tbody>'
    + (L.length ? L.map(s => '<tr><td class="num">' + (s.rank == null ? '—' : (s.tie ? '공동 ' : '') + s.rank) + '</td><td>' + esc(s.nickname || '—') + '</td><th scope="row"><b>' + esc(s.name) + '</b></th><td class="num">' + (s.score ?? '—') + '</td>' + (r.timed ? '<td class="num">' + (s.minutes == null ? '—' : s.minutes + '분') + '</td>' : '')
      + '<td><span class="bd ' + (s.st === 'out' ? 'sent' : s.st) + '">' + ST[s.st] + '</span>' + (s.p && !s.p.active ? ' <span class="lab">가입 전</span>' : '') + '</td>'
      + r.items.map(it => s.score == null ? '<td class="q o">·</td>' : s.wrong.includes(it.n) ? cross(s, it) : circle(s, it)).join('') + '</tr>').join('')
      : '<tr><td colspan="' + (W + N) + '" class="lab">이 조건에 맞는 학생이 없습니다.</td></tr>')
    + '</tbody>' + (sub.length ? '<tfoot><tr><td colspan="' + W + '">정답률 (보이는 낸 학생 ' + sub.length + '명)' + (T.length ? ' · 평균 ' + Math.round(T.reduce((a, s) => a + s.minutes, 0) / T.length) + '분' : '') + '</td>' + r.items.map(it => '<td class="q">' + Math.round(100 * sub.filter(s => !s.wrong.includes(it.n)).length / sub.length) + '</td>').join('') + '</tr></tfoot>' : '') + '</table></div>';
}
function heatHtml(r, v) {
  if (!r.takers) return '<div id="x-heat"></div>';
  return '<div class="x-heat" id="x-heat" style="grid-template-columns:repeat(' + r.items.length + ',minmax(0,1fr))">' + r.items.map(it => {
    const a = (100 - (it.rate ?? 100)) / 100;
    return '<button type="button" data-do="heat:' + it.n + '" aria-pressed="' + (v.q === it.n) + '" title="' + it.n + '번 정답률 ' + it.rate + '% · 누르면 틀린 학생만" style="background:rgba(180,81,47,' + (0.08 + a * 0.85).toFixed(2) + ');color:' + (a > 0.5 ? '#FFF' : 'var(--ink)') + '">' + it.n + '<small>' + it.rate + '%</small></button>';
  }).join('') + '</div>';
}
function reqHtml(r, asks) {
  if (!asks.length) return '<p class="lab">이 시험에 학생이 문항을 골라 보낸 요청이 없습니다. 학생은 시험 결과 화면에서 문항마다 리커버리를 요청합니다.</p>';
  return '<ul class="x-req">' + asks.map(q => '<li><span><b>' + esc(q.student || '') + '</b><span class="lab">' + esc(D.when(q.sent)) + '</span></span>'
    + '<span>' + q.n + '번 · 학생 답 <span class="num">' + esc(q.answer || '빈칸') + '</span> · 정답 <span class="num">' + esc(D.answerText(q.format, q.key)) + '</span>' + (q.wrong ? '' : ' <span class="lab is-ok">맞힌 문항</span>')
      + '<span class="lab">' + esc(REASON[q.reason] || '') + (q.note ? ' — ' + esc(q.note) : '') + '</span></span>'
    + (q.material ? '<span class="bd sent">전달 끝</span><button type="button" class="x-link" data-do="open:' + esc(q.material) + '">보낸 PDF</button>'
      : '<span class="bd ask">요청 대기</span><span class="x-acts">' + (q.recovery ? '<button type="button" class="tb" data-do="send:' + q.id + '">' + q.n + '번 리커버리 보내기</button>' : '')
        + '<form data-request="' + q.id + '"><input type="file" accept="application/pdf,.pdf" required aria-label="' + esc(q.student || '') + ' 학생에게 보낼 PDF"><button class="tb ghost">PDF 보내기</button></form></span>') + '</li>').join('') + '</ul>';
}
function resultHtml(r, asks = [], v = {st: '', sort: 'rank', dir: 1, q: 0}, pickClass, id) {
  const has = k => r.items.filter(i => i[k]).length, scores = r.students.map(s => s.score);
  const peak = Math.max(1, ...r.bins), jobs = r.students.filter(s => s.wrong.length && !s.printed).length;
  const sum = [esc(r.group), r.teacher && !r.mine ? esc(r.teacher) : '', r.day ? esc(D.dayShort(r.day)) : '',
    '낸 학생 ' + D.num(r.takers + (r.known ? ' / ' + (r.takers + r.missing.length) : '')), '평균 ' + D.num(r.average ?? '–'),
    r.known ? '안 낸 학생 <b class="' + (r.missing.length ? 'is-bad' : '') + '">' + r.missing.length + '</b>' : ''].filter(Boolean).join(' · ');
  const items = r.items.map(it => '<tr><td>' + D.num(it.n) + '</td><td><b>' + esc(D.answerText(it.format, it.answer)) + '</b></td><td>' + esc(it.kind) + '</td>'
    + '<td><div class="x-rate"><span class="rate' + (it.rate != null && it.rate < 40 ? ' low' : '') + '"><i style="width:' + (it.rate ?? 0) + '%"></i></span>'
    + '<span class="num' + (it.rate != null && it.rate < 40 ? ' is-bad' : '') + '">' + (it.rate == null ? '–' : it.rate + '%') + '</span></div></td>'
    + '<td class="x-names">' + (it.wrong.length ? D.num(it.wrong.length) + '명 <span class="x-list">' + it.wrong.map(s => esc(D.personText(s))).join(' · ') + '</span>' : '<span class="lab">—</span>') + '</td>'
    + (r.hasAssets ? assetCell(r, it, 'hand') + assetCell(r, it, 'recovery') : '') + '</tr>').join('');
  const ranks = r.students.map(s => '<tr><td class="x-nw">' + (s.tie ? '공동 ' : '') + D.num(s.rank) + '</td><th scope="row">' + esc(s.nickname || '—') + '</th><td>' + esc(s.name) + '</td><td>' + D.num(s.score) + '</td>'
    + '<td>' + (s.wrong.length ? D.num(D.nums(s.wrong)) + (s.corrected.length ? ' <span class="lab">고침 ' + esc(D.nums([...s.corrected].sort((a, b) => a - b))) + '</span>' : '') : '<span class="is-ok">전부 정답</span>') + '</td>'
    + '<td>' + (s.wrong.length ? (s.printed ? '출력함' : '<span class="is-warn">출력 대기</span>') : '—') + '</td></tr>').join('');
  return '<div class="x"><a class="back" href="#exam">‹ 시험</a>'
    + '<div class="pc-title"><h1>' + esc(r.title) + '</h1><span class="sum">' + sum + '</span>'
    + '<span class="x-acts x-right"><a class="tb ghost" href="#exam/' + esc(id) + '/tags">문항 태그</a>' + (r.owner ? '<button class="tb ghost" data-do="paper">시험지 PDF</button>' : '') + (r.key ? '<button class="tb ghost" data-do="quick">빠른정답 PDF</button>' : '') + (r.owner && r.key?.solutions ? '<button class="tb ghost" data-do="solutions">해설 PDF</button>' : '') + '<button class="tb ghost" data-do="refresh">새로고침</button></span></div>'
    + kpiHtml(r, asks, jobs)
    + '<div class="pc-body"><div class="pc-main">'
    + '<section><h2 class="h2">학생별 결과</h2><div class="x-tools">' + pickClass + '<select id="x-st" aria-label="상태로 거르기"><option value="">상태 전체</option>' + Object.entries(ST).map(([k, l]) => '<option value="' + k + '"' + (v.st === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>'
      + '<span class="lab">열 제목을 누르면 정렬 · ✕ = 틀린 문항, 누르면 정답 처리 · 같은 점수는 같은 등수 · 학생 화면에는 닉네임만 보입니다</span></div>' + gridHtml(r, asks, v) + '</section>'
    + '<section><h2 class="h2">문항별 정답률 <span class="lab">진할수록 많이 틀림 · 누르면 그 문항을 틀린 학생만</span></h2>' + heatHtml(r, v) + '</section>' + causeTable(r, v.why)
    + '<section id="x-asks"><h2 class="h2">문항 리커버리 요청 ' + asks.filter(q => !q.material).length + '</h2>' + reqHtml(r, asks) + '</section>'
    + '<section id="x-items"><h2 class="h2">문항별 정답률 · 틀린 학생' + (r.hasAssets ? ' · 손풀이 ' + has('hand') + '/' + r.items.length + ' · 리커버리 ' + has('recovery') + '/' + r.items.length : '') + '</h2>'
    + (r.mine || !r.hasAssets ? '' : '<p class="lab is-warn">다른 강사의 시험이라 자료는 보기만 됩니다.</p>')
    + '<div class="wrap"><table class="t x-items"><thead><tr><th scope="col">번호</th><th scope="col">정답</th><th scope="col">유형</th><th scope="col">정답률</th><th scope="col">틀린 학생</th>'
    + (r.hasAssets ? '<th scope="col">손풀이</th><th scope="col">리커버리</th>' : '') + '</tr></thead><tbody>' + items + '</tbody></table></div>'
    + '<p class="lab">' + (r.takers ? '정답률은 낸 학생 ' + r.takers + '명 기준입니다. ' : '아직 낸 학생이 없습니다. ') + (r.hasAssets ? '손풀이는 낸 학생 모두, 리커버리는 그 문항을 틀렸거나 찍어서 맞힌 학생만 봅니다. 손풀이는 PDF·사진, 리커버리는 PDF, 20MB까지.' : '손풀이·리커버리 올리기는 서버 준비 뒤 열립니다.') + '</p></section>'
    + '</div><div class="pc-side">'
    + '<section><h2 class="h2">점수 분포</h2>' + (r.takers ? '<div class="dist x-dist">' + r.bins.map(b => '<div style="height:' + (b ? Math.round(8 + 52 * b / peak) : 2) + 'px" title="' + b + '명"></div>').join('') + '</div>'
      + '<div class="dist-x"><span>0</span><span>' + r.top / 2 + '</span><span>' + r.top + '</span></div><p class="lab">평균 ' + r.average + ' · 최고 ' + Math.max(...scores) + ' · 최저 ' + Math.min(...scores) + '</p>' : '<p class="lab">낸 학생이 생기면 그려집니다.</p>') + '</section>'
    + '<section><h2 class="h2">아직 안 낸 학생' + (r.known ? ' ' + r.missing.length : '') + '</h2>' + (!r.known ? '<p class="lab">명단을 불러오지 못했습니다. 새로고침을 눌러 주세요.</p>'
      : r.missing.length ? r.missing.map(p => '<div class="li h34"><span class="grow is-bad">' + D.person(p) + '</span>' + (p.active ? '' : '<span class="lab">가입 전</span>') + '</div>').join('') : '<p class="lab">모두 냈습니다.</p>') + '</section>'
    + '<section><h2 class="h2">리커버리 출력</h2><p class="x-p">출력 대기 ' + D.num(jobs) + '명</p><p><a class="tb ghost" href="#recovery">리커버리 출력함</a></p></section>'
    + '</div></div></div>';
}

function kpiHtml(r, asks, jobs) {
  const low = r.takers ? r.items.reduce((m, it) => (it.rate ?? 101) < (m?.rate ?? 101) ? it : m, null) : null, wait = asks.filter(q => !q.material).length;
  return '<dl class="kpi-line"><div><dt>낸 학생</dt><dd>' + r.takers + (r.known ? '<small>/ ' + (r.takers + r.missing.length) + '</small>' : '') + '</dd>' + (r.missing.length ? '<button type="button" data-do="st:miss">안 낸 ' + r.missing.length + '명 보기</button>' : '') + '</div>'
    + '<div><dt>평균</dt><dd>' + (r.average ?? '–') + (r.average != null ? '<small>점</small>' : '') + '</dd></div>'
    + '<div><dt>출력 대기</dt><dd class="' + (jobs ? 'warn' : '') + '">' + jobs + '<small>명</small></dd>' + (jobs ? '<button type="button" data-do="st:print">출력 대기 보기</button>' : '') + '</div>'
    + '<div><dt>요청 대기</dt><dd class="' + (wait ? 'warn' : '') + '">' + wait + '<small>건</small></dd>' + (wait ? '<a href="#x-asks">요청 보기</a>' : '') + '</div>'
    + '<div><dt>최저 정답률</dt><dd>' + (low ? low.rate + '<small>% · ' + low.n + '번</small>' : '–') + '</dd>' + (low ? '<button type="button" data-do="heat:' + low.n + '">틀린 학생 보기</button>' : '') + '</div></dl>';
}

/* ───────── 폴더 직접 올리기 ───────── */
async function upload(view, groups) {
  const f = view.querySelector('#x-publish'), files = Array.from(f.querySelector('input[type=file]').files);
  const index = files.find(x => ['manifest.json', 'ready.json'].includes(x.name));
  if (!index) throw Error('manifest.json 또는 ready.json이 든 등록 폴더를 고르세요.');
  let pack; try { pack = JSON.parse(await index.text()); } catch { throw Error('등록 폴더의 목록 파일을 읽지 못했습니다. 폴더를 다시 만들어 주세요.'); }
  const audience = groups[Number(f.elements.group.value)], title = f.elements.title.value.trim();
  if (!title || !audience) throw Error('시험명과 배정할 반을 넣으세요.');
  const at = index.webkitRelativePath.split('/').slice(0, -1).join('/') + '/', byName = new Map(files.filter(x => x.webkitRelativePath === at + x.name).map(x => [x.name, x]));
  if (!pack.paper) throw Error('목록 파일에 시험지 PDF 이름이 없습니다.');
  if (!Array.isArray(pack.items) || !pack.items.length) throw Error('등록할 문항이 없습니다.');
  const parts = [['paper.pdf', pack.paper], ...(pack.solutions ? [['solutions.pdf', pack.solutions]] : [])];
  for (const [i, q] of pack.items.entries()) {
    if (!q.original) throw Error((i + 1) + '번 문항의 원문 영역이 없습니다.');
    const rec = q.recovery_pdf || q.recovery;   // 리커버리는 나중에 결과 화면에서 문항별로 올려도 된다
    if (rec) parts.push(['r' + (i + 1) + '.pdf', rec]);
    if (q.phone) parts.push(['q' + (i + 1) + '.png', q.phone]);   // 지면 폭 문항의 휴대폰 폭 그림(phone_items.py)
  }
  for (const [, n] of parts) if (!byName.has(n)) throw Error('폴더에 없는 파일 · ' + n);
  const id = await classroom('exam-id'), uid = await D.myId(), out = f.querySelector('output');
  for (const [i, [dest, n]] of parts.entries()) {
    out.textContent = (i + 1) + ' / ' + parts.length + ' 파일 올리는 중';
    const r = await session().storage.from('mm-workbooks').upload(uid + '/' + id + '/' + dest, byName.get(n), {contentType: dest.endsWith('.png') ? 'image/png' : 'application/pdf', upsert: false});
    if (r.error) throw Error('올리지 못한 파일 · ' + n + ' · 연결을 확인하고 다시 눌러 주세요.');
  }
  await classroom('publish', {id, title, group: audience.name, audienceStaff: audience.staff, solutions: !!pack.solutions,
    items: pack.items.map(q => ({format: q.format, answer: String(q.answer), points: q.points, subject: q.subject, chapter: q.chapter, unit: q.unit, type: q.type, level: q.level, ...(q.ask ? {ask: String(q.ask).slice(0, 40)} : {}), ...(Array.isArray(q.traits) ? {traits: q.traits} : {}), ...(q.axes ? {axes: q.axes} : {}), ...(q.traps ? {traps: q.traps} : {}), original: q.phone ? {...q.original, phone: true} : q.original, recoverySplit: q.recoverySplit || 1, ...(/^[0-9a-f]{8,64}$/.test(q.textHash || '') ? {textHash: q.textHash} : {}),
      ...(Array.isArray(q.gilnun) && q.gilnun.length ? {gilnun: q.gilnun.slice(0, 6).map(String)} : {})}))});   // 길눈 개념 id: 틀린 문항 개념 일괄 담기
  say('시험을 등록했습니다. 학생 시험 목록에 보입니다.'); go('exam/' + id);
}
async function publish(view, ctx) {
  const [rows, groups] = await Promise.all([classroom('staff-exams'), D.followup('groups')]);
  if (!ctx.alive()) return;
  const dup = g => groups.some(k => k.name === g.name && k.staff !== g.staff);
  view.innerHTML = '<div class="x"><a class="back" href="#exam">‹ 시험</a><div class="pc-title"><h1>폴더 올리기</h1><span class="sum">세션을 거치지 않는 시험 등록 · 올리면 바로 학생에게 보입니다</span>'
    + '<span class="x-acts x-right"><a class="tb ghost" href="http://127.0.0.1:5216/?view=teacher" target="_blank" rel="noopener">이 PC에서 출제 작업실 열기</a></span></div>'
    + '<div class="pc-body"><div class="pc-list"><form id="x-publish" class="form">'
    + '<label>배정할 반<select name="group" required><option value="">반 선택</option>' + groups.map((g, i) => '<option value="' + i + '">' + esc(g.name) + (dup(g) ? ' · ' + esc(g.teacher) : '') + '</option>').join('') + '</select></label>'
    + '<label>시험명<input name="title" maxlength="120" required></label>'
    + '<label>PC 작업실의 등록 폴더<input type="file" webkitdirectory multiple required></label>'
    + '<button class="tb h42 full" type="submit">시험 등록</button><output class="lab"></output>'
    + '<p class="lab">폴더에는 목록 파일(manifest.json 또는 ready.json), 시험지 PDF, 정답·배점이 들어 있어야 합니다. 해설 PDF와 문항별 리커버리 PDF는 있으면 같이 올라가고, 없으면 등록 뒤 결과 화면에서 문항별로 올립니다.</p>'
    + '<p class="lab">마감 없음 · 첫 제출만 채점 · 빈칸은 오답.</p>'
    + (groups.length ? '' : '<p class="lab is-warn">맡은 반이 없습니다. 학생 화면에서 명단에 반을 먼저 넣으세요.</p>')
    + '</form></div><div class="pc-detail"><section><h2 class="h2">최근 등록한 시험</h2>'
    + (rows.length ? '<table class="t"><thead><tr><th scope="col">시험</th><th scope="col">반</th><th scope="col">문항</th></tr></thead><tbody>'
      + rows.slice(0, 12).map(x => '<tr><td><a class="x-link" href="#exam/' + esc(x.id) + '">' + esc(x.title) + '</a></td><td>' + esc(x.group) + '</td><td>' + D.num(x.count) + '</td></tr>').join('') + '</tbody></table>'
      : '<p class="lab">등록한 시험이 없습니다.</p>') + '</section></div></div></div>';
  const f = view.querySelector('#x-publish'), name = f.elements.title, group = f.elements.group;
  let custom = false;
  const autoTitle = () => { if (!custom) name.value = D.today().replace(/-/g, '.') + ' ' + (group.value !== '' ? groups[Number(group.value)].name + ' ' : '') + '일일테스트'; };
  name.addEventListener('input', () => { custom = !!name.value.trim(); });
  group.addEventListener('change', autoTitle); autoTitle();
  form('x-publish', () => upload(view, groups));
}
