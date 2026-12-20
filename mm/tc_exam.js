// 강사 PC · 시험. #exam = 장부(세션에서 온 시험·등록한 시험·반별 최근 시험), #exam/<시험> = 결과와 문항 자료,
// #exam/intake/<접수> = 세션에서 온 시험 하나, #publish = 폴더 직접 올리기, #assets/<시험> = 결과 화면의 문항 자료 자리.
import {esc, say, go, session, classroom, form} from './school.js';
import * as D from './tc_exam_data.js';
import * as IN from './tc_exam_intake.js';

let timer = null, st = null;
export function leave() { clearInterval(timer); timer = null; }

export async function render(view, page, ctx) {
  leave();
  const [sec, a, b] = page.split('/');
  if (sec === 'publish') return publish(view, ctx);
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
  let r, base;
  const pull = async () => { base = await D.loadBase(); r = await D.loadResult(id, base); };
  try { await pull(); } catch { if (!ctx.alive()) return; view.innerHTML = '<div class="x"><a class="back" href="#exam">‹ 시험</a><p class="x-p">이 시험을 열 수 없습니다. 시험 목록에서 다시 고르세요.</p></div>'; return; }
  if (!ctx.alive()) return;
  const paint = () => { view.innerHTML = resultHtml(r); };
  paint();
  if (toAssets) view.querySelector('#x-items')?.scrollIntoView({block: 'start'});
  const again = async () => { const y = scrollY; await pull(); if (ctx.alive()) { paint(); scrollTo(0, y); } };
  view.onclick = async e => {
    const b = e.target.closest('[data-do]');
    if (!b || !view.contains(b) || b.disabled) return;
    const [op, ...rest] = b.dataset.do.split(':');
    b.disabled = true;
    try {
      if (op === 'open') await D.openFile(rest.join(':'));
      else if (op === 'detach') {
        const [n, kind] = rest;
        if (!confirm(n + '번 ' + D.KIND[kind] + ' 파일을 뺄까요? 처음 올린 PDF가 있으면 그 파일로 돌아갑니다.')) return;
        await D.detachAsset(id, Number(n), kind); say(n + '번 ' + D.KIND[kind] + '를 뺐습니다.'); await again();
      } else if (op === 'paper') await D.openFile(r.owner + '/' + id + '/paper.pdf');
      else if (op === 'refresh') await again();
    } catch (err) { say(err.message); } finally { b.disabled = false; }
  };
  view.onchange = async e => {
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
function resultHtml(r) {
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
    + '<span class="x-acts x-right">' + (r.owner ? '<button class="tb ghost" data-do="paper">시험지 PDF</button>' : '') + '<button class="tb ghost" data-do="refresh">새로고침</button></span></div>'
    + '<div class="pc-body"><div class="pc-main">'
    + '<section id="x-items"><h2 class="h2">문항별 정답률 · 틀린 학생' + (r.hasAssets ? ' · 손풀이 ' + has('hand') + '/' + r.items.length + ' · 리커버리 ' + has('recovery') + '/' + r.items.length : '') + '</h2>'
    + (r.mine || !r.hasAssets ? '' : '<p class="lab is-warn">다른 강사의 시험이라 자료는 보기만 됩니다.</p>')
    + '<div class="wrap"><table class="t x-items"><thead><tr><th scope="col">번호</th><th scope="col">정답</th><th scope="col">유형</th><th scope="col">정답률</th><th scope="col">틀린 학생</th>'
    + (r.hasAssets ? '<th scope="col">손풀이</th><th scope="col">리커버리</th>' : '') + '</tr></thead><tbody>' + items + '</tbody></table></div>'
    + '<p class="lab">' + (r.takers ? '정답률은 낸 학생 ' + r.takers + '명 기준입니다. ' : '아직 낸 학생이 없습니다. ') + (r.hasAssets ? '손풀이는 낸 학생 모두, 리커버리는 그 문항을 틀렸거나 찍어서 맞힌 학생만 봅니다. 손풀이는 PDF·사진, 리커버리는 PDF, 20MB까지.' : '손풀이·리커버리 올리기는 서버 준비 뒤 열립니다.') + '</p></section>'
    + '<section><h2 class="h2">순위 · 닉네임</h2>' + (r.takers ? '<div class="wrap"><table class="t"><thead><tr><th scope="col">등수</th><th scope="col">닉네임</th><th scope="col">이름</th><th scope="col">점수</th><th scope="col">틀린 문항</th><th scope="col">리커버리</th></tr></thead><tbody>'
      + ranks + '</tbody></table></div><p class="lab">같은 점수는 같은 등수 · 학생 화면에는 닉네임만 보입니다 · 늦게 낸 학생도 순위에 들어갑니다.</p>' : '<p class="lab">아직 낸 학생이 없습니다. 학생이 답을 내면 바로 채점돼 여기에 뜹니다.</p>') + '</section>'
    + '</div><div class="pc-side">'
    + '<section><h2 class="h2">점수 분포</h2>' + (r.takers ? '<div class="dist x-dist">' + r.bins.map(b => '<div style="height:' + (b ? Math.round(8 + 52 * b / peak) : 2) + 'px" title="' + b + '명"></div>').join('') + '</div>'
      + '<div class="dist-x"><span>0</span><span>' + r.top / 2 + '</span><span>' + r.top + '</span></div><p class="lab">평균 ' + r.average + ' · 최고 ' + Math.max(...scores) + ' · 최저 ' + Math.min(...scores) + '</p>' : '<p class="lab">낸 학생이 생기면 그려집니다.</p>') + '</section>'
    + '<section><h2 class="h2">아직 안 낸 학생' + (r.known ? ' ' + r.missing.length : '') + '</h2>' + (!r.known ? '<p class="lab">명단을 불러오지 못했습니다. 새로고침을 눌러 주세요.</p>'
      : r.missing.length ? r.missing.map(p => '<div class="li h34"><span class="grow is-bad">' + D.person(p) + '</span>' + (p.active ? '' : '<span class="lab">가입 전</span>') + '</div>').join('') : '<p class="lab">모두 냈습니다.</p>') + '</section>'
    + '<section><h2 class="h2">리커버리 출력</h2><p class="x-p">출력 대기 ' + D.num(jobs) + '명</p><p><a class="tb ghost" href="#recovery">리커버리 출력함</a></p></section>'
    + '</div></div></div>';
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
  }
  for (const [, n] of parts) if (!byName.has(n)) throw Error('폴더에 없는 파일 · ' + n);
  const id = await classroom('exam-id'), uid = await D.myId(), out = f.querySelector('output');
  for (const [i, [dest, n]] of parts.entries()) {
    out.textContent = (i + 1) + ' / ' + parts.length + ' 파일 올리는 중';
    const r = await session().storage.from('mm-workbooks').upload(uid + '/' + id + '/' + dest, byName.get(n), {contentType: 'application/pdf', upsert: false});
    if (r.error) throw Error('올리지 못한 파일 · ' + n + ' · 연결을 확인하고 다시 눌러 주세요.');
  }
  await classroom('publish', {id, title, group: audience.name, audienceStaff: audience.staff, solutions: !!pack.solutions,
    items: pack.items.map(q => ({format: q.format, answer: String(q.answer), points: q.points, subject: q.subject, chapter: q.chapter, unit: q.unit, type: q.type, level: q.level, original: q.original, recoverySplit: q.recoverySplit || 1,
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
