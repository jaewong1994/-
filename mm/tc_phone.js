// 강사 휴대폰·태블릿. #home = 제출, #rates[/시험[/문항]] = 문항별 정답률·틀린 학생·순위, #study = 순공.
// 태블릿은 제출(왼쪽)과 정답률(오른쪽)을 나란히 둔다. 출제·배정·보고서는 PC에서 한다.
import {esc, say} from './school.js';
import * as D from './tc_exam_data.js';

let timer = null, st = {sel: null, open: null};
export function leave() { clearInterval(timer); timer = null; }

export async function render(view, page, ctx) {
  leave();
  const [sec, a, b] = page.split('/');
  if (sec === 'study') return study(view, ctx);
  if (a) { st.sel = a; st.open = b ? Number(b) : null; }
  await show(view, sec, ctx);
  timer = setInterval(() => { if (!ctx.alive()) return leave(); if (!document.hidden && st.open == null) show(view, sec, ctx).catch(() => {}); }, 30000);
}

async function show(view, sec, ctx) {
  const base = await D.loadBase();
  const latest = D.latestByClass(base.exams).slice(0, 10);
  const want = st.sel && !latest.some(x => x.id === st.sel) ? base.exams.find(x => x.id === st.sel) : null;
  const results = (await Promise.all([...latest, ...(want ? [want] : [])].map(x => D.loadResult(x, base).catch(() => null)))).filter(Boolean);
  if (!ctx.alive()) return;
  const board = results.slice(0, latest.length), cur = results.find(r => r.id === st.sel) || board.find(r => r.takers) || board[0] || null;
  if (cur) st.sel = cur.id;
  const data = {base, board, cur, recent: base.exams.slice(0, 30)};
  if (ctx.lay === 'tablet') view.innerHTML = '<div class="panes x-ph x-tab"><section class="pane">' + submitHtml(data, true) + '</section><i class="pane-div"></i><section class="pane">' + ratesHtml(data, true) + '</section></div>';
  else view.innerHTML = '<div class="x-ph">' + (sec === 'rates' ? ratesHtml(data, false) : submitHtml(data, false)) + '</div>';
  view.onclick = async e => {
    const b = e.target.closest('[data-do]'); if (!b || b.disabled) return;
    const [op, ...rest] = b.dataset.do.split(':'), arg = rest.join(':');
    try {
      if (op === 'copy') { const r = results.find(x => x.id === arg), text = r.missing.map(D.personText).join(', '); await navigator.clipboard.writeText(r.title + ' 아직 안 낸 학생: ' + text); say('안 낸 ' + r.missing.length + '명 이름을 복사했습니다. 반 단체방에 붙여 넣으세요.'); }
      else if (op === 'pick') { st.sel = arg; st.open = null; if (ctx.lay === 'tablet') view.querySelectorAll('.pane')[1].innerHTML = ratesHtml({...data, cur: results.find(x => x.id === arg)}, true), mark(view); else location.hash = 'rates/' + arg; }
      else if (op === 'item') { st.open = st.open === Number(arg) ? null : Number(arg); const box = ctx.lay === 'tablet' ? view.querySelectorAll('.pane')[1] : view.querySelector('.x-ph'); box.innerHTML = ratesHtml({...data, cur: results.find(x => x.id === st.sel)}, ctx.lay === 'tablet'); }
      else if (op === 'open') await D.openFile(arg);
    } catch (err) { say(err.message); }
  };
  view.onchange = e => { if (e.target.name === 'exam') { st.sel = e.target.value; st.open = null; if (ctx.lay === 'tablet') show(view, sec, ctx).catch(err => say(err.message)); else location.hash = 'rates/' + st.sel; } };
  mark(view);
}
function mark(view) { for (const el of view.querySelectorAll('[data-exam]')) el.classList.toggle('x-on', el.dataset.exam === st.sel); }

function clock() {
  const [, m, d] = D.today().split('-').map(Number);
  return m + '월 ' + d + '일 · ' + D.hm(new Date());
}
function submitHtml({base, board}, tablet) {
  const missing = board.reduce((n, r) => n + r.missing.length, 0), waiting = (base.roster.requests || []).length, split = board.some(r => !r.mine);
  const blocks = board.map(r => {
    const total = r.takers + r.missing.length, who = split && !r.mine ? ' · ' + esc(r.teacher) : '';
    if (!r.missing.length && r.known) return '<a class="tp-link" data-exam="' + esc(r.id) + '" ' + (tablet ? 'role="button" data-do="pick:' + esc(r.id) + '"' : 'href="#rates/' + esc(r.id) + '"') + '><span><span class="tp-t">' + esc(r.group) + who + '</span><br><span class="lab">' + esc(r.title) + ' · ' + D.num(r.takers + ' / ' + total) + '</span></span>'
      + '<span class="x-end"><span class="num">평균 ' + (r.average ?? '–') + '</span><br><span class="lab">모두 냄 ›</span></span></a>';
    return '<div class="tp-blk" data-exam="' + esc(r.id) + '"><div class="row sp base"><span class="tp-t">' + esc(r.group) + who + '</span><span class="lab">' + (r.day === D.today() ? '오늘 · ' : '') + '진행 중</span></div>'
      + '<div class="lab x-gap">' + esc(r.title) + '</div>'
      + '<div class="row sp base x-gap"><span><span class="n-30">' + r.takers + '</span> <span class="lab">' + (r.known ? '/ ' + total + ' ' : '') + '제출</span></span><span class="num">평균 ' + (r.average ?? '–') + '</span></div>'
      + (r.known ? '<div class="meter"><i style="width:' + (total ? Math.round(100 * r.takers / total) : 0) + '%"></i></div>'
        + '<p class="x-miss"><span class="lab">안 낸 학생</span> <span class="is-bad">' + r.missing.map(p => esc(p.nickname ? p.nickname + '(' + p.name + ')' : p.name)).join(' · ') + '</span></p>'
        + '<div class="x-btns"><button type="button" class="tp-btn" data-do="copy:' + esc(r.id) + '">안 낸 ' + r.missing.length + '명 이름 복사</button>'
        : '<p class="lab x-miss">명단을 불러오지 못해 안 낸 학생을 세지 못했습니다. 화면을 다시 열어 주세요.</p><div class="x-btns">')
      + (tablet ? '<button type="button" class="tp-btn ol h46" data-do="pick:' + esc(r.id) + '">정답률 보기</button>' : '<a class="tp-btn ol h46 x-a" href="#rates/' + esc(r.id) + '">문항별 ›</a>') + '</div></div>';
  }).join('');
  return '<header class="tp-hd"><span class="tp-h1">' + (tablet ? '제출' : 'MM 강사') + '</span><span class="lab num">' + esc(clock()) + '</span></header>'
    + '<p class="x-sum">반별 최근 시험 ' + board.length + '개 · 아직 안 낸 학생 <b class="' + (missing ? 'is-bad' : '') + '">' + missing + '명</b></p>'
    + (waiting ? '<a class="tp-link" href="#students"><span class="tp-t is-warn">가입 요청 ' + waiting + '명</span><span class="lab">승인하러 가기 ›</span></a>' : '')
    + (blocks || '<div class="tp-blk"><p class="lab">등록한 시험이 없습니다. 시험은 PC의 ‘시험’에서 올립니다.</p></div>');
}
function ratesHtml({cur: r, recent}, tablet) {
  if (!r) return '<header class="tp-hd"><span class="tp-h1">문항별 정답률</span></header><div class="tp-blk"><p class="lab">등록한 시험이 없습니다. 시험은 PC의 ‘시험’에서 올립니다.</p></div>';
  const rows = r.items.map(it => {
    const low = it.rate != null && it.rate < 40, open = st.open === it.n;
    let html = '<button type="button" class="rate-row' + (open ? ' open' : '') + '" data-do="item:' + it.n + '" aria-expanded="' + open + '"><span class="no num">' + it.n + '</span><span class="rate' + (low || open ? ' low' : '') + '"><i style="width:' + (it.rate ?? 0) + '%"></i></span>'
      + '<span class="x-pct num">' + (it.rate == null ? '–' : it.rate + '%') + '</span><span class="who' + (it.wrong.length ? '' : ' none') + '">' + (it.wrong.length ? it.wrong.length + '명 ' + (open ? '▾' : '›') : '—') + '</span></button>';
    if (open) html += '<div class="rate-open"><div class="row sp base"><span class="x-b">정답 ' + esc(D.answerText(it.format, it.answer) || '–') + ' · 틀린 학생 ' + it.wrong.length + '명</span><span class="lab">' + esc(it.kind) + '</span></div>'
      + (it.wrong.length ? '<div class="who2">' + it.wrong.map(s => '<div><span>' + esc(s.nickname || s.name) + (s.nickname ? ' <span class="lab">' + esc(s.name) + '</span>' : '') + '</span><span class="num lab">' + s.score + '점</span></div>').join('') + '</div>' : '<p class="lab">틀린 학생이 없습니다.</p>')
      + '<div class="x-btns">' + (it.hand ? '<button type="button" class="tp-btn ol" data-do="open:' + esc(it.hand) + '">' + it.n + '번 손풀이</button>' : '') + (it.recovery ? '<button type="button" class="tp-btn ol" data-do="open:' + esc(it.recovery) + '">리커버리 문항</button>' : '')
      + (!it.hand && !it.recovery ? '<span class="lab">손풀이·리커버리는 PC의 시험 결과에서 올립니다.</span>' : '') + '</div></div>';
    return html;
  }).join('');
  const ranks = r.students.map(s => '<div class="li h40"><span class="rank num">' + s.rank + '</span><span class="grow">' + esc(s.nickname || '—') + ' <span class="lab">' + esc(s.name) + '</span></span>'
    + '<span class="lab x-w">' + (s.wrong.length ? esc(D.nums(s.wrong)) + '번' : '전부 정답') + '</span><span class="num x-sc">' + s.score + '</span></div>').join('');
  return '<header class="hd x-hd">' + (tablet ? '' : '<div class="row sp base"><a class="back" href="#home">‹ 제출</a><span class="lab">' + esc(r.group) + '</span></div>')
    + '<div class="tp-h1 x-title">' + esc(r.title) + '</div><div class="lab x-gap">' + (tablet ? esc(r.group) + ' · ' : '') + '제출 ' + r.takers + '명 기준 · 평균 ' + (r.average ?? '–')
    + (r.known ? (r.missing.length ? ' · <span class="is-bad">' + r.missing.length + '명 아직 안 냄</span>' : ' · 모두 냄') : '') + '</div>'
    + '<label class="x-sel"><span class="lab">다른 시험</span><select name="exam" class="field">' + recent.map(x => '<option value="' + esc(x.id) + '"' + (x.id === r.id ? ' selected' : '') + '>' + esc(x.group + ' · ' + x.title) + '</option>').join('') + '</select></label></header>'
    + '<section class="sec"><div class="rate-hd"><span class="x-c1">번호</span><span class="x-c2">정답률</span><span class="x-c3">틀린 학생</span></div>' + (r.takers ? rows : '<p class="lab x-gap">아직 낸 학생이 없습니다. 학생이 내면 바로 채점돼 여기에 뜹니다.</p>') + '</section>'
    + (r.takers ? '<section class="sec"><div class="sec-hd"><span class="sec-t">순위 · 닉네임</span><span class="lab">같은 점수는 같은 등수</span></div>' + ranks + '</section>' : '')
    + (r.missing.length ? '<section class="sec"><div class="sec-hd"><span class="sec-t">아직 안 낸 학생 ' + r.missing.length + '</span></div><p class="x-miss is-bad">' + r.missing.map(p => esc(p.nickname ? p.nickname + '(' + p.name + ')' : p.name)).join(' · ') + '</p></section>' : '');
}

/* ───────── 순공 ───────── */
// 강사가 순공 시간을 읽는 서버 통로가 아직 없다(순공 순위 study-board는 학생만 부를 수 있다).
// mm_followup에 'study-board'(강사용: [{name,nickname,group,seconds,rank}])가 생기면 이 화면이 그대로 채워진다.
const hms = s => Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0');
async function study(view, ctx) {
  let period = 'week', rows = null;
  const pull = async () => { try { rows = await D.followup('study-board', {period}); } catch { rows = null; } };
  const paint = () => {
    view.innerHTML = '<div class="x-ph x-study"><header class="tp-hd"><span class="tp-h1">순공</span><span class="lab">' + (period === 'week' ? '이번 주 · 월요일 0시부터' : '오늘') + '</span></header>'
      + '<nav class="tabs x-tabs"><button type="button" class="' + (period === 'week' ? 'on' : '') + '" data-do="p:week">이번 주</button><button type="button" class="' + (period === 'day' ? 'on' : '') + '" data-do="p:day">오늘</button></nav>'
      + '<section class="sec">' + (rows == null ? '<p class="x-p">강사 화면에서 순공 시간을 읽는 서버 기능이 아직 없습니다.</p><p class="lab">지금은 학생 휴대폰의 ‘순위’에서 주간 순공 순위(닉네임)를 볼 수 있습니다. 서버에 강사용 순공 읽기가 올라오면 이 자리에 반별 시간이 뜹니다.</p>'
        : rows.length ? rows.map(s => '<div class="li h40"><span class="rank num">' + s.rank + '</span><span class="grow">' + esc(s.nickname || '—') + ' <span class="lab">' + esc(s.name || '') + '</span></span><span class="lab x-w">' + esc(s.group || '') + '</span><span class="num x-sc">' + hms(s.seconds) + '</span></div>').join('')
          + '<p class="lab x-gap">새벽 2–6시 제외 · 실명은 강사 화면에만</p>' : '<p class="lab">이 기간에 순공 기록이 없습니다.</p>') + '</section></div>';
  };
  await pull(); if (!ctx.alive()) return; paint();
  view.onclick = async e => { const b = e.target.closest('[data-do]'); if (!b) return; period = b.dataset.do.slice(2); await pull(); if (ctx.alive()) paint(); };
}
