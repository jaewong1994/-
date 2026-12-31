// 강사 · 회차별 추가 숙제 보내기(#homework). PC는 회차 × 반 표, 휴대폰은 반을 고른 뒤 회차 목록. 서버는 mm_homework(board·give·undo).
// 학생에게 보이는 것은 '○명에게 보내기'를 눌렀을 때뿐이고, 2분 안에 되돌릴 수 있다.
import {esc, say, rpc} from './school.js';
import * as D from './tc_exam_data.js';

const hw = (op, data = {}) => rpc('mm_homework', op, data);
const no = n => String(n).padStart(2, '0'), md = t => { const d = new Date(Date.parse(t) + 9 * 3600e3); return d.getUTCMonth() + 1 + '/' + d.getUTCDate(); };
let timer = null, group = null, recent = null;   // recent: 방금 보낸 묶음 {batch, name, n, until}
export function leave() { clearTimeout(timer); timer = null; }

function rows(d) {   // 과목·회차마다 한 줄. 단계(수월오름·된오름)는 반이 정한다
  const by = new Map();
  for (const r of d.rounds) { const k = r.subject + '|' + r.round, o = by.get(k) || {subject: r.subject, round: r.round, title: r.title, of: {}}; o.of[r.level] = r; by.set(k, o); }
  return [...by.values()];
}
function sentTo(d, c, r) { const ids = new Set(c.students.map(s => s.id)); return d.given.filter(g => g.h === r.id && ids.has(g.s)); }
function sentText(d, c, r) {
  const L = sentTo(d, c, r); if (!L.length) return null;
  const left = c.students.length - L.length;
  return [md(L[L.length - 1].at) + ' 보냄' + (left ? ' · 안 받은 ' + left + '명' : ''), L.filter(g => g.opened).length + '/' + L.length + '명 열어 봄'];
}

export async function render(view, page, ctx) {
  leave(); const phone = ctx.lay === 'phone'; let d;
  const paint = () => {
    const all = rows(d), subjects = [...new Set(all.map(r => r.subject))], cls = d.classes;
    const undo = recent && Date.now() < recent.until ? '<div class="xs-u"><span>' + esc(recent.name) + ' <span class="num">' + recent.n + '</span>명에게 보냈어요</span><button type="button" class="tb ghost" data-undo>2분 안에 되돌리기</button></div>' : '';
    const none = !all.length || !cls.length ? '<p class="lab xs-none">' + (all.length ? '교재가 정해진 반이 없습니다.' : '올려 둔 추가 숙제가 없습니다.') + '</p>' : '';
    if (phone) {
      const c = cls.find(k => k.name === group) || cls[0]; group = c?.name;
      view.innerHTML = '<div class="x-ph"><header class="tp-hd"><h1 class="tp-h1">추가 숙제</h1></header>' + undo + (none || '<div class="xs-g">' + cls.map(k => '<button type="button" data-g="' + esc(k.name) + '" aria-pressed="' + (k === c) + '">' + esc(k.name) + '<small>' + esc(k.level) + '</small></button>').join('') + '</div>'
        + subjects.map(s => '<section class="xs-p">' + (subjects.length > 1 ? '<h2 class="h2">' + esc(s) + '</h2>' : '') + all.filter(r => r.subject === s && r.of[c.level]).map(r => {
          const h = r.of[c.level], t = sentText(d, c, h);
          return '<div class="xs-r"><div><b class="num">' + no(r.round) + '</b>회 ' + esc(r.title) + (t ? '<span>' + t.join(' · ') + '</span>' : '') + '</div><button type="button" class="tb ghost" data-h="' + h.id + '" data-c="' + esc(c.name) + '">' + (t ? '받은 학생' : '보내기') + '</button></div>';
        }).join('') + '</section>').join('')) + '</div>';
    } else {
      view.innerHTML = '<div class="x"><a class="back" href="#home">‹ 오늘</a><div class="pc-title"><h1>추가 숙제</h1></div>' + undo + (none || subjects.map(s => '<section><table class="xs-t"><thead><tr><th colspan="2" scope="col">' + esc(s) + '</th><th class="see" scope="col">미리 보기</th>'
        + cls.map(c => '<th class="c" scope="col">' + esc(c.name) + '<small>' + esc(c.level) + ' · ' + c.students.length + '명</small></th>').join('') + '</tr></thead><tbody>'
        + all.filter(r => r.subject === s).map(r => '<tr><td class="no num">' + no(r.round) + '</td><th scope="row">' + esc(r.title) + '</th><td class="see">' + ['수월오름', '된오름'].filter(l => r.of[l]).map(l => '<button type="button" class="link-s" data-see="' + r.of[l].id + '">' + l.replace('오름', '') + '</button>').join('') + '</td>'
          + cls.map(c => { const h = r.of[c.level], t = h && sentText(d, c, h); return '<td class="c">' + (!h ? '' : '<button type="button" class="' + (t ? 'xs-s' : 'tb ghost') + '" data-h="' + h.id + '" data-c="' + esc(c.name) + '" aria-label="' + esc(c.name + ' ' + no(r.round) + '회 ' + (t ? t.join(', ') : '보내기')) + '">' + (t ? '<b>' + t[0] + '</b><span>' + t[1] + '</span>' : '보내기') + '</button>') + '</td>'; }).join('') + '</tr>').join('')
        + '</tbody></table></section>').join('')) + '</div>';
    }
  };
  const again = async () => {
    clearTimeout(timer); d = await hw('board'); if (!ctx.alive()) return; paint();
    const wait = recent ? recent.until - Date.now() : 0;
    timer = setTimeout(() => { if (ctx.alive()) again().catch(() => {}); }, wait > 0 ? Math.min(30000, wait + 300) : 30000);
  };
  const undo = async batch => { await hw('undo', {batch}); recent = null; if (ctx.alive()) await again(); };
  view.onclick = async e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return; const x = b.dataset;
    try {
      if (x.g) { group = x.g; paint(); }
      else if (x.see) await D.openFile(d.rounds.find(r => r.id === x.see).path);
      else if ('undo' in x) { b.disabled = true; await undo(recent.batch); say('되돌렸어요.', {err: false}); }
      else if (x.h) {
        const h = d.rounds.find(r => r.id === x.h), c = d.classes.find(k => k.name === x.c), r = await dialog(h, c, sentTo(d, c, h)); if (!r) return;
        recent = {batch: r.batch, n: r.n, name: c.name + ' · ' + h.subject + ' ' + no(h.round) + '회', until: Date.now() + 115000};
        say(r.n + '명에게 보냈어요.', {err: false}); await again();
      }
    } catch (err) { say(err.message, {err: true}); b.disabled = false; if (ctx.alive()) again().catch(() => {}); }
  };
  await again();
}

function dialog(h, c, sent) {
  const el = document.createElement('dialog'), got = new Map(sent.map(g => [g.s, g])), left = c.students.filter(s => !got.has(s.id)); el.className = 'ask-dialog xs-d'; el.setAttribute('aria-labelledby', 'xs-t');
  el.innerHTML = '<form><h2 id="xs-t">' + esc(c.name) + ' · ' + esc(h.subject) + ' ' + no(h.round) + '회 추가 숙제</h2><p>' + esc(h.level) + ' · ' + esc(h.title) + ' · ' + h.count + '문항 <button type="button" class="link-s" data-see>미리 보기</button></p>'
    + '<div class="xs-top"><span>' + (sent.length ? '안 받은 학생 ' + left.length + '명' : '받을 학생 ' + left.length + '명') + '</span>' + (left.length > 1 ? '<button type="button" data-all>모두 해제</button>' : '') + '</div>'
    + (left.length ? '<div class="xs-l">' + left.map(s => '<label><input type="checkbox" value="' + s.id + '" checked><span>' + esc(s.name) + (s.joined ? '' : ' <small>가입 전</small>') + '</span></label>').join('') + '</div>' : '')
    + (sent.length ? '<div class="xs-top"><span>받은 학생 ' + sent.length + '명</span></div><div class="xs-l is-got">' + c.students.filter(s => got.has(s.id)).map(s => '<div>' + esc(s.name) + (got.get(s.id).opened ? '' : ' <small>안 열어 봄</small>') + '</div>').join('') + '</div>' : '')
    + (left.length ? '<div class="xs-h"><label><input type="radio" name="how" value="pdf" checked>앱으로만</label><label><input type="radio" name="how" value="print">앱 + 다음 시간에 출력본</label></div>' : '')
    + '<div class="ask-acts"><button type="button" class="tb ghost" data-no>닫기</button>' + (left.length ? '<button class="tb" data-go></button>' : '') + '</div></form>';
  document.body.append(el);
  const f = el.querySelector('form'), go = el.querySelector('[data-go]'), all = el.querySelector('[data-all]'), boxes = [...el.querySelectorAll('input[type=checkbox]')], picked = () => boxes.filter(b => b.checked).map(b => b.value);
  const count = () => { const n = picked().length; if (go) { go.textContent = n ? n + '명에게 보내기' : '보내기'; go.disabled = !n; } if (all) all.textContent = n ? '모두 해제' : '모두 고르기'; };
  let out = null; count(); f.onchange = count;
  if (all) all.onclick = () => { const on = !picked().length; boxes.forEach(b => { b.checked = on; }); count(); };
  el.querySelector('[data-see]').onclick = () => D.openFile(h.path).catch(e => say(e.message, {err: true}));
  const leaveNow = () => el.close(); addEventListener('hashchange', leaveNow);
  return new Promise(done => {
    el.querySelector('[data-no]').onclick = () => el.close();
    f.onsubmit = async e => { e.preventDefault(); if (!go || go.disabled) return; go.disabled = true; try { out = await hw('give', {homework: h.id, group: c.name, students: picked(), how: f.elements.how.value}); el.close(); } catch (err) { say(err.message, {err: true}); count(); } };
    el.addEventListener('close', () => { removeEventListener('hashchange', leaveNow); el.remove(); done(out); }); el.showModal();
  });
}
