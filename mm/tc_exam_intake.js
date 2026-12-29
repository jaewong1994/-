// 세션에서 온 시험(접수 장부): 목록·확인 필요·정답 고치기·자동 대조·반 배정. 세션자동등록/web/exam.js를 A안 클래스로 옮겼다.
// 서버: RPC mm_intake_staff(list·fix-answer·accept·withdraw·unassign), Edge mm-intake(assign·preview). 학생에게 보이는 것은 [배정] 한 곳뿐이다.
import {esc, say} from './school.js';
import {CIRCLE, when, dayShort, ymd, weekStart, intakeStaff, intakeEdge, openAnswers} from './tc_exam_data.js';

const STATUS = {uploading: '올리는 중', passed: '배정 전', needs_check: '확인 필요', assigned: '배정됨', rejected: '올리기 실패', withdrawn: '거둠'};
const FORMAT = {choice: '객관식', short: '단답'};
const NOTE = '배정하면 바로 학생 휴대폰 시험 목록에 뜹니다. 마감 없음 · 첫 제출만 채점 · 빈칸은 오답.';
let st = null;
export const bind = state => { st = state; };

const shown = (it, v = it.answer) => (it.format === 'choice' && /^[1-5]$/.test(String(v)) ? CIRCLE[Number(v) - 1] : String(v));
const num = v => '<span class="' + (/^[-\d\s.:/%p–·]+$/.test(String(v)) ? 'num' : 'x-tn') + '">' + esc(v) + '</span>';
const failing = j => (j.checks || []).filter(c => !c.ok);
const human = t => String(t).replace(/\bpaper\.pdf\b/g, '시험지 PDF').replace(/\bsolutions\.pdf\b/g, '해설 PDF')
  .replace(/\br(\d+)\.pdf\b/g, '$1번 리커버리 PDF').replace(/manifest와/g, '보낸 목록과').replace(/manifest/g, '보낸 목록');
export function prep(list) {
  for (const j of list.intakes) for (const c of j.checks || []) c.detail = (c.detail || []).map(human);
  return list;
}
export function mismatches(j) {   // 해설에서 읽은 정답이 정답표와 다른 문항
  const sa = j.solutionAnswers || {};
  return j.items.filter(it => sa[it.n] != null && String(sa[it.n]) !== String(it.answer))
    .map(it => ({n: it.n, item: it, table: it.answer, sol: String(sa[it.n])}));
}
function onlyMismatch(j) {
  const f = failing(j);
  return f.length === 1 && f[0].key === 'solutions' && mismatches(j).length === f[0].detail.length;
}
export function answerCell(j) {
  const a = (j.checks || []).find(c => c.key === 'answers');
  if (j.status === 'rejected') return '<span class="is-bad">' + esc(failing(j)[0]?.detail?.[0] || '파일 오류') + '</span>';
  if (j.status === 'uploading' || !j.checks?.length) return '<span class="lab">대조 전</span>';
  const mm = mismatches(j);
  if (mm.length) return '<span class="' + (j.overrideNote ? 'lab' : 'is-warn') + '">' + mm.map(m => m.n + '번').join('·') + ' 정답 2개' + (j.overrideNote ? ' · 승인' : '') + '</span>';
  const f = failing(j);
  if (f.length) return '<span class="is-warn">' + esc(f[0].detail?.[0] || f[0].label) + '</span>';
  return '<span class="is-ok">' + esc(a?.value || '') + '</span>';
}
export function statusCell(j) {
  if (j.status === 'assigned') {
    const ex = j.exams, first = ex[0];
    return esc(first.group) + (ex.length > 1 ? ' 외 ' + (ex.length - 1) : '') + ' · ' + dayShort(ymd(new Date(first.stamp)));
  }
  if (j.status === 'uploading' && j.stalled) return '<b class="is-warn">올리기 멈춤</b>';
  const cls = {needs_check: 'is-warn', rejected: 'is-bad', withdrawn: 'lab'}[j.status] || '';
  return '<b class="' + cls + '">' + esc(STATUS[j.status]) + (j.id === st.sel && j.status === 'passed' ? ' · 보는 중' : '') + '</b>';
}
function pages(j) {
  const ps = j.items.map(it => it.oreumPage).filter(p => p != null);
  if (!ps.length) return '';
  const lo = Math.min(...ps), hi = Math.max(...ps);
  return '오름 p.' + (lo === hi ? lo : lo + '–' + hi);
}
function groupsFor(j) {
  const by = new Map();
  for (const g of st.list.groups) {
    const x = by.get(g.group) || {name: g.group, students: 0, staff: new Set()};
    x.students += g.students; x.staff.add(g.staff); by.set(g.group, x);
  }
  for (const e of j?.exams || []) if (!by.has(e.group)) by.set(e.group, {name: e.group, students: e.students, staff: new Set()});
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}
export function initChecked(j) {
  const free = new Set(groupsFor(j).filter(g => g.staff.size === 1).map(g => g.name));
  const done = new Set(j.exams.map(e => e.group));
  st.checked = new Set(j.exams.length ? [] : (j.suggested || []).filter(g => free.has(g) && !done.has(g)));
}

/* ───────── 그리기 ───────── */
export function listRows() {
  return st.list.intakes.map(j => '<tr data-do="pick:' + j.id + '"' + (j.id === st.sel ? ' class="sel" aria-current="true"' : j.status === 'withdrawn' ? ' class="x-gone"' : '') + '>'
    + '<td><button type="button" class="x-pick" data-do="pick:' + j.id + '">' + esc(j.title) + '</button>'
    + '<div class="lab">' + (j.mine === false ? '<span class="x-who">' + esc(j.ownerName) + '</span> · ' : '')
    + esc(j.kind) + ' · ' + j.items.length + '문항' + (j.revision > 1 ? ' · ' + j.revision + '판' : '') + '</div></td>'
    + '<td>' + answerCell(j) + '</td><td>' + num(when(j.createdAt)) + '</td><td>' + statusCell(j) + '</td></tr>').join('');
}
// 이번 주 반별 시험 — (담당 강사, 반 이름)으로 묶는다. 다른 강사의 반이 섞이면(원장 화면) 강사별로 나눈다.
export function weekTable() {
  const from = weekStart(), by = new Map();
  for (const j of st.list.intakes) for (const e of j.exams) {
    if (Date.parse(e.stamp) < from) continue;
    const key = (e.staff || '') + '|' + e.group;
    const x = by.get(key) || {group: e.group, staff: e.staff, name: e.staffName || '강사', mine: e.staffMine !== false, n: 0, sub: 0, stu: 0, sum: 0, rec: 0};
    x.n += 1; x.sub += Number(e.submitted); x.stu += Number(e.students); x.rec += Number(e.recovery || 0);
    x.sum += Number(e.average || 0) * Number(e.submitted); by.set(key, x);
  }
  const rows = [...by.values()];
  if (!rows.length) return '';
  const split = rows.some(x => !x.mine);
  const cells = x => '<td>' + num(x.n) + '</td><td>' + num(x.stu ? Math.min(100, Math.round(100 * x.sub / x.stu)) + '%' : '–')
    + '</td><td>' + num(x.sub ? Math.round(x.sum / x.sub) : '–') + '</td><td>' + num(x.rec) + '</td>';
  const head = '<thead><tr>' + (split ? '<th scope="col">강사</th>' : '') + '<th scope="col">반</th><th scope="col">시험</th><th scope="col">제출률</th><th scope="col">평균</th><th scope="col">리커버리</th></tr></thead>';
  if (!split) return head + '<tbody>' + rows.sort((a, b) => a.group.localeCompare(b.group, 'ko')).map(x => '<tr><th scope="row">' + esc(x.group) + '</th>' + cells(x) + '</tr>').join('') + '</tbody>';
  rows.sort((a, b) => (b.mine - a.mine) || a.name.localeCompare(b.name, 'ko') || String(a.staff).localeCompare(String(b.staff)) || a.group.localeCompare(b.group, 'ko'));
  const blocks = [];
  for (const x of rows) { if (!blocks.length || blocks.at(-1)[0].staff !== x.staff) blocks.push([]); blocks.at(-1).push(x); }
  return head + blocks.map(b => '<tbody class="x-grp">' + b.map((x, i) => '<tr>' + (i ? '' : '<th scope="rowgroup" rowspan="' + b.length + '" class="x-who">' + esc(x.name) + '</th>')
    + '<td><b>' + esc(x.group) + '</b></td>' + cells(x) + '</tr>').join('') + '</tbody>').join('');
}
function askForm(j) {
  const a = st.ask;
  if (a.kind === 'withdraw') {
    const mm = mismatches(j);
    const def = mm.length ? mm.map(m => m.n + '번 정답 확인(정답표 ' + shown(m.item, m.table) + ', 해설 ' + shown(m.item, m.sol) + ')').join(', ')
      : failing(j).map(c => c.detail?.[0] || c.label).slice(0, 2).join(', ');
    return '<form class="x-ask" data-form="withdraw:' + j.id + '"><label class="lab">세션에 전할 내용<textarea class="memo" name="text" maxlength="200" rows="2" required>' + esc(def.slice(0, 200)) + '</textarea></label>'
      + '<p class="lab">거두면 이 묶음은 배정할 수 없습니다. 세션이 고쳐 다시 보내면 새 판으로 들어옵니다.</p>'
      + '<div class="x-acts"><button class="tb">거두고 다시 요청</button><button type="button" class="tb ghost" data-do="ask:">취소</button></div></form>';
  }
  if (a.kind === 'accept') {
    return '<form class="x-ask" data-form="accept:' + j.id + '"><label class="lab">그대로 두는 이유<textarea class="memo" name="text" maxlength="200" rows="2" required></textarea></label>'
      + '<div class="x-acts"><button class="tb">승인하고 배정 전으로</button><button type="button" class="tb ghost" data-do="ask:">취소</button></div></form>';
  }
  if (a.kind === 'unassign') {
    const e = j.exams.find(x => x.exam === a.exam);
    return '<form class="x-ask" data-form="unassign:' + a.exam + '"><p>' + esc(e?.group || '') + ' 배정을 취소하면 학생 시험 목록에서 바로 사라집니다.</p>'
      + '<div class="x-acts"><button class="tb">배정 취소</button><button type="button" class="tb ghost" data-do="ask:">그대로 두기</button></div></form>';
  }
  return '';
}
export function pendingBlocks() {
  return st.list.intakes.filter(j => j.status === 'needs_check' && j.id !== st.sel).map(j => {   // 고른 시험은 오른쪽에서 처리
    const mm = mismatches(j), quick = onlyMismatch(j);
    const lead = quick && mm.length === 1
      ? '정답표는 <b>' + esc(shown(mm[0].item, mm[0].table)) + '</b>, 해설은 <b>' + esc(shown(mm[0].item, mm[0].sol)) + '</b>입니다.'
      : esc(failing(j).map(c => c.detail?.[0] || c.label).slice(0, 2).join(' · '));
    const acts = quick
      ? mm.map(m => '<button class="tb" data-do="fix:' + j.id + ':' + m.n + ':' + esc(m.sol) + '">' + (mm.length > 1 ? m.n + '번 ' : '') + esc(shown(m.item, m.sol)) + '로 고치고 대조</button>').join('')
        + '<button class="tb ghost" data-do="keep:' + j.id + '">' + (mm.length === 1 ? esc(shown(mm[0].item, mm[0].table)) + '로 두기' : '정답표대로 두기') + '</button>'
        + '<button class="tb ghost" data-do="ask:withdraw:' + j.id + '">세션에 다시 요청</button>'
      : '<button class="tb ghost" data-do="pick:' + j.id + '">열어서 보기</button>';
    return '<section><h2 class="h2 is-warn">확인 필요 · ' + esc(j.title) + (quick && mm.length === 1 ? ' ' + mm[0].n + '번' : '')
      + (j.mine === false ? ' <span class="x-who">' + esc(j.ownerName) + '</span>' : '') + '</h2>'
      + '<p class="x-p">' + lead + '</p><div class="x-acts">' + acts + '</div>' + (st.ask?.id === j.id && j.id !== st.sel ? askForm(j) : '') + '</section>';
  }).join('');
}
function stateBlock(j) {
  const f = failing(j);
  if (j.status === 'needs_check') {
    const mm = mismatches(j);
    return '<section><h2 class="h2 is-warn">확인 필요</h2><ul class="x-ul">'
      + f.map(c => '<li><b>' + esc(c.label) + '</b> · ' + esc((c.detail || []).join(', ') || c.value) + '</li>').join('') + '</ul>'
      + '<div class="x-acts">' + mm.map(m => '<button class="tb" data-do="fix:' + j.id + ':' + m.n + ':' + esc(m.sol) + '">' + m.n + '번을 ' + esc(shown(m.item, m.sol)) + '로 고치고 대조</button>').join('')
      + '<button class="tb ghost" data-do="ask:accept:' + j.id + '">그대로 두고 승인</button><button class="tb ghost" data-do="ask:withdraw:' + j.id + '">세션에 다시 요청</button></div>'
      + (st.ask?.id === j.id ? askForm(j) : '') + '</section>';
  }
  if (j.status === 'rejected') return '<section><h2 class="h2 is-bad">올리기 실패</h2><ul class="x-ul">' + f.flatMap(c => c.detail || []).map(d => '<li>' + esc(d) + '</li>').join('')
    + '</ul><p class="lab">배정할 수 없습니다. 세션에서 고쳐 같은 이름으로 다시 보내면 새 판으로 들어옵니다.</p></section>';
  if (j.status === 'withdrawn') return '<section><h2 class="h2">거둠</h2><p class="x-p">' + esc(j.overrideNote || '') + '</p><p class="lab">세션이 고쳐 다시 보내면 새 판으로 들어옵니다.</p></section>';
  if (j.status === 'uploading') return '<section><h2 class="h2' + (j.stalled ? ' is-warn">올리기 멈춤' : '">올리는 중') + '</h2><p class="lab">'
    + (j.stalled ? '하루 넘게 파일이 다 오지 않았습니다. 세션에서 같은 보내기 명령을 다시 실행하면 이어서 올립니다.' : '파일이 다 오면 서버가 대조합니다.') + '</p></section>';
  return '';
}
function itemRows(j) {
  const edit = ['needs_check', 'passed'].includes(j.status), sa = j.solutionAnswers || {};
  const rows = j.items.map(it => {
    const diff = sa[it.n] != null && String(sa[it.n]) !== String(it.answer);
    let a;
    if (edit && st.edit === it.n) {
      a = '<form class="x-fix" data-form="answer:' + j.id + ':' + it.n + '"><input class="field" name="text" value="' + esc(it.answer) + '" inputmode="numeric" maxlength="6" aria-label="' + it.n + '번 정답" required>'
        + '<button class="tb">고치고 대조</button><button type="button" class="tb ghost" data-do="edit:">취소</button></form>';
    } else if (edit) {
      a = '<button type="button" class="x-ans" data-do="edit:' + it.n + '" aria-label="' + it.n + '번 정답 ' + esc(shown(it)) + ', 고치기" title="정답 고치기"><b>' + esc(shown(it)) + '</b> <small>고치기</small></button>';
    } else a = '<b>' + esc(shown(it)) + '</b>';
    return '<tr' + (diff ? ' class="x-diff"' : '') + '><td>' + num(it.n) + '</td><td>' + FORMAT[it.format] + '</td><td>' + a
      + (diff ? ' <span class="is-warn lab">해설 ' + esc(shown(it, sa[it.n])) + '</span>' : '') + '</td><td>' + num(it.points) + '</td><td>' + esc(it.unit || '')
      + '</td><td>' + (it.oreumPage != null ? num('p.' + it.oreumPage) : '') + '</td></tr>';
  }).join('');
  const sum = j.items.reduce((s, it) => s + it.points, 0);
  return rows + '<tr><th scope="row">합</th><td></td><td></td><td><b class="num' + (sum === j.total ? '' : ' is-warn') + '">' + sum + '</b></td><td class="lab">'
    + (sum === j.total ? '' : '기준 ' + j.total + '점') + '</td><td></td></tr>';
}
function checkRows(j) {
  if (!j.checks?.length) return '<tr><td colspan="3" class="lab">아직 대조 전입니다.</td></tr>';
  return j.checks.map(c => '<tr><td>' + esc(c.label) + (c.ok || !c.detail?.length ? '' : '<div class="lab">' + esc(c.detail.join(', ')) + '</div>')
    + '</td><td>' + num(c.value) + '</td><td>' + (c.ok ? '<span class="is-ok">맞음</span>' : '<span class="' + (c.key === 'files' ? 'is-bad' : 'is-warn') + '">다름</span>') + '</td></tr>').join('');
}
const assignLabel = picked => picked.length === 0 ? '반을 고르세요' : picked.length === 1 ? picked[0] + '에 배정' : picked.length + '개 반에 배정';
function assignBlock(j) {
  const groups = groupsFor(j), done = new Map(j.exams.map(e => [e.group, e]));
  const can = ['passed', 'assigned'].includes(j.status);
  const rows = groups.map(g => {
    const e = done.get(g.name), two = g.staff.size > 1;
    if (e) {
      return '<label class="chk-row x-done"><input type="checkbox" checked disabled><span class="x-grow">' + esc(g.name) + '</span><span class="lab">배정됨 · 제출 '
        + num(e.submitted + '/' + e.students) + (e.average != null ? ' · 평균 ' + num(Math.round(e.average)) : '') + '</span>'
        + (Number(e.submitted) === 0 ? '<button type="button" class="x-link" data-do="ask:unassign:' + j.id + ':' + e.exam + '">배정 취소</button>' : '')
        + '<a class="x-link" href="#exam/' + esc(e.exam) + '">결과·자료</a></label>';
    }
    return '<label class="chk-row' + (two ? ' x-off' : '') + '"><input type="checkbox" name="g" value="' + esc(g.name) + '"' + (st.checked.has(g.name) ? ' checked' : '')
      + (!can || two ? ' disabled' : '') + '><span class="x-grow">' + esc(g.name) + '</span><span class="lab">' + (two ? '담당 강사 ' + g.staff.size + '명 · 담당 강사가 배정' : num(g.students + '명')) + '</span></label>';
  }).join('');
  const picked = [...st.checked].filter(g => !done.has(g));
  let foot = '';
  if (j.status === 'needs_check') foot = '<p class="lab is-warn">확인 필요를 먼저 처리하면 배정할 수 있습니다.</p>';
  else if (!can) foot = '<p class="lab">' + esc(STATUS[j.status]) + ' 상태라 배정할 수 없습니다.</p>';
  let confirm = '';
  if (st.confirm?.id === j.id) {
    const lines = st.confirm.plan.filter(p => p.overlap?.length), n = lines.reduce((s, p) => s + p.overlap.length, 0);
    confirm = '<div class="x-over"><p class="is-warn"><b>최근 2주 안에 이 반에 나간 문항이 있습니다.</b></p><ul class="x-ul">'
      + lines.map(p => '<li>' + esc(p.group) + ' · ' + esc(p.overlap.join(', ')) + '</li>').join('') + '</ul>'
      + '<div class="x-acts"><button class="tb" data-do="assign:yes">겹친 문항 ' + n + '개 — 그래도 배정</button><button class="tb ghost" data-do="assign:no">취소</button></div></div>';
  }
  return '<section><h2 class="h2">반 배정</h2>' + (groups.length ? '<div>' + rows + '</div>' : '<p class="lab">맡은 반이 없습니다. 학생 화면에서 명단에 반을 넣으세요.</p>')
    + (st.ask?.kind === 'unassign' && st.ask.id === j.id ? askForm(j) : '')
    + '<p class="lab x-note">' + NOTE + '</p>' + confirm
    + (can && !confirm ? '<button class="tb h40 full" data-do="assign:go"' + (picked.length ? '' : ' disabled') + '>' + esc(assignLabel(picked)) + '</button>' : '') + foot + '</section>';
}
export function detail() {
  const j = st.list.intakes.find(x => x.id === st.sel);
  if (!j) return '';
  const meta = [j.kind, pages(j), j.items.length + '문항', j.total + '점', '세션에서 ' + when(j.createdAt), j.mine === false ? '올린 강사 ' + j.ownerName : '', j.revision > 1 ? j.revision + '판' : ''].filter(Boolean).join(' · ');
  const pdf = j.status === 'uploading' || j.status === 'rejected' ? '' : '<button class="tb ghost" data-do="pdf:paper.pdf">시험지 PDF</button><button class="tb ghost" data-do="quick">빠른정답 PDF</button><button class="tb ghost" data-do="pdf:solutions.pdf">해설 PDF</button>';
  const again = ['passed', 'uploading'].includes(j.status) ? '<button class="tb ghost" data-do="ask:withdraw:' + j.id + '">세션에 다시 요청</button>' : '';
  const notes = [];
  if (j.overrideNote && j.status !== 'withdrawn') notes.push('승인 사유 · ' + esc(j.overrideNote));
  for (const e of j.edits || []) notes.push('정답 고침 · ' + e.n + '번 ' + esc(shown(j.items[e.n - 1] || {}, e.from)) + ' → ' + esc(shown(j.items[e.n - 1] || {}, e.to)) + ' (' + esc(when(e.at)) + ')');
  return '<div><div class="d-title">' + esc(j.title) + '</div><div class="d-sub">' + esc(meta) + '</div>' + (pdf || again ? '<div class="x-acts">' + pdf + again + '</div>' : '') + '</div>'
    + stateBlock(j) + (st.ask?.kind === 'withdraw' && st.ask.id === j.id && j.status !== 'needs_check' ? '<section>' + askForm(j) + '</section>' : '') + (notes.length ? '<p class="lab">' + notes.join('<br>') + '</p>' : '')
    + '<section><h2 class="h2">정답과 배점</h2><div class="wrap"><table class="t"><thead><tr><th scope="col">번호</th><th scope="col">형식</th><th scope="col">정답</th><th scope="col">배점</th><th scope="col">단원</th><th scope="col">오름 쪽</th></tr></thead><tbody>'
    + itemRows(j) + '</tbody></table></div></section>'
    + '<section><h2 class="h2">서버 자동 대조</h2><table class="t"><thead><tr><th scope="col">항목</th><th scope="col">값</th><th scope="col">결과</th></tr></thead><tbody>' + checkRows(j) + '</tbody></table></section>'
    + assignBlock(j);
}

/* ───────── 동작 (redraw = 화면 다시 그리기, reload = 서버에서 다시 받아 그리기) ───────── */
function normalize(it, v) {
  v = String(v).trim();
  const c = CIRCLE.indexOf(v);
  if (c >= 0) v = String(c + 1);
  if (it.format === 'choice' && !/^[1-5]$/.test(v)) throw Error('객관식 정답은 1–5 중 하나입니다.');
  if (it.format === 'short' && !/^-?\d{1,6}$/.test(v)) throw Error('단답 정답은 정수 하나입니다.');
  return v;
}
async function fix(io, id, n, answer) {
  const j = st.list.intakes.find(x => x.id === id), it = j.items[n - 1], v = normalize(it, answer);
  const r = await intakeStaff('fix-answer', {intake: id, n, answer: v});
  st.edit = null; st.ask = null;
  if (st.sel !== id) { st.sel = id; st.checked = null; }
  say(n + '번 정답을 ' + shown(it, v) + '로 고쳤습니다. ' + (r.status === 'passed' ? '대조 통과 · 배정 전' : '아직 확인할 것이 있습니다.'));
  await io.reload();
}
async function assign(io, confirmOverlap) {
  const j = st.list.intakes.find(x => x.id === st.sel), done = new Set(j.exams.map(e => e.group));
  const groups = [...st.checked].filter(g => !done.has(g));
  if (!groups.length) throw Error('배정할 반을 고르세요.');
  const r = await intakeEdge({op: 'assign', intake: j.id, groups, confirmOverlap});
  if (r.needConfirm) { st.confirm = {id: j.id, plan: r.plan.plan}; io.redraw(); return; }
  st.confirm = null;
  const names = (r.assigned || []).map(a => a.group);
  say(names.length ? names.join(', ') + '에 배정했습니다. 학생 시험 목록에 보입니다.' : '이미 배정된 반입니다.');
  st.checked = new Set();
  await io.reload();
}
async function preview(id, file) {
  const w = window.open('', '_blank');
  try {
    const r = await intakeEdge({op: 'preview', intake: id, file}), url = r.urls?.[file];
    if (!url) throw Error('파일을 열 수 없습니다. 새로고침 뒤 다시 눌러 주세요.');
    if (w) w.location.href = url; else location.href = url;
  } catch (e) { w?.close(); throw e; }
}
export const actions = {
  edit: (io, n) => { st.edit = n ? Number(n) : null; io.redraw(); },
  fix: (io, id, n, v) => fix(io, id, Number(n), v),
  keep: async (io, id) => {
    const j = st.list.intakes.find(x => x.id === id);
    const note = mismatches(j).map(m => m.n + '번 정답표 ' + shown(m.item, m.table) + ' 유지(해설 표기 ' + shown(m.item, m.sol) + ')').join(', ');
    await intakeStaff('accept', {intake: id, note: note.slice(0, 200)});
    say('정답표대로 두고 승인했습니다.');
    st.sel = id; st.checked = null;
    await io.reload();
  },
  ask: (io, kind, id, exam) => { st.ask = kind ? {kind, id, exam} : null; io.redraw(); },
  pdf: (io, file) => preview(st.sel, file),
  quick: () => { const j = st.list.intakes.find(x => x.id === st.sel); return openAnswers(j.title, j.items.map((q, i) => ({n: i + 1, format: q.format, answer: q.answer}))); },
  assign: (io, how) => { if (how === 'no') { st.confirm = null; io.redraw(); return; } return assign(io, how === 'yes'); },
};
export const submits = {
  answer: (io, id, n, text) => fix(io, id, Number(n), text),
  accept: async (io, id, text) => { await intakeStaff('accept', {intake: id, note: text.trim()}); st.ask = null; say('승인했습니다. 이제 배정할 수 있습니다.'); st.checked = null; await io.reload(); },
  withdraw: async (io, id, text) => { await intakeStaff('withdraw', {intake: id, reason: text.trim()}); st.ask = null; say('거뒀습니다. 세션에 다시 요청하세요.'); await io.reload(); },
  unassign: async (io, exam) => { await intakeStaff('unassign', {exam}); st.ask = null; st.checked = null; say('배정을 취소했습니다. 학생 목록에서 사라졌습니다.'); await io.reload(); },
};
export function onCheck(root, target) {   // 반 체크 → 배정 단추 글
  if (target.name !== 'g' || !st?.checked) return;
  if (target.checked) st.checked.add(target.value); else st.checked.delete(target.value);
  const btn = root.querySelector('[data-do="assign:go"]'), j = st.list.intakes.find(x => x.id === st.sel), done = new Set(j.exams.map(x => x.group));
  const picked = [...st.checked].filter(g => !done.has(g));
  if (btn) { btn.disabled = !picked.length; btn.textContent = assignLabel(picked); }
}
