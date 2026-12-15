// 강사 A안 · 상담(#counsel, #counsel/<학생 id>): 읽기 전용. 운영에 mm_counseling이 없어 기록 저장은 두지 않는다.
// 강사가 지금 읽을 수 있는 것만 모은다: Edge roster(학생) · mm_classroom staff-exams · mm_followup report(점수·오답 번호) · mm_notebook assets(문항 유형).
// 등수는 서버가 강사에게 주지 않아 학생 화면과 같은 식(1 + 나보다 점수 높은 사람 수)으로 센다.
import {esc, events, api, rpc, classroom} from './school.js';

const uniq = a => [...new Set(a)].sort((x, y) => x.localeCompare(y, 'ko'));
const MAX_EXAMS = 30;
let cache = null;   // {at, students, exams:[{id,title,group,count,students}]} — 학생을 바꿔 볼 때 다시 받지 않는다(2분)

async function loadAll() {
  if (cache && Date.now() - cache.at < 120000) return cache;
  const [ro, exams] = await Promise.all([api('roster'), classroom('staff-exams')]);
  const list = (exams || []).slice(0, MAX_EXAMS), out = [];
  for (let i = 0; i < list.length; i += 6) {
    const part = await Promise.all(list.slice(i, i + 6).map(x => rpc('mm_followup', 'report', {exam: x.id}).then(r => ({...x, students: r.students || []})).catch(() => ({...x, students: null}))));
    out.push(...part);
  }
  cache = {at: Date.now(), students: ro.students || [], exams: out, more: (exams || []).length - list.length, kinds: new Map()};
  return cache;
}
// 보고서 줄에는 학생 id가 없다. 닉네임(학원 안에서 하나뿐)으로 찾고, 닉네임이 없으면 이름으로 찾는다.
const rowOf = (x, p) => (x.students || []).find(s => p.nickname ? s.nickname === p.nickname : s.name === p.name && !s.nickname);

export async function render(view, page, ctx) {
  const {alive, lay} = ctx, pc = lay === 'pc';
  const D = await loadAll(); if (!alive()) return;
  const S = {sel: page.split('/')[1] || null, tab: 'all', q: ''};
  const classes = uniq(D.students.flatMap(p => p.groups));
  const person = id => D.students.find(p => p.id === id);
  if (S.sel && !person(S.sel)) S.sel = null;

  view.innerHTML = '<div class="p2 ' + (pc ? 'lay-pc' : 'lay-phone') + '"><div class="p2-head"><h1>상담</h1><span class="sum">학생 <b>' + D.students.length + '</b>명 · 시험 <b>' + D.exams.length + '</b>개 기록 · 읽기 전용</span></div>'
    + '<div class="p2-cols"><div class="p2-left"><section class="p2-sec"><div class="p2-bar"><nav class="tabs p2-tabs" id="p2-tabs"></nav>'
    + '<input class="find" id="p2-find" type="search" placeholder="이름·닉네임 찾기" aria-label="학생 찾기"></div><div id="p2-list"></div></section></div>'
    + '<div class="p2-right" id="p2-side"></div></div></div>';

  function summary(p) {   // 가장 최근 시험 점수·평균·낸 시험 수
    const rows = D.exams.map(x => rowOf(x, p)).filter(Boolean);
    return {n: rows.length, last: D.exams.map(x => rowOf(x, p))[0], avg: rows.length ? Math.round(rows.reduce((a, r) => a + r.score, 0) / rows.length) : null};
  }
  function drawList() {
    const w = S.q.trim().toLocaleLowerCase();
    const rows = D.students.filter(p => (S.tab === 'all' || p.groups.includes(S.tab.slice(2))) && (!w || p.name.toLocaleLowerCase().includes(w) || (p.nickname || '').toLocaleLowerCase().includes(w)));
    view.querySelector('#p2-tabs').innerHTML = [['all', '전체', D.students.length], ...classes.map(c => ['c:' + c, c, D.students.filter(p => p.groups.includes(c)).length])]
      .map(([k, l, n]) => '<button type="button" data-do="tab:' + esc(k) + '"' + (k === S.tab ? ' class="on" aria-current="true"' : '') + '>' + esc(l) + ' <span class="num">' + n + '</span></button>').join('');
    view.querySelector('#p2-list').innerHTML = rows.length
      ? '<div class="wrap"><table class="t p2-t"><thead><tr><th>학생</th><th>반</th><th>최근 시험</th><th>평균</th><th>낸 시험</th></tr></thead><tbody>' + rows.map(p => {
        const s = summary(p);
        return '<tr' + (S.sel === p.id ? ' class="sel"' : '') + '><td><a class="p2-name" href="#counsel/' + esc(p.id) + '"><b>' + esc(p.name) + '</b>' + (p.nickname ? ' <span class="lab">' + esc(p.nickname) + '</span>' : '') + '</a></td><td>' + p.groups.map(esc).join(' · ') + '</td>'
          + '<td class="num">' + (s.last ? s.last.score : D.exams.length ? '<span class="is-bad">안 냄</span>' : '—') + '</td><td class="num">' + (s.avg ?? '—') + '</td><td class="num">' + s.n + ' / ' + D.exams.length + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="lab p2-foot">실명은 강사 화면에만 보입니다. 평균은 아래 시험 기록에 있는 시험만 셉니다.</p>'
      : '<p class="p2-empty">' + (D.students.length ? '찾는 학생이 없습니다. 찾기 칸을 지우거나 다른 반을 누르세요.' : '아직 학생이 없습니다. 학생 화면에서 먼저 추가하세요.') + '</p>';
  }
  async function kindsOf(examId) {   // 문항 번호 → 유형. 못 읽으면 null
    if (!D.kinds.has(examId)) D.kinds.set(examId, rpc('mm_notebook', 'assets', {exam: examId}).then(r => new Map((r.items || []).map(i => [i.n, i.kind || '유형 없음']))).catch(() => null));
    return D.kinds.get(examId);
  }
  async function drawSide() {
    const side = view.querySelector('#p2-side'), p = person(S.sel);
    if (!p) { side.innerHTML = '<p class="p2-empty">왼쪽에서 학생을 누르면 시험 점수·등수·틀린 문항 유형이 나옵니다.</p>' + later(); return; }
    const taken = D.exams.map(x => ({x, r: rowOf(x, p)}));
    const s = summary(p), wrongs = taken.reduce((a, t) => a + (t.r ? t.r.wrong.length : 0), 0), fixed = taken.reduce((a, t) => a + (t.r ? t.r.corrected.length : 0), 0);
    const rank = t => { const hi = t.x.students.filter(o => o.score > t.r.score).length + 1, tie = t.x.students.filter(o => o.score === t.r.score).length > 1; return (tie ? '공동 ' : '') + hi + ' / ' + t.x.students.length; };
    let h = (pc ? '' : '<a class="back p2-back" href="#counsel">‹ 상담</a>') + '<div><div class="d-title">' + esc(p.name) + (p.nickname ? ' <small>' + esc(p.nickname) + '</small>' : '') + '</div><div class="d-sub">' + p.groups.map(esc).join(' · ') + ' · ' + (p.active ? '가입함' : '아직 가입 안 함') + '</div></div>';
    h += '<div class="d-sum">낸 시험 <b class="num">' + s.n + '</b> / <span class="num">' + D.exams.length + '</span> · 평균 <b class="num">' + (s.avg ?? '—') + '</b> · 틀린 문항 <b class="num">' + wrongs + '</b> · 고침 <b class="num">' + fixed + '</b></div>';
    h += '<section><h2 class="h2">시험</h2>' + (taken.length ? '<div class="wrap"><table class="t p2-t"><thead><tr><th>시험</th><th>점수</th><th>등수</th><th>틀린 문항</th><th>고침</th><th>리커버리</th></tr></thead><tbody>'
      + taken.map(t => '<tr><td><b>' + esc(t.x.title) + '</b> <span class="lab">' + esc(t.x.group) + '</span></td>' + (t.r
        ? '<td class="num">' + t.r.score + '</td><td class="num">' + rank(t) + '</td><td class="num">' + (t.r.wrong.length ? t.r.wrong.join('·') : '—') + '</td><td class="num">' + (t.r.corrected.length ? t.r.corrected.join('·') : '—') + '</td><td>' + (t.r.wrong.length ? (t.r.printed ? '출력함' : '출력 전') : '없음') + '</td>'
        : t.x.students === null ? '<td colspan="5" class="lab">기록을 읽지 못했습니다</td>' : '<td colspan="5" class="' + (p.groups.includes(t.x.group) ? 'is-bad' : 'lab') + '">' + (p.groups.includes(t.x.group) ? '아직 안 냄' : '대상 아님') + '</td>') + '</tr>').join('')
      + '</tbody></table></div>' + (D.more > 0 ? '<p class="lab p2-foot">최근 ' + MAX_EXAMS + '개만 보입니다.</p>' : '') : '<p class="p2-empty">등록한 시험이 없습니다. 시험을 배정하면 이 자리에 기록이 쌓입니다.</p>') + '</section>';
    h += '<section><h2 class="h2">틀린 문항 유형</h2><div id="p2-kinds"><p class="lab">불러오는 중…</p></div></section>' + later();
    side.innerHTML = h;
    // 유형 집계: 틀린 문항이 있는 시험만 문항 자료를 읽는다.
    const withWrong = taken.filter(t => t.r?.wrong.length), tally = new Map(); let failed = 0;
    for (const t of withWrong) {
      const k = await kindsOf(t.x.id); if (!alive() || S.sel !== p.id) return;
      if (!k) { failed++; continue; }
      for (const n of t.r.wrong) { const name = k.get(n) || '유형 없음'; tally.set(name, [...(tally.get(name) || []), t.x.title + ' ' + n + '번']); }
    }
    const box = view.querySelector('#p2-kinds'); if (!box) return;
    const rows = [...tally].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'ko'));
    box.innerHTML = rows.length ? rows.map(([k, list]) => '<div class="p2-kv"><span class="p2-v"><b>' + esc(k) + '</b> <span class="lab">' + esc(list.slice(0, 4).join(', ')) + (list.length > 4 ? ' 외 ' + (list.length - 4) : '') + '</span></span><span class="num">' + list.length + '</span></div>').join('')
      + (failed ? '<p class="lab p2-foot">시험 ' + failed + '개는 문항 유형을 읽지 못해 뺐습니다.</p>' : '')
      : '<p class="lab">' + (failed ? '문항 유형을 읽지 못했습니다. 다음 배포에서 열립니다.' : withWrong.length ? '유형이 적힌 문항이 없습니다.' : '틀린 문항이 없습니다.') + '</p>';
  }
  const later = () => '<section><h2 class="h2">다음 배포</h2><p class="lab p2-later">상담 기록 쓰기·목표·전국 시험 성적, 주간 순공, 길눈 스크랩은 강사가 읽는 통로가 아직 없습니다. 다음 배포에서 엽니다.</p></section>';

  events(view, {tab: k => { S.tab = k; drawList(); }});
  view.querySelector('#p2-find').oninput = e => { S.q = e.target.value; drawList(); };
  drawList();
  if (!pc && S.sel) view.querySelector('.p2-left').hidden = true;
  await drawSide();
}
