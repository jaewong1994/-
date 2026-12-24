// MM 학습실 학생 화면(C안). 셸(school.js)이 studentScreen·leaveScreen·clearPrivate 를 부른다.
// 탭: 도시(#city·#home) · 시험(#exam) · 개념서(#books) · 요청(#requests) · 더보기(#more). 순공(#study)은 홈의 '순공 시작'으로 들어간다.
// 그 밖: omr/result/recovery/notes(시험), books(나만의 개념서)/book(길눈 전자책)(개념서), rank/requests/schedule/nickname/report(더보기), videos(수업), study/black(검은 화면)
import {esc, say, go, button, events, form, who, api, classroom, rpc, academyEvents, logout, refreshMe} from './school.js';
import {kstToday, ddayLabel, dateLabel, merged, headline, addMyEvent, removeMyEvent} from './dday.js';
import {hm, N, day, shared, followup, nb, total, head, empty, prog} from './st_util.js';
import {lessonStrip} from './st_media.js';
import * as study from './st_study.js';
import * as ask from './st_request.js';

/* ───────── 마이시티: 도시별 완성 시간(서울 144 · 리우 144 · 파리 120, 되풀이)과 명소가 열리는 시간 ───────── */
const CITY_HOURS = [144, 144, 120];
const CITY_MARKS = [[10, 36, 79, 143], [10, 36, 79, 143], [8, 30, 65, 119]];
const DIORAMA = '/mm/city/diorama.html';
export function cityOf(seconds) {
  let h = seconds / 3600, n = 1;
  if (!CITY_HOURS) return {n: 1, h, full: null, marks: null};
  while (h >= CITY_HOURS[(n - 1) % CITY_HOURS.length]) { h -= CITY_HOURS[(n - 1) % CITY_HOURS.length]; n++; }
  return {n, h, full: CITY_HOURS[(n - 1) % CITY_HOURS.length], marks: CITY_MARKS[(n - 1) % CITY_MARKS.length]};
}
// 점 6개(시작 · 명소 넷 · 완성) 사이를 같은 간격으로 편 진행 비율과 다음 점까지 남은 초
function cityProgress(c) {
  if (!c.full) return {ratio: null, left: null};
  const stops = [0, ...c.marks, c.full], i = Math.min(4, stops.findIndex((x, k) => k < 5 && c.h < stops[k + 1]));
  return {ratio: (i + (c.h - stops[i]) / (stops[i + 1] - stops[i])) / 5, left: Math.max(0, Math.ceil((stops[i + 1] - c.h) * 3600)), last: i === 4};
}
let dioramaOk = null;
async function hasDiorama() {
  if (dioramaOk === null) {
    try {
      const r = await fetch(DIORAMA, {method: 'HEAD', redirect: 'manual', cache: 'no-store'});
      dioramaOk = r.ok || (r.status !== 404 && (await fetch(DIORAMA, {redirect: 'manual'})).ok);   // HEAD를 받지 않는 서버는 GET으로 한 번 더 본다
    } catch { dioramaOk = false; }
  }
  return dioramaOk;
}
const soft = (p, fallback) => p.catch(() => fallback);
const cityName = (town, s, c) => town.towns?.find(t => t.n === c.n - 1)?.name || town.towns?.[0]?.name || s.nickname + '시';

/* ───────── 셸 계약 ───────── */
let cleanups = [];
export async function leaveScreen() {
  for (const f of cleanups.splice(0)) { try { f(); } catch {} }
  return study.leave();
}
export function clearPrivate() {
  try { localStorage.removeItem('mm.myEvents'); } catch {}
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith('mm.omr.')) sessionStorage.removeItem(k); } catch {}
  study.clearLog(); study.stop(); ask.resetRequests();
  for (const f of cleanups.splice(0)) { try { f(); } catch {} }
  import('./st_papers.js').then(m => m.clearPdfs()).catch(() => {});
  import('./st_exam.js').then(m => m.resetNotes()).catch(() => {});
  import('./st_cache.js').then(m => m.resetPrefetch()).catch(() => {});
}

export async function studentScreen(view, path, alive) {
  const [page, id] = path.split('/');
  if (page === 'videos') { const m = await import('./st_media.js'); return m.videos(view, path, alive); }
  import('./st_cache.js').then(m => m.prefetch()).catch(() => {});   // 첫 접속: 개념서 목록·전자책 목차·내 개념 PDF 미리 받기
  // 개념서·전자책은 학습실 상태(state)를 기다리지 않는다(누를 때마다 RPC 하나 덜 부른다)
  if (page === 'books') { const m = await import('./st_books.js'); if (!alive()) return; return id === 'new' ? m.books(view, alive, true) : id ? m.book(view, id, alive) : m.books(view, alive); }
  if (page === 'book') { const m = await import('./st_media.js'); if (!alive()) return; const off = await m.book(view, alive, id); if (off) cleanups.push(off); return; }
  if (path !== 'study/black') ask.watch();   // 요청 탭 숫자(도착한 학습지)
  const s = await classroom('state'); if (!alive()) return;
  if (page === 'exam') return examList(view, s);
  if (page === 'omr' || page === 'result') {
    const e = s.exams.find(x => x.id === id); if (!e) return go('exam');
    const m = await import('./st_exam.js'); if (!alive()) return;
    return e.score == null ? (page === 'omr' ? m.omr(view, e, s) : go('omr/' + id)) : m.result(view, e, s, alive);
  }
  if (page === 'recovery') {
    const m = await import('./st_exam.js'); if (!alive()) return;
    const e = s.exams.find(x => x.id === id && x.score != null && x.wrong?.length);
    return e ? m.recovery(view, e, alive) : id ? go('recovery') : m.recoveryList(view, s);
  }
  if (page === 'notes') { const m = await import('./st_exam.js'); return alive() && m.notebook(view, alive); }
  if (page === 'requests') { cleanups.push(ask.leaveRequests); return ask.requests(view, s, alive); }
  if (page === 'study') {
    const town = id === 'black' ? {} : await soft(rpc('mm_city', 'get'), {}); if (!alive()) return;
    const c = cityOf(s.seconds), p = cityProgress(c);
    return study.screen(view, s, alive, id, {name: cityName(town, s, c), ratio: p.ratio, left: p.left, label: p.last ? '도시 완성까지' : '다음 명소까지'});
  }
  if (page === 'rank') return rank(view, s, alive, id === 'day' ? 'day' : 'week');
  if (page === 'stats') return stats(view, s, alive);
  if (page === 'more') return more(view, s);
  if (page === 'nickname') return nickname(view, s);
  if (page === 'schedule') return schedule(view, alive);
  if (page === 'report') return id === 'weak' ? weakReport(view, alive) : report(view, s, alive);
  if (page === 'city' && id === 'name') return cityRename(view, s, alive);
  return city(view, s, alive);
}

/* ───────── 도시(홈) ───────── */
// 이번 주 산행(2026-12-20 D안): 교재 이름 길눈·오름·능선·정상을 이번 주 순공 단계로 쓴다. 기준 시간은 여기서만 바꾼다.
const TRAIL = [['길눈', 0], ['오름', 10], ['능선', 20], ['정상', 30]];
const RIDGE = '<svg class="st-ridge" viewBox="0 0 390 60" preserveAspectRatio="none" aria-hidden="true"><circle cx="300" cy="24" r="10"/><path class="r1" d="M0 42 L40 24 L80 36 L130 14 L180 32 L230 18 L290 34 L340 20 L390 32 L390 60 L0 60Z"/><path class="r2" d="M0 52 L60 36 L110 48 L170 30 L220 46 L280 32 L330 48 L390 40 L390 60 L0 60Z"/></svg>';
function trail(sec) {
  const h = sec / 3600, last = TRAIL[TRAIL.length - 1][1], k = TRAIL.filter(t => h >= t[1]).length - 1, next = TRAIL[k + 1];
  const ratio = Math.min(1, h / last);
  return '<div class="st-trail" role="img" aria-label="이번 주 산행 ' + TRAIL[k][0] + ' 구간"><div class="st-trail-hd"><span>이번 주 산행</span><span>' + (next ? next[0] + '까지 <b class="num">' + hm(Math.ceil((next[1] - h) * 3600)) + '</b>' : '정상 도착') + '</span></div>'
    + '<div class="st-trail-line"><i style="width:' + (ratio * 100).toFixed(1) + '%"></i></div><div class="st-trail-st">'
    + TRAIL.map((t, i) => '<span class="' + (i <= k ? 'on' : '') + (i === k ? ' now' : '') + '"><i></i>' + t[0] + '</span>').join('') + '</div></div>';
}
/* 분당 날씨(기상청): 비·눈·흐림을 도시 그림에 넘긴다. 못 받으면 빈칸이고 도시는 계절대로 보인다 */
let sky = null;
function weather() {
  if (!sky || Date.now() - sky.at > 6e5) sky = {at: Date.now(), p: soft(api('weather'), {})};
  return Promise.race([sky.p, new Promise(r => setTimeout(r, 1500, {}))]).then(r => ['clear', 'cloud', 'rain', 'sleet', 'snow'].includes(r?.w) ? r.w : '');
}
async function city(view, s, alive) {
  const [town, week, podium, academy, dio, live, mis, req, wx, les] = await Promise.all([soft(rpc('mm_city', 'get'), {towns: [], gifts: []}), soft(classroom('study-board', {period: 'week'}), []),
    soft(followup('podium'), []), academyEvents(), hasDiorama(), soft(rpc('mm_study', 'live'), []), soft(rpc('mm_study', 'missions'), null), soft(ask.load(), null), weather(), soft(rpc('mm_lesson', 'home'), null)]);
  if (!alive()) return;
  const c = cityOf(s.seconds), p = cityProgress(c), name = cityName(town, s, c), gifts = town.gifts || [], perfect = gifts.filter(g => g.perfect).length;
  const all = merged(academy), main = headline(all), next = all.find(e => e.dday >= 0 && e !== main), mine = week.find(r => r.id === s.id), open = s.exams.filter(e => e.score == null);
  const sun = all.find(e => e.kind === 'suneung' && e.dday >= 0), on = new Set((live || []).map(r => r.id));
  const src = DIORAMA + '?h=' + c.h.toFixed(1) + '&city=' + c.n + '&g=' + gifts.length + '&name=' + encodeURIComponent(name)
    + '&stars=' + (mis?.stars || 0) + '&bloom=' + (mis?.bloom || 0) + '&ace=' + perfect + (sun ? '&dd=' + sun.dday : '') + (wx ? '&wx=' + wx : '');
  const avg = week.length ? week.reduce((a, r) => a + r.seconds, 0) / week.length : 0, gap = (mine?.seconds || 0) - avg;
  const top = week.filter(r => r.rank <= 3).slice(0, 3), showMe = mine && !top.includes(mine);
  const row = (r, last) => '<div class="li h30' + (last ? ' last' : '') + (r.id === s.id ? ' is-me' : '') + '"><span class="rank num">' + r.rank + '</span><span class="grow">' + esc(r.nickname) + '시' + (r.id === s.id ? ' (나)' : '') + (on.has(r.id) ? liveDot : '') + '</span><span class="num">' + hm(r.seconds) + '</span></div>';
  view.innerHTML = '<div class="st-top"><a class="st-dday" href="#schedule">' + RIDGE + (main ? '<span class="st-dd-main"><span class="grow st-dd-t">' + esc(main.title) + (main.tentative ? ' 예정' : '') + '<small>' + esc(dateLabel(main.day)) + '</small></span><b class="num">' + esc(ddayLabel(main.dday)) + '</b></span>'
      + (next ? '<span class="st-dd-next"><span class="grow">다음 일정 · ' + esc(next.title) + ' <small>' + esc(dateLabel(next.day)) + '</small></span><i class="num">' + esc(ddayLabel(next.dday)) + '</i></span>' : '')
      : '<span class="grow st-dd-t">일정 · 디데이</span>') + '</a><button type="button" class="st-help-b" data-do="help" aria-label="학습실 사용법">?</button></div>' + (les ? lessonStrip(les) : '') + ask.strip(req)
    + '<div class="city st-city">' + (dio ? '<iframe class="st-diorama" title="' + esc(name) + ' 도시 그림" src="' + esc(src) + '" loading="lazy"></iframe><button type="button" class="st-zoom" data-do="big" aria-label="도시 크게 보기">크게 보기</button>' : '<p class="lab st-city-wait">도시 그림은 곧 열려요.</p>')
    + '<div class="city-hd"><div><div class="h1">' + esc(name) + '</div><div class="lab">건물 ' + N(gifts.length) + '채 · 주민 ' + N(perfect) + '명</div></div><span class="lab">' + esc((s.groups || []).join(' · ')) + '</span></div></div>'
    + '<section class="sec first"><div class="sec-hd"><span class="sec-t">순공 ' + N(Math.floor(s.seconds / 3600)) + '시간' + (c.n > 1 ? ' · ' + N(c.n) + '번째 도시' : '') + '</span>'
    + (p.left != null ? '<span class="lab">' + N(hm(p.left)) + '</span>' : '') + '</div>' + (p.ratio != null ? prog(p.ratio) : '')
    + '<a class="link-s st-rename" href="#city/name">도시 이름 바꾸기</a></section>'
    + '<section class="sec st-today">' + trail(mine?.seconds || 0) + '<p class="st-today-l">오늘 순공</p><div class="st-today-n num">' + hm(s.daySeconds) + '</div>'
    + '<p class="lab st-today-w">이번 주 ' + N(hm(mine?.seconds || 0)) + (mine ? ' · ' + N(mine.rank) + '위 / ' + N(week.length) : '') + '</p>'
    + (week.length > 1 ? '<p class="lab st-avg">학원 평균 ' + N(hm(Math.round(avg))) + ' · 나 <b class="' + (gap >= 0 ? 'up' : 'down') + '">' + (gap >= 0 ? '+' : '−') + N(hm(Math.round(Math.abs(gap)))) + '</b></p>' : '')
    + '<div class="row st-today-b">' + button('순공 시작', 'start', 'btn lg') + button('검은 화면으로', 'black', 'link-s st-linkbtn') + '</div><a class="link-s st-stats-a" href="#stats">공부 기록 · 달력 보기</a></section>'
    + (mis ? missions(mis) : '')
    + '<section class="sec">' + (open.length ? '<p class="lab">낼 시험 · 내면 건물 1채, 만점이면 주민도 1명</p><div class="row sp st-gap"><div class="st-min"><div class="title-17">' + esc(open[0].title) + '</div><div class="lab">' + N(open[0].items.length) + '문항 · ' + esc(day(open[0].stamp))
      + (open.length > 1 ? ' · <a class="link-s" href="#exam">외 ' + (open.length - 1) + '개</a>' : '') + '</div></div><a class="btn ol md st-a" href="#omr/' + open[0].id + '">답 입력</a></div>'
      : '<div class="row sp"><span class="lab">지금 낼 시험이 없어요.</span><a class="link-s" href="#exam">지난 시험 보기</a></div>') + '</section>'
    + '<section class="sec"><div class="sec-hd"><span class="sec-t">이번 주 이웃 도시</span><span class="lab">' + ((live || []).length ? liveDot + '지금 ' + N(live.length) + '명 공부 중' : '월요일 0시부터 · 순공 기준') + '</span></div>'
    + (week.length ? '<a class="st-plain" href="#rank">' + top.map((r, i) => row(r, !showMe && i === top.length - 1)).join('') + (showMe ? row(mine, true) : '') + '</a>' : '<p class="lab st-note">이번 주 기록이 아직 없어요. 순공을 시작하면 순위에 들어가요.</p>') + '</section>'
    + (podium.length ? '<section class="sec"><div class="sec-hd"><span class="sec-t">가장 최근 시험</span><span class="lab">닉네임 순위</span></div>'
      + podium.map((r, i) => '<div class="li h30' + (i === podium.length - 1 ? ' last' : '') + (r.nickname === s.nickname ? ' is-me' : '') + '"><span class="rank num">' + r.rank + '</span><span class="grow">' + esc(r.nickname) + (r.nickname === s.nickname ? ' (나)' : '') + '</span></div>').join('') + '</section>' : '');
  const again = () => alive() && go('city');
  events(view, {...(req ? ask.actions(req, s, again) : {}), start() { study.wantStart(); go('study'); }, black() { study.wantStart(); go('study/black'); }, big() { bigCity(src + '&big=1', name); }, help: openHelp});
  departTrain(s.id, c.n, name); helpReady(); ask.weekly(req, s, again);
}
const liveDot = '<i class="st-live" title="지금 공부 중" aria-label="지금 공부 중"></i>';
// 이번 주 미션(서버가 월요일마다 새로 센다). 달성한 미션은 도시 하늘의 별로 남는다.
function missions(m) {
  const done = m.list.filter(x => x.done).length;
  return '<section class="sec st-mis"><div class="sec-hd"><span class="sec-t">이번 주 미션</span><span class="lab">' + N(done) + '/' + N(m.list.length) + ' · 모은 별 ' + N(m.stars) + '개</span></div>'
    + m.list.map(x => '<div class="st-mis-r' + (x.done ? ' done' : '') + '"><span class="grow">' + esc(x.title) + '</span><span class="num">' + (x.done ? '별 획득' : N(x.have) + '/' + N(x.need)) + '</span>'
      + '<i style="width:' + Math.round(100 * x.have / x.need) + '%"></i></div>').join('')
    + '<p class="lab st-note">미션을 이루면 내 도시 하늘에 별이 하나씩 떠요.</p></section>';
}
// 도시를 다 지어 다음 도시로 넘어가면, 그 도시를 처음 열 때 한 번 기차가 출발한다.
function departTrain(id, n, name) {
  const key = 'mm.cityN.' + id; let seen = 0;
  try { seen = +localStorage.getItem(key) || 0; localStorage.setItem(key, String(n)); } catch { return; }
  if (!seen || n <= seen || document.querySelector('.st-train')) return;
  const box = document.createElement('div'); box.className = 'st-train'; box.setAttribute('role', 'status');
  box.innerHTML = '<div class="st-train-sky"></div><div class="st-train-rail"></div><div class="st-train-car" aria-hidden="true"><b></b><i></i><i></i><i></i></div>'
    + '<p class="st-train-t">' + N(n - 1) + '번째 도시 완성!<small>다음 도시 ' + esc(name) + ' 출발</small></p>';
  box.onclick = () => box.remove(); document.body.append(box); setTimeout(() => box.remove(), 4200);
}
/* ───────── 공부 기록(달력·일·주·월) ───────── */
async function stats(view, s, alive) {
  const cal = await soft(rpc('mm_study', 'calendar'), {days: [], avgWeek: 0, today: kstToday()}); if (!alive()) return;
  const map = new Map(cal.days.map(r => [r.d, r.s])), today = cal.today || kstToday();
  const add = (d, k) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); };
  const dow = d => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;   // 월=0
  const monday = add(today, -dow(today)), W = 17, start = add(monday, -7 * (W - 1));
  const sum = (from, to) => { let t = 0; for (const [d, v] of map) if (d >= from && d <= to) t += v; return t; };
  const lv = v => !v ? 0 : v < 3600 ? 1 : v < 3 * 3600 ? 2 : v < 6 * 3600 ? 3 : 4;
  let grid = '';
  for (let w = 0; w < W; w++) { grid += '<div class="st-cal-w">';
    for (let k = 0; k < 7; k++) { const d = add(start, w * 7 + k), v = map.get(d) || 0, fut = d > today;
      grid += '<i class="l' + (fut ? 'x' : lv(v)) + (d === today ? ' now' : '') + '" title="' + d + ' ' + hm(v) + '"></i>'; }
    grid += '</div>'; }
  const month = today.slice(0, 8) + '01', days7 = [...Array(7)].map((_, i) => add(today, i - 6)), max7 = Math.max(3600, ...days7.map(d => map.get(d) || 0));
  const streak = (() => { let n = 0, d = map.get(today) ? today : add(today, -1); while (map.get(d)) { n++; d = add(d, -1); } return n; })();
  const stat = (k, v) => '<div class="st-stat"><span class="lab">' + k + '</span><b class="num">' + v + '</b></div>';
  view.innerHTML = head('공부 기록', '날마다 순공한 시간', 'city', '도시')
    + '<section class="sec"><div class="st-stats">' + stat('오늘', hm(map.get(today) || 0)) + stat('이번 주', hm(sum(monday, today))) + stat('이번 달', hm(sum(month, today))) + stat('연속', N(streak) + '일') + '</div>'
    + '<p class="lab st-note">학원 이번 주 평균 ' + N(hm(cal.avgWeek || 0)) + '</p></section>'
    + '<section class="sec"><div class="sec-hd"><span class="sec-t">최근 17주</span><span class="lab st-cal-key">적음 <i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> 많음</span></div>'
    + '<div class="st-cal"><div class="st-cal-d"><span>월</span><span></span><span>수</span><span></span><span>금</span><span></span><span>일</span></div>' + grid + '</div></section>'
    + '<section class="sec"><div class="sec-t">최근 7일</div><div class="st-bars">' + days7.map(d => { const v = map.get(d) || 0;
      return '<div class="st-bar"><span class="num">' + (v ? hm(v) : '') + '</span><i style="height:' + Math.round(100 * v / max7) + '%"></i><span class="lab">' + '월화수목금토일'[dow(d)] + '</span></div>'; }).join('') + '</div></section>'
    + '<p class="lab st-sub">새벽 2–6시는 밤샘을 켠 날만 들어가요 · 순위는 하루 16시간까지만 세요</p>';
}
/* 학습실 사용법: 홈 오른쪽 위 ? 단추로 연다. 닫기·Esc·뒤로 가기로 닫는다. 누르면 창부터 바로 열고, 내용은 홈을 연 뒤 한가할 때 미리 받아 둔다. */
// 사용법 연습 화면에 넣을 내 도시 그림. 아직 안 그려졌으면 견본을 쓴다
function cityPic() { try { const u = document.querySelector('.st-diorama').contentDocument.querySelector('#c').toDataURL('image/webp', .85); return u.length > 8000 ? u : ''; } catch { return ''; } }
const helpReady = () => { if (!navigator.connection?.saveData) (window.requestIdleCallback || (f => setTimeout(f, 1500)))(() => import('./mm_help.js').catch(() => {})); };
async function openHelp() {
  if (document.querySelector('.st-help')) return;
  const box = document.createElement('div'); box.className = 'st-help'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', '학습실 사용법');
  box.innerHTML = '<p>여는 중</p><button type="button" class="st-bigclose">닫기</button>';   // 내용이 붙으면 가려진다
  document.body.append(box); document.body.style.overflow = 'hidden'; let off;
  const town = document.querySelector('.st-diorama');   // 뒤에서 도시를 계속 그리면 누르는 반응이 늦어져서 멈춰 둔다
  const shut = () => { if (!box.isConnected) return; off?.(); box.remove(); if (town) town.style.display = ''; document.body.style.overflow = ''; removeEventListener('hashchange', shut); document.querySelector('.st-help-b')?.focus({preventScroll: true}); };
  box.querySelector('button').onclick = shut; addEventListener('hashchange', shut);
  let m; try { m = await import('./mm_help.js'); } catch { shut(); throw Error('사용법을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'); }
  if (!box.isConnected) return;
  off = m.mountHelp(box, {city: cityPic, close: shut, go: hash => { shut(); go(hash); }}); if (town) town.style.display = 'none';
}
/* 디오라마 크게 보기: 화면 전체에 띄우고, 닫기·Esc·뒤로 가기로 닫는다 */
function bigCity(src, name) {
  if (document.querySelector('.st-bigcity')) return;
  const box = document.createElement('div'); box.className = 'st-bigcity'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', name + ' 크게 보기');
  box.innerHTML = '<iframe title="' + esc(name) + ' 도시 그림 크게" src="' + esc(src) + '"></iframe><button type="button" class="st-bigclose">닫기</button><p class="st-bighint">끌어서 움직이고, 휠·두 손가락으로 확대해요.</p>';
  const close = () => { removeEventListener('keydown', key); removeEventListener('hashchange', close); box.remove(); document.body.style.overflow = ''; const f = document.querySelector('.st-diorama'); if (f) f.src = f.src; };   // 크게 보기에서 바꾼 계절·시간대를 작은 그림에도
  const key = e => { if (e.key === 'Escape') close(); };
  box.querySelector('.st-bigclose').onclick = close;
  addEventListener('keydown', key); addEventListener('hashchange', close);
  document.body.append(box); document.body.style.overflow = 'hidden'; box.querySelector('.st-bigclose').focus();
}
async function cityRename(view, s, alive) {
  const town = await rpc('mm_city', 'get'); if (!alive()) return;
  const c = cityOf(s.seconds), n = town.towns?.some(t => t.n === c.n - 1) ? c.n - 1 : 0;
  view.innerHTML = head('도시 이름', '', 'city', '도시', true) + '<section class="sec first"><form id="city-name" class="form"><label>도시 이름 (1~16자)<input name="name" maxlength="16" required autocomplete="off" value="' + esc(cityName(town, s, c)) + '"></label>'
    + '<button class="btn full" type="submit">저장</button><p class="lab">도시 이름은 내 화면에만 보여요. 순위에는 닉네임이 나와요.</p></form></section>';
  form('city-name', async v => { await rpc('mm_city', 'name', {n, name: v.name.trim()}); say('도시 이름을 바꿨어요.'); go('city'); });
}

/* ───────── 시험 목록 ───────── */
function chart(done) {
  const pts = done.slice(-10).map(e => Math.round(100 * e.score / (total(e) || 1)));
  if (pts.length < 2) return '';
  const W = 350, H = 104, x = i => 24 + i * (W - 44) / (pts.length - 1), y = v => 8 + (100 - v) * (H - 30) / 100;
  return '<section class="sec"><div class="sec-hd"><span class="sec-t">내 점수</span><span class="lab">최근 ' + N(pts.length) + '회 · 100점으로 바꾼 값</span></div>'
    + '<svg class="st-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="최근 시험 점수 ' + pts.join(', ') + '">'
    + [0, 50, 100].map(v => '<line x1="24" x2="' + (W - 8) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="g"/><text x="0" y="' + (y(v) + 3) + '" class="t">' + v + '</text>').join('')
    + '<polyline class="l" points="' + pts.map((v, i) => x(i).toFixed(1) + ',' + y(v).toFixed(1)).join(' ') + '"/>'
    + pts.map((v, i) => '<circle class="d" cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="' + (i === pts.length - 1 ? 4 : 3) + '"/>').join('')
    + '<text class="v" text-anchor="end" x="' + (x(pts.length - 1) + 6) + '" y="' + Math.max(10, y(pts[pts.length - 1]) - 8) + '">' + pts[pts.length - 1] + '</text></svg></section>';
}
function examList(view, s) {
  const open = s.exams.filter(e => e.score == null), done = s.exams.filter(e => e.score != null);
  const status = e => e.wrong?.length ? '틀림 ' + N(e.wrong.join('·')) + '번' + (e.corrected?.length ? ' · 고침 ' + N(e.corrected.length) : '') : '전부 정답 · 주민 1명';
  view.innerHTML = head('시험', esc((s.groups || []).join(' · ')))
    + '<section class="sec first">' + (open.length ? '<p class="lab">낼 시험 · 늦게 내도 순위에 들어가요</p>' + open.map(e => '<div class="row sp st-open"><div class="st-min"><div class="title-17">' + esc(e.title) + '</div><div class="lab">' + N(e.items.length) + '문항 · ' + esc(day(e.stamp)) + ' · 내면 건물 1채</div></div>'
      + '<a class="btn md st-a" href="#omr/' + e.id + '">답 입력</a></div>').join('') : '<p class="lab">지금 낼 시험이 없어요. 새 시험이 올라오면 여기에 떠요.</p>') + '</section>'
    + chart(done.slice().reverse())
    + '<section class="sec st-flush"><div class="sec-hd st-in"><span class="sec-t">지난 시험</span><span class="lab">점수 · 등수</span></div>'
    + (done.map(e => '<a class="li h52 st-link" href="#result/' + e.id + '"><span class="grow st-two"><b>' + esc(e.title) + '</b><span class="lab">' + esc(day(e.stamp)) + ' · ' + status(e) + '</span></span>'
      + '<span class="st-two st-r"><span class="num big">' + e.score + '</span><span class="lab">' + N(e.rank) + '위</span></span></a>').join('') || empty('아직 낸 시험이 없어요.')) + '</section>'
    + '<section class="sec st-flush"><a class="li h44 st-link" href="#notes"><span class="grow">오답노트</span><span class="chev">›</span></a>'
    + '<a class="li h44 st-link last" href="#recovery"><span class="grow">리커버리 받은 문제지</span><span class="chev">›</span></a></section>';
}

/* ───────── 순위(순공) ───────── */
async function rank(view, s, alive, period) {
  const [rows, live] = await Promise.all([classroom('study-board', {period}), soft(rpc('mm_study', 'live'), [])]); if (!alive()) return;
  const on = new Set(live.map(r => r.id));
  const mine = rows.find(r => r.id === s.id), above = mine && rows.filter(r => r.rank < mine.rank).pop();
  view.innerHTML = head('순위', (period === 'week' ? '이번 주' : '오늘') + ' · 학원 전체 ' + N(rows.length) + '명', 'more', '더보기')
    + '<nav class="tabs st-tabs"><a href="#rank"' + (period === 'week' ? ' class="on"' : '') + '>이번 주 순공</a><a href="#rank/day"' + (period === 'day' ? ' class="on"' : '') + '>오늘 순공</a></nav>'
    + '<section class="sec"><p class="st-mine">' + (mine ? '나 ' + N(mine.rank) + '위' + (above ? ' · ' + N(above.rank) + '위까지 ' + N(hm(above.seconds - mine.seconds)) : ' · 지금 가장 앞이에요') : (period === 'week' ? '이번 주' : '오늘') + ' 기록이 아직 없어요. 순공을 시작하면 순위에 들어가요.') + '</p></section>'
    + '<section class="sec st-flush">' + (rows.map(r => '<div class="li' + (r.id === s.id ? ' is-me' : '') + '"><span class="rank num">' + r.rank + '</span><span class="grow st-nick">' + esc(r.nickname) + (r.id === s.id ? ' (나)' : '') + (on.has(r.id) ? liveDot : '') + '</span><span class="time num">' + hm(r.seconds) + '</span>'
      + (r.id === s.id ? '<span class="lab st-like"><span role="img" aria-label="따봉">👍</span> ' + N(r.likes) + '</span>' : '<button type="button" class="chip" data-do="like:' + r.id + '" aria-label="' + esc(r.nickname) + ' 따봉">👍 ' + N(r.likes) + '</button>') + '</div>').join('') || empty('아직 기록이 없어요.')) + '</section>'
    + '<p class="lab st-sub">같은 시간이면 같은 등수 · ' + (period === 'week' ? '월요일 0시에 새로 시작' : '자정에 새로 시작') + ' · 새벽 2–6시 제외 · 하루 16시간까지</p>';
  events(view, {async like(target) { await classroom('like', {period, target}); go(period === 'week' ? 'rank' : 'rank/day'); }});
}

/* ───────── 더보기 ───────── */
function more(view, s) {
  const me = who().me || {}, ios = /iPhone|iPad|iPod/.test(navigator.userAgent), done = s.exams.filter(e => e.score != null);
  const item = (to, label, side = '') => '<a class="li h44 st-link" href="#' + to + '"><span class="grow">' + label + '</span><span class="lab">' + side + '</span><span class="chev">›</span></a>';
  view.innerHTML = '<header class="hd"><span class="lab">더보기</span><div class="st-nickname">' + esc(s.nickname) + '</div><div class="lab">' + esc([me.name, (s.groups || []).join(' · ')].filter(Boolean).join(' · ')) + '</div>'
    + '<a class="btn ol h40 st-a st-gap" href="#nickname">닉네임 바꾸기</a></header>'
    + '<section class="sec st-flush">' + item('report', '내 성적 보고서', '응시 ' + N(done.length) + '회') + item('notes', '오답노트') + item('recovery', '리커버리 받은 문제지', N(done.filter(e => e.wrong?.length).length) + '번')
    + item('stats', '공부 기록 · 달력') + item('rank', '순공 순위') + item('schedule', '일정 · 디데이') + '</section>'
    + '<section class="sec"><div class="sec-t">홈 화면에 추가</div><p class="lab st-note">' + (ios ? '사파리 아래쪽 공유 단추 → ‘홈 화면에 추가’를 누르면 앱처럼 열려요.' : '브라우저 메뉴 → ‘홈 화면에 추가’(또는 ‘앱 설치’)를 누르면 앱처럼 열려요. 아이폰은 사파리 공유 단추 → ‘홈 화면에 추가’예요.')
    + ' 사파리는 7일 넘게 안 열면 로그인을 지울 수 있어서, 홈 화면 앱으로 쓰면 로그인이 오래 남아요.</p></section>'
    + '<section class="sec st-flush"><button type="button" class="li h44 st-row last" data-do="out"><span class="grow">로그아웃</span></button></section>';
  events(view, {out: logout});
}
function nickname(view, s) {
  view.innerHTML = head('닉네임 바꾸기', '', 'more', '더보기', true) + '<section class="sec first"><form id="alias" class="form"><label>새 닉네임<input name="nickname" minlength="2" maxlength="12" pattern="[가-힣A-Za-z0-9_]{2,12}" required autocomplete="off" value="' + esc(s.nickname) + '"></label>'
    + '<button class="btn full" type="submit">저장</button><p class="lab">2~12자 · 한글·영문·숫자·밑줄 · 다른 학생과 겹칠 수 없어요 · 순위에는 닉네임만 보여요</p></form></section>';
  form('alias', async v => { await api('nickname', {nickname: v.nickname.trim()}); await refreshMe(); say('닉네임을 바꿨어요.'); go('more'); });
}

/* ───────── 일정 · 디데이 ───────── */
async function schedule(view, alive) {
  const rows = merged(await academyEvents()); if (!alive()) return;
  const lone = shared();
  view.innerHTML = head('일정 · 디데이', esc(dateLabel(kstToday())), 'more', '더보기')
    + '<section class="sec first st-flush">' + (rows.map(e => '<div class="li h52' + (e.dday === 0 ? ' is-me' : '') + '"><span class="grow st-two"><b>' + esc(e.title) + (e.tentative ? ' <small class="lab">예정</small>' : '') + '</b><span class="lab">' + esc(dateLabel(e.day)) + (e.mine ? ' · 내 일정' : '') + '</span></span>'
      + '<span class="num st-dd">' + esc(ddayLabel(e.dday)) + '</span>' + (e.mine ? button('삭제', 'del:' + e.id, 'st-tg') : '') + '</div>').join('') || empty(lone ? '다가오는 일정이 없어요.' : '다가오는 일정이 없어요. 아래에서 내 일정을 넣을 수 있어요.')) + '</section>'
    + (lone ? '<p class="lab st-sub">공용 기기에서는 내 일정을 넣지 않아요. 내 휴대폰에서 로그인하면 넣을 수 있어요.</p>'
      : '<section class="sec"><div class="sec-t">내 일정 추가</div><form id="my-event" class="form st-gap"><label>일정 이름<input name="title" maxlength="40" required autocomplete="off" placeholder="예: 학교 기말고사"></label>'
        + '<label>날짜<input name="day" type="date" required min="' + kstToday() + '"></label><button class="btn ol full" type="submit">추가</button><p class="lab">내 일정은 이 기기에만 저장돼요. 선생님이나 다른 학생에게 보이지 않고, 로그아웃하면 지워져요.</p></form></section>');
  events(view, {del(id) { removeMyEvent(id); say('일정을 지웠어요.'); go('schedule'); }});
  form('my-event', v => { addMyEvent(v.title, v.day); say('일정을 넣었어요.'); go('schedule'); });
}

/* ───────── 약점보고서(강사 화면과 같은 지면) ───────── */
async function weakReport(view, alive) {
  const W = await import('./weak.js'), d = await W.load(); if (!alive()) return;
  view.innerHTML = head('약점보고서', '', 'report', '내 성적 보고서') + '<div id="wr-mine">' + W.html(W.read(d)) + '</div>';
  await W.paint(view.querySelector('#wr-mine'), d);
}

/* ───────── 내 성적 보고서(이 화면에서 모아 보는 요약) ───────── */
async function report(view, s, alive) {
  const [note, week] = await Promise.all([soft(nb('list'), null), soft(classroom('study-board', {period: 'week'}), [])]); if (!alive()) return;
  const done = s.exams.filter(e => e.score != null), pct = done.map(e => Math.round(100 * e.score / (total(e) || 1)));
  const avg = pct.length ? Math.round(pct.reduce((a, b) => a + b, 0) / pct.length) : null, wrongs = done.reduce((n, e) => n + (e.wrong?.length || 0), 0), fixed = done.reduce((n, e) => n + (e.corrected?.length || 0), 0);
  const mine = week.find(r => r.id === s.id), kv = (k, v) => '<div class="kv"><span>' + k + '</span><span class="num">' + v + '</span></div>';
  view.innerHTML = head('내 성적 보고서', esc(dateLabel(kstToday())), 'more', '더보기')
    + (done.length ? '<section class="sec first">' + kv('응시', done.length + '회') + kv('평균 (100점으로)', avg) + kv('가장 높은 점수', Math.max(...pct)) + kv('틀린 문항', wrongs + '문항') + kv('리커버리로 고친 문항', fixed + '문항')
      + kv('이번 주 순공', hm(mine?.seconds || 0) + (mine ? ' · ' + mine.rank + '위' : '')) + kv('누적 순공', hm(s.seconds)) + '<a class="btn ol md st-a st-gap" href="#report/weak">약점보고서</a></section>'
      + (note?.weak?.length ? '<section class="sec"><div class="sec-hd"><span class="sec-t">많이 틀린 유형</span><span class="lab">담긴 문항 / 푼 문항</span></div>' + note.weak.map((w, i) => '<div class="li h34' + (i === note.weak.length - 1 ? ' last' : '') + '"><span class="grow">' + esc(w.kind) + '</span>' + N(w.misses + ' / ' + w.total) + '</div>').join('') + '</section>' : '')
      + (note ? '<section class="sec">' + kv('오답노트에 담긴 문항', note.items.length) + kv('다시 풀어 맞힌 문항', note.items.filter(r => r.solved).length) + '<a class="btn ol md st-a st-gap" href="#notes">오답노트 열기</a></section>' : '')
      : '<section class="sec first">' + empty('시험을 한 번 내면 여기에 성적이 모여요.') + '</section>')
    + '<p class="lab st-sub">시험 결과와 순공 기록을 이 화면에서 모아 보여 줘요. 선생님이 만든 보고서 PDF는 선생님께 받아 주세요.</p>';
}
