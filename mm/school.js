// MM 학습실 개정판 셸 (2026-12-15): 설정·로그인·자동 로그인·가입·라우터·탭. 화면 내용은 student.js / staff.js.
// 예전 모듈(book.js·papers.js·followup.js·accounts.js)이 쓰는 export 이름(esc·say·go·button·events·form·back·session·api·classroom·fileLink)은 그대로 둔다.
import {studentScreen, leaveScreen, clearPrivate} from './student.js';
import {staffScreen, leaveStaff} from './staff.js';
import {kstToday, daysUntil, ddayLabel, dateLabel, yearProgress} from './dday.js';

const root = document.getElementById('root');
const STAFF_DOMAIN = '@epsilon.local';
let cfg, sb, role = '', me = null, sequence = 0, pollTimer, toastTimer, sms = false, view = null, lastLayout = '';

/* ───────── 공용 도구 ───────── */
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export function say(s) { const n = document.getElementById('notice'); n.textContent = s; n.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => { n.textContent = ''; n.classList.remove('on'); }, 5000); }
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
export function layout() {
  const w = innerWidth, coarse = matchMedia('(pointer: coarse)').matches;
  if (w < 700) return 'phone';
  if (coarse && w < 1400) return 'tablet';
  return 'pc';
}
export async function api(op, body = {}, fn = 'mm-school') {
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

/* ───────── 패스키 ───────── */
const bin = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const b64 = x => btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function serialize(c) {
  if (c.toJSON) return c.toJSON();
  const r = c.response, p = {clientDataJSON: b64(r.clientDataJSON)};
  for (const k of ['attestationObject', 'authenticatorData', 'signature', 'userHandle']) if (r[k]) p[k] = b64(r[k]);
  if (r.getTransports) p.transports = r.getTransports();
  return {id: c.id, rawId: b64(c.rawId), type: c.type, response: p, clientExtensionResults: c.getClientExtensionResults()};
}
function authOptions(o, creation) {
  if (creation && PublicKeyCredential.parseCreationOptionsFromJSON) return PublicKeyCredential.parseCreationOptionsFromJSON(o);
  if (!creation && PublicKeyCredential.parseRequestOptionsFromJSON) return PublicKeyCredential.parseRequestOptionsFromJSON(o);
  o.challenge = bin(o.challenge); if (o.user) o.user.id = bin(o.user.id);
  for (const g of ['allowCredentials', 'excludeCredentials']) if (o[g]) o[g] = o[g].map(v => ({...v, id: bin(v.id)}));
  return o;
}
const inApp = () => /KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line\//i.test(navigator.userAgent);
async function verified(v) {
  const r = await sb.auth.verifyOtp({token_hash: v.token_hash, type: 'email'});
  if (r.error) throw Error('로그인 시간이 지났습니다. 다시 시도해 주세요.');
  sessionStorage.removeItem('mm.pair'); await identify();
  if (role === 'student' && sessionStorage.getItem('mm.shared') !== 'yes') remember.set({student: {nickname: me.nickname || ''}});
  go('home');
}
async function passLogin() {
  if (!window.PublicKeyCredential || inApp()) throw Error('카카오톡 같은 앱 안의 브라우저에서는 패스키가 열리지 않아요. 크롬·사파리로 열어 주세요.');
  const {options, id} = await api('login-options');
  let cred; try { cred = await navigator.credentials.get({publicKey: authOptions(options, false)}); }
  catch { throw Error('패스키 확인이 취소됐어요. 이 기기에 등록하지 않았다면 처음 가입 · 기기 변경을 눌러 주세요.'); }
  await verified(await api('login', {id, credential: serialize(cred)}));
}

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
  try { clearPrivate(); } catch {}
  try { await sb.auth.signOut({scope: 'local'}); } catch {}
  for (const k of ['mm.pair', 'mm.sms', 'mm.shared']) sessionStorage.removeItem(k);
  if (role === 'student') remember.drop('student');
  role = ''; me = null; sb = client(); go('login');
}
export async function refreshMe() { await identify(); }
/* 화면이 열리지 않을 때도 나갈 수 있게: 저장된 세션을 직접 지우고 로그인 화면으로 */
async function forceOut() {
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
  box.append(p, b, o);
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
  const hello = remember.get().student?.nickname;
  const el = entry('<div class="dday" hidden></div><div class="entry-act">'
    + (hello ? '<p class="entry-hello"><b>' + esc(hello) + '</b> 님, 이 기기에서 계속해요</p>' : '')
    + button(hello ? '계속하기' : '패스키로 로그인', 'pass', 'btn xl full') + button('처음 가입 · 기기 변경', 'go:join', 'btn ol lg full')
    + '<a class="link-s entry-staff" href="#staff-login">선생님 로그인</a></div>', 'anim');
  events(el, {go, pass: passLogin});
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

/* ───────── 가입·기기 변경 ───────── */
function join(mode) {
  const code = mode === 'code';
  const el = entry('<div class="entry-form">' + back('login', '처음으로') + '<h1 class="h1">가입 · 기기 변경</h1>'
    + '<nav class="tabs entry-tabs"><a href="#join"' + (code ? '' : ' class="on"') + '>이름·전화로</a><a href="#join/code"' + (code ? ' class="on"' : '') + '>가입 코드로</a></nav>'
    + (code
      ? '<form id="join-code" class="form"><label>선생님께 받은 가입 코드<input name="code" class="code-in num" maxlength="7" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="ABC123" required></label>'
        + '<button class="btn xl full" type="submit">코드 확인</button><p class="lab">선생님이 명단에서 내 이름 옆 ‘가입 코드’를 누르면 6자리가 나와요. 10분 동안 한 번만 쓸 수 있어요. 기기를 잃어버렸거나 번호가 바뀌었을 때도 이 길로 오면 돼요.</p></form>'
      : '<form id="join" class="form"><label>이름<input name="name" autocomplete="name" maxlength="40" required></label><label>선생님께 알려 드린 휴대전화<input name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" placeholder="010-0000-0000" required></label>'
        + '<button class="btn xl full" type="submit">확인번호 받기</button>' + (sms ? button('문자로 바로 인증', 'sms', 'btn ol lg full') : '')
        + '<p class="lab">선생님 명단과 이름·번호가 같아야 해요. 잘 안 되면 ‘가입 코드로’를 눌러 선생님께 코드를 받으세요.</p></form>')
    + '</div>');
  events(el, {go, sms: async () => {
    const f = document.getElementById('join'); if (!f.reportValidity()) return;
    const b = Object.fromEntries(new FormData(f)), number = '+82' + b.phone.replace(/[^0-9]/g, '').replace(/^0/, '');
    const r = await sb.auth.signInWithOtp({phone: number}); if (r.error) throw Error('문자 발송을 확인해 주세요.');
    sessionStorage.setItem('mm.sms', JSON.stringify({number, name: b.name.trim()})); go('sms');
  }});
  form('join', async b => {
    const phone = b.phone.replace(/[^0-9]/g, '');
    if (!/^010\d{8}$/.test(phone)) throw Error('휴대전화는 010으로 시작하는 11자리예요.');
    const r = await api('request', {name: b.name.trim(), phone});
    sessionStorage.setItem('mm.pair', JSON.stringify({...r, expires: Date.now() + r.expires * 1000, by: 'request'})); go('pair');
  });
  form('join-code', async b => {
    const r = await api('redeem', {code: b.code}, 'mm-public');   // 로그인 전 → Edge mm-public
    sessionStorage.setItem('mm.pair', JSON.stringify({ticket: r.ticket, expires: Date.now() + r.expires * 1000, by: 'code', approved: true, existing: r.existing, nickname: r.nickname, name: r.name}));
    go('pair');
  });
}
function smsVerify() {
  const b = JSON.parse(sessionStorage.getItem('mm.sms') || 'null'); if (!b) return go('join');
  const el = entry('<div class="entry-form">' + back('join', '가입') + '<h1 class="h1">문자 확인</h1><form id="sms" class="form"><label>인증번호<input name="token" class="num" inputmode="numeric" autocomplete="one-time-code" required></label><button class="btn xl full" type="submit">확인</button></form></div>');
  events(el, {go});
  form('sms', async d => {
    const r = await sb.auth.verifyOtp({phone: b.number, token: d.token, type: 'sms'}); if (r.error) throw Error('번호 또는 유효시간을 확인하세요.');
    const pair = await api('phone-ticket', {name: b.name}); await sb.auth.signOut({scope: 'local'});
    sessionStorage.removeItem('mm.sms'); sessionStorage.setItem('mm.pair', JSON.stringify({...pair, expires: Date.now() + 600000, by: 'sms'})); go('pair');
  });
}
async function pair(seq) {
  const b = JSON.parse(sessionStorage.getItem('mm.pair') || 'null');
  if (!b || Date.now() > b.expires) { sessionStorage.removeItem('mm.pair'); go('join'); return; }
  if (b.approved) return finish(b);
  const t0 = Date.now();
  const el = entry('<div class="entry-form">' + back('join', '다시 입력') + '<h1 class="h1">선생님 확인</h1><p>이 번호를 선생님께 보여 주세요.</p>'
    + '<p class="pair-code num">' + esc(b.code.slice(0, 4) + ' ' + b.code.slice(4)) + '</p><p class="lab">10분 동안 쓸 수 있어요. 선생님이 승인하면 바로 다음으로 넘어가요.</p>'
    + '<p class="pair-hint lab" hidden>선생님 화면에 내 이름이 안 보이면 이름이나 번호가 명단과 다른 거예요. <a href="#join">다시 입력</a>하거나 <a href="#join/code">가입 코드로</a> 해 주세요.</p></div>');
  events(el, {go});
  async function poll() {
    if (seq !== sequence) return;
    if (Date.now() > b.expires) { sessionStorage.removeItem('mm.pair'); go('join'); return; }
    if (Date.now() - t0 > 25000) el.querySelector('.pair-hint').hidden = false;
    try { const r = await api('poll', {ticket: b.ticket}); if (seq !== sequence) return; if (r.approved) { sessionStorage.setItem('mm.pair', JSON.stringify({...b, approved: true})); finish(b); return; } }
    catch { if (seq === sequence) say('연결을 확인하는 중입니다.'); }
    if (seq === sequence) pollTimer = setTimeout(poll, 3500);
  }
  await poll();
}
function finish(b) {
  const existing = !!b.existing;
  const el = entry('<div class="entry-form"><h1 class="h1">' + (existing ? '새 기기 등록' : '가입 마무리') + '</h1>'
    + (b.name ? '<p><b>' + esc(b.name) + '</b> 학생' + (existing ? ' · 닉네임 <b>' + esc(b.nickname || '') + '</b>' : '') + '</p>' : '')
    + '<form id="finish" class="form">'
    + (existing ? '<input type="hidden" name="nickname" value="' + esc(b.nickname || '') + '">'
      : '<label>닉네임 (순위에 보여요, 2~12자)<input name="nickname" minlength="2" maxlength="12" pattern="[가-힣A-Za-z0-9_]{2,12}" required autocomplete="off"></label><p class="lab">이미 가입한 학생이 기기만 바꾸는 거라면 지금 닉네임이 그대로 남아요.</p>')
    + '<button class="btn xl full" type="submit">패스키 등록하고 시작</button>' + button('이 기기에서 한 번만 쓰기', 'once', 'btn ol lg full')
    + '<p class="lab">패스키를 등록하면 다음부터 이 기기에서 지문·얼굴로 바로 들어와요. 학원 공용 기기라면 ‘한 번만 쓰기’를 고르세요.</p></form></div>');
  const run = async (nick, once) => {
    if (once) { sessionStorage.setItem('mm.shared', 'yes'); sb = client(); await verified(await api('shared', {ticket: b.ticket, nickname: nick})); return; }
    if (!window.PublicKeyCredential || inApp()) throw Error('이 브라우저는 패스키를 쓸 수 없어요. 크롬·사파리로 열거나 한 번만 쓰기를 골라 주세요.');
    const t = await api('register-options', {ticket: b.ticket});
    let c; try { c = await navigator.credentials.create({publicKey: authOptions(t.options, true)}); } catch { throw Error('패스키 등록이 취소됐어요. 다시 눌러 주세요.'); }
    await verified(await api('register', {ticket: b.ticket, id: t.id, nickname: nick, credential: serialize(c)}));
  };
  form('finish', v => run(v.nickname, false));
  events(el, {once: () => { const f = document.getElementById('finish'); if (f.reportValidity()) return run(f.elements.nickname.value, true); }});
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
const STUDENT_MENU = [['city', '도시'], ['exam', '시험'], ['study', '순공'], ['rank', '순위'], ['more', '더보기']];
const STUDENT_PARENT = {home: 'city', omr: 'exam', result: 'exam', notes: 'exam', recovery: 'exam', book: 'more', requests: 'more', schedule: 'more', nickname: 'more', report: 'more', videos: 'more'};
const STAFF_PC = [['home', '오늘'], ['exam', '시험'], ['students', '학생'], ['counsel', '상담'], ['recovery', '리커버리'], ['report', '보고서'], ['schedule', '일정'], ['team', '계정']];
const STAFF_PHONE = [['home', '제출'], ['rates', '정답률'], ['students', '학생'], ['study', '순공']];
const STAFF_PARENT = {publish: 'exam', assets: 'exam', videos: 'exam', today: 'home', requests: 'recovery'};

function frame(page) {
  const lay = role === 'staff' ? layout() : 'phone', sec = page.split('/')[0];
  if (role === 'student') {
    const on = STUDENT_PARENT[sec] || sec, dark = page === 'study/black';
    root.className = 'app-root' + (dark ? ' is-black' : '');
    root.innerHTML = '<div class="app"><main id="view"></main>' + (dark ? '' : '<nav class="nav">' + STUDENT_MENU.map(([p, l]) => '<a href="#' + p + '"' + (p === on ? ' class="on" aria-current="page"' : '') + '>' + l + '</a>').join('') + '</nav>') + '</div>';
  } else if (lay === 'pc') {
    const on = STAFF_PARENT[sec] || sec;
    root.className = 'pc-root';
    root.innerHTML = '<div class="pc"><header class="pc-top"><a class="pc-brand" href="#home"><b>MM</b> 작업실</a><nav class="pc-nav">'
      + STAFF_PC.map(([p, l]) => '<a href="#' + p + '"' + (p === on ? ' class="on" aria-current="page"' : '') + '>' + (p === 'team' && me?.role !== 'director' ? '내 계정' : l) + '</a>').join('')
      + '</nav><span class="pc-user">' + esc(me?.name || '') + ' · ' + (me?.role === 'director' ? '원장' : '강사') + ' <button type="button" class="link-s" id="out">로그아웃</button></span></header><main id="view"></main></div>';
  } else {
    const on = STAFF_PARENT[sec] || sec, tablet = lay === 'tablet';
    root.className = tablet ? 'tablet-root' : 'app-root';
    root.innerHTML = tablet
      ? '<div class="tablet fit"><header class="tablet-top"><span class="brand">MM 강사</span>' + STAFF_PHONE.map(([p, l]) => '<a href="#' + p + '"' + (p === on || (p === 'home' && on === 'rates') ? ' class="on"' : '') + '>' + (p === 'home' ? '제출 · 정답률' : l) + '</a>').filter((_, i) => i !== 1).join('') + '<span class="lab tablet-pc">출제·관리는 PC에서 <a class="link-s" href="#team">내 계정</a> <button type="button" class="link-s" id="out">로그아웃</button></span></header><main id="view"></main></div>'
      : '<div class="app"><main id="view"></main><nav class="nav t">' + STAFF_PHONE.map(([p, l]) => '<a href="#' + p + '"' + (p === on ? ' class="on" aria-current="page"' : '') + '>' + l + '</a>').join('') + '<button type="button" class="nav-out" id="out">로그아웃</button></nav></div>';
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
      else if (page === 'pair') await pair(seq); else if (page === 'sms') smsVerify(); else await landing(seq);
      return;
    }
    if (['login', 'join', 'join/code', 'staff-login', 'pair', 'sms'].includes(page)) { go('home'); return; }
    if (role === 'student' && me?.status && me.status !== 'active') {
      entry('<div class="entry-form"><h1 class="h1">지금은 쉬는 중이에요</h1><p>휴원·퇴원 상태라 학습실을 열 수 없어요. 다시 다니게 되면 선생님이 열어 드려요.</p>' + button('로그아웃', 'out', 'btn ol lg full') + '</div>');
      events(root, {out: logout}); return;
    }
    view = frame(page);
    view.innerHTML = '<p class="loading lab">불러오는 중…</p>';
    const alive = () => seq === sequence;
    if (role === 'staff') await staffScreen(view, page, alive, lastLayout);
    else await studentScreen(view, page, alive);
  } catch (e) {
    if (seq !== sequence) return;
    stuck(view || root, e.message || '화면을 열지 못했습니다.');
  }
}
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (role === 'staff' && layout() !== lastLayout) render(); }, 250); });
addEventListener('hashchange', render);

async function start() {
  cfg = await (await fetch('/auth-runtime.json', {cache: 'no-store'})).json();
  if (cfg.allowedOrigin !== location.origin || !cfg.url?.startsWith('https://')) throw Error('운영 주소를 확인하세요.');
  sb = client();
  const had = !!(await sb.auth.getSession()).data.session;
  if (had) splash();
  try { const r = await fetch(cfg.url + '/auth/v1/settings', {headers: {apikey: cfg.publicKey}}); sms = !!(await r.json()).external?.phone; } catch {}
  try { await identify(); } catch (e) { if (had) { stuck(root, '계정 정보를 불러오지 못했어요. 로그아웃한 뒤 다시 로그인해 주세요.'); return; } throw e; }
  if (had && !role) { try { await sb.auth.signOut({scope: 'local'}); } catch {} sb = client(); say('로그인이 끝났어요. 다시 로그인해 주세요.'); }
  await render();
}
start().catch(e => stuck(root, e.message || '연결을 확인해 주세요.'));
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js', {updateViaCache: 'none'}).catch(() => {}));
