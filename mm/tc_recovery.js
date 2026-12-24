// 강사 PC · 리커버리. #recovery = 출력함(틀린 문항이 있고 아직 출력하지 않은 응시), #requests = 학생 요청자료 전달.
import {esc, say, classroom, session, fileLink, navCounts} from './school.js';
import * as D from './tc_exam_data.js';
import * as SH from './tc_sheets.js';

let timer = null;
export function leave() { clearInterval(timer); timer = null; SH.leave(); }

export async function render(view, page, ctx) {
  leave();
  if (page.split('/')[0] === 'requests') return requests(view, ctx);
  await outputs(view, ctx);
  timer = setInterval(() => { if (!ctx.alive()) return leave(); if (!document.hidden) outputs(view, ctx).catch(e => say(e.message)); }, 30000);
  view.onclick = async e => { if (e.target.closest('[data-do="refresh"]')) { try { await outputs(view, ctx); } catch (err) { say(err.message); } } };
}

async function outputs(view, ctx) {
  const [jobs, health, asks] = await Promise.all([classroom('print-jobs'), session().rpc('mm_station_status').then(r => r.data).catch(() => null), D.followup('requests').catch(() => [])]);
  if (!ctx.alive()) return;
  const seen = health?.seen && Date.parse(health.seen), online = !!seen && Date.now() - seen < 150000;
  const me = await D.myId(), by = new Map();
  for (const j of jobs) { const g = by.get(j.exam) || {...j, rows: []}; g.rows.push(j); by.set(j.exam, g); }
  const pending = asks.filter(r => !r.material).length, total = jobs.reduce((n, j) => n + j.wrong.length, 0);
  view.innerHTML = '<div class="x"><div class="pc-title"><h1>리커버리</h1><span class="sum">출력 대기 ' + D.num(jobs.length) + '명 · ' + D.num(total) + '문항 · 학생 요청자료 대기 <b class="' + (pending ? 'is-warn' : '') + '">' + pending + '</b></span>'
    + '<span class="x-acts x-right"><a class="tb ghost" href="#requests">학생 요청자료</a><button class="tb ghost" data-do="refresh">새로고침</button></span></div>'
    + '<div class="pc-body"><div class="pc-main">'
    + (by.size ? [...by.values()].map(g => '<section><div class="sec-hd"><h2 class="h2">' + esc(g.title) + ' · ' + esc(g.group) + '</h2><a class="x-link" href="#exam/' + esc(g.exam) + '">결과·문항 자료</a></div>'
      + '<div class="wrap"><table class="t"><thead><tr><th scope="col">학생</th><th scope="col">틀린 문항</th><th scope="col">숙제</th><th scope="col">낸 때</th></tr></thead><tbody>'
      + g.rows.map(j => '<tr><th scope="row">' + D.person(j) + '</th><td>' + D.num(D.nums(j.wrong)) + '번</td><td>' + D.num(j.wrong.length) + '문항</td><td>' + D.num(D.when(j.stamp)) + '</td></tr>').join('')
      + '</tbody></table></div>' + (g.owner !== me ? '<p class="lab">다른 강사가 올린 시험입니다.</p>' : '') + '</section>').join('')
      : '<section><h2 class="h2">출력 대기</h2><p class="lab">출력할 숙제가 없습니다. 학생이 시험을 내고 틀린 문항이 있으면 여기에 뜹니다.</p></section>')
    + '</div><div class="pc-side">'
    + '<section><h2 class="h2">학원 출력 PC</h2><p class="x-p ' + (online ? 'is-ok' : 'is-warn') + '">' + (online ? '연결됨' : '대기 중') + (seen ? ' <span class="lab">마지막 접속 ' + esc(D.when(new Date(seen).toISOString())) + '</span>' : '') + '</p>'
    + '<p class="lab">' + (online ? '숙제는 출력 PC의 ‘MM 리커버리’ 폴더에 날짜·학생별 PDF로 저장됩니다. 저장이 끝나면 이 목록에서 빠집니다.' : '출력 PC에서 MM 리커버리 프로그램을 켜면 2~3분 안에 연결됩니다.') + '</p></section>'
    + '<section><h2 class="h2">리커버리 문항 올리기</h2><p class="lab">시험 결과 화면의 문항 줄에서 손풀이와 리커버리 PDF를 올리거나 바꿉니다. 리커버리는 그 문항을 틀렸거나 찍어서 맞힌 학생만 봅니다.</p><p class="x-acts"><a class="tb ghost" href="#exam">시험에서 고르기</a></p></section>'
    + '<section><h2 class="h2">학생 요청자료</h2><p class="x-p">전달 전 ' + D.num(pending) + '건 · 전체 ' + D.num(asks.length) + '건</p><p class="x-acts"><a class="tb' + (pending ? '' : ' ghost') + '" href="#requests">요청 보기</a></p></section>'
    + '</div></div></div>';
}

/* ───────── 학생 요청자료 ───────── */
const REASON = {모름: '풀이를 모르겠어요', 찍음: '찍어서 맞혔어요', 다시: '한 번 더 풀고 싶어요'};
export async function deliverFile(id, file) {
  if (!file || file.size < 5 || file.size > 25 * 1024 * 1024) throw Error('25MB 이하의 PDF를 고르세요.');
  const bytes = await file.arrayBuffer();
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') throw Error('PDF 파일이 아닙니다. PDF로 저장해 다시 고르세요.');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const uid = await D.myId(); if (!uid) throw Error('로그인이 끝났습니다. 다시 로그인하세요.');
  const key = uid + '/requests/' + id + '/' + Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') + '.pdf';
  const up = await session().storage.from('mm-workbooks').upload(key, file, {contentType: 'application/pdf', upsert: false});
  if (up.error && !(String(up.error.statusCode) === '409' || up.error.error === 'Duplicate' || /already exists/i.test(up.error.message))) throw Error('PDF를 올리지 못했습니다. 다시 눌러 주세요.');
  await D.followup('deliver', {id, path: key});
}
function phoneRequests(rows, ready) {   // 휴대폰: 기다리는 요청만 위에, 보낸 것은 접어 둔다
  const wait = rows.filter(r => !r.material), done = rows.filter(r => r.material).slice(0, 20), at = r => rows.indexOf(r);
  const what = r => r.exam ? esc(r.title) : r.title === '말로 쓴 요청' ? '<span class="lab">말로 쓴 요청</span>' : esc(r.title) + ' <span class="lab">' + esc(r.level) + ' ' + r.amount + '문항</span>';
  return '<div class="x-ph"><header class="tp-hd"><h1 class="tp-h1">학생 요청 <span class="num">' + wait.length + '</span></h1></header><div id="sheets"></div>'
    + (ready.length > 1 ? '<div class="ph-foot"><button type="button" class="tp-btn" data-do="sendall">올려 둔 리커버리 ' + ready.length + '건 모두 보내기</button></div>' : '')
    + (wait.length ? wait.map(r => '<section class="ph-cls"><div class="row sp base"><b>' + esc(r.student || '') + ' <span class="lab">' + esc(r.group || '') + '</span></b><span class="lab">' + esc(D.when(r.sent)) + '</span></div><p class="ph-req">' + what(r)
        + (r.exam ? '<br><span class="lab">학생 답 ' + esc(r.answer || '빈칸') + ' · 정답 ' + esc(D.answerText(r.format, r.key)) + (REASON[r.reason] ? ' · ' + REASON[r.reason] : '') + '</span>' : '') + (r.note ? '<br>' + esc(r.note) : '') + '</p>'
        + '<div class="x-btns">' + (r.recovery ? '<button type="button" class="tp-btn" data-do="send:' + at(r) + '">' + r.n + '번 리커버리 보내기</button>' : '')
        + '<form data-request="' + at(r) + '"><label class="tp-btn ol h46 x-a">PDF 골라 보내기<input type="file" accept="application/pdf,.pdf" hidden></label><button hidden></button></form></div></section>').join('') : '<section class="ph-cls"><p class="lab">기다리는 요청이 없습니다.</p></section>')
    + (done.length ? '<details class="ph-done"><summary>보낸 것 <span class="num">' + done.length + '</span></summary>' + done.map(r => '<button type="button" class="ph-p" data-do="open:' + at(r) + '"><span class="ph-pn"><b>' + esc(r.student || '') + '</b> <span class="lab">' + esc(r.title) + '</span></span><span class="lab">' + esc(D.when(r.delivered)) + '</span></button>').join('') + '</details>' : '') + '</div>';
}
async function requests(view, ctx) {
  const [list, board] = await Promise.all([D.followup('requests'), SH.load().catch(() => null)]);
  if (!ctx.alive()) return;
  // 학습지 묶음이 맡은 요청은 '올려 둔 리커버리'로 세지 않는다(두 단추가 같은 요청을 보내지 않게)
  const taken = SH.ids(board), rows = list.map(r => taken.has(r.id) ? {...r, recovery: null} : r);
  const pending = rows.filter(r => !r.material).length, ready = rows.filter(r => !r.material && r.recovery);
  if (ctx.lay === 'phone') view.innerHTML = phoneRequests(rows, ready);
  else view.innerHTML = '<div class="x"><a class="back" href="#recovery">‹ 리커버리</a><div class="pc-title"><h1>학생 요청자료</h1><span class="sum">전달 전 <b class="' + (pending ? 'is-warn' : '') + '">' + pending + '</b> · 전체 ' + D.num(rows.length) + '</span>'
    + '<span class="x-acts x-right">' + (ready.length > 1 ? '<button class="tb" data-do="sendall">올려 둔 리커버리 ' + ready.length + '건 모두 보내기</button>' : '') + '<button class="tb ghost" data-do="refresh">새로고침</button></span></div><div id="sheets"></div>'
    + '<div class="x-body">' + (rows.length ? '<div class="wrap"><table class="t roomy"><thead><tr><th scope="col">학생</th><th scope="col">요청</th><th scope="col">학생 답 · 정답</th><th scope="col">이유 · 메모</th><th scope="col">요청한 때</th><th scope="col">상태</th><th scope="col">전달</th></tr></thead><tbody>'
      + rows.map((r, i) => '<tr><th scope="row">' + esc(r.student || '') + (r.group ? ' <span class="lab">' + esc(r.group) + '</span>' : '') + '</th>'
        + '<td>' + (r.exam ? '<a class="x-link" href="#exam/' + esc(r.exam) + '">' + esc(r.title) + '</a>' : r.title === '말로 쓴 요청' ? '<span class="lab">말로 쓴 요청</span>' : esc(r.title) + ' <span class="lab">' + (/강 \d+번$/.test(r.title) ? '수업영상' : '개념') + ' · ' + esc(r.level) + ' · ' + D.num(r.amount) + '문항</span>') + '</td>'
        + '<td>' + (r.exam ? '<span class="num">' + esc(r.answer || '빈칸') + '</span> · <span class="num">' + esc(D.answerText(r.format, r.key)) + '</span>' + (r.wrong ? '' : ' <span class="lab is-ok">맞힘</span>') : '<span class="lab">—</span>') + '</td>'
        + '<td>' + (r.exam ? esc(REASON[r.reason] || '') + (r.note ? '<div class="lab">' + esc(r.note) + '</div>' : '') : r.note ? esc(r.note) : '<span class="lab">—</span>') + '</td>'
        + '<td>' + D.num(D.when(r.sent)) + '</td><td>' + (r.material ? '<span class="bd sent">전달 끝</span>' : '<span class="bd ask">요청 대기</span>') + '</td><td>'
        + (r.material ? '<button type="button" class="x-link" data-do="open:' + i + '">PDF 열기</button> <span class="lab">' + esc(D.when(r.delivered)) + ' 전달</span>'
          : (r.recovery ? '<button type="button" class="tb" data-do="send:' + i + '">' + r.n + '번 리커버리 보내기</button> ' : '')
            + '<form class="x-send" data-request="' + i + '"><input aria-label="' + esc(r.student || '') + ' 학생에게 전달할 PDF" type="file" accept="application/pdf,.pdf" required><button class="tb' + (r.recovery ? ' ghost' : '') + '">PDF 전달</button></form>') + '</td></tr>').join('')
      + '</tbody></table></div><p class="lab">시험 문항 요청은 학생이 시험 결과에서 문항을 골라 보낸 것이고, 개념 요청은 길눈에서 스크랩한 개념으로 보낸 것입니다. 보낸 뒤 2분 안에는 알림의 ‘되돌리기’로 취소할 수 있습니다. 25MB까지.</p>'
      : '<p class="lab">학생이 요청한 문제가 없습니다. 학생이 시험 결과에서 문항을 고르거나 길눈에서 문제를 요청하면 여기에 뜹니다.</p>') + '</div></div>';
  SH.mount(view.querySelector('#sheets'), ctx, {changed: () => requests(view, ctx)}).catch(e => say(e.message));
  view.onclick = async e => {
    const b = e.target.closest('[data-do]'); if (!b) return;
    try {
      if (b.dataset.do === 'refresh') await requests(view, ctx);
      else if (b.dataset.do === 'sendall') {
        b.disabled = true; const done = [];
        for (const r of ready) { try { await D.followup('deliver', {id: r.id, path: r.recovery}); done.push(r); } catch {} }
        navCounts(true);
        say(done.length + '건을 보냈습니다.' + (done.length < ready.length ? ' ' + (ready.length - done.length) + '건은 보내지 못했습니다.' : ''), {err: done.length < ready.length, undo: async () => { for (const r of done) await D.followup('undeliver', {id: r.id}).catch(() => {}); navCounts(true); if (ctx.alive()) await requests(view, ctx); }});
        if (ctx.alive()) await requests(view, ctx);
      }
      else if (b.dataset.do.startsWith('send:')) { const r = rows[Number(b.dataset.do.slice(5))]; b.disabled = true; await D.followup('deliver', {id: r.id, path: r.recovery}); sent(r); }
      else if (b.dataset.do.startsWith('open:')) { const w = window.open('', '_blank'); try { const u = await fileLink(rows[Number(b.dataset.do.slice(5))].material); if (w) w.location = u; else location.href = u; } catch (err) { w?.close(); throw err; } }
    } catch (err) { say(err.message); }
  };
  const sent = async r => {
    navCounts(true);
    say(r.student + ' 학생에게 ' + (r.exam ? r.n + '번 ' : '') + 'PDF를 전달했습니다.', {undo: async () => { await D.followup('undeliver', {id: r.id}); navCounts(true); if (ctx.alive()) await requests(view, ctx); }});
    if (ctx.alive()) await requests(view, ctx);
  };
  view.onchange = e => { if (ctx.lay === 'phone' && e.target.type === 'file' && e.target.form && e.target.files[0]) e.target.form.requestSubmit(); };
  view.onsubmit = async e => {
    const f = e.target.closest('form[data-request]'); if (!f) return;
    e.preventDefault();
    const b = f.querySelector('button'); if (b.disabled) return; b.disabled = true;
    try { const r = rows[Number(f.dataset.request)]; await deliverFile(r.id, f.querySelector('input').files[0]); sent(r); }
    catch (err) { say(err.message); } finally { b.disabled = false; }
  };
}
