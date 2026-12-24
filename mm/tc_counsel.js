// 강사 · 상담(#counsel, #counsel/<학생 id>). PC·태블릿 = 왼쪽 명단 + 오른쪽 학생, 휴대폰 = 명단 → 학생.
// 서버: mm_counsel overview(명단과 살펴볼 점) · student(한 명) · save(상담 기록·성적·목표) · done · confirm(학부모 신청) · remove.
import {esc, say, ask, events, rpc} from './school.js';
import {kstToday, daysUntil, dateLabel} from './dday.js';
import {weakness} from './tc_insight.js';

export const counsel = (op, data = {}) => rpc('mm_counsel', op, data);
const uniq = a => [...new Set(a)].sort((x, y) => x.localeCompare(y, 'ko'));
const tb = (label, action, cls = '') => '<button type="button" class="tb ' + cls + '" data-do="' + esc(action) + '">' + esc(label) + '</button>';
const num = v => '<span class="num">' + esc(v) + '</span>';
const md = day => Number(day.slice(5, 7)) + '/' + Number(day.slice(8, 10));
const hm = s => { const m = Math.round(s / 60); return m < 60 ? m + '분' : Math.floor(m / 60) + '시간' + (m % 60 ? ' ' + m % 60 + '분' : ''); };
const WHO = ['학생', '학부모', '함께'], WHY = {모름: '풀이를 모르겠어요', 찍음: '찍어서 맞혔어요', 다시: '한 번 더 풀고 싶어요'};
const SLOT = {14: '오후 2~4시', 16: '오후 4~6시', 18: '저녁 6~8시', 20: '밤 8~10시'};   // 학부모가 고르는 시간대(두 시간씩)
const clock = t => { const h = Number(t.slice(0, 2)); return (h < 12 ? '오전 ' : h < 18 ? '오후 ' : h < 20 ? '저녁 ' : '밤 ') + (h % 12 || 12) + '시' + (t.slice(3) === '30' ? ' 30분' : ''); };
const atText = at => md(at.slice(0, 10)) + ' ' + clock(at.slice(11));

// 살펴볼 점: 숫자가 기준을 넘은 것만 적는다. 순서 = 학부모 신청, 잡아 둔 상담일, 안 낸 시험, 점수, 순공.
export function points(s) {
  const out = [], left = s.next ? daysUntil(s.next) : null;
  if (s.ask) out.push({k: 'ask', t: '학부모 상담 ' + (s.ask.at ? atText(s.ask.at) : '신청'), w: s.ask.at ? (daysUntil(s.ask.at.slice(0, 10)) <= 0 ? 90 : 60) : 100});
  if (left != null && left <= 0) out.push({k: 'due', t: left ? '상담일 ' + -left + '일 지남' : '오늘 상담', w: 80});
  if (s.miss) out.push({k: 'miss', t: '시험 ' + s.miss + '개 안 냄', w: 10});
  if (s.last != null && s.before != null && s.before - s.last >= 10) out.push({k: 'drop', t: '점수 ' + (s.before - s.last) + '점 내려감', w: 10});
  if (s.prev >= 10800 && s.week * 2 < s.prev) out.push({k: 'study', t: '순공 ' + Math.round((s.prev - s.week) / 3600) + '시간 줄음', w: 10});
  return out;
}
const weight = s => points(s).reduce((a, p) => a + p.w, 0);
const talked = s => s.talked ? (d => d <= 0 ? '오늘' : d + '일 전')(-daysUntil(s.talked)) : '없음';
// '오늘' 화면이 쓴다: 오늘 볼 상담(학부모 신청과 상담일이 된 학생)
export const dueToday = list => list.filter(s => (s.ask && (!s.ask.at || daysUntil(s.ask.at.slice(0, 10)) <= 0)) || (s.next && daysUntil(s.next) <= 0)).sort((a, b) => weight(b) - weight(a));

const drafts = new Map();   // 쓰던 글은 화면을 옮겨도 남는다(이 창 안에서만, 기기에 저장하지 않는다)
let list = null, tab = 'all', q = '', order = 'see';
export function forget() { drafts.clear(); list = null; tab = 'all'; q = ''; }

export async function render(view, page, ctx) {
  const {alive, lay} = ctx, pc = lay === 'pc', sel = page.split('/')[1] || null;
  if (sel && page.split('/')[2] === 'weak') return (await import('./tc_weak.js')).render(view, sel, ctx);
  let one = null, mode = null, edit = null, pickAt = null;   // mode: talk | score | goal, pickAt: 학부모 신청의 날짜·시간 고르기 {day, time}
  const load = async () => { list = (await counsel('overview')).students; };
  if (list) load().then(() => { if (alive()) drawList(); }).catch(() => {}); else await load();
  if (!alive()) return;
  if (!pc && sel) view.innerHTML = '<div class="p2 lay-phone cs"><div class="cs-one" id="cs-one"></div></div>';
  else view.innerHTML = '<div class="p2 ' + (pc ? 'lay-pc' : 'lay-phone') + ' cs"><div class="p2-head"><h1>상담</h1></div><div class="cs-cols"><div class="cs-left"><div class="p2-bar"><nav class="tabs p2-tabs" id="cs-tabs"></nav>'
    + '<div class="cs-find"><input class="find" id="cs-q" type="search" placeholder="이름·닉네임" aria-label="학생 찾기" value="' + esc(q) + '"><select id="cs-order" class="cs-sel" aria-label="순서"><option value="see">살펴볼 순</option><option value="old">상담한 지 오래된 순</option><option value="name">이름순</option></select></div></div>'
    + '<div id="cs-list"></div></div>' + (pc ? '<div class="cs-one" id="cs-one"></div>' : '') + '</div></div>';
  const $ = s => view.querySelector(s);

  function drawList() {
    const box = $('#cs-list'); if (!box) return;
    const classes = uniq(list.flatMap(s => s.groups)), w = q.trim().toLocaleLowerCase();
    if (tab !== 'all' && !classes.includes(tab.slice(2))) tab = 'all';
    $('#cs-tabs').innerHTML = [['all', '전체', list.length], ...classes.map(c => ['c:' + c, c, list.filter(s => s.groups.includes(c)).length])]
      .map(([k, l, n]) => '<button type="button" data-do="tab:' + esc(k) + '"' + (k === tab ? ' class="on" aria-current="true"' : '') + '>' + esc(l) + ' ' + num(n) + '</button>').join('');
    $('#cs-order').value = order;
    const name = (a, b) => a.name.localeCompare(b.name, 'ko'), old = (a, b) => (a.talked || '').localeCompare(b.talked || '');
    const rows = list.filter(s => (tab === 'all' || s.groups.includes(tab.slice(2))) && (!w || s.name.toLocaleLowerCase().includes(w) || (s.nickname || '').toLocaleLowerCase().includes(w)))
      .sort(order === 'name' ? name : order === 'old' ? (a, b) => old(a, b) || name(a, b) : (a, b) => weight(b) - weight(a) || old(a, b) || name(a, b));
    box.innerHTML = rows.length ? rows.map(s => '<a class="cs-row' + (s.id === sel ? ' on' : '') + '" href="#counsel/' + esc(s.id) + '"' + (s.id === sel ? ' aria-current="true"' : '') + '><span class="cs-l1"><span class="cs-nm"><b>' + esc(s.name) + '</b>' + (s.nickname ? ' <span class="lab">' + esc(s.nickname) + '</span>' : '')
        + '</span><span class="cs-last"><span class="lab">상담</span> ' + esc(talked(s)) + '</span></span><span class="cs-why">' + (points(s).map(p => '<span class="is-' + p.k + '">' + esc(p.t) + '</span>').join('') || (s.joined ? '' : '<span class="lab">가입 전</span>')) + '</span></a>').join('')
      : '<p class="p2-empty">' + (list.length ? '찾는 학생이 없습니다.' : '아직 학생이 없습니다.') + '</p>';
  }

  /* ── 쓰기 칸 ── */
  const key = () => sel + ':' + (edit?.id || mode);
  const draft = () => drafts.get(key()) || {};
  const val = (n, d = '') => esc(draft()[n] ?? d ?? '');
  function talkForm() {
    const e = edit || {}, who = draft().who ?? e.who ?? (openAsk() ? '학부모' : '학생');
    return '<form class="cs-form" id="cs-form"><div class="cs-formhd"><h2 class="h2">' + (edit ? '상담 기록 고치기' : '상담 쓰기') + '</h2><input class="cs-in" name="day" type="date" max="' + kstToday() + '" required aria-label="상담한 날" value="' + val('day', e.day || kstToday()) + '"></div>'
      + '<div class="cs-who" role="radiogroup" aria-label="누구와">' + WHO.map(x => '<label><input type="radio" name="who" value="' + x + '"' + (x === who ? ' checked' : '') + '><span>' + x + '</span></label>').join('') + '</div>'
      + '<textarea class="cs-in cs-text" name="body" maxlength="2000" required placeholder="나눈 이야기" aria-label="나눈 이야기">' + val('body', e.body) + '</textarea>'
      + '<div class="cs-two"><label class="p2-f">다음까지 하기로 한 것<input name="todo" maxlength="200" autocomplete="off" value="' + val('todo', e.todo) + '"></label>'
      + '<label class="p2-f cs-next">다음 상담일<input name="next" type="date" value="' + val('next', e.next) + '"></label></div>'
      + '<div class="p2-do"><button type="submit" class="tb h40">저장</button>' + tb('취소', 'close', 'ghost h40') + '</div></form>';
  }
  function scoreForm() {
    const e = edit || {};
    return '<form class="cs-form" id="cs-form"><div class="cs-sc"><label class="p2-f cs-t">시험<input name="title" maxlength="40" required autocomplete="off" placeholder="예: 9월 모평" value="' + val('title', e.title) + '"></label>'
      + '<label class="p2-f">날짜<input name="day" type="date" max="' + kstToday() + '" required value="' + val('day', e.day || kstToday()) + '"></label>'
      + '<label class="p2-f">점수<input name="score" inputmode="decimal" maxlength="5" autocomplete="off" value="' + val('score', e.score) + '"></label><label class="p2-f">등급<input name="grade" inputmode="numeric" maxlength="1" pattern="[1-9]" autocomplete="off" value="' + val('grade', e.grade) + '"></label></div>'
      + '<div class="p2-do"><button type="submit" class="tb h40">저장</button>' + (edit ? tb('지우기', 'remove:' + edit.id, 'ghost h40') : '') + tb('취소', 'close', 'ghost h40') + '</div></form>';
  }
  const openAsk = () => one?.log.find(x => x.kind === 'ask' && x.state !== '완료');

  // 학부모 신청: 고른 날과 시간대 안에서 30분 단위로 정한다
  function askBox(a) {
    const pick = pickAt || (a.at ? null : {}), rows = [['편한 날', a.at ? '' : a.days.map(dateLabel).join(', ')], ['편한 시간', a.at ? '' : a.slots.map(h => SLOT[h]).join(', ')], ['이야기할 것', a.topics.join(', ')], ['남긴 말', a.body]].filter(r => r[1]);
    const times = pick?.day ? a.slots.flatMap(h => [0, 30, 60, 90].map(m => String(h + Math.floor(m / 60)).padStart(2, '0') + ':' + (m % 60 ? '30' : '00'))) : [];
    const chip = (kind, v, label, off) => '<button type="button" class="cs-chip" data-do="' + kind + ':' + v + '" aria-pressed="' + (pick[kind === 'aday' ? 'day' : 'time'] === v) + '"' + (off ? ' disabled' : '') + '>' + esc(label) + '</button>';
    return '<div class="cs-ask"><div class="cs-askhd"><b>학부모 ' + esc(a.way) + ' 상담' + (a.at ? ' · ' + esc(atText(a.at)) : ' 신청') + '</b><span class="lab">' + esc(md(a.day)) + ' 신청</span></div>' + (rows.length ? '<dl>' + rows.map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + esc(v) + '</dd></div>').join('') + '</dl>' : '')
      + (pick ? '<div class="cs-chips">' + a.days.filter(d => daysUntil(d) >= 0).map(d => chip('aday', d, dateLabel(d))).join('') + '</div>' + (times.length ? '<div class="cs-chips">' + times.map(t => chip('atime', t, clock(t), one.busy.includes(pick.day + ' ' + t))).join('') + '</div>' : '')
        + '<div class="p2-do">' + tb('확인', 'confirm:' + a.id, 'h40') + (a.at ? tb('취소', 'when:', 'ghost h40') : '') + '</div>' : '<div class="p2-do">' + tb('시간 바꾸기', 'when:1', 'ghost h40') + '</div>') + '</div>';
  }

  /* ── 학생 한 명 ── */
  function chart(rows) {   // 우리 시험: 학생 실선, 반 평균 점선(100점으로 맞춘 값)
    const R = rows.filter(x => x.score != null).slice(0, 8).reverse(); if (R.length < 2) return '';
    const W = pc ? 560 : 350, H = pc ? 150 : 170, L = 30, P = 14, T = 20, B = 22, pct = (v, x) => Math.round(100 * v / (x.total || 100));
    const x = i => L + 16 + (W - L - P - 32) * i / (R.length - 1), y = v => T + (H - T - B) * (1 - v / 100);
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="x-chart" role="img" aria-label="시험 점수와 반 평균">' + [0, 50, 100].map(v => '<line class="g" x1="' + L + '" x2="' + (W - P) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text class="x-ax" text-anchor="end" x="' + (L - 6) + '" y="' + (y(v) + 4) + '">' + v + '</text>').join('')
      + '<polyline class="a" points="' + R.map((r, i) => x(i) + ',' + y(pct(r.average, r))).join(' ') + '"/><polyline class="m" points="' + R.map((r, i) => x(i) + ',' + y(pct(r.score, r))).join(' ') + '"/>'
      + R.map((r, i) => '<circle class="d" r="3.5" cx="' + x(i) + '" cy="' + y(pct(r.score, r)) + '"/><text class="x-ax cs-v" text-anchor="middle" x="' + x(i) + '" y="' + (y(pct(r.score, r)) - 8) + '">' + pct(r.score, r) + '</text><text class="x-ax" text-anchor="middle" x="' + x(i) + '" y="' + (H - 5) + '">' + md(r.day) + '</text>').join('')
      + '</svg><p class="lab cs-key"><i class="legend-line"></i> ' + esc(one.name) + ' &nbsp; <i class="legend-dash"></i> 반 평균</p>';
  }
  const table = L => '<div class="wrap"><table class="t p2-t cs-ex"><thead><tr><th>날짜</th><th>시험</th><th>점수</th><th>반 평균</th><th>등수</th><th>틀린 문항</th></tr></thead><tbody>'
    + L.map(x => '<tr><td class="num">' + esc(md(x.day)) + '</td><td><a class="x-link" href="#exam/' + esc(x.id) + '">' + esc(x.title) + '</a></td>' + (x.score == null ? '<td colspan="4" class="is-bad">안 냄</td>'
      : '<td class="num"><b>' + x.score + '</b>' + (x.total && x.total !== 100 ? '<span class="lab">/' + x.total + '</span>' : '') + '</td><td class="num">' + (x.average ?? '—') + '</td><td class="num">' + (x.tie ? '공동 ' : '') + x.rank + '/' + x.takers + '</td><td class="num cs-wr">' + (x.wrong.length ? esc(x.wrong.join(' ')) : '—') + '</td>') + '</tr>').join('') + '</tbody></table></div>';
  const rowsOf = L => L.map(x => '<a class="cs-exr" href="#rates/' + esc(x.id) + '"><span class="cs-l1"><span class="num lab">' + esc(md(x.day)) + '</span><b class="cs-nm">' + esc(x.title) + '</b>' + (x.score == null ? '<span class="is-bad">안 냄</span>' : '<span class="num">' + x.score + (x.total && x.total !== 100 ? '/' + x.total : '') + '</span>') + '</span>'
    + (x.score == null ? '' : '<span class="lab">반 평균 ' + (x.average ?? '—') + ' · ' + (x.tie ? '공동 ' : '') + x.rank + '/' + x.takers + '등' + (x.wrong.length ? ' · 틀린 문항 ' + esc(x.wrong.join(' ')) : '') + '</span>') + '</a>').join('');
  function weeks() {   // 최근 28일을 7일씩
    const w = [0, 0, 0, 0]; for (const d of one.days) w[3 - Math.min(3, Math.floor(-daysUntil(d.d) / 7))] += d.s;
    const top = Math.max(...w, 1);
    return '<div class="cs-bars">' + w.map((s, i) => '<div><span>' + ['22~28일 전', '15~21일 전', '8~14일 전', '최근 7일'][i] + '</span><i><b class="' + (i === 3 ? 'on' : '') + '" style="width:' + (s ? Math.max(2, Math.round(100 * s / top)) : 0) + '%"></b></i><span class="num">' + (s ? hm(s) : '0') + '</span></div>').join('') + '</div>';
  }
  function drawOne() {
    const box = $('#cs-one'); if (!box) return;
    if (!one) { box.innerHTML = '<p class="p2-empty">학생을 고르세요.</p>'; return; }
    const me = list.find(s => s.id === sel), talks = one.log.filter(x => x.kind === 'talk'), scores = one.log.filter(x => x.kind === 'score'), goal = one.log.find(x => x.kind === 'goal'), asked = openAsk();
    const why = me ? points(me).filter(p => p.k !== 'ask') : [], plan = talks.find(t => !t.done && (t.todo || t.next)), top = Math.max(1, ...one.kinds.map(k => k.misses));
    const sec = (title, body, act = '') => '<section><div class="sec-hd"><h2 class="h2">' + title + '</h2>' + act + '</div>' + body + '</section>';
    let h = (pc ? '' : '<a class="back p2-back" href="#counsel">‹ 상담</a>')
      + '<header class="cs-hd"><div><div class="d-title">' + esc(one.name) + (one.nickname ? ' <small>' + esc(one.nickname) + '</small>' : '') + '</div><div class="d-sub">' + one.groups.map(esc).join(' · ') + (one.joined ? '' : ' · 가입 전') + (pc && one.phone ? ' · <span class="num">' + esc(one.phone.replace(/^(\d{3})(\d{4})(\d{4})$/, '$1-$2-$3')) + '</span>' : '') + '</div></div>'
      + '<div class="cs-acts">' + (one.phone && !pc ? '<a class="tb ghost h40 p2-a" href="tel:' + esc(one.phone) + '">학생 전화</a>' : '') + (mode === 'talk' ? '' : tb('상담 쓰기', 'write', 'h40 cs-write')) + '</div></header>';
    if (why.length) h += '<p class="cs-why cs-big">' + why.map(p => '<span class="is-' + p.k + '">' + esc(p.t) + '</span>').join('') + '</p>';
    h += '<div class="cs-goal">' + (mode === 'goal' ? '<form id="cs-form" class="cs-inline"><input class="cs-in" name="body" maxlength="100" autocomplete="off" aria-label="목표" value="' + val('body', goal?.body) + '"><button type="submit" class="tb h40">저장</button>' + tb('취소', 'close', 'ghost h40') + '</form>'
      : '<span class="lab">목표</span><b>' + (goal ? esc(goal.body) : '—') + '</b><button type="button" class="x-link" data-do="goal">' + (goal ? '고치기' : '적기') + '</button>') + '</div>';
    if (asked) h += askBox(asked);
    if (plan && mode !== 'talk') h += '<div class="cs-plan"><div>' + (plan.todo ? '<b>' + esc(plan.todo) + '</b>' : '') + '<span class="lab">' + esc(md(plan.day)) + ' 상담' + (plan.next ? ' · 다음 상담 ' + esc(md(plan.next)) : '') + '</span></div>' + tb('했음', 'done:' + plan.id, 'ghost h40') + '</div>';
    if (mode === 'talk' && !edit) h += talkForm();
    h += '<div id="cs-weak"></div><div class="cs-body">';
    h += '<div class="cs-wide">' + sec('상담 기록 ' + num(talks.length), talks.length ? '<ol class="cs-log">' + talks.map(t => edit?.id === t.id && mode === 'talk' ? '<li class="cs-ed">' + talkForm() + '</li>'
      : '<li><div class="cs-loghd"><b class="num">' + esc(md(t.day)) + '</b><span>' + esc(t.who) + '</span><span class="lab">' + esc(t.by || '') + '</span>' + (t.mine ? '<span class="cs-lacts"><button type="button" class="x-link" data-do="edit:' + esc(t.id) + '">고치기</button><button type="button" class="x-link" data-do="remove:' + esc(t.id) + '">지우기</button></span>' : '') + '</div><p>' + esc(t.body) + '</p>'
        + (t.todo || t.next ? '<p class="cs-todo' + (t.done ? ' ok' : '') + '">' + esc([t.todo, t.next ? '다음 상담 ' + md(t.next) : ''].filter(Boolean).join(' · ')) + (t.done ? ' <span class="is-ok">했음</span>' : '') + '</p>' : '') + '</li>').join('') + '</ol>' : '<p class="lab">없음</p>') + '</div>';
    h += '<div class="cs-wide">' + sec('시험', one.exams.length ? chart(one.exams) + (pc ? table(one.exams) : rowsOf(one.exams)) : '<p class="lab">없음</p>') + '</div>';
    h += sec('많이 틀린 유형', one.kinds.length ? '<div class="cs-bars cs-k">' + one.kinds.map(k => '<div><span>' + esc(k.kind) + '</span><i><b style="width:' + Math.round(100 * k.misses / top) + '%"></b></i><span class="num">' + k.misses + '/' + k.total + '</span></div>').join('') + '</div>' : '<p class="lab">없음</p>');
    h += sec('순공', weeks());
    h += sec('학교·모의고사', (mode === 'score' ? scoreForm() : '') + (scores.length ? scores.map(s => '<div class="cs-kv"><span class="num lab">' + esc(md(s.day)) + '</span><b>' + esc(s.title) + '</b><span class="num">' + (s.score != null ? esc(Number(s.score)) + '점' : '') + (s.grade ? ' ' + s.grade + '등급' : '') + '</span>' + (s.mine ? '<button type="button" class="x-link" data-do="edit:' + esc(s.id) + '">고치기</button>' : '') + '</div>').join('') : mode === 'score' ? '' : '<p class="lab">없음</p>'),
      mode === 'score' ? '' : '<button type="button" class="x-link" data-do="score">성적 추가</button>');
    h += sec('요청·스크랩', one.asks.map(a => '<div class="cs-kv"><span class="num lab">' + esc(md(new Date(Date.parse(a.sent) + 324e5).toISOString().slice(0, 10))) + '</span><b>' + esc(a.title) + '</b><span class="lab">' + esc(a.note || WHY[a.reason] || '') + '</span>' + (a.done ? '<span class="is-ok">보냄</span>' : '<span class="is-warn">대기</span>') + '</div>').join('')
      + (one.clips.length ? '<p class="cs-clips">' + one.clips.map(esc).join(' · ') + '</p>' : '') || '<p class="lab">없음</p>');
    box.innerHTML = h + '</div>'; $('#cs-weak').replaceWith(weak);
    const f = $('#cs-form'); if (!f) return;
    f.oninput = () => drafts.set(key(), Object.fromEntries(new FormData(f)));
    f.onsubmit = async e => {
      e.preventDefault(); const b = f.querySelector('[type=submit]'); if (b.disabled) return; b.disabled = true;
      const v = Object.fromEntries(new FormData(f)), k = key(), kind = mode;
      try {
        await counsel('save', {student: sel, kind, ...v, ...(edit ? {id: edit.id} : {}), ...(kind === 'talk' && !edit && asked && v.who !== '학생' ? {ask: asked.id} : {})});
        drafts.delete(k); mode = edit = null; say('저장했습니다.', {err: false}); await again();
      } catch (err) { say(err.message, {err: true}); b.disabled = false; }
    };
  }
  async function pull() { if (sel) one = await counsel('student', {student: sel}); }
  async function again() { await Promise.all([load(), pull()]); if (alive()) { drawList(); drawOne(); } }
  function open(m, e = null) { mode = m; edit = e; drawOne(); const f = $('#cs-form'); f?.scrollIntoView({block: 'nearest'}); (f?.querySelector('textarea') || f?.querySelector('input:not([type=date]):not([type=radio])'))?.focus({preventScroll: true}); }

  const weak = document.createElement('div'); weak.className = 'in-weak'; weak.id = 'cs-weak';
  const weakActions = sel && list.some(s => s.id === sel) ? weakness(weak, sel, {say, alive, write: d => { document.body.classList.remove('in-with'); drafts.set(sel + ':talk', {...drafts.get(sel + ':talk'), ...d}); open('talk'); }}) : {};
  events(view, {
    ...weakActions, tab: k => { tab = k; drawList(); },
    write: () => open('talk'), score: () => open('score'), goal: () => open('goal'),
    edit: id => { const e = one.log.find(x => x.id === id); open(e.kind, e); },
    close: () => { drafts.delete(key()); mode = edit = null; drawOne(); },
    aday: d => { pickAt = {day: d}; drawOne(); }, atime: (t) => { pickAt = {...pickAt, time: t}; drawOne(); },
    when: on => { const a = openAsk(); pickAt = on ? {day: a.at.slice(0, 10), time: a.at.slice(11)} : null; drawOne(); },
    done: async id => { await counsel('done', {id}); await again(); say('했음으로 바꿨습니다.', {undo: async () => { await counsel('done', {id, on: false}); if (alive()) await again(); }}); },
    confirm: async id => {
      if (!pickAt?.day || !pickAt.time) throw Error(pickAt?.day ? '시간을 고르세요.' : '날짜를 고르세요.');
      const at = pickAt.day + ' ' + pickAt.time, was = openAsk().at || null;
      await counsel('confirm', {id, at}); pickAt = null; await again();
      say(atText(at) + ' 상담으로 정했습니다.', {err: false, undo: async () => { await counsel('confirm', {id, at: was}); if (alive()) await again(); }});
    },
    remove: async id => {
      const e = one.log.find(x => x.id === id);
      if (!await ask({title: e.kind === 'score' ? e.title + ' 성적을 지울까요?' : md(e.day) + ' 상담 기록을 지울까요?', ok: '지우기', danger: true})) return;
      await counsel('remove', {id}); mode = edit = null; await again();
    },
  });
  const find = $('#cs-q'); if (find) find.oninput = e => { q = e.target.value; drawList(); };
  const sort = $('#cs-order'); if (sort) sort.onchange = e => { order = e.target.value; drawList(); };
  drawList();
  if (sel && !list.some(s => s.id === sel)) { $('#cs-one').innerHTML = (pc ? '' : '<a class="back p2-back" href="#counsel">‹ 상담</a>') + '<p class="p2-empty">재원 명단에 없는 학생입니다.</p>'; return; }
  if (sel) { const b = $('#cs-one'); b.innerHTML = '<p class="lab">불러오는 중…</p>'; await pull(); if (!alive()) return; if (drafts.has(sel + ':talk')) mode = 'talk'; }
  drawOne();
  if (pc && sel) $('.cs-row.on')?.scrollIntoView({block: 'nearest'});
}
