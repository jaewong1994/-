// 학생 요청: 홈의 요청 단추·도착 알림, 요청 탭(#requests), 요청 창, 주간 질문, 틀린 문항 리커버리 요청.
// 서버는 mm_sheet 하나(home·exam·concepts·ask·recover·none·cancel·opened). 반 친구가 무엇을 틀렸는지는 서버가 내보내지 않는다.
import {esc, say, go, button, events, who, rpc, fileLink} from './school.js';
import {N, md, head, empty} from './st_util.js';
import {original} from './st_papers.js';

export const sheet = (op, data = {}) => rpc('mm_sheet', op, data);
const nos = ns => ns.join('·') + '번';
const HOW = [['pdf', 'PDF만 필요해요'], ['print', '다음 시간에 출력해 주세요']];
export const STATE = {wait: '선생님께 보냄', making: '만드는 중', check: '선생님이 확인 중', sent: '도착'};

/* ───────── 도착 알림(요청 탭 숫자) ───────── */
let last = null, lastAt = 0;
export function resetRequests() { last = null; lastAt = 0; }
export async function load() { last = await sheet('home'); lastAt = Date.now(); badge(); return last; }
export function badge() {
  const a = document.querySelector('.st-root .nav a[href="#requests"]'); if (!a) return;
  a.querySelector('.st-cnt')?.remove();
  const n = (last?.sheets || []).filter(t => !t.opened).length; if (!n) return;
  a.insertAdjacentHTML('beforeend', '<i class="st-cnt num" aria-label="도착한 학습지 ' + n + '개">' + n + '</i>');
}
export function watch() { badge(); if (Date.now() - lastAt > 60000) { lastAt = Date.now(); load().catch(() => {}); } }

/* ───────── 홈: 디데이 바로 아래 ───────── */
export function strip(h) {
  if (!h) return '';
  const fresh = h.sheets.filter(t => !t.opened);
  return '<div class="st-ask-strip">' + (fresh.length ? '<div class="st-arrive"><span class="grow">' + (/추가 숙제$/.test(fresh[0].summary || '') ? esc(fresh[0].summary) : '학습지가 도착했어요. ' + N(fresh[0].count) + '문항이에요.') + '</span>' + (fresh.length > 1 ? '<a class="link-s" href="#requests">외 ' + (fresh.length - 1) + '개</a>' : '') + button('열기', 'sheet:' + fresh[0].id, 'btn md') + '</div>' : '')
    + '<div class="btn-pair">' + button('문제 요청', 'ask', 'btn st-act') + button('리커버리 요청', 'recover', 'btn ol') + '</div>'
    + (h.left ? '<p class="st-hot">틀린 ' + N(nos(h.left.ns)) + '이 남아 있어요</p>' : '') + weekLink(h) + '</div>';
}
const weekLink = h => button(h.week.answer ? '이번 주 질문 다시 열기' : '이번 주 질문에 답하기', 'week', 'link-s st-linkbtn st-week-a');
export function actions(h, s, again) {
  return {
    async ask() { if (await askSheet(h, s)) again(); },
    async recover() { if (!h.left) return go('recovery'); if (await recoverSheet(h.left, h.how)) again(); },
    async week() { if (await askSheet(h, s, true)) again(); },
    async sheet(id) { await openSheet(h.sheets.find(t => t.id === id)); },
  };
}
async function openSheet(t) {
  const url = await fileLink(t.path); t.opened = true; badge(); await sheet('opened', {id: t.id}).catch(() => {});
  location.assign(url);
}
// 답하기 전에는 하루 한 번만 저절로 뜬다(이 기기 기준). 답은 서버에 주마다 한 줄.
export function weekly(h, s, again) {
  if (!h || h.week.answer || document.querySelector('dialog[open]')) return;
  const key = 'mm.week.' + s.id, today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  try { if (localStorage.getItem(key) === today) return; localStorage.setItem(key, today); } catch { return; }
  askSheet(h, s, true).then(ok => ok && again());
}

/* ───────── 요청 창(주간 질문도 같은 창) ───────── */
const howBox = how => '<fieldset class="st-how"><legend>어떻게 받을까요?</legend>' + HOW.map(([v, l]) => '<label><input type="radio" name="how" value="' + v + '"' + (v === how ? ' checked' : '') + '><span>' + l + '</span></label>').join('') + '</fieldset>';
function openDialog(html, label) {
  const d = document.createElement('dialog'); d.className = 'st-req-sheet'; d.setAttribute('aria-label', label); d.innerHTML = html;
  (document.querySelector('.st-root') || document.body).append(d);
  d.querySelector('[data-x]').onclick = () => d.close();
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  const leave = () => d.close(); window.addEventListener('hashchange', leave);
  const done = new Promise(ok => d.addEventListener('close', () => { window.removeEventListener('hashchange', leave); d.remove(); ok(d.returnValue === 'ok'); }));
  d.showModal(); return {d, done};
}
export function askSheet(h, s, week = false) {
  const exams = (s.exams || []).filter(e => e.score != null).sort((a, b) => String(b.stamp).localeCompare(String(a.stamp)));
  const title = week ? '이번 주 수업에서 이해 안 되는 부분이 있나요?' : '어떤 문제를 더 풀고 싶나요?';
  const picked = new Map(), concepts = new Set(), some = h.items.some(q => q.takers != null);
  const {d, done} = openDialog('<form><header><h2>' + title + '</h2><button type="button" class="st-x" data-x aria-label="닫기">×</button></header><div class="st-req-body">'
    + '<label class="st-word"><b>말로 적기</b><textarea name="text" maxlength="120" rows="2"></textarea></label><div data-pics></div><div data-other hidden></div>'
    + (exams.length || !week ? '<button type="button" class="link-s st-linkbtn" data-more>다른 시험이나 개념에서 고르기</button>' : '')
    + '</div><footer>' + howBox(h.how) + '<button class="btn full st-act" disabled>이 부분 문제 받기</button>' + (week ? '<button type="button" class="btn ol full" data-none>이해 안 되는 부분 없어요</button>' : '') + '</footer></form>', title);
  const f = d.querySelector('form'), send = f.querySelector('footer .st-act'), pics = d.querySelector('[data-pics]'), other = d.querySelector('[data-other]');
  const check = () => { send.disabled = !picked.size && !concepts.size && !f.elements.text.value.trim(); };
  const eye = new IntersectionObserver(rows => { for (const r of rows) if (r.isIntersecting) { eye.unobserve(r.target); original(r.target, r.target.item).catch(() => r.target.remove()); } }, {root: d.querySelector('.st-req-body'), rootMargin: '300px'});
  const show = (label, list) => {
    pics.innerHTML = list.length ? '<b class="st-req-t">' + label + '</b>' + list.map((q, i) => '<label class="st-pic"><span class="st-pic-hd"><input type="checkbox" value="' + i + '"' + (picked.has(q.exam + ':' + q.n) ? ' checked' : '') + '><b>' + N(q.n) + '번</b><span class="lab">' + (q.takers != null ? N(q.takers) + '명 중 ' + N(q.missed) + '명이 틀렸어요' : q.wrong ? '틀림' : '') + '</span></span><canvas class="st-crop"></canvas></label>').join('') : '';
    pics.querySelectorAll('canvas').forEach((c, i) => { c.item = list[i]; eye.observe(c); });
    pics.onchange = e => { const q = list[+e.target.value], k = q.exam + ':' + q.n; e.target.checked ? picked.set(k, {exam: q.exam, n: q.n}) : picked.delete(k); check(); };
  };
  const exam = async e => {
    const x = await sheet('exam', {exam: e.id}); if (!d.open) return;
    const list = x.items.map(q => ({...q, exam: e.id, owner: x.owner}));
    show('문제 고르기 · ' + esc(e.title), [...list.filter(q => q.wrong), ...list.filter(q => !q.wrong)]);
  };
  if (week) show(some ? '우리 반이 많이 틀린 문제' : '이번 주 시험에 나온 문제', h.items); else if (exams.length) exam(exams[0]).catch(e => say(e.message));
  d.querySelector('[data-more]')?.addEventListener('click', async ev => {
    ev.target.disabled = true;
    try {
      const units = await sheet('concepts'); if (!d.open) return; ev.target.hidden = true; other.hidden = false;
      other.innerHTML = (exams.length ? '<b class="st-req-t">시험</b><div class="st-tgs">' + exams.slice(0, 12).map((e, i) => '<button type="button" class="st-tg" data-exam="' + i + '">' + esc(e.title) + '</button>').join('') + '</div>' : '')
        + '<b class="st-req-t">담아 둔 개념</b>' + (units.length ? '<div class="st-tgs">' + units.map(u => '<button type="button" class="st-tg" aria-pressed="false" data-unit="' + esc(u.id) + '">' + esc(u.title) + '</button>').join('') + '</div>' : '<p class="lab">담아 둔 개념이 없어요. <a class="link-s" href="#book">길눈 전자책 열기</a></p>');
      other.scrollIntoView({block: 'nearest'});
    } catch (e) { say(e.message); ev.target.disabled = false; }
  });
  other.onclick = async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.unit) { const on = !concepts.has(b.dataset.unit); on ? concepts.add(b.dataset.unit) : concepts.delete(b.dataset.unit); b.setAttribute('aria-pressed', String(on)); check(); return; }
    b.disabled = true; try { await exam(exams[+b.dataset.exam]); pics.scrollIntoView({block: 'start'}); } catch (e) { say(e.message); } b.disabled = false;
  };
  f.elements.text.oninput = check;
  const finish = async (run, text) => { if (d.busy) return; d.busy = true; send.disabled = true; try { await run(); d.close('ok'); say(text, {err: false}); } catch (e) { say(e.message, {err: true}); check(); } d.busy = false; };
  f.onsubmit = ev => { ev.preventDefault(); if (!send.disabled) finish(() => sheet('ask', {items: [...picked.values()], concepts: [...concepts], text: f.elements.text.value, how: f.elements.how.value}), '요청을 보냈어요.'); };
  d.querySelector('[data-none]')?.addEventListener('click', () => finish(() => sheet('none'), '답을 남겼어요.'));
  return done.finally(() => eye.disconnect());
}
export function recoverSheet(left, how = 'pdf') {
  const why = [['모름', '풀이를 모르겠어요'], ['찍음', '찍었어요'], ['다시', '한 번 더 풀고 싶어요']], title = nos(left.ns) + ' 리커버리 요청';
  const {d, done} = openDialog('<form><header><h2>' + title + '</h2><button type="button" class="st-x" data-x aria-label="닫기">×</button></header><div class="st-req-body"><p class="lab">' + esc(left.title) + '</p>'
    + '<fieldset class="why"><legend>요청 이유</legend>' + why.map(([v, l], i) => '<label><input type="radio" name="reason" value="' + v + '"' + (i ? '' : ' checked') + '>' + l + '</label>').join('') + '</fieldset></div><footer>' + howBox(how) + '<button class="btn full st-act">요청 보내기</button></footer></form>', title);
  const f = d.querySelector('form'), b = f.querySelector('footer .st-act');
  f.onsubmit = async ev => {
    ev.preventDefault(); if (b.disabled) return; b.disabled = true;
    try { await sheet('recover', {exam: left.exam, ns: left.ns, reason: f.elements.reason.value, how: f.elements.how.value}); d.close('ok'); say('요청을 보냈어요.', {err: false}); } catch (e) { say(e.message, {err: true}); b.disabled = false; }
  };
  return done;
}

/* ───────── 요청 탭 ───────── */
let stopWaiting;
export function leaveRequests() { stopWaiting?.(); stopWaiting = null; }
const label = r => r.kind === 'word' ? '‘' + esc(r.note || '') + '’' : r.kind === 'concept' ? esc(r.title) : esc(r.examTitle || r.title) + (r.examTitle ? ' ' + N(r.n) + '번' : '');
const KIND = {recovery: '리커버리', item: '비슷한 문제', word: '말로 적음', concept: '개념'};
export async function requests(view, s, alive) {
  leaveRequests();
  const h = await load(); if (!alive()) return;
  const paths = new Set(h.sheets.map(t => t.path)), fresh = h.sheets.filter(t => !t.opened), old = h.sheets.filter(t => t.opened), rows = h.requests.filter(r => !r.material || !paths.has(r.material));
  const card = (t, again) => '<div class="li h52"><span class="grow st-two"><b>' + esc(t.summary || '학습지') + '</b><span class="lab">' + N(t.count) + '문항 · ' + md(t.sent) + (t.how === 'print' ? ' · 출력본은 다음 시간에 받아요' : '') + '</span></span>' + button(again ? '다시 열기' : '열기', 'sheet:' + t.id, again ? 'st-tg' : 'btn md') + '</div>';
  view.innerHTML = head('요청', button('새로고침', 'refresh', 'link-s st-linkbtn'))
    + (fresh.length ? '<section class="sec first st-arrived"><div class="sec-t">도착했어요</div>' + fresh.map(t => card(t)).join('') + '</section>' : '')
    + '<section class="sec' + (fresh.length ? '' : ' first') + ' st-req-main">' + button('문제 요청', 'ask', 'btn lg full st-act') + button('리커버리 요청' + (h.left ? ' · 틀린 ' + nos(h.left.ns) : ''), 'recover', 'btn ol lg full') + weekLink(h) + '</section>'
    + '<section class="sec"><div class="sec-t">내 요청</div>' + (rows.map((r, i) => '<div class="li h52"><span class="grow st-two"><b>' + label(r) + '</b><span class="lab">' + KIND[r.kind] + ' · ' + (r.how === 'print' ? '다음 시간에 출력' : 'PDF만') + ' · ' + STATE[r.state] + '</span></span>'
      + (r.material ? button('열기', 'open:' + i, 'st-tg') : r.state === 'wait' ? button('취소', 'cancel:' + r.id, 'st-tg') : '') + '</div>').join('') || empty('보낸 요청이 없어요.')) + '</section>'
    + (old.length ? '<section class="sec"><div class="sec-t">받은 학습지</div>' + old.map(t => card(t, true)).join('') + '</section>' : '');
  const again = () => alive() && go('requests');
  events(view, {...actions(h, s, again), refresh: again,
    async open(i) { const url = await fileLink(rows[i].material); if (alive()) location.assign(url); },
    async cancel(id) { await sheet('cancel', {id}); say('요청을 취소했어요.', {err: false}); again(); }});
  // 기다리는 요청이 있는 동안 15초마다·돌아올 때마다 다시 본다
  if (!h.requests.some(r => !r.material)) return;
  let busy = false; const seen = JSON.stringify(h);
  const refresh = async () => {
    if (busy || !alive() || document.hidden || document.querySelector('dialog[open]')) return; busy = true;
    try { if (JSON.stringify(await load()) !== seen && !document.querySelector('dialog[open]')) again(); } catch {} finally { busy = false; }
  };
  const tick = setInterval(refresh, 15000); window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh);
  stopWaiting = () => { clearInterval(tick); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
}
