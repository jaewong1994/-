// 약점보고서(2026-12-24 B안): 학생 한 명의 시험 기록 전체 → 지면. 강사 PC 보고서와 학생 화면이 같이 쓴다. 서버는 mm_report 하나, 읽기만 한다.
// 판정은 운영/표시/성장판정.py·요소판정.py와 같은 식이다(tests/student/weak_parity.mjs가 두 쪽을 맞춰 본다). 한쪽을 고치면 다른 쪽도 고친다.
import {esc, rpc} from './school.js';

const HALF = 21, PRIOR = 1.5, WEAK = .60, GOOD = .70, RUN = 3, SPAN = 7, BASE = .68;
export function rate(rec, now, cls = BASE) {
  let a = 0, b = 0; for (const [d, x] of rec) { const w = .5 ** ((now - d) / HALF); a += w * x; b += w; }
  return (a + PRIOR * cls) / (b + PRIOR);
}
export function judge(rec, cls = BASE) {   // [[날, 1|0]] → 마지막 상태
  let st = '확인 부족', weak = false;
  rec.forEach(([d, x], i) => {
    const cur = rec.slice(0, i + 1), q = rate(cur, d, cls), tail = [];
    for (let j = i; j >= 0 && cur[j][1]; j--) tail.push(cur[j][0]);
    if (cur.slice(-4).filter(r => !r[1]).length >= 2 && q < WEAK && !x) { st = '약점'; weak = true; }
    else if (weak && tail.length >= RUN && tail[0] - tail.at(-1) >= SPAN && q >= GOOD) st = '해소';
    else if (weak && st === '해소' && !x) st = '다시 확인';
    else if (st === '약점' && tail.length >= 2) st = '보완 중';
    else if (!weak) st = cur.length >= 3 ? '보통' : '확인 부족';
  });
  return st;
}
const group = (L, f) => { const M = new Map(); for (const i of L) { const k = f(i); M.has(k) ? M.get(k).push(i) : M.set(k, [i]); } return M; };
const sum = L => L.reduce((a, b) => a + b, 0);
function expect(rows, shift) {
  const L = rows.map(r => { const c = Math.min(.95, Math.max(.05, r.cls)); return Math.log(c / (1 - c)); }); let a = 0, p = [];
  for (let k = 0; k < 30; k++) { p = L.map((l, i) => 1 / (1 + Math.exp(-(l + a + sum(rows[i].f.map(f => shift[f] || 0)))))); a += (sum(rows.map(r => r.ok)) - sum(p)) / (sum(p.map(q => q * (1 - q))) + .5); }
  return p;
}
export function elements(all) {   // [{f: [요소], cls, ok}] → {요소: '약점'|'의심'}
  const rows = all.slice(-120), names = [...new Set(rows.flatMap(r => r.f))].sort(), shift = {}, out = {};
  for (;;) {
    const p = expect(rows, shift); let best = null;
    for (const f of names) {
      if (out[f]) continue;
      const I = rows.flatMap((r, i) => r.f.includes(f) ? [i] : []), miss = sum(I.map(i => 1 - rows[i].ok)), exp = sum(I.map(i => 1 - p[i])), z = (miss - exp) / Math.sqrt(sum(I.map(i => p[i] * (1 - p[i]))) + 1e-9);
      if (I.length >= 8 && miss >= 3 && miss - exp >= 2 && z >= 2 && (!best || z > best[0])) best = [z, f, I];
    }
    if (!best) return out;
    const [z, f, I] = best; out[f] = z >= 2.4 ? '약점' : '의심';
    for (let k = 0; k < 20; k++) { const q = expect(rows, shift); shift[f] = (shift[f] || 0) + (sum(I.map(i => rows[i].ok)) - sum(I.map(i => q[i]))) / (sum(I.map(i => q[i] * (1 - q[i]))) + .5); }
  }
}

const NAMES = {C: '계산이 긴 문제', A: '‘~가 되도록 하는’ a, k 구하기', N: '‘~하지 않는’, ‘~이 아닌’', M: '‘적어도’, ‘2 이상’, ‘3 이하’', G: '(가), (나) 조건', S: '경우를 나눠 푸는 문제', F: '도형이나 그래프가 나오는 문제', L: '글이 긴 문제'};
const COUNT = ['', '', '두', '세', '네'], SUBJECTS = ['대수', '미적분Ⅰ', '확률과 통계'];
const date = s => Math.round(Date.parse(s + 'T00:00:00Z') / 864e5), md = s => Number(s.slice(5, 7)) + '/' + Number(s.slice(8, 10)), long = s => Number(s.slice(5, 7)) + '월 ' + Number(s.slice(8, 10)) + '일';
export const TONE = {해소: 'ok', '보완 중': 'mid', 약점: 'bad', 의심: 'mid'}, SHOW = {'다시 확인': '약점'}, ORDER = ['해소', '보완 중', '약점', '보통', '확인 부족'];

export function read(d) {   // 서버 응답 → 지면에 쓸 값
  const E = d.exams, I = E.flatMap((e, x) => e.items.map(i => ({...i, x, day: e.day, exam: e.id, owner: e.owner}))), pair = L => L.map(i => [date(i.day), i.ok ? 1 : 0]);
  const T = [...group(I.filter(i => i.type), i => i.type)].map(([type, L]) => { const st = judge(pair(L)); return {type, L, st: SHOW[st] || st, miss: L.filter(i => !i.ok).length}; });
  const n = s => T.filter(t => t.st === s).length, now = E.length ? date(E.at(-1).day) : 0, by = s => T.filter(t => t.st === s).sort((a, b) => rate(pair(a.L), now) - rate(pair(b.L), now));
  const pick = [...by('약점').slice(0, 5), ...by('보완 중').slice(0, 3), ...by('해소').reverse().slice(0, 3)];
  for (const s of ['약점', '보완 중', '해소', '보통', '확인 부족']) pick.push(...by(s).filter(t => !pick.includes(t) && (s !== '확인 부족' || t.miss)).slice(0, Math.max(0, 8 - pick.length)));   // 8줄이 안 되면 남은 약점·보완 중·해소부터 채운다
  const rows = pick.sort((a, b) => ORDER.indexOf(a.st) - ORDER.indexOf(b.st));
  const last = (L, ok) => L.filter(i => !!i.ok === ok).at(-1), two = [];
  const done = by('해소').sort((a, b) => b.L.at(-1).x - a.L.at(-1).x)[0], weak = by('약점');
  if (done) { const right = last(done.L, true), wrong = last(done.L, false); two.push({t: done, L: [wrong, right]}); }
  for (const t of weak.slice(0, 2 - two.length)) two.push({t, L: t.L.filter(i => !i.ok).slice(-2).reverse()});
  const asks = [...weak, ...by('보완 중')].flatMap(t => [...group(t.L.filter(i => i.ask), i => i.ask)].map(([ask, L]) => { const st = judge(pair(L)), miss = L.filter(i => !i.ok).length; return {type: t.type, ask, L, miss, st: st === '약점' || st === '다시 확인' ? '약점' : '의심', show: miss >= 2 && st !== '해소' && rate(pair(L), now) < WEAK}; })).filter(a => a.show).slice(0, 3);
  const tagged = I.filter(i => i.traits), sure = elements(tagged.map(i => ({f: i.traits, cls: i.took ? (i.right + 2) / (i.took + 3) : BASE, ok: i.ok ? 1 : 0})));
  const el = Object.entries(sure).sort((a, b) => (a[1] === '의심') - (b[1] === '의심')).slice(0, 2).map(([f, st]) => { const L = tagged.filter(i => i.traits.includes(f));
    return {f, name: NAMES[f] || f, st, L, miss: L.filter(i => !i.ok).length, S: [...group(L, i => i.subject || '')].map(([s, M]) => ({s, n: M.length, miss: M.filter(i => !i.ok).length, one: last(M, false)})).filter(s => s.one).sort((a, b) => SUBJECTS.indexOf(a.s) - SUBJECTS.indexOf(b.s))}; });
  return {name: d.name, groups: d.groups || [], E, types: T, rows, two, asks, el, n: {해소: n('해소'), '보완 중': n('보완 중'), 약점: n('약점')}};
}

export const recent = r => { const from = Math.max(0, r.E.length - 14); return r.E.slice(from).map((e, i) => from + i); };   // 최근 14회의 차례
export const cells = (t, X) => X.map(x => { const L = t.L.filter(i => i.x === x); return '<span>' + (L.length ? L.map(i => '<i class="' + (i.ok ? 'y' : 'n') + '"></i>').join('') : '<i></i>') + '</span>'; }).join('');
export const say = t => t.type + ' ' + t.L.map(i => md(i.day) + (i.ok ? ' 맞음' : ' 틀림')).join(', ');
export const crop = (i, why = '') => i?.original?.box ? '<canvas data-crop="' + esc(i.exam + '/' + i.n) + '" data-why="' + esc(why) + '" role="img" aria-label="' + md(i.day) + ' ' + i.n + '번"></canvas>' : '<p class="wr-no">' + esc(i.n + '번') + '</p>';
export const mark = i => '<figcaption class="' + (i.ok ? 'ok' : 'bad') + '">' + md(i.day) + ' ' + (i.ok ? '○' : '✕') + '</figcaption>';
export function chart(E) {
  const D = E.map(e => Number(e.pct) - Number(e.avg)), n = D.length, top = Math.max(10, ...D), low = Math.min(-10, ...D), W = 500, x = i => n === 1 ? W / 2 : 8 + 476 * i / (n - 1), y = v => 28 + 100 * (top - v) / (top - low), s = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + '점', ticks = new Set(n < 5 ? D.keys() : [0, Math.round((n - 1) / 3), Math.round(2 * (n - 1) / 3), n - 1]);
  const val = (i, at) => '<text x="' + x(i) + '" y="' + (y(D[i]) + (D[i] < 0 ? 24 : -12)) + '" text-anchor="' + at + '" class="v">' + s(D[i]) + '</text>', mid = i => i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle';
  return '<svg viewBox="0 0 500 172" role="img" aria-label="반 평균과의 점수 차 ' + D.map(s).join(', ') + '"><line x1="0" x2="500" y1="' + y(0) + '" y2="' + y(0) + '" class="z"/><text x="500" y="' + (y(0) + (D[n - 1] < 0 ? -6 : 14)) + '" text-anchor="end" class="l">반 평균</text><polyline points="' + D.map((v, i) => x(i) + ',' + y(v)).join(' ') + '"/><circle cx="' + x(n - 1) + '" cy="' + y(D[n - 1]) + '" r="5"/>' + (n > 1 ? val(0, 'start') : '') + val(n - 1, mid(n - 1)) + [...ticks].map(i => '<text x="' + x(i) + '" y="168" text-anchor="' + mid(i) + '" class="l">' + md(E[i].day) + '</text>').join('') + '</svg>';
}
// 상담 '약점 자세히': 약점·보완 중 유형(없으면 두 번 넘게 틀린 유형)을 묻는 방식마다 나누고, 함께 보는 요소의 나머지 수를 붙인다
export function detail(d, r) {
  const T = r.types, now = r.E.length ? date(r.E.at(-1).day) : 0, pair = L => L.map(i => [date(i.day), i.ok ? 1 : 0]), low = (a, b) => rate(pair(a.L), now) - rate(pair(b.L), now), by = s => T.filter(t => t.st === s).sort(low);
  const L = [...by('약점'), ...by('보완 중')], pick = L.length ? L : T.filter(t => t.st !== '해소' && t.miss > 1).sort(low).slice(0, 3);
  const state = L => { const st = judge(pair(L)), miss = L.filter(i => !i.ok).length; return st === '약점' || st === '다시 확인' ? '약점' : miss > 1 && st !== '해소' && rate(pair(L), now) < WEAK ? '의심' : miss && L.length < 3 ? '확인 부족' : ''; };
  const row = (ask, L) => ({ask, L, miss: L.filter(i => !i.ok).length, st: state(L), one: L.filter(i => !i.ok).at(-1) || L.at(-1)});
  const types = pick.map(t => ({...t, asks: [...group(t.L, i => i.ask || '')].map(([a, M]) => row(a, M)).sort((a, b) => low(a, b))})), tag = r.E.flatMap(e => e.items).filter(i => i.traits);
  const each = Object.keys(NAMES).filter(f => !r.el.some(e => e.f === f)).map(f => { const M = tag.filter(i => i.traits.includes(f)); return {name: NAMES[f], n: M.length, miss: M.filter(i => !i.ok).length}; });
  return {types, rest: each.filter(e => e.n >= 8 && e.miss).sort((a, b) => b.miss / b.n - a.miss / a.n), few: each.filter(e => e.n && e.n < 8 && e.miss).map(e => e.name)};
}
export function html(r) {
  if (!r.E.length) return '<article class="wr"><header class="wr-hd"><div class="wr-t"><div><h1>' + esc(r.name) + '</h1><p>' + esc(r.groups.join(' · ')) + '</p></div><p>약점보고서</p></div></header><div class="wr-b"><p class="wr-none">아직 본 시험이 없습니다.</p></div></article>';
  const a = r.E[0].day, b = r.E.at(-1).day, when = long(a) + (a === b ? '' : ' – ' + long(b)), from = Math.max(0, r.E.length - 14), X = recent(r);
  const miss = o => '<b class="num">' + o.miss + '</b>/' + o.n;
  const one = '<article class="wr"><header class="wr-hd"><div class="wr-t"><div><h1>' + esc(r.name) + '</h1><p>' + esc(r.groups.join(' · ')) + '</p></div><p>약점보고서<br>' + when + '</p></div><div class="wr-g">' + chart(r.E) + '<dl>' + Object.entries(r.n).map(([k, v]) => '<div class="' + TONE[k] + '"><dt>' + k + '</dt><dd class="num">' + v + '</dd></div>').join('') + '</dl></div></header><div class="wr-b">'
    + '<table class="wr-tb"><tbody>' + r.rows.map(t => '<tr><th scope="row">' + esc(t.type) + '</th><td><span class="wr-sp" role="img" aria-label="' + esc(say(t)) + '" style="--n:' + X.length + '">' + cells(t, X) + '</span></td><td class="s ' + (TONE[t.st] || '') + '">' + t.st + '</td></tr>').join('') + '</tbody></table>'
    + r.two.map(({t, L}) => '<section><h2>' + esc(t.type) + '<span class="' + TONE[t.st] + '">' + t.st + '</span></h2><div class="wr-pr">' + L.map(i => '<figure>' + mark(i) + crop(i) + '</figure>').join('') + '</div></section>').join('') + '</div></article>';
  if (!r.asks.length && !r.el.length) return one;
  const types = [...group(r.asks, k => k.type)], subs = new Set(r.el.flatMap(e => e.S.map(s => s.s))).size;
  return one + '<article class="wr wr-2"><header class="wr-hd"><h1>' + esc(r.name) + '</h1><p>약점보고서 · ' + when + '</p></header><div class="wr-b">'
    + types.map(([t, L]) => '<section><h2>' + esc(t) + '</h2>' + L.map(k => '<div class="wr-q"><figure>' + crop(k.L.filter(i => !i.ok).at(-1), 'ask:' + k.ask) + '</figure><div><b>' + esc(k.ask) + '</b><span class="wr-mk">' + k.L.slice(-12).map(i => '<i class="' + (i.ok ? 'y' : 'n') + '"></i>').join('') + '</span><p><span>' + miss({miss: k.miss, n: k.L.length}) + ' 틀림</span><em class="' + TONE[k.st] + '">' + k.st + '</em></p></div></div>').join('') + '</section>').join('')
    + (r.el.length ? '<section><h2>' + (subs > 1 ? COUNT[subs] + ' 과목에서' : '여러 유형에서') + ' 함께 틀리는 문제</h2><div class="wr-cc">' + r.el.map(e => '<div><h3>' + esc(e.name) + '<span>' + miss({miss: e.miss, n: e.L.length}) + ' 틀림</span></h3>' + e.S.map(s => '<figure><figcaption>' + esc(s.s) + ' ' + miss(s) + '</figcaption>' + crop(s.one, 'NMA'.includes(e.f) ? 'trait:' + e.f : '') + '</figure>').join('') + '</div>').join('') + '</div></section>' : '') + '</div></article>';
}
/* 틀리는 까닭이 되는 문구에 빨간 밑줄. 시험지 PDF에 들어 있는 글자에서 찾고, 못 찾으면 긋지 않는다(추측하지 않는다). */
export function phrases(text, why) {   // → [[시작, 끝]]
  const [kind, k] = [why.slice(0, why.indexOf(':')), why.slice(why.indexOf(':') + 1)], dan = text.indexOf('(단'), body = dan < 0 ? text : text.slice(0, dan), all = re => [...body.matchAll(re)].map(m => [m.index, m.index + m[0].length]), first = (...R) => { for (const re of R) { const m = all(re); if (m.length) return m.slice(-1); } return []; };
  if (kind === 'trait') return k === 'N' ? all(/(?:서로 )?\S+ (?:않|아닌|아니)[^\s,.]*|\S+[이가] 없[^\s,.]*|\S+ ?제외[^\s,.]*/g).filter(([a, b]) => !/^음이 아닌/.test(body.slice(a, b)))
    : k === 'M' ? all(/적어도(?: \S+){1,2}|\S+(?: [번개명장])? (?:이상|이하|초과|미만)[^\s,.]*/g)
    : k === 'A' ? first(/\S+ ?(?:되|하)도록 하는/g, /(?:가능한 )?(?:모든 )?(?:실수|상수|정수|자연수|양수) [^.]{1,14}?의 값(?:의 [합곱])?[을은]?/g, /\S+(?: ?[+−-] ?\S+)*의 값[을은]/g) : [];
  if (/점이 움직이는/.test(k)) return first(/\S+ 방향으로.*?이동[^\s.]*/g);
  if (/한 점을 지나는/.test(k)) return first(/점 ?\([^)]*\)[을를] 지나[^\s,.]*/g);
  if (/^‘/.test(k)) return phrases(text, 'trait:M');
  const end = [...body.matchAll(/(?:개수|경우의 수|확률)[를을는은]/g)].at(-1); if (!end) return [];   // 마지막 '~할 때,' 또는 '~ 중' 뒤부터 '개수·경우의 수·확률' 앞까지가 조건이다
  const from = [...body.slice(0, end.index).matchAll(/때, ?| 중(?:에서)? /g)].at(-1); if (!from) return [];
  const a = from.index + from[0].length, b = end.index - (body[end.index - 1] === ' ' ? 1 : 0); return b - a >= 2 && b - a <= 70 ? [[a, b]] : [];
}
async function underline(c, {page, box}, path, why) {
  const {loadPdf} = await import('./st_papers.js'), pg = await (await loadPdf(path)).getPage(page), u = pg.getViewport({scale: 1}), [l, t, r] = [box[0] * u.width, box[1] * u.height, box[2] * u.width], k = c.width / (r - l), lines = [];
  for (const i of (await pg.getTextContent()).items) {
    const x = i.transform[4], y = u.height - i.transform[5]; if (!i.str || x < l || x > r || y < t || y > box[3] * u.height) continue;
    const L = lines.find(o => Math.abs(o.y - y) < 5); L ? L.I.push({...i, x}) : lines.push({y, I: [{...i, x}]});
  }
  let text = ''; const at = [];   // 글자마다 놓인 줄과 가로 자리
  for (const L of lines.sort((a, b) => a.y - b.y)) {
    for (const i of L.I.sort((a, b) => a.x - b.x)) {
      const C = [...i.str.normalize('NFKC')], w = C.map(ch => /\s/.test(ch) ? .3 : /[가-힣]/.test(ch) ? .9 : /[,.()]/.test(ch) ? .35 : .55), all = w.reduce((a, b) => a + b, 0) || 1; let x = i.x;
      C.forEach((ch, n) => { const g = i.width * w[n] / all; for (const _ of ch) at.push([L.y, x, x + g]); text += /\s/.test(ch) ? ' ' : ch; x += g; });
    }
    if (!text.endsWith(' ')) { text += ' '; at.push(null); }
  }
  const ctx = c.getContext('2d'); ctx.strokeStyle = '#D2502A'; ctx.lineWidth = Math.max(1, 1.1 * k); let drawn = 0;
  for (const [a, b] of phrases(text, why)) for (const L of lines) {
    const X = at.slice(a, b).filter((p, n) => p && p[0] === L.y && text[a + n] !== ' '); if (!X.length) continue;
    const y = (L.y - t + 3.6) * k; ctx.beginPath(); ctx.moveTo((X[0][1] - l) * k, y); ctx.lineTo((X.at(-1)[2] - l) * k, y); ctx.stroke(); drawn++;
  }
  if (drawn) c.dataset.lined = drawn; return text;
}
export async function paint(box, d) {   // 문항 그림: 휴대폰 폭 그림이 있으면 그것, 없으면 시험지에서 오린다
  const {original} = await import('./st_papers.js');
  for (const c of box.querySelectorAll('canvas[data-crop]')) {
    const [id, n] = c.dataset.crop.split('/'), e = d.exams.find(x => x.id === id), i = e?.items.find(x => x.n === Number(n)); if (!i || !c.isConnected) continue;
    const [l, t, r, m] = i.original.box, o = {...i.original, box: r - l > .1 ? [l + .008, t, r - .008, m] : [l, t, r, m]};   // 단 사이 세로줄은 빼고 오린다
    try { await original(c, {...i, original: c.dataset.why ? {...o, phone: false} : o, owner: e.owner, exam: e.id, target: box.closest('#wr-print') ? 1000 : 0}); if (c.dataset.why) await underline(c, o, e.owner + '/' + e.id + '/paper.pdf', c.dataset.why).catch(() => {}); } catch { c.replaceWith(Object.assign(document.createElement('p'), {className: 'wr-no', textContent: n + '번'})); }
  }
}
export const load = student => student ? rpc('mm_report', 'student', {student}) : rpc('mm_report', 'mine');
/* 학생마다 PDF 파일 하나씩. 인쇄 창은 한 번에 한 파일만 만들 수 있어, 같은 A4 지면을 그림으로 떠서 PDF에 담는다. */
async function fontCss(box) {   // 지면에 나온 글자에 필요한 글꼴 조각만 담는다(그림으로 뜰 때는 바깥 글꼴을 읽지 못한다)
  const url = document.querySelector('link[href*="fonts.googleapis.com/css2"]')?.href; if (!url) return '';
  const fam = new Set([...box.querySelectorAll('*')].flatMap(e => getComputedStyle(e).fontFamily.split(',').map(x => x.trim().replace(/["']/g, '')))), need = [...new Set(box.textContent)].map(c => c.codePointAt(0)), out = [];
  for (const [f] of (await (await fetch(url)).text()).matchAll(/@font-face\s*{[^}]*}/g)) {
    if (!fam.has(f.match(/font-family:\s*["']?([^"';]+)/)?.[1])) continue; const R = (f.match(/unicode-range:([^;}]*)/)?.[1] || '').split(',').map(r => r.trim().slice(2).split('-').map(x => parseInt(x, 16))).filter(r => r[0] >= 0);
    if (!R.length || need.some(c => R.some(([a, b = a]) => c >= a && c <= b))) out.push(f);
  }
  return (await Promise.all(out.map(async f => { const u = f.match(/url\(([^)]+)\)/)[1].replace(/["']/g, ''), r = await fetch(u); if (!r.ok) throw Error('글꼴을 읽지 못했습니다. 다시 눌러 주세요.'); return f.replace(/url\([^)]+\)/, 'url(' + await dataUrl(await r.blob()) + ')'); }))).join('');
}
const dataUrl = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });
async function shot(el, css) {
  const w = 794, h = 1123, k = 2.5, copy = el.cloneNode(true), A = [el, ...el.querySelectorAll('*')], B = [copy, ...copy.querySelectorAll('*')];
  A.forEach((a, i) => { const s = getComputedStyle(a); let t = ''; for (const p of s) t += p + ':' + s.getPropertyValue(p) + ';'; B[i].setAttribute('style', t); });
  A.forEach((a, i) => { if (a.tagName !== 'CANVAS') return; const m = document.createElement('img'); m.src = a.toDataURL('image/png'); m.setAttribute('style', B[i].getAttribute('style')); B[i].replaceWith(m); });
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w * k + '" height="' + h * k + '" viewBox="0 0 ' + w + ' ' + h + '"><style>' + css.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</style><foreignObject width="' + w + '" height="' + h + '">' + new XMLSerializer().serializeToString(copy) + '</foreignObject></svg>');
  await img.decode(); const c = document.createElement('canvas'); c.width = w * k; c.height = h * k; const x = c.getContext('2d'); x.fillStyle = '#FFF'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(img, 0, 0); await new Promise(r => setTimeout(r, 120)); x.drawImage(img, 0, 0); return c.toDataURL('image/jpeg', .92);   // 글꼴이 늦게 붙는 첫 그림은 버리고 다시 그린다
}
export const files = (list, tick) => save('약점보고서', list, async (box, d) => { box.innerHTML = html(read(d)); await paint(box, d); return box.querySelectorAll('.wr'); }, tick);
export async function save(kind, list, make, tick = () => {}) {   // make(상자, 한 사람) → A4 한 쪽씩인 요소들
  const {pdflib, saveBlob} = await import('./st_papers.js'), {PDFDocument} = await pdflib(), used = {};
  document.querySelector('#wr-print')?.remove(); const box = document.createElement('div'); box.id = 'wr-print'; document.body.append(box);
  try {
    for (const [n, d] of list.entries()) {
      tick(n + 1); const pages = await make(box, d); await document.fonts.ready;
      const pdf = await PDFDocument.create(), css = await fontCss(box);
      for (const el of pages) pdf.addPage([595.28, 841.89]).drawImage(await pdf.embedJpg(await shot(el, css)), {x: 0, y: 0, width: 595.28, height: 841.89});
      const same = used[d.name] = (used[d.name] || 0) + 1; pdf.setTitle(kind + ' ' + d.name);
      saveBlob(await pdf.save(), kind + ' ' + d.name + (same > 1 ? ' ' + same : '') + '.pdf'); await new Promise(r => setTimeout(r, 400));
    }
  } finally { box.remove(); }
}
export async function print(list) {   // 학생들 자료 → A4로 그려 놓고 인쇄 창을 연다
  document.querySelector('#wr-print')?.remove();
  const box = document.createElement('div'); box.id = 'wr-print'; document.body.append(box);
  const css = document.createElement('style'); css.textContent = '@page{size:A4;margin:0}'; const title = document.title;
  const end = () => { removeEventListener('afterprint', end); box.remove(); css.remove(); document.body.classList.remove('wr-printing'); document.title = title; };
  try {
    for (const d of list) { const one = document.createElement('div'); one.innerHTML = html(read(d)); box.append(one); await paint(one, d); }
    await document.fonts.ready; document.head.append(css); document.body.classList.add('wr-printing'); if (list.length === 1) document.title = '약점보고서 ' + list[0].name;
    addEventListener('afterprint', end); window.print();
  } catch (e) { end(); throw e; }
}
