// 강사 · 학습지 요청 묶음. PC '오늘' 맨 위(tc_today)와 학생 요청 화면(tc_recovery, 휴대폰 포함) 맨 위에 같은 것을 붙인다.
// 만들기 → PC 프로그램이 만듦 → 보기 → 모두 보내기(2분 되돌리기) → 출력. 학생에게 보이는 것은 '모두 보내기'를 눌렀을 때뿐이다.
import {esc, say, rpc, navCounts} from './school.js';
import * as D from './tc_exam_data.js';

const sheet = (op, data = {}) => rpc('mm_sheet', op, data);
export const load = () => sheet('board');
// 단원 이름은 문제은행 색인의 대단원과 같아야 한다(세션자동등록/sheet_index.py CHAPTERS).
const UNITS = {'대수': ['지수·로그', '삼각함수', '수열'], '미적분Ⅰ': ['함수의 극한과 연속', '미분', '적분'], '확률과 통계': ['경우의 수', '확률', '통계']};
let timer = null, last = null, seq = 0;
export function leave() { clearTimeout(timer); timer = null; seq++; }
export const left = d => ({ready: d.sheets.filter(t => t.state === 'ready').length, print: d.print.reduce((n, g) => n + g.students.length, 0), held: d.held.length});

export const ids = d => new Set(d ? [...d.sheets, ...d.fresh].flatMap(t => t.requests.map(r => r.id)).concat(d.held.map(r => r.id)) : []);
const ask = r => r.kind === 'word' ? '‘' + esc(r.note || '') + '’' : r.kind === 'concept' || !r.exam ? esc(r.title) : esc(r.examTitle || '') + ' <span class="num">' + r.n + '</span>번' + (r.kind === 'recovery' ? ' 리커버리' : '');
function asks(list) {   // 같은 시험·같은 종류는 번호를 묶는다
  const by = new Map();
  for (const r of list) { const k = r.exam ? r.kind + r.exam : r.id; by.has(k) ? by.get(k).push(r) : by.set(k, [r]); }
  return [...by.values()].map(L => L.length > 1 ? esc(L[0].examTitle || '') + ' <span class="num">' + L.map(r => r.n).sort((a, b) => a - b).join('·') + '</span>번' + (L[0].kind === 'recovery' ? ' 리커버리' : '') : ask(L[0])).join(', ');
}
const b = (text, act, ghost = true) => '<button type="button" class="tb' + (ghost ? ' ghost' : '') + '" data-sh="' + act + '">' + text + '</button>';
const who = r => '<b>' + esc(r.student) + '</b> <span class="lab">' + esc(r.group || '') + '</span>' + (r.how === 'print' ? ' <span class="bd print">출력</span>' : '');
const row = (r, text, acts, bad = false) => '<div class="sh-row"><div class="sh-who">' + who(r) + '</div><div class="sh-what">' + text + '</div><div class="sh-acts' + (bad ? ' is-bad' : '') + '">' + acts + '</div></div>';

export function html(d, pending = 0) {
  const L = left(d), n = d.fresh.reduce((k, s) => k + s.requests.length, 0), m = d.fresh.length, k = d.batch, online = d.pc && Date.parse(d.now) - Date.parse(d.pc) < 150000;
  const total = d.sheets.length, made = d.sheets.filter(t => !['waiting', 'making'].includes(t.state)).length, busy = k && k.state !== 'check';
  const undo = d.undo && Date.parse(d.undo.until) > Date.parse(d.now);
  let top = '', rows = '';
  if (k) {
    const title = busy ? (online ? '만드는 중 <span class="num">' + made + '/' + total + '</span>' : k.state === 'waiting' ? 'PC가 켜지면 시작' : 'PC가 켜지면 이어서 시작 <span class="num">' + made + '/' + total + '</span>') : '학습지 <span class="num">' + L.ready + '</span>명분이 준비됐어요';
    top = '<div class="sh-top"><h2>' + title + '</h2>' + (L.ready ? b(L.ready + '명에게 모두 보내기', 'send', false) : '') + '</div>';
    rows = d.sheets.filter(t => t.state !== 'sent').map(t => row(t, asks(t.requests) + (t.state === 'ready' ? '<div class="lab">' + esc(t.summary || '') + (t.warn ? ' <span class="is-warn">확인할 것 · ' + esc(t.warn) + '</span>' : '') + '</div>' : ''),
      t.state === 'ready' ? b('보기', 'open:' + t.path) + b('다른 문제로 바꾸기', 'swap:' + t.id) : '<span class="lab">' + (t.state === 'making' ? '만드는 중' : '기다림') + '</span>')).join('');
  }
  const fix = r => b('단원 정해 주기', 'plan:' + r.id) + '<label class="tb ghost">PDF 올리기<input type="file" accept="application/pdf,.pdf" hidden data-file="' + esc(r.id) + '"></label>';
  const freshRows = d.fresh.map(s => { const ok = s.requests.filter(r => !r.fail); return (ok.length ? row(s, asks(ok), '') : '') + s.requests.filter(r => r.fail).map(r => row(s, ask(r) + '<div class="is-warn">' + esc(r.fail) + '</div>', fix(r))).join(''); }).join('');
  const fresh = !m ? '' : k ? '<div class="sh-top sub"><h3>다음 묶음 <span class="num">' + n + '</span>건, 학생 <span class="num">' + m + '</span>명</h3></div>' + freshRows
    : '<div class="sh-top"><h2>학습지 요청 <span class="num">' + n + '</span>건, 학생 <span class="num">' + m + '</span>명</h2>' + b(m + '명 학습지 한 번에 만들기', 'make', false) + '</div>' + freshRows;
  const held = L.held ? '<div class="sh-top sub"><h3>만들지 못한 요청 <span class="num">' + L.held + '</span>건</h3></div>' + d.held.map(r => row(r, ask(r) + '<div class="is-bad">' + esc(r.fail || '') + '</div>', fix(r))).join('') : '';
  const sent = undo ? '<div class="sh-top sub"><h3><span class="num">' + d.undo.n + '</span>명에게 보냈어요</h3>' + b('2분 안에 되돌리기', 'unsend:' + d.undo.batch) + '</div>' : '';
  const print = L.print ? '<div class="sh-top sub"><h3>다음 시간에 출력할 학생 <span class="num">' + L.print + '</span>명</h3></div>' + d.print.map((g, i) => '<div class="sh-row"><div class="sh-who"><b>' + esc(g.group || '반 없음') + '</b> <span class="num lab">' + g.students.length + '명</span></div><div class="sh-what">' + g.students.map(esc).join(' · ') + '</div><div class="sh-acts">'
    + (g.path ? b('출력 파일 열기', 'open:' + g.path) : '<span class="lab">' + (undo ? '되돌리는 시간이 지나면 합본' : online ? '합본 만드는 중' : 'PC가 켜지면 합본') + '</span>') + b('출력했어요', 'printed:' + i) + '</div></div>').join('') : '';
  const body = top + rows + sent + fresh + held + print;
  return body ? '<section class="sh">' + body + '</section>' : pending ? '<section class="sh"><div class="sh-top"><h2>학생 요청 <span class="num">' + pending + '</span>건</h2><a class="tb ghost" href="#requests">요청 보기</a></div></section>' : '';
}
// host를 그리고 스스로 다시 센다. changed: 보내기·되돌리기 뒤 바깥 목록을 다시 그릴 때
export async function mount(host, ctx, {pending = 0, changed = null} = {}) {
  leave(); const mine = seq, alive = () => mine === seq && ctx.alive() && host.isConnected; let d;
  const paint = () => { const s = html(d, pending); if (host.dataset.s !== s) { host.innerHTML = s; host.dataset.s = s; } };
  if (last) { d = last; paint(); }
  const again = async () => {
    clearTimeout(timer); d = last = await load(); if (!alive()) return; paint();
    const soon = (d.batch && d.batch.state !== 'check') || d.undo || d.print.some(g => !g.path);
    timer = setTimeout(() => { if (alive()) document.hidden ? (timer = setTimeout(() => alive() && again().catch(() => {}), 5000)) : again().catch(() => {}); }, soon ? 4000 : 30000);
  };
  const done = async () => { navCounts(true); if (changed) await changed(); else await again(); };
  host.onclick = async e => {
    const x = e.target.closest('[data-sh]'); if (!x || x.disabled) return;
    const [op, ...rest] = x.dataset.sh.split(':'), arg = rest.join(':'); x.disabled = true;
    try {
      if (op === 'make') { await sheet('make'); await done(); }
      else if (op === 'send') { const r = await sheet('send', {batch: d.batch.id}); say(r.n + '명에게 보냈어요.', {err: false, undone: '되돌렸어요.', undo: async () => { await sheet('unsend', {batch: r.batch}); if (host.isConnected) await done(); }}); await done(); }
      else if (op === 'unsend') { await sheet('unsend', {batch: arg}); say('되돌렸어요.', {err: false}); await done(); }
      else if (op === 'swap') { await sheet('swap', {sheet: arg}); await again(); }
      else if (op === 'open') await D.openFile(arg);
      else if (op === 'printed') { const ids = d.print[+arg].sheets; await sheet('printed', {sheets: ids}); say('출력한 것으로 적었어요.', {err: false, undo: async () => { await sheet('printed', {sheets: ids, undo: true}); if (host.isConnected) await again(); }}); await again(); }
      else if (op === 'plan' && await planDialog([...d.held, ...d.fresh.flatMap(t => t.requests.map(r => ({...r, student: t.student})))].find(r => r.id === arg))) await again();
    } catch (err) { say(err.message, {err: true}); if (alive()) again().catch(() => {}); } finally { x.disabled = false; }
  };
  host.onchange = async e => {
    const id = e.target.dataset?.file, file = e.target.files?.[0]; if (!id || !file) return; e.stopPropagation(); e.target.disabled = true;
    try { const m = await import('./tc_recovery.js'); await m.deliverFile(id, file); say('PDF를 보냈어요.', {err: false, undo: async () => { await D.followup('undeliver', {id}); if (host.isConnected) await done(); }}); await done(); }
    catch (err) { say(err.message, {err: true}); } finally { e.target.disabled = false; }
  };
  await again();
}
function planDialog(r) {
  const el = document.createElement('dialog'); el.className = 'ask-dialog'; el.setAttribute('aria-labelledby', 'sh-t');
  el.innerHTML = '<form><h2 id="sh-t">단원 정해 주기</h2><p>' + esc(r.student) + ' · ' + ask(r) + '</p>' + Object.entries(UNITS).map(([s, list]) => '<fieldset class="sh-u"><legend>' + s + '</legend>' + list.map(c => '<label><input type="radio" name="u" required value="' + s + '|' + c + '"><span>' + c + '</span></label>').join('') + '</fieldset>').join('')
    + '<div class="ask-acts"><button type="button" class="tb ghost" data-no>닫기</button><button class="tb">정하기</button></div></form>';
  document.body.append(el);
  return new Promise(ok => {
    el.querySelector('[data-no]').onclick = () => el.close();
    el.querySelector('form').onsubmit = async e => { e.preventDefault(); const [subject, chapter] = e.target.elements.u.value.split('|'); try { await sheet('plan', {id: r.id, subject, chapter}); el.close('ok'); } catch (err) { say(err.message, {err: true}); } };
    el.addEventListener('close', () => { el.remove(); ok(el.returnValue === 'ok'); }); el.showModal();
  });
}
