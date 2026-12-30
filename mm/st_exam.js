// 학생 시험 쪽 화면: 답 입력(OMR) · 결과(전광판) · 리커버리 · 오답노트 · 요청한 문제.
// 점수·등수·정답률은 서버 값을 그대로 보여 준다(다시 계산하지 않는다).
import {esc, say, go, button, events, classroom, fileLink, rpc} from './school.js';
import {N, day, md, shown, nb, followup, total, head, empty} from './st_util.js';
import {original, notebookPDF, answerPDF, saveBlob} from './st_papers.js';
import {sheet, recoverSheet} from './st_request.js';

const dots = list => list.join('·');
const openFile = async (path, alive) => { const url = await fileLink(path); if (alive()) location.assign(url); };

/* ───────── 답 입력 ───────── */
export function omr(view, e, s) {
  const key = 'mm.omr.' + s.id + '.' + e.id;
  let stored; try { stored = JSON.parse(sessionStorage.getItem(key)); } catch {}
  const answers = Array.isArray(stored) && stored.length === e.items.length ? stored : Array(e.items.length).fill('');
  const late = new Set();   // 시간이 없어 못 푼 문항(시험은 미리 정한 시간을 다 쓰므로 걸린 시간은 묻지 않는다)
  let pad = -1;   // 숫자판이 열린 문항
  view.innerHTML = head(e.title, esc(e.group), 'exam', '시험', true)
    + '<p class="lab st-sub">종이 시험지에 푼 답을 옮겨 적어요 · 제출은 한 번만</p>'
    + '<div class="omr">' + e.items.map((q, i) => '<div class="omr-row"><span class="omr-no">' + (i + 1) + '</span><div class="omr-opts">'
      + (q.format === 'choice'
        ? [1, 2, 3, 4, 5].map(v => '<button type="button" class="omr-b' + (answers[i] === String(v) ? ' on' : '') + '" data-do="pick:' + i + '-' + v + '" aria-label="' + (i + 1) + '번 ' + v + '" aria-pressed="' + (answers[i] === String(v)) + '">' + v + '</button>').join('')
        : '<span class="lab">단답</span><button type="button" class="omr-in st-key' + (answers[i] ? '' : ' empty') + '" data-do="key:' + i + '" aria-label="' + (i + 1) + '번 답">' + esc(answers[i] || '숫자 입력') + '</button>')
      + '</div><span class="omr-pt">' + q.points + '점</span></div>').join('') + '</div>'
    + '<div class="omr-foot st-foot"><div class="row sp base"><span class="lab"><span class="num" id="omr-count"></span> 입력</span><span class="lab is-me" id="omr-blank"></span></div>'
    + button('제출하기', 'check', 'btn xl full') + '<div class="row sp base st-gap"><span class="lab">내면 바로 채점해요 · 늦게 내도 순위에 들어가요</span><a id="omr-paper" class="link-s" target="_blank" rel="noopener" hidden>시험지 PDF</a></div></div>'
    + '<div id="omr-room"></div><div class="st-pad" id="omr-pad" hidden></div><dialog class="st-dialog" id="omr-ask"></dialog>';
  fileLink(e.owner + '/' + e.id + '/paper.pdf').then(u => { const a = view.querySelector('#omr-paper'); if (a) { a.href = u; a.hidden = false; } }).catch(() => {});
  const ask = view.querySelector('#omr-ask'), padEl = view.querySelector('#omr-pad');
  function update() {
    sessionStorage.setItem(key, JSON.stringify(answers));
    const blanks = answers.map((a, i) => a === '' ? i + 1 : 0).filter(Boolean);
    view.querySelector('#omr-count').textContent = (answers.length - blanks.length) + ' / ' + answers.length;
    view.querySelector('#omr-blank').textContent = blanks.length ? (blanks.length <= 4 ? dots(blanks) + '번' : blanks.length + '문항') + ' 빈칸은 오답으로 채점' : '';
  }
  const next = i => e.items.findIndex((q, k) => k > i && q.format !== 'choice');   // 다음 단답 문항
  // 숫자판이 아래 문항을 덮지 않게, 열려 있는 동안 화면 아래를 비우고 지금 문항을 숫자판 위로 올린다
  function room(row) { const h = padEl.hidden ? 0 : padEl.offsetHeight; view.querySelector('#omr-room').style.height = h + 'px'; view.querySelector('.omr-foot').style.display = h ? 'none' : ''; if (h) { row.style.scrollMarginBottom = h + 64 + 'px'; row.scrollIntoView({block: 'nearest'}); } }
  function keypad(i) {
    pad = i;
    padEl.innerHTML = '<div class="row sp base"><b>' + (i + 1) + '번 단답</b><output class="num st-pad-v">' + esc(answers[i] || '—') + '</output></div><div class="st-keys">'
      + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(v => button(v, 'digit:' + v)).join('') + button('±', 'sign') + button('0', 'digit:0') + button('지우기', 'del') + '</div>' + (next(i) < 0 ? button('확인', 'done', 'btn h40 full') : '<div class="btn-pair">' + button('확인', 'done', 'btn ol h40') + button((next(i) + 1) + '번으로', 'next', 'btn h40') + '</div>');
    padEl.hidden = false; room(view.querySelector('[data-do="key:' + i + '"]').closest('.omr-row'));
    const b = view.querySelector('[data-do="key:' + i + '"]'); b.textContent = answers[i] || '숫자 입력'; b.classList.toggle('empty', !answers[i]);
    update();
  }
  update();
  events(view, {
    pick(v, b) { const [i, n] = v.split('-'); answers[i] = answers[i] === n ? '' : n; for (const o of b.parentNode.children) { const on = o === b && answers[i] === n; o.classList.toggle('on', on); o.setAttribute('aria-pressed', String(on)); } update(); },
    key(i) { keypad(+i); },
    digit(n) { const a = answers[pad]; if (a.replace('-', '').length < 6) answers[pad] = (a + n).replace(/^(-?)0+(?=\d)/, '$1'); keypad(pad); },
    sign() { const a = answers[pad]; answers[pad] = a.startsWith('-') ? a.slice(1) : '-' + a; keypad(pad); },
    del() { answers[pad] = answers[pad].slice(0, -1); keypad(pad); },
    done() { if (answers[pad] === '-') answers[pad] = ''; keypad(pad); padEl.hidden = true; room(); pad = -1; },
    next() { if (answers[pad] === '-') answers[pad] = ''; keypad(pad); keypad(next(pad)); },
    check() {
      if (answers.some(a => a !== '' && !/^-?\d{1,6}$/.test(a))) throw Error('단답 숫자 입력을 마쳐 주세요.');
      const blanks = answers.map((a, i) => a === '' ? i + 1 : 0).filter(Boolean);
      ask.innerHTML = '<h2 class="title-17">' + (blanks.length ? (blanks.length <= 4 ? dots(blanks) + '번이' : N(blanks.length) + '문항이') + ' 비어 있어요' : '답을 낼까요?') + '</h2>'
        + '<div class="st-ans omr-check">' + e.items.map((q, i) => '<button type="button" data-do="fix:' + i + '" aria-label="' + (i + 1) + '번 ' + (esc(answers[i]) || '빈칸') + ' 고치기"' + (answers[i] ? '' : ' class="none"') + '><span class="no">' + (i + 1) + '</span><b>' + (answers[i] ? shown(answers[i], q.format) : '빈칸') + '</b></button>').join('') + '</div>'
        + (blanks.length ? '<p class="st-min-q">시간이 없어 못 푼 문항</p><div class="st-tgs">' + blanks.map(n => '<button type="button" class="st-tg" data-do="late:' + n + '" aria-pressed="' + late.has(n) + '">' + n + '번</button>').join('') + '</div>' : '')
        + '<p class="lab">한 번 내면 고칠 수 없어요.</p><div class="btn-pair">'
        + (blanks.length ? button('빈칸인 채 제출', 'send', 'btn ol h40') + button(blanks[0] + '번 입력하기', 'fix:' + (blanks[0] - 1), 'btn h40') : button('돌아가기', 'close', 'btn ol h40') + button('제출', 'send', 'btn h40')) + '</div>';
      ask.showModal();
    },
    close() { ask.close(); },
    fix(i) { ask.close(); if (e.items[i].format === 'choice') view.querySelectorAll('.omr-row')[i].scrollIntoView({block: 'center'}); else keypad(+i); },
    late(n, b) { late.has(+n) ? late.delete(+n) : late.add(+n); b.setAttribute('aria-pressed', String(late.has(+n))); },
    async send() {
      await classroom('submit', {exam: e.id, answers});
      const un = [...late].filter(n => answers[n - 1] === '');
      if (un.length) await rpc('mm_insight', 'extra', {exam: e.id, minutes: null, unfinished: un}).catch(() => say('답은 냈지만 시간이 없어 못 푼 문항은 저장하지 못했어요.'));
      sessionStorage.removeItem(key); ask.close(); go('result/' + e.id); },
  });
}

/* ───────── 결과 ───────── */
let showAll = '';
export async function result(view, e, s, alive) {
  const [b, marks, reqs, mineX, key] = await Promise.all([classroom('board', {exam: e.id}), nb('marks', {exam: e.id}).catch(() => null), followup('requests').catch(() => []), sheet('exam', {exam: e.id}).catch(() => null), rpc('mm_exam_key', 'answers', {exam: e.id}).catch(() => null)]);
  const asked = new Map(reqs.filter(q => q.exam === e.id).map(q => [q.n, q]));
  if (!alive()) return;
  const wrong = new Set(e.wrong || []), n = e.items.length, mine = b.ranks.find(r => r.id === s.id);
  const tie = r => b.ranks.filter(x => x.rank === r.rank).length > 1 ? '공동 ' : '';
  const all = showAll === e.id || b.ranks.length <= 8, list = all ? b.ranks : b.ranks.filter((r, i) => i < 5 || r.id === s.id);
  const info = new Map((mineX?.items || []).map(q => [q.n, q])), left = (e.wrong || []).filter(k => mineX && !info.get(k)?.recovery && !asked.has(k) && !e.corrected?.includes(k));
  const right = e.items.map((_, i) => i + 1).filter(k => !wrong.has(k));
  const tg = (k, kind, label) => '<button type="button" class="st-tg" data-do="mark:' + k + '-' + kind + '" aria-pressed="' + (marks?.[k] === kind) + '">' + label + '</button>';
  const state = k => { const q = asked.get(k), f = info.get(k)?.recovery;
    return f || q?.material ? '<div class="st-wr-s"><span class="lab">리커버리</span>' + button('바로 열기', 'file:' + k, 'st-tg') + '</div>' : q ? '<div class="st-wr-s"><span class="lab">선생님께 보냄</span></div>' : ''; };
  view.innerHTML = '<div class="board"><a class="back" href="#exam">‹ 시험</a><div class="row sp base st-gap"><span class="lab">광장 전광판</span><span class="lab">' + esc(day(e.stamp)) + ' · 응시 ' + N(b.ranks.length) + '명</span></div>'
    + '<h1 class="st-board-t">' + esc(e.title) + '</h1>'
    + list.map(r => '<div class="board-row' + (r.id === s.id ? ' me' : '') + '"><span class="k">' + r.rank + '</span><span class="nm">' + esc(r.nickname) + (r.id === s.id ? ' (나)' : '') + '</span>'
      + (r.id === s.id ? '<span class="sc">' + e.score + '</span><span class="lab st-like"><span role="img" aria-label="따봉">👍</span> ' + N(r.likes) + '</span>' : '<button type="button" class="chip" data-do="like:' + r.id + '" aria-label="' + esc(r.nickname) + ' 따봉">👍 ' + N(r.likes) + '</button>') + '</div>').join('')
    + (all ? '' : '<button type="button" class="st-more-rank" data-do="all">전체 ' + b.ranks.length + '명 보기</button>') + '</div>'
    + '<section class="sec first"><div class="row base st-score"><span class="n-30">' + e.score + '</span><span class="lab">/ ' + N(total(e)) + '점</span><span class="grow"></span><span>' + tie(mine || {rank: e.rank}) + N(e.rank) + '위 / ' + N(b.ranks.length) + '</span></div>'
    + '<p class="lab">' + (wrong.size ? '시험을 내서 도시에 건물 1채가 들어섰어요.' : '전부 맞혔어요. 건물 1채와 주민 1명이 생겼어요.') + '</p></section>'
    + (wrong.size ? '<section class="sec"><div class="sec-hd"><span class="sec-t">틀린 문항</span></div>'
      + (b.items || []).map((r, i) => '<div class="st-wrong"><div class="li h44 last"><b class="num st-wn">' + r.n + '번</b><span class="lab grow">정답률 ' + N(b.rates[r.n - 1]) + '%</span>' + (marks ? tg(r.n, 'careless', '계산 실수') : '') + '<button type="button" class="st-tg" data-do="clip:' + r.n + '">개념서에 담기</button></div><canvas class="st-crop" data-i="' + i + '"></canvas>' + state(r.n) + '</div>').join('')
      + (left.length ? '<button type="button" class="btn full st-act st-gap" data-do="left">' + dots(left) + '번 리커버리 요청</button>' : (e.wrong || []).some(k => asked.has(k)) ? '<a class="btn ol full st-a st-gap" href="#requests">보낸 요청 보기</a>' : '')
      + '<button type="button" class="btn ol full st-gap" data-do="bulk">틀린 문항 개념 일괄 담기</button></section>' : '')
    + (key ? '<section class="sec" id="st-key"><div class="sec-hd"><span class="sec-t">정답</span></div><div class="st-ans">' + key.items.map(q => '<div><span class="no">' + q.n + '</span><b>' + esc(shown(q.answer, q.format)) + '</b>' + (wrong.has(q.n) ? '<span class="my">' + (q.mine ? '내 답 ' + esc(shown(q.mine, q.format)) : '빈칸') + '</span>' : '') + '</div>').join('') + '</div>'
      + '<div class="btn-pair st-gap">' + (key.solutions ? button('해설 PDF', 'solutions', 'btn dk') : '') + button('빠른정답 PDF', 'quick', 'btn ol') + '</div></section>' : '')
    + '<section class="sec"><div class="sec-hd"><span class="sec-t">문항별 · 반 정답률</span><span class="lab">' + (wrong.size ? '틀린 문항 ' + N(dots([...wrong])) + '번' : '전부 정답') + '</span></div>'
    + '<div class="items st-items">' + e.items.map((_, i) => '<div class="item' + (wrong.has(i + 1) ? ' bad' : '') + '"><span class="no">' + (i + 1) + '</span><span class="mk">' + (wrong.has(i + 1) ? '×' : '○') + '</span><span class="rt">' + (b.rates?.[i] ?? '') + '</span></div>').join('') + '</div></section>'
    + (marks && right.length ? '<section class="sec"><div class="sec-hd"><span class="sec-t">찍어서 맞힌 문항</span><span class="lab">누르면 오답노트에 담아요</span></div><div class="st-tgs">' + right.map(k => tg(k, 'guess', k + '번')).join('') + '</div></section>' : '')
    + (right.length ? '<section class="sec"><div class="sec-hd"><span class="sec-t">맞힌 문항도 개념서에 담기</span><span class="lab">다시 볼 문항을 골라요</span></div><div class="st-tgs">' + right.map(k => '<button type="button" class="st-tg" data-do="clip:' + k + '">' + k + '번</button>').join('') + '</div></section>' : '')
    + (right.length ? '<section class="sec"><div class="sec-hd"><span class="sec-t">맞힌 문항 리커버리 요청</span></div><div class="st-req">'
      + right.map(k => { const q = asked.get(k);
        return q ? (q.material ? '<button type="button" class="st-tg on" data-do="got:' + k + '">' + k + '번 받음</button>' : '<button type="button" class="st-tg on" data-do="undo:' + k + '" aria-label="' + k + '번 요청 취소">' + k + '번 요청함 ✕</button>')
          : '<button type="button" class="st-tg" data-do="req:' + k + '">' + k + '번</button>'; }).join('')
      + '</div></section>' : '')
    + '<section class="sec"><div class="btn-pair">' + (wrong.size ? '<a class="btn dk st-a" href="#recovery/' + e.id + '">리커버리 ' + wrong.size + '문항</a>' : '') + '<a class="btn ol st-a" href="#notes">오답노트</a></div></section>';
  events(view, {
    all() { showAll = e.id; go('result/' + e.id); },
    async solutions() { await openFile(e.owner + '/' + e.id + '/solutions.pdf', alive); },
    async quick() { saveBlob(await answerPDF(e.title, key.items), e.title + ' 빠른정답.pdf'); },
    async like(target) { await classroom('like', {exam: e.id, target}); go('result/' + e.id); },
    async clip(k) { const m = await import('./st_books.js'); await m.clipItem(e.id, +k, e.title + ' ' + k + '번'); },
    async bulk() { const m = await import('./st_save.js'); await m.bulkSheet(e); },
    async req(k) {
      const sent = await requestSheet(e, +k, wrong.has(+k)); if (!sent || !alive()) return;
      go('result/' + e.id);
      say(k + '번 요청을 보냈어요. ', {err: false, label: '취소', undone: k + '번 요청을 취소했어요.', undo: async () => {
        const q = (await followup('requests')).find(x => x.exam === e.id && x.n === +k && !x.material); if (q) await followup('cancel-item', {id: q.id}); if (alive()) go('result/' + e.id); }});
    },
    async left() { if (await recoverSheet({exam: e.id, title: e.title, ns: left}, mineX.how) && alive()) go('result/' + e.id); },
    async file(k) { await openFile(info.get(+k)?.recovery || asked.get(+k).material, alive); },
    async undo(k) { const q = asked.get(+k); await followup('cancel-item', {id: q.id}); say(k + '번 요청을 취소했어요.', {err: false}); go('result/' + e.id); },
    async got(k) { await openFile(asked.get(+k).material, alive); },
    async mark(v, btn) {
      const [k, kind] = v.split('-'), on = btn.getAttribute('aria-pressed') !== 'true';
      await nb('mark', {exam: e.id, n: +k, mark: on ? kind : null});
      btn.setAttribute('aria-pressed', String(on));
      say(on ? (kind === 'careless' ? k + '번을 오답노트에서 뺐어요.' : k + '번을 오답노트에 담았어요.') : '되돌렸어요.');
    },
  });
  for (const c of view.querySelectorAll('canvas.st-crop')) {
    if (!alive()) return;
    try { await original(c, {...b.items[+c.dataset.i], owner: e.owner, exam: e.id}); } catch { c.remove(); }
  }
}

/* 문항 리커버리 요청 창(아래에서 올라옴): 이유 하나 + 한 줄 메모. 보내면 true. */
function requestSheet(e, k, isWrong) {
  const d = document.createElement('dialog'); d.className = 'st-sheet'; d.setAttribute('aria-labelledby', 'rq-t');
  const opts = [['모름', '풀이를 모르겠어요'], ['찍음', '찍어서 맞혔어요'], ['다시', '한 번 더 풀고 싶어요']];
  const first = isWrong ? '모름' : '찍음';
  d.innerHTML = '<form method="dialog"><h2 id="rq-t">' + k + '번 리커버리 요청</h2><p>선생님이 비슷한 문제를 골라 보내 줘요.</p>'
    + '<fieldset class="why"><legend class="lab" style="position:absolute;left:-9999px">요청 이유</legend>' + opts.map(([v, l]) => '<label><input type="radio" name="reason" value="' + v + '"' + (v === first ? ' checked' : '') + '>' + l + '</label>').join('') + '</fieldset>'
    + '<textarea name="note" maxlength="120" placeholder="막힌 곳을 한 줄로 적어도 돼요 (선택)"></textarea>'
    + '<div class="btn-pair"><button type="button" class="btn ol" data-close>닫기</button><button class="btn dk">요청 보내기</button></div></form>';
  document.body.append(d);
  return new Promise(done => {
    let ok = false;
    d.querySelector('[data-close]').onclick = () => d.close();
    d.addEventListener('click', ev => { if (ev.target === d) d.close(); });
    d.querySelector('form').onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target, b = f.querySelector('.btn.dk'); if (b.disabled) return; b.disabled = true;
      try { await followup('request-item', {exam: e.id, n: k, reason: f.elements.reason.value, note: f.elements.note.value}); ok = true; d.close(); }
      catch (err) { say(err.message); b.disabled = false; }
    };
    d.addEventListener('close', () => { d.remove(); done(ok); });
    d.showModal();
  });
}

/* ───────── 리커버리 ───────── */
export function recoveryList(view, s) {
  const rows = s.exams.filter(e => e.score != null && e.wrong?.length);
  view.innerHTML = head('리커버리', '받은 문제지 ' + N(rows.length), 'more', '더보기')
    + '<section class="sec first st-flush">' + (rows.map(e => '<a class="li h52 st-link" href="#recovery/' + e.id + '"><span class="grow st-two"><b>' + esc(e.title) + '</b><span class="lab">' + esc(day(e.stamp)) + ' · 틀림 ' + N(dots(e.wrong)) + '번</span></span>'
      + '<span class="lab">고침 ' + N((e.corrected || []).length + ' / ' + e.wrong.length) + '</span><span class="chev">›</span></a>').join('') || empty('틀린 문항이 있는 시험이 생기면 여기에 리커버리가 쌓여요.')) + '</section>';
}
export function recovery(view, e, alive) {
  view.innerHTML = head('리커버리 숙제', esc(day(e.stamp)), 'result/' + e.id, '결과', true) + '<p class="lab st-sub">' + esc(e.title) + ' · 틀린 문항마다 문제와 해설이 있어요</p>'
    + '<section class="sec first st-flush">' + e.wrong.map(n => {
      const done = e.corrected?.includes(n);
      return '<div class="li h52"><b class="num st-wn">' + n + '번</b><span class="grow"></span>' + button('PDF 열기', 'pdf:' + n, 'st-tg') + (done ? '<span class="lab is-ok st-done">고침 완료</span>' : button('고쳤어요', 'correct:' + n, 'st-tg')) + '</div>';
    }).join('') + '</section>';
  events(view, {
    async pdf(n) { try { await openFile(e.owner + '/' + e.id + '/r' + n + '.pdf', alive); } catch { throw Error('아직 리커버리 문제지가 올라오지 않았어요. 선생님께 말씀해 주세요.'); } },
    async correct(n) { await followup('correct', {exam: e.id, n: Number(n)}); if (alive()) go('recovery/' + e.id); },
  });
}

/* ───────── 오답노트 ───────── */
const MARK = {guess: '찍어서 맞힘', scrap: '담음'};
const LEVELS = ['킬러', '어려움', '상', '보통', '중', '쉬움', '하'];
let nv = {tab: 'todo', by: 'exam', kind: ''};
export function resetNotes() { nv = {tab: 'todo', by: 'exam', kind: ''}; showAll = ''; }
export async function notebook(view, alive) {
  const data = await nb('list'); if (!alive()) return;
  const all = data.items, todo = all.filter(r => !r.solved), done = all.filter(r => r.solved);
  const pick = nv.tab === 'todo' ? todo : nv.tab === 'done' ? done : all;
  const rows = nv.kind ? pick.filter(r => r.kind === nv.kind) : pick;
  const tab = (group, key, label, n) => '<button type="button" data-do="' + group + ':' + key + '" class="' + (nv[group] === key ? 'on' : '') + '" aria-pressed="' + (nv[group] === key) + '">' + label + (n == null ? '' : ' ' + N(n)) + '</button>';
  const groups = new Map();
  const keyOf = r => nv.by === 'kind' ? r.kind : nv.by === 'level' ? (r.level || '난이도 미정') : r.title + ' · ' + md(r.date);
  for (const r of rows) { const k = keyOf(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  let order = [...groups.keys()];
  if (nv.by === 'kind') order.sort((a, z) => groups.get(z).length - groups.get(a).length || a.localeCompare(z));
  if (nv.by === 'level') order.sort((a, z) => (LEVELS.indexOf(a) + 1 || 99) - (LEVELS.indexOf(z) + 1 || 99));
  const line = r => {
    const i = all.indexOf(r);
    return '<details class="st-nb" data-i="' + i + '"><summary class="li h54"><span class="grow st-two"><b>' + (nv.by === 'exam' ? '' : esc(r.title) + ' ') + r.n + '번</b>'
      + '<span class="lab st-ans">내 답 ' + shown(r.mine, r.format) + ' · 정답 ' + shown(r.answer, r.format) + (r.mark ? ' · ' + MARK[r.mark] : '') + (r.solved ? ' · 다시 맞힘' : '') + '</span></span>'
      + '<span class="st-two st-r"><span class="lab">' + (r.rate != null ? '정답률 ' + N(r.rate) + '%' : '') + '</span><span class="lab">' + esc(nv.by === 'kind' ? (r.level || '') : nv.by === 'level' ? r.kind : r.kind + (r.level ? ' · ' + r.level : '')) + '</span></span></summary>'
      + '<div class="st-nb-body"><p class="lab">' + esc(day(r.date)) + ' · ' + N(r.points) + '점' + (r.reason ? ' · ' + esc(r.reason) : '') + (r.tries ? ' · 다시 푼 횟수 ' + N(r.tries) : '') + '</p><canvas class="st-crop"></canvas>'
      + (r.solved ? '' : '<form class="st-retry" data-i="' + i + '"><input class="field num" name="answer" inputmode="numeric" autocomplete="off" maxlength="7" required aria-label="다시 푼 답" placeholder="' + (r.format === 'choice' ? '1~5' : '답') + '"><button type="submit" class="btn h40">다시 풀기</button></form>')
      + '<div class="st-tgs">' + (r.hand ? button('손풀이 보기', 'file:hand-' + i, 'st-tg') : '') + (r.recovery ? button('리커버리', 'file:recovery-' + i, 'st-tg') : '')
      + (r.answer == null ? button('정답 보기', 'reveal:' + i, 'st-tg') : '') + button('개념서에 담기', 'clip:' + i, 'st-tg') + button('빼기', 'hide:' + i, 'st-tg') + '</div></div></details>';
  };
  view.innerHTML = head('오답노트', '담은 문항 ' + N(all.length), 'exam', '시험')
    + '<nav class="tabs st-tabs">' + tab('tab', 'todo', '다시 풀 것', todo.length) + tab('tab', 'done', '다시 맞힘', done.length) + tab('tab', 'all', '전체', all.length) + '</nav>'
    + (data.weak.length ? '<section class="sec"><div class="sec-hd"><span class="sec-t">약점 유형</span><span class="lab">담긴 문항 / 푼 문항 · 누르면 그 유형만</span></div>'
      + data.weak.map(w => '<button type="button" class="li h44 st-row' + (nv.kind === w.kind ? ' on' : '') + '" data-do="kind:' + esc(w.kind) + '" aria-pressed="' + (nv.kind === w.kind) + '"><span class="grow">' + esc(w.kind) + '</span>' + N(w.misses + ' / ' + w.total) + '</button>').join('') + '</section>' : '')
    + '<section class="sec st-flush"><div class="sec-hd st-in"><span class="sec-t">' + (nv.kind ? esc(nv.kind) + ' ' : '') + '문항 ' + N(rows.length) + '</span><nav class="tabs st-by">' + tab('by', 'exam', '시험별') + tab('by', 'kind', '유형별') + tab('by', 'level', '난이도별') + '</nav></div>'
    + (rows.length ? order.map(k => '<div class="st-grp"><span>' + esc(k) + '</span>' + N(groups.get(k).length) + '</div>' + groups.get(k).map(line).join('')).join('')
      : empty(all.length ? '이 목록에는 문항이 없어요. 위 탭을 바꿔 보세요.' : '시험을 내면 틀린 문항이 여기에 쌓여요.')) + '</section>'
    + '<section class="sec">' + (todo.length ? button('다시 풀 것 ' + todo.length + '문항 PDF로 받기', 'pdf', 'btn dk full') : '')
    + '<p class="lab st-note">모든 시험의 틀린 문항과 찍어서 맞힌 문항이 담겨요. 다시 풀어서 맞히면 ‘다시 맞힘’으로 옮겨져요.'
    + (data.careless ? ' 계산 실수로 표시한 ' + data.careless + '문항은 빠져 있어요.' : '') + (data.hidden ? ' 직접 뺀 문항 ' + data.hidden + '개.' : '') + '</p></section>';

  for (const d of view.querySelectorAll('details.st-nb')) d.addEventListener('toggle', async () => {
    const c = d.querySelector('canvas'); if (!d.open || !c || c.dataset.drawn) return;
    c.dataset.drawn = '1';
    try { await original(c, all[+d.dataset.i]); } catch { c.remove(); }
  });
  for (const f of view.querySelectorAll('form.st-retry')) f.onsubmit = async ev => {
    ev.preventDefault();
    const r = all[+f.dataset.i], b = f.querySelector('button'), answer = f.answer.value.trim();
    if (b.disabled) return; b.disabled = true;
    try {
      const out = await nb('retry', {exam: r.exam, n: r.n, answer});
      if (out.correct) { say('맞았어요. ‘다시 맞힘’으로 옮겼어요.'); go('notes'); return; }
      say(out.answer != null ? '아쉬워요. 정답은 ' + (shown(out.answer, r.format)) + '이에요.' : '아직 아니에요. 한 번 더 풀어 보세요.');
      if (out.answer != null) { r.answer = out.answer; f.closest('details').querySelector('.st-ans').innerHTML = '내 답 ' + shown(r.mine, r.format) + ' · 정답 ' + shown(r.answer, r.format); }
      f.answer.value = '';
    } catch (err) { say(err.message); } finally { b.disabled = false; }
  };
  events(view, {
    tab(k) { nv.tab = k; go('notes'); },
    by(k) { nv.by = k; go('notes'); },
    kind(k) { nv.kind = nv.kind === k ? '' : k; go('notes'); },
    async file(v) { const [kind, i] = v.split('-'); try { await openFile(all[+i][kind], alive); } catch { throw Error('자료를 열 수 없어요. 잠시 뒤 다시 눌러 주세요.'); } },
    async reveal(i) { const r = all[+i], out = await nb('reveal', {exam: r.exam, n: r.n}); say('정답은 ' + shown(out.answer, r.format) + '이에요.'); go('notes'); },
    async clip(i) { const r = all[+i], m = await import('./st_books.js'); await m.clipItem(r.exam, r.n); },
    async hide(i) { const r = all[+i]; await nb('hide', {exam: r.exam, n: r.n}); say(r.n + '번을 오답노트에서 뺐어요.'); go('notes'); },
    async pdf() { saveBlob(await notebookPDF(todo), 'MM-오답노트.pdf'); },
  });
}
