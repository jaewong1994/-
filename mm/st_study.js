// 순공 측정 + 검은 화면. 규칙은 현행 그대로(api_inventory §5-1):
// 서버가 한 번에 65초까지만 인정 → 24초마다 tick, 새벽 2–6시 제외(밤샘 표시한 날은 포함, 주 2회), 화면이 가려지면 정지, 다른 메뉴로 가면 정지.
// 시계는 화면과 따로 돈다(#study ↔ #study/black 을 오가도 끊기지 않게). #study 밖으로 나가면 leave()가 멈춘다.
import {classroom, rpc, say, go, esc, events, button} from './school.js';
import {hm, ms, wall, shared, N} from './st_util.js';

const LOG = 'mm.studyLog';
let clock = null, timer = null, settled = Promise.resolve(), want = false, wake = null, weekBase = 0;

const kday = t => new Date(t + 9 * 3600000).toISOString().slice(0, 10);
// from~to 사이에 오늘(서울 날짜) 몫으로 쌓이는 초. 새벽 2–6시는 뺀다(오늘 밤샘 표시가 있으면 넣는다).
function counted(from, to, day, overnight) {
  const today = kday(to), midnight = Date.parse(today + 'T00:00:00+09:00'), begin = Math.max(from, midnight);
  const excluded = today === day && overnight ? 0 : Math.max(0, Math.min(to, midnight + 6 * 3600000) - Math.max(begin, midnight + 2 * 3600000));
  return {today, sec: Math.floor(Math.max(0, to - begin - excluded) / 1000)};
}
export const running = () => !!clock;
export function reading(s) {
  if (!clock) return {today: s?.daySeconds || 0, session: 0};
  const c = counted(clock.opened, Date.now(), clock.day, clock.overnight);
  return {today: (c.today === clock.day ? clock.base : 0) + c.sec, session: clock.acc + c.sec};
}
function paint() {
  const r = reading(), set = (k, v) => document.querySelectorAll('[data-clock="' + k + '"]').forEach(el => { if (el.textContent !== v) el.textContent = v; });
  if (Date.now() - drawn > 20000) draw();
  set('session', ms(r.session)); set('sessionhm', hm(r.session)); set('today', hm(r.today)); set('week', hm(weekBase + r.session)); set('wall', wall());
}
const store = () => shared() ? sessionStorage : localStorage;
function logs() { try { return JSON.parse(store().getItem(LOG) || '[]').filter(r => r.day === kday(Date.now())); } catch { return []; } }
function drop() { document.querySelectorAll('.st-checkin').forEach(b => b.remove()); clearInterval(timer); timer = null; clock = null; try { wake?.release(); } catch {} wake = null; }
// 켜 두고 자는 기록 막기(12-20): 90분마다 '계속 공부 중'을 눌러야 이어진다. 3분 안에 안 누르면 멈춘다.
const CHECK = 90 * 60000, GRACE = 3 * 60000;
function checkin(c) {
  const now = Date.now();
  if (!c.ask && now - c.confirmed > CHECK) {
    c.ask = now;
    const box = document.createElement('div'); box.className = 'st-checkin'; box.setAttribute('role', 'alertdialog');
    box.innerHTML = '<p>90분째 순공 중이에요. 계속 공부하고 있나요?<br><small>3분 안에 누르지 않으면 순공이 멈춰요.</small></p><button type="button" class="btn md">계속 공부 중</button>';
    box.querySelector('button').onclick = () => { c.confirmed = Date.now(); c.ask = 0; box.remove(); };
    document.body.append(box);
  } else if (c.ask && now - c.ask > GRACE) {
    stop(); say('확인이 없어서 순공을 멈췄어요. 공부 중이면 다시 시작해 주세요.');
    if (location.hash.startsWith('#study')) go('study');
    return true;
  }
}
async function tick() {
  const c = clock; if (!c) return;
  paint(); if (checkin(c)) return;
  if (c.pending || Date.now() - c.sent < 24000) return;
  c.pending = true;
  try {
    const saved = await classroom('study-tick', {token: c.token});
    if (clock !== c) return;
    c.sent = Date.now();
    if (saved?.today) { c.acc += counted(c.opened, c.sent, c.day, c.overnight).sec; c.day = saved.today; c.overnight = saved.overnight; c.base = saved.seconds; c.opened = c.sent; }
  } catch (e) {
    if (clock !== c) return;
    drop(); say(e.message); if (location.hash.startsWith('#study')) go('study');
  } finally { c.pending = false; }
}
async function start(s, alive) {
  if (clock) return;
  const token = await classroom('study-start');
  if (!alive()) { await classroom('study-stop', {token}); return; }
  const t = Date.now();
  clock = {token, opened: t, started: t, sent: t, base: s.daySeconds, day: s.today, overnight: !!s.overnight, pending: false, acc: 0, confirmed: t, ask: 0};
  timer = setInterval(tick, 1000);
  try { wake = await navigator.wakeLock?.request('screen'); } catch {}   // 화면이 저절로 꺼지지 않게(되는 기기에서만)
}
export function stop() {
  if (!clock) return settled;
  const c = clock, sec = reading().session;
  try { if (sec > 0) store().setItem(LOG, JSON.stringify(logs().concat({day: kday(Date.now()), from: wall(c.started), to: wall(), sec}).slice(-30))); } catch {}
  drop();
  settled = classroom('study-stop', {token: c.token}).catch(e => say(e.message));
  return settled;
}
// 셸이 화면을 바꿀 때마다 부른다. 순공 화면 사이를 오갈 때는 그대로 두고, 다른 메뉴로 가면 멈춘다.
export function leave() { if (clock && !location.hash.startsWith('#study')) stop(); return settled; }
export function clearLog() { try { localStorage.removeItem(LOG); sessionStorage.removeItem(LOG); } catch {} }
export function wantStart() { want = true; }

document.addEventListener('visibilitychange', () => {
  if (document.hidden && clock) { stop(); return; }
  if (!document.hidden && location.hash.startsWith('#study') && !clock) { say('화면이 가려져서 순공이 멈췄어요. 다시 시작해 주세요.'); go(location.hash === '#study/black' ? 'study' : location.hash.slice(1)); }
});

const smallHours = () => { const h = new Date(Date.now() + 9 * 3600000).getUTCHours(); return h >= 2 && h < 6; };

/* ── 능선(2026-12-24 A안): 하루가 산 능선, 순공한 시간대만 색이 찬다. 시간대는 서버(mm_study_day)에서 읽고, 없으면 이 기기 기록을 쓴다 ── */
const DAY = 1440, wide = matchMedia('(min-width:900px)');
wide.addEventListener('change', () => { if (document.querySelector('.sg-r')) draw(); });
const minute = t => (t + 9 * 3600000) % 86400000 / 60000;
const clockText = m => { const q = Math.min(DAY, Math.round(m)); return Math.floor(q / 60) + ':' + String(q % 60).padStart(2, '0'); };
let spans = [], drawn = 0, allNight = false;
// 새벽 2–6시는 쌓이지 않으므로 그리지 않는다(오늘 밤샘을 켰으면 그린다)
const counts = list => clock?.overnight || allNight ? list : list.flatMap(([a, b]) => [[a, Math.min(b, 120)], [Math.max(a, 360), b]]).filter(x => x[1] > x[0]);
// 잠깐 멈췄다 바로 이은 것은 한 구간으로 본다(1분 안)
function joined(list) {
  const out = [];
  for (const [a, b] of list.slice().sort((x, y) => x[0] - y[0])) { const p = out[out.length - 1]; if (p && a - p[1] < 1) p[1] = Math.max(p[1], b); else out.push([a, b]); }
  return out;
}
const live = () => clock ? [clock.started < Date.now() - minute(Date.now()) * 60000 ? 0 : minute(clock.started), minute(Date.now())] : null;
const past = () => counts(joined(clock ? spans.filter(x => !x[2]) : spans));   // 지금 재는 구간은 따로 그린다
function ridge() {
  const [W, H] = wide.matches ? [1000, 250] : [390, 224];
  const on = live(), done = past(), now = minute(Date.now()), first = Math.min(now, on ? on[0] : DAY, ...done.map(x => x[0]));
  const x0 = first < 360 ? 0 : 360, X = m => (m - x0) / (DAY - x0) * W;
  const y = m => H * .63 - H * .28 * Math.sin((m - x0) / (DAY - x0) * Math.PI * 1.02) - H * .08 * Math.sin(m / 47) - H * .05 * Math.sin(m / 19 + 1);
  const area = (a, b) => { let d = 'M' + X(a).toFixed(1) + ',' + H; for (let m = a; m < b; m += 5) d += 'L' + X(m).toFixed(1) + ',' + y(m).toFixed(1); return d + 'L' + X(b).toFixed(1) + ',' + y(b).toFixed(1) + 'V' + H + 'Z'; };
  const thin = ([a, b]) => b - a < 3 ? [a, Math.min(DAY, a + 3)] : [a, b];   // 아주 짧은 순공도 보이게
  const fx = X(now), side = fx > W - 24 ? -1 : 1, top = y(now) - 26;
  const names = [6, 9, 12, 15, 18, 21].filter(h => h * 60 > x0), all = x0 ? names : [3, ...names];
  return '<svg class="sg-ridge" viewBox="0 0 ' + W + ' ' + (H + 26) + '" role="img" aria-label="오늘 순공한 시간대">'
    + '<path class="sg-hill" d="' + area(x0, DAY) + '"/>' + done.map(x => '<path class="sg-done" d="' + area(...thin(x)) + '"/>').join('') + (on ? counts([on]).map(x => '<path class="sg-live" d="' + area(...thin(x)) + '"/>').join('') : '')
    + '<path class="sg-flag" d="M' + (fx - 1).toFixed(1) + ',' + (y(now) + 1).toFixed(1) + 'V' + top.toFixed(1) + 'h2l' + 14 * side + ',6l' + -14 * side + ',6V' + (y(now) + 1).toFixed(1) + 'z"/>'
    + all.map(h => '<text x="' + X(h * 60).toFixed(1) + '" y="' + (H + 17) + '">' + h + '시</text>').join('') + '</svg>';
}
function rows() {
  const on = live(), li = (a, b, c = '') => '<div class="li' + c + '"><span class="grow num">' + a + '</span><span class="num"' + (c ? ' data-clock="sessionhm"' : '') + '>' + b + '</span></div>';
  return (on ? li(wall(clock.started).replace(/^0/, '') + ' – 지금', hm(reading().session), ' is-me') : '')
    + past().filter(x => x[1] - x[0] >= 1).reverse().map(([a, b]) => li(clockText(a) + ' – ' + clockText(b), hm((b - a) * 60))).join('');
}
function draw() {
  drawn = Date.now(); const a = document.querySelector('.sg-r'), b = document.querySelector('.sg-log');
  if (a) a.innerHTML = ridge(); if (b) b.innerHTML = rows();
}

export async function screen(view, s, alive, sub) {
  if (want) { want = false; if (!clock) await start(s, alive); if (!alive()) return; }
  if (sub === 'black') return black(view, s, alive);
  await settled;
  const [board, day] = await Promise.all([classroom('study-board', {period: 'week'}), rpc('mm_study_day', 'day').catch(() => null)]); if (!alive()) return;
  const mine = board.find(r => r.id === s.id), r = reading(s), on = running();
  weekBase = (mine?.seconds || 0) - (on ? r.session : 0); if (weekBase < 0) weekBase = 0;
  allNight = !!s.overnight;
  spans = day?.spans || logs().map(x => { const [p, q] = [x.from, x.to].map(v => v.split(':')[0] * 60 + +v.split(':')[1]); return [q < p ? 0 : p, q]; });
  const d = new Date(Date.now() + 9 * 3600000), left = 2 - s.nightsUsed, set = day ? day.night : s.overnight;
  view.innerHTML = '<div class="sg' + (on ? ' on' : '') + '"><div class="sg-sky"><header class="hd"><div class="row sp base"><h1 class="h1">순공</h1><span class="lab">' + esc((d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 ' + '일월화수목금토'[d.getUTCDay()] + '요일') + '</span></div></header>'
    + '<p class="sg-n num" data-clock="' + (on ? 'session' : 'today') + '">' + (on ? ms(r.session) : hm(r.today)) + '</p>'
    + '<p class="sg-s">' + (on ? '오늘 <span class="num" data-clock="today">' + hm(r.today) + '</span> · ' : '') + '이번 주 <span class="num" data-clock="week">' + hm(weekBase + (on ? r.session : 0)) + '</span>' + (mine ? ' · <a href="#rank">' + N(mine.rank) + '위</a>' : '') + '</p>'
    + '<div class="sg-r">' + ridge() + '</div></div>'
    + '<div class="btn-pair sg-b">' + (on ? button('멈춤', 'stop', 'btn lg sg-stop') + button('검은 화면으로', 'black', 'btn ol lg') : button('순공 시작', 'start', 'btn lg') + button('검은 화면으로 시작', 'startBlack', 'btn ol lg')) + '</div>'
    + (smallHours() && !s.overnight ? '<p class="sg-w">새벽 2–6시라 지금은 쌓이지 않아요.</p>' : '')
    + '<div class="sg-log">' + rows() + '</div>'
    + (on ? '' : '<div class="sg-night"><b>밤샘 공부</b><span>새벽 2–6시 · 이번 주 ' + N(s.nightsUsed + '/2') + '</span><button type="button" class="sg-sw" role="switch" aria-checked="' + !!set + '" aria-label="밤샘 공부" data-do="ask"' + (set || left < 1 ? ' disabled' : '') + '></button></div>'
      + '<div class="sg-ask" hidden><span>이번 주 ' + N(left) + '번 남음</span>' + button('취소', 'no', 'btn ol h40') + button('켜기', 'night', 'btn h40') + '</div>') + '</div>';
  drawn = Date.now();
  const box = view.querySelector('.sg-ask'), sw = view.querySelector('.sg-sw');
  if (sw) sw.onclick = () => { box.hidden = !box.hidden; };
  events(view, {
    async start() { await start(s, alive); go('study'); },
    async startBlack() { await start(s, alive); go('study/black'); },
    black() { go('study/black'); },
    async stop() { await stop(); go('study'); },
    ask() {}, no() { box.hidden = true; },
    async night() { const q = await classroom('night'); say(q.slice(5).replace('-', '월 ') + '일 새벽 2–6시도 쌓이게 켰어요.'); go('study'); },
  });
}

function black(view, s, alive) {
  if (!clock) { go('study'); return; }
  const r = reading(s);
  view.innerHTML = '<div class="blk st-blk" role="button" aria-label="두 번 누르면 순공 화면으로 돌아가요"><span class="blk-clock" data-clock="wall">' + wall() + '</span>'
    + '<div class="blk-mid"><div class="blk-time" data-clock="session">' + ms(r.session) + '</div><div class="blk-sub">순공 중 · 오늘 <span class="num" data-clock="today">' + hm(r.today) + '</span></div></div>'
    + '<div class="blk-hint">두 번 누르면 돌아가요<br>화면을 끄거나 다른 앱으로 가면 멈춰요</div></div>';
  let last = 0;
  view.querySelector('.blk').onclick = () => { const t = Date.now(); if (t - last < 450) go('study'); last = t; };
}
