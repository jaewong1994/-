// 개념서에 저장 창(유튜브 ‘재생목록에 저장’ 꼴): 맨 위 ‘새 개념서 만들기’, 아래 내 개념서 체크 목록.
// 체크하면 바로 담기고 풀면 바로 빠진다(스크랩함에는 남는다). 대상은 개념 {unit} 또는 낸 시험의 문항 {exam, n}.
import {esc, say} from './school.js';
import {N} from './st_util.js';
import {cb2, shelf, shelfNow, noteToggle} from './st_cache.js';

export async function saveSheet(target, label) {
  let s = shelfNow() || await shelf(), on;
  if (target.unit) on = new Set(s.units?.[target.unit] || []);
  else on = new Set((await cb2('where', target)).books);
  const before = new Set(on);
  const row = b => '<label class="li h44 st-row st-save"><input type="checkbox" data-book="' + b.id + '"' + (on.has(b.id) ? ' checked' : '') + '><span class="grow">' + esc(b.title) + '</span>'
    + '<span class="lab">' + (b.auto ? '이번 달 · ' : '') + N((b.units || 0) + (b.items || 0)) + '개</span></label>';
  const d = document.createElement('dialog'); d.className = 'st-dialog st-sheet'; d.setAttribute('aria-label', '개념서에 저장');
  d.innerHTML = '<div class="st-sheet-hd"><b>개념서에 저장</b>' + (label ? '<span class="lab">' + esc(label) + '</span>' : '') + '</div>'
    + (s.books.length < 50 ? '<button type="button" class="li h44 st-row st-newrow" data-new><span class="st-plus" aria-hidden="true">＋</span><span class="grow">새 개념서 만들기</span></button>'
      + '<form class="st-newform" hidden><input name="title" maxlength="30" required autocomplete="off" placeholder="개념서 이름 (1~30자)" aria-label="새 개념서 이름"><button type="submit" class="btn dk h40">만들기</button></form>' : '<p class="lab st-note">개념서는 50권까지예요.</p>')
    + '<div class="st-pick">' + s.books.map(row).join('') + '</div>'
    + '<div class="btn-pair"><button type="button" class="btn ol" data-close>완료</button></div>';
  document.body.append(d);
  const list = d.querySelector('.st-pick'), fm = d.querySelector('.st-newform');
  function bind(box) {
    box.onchange = async () => {
      const book = box.dataset.book, want = box.checked; box.disabled = true;
      try {
        const r = await cb2('toggle', {...target, book, on: want});
        want ? on.add(book) : on.delete(book); noteToggle(target.unit, book, want);
        say('‘' + r.title + '’' + (want ? '에 담았어요.' : '에서 뺐어요. 스크랩함에는 남아 있어요.'));
      } catch (e) { box.checked = !want; say(e.message); } finally { box.disabled = false; }
    };
  }
  list.querySelectorAll('input[data-book]').forEach(bind);
  d.querySelector('[data-new]')?.addEventListener('click', e => { e.currentTarget.hidden = true; fm.hidden = false; fm.title.focus(); });
  fm?.addEventListener('submit', async e => {
    e.preventDefault(); const b = fm.querySelector('button'); if (b.disabled) return; b.disabled = true;
    try {
      const r = await cb2('create-put', {...target, title: fm.title.value.trim()});
      on.add(r.book); noteToggle(target.unit, r.book, true, r.title);
      const b2 = {id: r.book, title: r.title, units: target.unit ? 1 : 0, items: target.unit ? 0 : 1};
      list.insertAdjacentHTML('afterbegin', row(b2)); bind(list.querySelector('input[data-book="' + r.book + '"]'));
      fm.reset(); fm.hidden = true; d.querySelector('[data-new]').hidden = false;
      say('‘' + r.title + '’을 만들고 담았어요.');
    } catch (err) { say(err.message); } finally { b.disabled = false; }
  });
  return new Promise(done => {
    d.querySelector('[data-close]').onclick = () => d.close();
    d.addEventListener('click', e => { if (e.target === d) d.close(); });   // 바깥을 누르면 닫힌다
    d.addEventListener('close', () => { d.remove(); done({on, changed: on.size !== before.size || [...on].some(x => !before.has(x))}); });
    d.showModal();
  });
}

/* 꾹 누르기(휴대폰) · 오른쪽 클릭(PC)으로 fn(대상)을 부른다. 꾹 누른 뒤의 클릭은 막는다. */
export function longPress(root, selector, fn, ms = 480) {
  let timer = 0, start = null, fired = 0;
  const clear = () => { clearTimeout(timer); timer = 0; start = null; };
  root.addEventListener('pointerdown', e => {
    const t = e.target.closest(selector); if (!t || e.button > 0) return;
    start = [e.clientX, e.clientY]; clearTimeout(timer);
    timer = setTimeout(() => { fired = Date.now(); clear(); navigator.vibrate?.(12); fn(t); }, ms);
  });
  root.addEventListener('pointermove', e => { if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 10) clear(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) root.addEventListener(ev, clear);
  root.addEventListener('contextmenu', e => { const t = e.target.closest(selector); if (!t) return; e.preventDefault(); clear(); if (Date.now() - fired > 600) { fired = Date.now(); fn(t); } });
  root.addEventListener('click', e => { if (Date.now() - fired < 600 && e.target.closest(selector)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}

/* 시험 결과 ‘틀린 문항 개념 일괄 담기’: 이 시험 이름으로 새 개념서를 만들지, 있는 개념서에 담을지 고른다.
   계산 실수로 표시한 문항은 빼고, 개념이 연결되지 않은 문항 수를 함께 알려 준다. */
export async function bulkSheet(exam) {
  const [P, s] = await Promise.all([cb2('exam-plan', {exam: exam.id}), shelf(true)]);
  const info = '틀린 문항 ' + N(P.wrong) + '개 · 이어진 개념 ' + N(P.units) + '개' + (P.unlinked ? ' · 개념이 연결되지 않은 문항 ' + N(P.unlinked) + '개' : '') + (P.careless ? ' · 계산 실수 ' + N(P.careless) + '개 제외' : '');
  const d = document.createElement('dialog'); d.className = 'st-dialog st-sheet'; d.setAttribute('aria-label', '틀린 문항 개념 일괄 담기');
  d.innerHTML = '<div class="st-sheet-hd"><b>틀린 문항 개념 일괄 담기</b><span class="lab" id="bulk-info">' + info + '</span></div>'
    + (P.units ? '<button type="button" class="li h44 st-row st-newrow" data-to="new"><span class="st-plus" aria-hidden="true">＋</span><span class="grow">' + (P.exists ? '‘' + esc(P.title) + '’ 개념서에 담기' : '이 시험 개념서 새로 만들기 · ‘' + esc(P.title.slice(0, 30)) + '’') + '</span></button>'
      + '<div class="lab st-pick-t">있는 개념서에 담기</div><div class="st-pick">' + s.books.map(b => '<button type="button" class="li h44 st-row" data-to="' + b.id + '"><span class="grow">' + esc(b.title) + '</span><span class="lab">' + (b.auto ? '이번 달 · ' : '') + N(b.units + b.items) + '개</span></button>').join('') + '</div>'
      : '<p class="lab st-note">틀린 문항에 연결된 길눈 개념이 아직 없어요. 선생님이 문항에 개념을 이어 주면 담을 수 있어요.</p>')
    + '<div class="btn-pair"><button type="button" class="btn ol" data-close>닫기</button></div>';
  document.body.append(d);
  return new Promise(done => {
    let res = null;
    d.querySelector('[data-close]').onclick = () => d.close();
    d.addEventListener('click', async e => {
      if (e.target === d) return d.close();
      const b = e.target.closest('[data-to]'); if (!b || b.disabled) return; b.disabled = true;
      try {
        const to = b.dataset.to; res = await cb2('exam-wrong', to === 'new' ? {exam: exam.id, new: true} : {exam: exam.id, book: to});
        await shelf(true).catch(() => {}); d.close();
        bulkToast(res);
      } catch (err) { say(err.message); b.disabled = false; }
    });
    d.addEventListener('close', () => { d.remove(); done(res); });
    d.showModal();
  });
}
async function bulkToast(r) {
  const {PDF_BTN, toastPdf} = await import('./st_books.js');
  let t = document.querySelector('.st-toast');
  if (!t) { t = document.createElement('div'); t.className = 'st-toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.innerHTML = '<span class="grow">‘' + esc(r.title) + '’' + (r.added ? '에 개념 ' + N(r.added) + '개를 담았어요' + (r.units - r.added - r.full > 0 ? ' · 이미 있던 ' + N(r.units - r.added - r.full) + '개' : '') : '에 이미 다 들어 있어요') + (r.full ? ' · 꽉 차서 못 담은 ' + N(r.full) + '개' : '') + (r.unlinked ? ' · 개념 연결 없는 문항 ' + N(r.unlinked) + '개' : '') + '</span><a href="#books/' + r.book + '">열기</a>' + PDF_BTN;
  t.classList.add('on'); clearTimeout(t.hideAt); t.hideAt = setTimeout(() => t.classList.remove('on'), 7000);
  t.querySelector('a').onclick = () => t.classList.remove('on');
  toastPdf(t, r.book);
}
