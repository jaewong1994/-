// 강사 · 틀린 까닭: '오늘'의 반 흐름과 먼저 볼 학생, 상담 화면의 약점 분석, 시험 화면의 문항 태그. 서버는 mm_insight 하나만 쓴다.
import {esc, rpc, fileLink, navCounts} from './school.js';

export const insight = (op, data = {}) => rpc('mm_insight', op, data);
export const CAUSE = {개념: ['개념', '#8A4560'], 해석: ['조건 해석', '#B4512F'], 경우: ['경우 나누기', '#A87516'], 계산: ['계산', '#4B7867'], 시간: ['시간', '#4E678F']};
const KEYS = Object.keys(CAUSE), GRAY = '#8A8371';
const color = k => CAUSE[k]?.[1] || GRAY, label = k => CAUSE[k]?.[0] || '미정';
const md = d => Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10));
const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;
const rgba = (hex, a) => 'rgba(' + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join() + ',' + a.toFixed(2) + ')';
const answer = (format, v) => v === '' || v == null ? '빈칸' : format === 'choice' && /^[1-5]$/.test(v) ? '①②③④⑤'[v - 1] : v;

// 서버 응답 → 시험을 본 기록마다 {점수, 문항마다 맞음·까닭}
export function shape(d) {
  const E = new Map(d.exams.map(e => [e.id, e]));
  return d.rows.filter(r => E.has(r.exam)).map(r => {
    const e = E.get(r.exam), M = new Map(r.misses.map(m => [m.n, m]));
    return {...r, e, day: e.day, pct: Math.round(100 * r.score / (e.total || 100)), items: e.items.map(it => ({...it, exam: e.id, title: e.title, day: e.day, owner: e.owner, miss: M.get(it.n) || null}))};
  });
}
const misses = R => R.flatMap(r => r.items.filter(i => i.miss));
const count = (M, k) => M.filter(i => (i.miss.cause || '') === k).length;

function matrix(M, all, on) {   // 단원 × 까닭. on이 있으면 칸을 눌러 고른다
  const units = [...new Set(M.filter(i => all || i.miss.cause).map(i => i.unit || '단원 없음'))], n = (u, k) => M.filter(i => (i.unit || '단원 없음') === u && i.miss.cause === k).length;
  const top = Math.max(1, ...units.flatMap(u => KEYS.map(k => n(u, k))));
  return '<div class="wrap"><table class="in-mx"><thead><tr><th></th>' + KEYS.map(k => '<th scope="col">' + label(k) + '</th>').join('') + (all ? '<th scope="col">정답률</th>' : '') + '</tr></thead><tbody>' + units.map(u => '<tr><th scope="row">' + esc(u) + '</th>' + KEYS.map(k => {
    const c = n(u, k), a = 0.18 + 0.72 * c / top, body = c || '', st = c ? ' style="background:' + rgba(color(k), a) + ';color:' + (a > 0.62 ? '#FFF' : 'var(--ink)') + '"' : '';
    return '<td>' + (on && c ? '<button type="button" class="in-c" data-do="cell:' + esc(units.indexOf(u) + '-' + k) + '" aria-pressed="' + (on.unit === u && on.cause === k) + '" aria-label="' + esc(u + ' ' + label(k) + ' ' + c + '문항') + '"' + st + '>' + body + '</button>' : '<span class="in-c"' + st + '>' + body + '</span>') + '</td>'; }).join('')
    + (all ? '<td class="num">' + (() => { const L = all.filter(i => (i.unit || '단원 없음') === u); return Math.round(100 * L.filter(i => !i.miss).length / L.length); })() + '%</td>' : '') + '</tr>').join('') + '</tbody></table></div>';
}

/* ───────── 오늘 ───────── */
let group = '';
export function home(R) {   // {top: 반별 평균, body: 먼저 볼 학생 + 틀린 까닭}
  if (!R.length) return {top: '', body: ''};
  const G = [...new Set(R.map(r => r.e.group))].sort((a, b) => a.localeCompare(b, 'ko'));
  if (group && !G.includes(group)) group = '';
  const top = '<section class="in-rg">' + G.map(g => {
    const T = [...new Map(R.filter(r => r.e.group === g).map(r => [r.exam, r.e])).values()].slice(-8), S = T.map(e => R.filter(r => r.exam === e.id).map(r => r.pct));
    const V = S.map(avg), low = S.map(a => Math.min(...a)), W = 380, H = 150, x = i => T.length > 1 ? i * W / (T.length - 1) : W, y = v => H - 22 - v * 1.2, d = V.length > 1 ? V.at(-1) - V.at(-2) : 0;
    const path = A => A.map((v, i) => x(i) + ',' + y(v)).join('L'), area = A => 'M' + path(A) + 'L' + W + ',' + (H - 22) + 'L0,' + (H - 22) + 'Z';
    return '<div><div class="in-rh"><b>' + esc(g) + '</b><span class="n">' + V.at(-1) + '</span><span class="num ' + (d < 0 ? 'is-bad' : 'is-ok') + '">' + (d ? (d > 0 ? '+' : '−') + Math.abs(d) : '') + '</span></div>'
      + (T.length > 1 ? '<svg viewBox="-4 0 ' + (W + 8) + ' ' + H + '" role="img" aria-label="' + esc(g + ' 평균 ' + V.join(', ')) + '"><path d="' + area(V) + '" fill="#D9CFBB"/><path d="' + area(low) + '" fill="#BFB196"/><path d="M' + path(V) + '" class="in-ln"/><circle cx="' + W + '" cy="' + y(V.at(-1)) + '" r="4" fill="var(--accent)"/>'
        + T.map((e, i) => i === 0 || i === T.length - 1 || (T.length > 5 && i === Math.floor(T.length / 2)) ? '<text x="' + x(i) + '" y="' + (H - 5) + '" text-anchor="' + (i === 0 ? 'start' : i === T.length - 1 ? 'end' : 'middle') + '">' + md(e.day) + '</text>' : '').join('') + '</svg>' : '') + '</div>';
  }).join('') + '</section>';
  const who = [...new Set(R.map(r => r.student))].map(id => {
    const L = R.filter(r => r.student === id), now = L.slice(-3), old = L.slice(-6, -3), M = misses(now), why = [];
    const drop = old.length ? avg(old.map(r => r.pct)) - avg(now.map(r => r.pct)) : 0, best = KEYS.filter(k => k !== '시간').map(k => [k, count(M, k)]).sort((a, b) => b[1] - a[1])[0], late = count(M, '시간');
    if (drop >= 10) why.push('평균 ' + drop + '점 내려감'); if (late >= 2) why.push('시간이 모자라 못 푼 문항 ' + late); if (best[1] >= 3) why.push(label(best[0]) + ' ' + best[1] + '문항');
    return {id, name: L[0].name, groups: L[0].groups, why, w: Math.max(0, drop) * 2 + late * 4 + best[1] * 3};
  }).filter(s => s.why.length).sort((a, b) => b.w - a.w).slice(0, 6);
  const F = R.filter(r => !group || r.e.group === group), M = misses(F), open = count(M, '');
  return {top, body: (who.length ? '<section><h2 class="h2">먼저 볼 학생</h2><ol class="in-who">' + who.map(s => '<li><a href="#counsel/' + esc(s.id) + '"><b>' + esc(s.name) + '</b><span class="lab">' + esc(s.groups.join(' · ')) + '</span><span>' + esc(s.why.join(' · ')) + '</span></a></li>').join('') + '</ol></section>' : '')
    + (M.length ? '<section id="in-why"><div class="sec-hd"><h2 class="h2">틀린 까닭</h2>' + (G.length > 1 ? seg([['', '전체'], ...G.map(g => [g, g])], group, 'ingroup') : '') + '</div>' + matrix(M) + (open ? '<p class="lab">미정 ' + open + '문항</p>' : '') + '</section>' : '')};
}
export const setGroup = g => { group = g; };
export const seg = (L, on, op) => '<div class="in-seg" role="group">' + L.map(([k, l]) => '<button type="button" data-do="' + op + ':' + esc(k) + '" aria-pressed="' + (k === on) + '">' + esc(l) + '</button>').join('') + '</div>';

/* ───────── 시험 결과: 문항별 까닭 ───────── */
const who = s => s.name + '|' + (s.nickname || '');
export async function attach(r, exams) {   // 결과의 학생마다 why(문항 → 까닭)를 붙인다. 실패하면 결과는 전처럼 나온다
  let L = null; try { L = await insight('exam', {exams}); } catch { /* 남의 시험 등 */ }
  const by = new Map((L || []).map(x => [who(x), x]));
  for (const s of r.students) { const x = by.get(who(s)); s.id = x?.student || null; s.why = new Map((x?.misses || []).map(m => [m.n, m])); }
  r.why = !!L && r.students.some(s => s.wrong.length);
}
export const cross = (s, it) => { const m = s.why?.get(it.n); return '<td class="q x"' + (m?.cause ? ' style="color:' + color(m.cause) + '"' : '') + ' title="' + it.n + '번' + (m ? ' ' + esc(answer(it.format, m.ans)) + ' · ' + label(m.cause) : ' 틀림') + '">' + (s.fix ? '<button type="button" class="x-fixb" data-do="fix:' + s.fix.student + ':' + it.n + '" aria-label="' + esc(s.name) + ' ' + it.n + '번 정답 처리">✕</button>' : '✕') + '</td>'; };
// 강사가 정답 처리한 문항: 맞은 표시에 색을 넣고, 누르면 되돌린다
export const circle = (s, it) => s.fix?.fixed.includes(it.n) ? '<td class="q o fixed" title="' + it.n + '번 정답 처리함"><button type="button" class="x-fixb" data-do="unfix:' + s.fix.student + ':' + it.n + '" aria-label="' + esc(s.name) + ' ' + it.n + '번 정답 처리 되돌리기">○</button></td>' : '<td class="q o">○</td>';
export async function attachFix(r, exams) {   // 학생마다 정답 처리할 자리(시험·학생)를 붙인다. 이름과 닉네임이 겹치거나 서버가 준비되지 않았으면 누르는 자리가 없다
  const L = (await Promise.all(exams.map(exam => rpc('mm_answer_fix', 'list', {exam}).catch(() => [])))).flat(), n = {};
  for (const x of L) n[who(x)] = (n[who(x)] || 0) + 1;
  const one = new Map(L.map(x => [who(x), x]));
  for (const s of r.students) s.fix = n[who(s)] === 1 ? one.get(who(s)) : null;
}
export function causeTable(r, on) {   // 문항 × 까닭. 칸을 누르면 그 학생들이 바로 아래에 나온다
  if (!r.why) return '';
  const C = [...KEYS, ''], T = r.items.map(it => ({it, L: r.students.filter(s => s.wrong.includes(it.n)).map(s => ({s, m: s.why.get(it.n) || {ans: '', cause: null}}))})).filter(t => t.L.length);
  const top = Math.max(1, ...T.flatMap(t => C.map(k => t.L.filter(x => (x.m.cause || '') === k).length)));
  return '<section id="x-why"><h2 class="h2">문항별 틀린 까닭</h2><div class="wrap"><table class="in-mx in-ix"><thead><tr><th scope="col">문항</th>' + C.map(k => '<th scope="col">' + label(k) + '</th>').join('') + '<th scope="col">많이 나온 오답</th></tr></thead><tbody>' + T.map(({it, L}) => {
    const wrong = new Map(); for (const x of L) wrong.set(x.m.ans, (wrong.get(x.m.ans) || 0) + 1);
    const pick = on && on.n === it.n ? L.filter(x => (x.m.cause || '') === on.k) : [];
    return '<tr><th scope="row"><span class="num">' + it.n + '</span> ' + esc(it.kind || '') + '</th>' + C.map(k => { const c = L.filter(x => (x.m.cause || '') === k).length, a = 0.18 + 0.72 * c / top;
      return '<td>' + (c ? '<button type="button" class="in-c" data-do="why:' + it.n + ':' + k + '" aria-expanded="' + !!(on && on.n === it.n && on.k === k) + '" aria-label="' + it.n + '번 ' + label(k) + ' ' + c + '명" style="background:' + rgba(color(k), a) + ';color:' + (a > 0.62 ? '#FFF' : 'var(--ink)') + '">' + c + '</button>' : '<span class="in-c"></span>') + '</td>'; }).join('')
      + '<td class="in-ans num">' + [...wrong].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([v, c]) => esc(answer(it.format, v)) + ' <span class="lab">' + c + '명</span>').join(', ') + '</td></tr>'
      + (pick.length ? '<tr class="in-pk"><td colspan="' + (C.length + 2) + '">' + pick.map(x => (x.s.id ? '<a href="#counsel/' + esc(x.s.id) + '">' + esc(x.s.name) + '</a>' : esc(x.s.name)) + ' <span class="num lab">' + esc(answer(it.format, x.m.ans)) + '</span>').map(h => '<span>' + h + '</span>').join('') + '</td></tr>' : ''); }).join('') + '</tbody></table></div></section>';
}

/* ───────── 상담: 학생 한 명의 약점 ───────── */
export const STEP = {wait: '기다림', hold: '단원 정해야 함', making: '만드는 중', check: '확인할 것', sent: '보냄'};
export function weakness(box, id, {say, write, alive}) {
  let R = null, span = 5, f = {unit: '', cause: null}, shown = '', how = 'pdf';
  const asked = new Map();   // 학습지 요청이 어디까지 왔는지
  const picked = new Map(), done = new Set();   // 오늘 이야기한 문항, 다음까지 할 일
  const cut = () => span ? R.slice(-span) : R;
  function types(M) { const type = new Map(); for (const i of M) if (i.type && i.miss.cause !== '시간') type.set(i.type, (type.get(i.type) || 0) + 1); return [...type].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t]) => t); }
  const key = i => i.exam + '/' + i.n, open = i => asked.has(key(i)) && asked.get(key(i)) !== 'sent';
  function wanted(M) {   // 담은 문항 + 체크한 유형마다 가장 최근에 틀린 문항 하나. 문항마다 같은 유형 5문항이 된다
    const L = [...picked.values()].filter(i => !open(i));
    for (const t of types(M)) if (done.has(t + ' 5문항') && !L.some(i => i.type === t)) { const S = M.filter(i => i.type === t && i.miss.cause !== '시간'); if (!S.some(open)) L.push(S.at(-1)); }
    return L.slice(0, 4);   // 학습지 한 부는 20문항까지(sheet_station MOST)
  }
  function plans(M) {
    const L = types(M).map(t => t + ' 5문항'), n = k => count(M, k);
    if (n('해석') >= 2) L.push('조건에 밑줄 긋고 식으로 옮겨 쓰기'); if (n('경우') >= 2) L.push('경우를 먼저 적고 풀기'); if (n('계산') >= 2) L.push('계산 줄마다 한 번 더 확인하기'); if (n('시간') >= 2) L.push('막히면 3분 안에 다음 문항으로');
    return L;
  }
  function draw() {
    if (!R.length) { box.innerHTML = ''; return; }
    const C = cut(), prev = span ? R.slice(-span * 2, -span) : [], all = C.flatMap(r => r.items), M = misses(C), PM = misses(prev), units = [...new Set(M.map(i => i.unit || '단원 없음'))];
    const solved = all.filter(i => !(i.miss && (i.miss.ans === '' || i.miss.cause === '시간'))).length, late = count(M, '시간'), calc = count(M, '계산'), open = count(M, ''), n = v => '<span class="num">' + v + '</span>';
    const kpi = (t, v, u, cls = '') => '<div><dt>' + t + '</dt><dd class="' + cls + '">' + v + '<small>' + u + '</small></dd></div>';
    const parts = [...KEYS, ''].map(k => [k, count(M, k), prev.length === C.length && k ? count(M, k) - count(PM, k) : 0]).filter(p => p[1]);
    const rate = L => L.length ? Math.round(100 * L.filter(i => !i.miss).length / L.length) : null;
    const len = Math.max(...C.map(r => r.items.length)), a = Math.round(len * 0.4), b = Math.round(len * 0.7), row = (t, L, x = '') => L.length ? '<div class="in-b"><span>' + t + '</span><i><b style="width:' + rate(L) + '%"></b></i><span class="num">' + rate(L) + '%' + x + '</span></div>' : '';
    const third = (from, to) => { const L = all.filter(i => i.n > from && i.n <= to), z = L.filter(i => i.miss?.ans === '').length; return row(from + 1 + '~' + to + '번', L, z ? ' <em>빈칸 ' + z + '</em>' : ''); };
    const lv = [['적음', [0, 1]], ['보통', [2]], ['많음', [3]]].map(([t, v]) => row(t, all.filter(i => v.includes(i.calc)))).join('');
    const L = M.filter(i => (f.cause == null || (i.miss.cause || '') === f.cause) && (!f.unit || (i.unit || '단원 없음') === f.unit)).reverse(), todo = plans(M), want = wanted(M), wait = [...asked].filter(([k, s]) => s !== 'sent' && find(k));
    box.innerHTML = '<div class="in-hd">' + seg([['3', '최근 3회'], ['5', '5회'], ['0', '전체']], String(span), 'inspan') + '<button type="button" class="tb ghost h40" data-do="inwith">' + (document.body.classList.contains('in-with') ? '돌아가기' : '학생과 같이 보기') + '</button><button type="button" class="tb ghost h40 in-staff" data-do="inweak">약점보완 번호 복사</button><a class="tb ghost h40 in-staff wk-link" href="#counsel/' + esc(id) + '/weak">약점 자세히</a><a class="tb ghost h40 in-staff wr-link" href="#report/weak/' + esc(id) + '">약점보고서</a></div>'
      + '<dl class="kpi-line in-kpi">' + kpi('평균', avg(C.map(r => r.pct)), '점') + kpi('틀린 문항', M.length, '/ ' + all.length) + kpi('계산 정확도', M.length && open === M.length ? '–' : Math.round(100 - 100 * calc / Math.max(1, solved)), M.length && open === M.length ? '' : '%') + kpi('시간 모자람', late, '문항', late ? 'warn' : '') + '</dl>'
      + (M.length ? '<section><h2 class="h2">틀린 까닭</h2><div class="in-bar">' + parts.map(([k, c]) => '<button type="button" data-do="incause:' + k + '" aria-pressed="' + (f.cause === k && !f.unit) + '" style="flex:' + c + ';background:' + color(k) + '">' + (c / M.length > 0.13 ? label(k) + ' ' : '') + c + '</button>').join('') + '</div><p class="in-key">' + parts.map(([k, c, d]) => '<span><i style="background:' + color(k) + '"></i>' + label(k) + ' ' + n(c) + (d ? ' <span class="num ' + (d > 0 ? 'is-bad' : 'is-ok') + '">' + (d > 0 ? '+' : '−') + Math.abs(d) + '</span>' : '') + '</span>').join('') + '</p></section>'
        + '<section><h2 class="h2">단원별</h2>' + matrix(M, all, f) + '</section>' : '')
      + '<div class="in-two"><section><h2 class="h2">번호별 정답률</h2>' + third(0, a) + third(a, b) + third(b, len) + '</section>'
      + (lv ? '<section><h2 class="h2">계산량별 정답률</h2>' + lv + '</section>' : '') + '</div>'
      + (M.length ? '<section><div class="sec-hd"><h2 class="h2">틀린 문항 ' + L.length + '</h2>' + (f.cause != null || f.unit ? '<button type="button" class="x-link" data-do="incause:*">모두 보기</button>' : '') + '</div><ul class="in-list">' + L.map(i => { const k = i.exam + '/' + i.n;
        return '<li><span class="num lab">' + md(i.day) + ' ' + i.n + '번</span><button type="button" class="in-t" data-do="inopen:' + k + '" aria-expanded="' + (shown === k) + '">' + esc(i.type || i.unit || i.title) + '' + (asked.has(k) ? ' <span class="lab">학습지 ' + STEP[asked.get(k)] + '</span>' : '') + '</button><span class="num in-a"><span class="is-bad">' + esc(answer(i.format, i.miss.ans)) + '</span> → ' + esc(answer(i.format, i.key)) + '</span>'
          + '<select data-cause="' + k + '" aria-label="' + md(i.day) + ' ' + i.n + '번 틀린 까닭" style="color:' + color(i.miss.cause) + '"><option value="">미정</option>' + KEYS.map(c => '<option value="' + c + '"' + (i.miss.cause === c ? ' selected' : '') + '>' + label(c) + '</option>').join('') + '</select><button type="button" class="tb ghost" data-do="inpick:' + k + '" aria-pressed="' + picked.has(k) + '">' + (picked.has(k) ? '담음' : '담기') + '</button>' + (shown === k ? '<div class="in-q" id="in-q"></div>' : '') + '</li>'; }).join('') + '</ul></section>' : '')
      + (todo.length || picked.size || wait.length ? '<section class="in-next"><h2 class="h2">다음까지</h2>' + todo.map((t, j) => '<label><input type="checkbox" data-todo="' + esc(t) + '"' + (done.has(t) ? ' checked' : '') + '> ' + esc(t) + '</label>').join('') + (picked.size ? '<p class="lab">담은 문항 ' + [...picked.values()].map(i => md(i.day) + ' ' + i.n + '번').join(', ') + '</p>' : '') + (wait.length ? '<p class="lab">학습지 ' + wait.map(([k, s]) => { const i = find(k); return esc(i.type || i.unit || '') + ' ' + STEP[s]; }).join(', ') + ' <a class="x-link" href="#today">오늘에서 보기</a></p>' : '')
        + '<div class="in-go">' + (want.length ? seg([['pdf', '파일로'], ['print', '출력해서']], how, 'inhow') + '<button type="button" class="tb h40" data-do="insheet">학습지 ' + want.length * 5 + '문항 요청</button>' : '') + '<button type="button" class="tb ghost h40 in-staff" data-do="inwrite">상담 기록에 넣기</button></div></section>' : '');
    if (shown) stem();
    box.units = units;
  }
  async function stem() {
    const i = find(shown), q = box.querySelector('#in-q'); if (!i || !q) return;
    try { const p = i.owner + '/' + i.exam + '/', u = await fileLink(p + (i.original?.phone ? 'q' + i.n + '.png' : 'paper.pdf')); if (q.isConnected) q.innerHTML = i.original?.phone ? '<img alt="' + i.n + '번 문항" src="' + esc(u) + '">' : '<a class="x-link" target="_blank" rel="noopener" href="' + esc(u) + '#page=' + (i.original?.page || 1) + '">시험지 열기</a>'; } catch { q.textContent = '문항을 열지 못했습니다.'; }
  }
  const find = k => { const [e, n] = k.split('/'); return R.find(r => r.exam === e)?.items.find(i => i.n === Number(n)); };
  box.onchange = async e => {
    const t = e.target; e.stopPropagation();
    if (t.dataset.todo) { t.checked ? done.add(t.dataset.todo) : done.delete(t.dataset.todo); const v = t.dataset.todo; draw(); [...box.querySelectorAll('[data-todo]')].find(x => x.dataset.todo === v)?.focus({preventScroll: true}); return; }
    if (!t.dataset.cause) return;
    const i = find(t.dataset.cause), was = {...i.miss}; t.disabled = true;
    try { await insight('cause', {exam: i.exam, student: id, n: i.n, cause: t.value}); i.miss = {...i.miss, cause: t.value || null, by: '강사'}; } catch (err) { i.miss = was; say(err.message, {err: true}); }
    if (alive()) draw();
  };
  const actions = {
    inspan: v => { span = Number(v); f = {unit: '', cause: null}; draw(); },
    incause: k => { f = k === '*' || (f.cause === k && !f.unit) ? {unit: '', cause: null} : {unit: '', cause: k}; draw(); },
    cell: v => { const [u, k] = v.split('-'), unit = box.units[u]; f = f.unit === unit && f.cause === k ? {unit: '', cause: null} : {unit, cause: k}; draw(); },
    inopen: k => { shown = shown === k ? '' : k; draw(); },
    inpick: k => { picked.has(k) ? picked.delete(k) : picked.set(k, find(k)); draw(); },
    inhow: v => { how = v; draw(); },
    insheet: async () => {
      const L = wanted(misses(cut())), ids = await insight('sheet', {student: id, how, items: L.map(i => ({exam: i.exam, n: i.n}))}); await sync();
      say('학습지 요청에 넣었습니다. 오늘 화면에서 만듭니다.', {err: false, undo: async () => { await insight('sheet-undo', {ids}); await sync(); }});
    },
    inwith: () => { document.body.classList.toggle('in-with'); draw(); scrollTo(0, 0); },
    inweak: async () => {   // 세션에 붙여 넣을 말. 번호만 들어가고 이름은 넣지 않는다
      try { const t = '약점보완 ' + (await rpc('mm_weakness', 'code', {student: id})).code; await navigator.clipboard.writeText(t).then(() => say(t + ' 복사함'), () => say(t)); } catch (err) { say(err.message, {err: true}); }
    },
    inwrite: () => write({body: picked.size ? '문항: ' + [...picked.values()].map(i => md(i.day) + ' ' + i.n + '번 ' + (i.type || i.unit || '') + (i.miss.cause ? '(' + label(i.miss.cause) + ')' : '')).join(', ') + '\n' : '', todo: [...done].join(', ').slice(0, 200)}),
  };
  const marks = d => { asked.clear(); for (const a of d.asks || []) asked.set(a.exam + '/' + a.n, a.state); };
  const sync = async () => { const d = await insight('misses', {student: id}); navCounts(true); if (!alive()) return; marks(d); R = shape(d); draw(); };
  insight('misses', {student: id}).then(d => { if (!alive()) return; R = shape(d); marks(d); how = d.how || 'pdf'; if (R.length < 5) span = 0; draw(); }).catch(() => { if (alive()) box.innerHTML = ''; });
  return actions;
}

/* ───────── 시험: 문항 태그 ───────── */
const AX = [['I', '해석'], ['B', '분기'], ['P', '관점'], ['T', '함정'], ['C', '계산']];
export async function tags(view, id, ctx, say) {
  let d; try { d = await insight('tags', {exam: id}); } catch (e) { if (ctx.alive()) view.innerHTML = '<div class="x"><a class="back" href="#exam/' + esc(id) + '">‹ 시험 결과</a><p class="x-p">' + esc(e.message) + '</p></div>'; return; }
  if (!ctx.alive()) return;
  const T = d.items.map(i => ({...i, axes: {...i.axes}, traps: {...i.traps}})); let dirty = false;
  const draw = () => {
    view.innerHTML = '<div class="x"><a class="back" href="#exam/' + esc(id) + '">‹ 시험 결과</a><div class="pc-title"><h1>' + esc(d.title) + '</h1><span class="sum">' + esc(d.group) + ' · 문항 태그' + (d.checked && !dirty ? ' · 확인함' : '') + '</span><span class="x-acts x-right"><button type="button" class="tb" data-do="save">태그 확정</button></span></div>'
      + '<div class="wrap"><table class="t in-tags"><thead><tr><th>문항</th><th>유형</th>' + AX.map(a => '<th>' + a[1] + '</th>').join('') + '<th>정답</th><th>예상 오답과 까닭</th></tr></thead><tbody>' + T.map((i, x) => {
        const vals = [...new Set([...Object.keys(i.traps), ...Object.entries(i.answers).sort((a, b) => b[1] - a[1]).map(a => a[0])])].filter(v => v !== i.answer).slice(0, 8);
        return '<tr><th scope="row" class="num">' + i.n + '</th><td>' + esc(i.type || i.unit || '') + '</td>' + AX.map(([k, l]) => '<td><button type="button" class="in-dot" data-do="axis:' + x + '-' + k + '" aria-label="' + i.n + '번 ' + l + ' ' + (i.axes[k] ?? '없음') + '">' + (i.axes[k] == null ? '–' : [1, 2, 3].map(v => '<i class="' + (v <= i.axes[k] ? 'on' : '') + '"></i>').join('')) + '</button></td>').join('')
          + '<td class="num">' + esc(answer(i.format, i.answer)) + '</td><td class="in-traps">' + vals.map(v => '<label><span class="num">' + esc(answer(i.format, v)) + '</span>' + (i.answers[v] ? '<span class="lab">' + i.answers[v] + '명</span>' : '') + '<select data-trap="' + x + '|' + esc(v) + '" aria-label="' + i.n + '번 ' + esc(v) + '의 까닭"><option value="">미정</option>' + KEYS.map(k => '<option value="' + k + '"' + (i.traps[v] === k ? ' selected' : '') + '>' + label(k) + '</option>').join('') + '</select></label>').join('')
          + (i.format === 'choice' || vals.length < 8 ? '<input class="in-add" data-add="' + x + '" inputmode="numeric" maxlength="7" placeholder="오답" aria-label="' + i.n + '번 예상 오답 더하기">' : '') + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
  };
  draw();
  view.onclick = async e => {
    const b = e.target.closest('[data-do]'); if (!b || b.disabled) return; const [op, v] = b.dataset.do.split(':');
    if (op === 'axis') { const [x, k] = v.split('-'), c = T[x].axes[k]; if (c === 3) delete T[x].axes[k]; else T[x].axes[k] = c == null ? 0 : c + 1; dirty = true; draw(); view.querySelector('[data-do="axis:' + v + '"]').focus(); }
    if (op === 'save') { b.disabled = true; try { await insight('tags-save', {exam: id, items: T.map(i => ({n: i.n, axes: i.axes, traps: Object.fromEntries(Object.entries(i.traps).filter(([, k]) => k))}))}); d.checked = true; dirty = false; if (ctx.alive()) draw(); say('태그를 확정했습니다.', {err: false}); } catch (err) { b.disabled = false; say(err.message, {err: true}); } }
  };
  view.onchange = e => {
    const t = e.target;
    if (t.dataset.trap) { const j = t.dataset.trap.indexOf('|'); T[t.dataset.trap.slice(0, j)].traps[t.dataset.trap.slice(j + 1)] = t.value; dirty = true; }
    if (t.dataset.add) { const v = t.value.trim(), i = T[t.dataset.add]; if (!/^-?\d{1,6}$/.test(v) || v === i.answer) { say('정답이 아닌 숫자를 적어 주세요.', {err: true}); return; } i.traps[v] ||= ''; dirty = true; draw(); }
  };
  view.onsubmit = null;
}
