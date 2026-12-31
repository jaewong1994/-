// MM 학습실 개정판 셸 (2026-12-15): 설정·로그인·자동 로그인·가입·라우터·탭. 화면 내용은 student.js / staff.js.
// 예전 모듈(book.js·papers.js·followup.js·accounts.js)이 쓰는 export 이름(esc·say·go·button·events·form·back·session·api·classroom·fileLink)은 그대로 둔다.
import {SEE, SEE_ONLY, seeClient} from './see.js';   // 맨 먼저: 원장이 학생 화면을 볼 때 저장소를 가른다
import {studentScreen, leaveScreen, clearPrivate} from './student.js';
import {staffScreen, leaveStaff, forgetStaff} from './staff.js';
import {kstToday, daysUntil, ddayLabel, dateLabel, yearProgress} from './dday.js';
// 페이지 확대·축소 막기(2026-12-19 원장 요청). iOS Safari는 user-scalable=no를 무시하므로 제스처를 직접 막는다. 전자책 쪽 확대는 자체 처리.
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, e => e.preventDefault(), {passive: false});
document.addEventListener('touchmove', e => { if (e.scale != null && e.scale !== 1) e.preventDefault(); }, {passive: false});
document.addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, {passive: false});

const root = document.getElementById('root');
const STAFF_DOMAIN = '@epsilon.local';
let cfg, sb, role = '', me = null, sequence = 0, pollTimer, toastTimer, view = null, lastLayout = '';

/* ───────── 공용 도구 ───────── */
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
// 알림(토스트). opt.err = 오류 색, opt.undo = 되돌리기 함수(누르면 부르고 '되돌렸습니다'), opt.label = 되돌리기 단추 글자. 되돌리기가 있으면 6초 머문다.
export function say(s, opt = {}) {
  const n = document.getElementById('notice'); if (!n) return;
  n.textContent = ''; n.classList.toggle('err', !!opt.err || (opt.err === undefined && /못|없습니다|확인하세요|실패|오류|지났|막혀|안 됩니다|할 수 없/.test(String(s))));
  const m = document.createElement('span'); m.textContent = s; n.append(m);
  if (opt.undo) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'nt-undo'; b.textContent = opt.label || '되돌리기';
    b.onclick = async () => { b.disabled = true; try { await opt.undo(); say(opt.undone || '되돌렸습니다.', {err: false}); } catch (e) { say(e.message, {err: true}); } };
    n.append(b);
  }
  n.classList.toggle('act', !!opt.undo); n.classList.add('on'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { n.textContent = ''; n.classList.remove('on', 'act', 'err'); }, opt.undo ? 6000 : 5000);
}
// 앱 안 확인창. ask({title, body, rows: [[이름, 값]], ok: '배정 취소', danger: true}) → true(확인) / false.
export function ask({title, body = '', rows = [], ok = '확인', cancel = '그대로 두기', danger = false, other = ''}) {
  const d = document.createElement('dialog'); d.className = 'ask-dialog'; d.setAttribute('aria-labelledby', 'ask-t');
  d.innerHTML = '<h2 id="ask-t">' + esc(title) + '</h2>' + (body ? '<p>' + esc(body) + '</p>' : '')
    + (rows.length ? '<dl class="ask-rows">' + rows.map(([k, v]) => '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>').join('') + '</dl>' : '')
    + '<div class="ask-acts"><button type="button" class="tb ghost" data-no>' + esc(cancel) + '</button>' + (other ? '<button type="button" class="tb ghost" data-other>' + esc(other) + '</button>' : '') + '<button type="button" class="tb' + (danger ? ' danger' : '') + '" data-yes>' + esc(ok) + '</button></div>';
  document.body.append(d);
  return new Promise(done => {
    let v = false;
    d.querySelector('[data-no]').onclick = () => d.close();
    d.querySelector('[data-yes]').onclick = () => { v = true; d.close(); };
    if (other) d.querySelector('[data-other]').onclick = () => { v = 'other'; d.close(); };
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => { d.remove(); done(v); });
    d.showModal(); d.querySelector('[data-no]').focus();
  });
}
export function go(path) { if (location.hash.slice(1) === path) render(); else location.hash = path; }
export const button = (label, action, cl = '') => '<button type="button" data-do="' + esc(action) + '" class="' + esc(cl) + '">' + esc(label) + '</button>';
export function events(el, actions) {
  el.onclick = async e => {
    const b = e.target.closest('[data-do]'); if (!b || !el.contains(b)) return;
    const [op, ...rest] = b.dataset.do.split(':'); if (!actions[op]) return;
    e.preventDefault(); b.disabled = true;
    try { await actions[op](rest.join(':'), b); } catch (err) { say(err.message); } finally { b.disabled = false; }
  };
}
export function form(id, fn) {
  const f = document.getElementById(id); if (!f) return;
  f.onsubmit = async e => {
    e.preventDefault(); const b = f.querySelector('[type=submit],button:not([type])'); if (b?.disabled) return; if (b) b.disabled = true;
    try { await fn(Object.fromEntries(new FormData(f)), f); } catch (err) { say(err.message); } finally { if (b) b.disabled = false; }
  };
}
export const back = (to = 'home', label = '뒤로') => '<a class="back" href="#' + esc(to) + '">‹ ' + esc(label) + '</a>';
export const session = () => sb;
export const who = () => ({role, me});
// 강사 화면은 둘: 휴대폰과 PC. 태블릿은 PC와 같은 화면을 쓴다(2026-12-22 원장 요청).
// 손가락으로 쓰는 기기는 기기 자체의 짧은 변으로 가른다: 휴대폰을 눕혀도 휴대폰, 태블릿에서 자판이 올라와도 그대로.
export function layout() {
  const touch = matchMedia('(pointer: coarse)').matches;
  return innerWidth < 600 || (touch && Math.min(screen.width, screen.height) < 600) ? 'phone' : 'pc';
}
export async function api(op, body = {}, fn = 'mm-school') {
  if (SEE && op !== 'weather') throw Error(SEE_ONLY);
  const {data} = await sb.auth.getSession();
  let r; try {
    r = await fetch(cfg.url + '/functions/v1/' + fn, {method: 'POST', headers: {'Content-Type': 'application/json', apikey: cfg.publicKey, Authorization: 'Bearer ' + (data.session?.access_token || cfg.publicKey)}, body: JSON.stringify({op, ...body})});
  } catch { throw Error('서버에 연결하지 못했습니다.'); }
  let o; try { o = await r.json(); } catch { throw Error('서버에 연결하지 못했습니다.'); }
  if (!r.ok) throw Error(o.error || '연결을 확인해 주세요.');
  return o;
}
export async function rpc(fn, op, data = {}) {
  const r = await sb.rpc(fn, {op, data});
  if (r.error?.code === 'PGRST202') throw Error('이 기능은 준비 중입니다. 잠시 뒤 다시 열어 주세요.');
  if (r.error) throw Error(r.error.message || '다시 시도해 주세요.');
  return r.data;
}
export const classroom = (op, data = {}) => rpc('mm_classroom', op, data);
export async function fileLink(path, bucket = 'mm-workbooks', seconds = 120) {
  const {data, error} = await sb.storage.from(bucket).createSignedUrl(path, seconds);
  if (error) throw Error('자료를 열 수 없습니다.');
  return data.signedUrl;
}
// 학원 일정(디데이). 로그인 전에는 전체 대상 수능·모의평가만 온다(운영은 로그인 전 rpc를 막으므로 Edge mm-public으로 부른다).
export async function academyEvents() { try { return role ? await rpc('mm_events', 'list') : (await api('events', {}, 'mm-public')).events || []; } catch { return []; } }

/* ───────── 세션 저장: 학생 기본 = 이 기기 유지, 공용 기기 = 탭, 강사 '로그인 유지' 끔 = 탭 ───────── */
const remember = {
  get() { try { return JSON.parse(localStorage.getItem('mm.remember') || '{}'); } catch { return {}; } },
  set(part) { localStorage.setItem('mm.remember', JSON.stringify({...remember.get(), ...part})); },
  drop(key) { const r = remember.get(); delete r[key]; localStorage.setItem('mm.remember', JSON.stringify(r)); },
};
function storeMode() {
  if (sessionStorage.getItem('mm.shared') === 'yes') return {storage: sessionStorage, key: 'mm.school.shared'};
  if (localStorage.getItem('mm.keep') === 'no') return {storage: sessionStorage, key: 'mm.school.tab'};
  return {storage: localStorage, key: 'mm.school'};
}
const clients = new Map();
function client() {
  const m = storeMode();
  if (!clients.has(m.key)) clients.set(m.key, window.supabase.createClient(cfg.url, cfg.publicKey, {auth: {storage: m.storage, storageKey: m.key, detectSessionInUrl: false, autoRefreshToken: true, persistSession: true}}));
  return clients.get(m.key);
}

/* ───────── 학생 로그인: 이름 + 비밀번호 (2026-12-16, 패스키 폐기) ───────── */
const APPLY = 'mm.apply';   // 가입 신청 티켓(이 기기, 7일): 화면을 닫았다 열어도 승인 기다리기를 이어 간다
const applyGet = () => { try { const v = JSON.parse(localStorage.getItem(APPLY) || 'null'); return v && v.until > Date.now() ? v : null; } catch { return null; } };
const applySet = v => v ? localStorage.setItem(APPLY, JSON.stringify(v)) : localStorage.removeItem(APPLY);
async function signedIn(tokens, keep) {
  localStorage.setItem('mm.keep', keep ? 'yes' : 'no'); sessionStorage.removeItem('mm.shared'); sb = client();
  const r = await sb.auth.verifyOtp({token_hash: tokens.token_hash, type: 'email'}); if (r.error) throw Error('로그인하지 못했어요. 다시 시도해 주세요.');
  await identify();
  if (role !== 'student') { await sb.auth.signOut({scope: 'local'}); throw Error('학생 계정을 확인해 주세요.'); }
  if (keep) remember.set({student: {name: me.name || '', nickname: me.nickname || ''}}); else remember.set({student: null});   // 공용 기기(자동 로그인 끔)는 이름을 남기지 않는다
  go('home');
}
const keepBox = () => '<label class="keep"><input type="checkbox" name="keep" checked> 자동 로그인 (이 기기에서 계속 로그인)</label>';

/* ───────── 누구인지 ───────── */
async function identify() {
  role = ''; me = null;
  const {data} = await sb.auth.getSession(); if (!data.session) return;
  const s = await api('me');
  if (s) { role = 'student'; me = s; return; }
  const r = await sb.from('profiles').select('role,name').eq('id', data.session.user.id).maybeSingle();
  if (!['director', 'teacher'].includes(r.data?.role)) return;
  role = 'staff';
  try { me = await rpc('mm_staff_accounts', 'me'); } catch { me = {id: data.session.user.id, name: r.data.name || '', role: r.data.role, login: '', fresh: false}; }
}
export async function logout() {
  if (SEE) { say(SEE_ONLY); return; }   // 원장 로그인을 끊지 않는다
  try { clearPrivate(); forgetStaff(); } catch {}
  try { await sb.auth.signOut({scope: 'local'}); } catch {}
  for (const k of ['mm.pair', 'mm.sms', 'mm.shared']) sessionStorage.removeItem(k);
  role = ''; me = null; sb = client(); go('login');
}
export async function refreshMe() { await identify(); }
/* 화면이 열리지 않을 때도 나갈 수 있게: 저장된 세션을 직접 지우고 로그인 화면으로 */
async function forceOut() {
  if (SEE) { location.reload(); return; }
  try { clearPrivate(); } catch {}
  try { await sb?.auth.signOut({scope: 'local'}); } catch {}
  for (const st of [localStorage, sessionStorage]) for (const k of Object.keys(st)) if (k.startsWith('mm.school') || k.startsWith('sb-')) st.removeItem(k);
  for (const k of ['mm.pair', 'mm.sms', 'mm.shared']) sessionStorage.removeItem(k);
  location.replace(location.pathname + '#login'); location.reload();
}
function stuck(box, msg) {
  box.innerHTML = '';
  const p = document.createElement('p'); p.className = 'error'; p.textContent = msg;
  const b = document.createElement('button'); b.className = 'btn ol md'; b.textContent = '다시 열기'; b.onclick = () => location.reload();
  const o = document.createElement('button'); o.className = 'btn ol md'; o.textContent = '로그아웃'; o.dataset.out = 'force'; o.onclick = forceOut;
  box.append(p, b); if (!SEE) box.append(o);
}

/* ───────── 로그인 화면 (애니메이션: 선 → 디데이 숫자 → 진행선 → 단추) ───────── */
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function countDown(el, n) {
  if (calm() || n <= 0) { el.textContent = ddayLabel(n); return; }
  const from = n + Math.min(120, Math.max(30, Math.round(n * 0.3))), t0 = performance.now(), dur = 900;
  const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = ddayLabel(Math.round(from - (from - n) * e)); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function entry(body, cls = '') {
  root.className = ''; root.innerHTML = '<section class="entry ' + cls + '"><header class="entry-top"><span class="word">MM</span><span class="lab">민재웅 MATH</span></header><i class="entry-rule"></i>' + body + '</section>';
  return root.querySelector('.entry');
}
async function landing(seq) {
  const hello = remember.get().student?.nickname, wait = applyGet();
  const el = entry('<div class="dday" hidden></div><div class="entry-act">'
    + (hello ? '<p class="entry-hello"><b>' + esc(hello) + '</b> 님, 다시 왔네요</p>' : '')
    + button('로그인', 'go:signin', 'btn xl full')
    + (wait ? button('가입 신청 이어서 하기', 'go:wait', 'btn ol lg full') : button('처음이에요 · 가입 신청', 'go:join', 'btn ol lg full'))
    + '<a class="link-s entry-staff" href="#staff-login">선생님 로그인</a></div>', 'anim');
  events(el, {go});
  const rows = (await academyEvents()).filter(e => e.day >= kstToday());
  if (seq !== sequence || !rows.length) return;
  const main = rows.find(e => e.kind === 'suneung') || rows[0], n = daysUntil(main.day), rest = rows.filter(e => e !== main).slice(0, 2), p = Math.round(yearProgress(n) * 1000) / 10;
  const box = el.querySelector('.dday');
  box.innerHTML = '<p class="lab">' + esc(main.title) + '까지</p><p class="dday-n num" aria-label="' + esc(ddayLabel(n)) + '"></p>'
    + '<p class="lab">' + esc(dateLabel(main.day)) + (main.tentative ? ' · 예정' : '') + '</p>'
    + '<div class="prog entry-prog" aria-hidden="true"><i class="prog-track"></i><i class="prog-fill"></i><i class="prog-now"></i></div>'
    + (rest.length ? '<ul class="dday-more">' + rest.map(e => '<li><span>' + esc(e.title) + (e.tentative ? ' <small class="lab">예정</small>' : '') + '</span><span class="num">' + esc(ddayLabel(daysUntil(e.day))) + '</span></li>').join('') + '</ul>' : '');
  box.hidden = false; countDown(box.querySelector('.dday-n'), n);
  requestAnimationFrame(() => requestAnimationFrame(() => { box.querySelector('.prog-fill').style.width = p + '%'; box.querySelector('.prog-now').style.left = p + '%'; }));
}
function splash() { root.className = ''; root.innerHTML = '<section class="entry splash anim"><header class="entry-top"><span class="word">MM</span><span class="lab">민재웅 MATH</span></header><i class="entry-rule"></i><p class="lab entry-auto">자동 로그인 중</p></section>'; }

/* ───────── 학생 로그인 ───────── */
function signin() {
  const last = remember.get().student?.name || '';
  const el = entry('<div class="entry-form">' + back('login', '처음으로') + '<h1 class="h1">로그인</h1>'
    + '<form id="signin" class="form"><label>이름<input name="name" autocomplete="username" maxlength="40" value="' + esc(last) + '" required></label>'
    + '<label>비밀번호<input name="password" type="password" autocomplete="current-password" required></label>' + keepBox()
    + '<button class="btn xl full" type="submit">로그인</button>'
    + '<p class="lab">처음이면 <a href="#join">가입 신청</a>을 해 주세요. 비밀번호를 잊었으면 선생님께 코드를 받아 <a href="#join/code">비밀번호 다시 정하기</a>를 눌러요. 학원 공용 기기라면 자동 로그인을 끄세요.</p></form></div>', 'anim');
  events(el, {go});
  el.querySelector(last ? '[name=password]' : '[name=name]').focus();
  form('signin', async b => signedIn(await api('login', {name: b.name.trim(), password: b.password}), !!b.keep));
}

/* ───────── 가입 신청 → 선생님 승인 → 닉네임·비밀번호 ───────── */
function join(mode) {
  const code = mode === 'code';
  const el = entry('<div class="entry-form">' + back('login', '처음으로') + '<h1 class="h1">' + (code ? '비밀번호 다시 정하기' : '가입 신청') + '</h1>'
    + (code
      ? '<form id="join-code" class="form"><label>선생님께 받은 코드 6자리<input name="code" class="code-in num" maxlength="7" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="AB3 K7Q" required></label>'
        + '<button class="btn xl full" type="submit">코드 확인</button><p class="lab">선생님이 명단에서 내 이름을 눌러 ‘코드’를 주면 10분 동안 한 번만 쓸 수 있어요. 확인하면 새 비밀번호를 정해요.</p></form>'
      : '<form id="join" class="form"><label>이름<input name="name" autocomplete="name" maxlength="40" required></label><label>휴대전화<input name="phone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="010-0000-0000" maxlength="13" required></label>'
        + '<button class="btn xl full" type="submit">가입 신청</button><p class="lab">이미 가입했다면 <a href="#signin">로그인</a>하세요.</p></form>')
    + '</div>');
  events(el, {go});
  form('join', async b => {
    const phone = b.phone.replace(/[^0-9]/g, ''), name = b.name.trim();
    if (!/^010\d{8}$/.test(phone)) throw Error('휴대전화는 010으로 시작하는 11자리예요.');
    const r = await api('apply', {name, phone});
    const t = {ticket: r.ticket, name, until: Date.now() + 7 * 864e5}; applySet(t);
    const a = (await api('status', {ticket: r.ticket}).catch(() => ({}))).application;   // 반 명단에 있는 학생은 바로 승인된다 → 기다리는 화면을 건너뛴다
    if (a?.status === 'approved') { applySet({...t, approved: true, existing: a.existing, nickname: a.nickname, groups: a.groups}); go('finish'); } else go('wait');
  });
  form('join-code', async b => {
    const r = await api('redeem', {code: b.code}, 'mm-public');   // 로그인 전 → Edge mm-public
    applySet({ticket: r.ticket, name: r.name, until: Date.now() + 3600e3, approved: true, existing: r.existing, nickname: r.nickname}); go('finish');
  });
}
async function wait(seq) {
  const b = applyGet(); if (!b) { go('join'); return; }
  const el = entry('<div class="entry-form">' + back('login', '처음으로') + '<h1 class="h1">승인 기다리는 중</h1>'
    + '<p><b>' + esc(b.name) + '</b> 학생의 가입 신청을 보냈어요.</p><p class="lab">선생님이 승인하면 자동으로 다음 화면으로 넘어가요. 이 화면을 닫아도 돼요. 다시 열면 이어서 기다려요.</p>'
    + '<p class="wait-state lab" aria-live="polite">확인하는 중…</p>' + button('신청 취소하고 다시 쓰기', 'again', 'btn ol lg full') + '</div>');
  events(el, {go, again: () => { applySet(null); go('join'); }});
  async function poll() {
    if (seq !== sequence) return;
    try {
      const a = (await api('status', {ticket: b.ticket})).application; if (seq !== sequence) return;
      if (!a) { applySet(null); el.querySelector('.wait-state').textContent = '신청을 찾을 수 없어요(거절됐거나 7일이 지났어요). 다시 신청해 주세요.'; return; }
      if (a.status === 'approved') { applySet({...b, approved: true, existing: a.existing, nickname: a.nickname, groups: a.groups}); go('finish'); return; }
      el.querySelector('.wait-state').textContent = '아직 승인 전이에요.';
    } catch { if (seq === sequence) el.querySelector('.wait-state').textContent = '연결을 확인하는 중이에요.'; }
    if (seq === sequence) pollTimer = setTimeout(poll, 6000);
  }
  await poll();
}
function finish() {
  const b = applyGet(); if (!b?.approved) { go(b ? 'wait' : 'join'); return; }
  const existing = !!b.existing;
  const el = entry('<div class="entry-form"><h1 class="h1">' + (existing ? '새 비밀번호 정하기' : '가입 마무리') + '</h1>'
    + '<p><b>' + esc(b.name) + '</b> 학생' + (b.groups?.length ? ' · ' + b.groups.map(esc).join(' · ') : '') + (existing && b.nickname ? ' · 닉네임 <b>' + esc(b.nickname) + '</b>' : '') + '</p>'
    + '<form id="finish" class="form">'
    + (existing ? '' : '<label>닉네임 (순위에 보여요, 2~12자)<input name="nickname" minlength="2" maxlength="12" pattern="[가-힣A-Za-z0-9_]{2,12}" required autocomplete="off"></label><label>학교<input name="school" minlength="2" maxlength="30" placeholder="예: ○○고" required autocomplete="organization"></label>')
    + '<label>비밀번호 (6자 이상)<input name="password" type="password" minlength="6" maxlength="72" autocomplete="new-password" required></label>'
    + '<label>비밀번호 한 번 더<input name="again" type="password" minlength="6" maxlength="72" autocomplete="new-password" required></label>' + keepBox()
    + '<button class="btn xl full" type="submit">' + (existing ? '바꾸고 시작' : '시작하기') + '</button>'
    + '<p class="lab">다음부터는 이름과 이 비밀번호로 로그인해요.</p></form></div>');
  events(el, {go});
  form('finish', async v => {
    if (v.password !== v.again) throw Error('두 비밀번호가 달라요.');
    const t = await api('finish', {ticket: b.ticket, nickname: v.nickname || '', school: v.school || '', password: v.password});
    applySet(null); await signedIn(t, !!v.keep);
  });
}

/* ───────── 강사 로그인 ───────── */
function staffLogin() {
  const last = remember.get().staff?.login || '', keep = localStorage.getItem('mm.keep') !== 'no';
  const el = entry('<div class="entry-form">' + back('login', '처음으로') + '<h1 class="h1">선생님 로그인</h1>'
    + '<form id="staff-login" class="form"><label>아이디<input name="login" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="예: kim001" value="' + esc(last) + '" required></label>'
    + '<label>비밀번호<input name="password" type="password" autocomplete="current-password" required></label>'
    + '<label class="keep"><input type="checkbox" name="keep"' + (keep ? ' checked' : '') + '> 이 기기에서 로그인 유지</label>'
    + '<button class="btn xl full dk" type="submit">로그인</button><p class="lab">아이디만 넣어도 돼요. 공용 PC라면 로그인 유지를 끄세요. 끄면 창을 닫을 때 로그아웃돼요.</p></form></div>', 'anim');
  events(el, {go});
  if (last) el.querySelector('[name=password]').focus();
  form('staff-login', async b => {
    const login = b.login.trim(), email = login.includes('@') ? login : login + STAFF_DOMAIN;
    localStorage.setItem('mm.keep', b.keep ? 'yes' : 'no'); sessionStorage.removeItem('mm.shared'); sb = client();
    const r = await sb.auth.signInWithPassword({email, password: b.password});
    if (r.error) throw Error('아이디와 비밀번호를 확인하세요.');
    await identify();
    if (role !== 'staff') { await sb.auth.signOut({scope: 'local'}); throw Error('선생님 계정이 필요합니다.'); }
    remember.set({staff: {login: login.endsWith(STAFF_DOMAIN) ? login.slice(0, -STAFF_DOMAIN.length) : login}});
    go(me?.fresh ? 'team' : 'home');
    if (me?.fresh) say('처음 받은 비밀번호예요. 내 계정에서 새 비밀번호로 바꿔 주세요.');
  });
}

/* ───────── 탭·틀 ───────── */
const STUDENT_MENU = [['city', '도시'], ['exam', '시험'], ['videos', '수업'], ['books', '개념서'], ['requests', '요청'], ['more', '더보기']];
const STUDENT_PARENT = {home: 'city', study: 'city', stats: 'city', omr: 'exam', result: 'exam', notes: 'exam', recovery: 'exam', book: 'books', rank: 'more', schedule: 'more', nickname: 'more', report: 'more'};
const STAFF_PC = [['home', '오늘'], ['exam', '시험'], ['students', '학생'], ['counsel', '상담'], ['recovery', '리커버리'], ['report', '보고서'], ['schedule', '일정'], ['team', '계정']];
const STAFF_PHONE = [['home', '오늘'], ['rates', '시험'], ['students', '학생'], ['counsel', '상담'], ['more', '더보기']];
const STAFF_PARENT = {see: 'students', publish: 'exam', assets: 'exam', videos: 'exam', today: 'home', homework: 'home', requests: 'recovery'};
const PHONE_PARENT = {see: 'students', homework: 'more', requests: 'more', schedule: 'more', study: 'more', team: 'more'};

function frame(page) {
  document.body.classList.remove('in-with');
  const lay = role === 'staff' ? layout() : 'phone', sec = page.split('/')[0];
  if (role === 'student') {
    const on = STUDENT_PARENT[sec] || sec, dark = page === 'study/black';
    root.className = 'app-root st-root' + (dark ? ' is-black' : '');
    root.innerHTML = '<div class="app"><main id="view"></main>' + (dark ? '' : '<nav class="nav">' + STUDENT_MENU.map(([p, l]) => '<a href="#' + p + '"' + (p === on ? ' class="on" aria-current="page"' : '') + '>' + l + '</a>').join('') + '</nav>') + '</div>';
  } else if (lay === 'pc') {
    const on = STAFF_PARENT[sec] || sec;
    root.className = 'pc-root';
    root.innerHTML = '<div class="pc"><header class="pc-top"><a class="pc-brand" href="#home"><b>MM</b> 작업실</a><nav class="pc-nav">'
      + STAFF_PC.map(([p, l]) => '<a href="#' + p + '"' + (p === on ? ' class="on" aria-current="page"' : '') + '>' + (p === 'team' && me?.role !== 'director' ? '내 계정' : l) + '</a>').join('')
      + '</nav><span class="pc-user">' + esc(me?.name || '') + ' · ' + (me?.role === 'director' ? '원장' : '강사') + ' <button type="button" class="link-s" id="out">로그아웃</button></span></header><main id="view"></main></div>';
  } else {
    const on = PHONE_PARENT[sec] || sec;
    root.className = 'app-root';
    root.innerHTML = '<div class="app"><main id="view"></main><nav class="nav t">' + STAFF_PHONE.map(([p, l]) => '<a href="#' + p + '"' + (p === on ? ' class="on" aria-current="page"' : '') + '>' + l + '</a>').join('') + '</nav></div>';
  }
  root.querySelector('#out')?.addEventListener('click', logout);
  lastLayout = lay;
  return root.querySelector('#view');
}

/* ───────── 라우터 ───────── */
async function render() {
  const seq = ++sequence; clearTimeout(pollTimer);
  try { await leaveScreen(); } catch {}
  try { leaveStaff?.(); } catch {}
  const page = location.hash.slice(1) || 'home';
  try {
    if (!role) {
      if (page === 'join') join(); else if (page === 'join/code') join('code'); else if (page === 'staff-login') staffLogin();
      else if (page === 'signin') signin(); else if (page === 'wait') await wait(seq); else if (page === 'finish') finish(); else await landing(seq);
      return;
    }
    if (['login', 'join', 'join/code', 'staff-login', 'signin', 'wait', 'finish'].includes(page)) { go('home'); return; }
    if (role === 'student' && me?.status && me.status !== 'active') {
      entry('<div class="entry-form"><h1 class="h1">지금은 쉬는 중이에요</h1><p>휴원·퇴원 상태라 학습실을 열 수 없어요. 다시 다니게 되면 선생님이 열어 드려요.</p>' + button('로그아웃', 'out', 'btn ol lg full') + '</div>');
      events(root, {out: logout}); return;
    }
    view = frame(page);
    view.innerHTML = '<p class="loading lab">불러오는 중…</p>';
    const alive = () => seq === sequence;
    if (role === 'staff') { navCounts(); await staffScreen(view, page, alive, lastLayout); }
    else await studentScreen(view, page, alive);
  } catch (e) {
    if (seq !== sequence) return;
    stuck(view || root, e.message || '화면을 열지 못했습니다.');
  }
}
// 강사 PC 메뉴 옆 처리할 일 수: 리커버리 = 학생 요청 대기(주황) · 출력 대기. 30초에 한 번만 묻는다.
let countAt = 0, counts = null;
export function navCounts(force = false) {
  const paint = () => {
    if (!counts) return;
    const put = (page, n, hot, L) => {
      const a = root.querySelector('.pc-nav a[href="#' + page + '"]'); if (!a) return;
      a.querySelector('.nav-cnt')?.remove(); if (!n) return;
      const s = document.createElement('span'); s.className = 'nav-cnt' + (hot ? ' hot' : ''); s.textContent = n;
      s.title = L.filter(([, c]) => c).map(([t, c, u]) => t + ' ' + c + u).join(' · '); a.append(s);
    };
    put('recovery', counts.ask || counts.print, counts.ask, [['학생 요청 대기', counts.ask, '건'], ['출력 대기', counts.print, '명']]);
    put('exam', counts.intake + counts.tags, false, [['배정 전 시험', counts.intake, '개'], ['태그 확인할 시험', counts.tags, '개']]);
    put('counsel', counts.due, false, [['오늘 상담', counts.due, '명']]);
  };
  paint();
  if (!root.querySelector('.pc-nav') || (!force && Date.now() - countAt < 30000)) return;
  countAt = Date.now();
  Promise.all([sb.rpc('mm_followup', {op: 'requests', data: {}}), sb.rpc('mm_classroom', {op: 'print-jobs', data: {}}), sb.rpc('mm_insight', {op: 'counts', data: {}}), sb.rpc('mm_counsel', {op: 'overview', data: {}})]).then(([a, b, c, d]) => {
    const today = d.data?.today, now = v => v && v.slice(0, 10) <= today;
    counts = {ask: (a.data || []).filter(r => !r.material).length, print: Array.isArray(b.data) ? b.data.length : 0, intake: c.data?.intake || 0, tags: c.data?.tags || 0,
      due: (d.data?.students || []).filter(s => now(s.next) || (s.ask && (!s.ask.at || now(s.ask.at)))).length}; paint();
  }).catch(() => {});
}
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (role === 'staff' && layout() !== lastLayout) render(); }, 250); });
addEventListener('hashchange', render);

async function start() {
  cfg = await (await fetch('/auth-runtime.json', {cache: 'no-store'})).json();
  if (cfg.allowedOrigin !== location.origin || !cfg.url?.startsWith('https://')) throw Error('운영 주소를 확인하세요.');
  sb = client();
  if (SEE) {
    const r = await sb.rpc('mm_see', {op: 'open', data: {person: SEE}}); if (r.error || !r.data) throw Error(r.error?.message || '학생 화면을 열지 못했습니다.');
    role = 'student'; me = r.data; sb = seeClient(sb); await render(); return;
  }
  const had = !!(await sb.auth.getSession()).data.session;
  if (had) splash();
  try { await identify(); } catch (e) { if (had) { stuck(root, '계정 정보를 불러오지 못했어요. 로그아웃한 뒤 다시 로그인해 주세요.'); return; } throw e; }
  if (had && !role) { try { await sb.auth.signOut({scope: 'local'}); } catch {} sb = client(); say('로그인이 끝났어요. 다시 로그인해 주세요.'); }
  await render();
}
start().catch(e => stuck(root, e.message || '연결을 확인해 주세요.'));
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js', {updateViaCache: 'none'}).catch(() => {}));
