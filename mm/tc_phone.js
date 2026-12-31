// 강사 휴대폰. #home = 오늘(할 일·반별 최근 시험), #rates[/시험[/문항]] = 시험 하나(문항·학생), #study = 순공, #more = 더보기.
// 태블릿은 PC와 같은 화면을 쓴다(tc_today·tc_exam). 출제·배정·보고서는 PC·태블릿에서 한다.
import {esc, say, who, logout} from './school.js';
import * as D from './tc_exam_data.js';
import {load as sheetBoard, left} from './tc_sheets.js';
import {counsel, dueToday} from './tc_counsel.js';

let timer = null, st = {sel: null, open: null, tab: 'items'};
export function leave() { clearInterval(timer); timer = null; }

export async function render(view, page, ctx) {
  leave();
  const [sec, a, b] = page.split('/');
  if (sec === 'more') return more(view);
  if (sec === 'study') return study(view, ctx);
  if (a) { if (a !== st.sel) st.tab = 'items'; st.sel = a; st.open = b ? Number(b) : null; }
  await show(view, sec, ctx);
  timer = setInterval(() => { if (!ctx.alive()) return leave(); if (!document.hidden && st.open == null && document.activeElement?.tagName !== 'SELECT') show(view, sec, ctx).catch(() => {}); }, 30000);
}

async function show(view, sec, ctx) {
  const rates = sec === 'rates';
  const [base, asks, people, sheets] = await Promise.all([D.loadBase(), rates ? [] : D.followup('requests').catch(() => []), rates ? [] : counsel('overview').then(r => r.students).catch(() => []), rates ? null : sheetBoard().then(left).catch(() => null)]);
  const latest = rates ? [] : D.latestByClass(base.exams).slice(0, 10);
  const want = rates ? base.exams.find(x => x.id === st.sel) || base.exams[0] : null;
  const results = (await Promise.all((rates ? (want ? [want] : []) : latest).map(x => D.loadResult(x, base).catch(() => null)))).filter(Boolean);
  if (!ctx.alive()) return;
  if (rates && results[0]) st.sel = results[0].id;
  const cur = results[0], paint = () => { const y = scrollY; view.innerHTML = '<div class="x-ph">' + (rates ? examHtml(cur, base) : todayHtml(base, results, asks, people, sheets)) + '</div>'; scrollTo(0, y); };
  paint();
  view.onclick = async e => {
    const b = e.target.closest('[data-do]'); if (!b || b.disabled) return;
    const [op, ...rest] = b.dataset.do.split(':'), arg = rest.join(':');
    try {
      if (op === 'copy') { const r = results.find(x => x.id === arg); await navigator.clipboard.writeText(r.title + ' 아직 안 낸 학생: ' + r.missing.map(D.personText).join(', ')); say('안 낸 ' + r.missing.length + '명 이름을 복사했습니다.', {err: false}); }
      else if (op === 'tab') { st.tab = arg; st.open = null; paint(); }
      else if (op === 'item') { st.open = st.open === Number(arg) ? null : Number(arg); paint(); }
      else if (op === 'open') await D.openFile(arg);
    } catch (err) { say(err.message); }
  };
  view.onchange = e => { if (e.target.name === 'exam') { st.open = null; location.hash = 'rates/' + e.target.value; } };
}

/* ───────── 오늘 ───────── */
function todayHtml(base, board, asks, people, sheets) {
  const ask = asks.filter(r => !r.material), join = base.roster.requests || [], due = dueToday(people), split = board.some(r => !r.mine);
  const names = L => esc(uniq(L).slice(0, 3).join(' · ')) + (uniq(L).length > 3 ? ' 외 ' + (uniq(L).length - 3) : '');
  const more = [sheets?.ready && '확인할 학습지 ' + sheets.ready + '명', sheets?.print && '출력할 학생 ' + sheets.print + '명'].filter(Boolean);
  const todo = [[ask.length || more.length && (sheets.ready || sheets.print), '학생 요청', ask.length ? '건' : '명', 'requests', more.length ? more : ask.map(r => r.student)], [due.length, '상담', '명', 'counsel', due.map(s => s.name)], [join.length, '가입 신청', '명', 'students', join.map(q => q.name)]]
    .filter(t => t[0]).map(([n, label, unit, to, who]) => '<a class="ph-todo" href="#' + to + '"><span><b>' + label + '</b><span class="lab">' + names(who) + '</span></span><span class="ph-n"><span class="num">' + n + '</span>' + unit + '</span></a>').join('');
  return '<header class="tp-hd"><h1 class="tp-h1">' + esc(D.todayLabel()) + '</h1></header>' + (todo ? '<div class="ph-todos">' + todo + '</div>' : '')
    + (board.length ? board.map(r => {
      const total = r.takers + r.missing.length;
      return '<section class="ph-cls"><a class="ph-x" href="#rates/' + esc(r.id) + '"><span class="ph-xt"><b>' + esc(r.group) + (split && !r.mine ? ' <span class="lab">' + esc(r.teacher) + '</span>' : '') + '</b><span class="lab">' + (r.day ? esc(D.dayShort(r.day)) + ' · ' : '') + esc(r.title) + '</span></span>'
        + '<span class="ph-xn"><span class="num">' + r.takers + (r.known ? '<small>/' + total + '</small>' : '') + '</span><span class="lab">평균 ' + (r.average ?? '–') + '</span></span></a>'
        + (r.known && total ? '<div class="meter"><i style="width:' + Math.round(100 * r.takers / total) + '%"></i></div>' : '')
        + (r.known && r.missing.length ? '<div class="ph-miss"><span class="is-bad">' + r.missing.map(p => esc(p.name)).join(' · ') + '</span><button type="button" class="ph-b" data-do="copy:' + esc(r.id) + '">안 낸 ' + r.missing.length + '명 복사</button></div>' : r.known ? '' : '<p class="lab">명단을 불러오지 못했습니다.</p>') + '</section>';
    }).join('') : '<section class="ph-cls"><p class="lab">등록한 시험이 없습니다.</p></section>');
}
const uniq = L => [...new Set(L.filter(Boolean))];

/* ───────── 시험 하나 ───────── */
function examHtml(r, base) {
  if (!r) return '<header class="tp-hd"><h1 class="tp-h1">시험</h1></header><section class="ph-cls"><p class="lab">등록한 시험이 없습니다.</p></section>';
  const idOf = s => (base.roster.students || []).find(p => s.nickname ? p.nickname === s.nickname : p.name === s.name && !p.nickname)?.id;
  const head = '<header class="ph-exhd"><select name="exam" class="field" aria-label="시험 고르기">' + base.exams.slice(0, 30).map(x => '<option value="' + esc(x.id) + '"' + (x.id === r.id ? ' selected' : '') + '>' + esc(x.group + ' · ' + x.title) + '</option>').join('') + '</select>'
    + '<dl class="ph-kpi"><div><dt>낸 학생</dt><dd class="num">' + r.takers + (r.known ? '<small>/' + (r.takers + r.missing.length) + '</small>' : '') + '</dd></div><div><dt>평균</dt><dd class="num">' + (r.average ?? '–') + '</dd></div><div><dt>안 낸 학생</dt><dd class="num' + (r.missing.length ? ' is-bad' : '') + '">' + (r.known ? r.missing.length : '–') + '</dd></div></dl>'
    + '<nav class="ph-seg">' + [['items', '문항'], ['people', '학생']].map(([k, l]) => '<button type="button" data-do="tab:' + k + '" aria-pressed="' + (st.tab === k) + '">' + l + '</button>').join('') + '</nav></header>';
  if (st.tab === 'people') {
    const line = (s, left, right) => { const id = idOf(s) || s.id; return (id ? '<a class="ph-p" href="#counsel/' + esc(id) + '">' : '<div class="ph-p">') + left + '<span class="ph-pn"><b>' + esc(s.name) + '</b>' + (s.nickname ? ' <span class="lab">' + esc(s.nickname) + '</span>' : '') + '</span>' + right + (id ? '</a>' : '</div>'); };
    return head + '<section class="ph-list">' + r.students.map(s => line(s, '<span class="num ph-r">' + s.rank + '</span>', '<span class="lab num ph-w">' + (s.wrong.length ? esc(D.nums(s.wrong)) : '') + '</span><span class="num ph-s">' + s.score + '</span>')).join('')
      + r.missing.map(p => line(p, '<span class="ph-r">—</span>', '<span class="is-bad">안 냄</span>')).join('') + '</section>'
      + (r.missing.length ? '<div class="ph-foot"><button type="button" class="tp-btn ol h46" data-do="copy:' + esc(r.id) + '">안 낸 ' + r.missing.length + '명 복사</button></div>' : '');
  }
  return head + '<section class="ph-list">' + (r.takers ? r.items.map(it => {
    const low = it.rate != null && it.rate < 40, open = st.open === it.n;
    return '<button type="button" class="ph-q' + (open ? ' open' : '') + '" data-do="item:' + it.n + '" aria-expanded="' + open + '"><span class="num ph-r">' + it.n + '</span><span class="rate' + (low ? ' low' : '') + '"><i style="width:' + (it.rate ?? 0) + '%"></i></span><span class="num ph-pct' + (low ? ' is-bad' : '') + '">' + it.rate + '%</span><span class="ph-wn">' + (it.wrong.length ? it.wrong.length + '명' : '—') + '</span></button>'
      + (open ? '<div class="ph-open"><p><b>정답 ' + esc(D.answerText(it.format, it.answer) || '–') + '</b> <span class="lab">' + esc(it.kind) + '</span></p>' + (it.wrong.length ? '<p>' + it.wrong.map(s => esc(s.name)).join(' · ') + '</p>' : '')
        + (it.hand || it.recovery ? '<div class="x-btns">' + (it.hand ? '<button type="button" class="tp-btn ol" data-do="open:' + esc(it.hand) + '">손풀이</button>' : '') + (it.recovery ? '<button type="button" class="tp-btn ol" data-do="open:' + esc(it.recovery) + '">리커버리</button>' : '') + '</div>' : '') + '</div>' : '');
  }).join('') : '<p class="lab ph-none">아직 낸 학생이 없습니다.</p>') + '</section>';
}

/* ───────── 순공 ───────── */
const hms = s => Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0');
async function study(view, ctx) {
  let period = 'week', rows = [];
  const paint = () => {
    const top = Math.max(1, ...rows.map(r => r.seconds));
    view.innerHTML = '<div class="x-ph"><header class="tp-hd"><h1 class="tp-h1">순공</h1></header><div class="ph-exhd"><nav class="ph-seg">' + [['week', '이번 주'], ['day', '오늘']].map(([k, l]) => '<button type="button" data-do="' + k + '" aria-pressed="' + (period === k) + '">' + l + '</button>').join('') + '</nav></div>'
      + '<section class="ph-list">' + (rows.length ? rows.map(s => '<a class="ph-p ph-st" href="#counsel/' + esc(s.id) + '"><span class="ph-pn"><b>' + esc(s.name) + '</b> <span class="lab">' + s.groups.map(esc).join(' · ') + '</span></span><span class="num ph-s">' + hms(s.seconds) + '</span><i style="width:' + Math.round(100 * s.seconds / top) + '%"></i></a>').join('') : '<p class="lab ph-none">가입한 학생이 없습니다.</p>') + '</section></div>';
  };
  const pull = async () => { rows = await counsel('study', {period}); };
  await pull(); if (!ctx.alive()) return; paint();
  view.onclick = async e => { const b = e.target.closest('[data-do]'); if (!b) return; period = b.dataset.do; try { await pull(); if (ctx.alive()) paint(); } catch (err) { say(err.message); } };
}

/* ───────── 더보기 ───────── */
function more(view) {
  const me = who().me || {};
  view.innerHTML = '<div class="x-ph"><header class="tp-hd"><h1 class="tp-h1">더보기</h1><span class="lab">' + esc(me.name || '') + '</span></header><nav class="ph-more">'
    + [['homework', '추가 숙제 보내기'], ['requests', '학생 요청'], ['study', '순공'], ['schedule', '일정'], ['team', me.role === 'director' ? '계정' : '내 계정']].map(([p, l]) => '<a href="#' + p + '">' + l + '<span class="chev">›</span></a>').join('')
    + '<button type="button" id="ph-out">로그아웃</button></nav></div>';
  view.querySelector('#ph-out').onclick = logout;
}
