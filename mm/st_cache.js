// 개념서·전자책 미리 받기. 길눈 파일은 Cache Storage('mm-gilnun')에 판(edition) 열쇠로 둔다: /mm-cache/<판>/<파일>.
// 판이 바뀌면 이전 판 파일을 지운다. 개념서 목록(shelf)은 메모리 + localStorage에 두고 화면은 그걸 먼저 그린 뒤 새로 고친다.
import {rpc, session, who as whoAmI} from './school.js';

export const cb2 = (op, data = {}) => rpc('mm_concept_shelf', op, data);
const CACHE = 'mm-gilnun', KEY = 'mm.shelf';
let mem = null, inflight = null;
const who = () => String(whoAmI().me?.id || whoAmI().me?.account || '');

/* ───────── 개념서 목록 ───────── */
export function shelfNow() {
  if (mem) return mem;
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.who === who()) return (mem = s.data); } catch {}
  return null;
}
function keep(data) { mem = data; try { localStorage.setItem(KEY, JSON.stringify({who: who(), data})); } catch {} return data; }
export function shelf(fresh = false) {
  if (!fresh && mem) return Promise.resolve(mem);
  return inflight ||= cb2('shelf').then(keep).finally(() => { inflight = null; });
}
export function forgetShelf() { mem = null; try { localStorage.removeItem(KEY); } catch {} }
// 담기·빼기 뒤 목록을 서버에 다시 묻지 않고 고친다
export function noteToggle(unit, book, on, title) {
  const s = shelfNow(); if (!s) return;
  if (title && !s.books.some(b => b.id === book)) s.books.unshift({id: book, title, auto: false, units: 0, items: 0});
  const b = s.books.find(x => x.id === book);
  if (unit) {
    const list = s.units[unit] ||= [], had = list.includes(book); if (!book) return keep(s);
    if (on && !had) { list.push(book); if (b) b.units++; }
    if (!on && had) { list.splice(list.indexOf(book), 1); if (b) b.units--; }
  }
  keep(s);
}

/* ───────── 길눈 파일 ───────── */
const cacheOk = () => typeof caches !== 'undefined' && window.isSecureContext;
const url = (ed, name) => '/mm-cache/' + encodeURIComponent(ed || '0') + '/' + name;
async function signed(name) { const r = await session().storage.from('mm-library').createSignedUrl('gilnun/' + name, 3600); if (r.error) throw Error('전자책을 열 수 없어요. 잠시 뒤 다시 열어 주세요.'); return r.data.signedUrl; }
export async function cached(ed, name) {
  if (!cacheOk()) return null;
  try { const c = await caches.open(CACHE), r = await c.match(url(ed, name)); return r || null; } catch { return null; }
}
// 있으면 캐시에서, 없으면 받아서 캐시에 넣고 돌려준다(Response). progress(받은 바이트, 전체)
export async function libFile(ed, name, progress) {
  const hit = await cached(ed, name); if (hit) return hit;
  const r = await fetch(await signed(name)); if (!r.ok) throw Error('전자책을 열 수 없어요. 잠시 뒤 다시 열어 주세요.');
  let body;
  if (progress && r.body) {
    const total = +r.headers.get('content-length') || 0, parts = []; let got = 0; const rd = r.body.getReader();
    for (;;) { const {done, value} = await rd.read(); if (done) break; parts.push(value); got += value.length; progress(got, total); }
    body = new Blob(parts);
  } else body = await r.blob();
  const out = new Response(body, {headers: {'content-type': r.headers.get('content-type') || 'application/octet-stream'}});
  if (cacheOk()) try { await (await caches.open(CACHE)).put(url(ed, name), out.clone()); } catch {}
  return out;
}
export async function dropOld(ed) {
  if (!cacheOk() || !ed) return;
  try { const c = await caches.open(CACHE); for (const q of await c.keys()) if (!new URL(q.url).pathname.startsWith(url(ed, ''))) await c.delete(q); } catch {}
}
export const BOOK_MB = 49;
export const bookSaved = ed => cached(ed, 'book.pdf').then(Boolean);

/* ───────── 첫 접속 미리 받기 ─────────
   로그인 뒤 한가할 때 한 번: 개념서 목록·전자책 목차(index.json·units.json)·내 개념서에 든 개념 PDF(최대 40개).
   전자책 전체(book.pdf)는 와이파이 안내와 함께 ‘전자책 받아 두기’를 눌렀을 때 또는 처음 열 때 받는다. */
let started = false;
export function prefetch() {
  if (started) return; started = true;
  const idle = window.requestIdleCallback || (f => setTimeout(f, 1200));
  idle(async () => {
    try {
      const s = await shelf(true); await dropOld(s.edition);
      await Promise.all([libFile(s.edition, 'index.json'), libFile(s.edition, 'units.json')]);
      if (navigator.connection?.saveData) return;
      for (const f of (s.files || []).slice(0, 40)) await libFile(s.edition, 'units/' + f).catch(() => {});
    } catch {}
  });
}
export function resetPrefetch() { started = false; forgetShelf(); }
