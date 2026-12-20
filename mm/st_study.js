// 순공 측정 + 검은 화면. 규칙은 현행 그대로(api_inventory §5-1):
// 서버가 한 번에 65초까지만 인정 → 24초마다 tick, 새벽 2–6시 제외(밤샘 표시한 날은 포함, 주 2회), 화면이 가려지면 정지, 다른 메뉴로 가면 정지.
// 시계는 화면과 따로 돈다(#study ↔ #study/black 을 오가도 끊기지 않게). #study 밖으로 나가면 leave()가 멈춘다.
import {classroom, say, go, esc, events, button} from './school.js';
import {hm, ms, wall, shared, head, prog, N} from './st_util.js';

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
  set('session', ms(r.session)); set('today', hm(r.today)); set('week', hm(weekBase + r.session)); set('wall', wall());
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

export async function screen(view, s, alive, sub, city) {
  if (want) { want = false; if (!clock) await start(s, alive); if (!alive()) return; }
  if (sub === 'black') return black(view, s, alive);
  await settled;
  const board = await classroom('study-board', {period: 'week'}); if (!alive()) return;
  const mine = board.find(r => r.id === s.id), r = reading(s), on = running();
  weekBase = (mine?.seconds || 0) - (on ? r.session : 0); if (weekBase < 0) weekBase = 0;
  const d = new Date(Date.now() + 9 * 3600000), rows = logs();
  const place = mine ? ' · ' + N(mine.rank) + '위 / ' + N(board.length) : '';
  view.innerHTML = head('순공', esc((d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 ' + '일월화수목금토'[d.getUTCDay()] + '요일'))
    + '<section class="sec first st-dial"><p class="lab">' + (on ? '지금 순공 중 · ' + N(wall(clock.started)) + '부터' : '오늘 순공') + '</p>'
    + '<p class="n-64" data-clock="' + (on ? 'session' : 'today') + '">' + (on ? ms(r.session) : hm(r.today)) + '</p>'
    + '<p class="lab">' + (on ? '오늘 <span class="num" data-clock="today">' + hm(r.today) + '</span> · ' : '') + '이번 주 <span class="num" data-clock="week">' + hm(weekBase + (on ? r.session : 0)) + '</span>' + place + '</p>'
    + '<div class="btn-pair st-gap">' + (on ? button('검은 화면으로', 'black', 'btn dk lg') + button('멈춤', 'stop', 'btn ol lg') : button('순공 시작', 'start', 'btn lg') + button('검은 화면으로 시작', 'startBlack', 'btn ol lg')) + '</div>'
    + '<p class="lab st-note">이 화면이 켜져 있을 때만 쌓여요. 다른 앱으로 가거나 다른 메뉴를 열면 멈춰요.</p>'
    + (smallHours() && !s.overnight ? '<p class="lab st-note is-me">지금은 새벽 2–6시라 쌓이지 않아요. 밤샘 공부를 켠 날만 쌓여요.</p>' : '') + '</section>'
    + '<section class="sec"><div class="sec-hd"><span class="sec-t">' + esc(city.name) + ' · 순공 ' + N(hm(s.seconds)) + '</span>' + (city.left != null ? '<span class="lab">' + N(hm(city.left)) + '</span>' : '') + '</div>'
    + (city.ratio != null ? prog(city.ratio) : '') + '</section>'
    + '<section class="sec"><div class="sec-hd"><span class="sec-t">밤샘 공부</span><span class="lab">이번 주 ' + N(s.nightsUsed) + ' / 2번 씀</span></div>'
    + '<p class="lab st-note">새벽 2–6시는 순공에 넣지 않아요. 밤샘 공부를 켠 날 새벽만 쌓이고, 한 주에 두 번까지 켤 수 있어요.' + (s.overnight ? ' 오늘은 켜져 있어요.' : '') + '</p>'
    + button('밤샘 공부 켜기', 'night', 'btn ol h40 st-gap') + '</section>'
    + '<section class="sec"><div class="sec-hd"><span class="sec-t">오늘 기록</span><span class="lab">이 기기에서 잰 것</span></div>'
    + (on ? '<div class="li h34 is-me"><span class="grow num">' + wall(clock.started) + ' – 지금</span><span class="num" data-clock="session">' + ms(r.session) + '</span></div>' : '')
    + rows.slice().reverse().map(x => '<div class="li h34"><span class="grow num">' + esc(x.from) + ' – ' + esc(x.to) + '</span><span class="num">' + ms(x.sec) + '</span></div>').join('')
    + (!on && !rows.length ? '<p class="lab st-note">순공을 시작하면 여기에 구간이 쌓여요.</p>' : '') + '</section>';
  events(view, {
    async start() { await start(s, alive); go('study'); },
    async startBlack() { await start(s, alive); go('study/black'); },
    black() { go('study/black'); },
    async stop() { await stop(); go('study'); },
    async night() { const day = await classroom('night'); say(day.slice(5).replace('-', '월 ') + '일 새벽 2–6시도 쌓이게 켰어요.'); go('study'); },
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
