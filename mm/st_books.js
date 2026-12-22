// 나만의 개념서(학생). 목록 #books(학생 메인 탭) · 한 권 #books/<id> · 스크랩함 #books/inbox · #books/new는 목록 + 새 개념서 창
// 스크랩은 복사하지 않고 여러 개념서가 함께 쓴다. 지우는 곳은 스크랩함 하나. 합본 PDF는 브라우저에서 pdf-lib로 만든다.
// 담기는 ‘개념서에 저장’ 창(st_save.js) 하나로 한다. 한 권 화면의 고르기·탭·순서는 다시 불러오지 않고 그 자리에서 고친다.
import {esc, say, go, events, rpc} from './school.js';
import {head, empty, N, CIRCLE} from './st_util.js';
import {original, saveBlob, pdflib} from './st_papers.js';
import {shelf, shelfNow, noteToggle, forgetShelf, libFile, bookSaved, BOOK_MB} from './st_cache.js';

const cb = (op, data = {}) => rpc('mm_conceptbook', op, data);
let st = {id: null, tab: 'all', sel: new Set(), order: false};

/* ───────── 작은 창(확인·새 개념서) ───────── */
function dialog(html) {
  return new Promise(done => {
    const d = document.createElement('dialog'); d.className = 'st-dialog'; d.innerHTML = html; document.body.append(d);
    d.addEventListener('click', e => { const b = e.target.closest('button[value]'); if (b) { e.preventDefault(); d.close(b.value); } });
    d.addEventListener('close', () => { done(d.returnValue || null); d.remove(); });
    d.showModal();
  });
}
const confirmBox = (text, yes) => dialog('<p>' + esc(text) + '</p><div class="btn-pair"><button type="button" class="btn ol" value="">취소</button><button type="button" class="btn dk" value="yes">' + esc(yes) + '</button></div>');
// 새 개념서: 이름만 받는 작은 창(고른 스크랩이 있으면 같이 넣는다). 만든 개념서 {id, title}을 돌려준다.
function newBook(clips = []) {
  return new Promise(done => {
    const d = document.createElement('dialog'); d.className = 'st-dialog'; let made = null;
    d.innerHTML = '<form id="cb-new" class="form"><label>새 개념서 이름 (1~30자)<input name="title" maxlength="30" required autocomplete="off" placeholder="예: 수열 다시 볼 것"></label>'
      + (clips.length ? '<p class="lab">고른 ' + N(clips.length) + '개를 넣어요.</p>' : '') + '<div class="btn-pair"><button type="button" class="btn ol" data-x>취소</button><button type="submit" class="btn dk">만들기</button></div></form>';
    document.body.append(d); d.addEventListener('close', () => { d.remove(); done(made); }); d.querySelector('[data-x]').onclick = () => d.close();
    d.querySelector('form').onsubmit = async e => {
      e.preventDefault(); const b = e.target.querySelector('[type=submit]'); if (b.disabled) return; b.disabled = true;
      try { made = await cb('create', {title: e.target.title.value.trim(), clips}); forgetShelf(); say('‘' + made.title + '’을 만들었어요.'); d.close(); } catch (err) { say(err.message); } finally { b.disabled = false; }
    };
    d.showModal(); d.querySelector('input').focus();
  });
}

// 안내 줄의 ‘PDF 받기’: 개념서를 열지 않고 그 자리에서 합본 PDF를 만든다(전자책·시험 결과에서 함께 쓴다)
export const PDF_BTN = '<button type="button" data-pdf>PDF 받기</button>';
export function toastPdf(t, id) {
  const b = t.querySelector('[data-pdf]'); if (!b) return;
  b.onclick = async () => {
    if (b.disabled) return; b.disabled = true; clearTimeout(t.hideAt);
    try { await bookPdf(id, n => { b.textContent = '만드는 중 ' + n; }); } catch (e) { say(e.message); } finally { if (b.isConnected) t.classList.remove('on'); }
  };
}
/* 전자책·시험 결과·오답노트에서 담은 뒤 띄우는 안내 줄 ‘{개념서}에 담았어요 · 바꾸기 · PDF 받기’ → 저장 창 */
export function clipped(r, target, label) {
  let t = document.querySelector('.st-toast');
  if (!t) { t = document.createElement('div'); t.className = 'st-toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.innerHTML = '<span class="grow">' + (r.book ? esc(r.title) + '에 담았어요' : '스크랩함에 담았어요' + (r.full ? ' · 개념서가 꽉 찼어요' : '')) + '</span><button type="button">' + (r.book ? '바꾸기' : '개념서 고르기') + '</button>' + (r.book ? PDF_BTN : '');
  t.classList.add('on'); clearTimeout(t.hideAt); t.hideAt = setTimeout(() => t.classList.remove('on'), 6000);
  t.querySelector('button').onclick = async () => {
    t.classList.remove('on');
    try { const m = await import('./st_save.js'); await m.saveSheet(target, label); } catch (e) { say(e.message); }
  };
  toastPdf(t, r.book);
}
export async function clipItem(exam, n, label) { const r = await cb('clip', {exam, n}); forgetShelf(); clipped(r, {exam, n}, label); return r; }
export async function clipUnit(unit, label) {
  const r = await cb('clip', {unit}); if (!shelfNow()) await shelf().catch(() => {});
  noteToggle(unit, r.book, true, r.title); clipped(r, {unit}, label); return r;
}

/* ───────── 목록(메인 탭) ───────── */
export async function books(view, alive, create = false) {
  const [L, ebook] = await Promise.all([cb('list'), shelf().then(s => bookSaved(s.edition)).catch(() => false)]); if (!alive()) return;
  const row = (b, last) => '<div class="li h54 st-bk' + (last ? ' last' : '') + '"><a class="grow st-link" href="#books/' + b.id + '"><span class="st-two"><b>' + esc(b.title) + '</b><span class="lab">'
    + (b.auto ? '이번 달 오답이 저절로 담겨요 · ' : '') + '개념 ' + N(b.units) + ' · 문항 ' + N(b.items) + '</span></span></a>' + (b.units + b.items ? '<button type="button" class="st-tg" data-do="pdf:' + b.id + '" aria-label="' + esc(b.title) + ' PDF 받기">PDF</button>' : '') + '<a class="st-chev" href="#books/' + b.id + '" tabindex="-1" aria-hidden="true"><span class="chev">›</span></a></div>';
  view.innerHTML = head('개념서', '개념서 ' + N(L.books.length) + '권')
    + '<section class="sec st-flush"><a class="li h54 st-link" href="#book"><span class="grow st-two"><b>길눈 전자책</b><span class="lab">개념 제목을 누르면 담기고, 꾹 누르면 담을 개념서를 골라요</span></span><span class="chev">›</span></a>'
    + '<a class="li h54 st-link last" href="#books/inbox"><span class="grow st-two"><b>스크랩함</b><span class="lab">개념 ' + N(L.inbox.units) + ' · 문항 ' + N(L.inbox.items)
    + (L.inbox.loose ? ' · 개념서에 없는 것 ' + N(L.inbox.loose) : '') + '</span></span><span class="chev">›</span></a>'
    + (ebook ? '' : '<div class="li h44 last st-dl"><span class="grow lab" id="dlnote">전자책을 미리 받아 두면 버벅임 없이 열려요 · ' + BOOK_MB + 'MB라 와이파이에서 받으세요</span><button type="button" class="link-s st-h40" data-do="download">받아 두기</button></div>') + '</section>'
    + '<section class="sec st-flush"><div class="sec-hd st-in"><span class="sec-t">내 개념서</span>' + (L.books.length < 50 ? '<button type="button" class="link-s st-a st-h40" data-do="create">새 개념서</button>' : '<span class="lab">50권까지</span>') + '</div>'
    + (L.books.length ? L.books.map((b, i) => row(b, i === L.books.length - 1)).join('') : empty('시험에서 틀린 문항이 생기면 이번 달 개념서가 저절로 만들어져요. 길눈 전자책에서 개념 제목을 눌러 직접 담을 수도 있어요.')) + '</section>'
    + '<section class="sec"><p class="lab st-note">스크랩은 여러 개념서가 함께 써요. 개념서를 지워도 스크랩함에는 남아요. 스크랩을 지우는 곳은 스크랩함 하나예요.</p></section>';
  const make = async () => { const r = await newBook(); if (r) go('books/' + r.id); else if (create) go('books'); };
  events(view, {
    create: make,
    async pdf(id, btn) { try { await bookPdf(id, n => { btn.textContent = n; }); } finally { btn.textContent = 'PDF'; } },
    async download(_, btn) {
      const note = view.querySelector('#dlnote'); btn.disabled = true;
      try {
        const s = await shelf();
        await libFile(s.edition, 'book.pdf', (got, all) => { if (all) note.textContent = '전자책 받는 중 ' + Math.floor(100 * got / all) + '%'; });
        note.textContent = '전자책을 받아 두었어요. 이제 바로 열려요.'; btn.remove();
      } catch (e) { say(e.message); btn.disabled = false; }
    },
  });
  if (create) make();
}

/* ───────── 한 권(스크랩함 포함) ───────── */
const plain = (v, format) => v == null ? '?' : v === '' ? '빈칸' : format === 'choice' && CIRCLE[+v - 1] ? CIRCLE[+v - 1] : String(v);
const itemName = r => (r.title || '지난 시험') + ' ' + r.n + '번';
const unitName = r => (r.code ? r.code + ' ' : '') + r.title;

export async function book(view, id, alive) {
  if (st.id !== id) st = {id, tab: 'all', sel: new Set(), order: false};
  let B = await cb('book', {id}); if (!alive()) return;
  const inbox = id === 'inbox';
  const meta = r => r.kind === 'unit'
    ? '길눈' + (r.page ? ' ' + N(r.page) + '쪽' : '') + (r.source === 'wrong' ? ' · 틀린 문항에서' : '')
    : esc(r.chapter || '') + ' · 내 답 ' + esc(plain(r.mine, r.format)) + (r.answer != null ? ' · 정답 ' + esc(plain(r.answer, r.format)) : '') + (r.wrong ? '' : ' · 맞힌 문항');
  let rows, list;
  function bar() {
    const k = st.sel.size, el = view.querySelector('.st-cb-bar');
    el.innerHTML = k
      ? '<div class="lab">' + N(k) + '개 골랐어요</div><div class="btn-pair st-gap"><button type="button" class="btn dk h40" data-do="newbook">새 개념서로 ' + k + '개</button><button type="button" class="btn ol h40" data-do="put">다른 개념서에 넣기</button></div>'
        + '<button type="button" class="link-s st-linkbtn" data-do="' + (inbox ? 'unclip' : 'out') + '">' + (inbox ? '스크랩에서 지우기' : '이 개념서에서 빼기') + '</button>'
      : inbox ? '<p class="lab st-note">여기서 지우면 모든 개념서에서도 빠져요.</p>' : rows.length && !st.order ? '<button type="button" class="btn dk full" data-do="pdf">합본 PDF 받기</button>' : '';
    const allBtn = view.querySelector('[data-do=all]'); if (allBtn) allBtn.textContent = list.every(r => st.sel.has(r.id)) ? '고르기 풀기' : '모두 고르기';
  }
  function draw() {
    rows = B.rows;
    for (const k of [...st.sel]) if (!rows.some(r => r.id === k)) st.sel.delete(k);
    if (st.order) st.tab = 'all';
    list = rows.filter(r => st.tab === 'all' || r.kind === st.tab); const units = rows.filter(r => r.kind === 'unit').length;
    const tab = (key, label, n) => '<button type="button" data-do="tab:' + key + '" class="' + (st.tab === key ? 'on' : '') + '" aria-pressed="' + (st.tab === key) + '">' + label + ' ' + N(n) + '</button>';
    const line = (r, i) => '<div class="st-cb"><div class="li h54' + (i === list.length - 1 ? ' last' : '') + '">'
      + (st.order ? '' : '<label class="st-check"><input type="checkbox" data-sel="' + r.id + '"' + (st.sel.has(r.id) ? ' checked' : '') + ' aria-label="' + esc(r.kind === 'unit' ? unitName(r) : itemName(r)) + ' 고르기"></label>')
      + '<button type="button" class="grow st-two st-bare st-open" data-do="open:' + r.id + '"><b>' + esc(r.kind === 'unit' ? unitName(r) : itemName(r)) + '</b><span class="lab">' + meta(r)
      + (inbox ? ' · 개념서 ' + N(r.books) + '권' : '') + '</span></button>'
      + (st.order ? '<button type="button" class="st-ord" data-do="up:' + r.id + '" aria-label="위로"' + (i ? '' : ' disabled') + '>↑</button><button type="button" class="st-ord" data-do="down:' + r.id + '" aria-label="아래로"' + (i < list.length - 1 ? '' : ' disabled') + '>↓</button>'
        : '<button type="button" class="st-more" data-do="save:' + r.id + '" aria-label="' + esc(r.kind === 'unit' ? unitName(r) : itemName(r)) + ' 개념서에 저장">담기</button>')
      + '</div>' + (r.kind === 'item' ? '<canvas class="st-crop" data-crop="' + r.id + '" hidden></canvas>' : '') + '</div>';
    view.innerHTML = head(B.title, inbox ? '스크랩 ' + N(rows.length) + '개' : (B.auto ? '이번 달 자동' : ''), 'books', '개념서', true)
      + (inbox ? '' : '<nav class="st-tools st-cb-tools">' + '<button type="button" data-do="rename">이름 바꾸기</button>' + (rows.length > 1 ? '<button type="button" data-do="ordering" aria-pressed="' + st.order + '">' + (st.order ? '순서 다 바꿨어요' : '≡ 순서 바꾸기') + '</button>' : '') + '<span class="grow"></span><button type="button" data-do="drop">개념서 지우기</button></nav>')
      + (st.order ? '' : '<nav class="tabs st-tabs">' + tab('all', '전체', rows.length) + tab('unit', '개념', units) + tab('item', '오답 문항', rows.length - units) + (list.length ? '<span class="grow"></span><button type="button" data-do="all"></button>' : '') + '</nav>')
      + '<section class="sec st-flush">' + (list.length ? list.map(line).join('') : empty(inbox ? '아직 스크랩이 없어요. 시험에서 틀리거나 전자책에서 개념 제목을 누르면 담겨요.' : '담긴 것이 없어요. 스크랩함에서 골라 넣을 수 있어요.')) + '</section>'
      + '<div class="st-cb-bar"></div>';
    bar();
  }
  draw();
  // 고르기는 그 자리에서(서버·화면 다시 그리기 없음)
  view.onchange = e => { const c = e.target.closest('input[data-sel]'); if (!c) return; c.checked ? st.sel.add(c.dataset.sel) : st.sel.delete(c.dataset.sel); bar(); };
  const again = async () => { B = await cb('book', {id}); if (alive()) draw(); };
  async function move(clip, d) {
    const o = rows.map(r => r.id), i = o.indexOf(clip), j = i + d; if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]]; B.rows = o.map(x => rows.find(r => r.id === x)); draw();
    try { await cb('order', {book: id, clips: o}); } catch (e) { say(e.message); again(); }
  }
  const target = r => r.kind === 'unit' ? {unit: r.unit} : {exam: r.exam, n: r.n};
  events(view, {
    tab(key) { st.tab = key; draw(); },
    all() { const on = list.every(r => st.sel.has(r.id)); for (const r of list) on ? st.sel.delete(r.id) : st.sel.add(r.id); view.querySelectorAll('input[data-sel]').forEach(c => { c.checked = st.sel.has(c.dataset.sel); }); bar(); },
    async open(cid) {
      const r = rows.find(x => x.id === cid); if (!r) return;
      if (r.kind === 'unit') return r.page ? go('book/' + r.page) : say('전자책에서 찾을 수 없는 개념이에요.');
      const c = view.querySelector('canvas[data-crop="' + cid + '"]'); c.hidden = !c.hidden;
      if (!c.hidden && !c.dataset.drawn) { c.dataset.drawn = '1'; try { await original(c, r); } catch (e) { c.remove(); say(e.message); } }
    },
    async save(cid) {
      const r = rows.find(x => x.id === cid); if (!r) return;
      const m = await import('./st_save.js'), out = await m.saveSheet(target(r), r.kind === 'unit' ? unitName(r) : itemName(r));
      if (out.changed && (inbox || !out.on.has(id))) again();
    },
    up: c => move(c, -1), down: c => move(c, 1),
    ordering() { st.order = !st.order; st.sel.clear(); draw(); },
    rename() { renameBox(B, id, again); },
    async drop() {
      if (await confirmBox('‘' + B.title + '’을 지울까요? 담긴 스크랩은 스크랩함에 남아요.', '지우기') !== 'yes') return;
      await cb('remove-book', {book: id}); forgetShelf(); say('개념서를 지웠어요. 스크랩은 스크랩함에 남아 있어요.'); go('books');
    },
    async newbook() { const r = await newBook([...st.sel]); if (r) { st.sel.clear(); go('books/' + r.id); } },
    async put() {
      const m = await import('./st_save.js'), to = await pickBook(inbox ? null : id); if (!to) return;
      if (to === 'new') return this.newbook();
      const r = await cb('add', {book: to, clips: [...st.sel]}); st.sel.clear(); forgetShelf();
      say(r.added ? r.added + '개를 넣었어요.' : '이미 다 들어 있어요.'); bar(); view.querySelectorAll('input[data-sel]').forEach(c => { c.checked = false; }); void m;
    },
    async out() { await cb('take-out', {book: id, clips: [...st.sel]}); st.sel.clear(); forgetShelf(); say('이 개념서에서 뺐어요. 스크랩함에는 남아 있어요.'); again(); },
    async unclip() {
      if (await confirmBox('고른 ' + st.sel.size + '개를 스크랩에서 지울까요? 모든 개념서에서도 빠져요.', '지우기') !== 'yes') return;
      await cb('unclip', {clips: [...st.sel]}); st.sel.clear(); forgetShelf(); say('스크랩에서 지웠어요.'); again();
    },
    async pdf(_, btn) { const was = btn.textContent; try { await bookPdf(id, n => { btn.textContent = 'PDF 만드는 중 ' + n; }); } finally { btn.textContent = was; } },
  });
}
// 고른 여러 개를 넣을 개념서 하나 고르기(맨 위 새 개념서 만들기)
async function pickBook(exclude) {
  const s = await shelf(true), opts = s.books.filter(b => b.id !== exclude);
  return dialog('<h2 class="h1-s">넣을 개념서</h2><div class="st-pick">'
    + (s.books.length < 50 ? '<button type="button" class="li h44 st-row st-newrow" value="new"><span class="st-plus" aria-hidden="true">＋</span><span class="grow">새 개념서 만들기</span></button>' : '')
    + opts.map(b => '<button type="button" class="li h44 st-row" value="' + b.id + '"><span class="grow">' + esc(b.title) + '</span><span class="lab">' + N(b.units + b.items) + '개</span></button>').join('')
    + '</div><div class="btn-pair"><button type="button" class="btn ol" value="">닫기</button></div>');
}
function renameBox(B, id, again) {
  const d = document.createElement('dialog'); d.className = 'st-dialog';
  d.innerHTML = '<form class="form"><label>개념서 이름 (1~30자)<input name="title" maxlength="30" required autocomplete="off" value="' + esc(B.title) + '"></label>'
    + '<div class="btn-pair"><button type="button" class="btn ol" data-x>취소</button><button type="submit" class="btn dk">저장</button></div></form>';
  document.body.append(d); d.addEventListener('close', () => d.remove()); d.querySelector('[data-x]').onclick = () => d.close();
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const b = e.target.querySelector('[type=submit]'); if (b.disabled) return; b.disabled = true;
    try { await cb('rename', {book: id, title: e.target.title.value}); forgetShelf(); d.close(); say('이름을 바꿨어요.'); again(); } catch (err) { say(err.message); } finally { b.disabled = false; }
  };
  d.showModal();
}

/* ───────── 합본 PDF ─────────
   표지(이름·닉네임·날짜·차례) + 개념은 미리 잘라 둔 길눈 PDF를 그대로(벡터) + 문항은 시험지에서 잘라 A4 2단, 문항 위에 ‘내 답 · 정답’. */
const A4 = [595.28, 841.89];
async function fontReady() { try { await Promise.all([document.fonts.load('800 40px "Gothic A1"'), document.fonts.load('500 20px "Gothic A1"')]); } catch {} }
function fit(ctx, text, max) { if (ctx.measureText(text).width <= max) return text; let t = text; while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; }
function labelled(crop, text) {
  const c = document.createElement('canvas'), pad = Math.round(crop.width * .09); c.width = crop.width; c.height = crop.height + pad;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#24211C'; x.font = '700 ' + Math.round(pad * .48) + 'px "Gothic A1", sans-serif'; x.textBaseline = 'middle'; x.fillText(fit(x, text, c.width - 8), 4, pad * .45);
  x.drawImage(crop, 0, pad); return c;
}
function coverCanvas(P, entries, from, to, first) {
  const c = document.createElement('canvas'); c.width = 1191; c.height = 1684; const x = c.getContext('2d'), L = 110, R = 1191 - 110;
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#24211C'; x.textBaseline = 'alphabetic';
  let y = 170;
  if (first) {
    x.font = '800 58px "Gothic A1", sans-serif'; x.fillText(fit(x, P.title, R - L), L, y);
    x.font = '500 26px "Gothic A1", sans-serif'; x.fillStyle = '#6E675B'; x.fillText(P.nickname + ' · ' + P.date, L, y + 56);
    x.fillStyle = '#24211C'; x.fillRect(L, y + 92, R - L, 3); y += 170;
  }
  x.font = '700 26px "Gothic A1", sans-serif'; x.fillText(first ? '차례' : '차례(이어서)', L, y); y += 56;
  x.font = '500 24px "Gothic A1", sans-serif';
  for (const e of entries.slice(from, to)) {
    x.fillStyle = '#24211C'; x.fillText(fit(x, e.label, R - L - 90), L, y); x.textAlign = 'right'; x.fillText(String(e.page), R, y); x.textAlign = 'left';
    x.fillStyle = '#E6E0D3'; x.fillRect(L, y + 16, R - L, 1); y += 46;
  }
  return c;
}
async function bookPdf(id, progress) {
  const P = await cb('pdf-plan', {id}); await fontReady();
  const {PDFDocument, rgb} = await pdflib(), out = await PDFDocument.create(), entries = [];
  let page = null, col = 0, y = 0;
  for (const [k, r] of P.rows.entries()) {
    progress((k + 1) + '/' + P.rows.length);
    if (r.kind === 'unit') {
      page = null; if (!r.path) continue;
      const ed = (shelfNow() || await shelf()).edition, src = await PDFDocument.load(await (await libFile(ed, r.path.replace(/^gilnun\//, ''))).arrayBuffer());   // 개념 PDF도 캐시에서
      const pages = await out.embedPdf(src, src.getPageIndices());
      entries.push({label: unitName(r), page: out.getPageCount() + 1});
      for (const em of pages) {
        const s = Math.min((A4[0] - 60) / em.width, (A4[1] - 60) / em.height), p = out.addPage(A4);
        p.drawPage(em, {x: (A4[0] - em.width * s) / 2, y: A4[1] - 30 - em.height * s, width: em.width * s, height: em.height * s});
      }
      continue;
    }
    if (!r.original?.box) continue;
    const crop = document.createElement('canvas'); await original(crop, r);
    const img = await out.embedPng(labelled(crop, itemName(r) + ' · 내 답 ' + plain(r.mine, r.format) + (r.answer != null ? ' · 정답 ' + plain(r.answer, r.format) : '')).toDataURL('image/png'));
    const w = 245, h = Math.min(475, w * img.height / img.width), cell = Math.max(260, h + 60);
    if (!page || y + cell > 770) {
      if (!page || col === 1) { page = out.addPage(A4); col = 0; page.drawLine({start: {x: 297, y: 55}, end: {x: 297, y: 800}, thickness: .45, color: rgb(.84, .84, .82)}); } else col = 1;
      y = 0;
    }
    entries.push({label: itemName(r), page: out.getPageCount()});
    page.drawImage(img, {x: col ? 315 : 34, y: 800 - y - h, width: h * img.width / img.height, height: h}); y += cell;
  }
  if (!out.getPageCount()) throw Error('PDF로 만들 내용이 없어요.');
  const per = [24, 30], tocPages = entries.length <= per[0] ? 1 : 1 + Math.ceil((entries.length - per[0]) / per[1]);
  for (const e of entries) e.page += tocPages;
  for (let t = 0, from = 0; t < tocPages; t++) {
    const to = from + per[t ? 1 : 0], png = await out.embedPng(coverCanvas(P, entries, from, to, t === 0).toDataURL('image/png'));
    out.insertPage(t, A4).drawImage(png, {x: 0, y: 0, width: A4[0], height: A4[1]}); from = to;
  }
  out.setTitle(P.title); out.setProducer('MM 학습실');
  saveBlob(await out.save(), (P.title + '_' + P.date).replace(/[\\/:*?"<>|\s]+/g, '_') + '.pdf');
  say('합본 PDF를 받았어요.');
}
