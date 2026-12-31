// 길눈 전자책 · 수업영상(학생). 구 book.js·videos.js의 동작을 그대로 옮기고 화면만 C안 꼴로 바꿨다.
import {session, classroom, esc, events, button, go, say} from './school.js';
import {head, empty, N} from './st_util.js';
import {loadPdf, drawCrop} from './st_papers.js';
import {shelf, shelfNow, libFile, bookSaved, BOOK_MB} from './st_cache.js';
// 개념 제목의 누르는 범위를 위아래로 넓힌다: 높이가 least가 될 때까지, 옆 제목과는 사이의 절반까지만, 쪽 밖으로는 나가지 않게
export function tapReach(rects, crop, least) {
  return rects.map(([x, y, X, Y], i) => {
    let up = y - crop[1], dn = crop[3] - Y;
    rects.forEach(([a, b, A, B], j) => { if (j === i || a >= X || A <= x) return; if (b + B < y + Y) up = Math.min(up, (y - B) / 2); else dn = Math.min(dn, (b - Y) / 2); });
    up = Math.max(0, up); dn = Math.max(0, dn); const need = Math.max(0, least - (Y - y)), d = Math.min(dn, Math.max(need / 2, need - up)); return [Math.min(up, need - d), d];
  });
}

/* ───────── 길눈 전자책 ─────────
   목차·쪽 정보·책 PDF는 Cache Storage(판 열쇠)에서 먼저 읽는다: 두 번째부터는 서재 요청 0.
   확대: − · 맞춤 · ＋ (0.5~3배), 두 손가락 벌리기/오므리기, PC는 Ctrl+휠. 맞춤 이하에서 좌우로 밀면 쪽이 넘어간다.
   개념 제목: 누르면 이번 달 개념서에 담기(이미 담긴 개념은 저장 창), 꾹 누르기·오른쪽 클릭은 저장 창. */
const ZOOMS = [.5, .75, 1, 1.5, 2, 3], clampZ = z => Math.max(.5, Math.min(3, z));
export async function book(view, alive, where) {
  let page = Math.max(1, Math.min(486, Number(where) || 1)), zoom = 1, destroyed = false, base = 0;
  const S = shelfNow() || await shelf(), ed = S.edition, fresh = !(await bookSaved(ed));
  if (!alive()) return;
  if (fresh) view.innerHTML = head('길눈 전자책', '', 'books', '개념서', true) + '<section class="sec first"><p class="lab" id="dl">전자책을 처음 한 번 받아요(' + BOOK_MB + 'MB). 다음부터는 바로 열려요.</p></section>';
  const bytes = () => libFile(ed, 'book.pdf', fresh ? (got, all) => { const p = view.querySelector('#dl'); if (p && all) p.textContent = '전자책을 받는 중 ' + Math.floor(100 * got / all) + '% · 다음부터는 바로 열려요'; } : null).then(r => r.arrayBuffer()).then(b => new Uint8Array(b));
  const [index, units, pdf] = await Promise.all([libFile(ed, 'index.json').then(r => r.json()), libFile(ed, 'units.json').then(r => r.json()), loadPdf('book:' + ed, bytes)]);
  if (!alive()) return;
  const saved = id => Boolean(shelfNow()?.units?.[id]);
  let cancel = 0, repaintAt = 0; const all = Object.values(units.units);
  view.innerHTML = head('길눈 전자책', '<span class="num" id="folio"></span>', 'books', '개념서', true)
    + '<nav class="st-tools">' + button('목차', 'toc') + button('스크랩', 'clips') + button('담기', 'here') + '<a href="#requests">요청한 문제</a><span class="grow"></span>'
    + '<button type="button" class="st-zm" data-do="out" aria-label="축소">−</button><button type="button" class="st-zm st-fit" data-do="fit" aria-label="화면에 맞춤">맞춤</button><button type="button" class="st-zm" data-do="in" aria-label="확대">＋</button></nav>'
    + '<div class="st-stage"><div id="shelf" class="st-shelf" hidden></div><div id="bed" class="st-bed"><div id="leaf" style="position:relative"><canvas style="width:100%;display:block"></canvas><div id="hits"></div></div></div></div>'
    + '<p class="lab st-sub">좌우로 밀면 쪽이 넘어가요. 개념 제목을 누르면 이번 달 개념서에 담기고, 꾹 누르면(PC는 오른쪽 클릭) 담을 개념서를 고를 수 있어요.</p>';
  const bed = view.querySelector('#bed'), leaf = view.querySelector('#leaf'), shelfEl = view.querySelector('#shelf');
  function size() {   // 맞춤 너비 = 화면 너비와 남은 높이 중 좁은 쪽
    const c = leaf.querySelector('canvas'), max = Math.max(180, innerHeight - bed.getBoundingClientRect().top - 8);
    base = Math.min(bed.clientWidth, c.height ? max * c.width / c.height : bed.clientWidth);
    leaf.style.width = Math.round(base * zoom) + 'px'; leaf.style.margin = zoom > 1 ? '0' : '0 auto';
    bed.style.touchAction = zoom > 1 ? 'pan-x pan-y' : 'pan-y';
    view.querySelector('.st-fit').setAttribute('aria-pressed', String(zoom === 1)); view.dataset.zoom = zoom;
  }
  function marks() {
    for (const b of view.querySelectorAll('#hits .st-hit')) { const id = b.dataset.do.slice(6), u = units.units[id]; b.setAttribute('aria-pressed', String(saved(id))); b.setAttribute('aria-label', u.title + (saved(id) ? ' 스크랩됨' : ' 스크랩')); }
  }
  async function paint() {
    const rev = ++cancel, pg = await pdf.getPage(page); if (destroyed || rev !== cancel) return;
    const unit = pg.getViewport({scale: 1}), crop = units.mobile[page] || [0, 0, unit.width, unit.height], box = [crop[0] / unit.width, crop[1] / unit.height, crop[2] / unit.width, crop[3] / unit.height], canvas = document.createElement('canvas');
    const want = (base || bed.clientWidth || innerWidth) * zoom * Math.min(2, devicePixelRatio || 1);
    await drawCrop(canvas, pdf, page, box, Math.min(2000, Math.max(680, want))); if (destroyed || rev !== cancel) return;
    canvas.style.cssText = 'width:100%;display:block'; leaf.querySelector('canvas').replaceWith(canvas); size();
    view.querySelector('#folio').textContent = page + ' / ' + index.pages; const hits = view.querySelector('#hits'); hits.replaceChildren();
    const here = all.flatMap(u => { const r = u.pages.find(x => x.page === page); return r ? [[u, r.rect]] : []; }), more = tapReach(here.map(h => h[1]), crop, 44 * (crop[2] - crop[0]) / (leaf.clientWidth || 390));
    for (const [k, [u, rect]] of here.entries()) {
      const [x, y, X, Y] = rect, b = document.createElement('button'); b.type = 'button'; b.className = 'st-hit'; b.dataset.do = 'scrap:' + u.id;
      Object.assign(b.style, {left: 100 * (x - crop[0]) / (crop[2] - crop[0]) + '%', top: 100 * (y - crop[1]) / (crop[3] - crop[1]) + '%', width: 100 * (X - x) / (crop[2] - crop[0]) + '%', height: 100 * (Y - y) / (crop[3] - crop[1]) + '%'});
      b.style.setProperty('--up', -100 * more[k][0] / (Y - y) + '%'); b.style.setProperty('--dn', -100 * more[k][1] / (Y - y) + '%'); hits.append(b);
    }
    marks();
  }
  // 확대는 먼저 CSS로 바로 키우고, 손을 뗀 뒤 한 번만 선명하게 다시 그린다
  function setZoom(z, now) { zoom = clampZ(Math.round(z * 100) / 100); size(); clearTimeout(repaintAt); repaintAt = setTimeout(() => paint().catch(() => {}), now ? 0 : 220); }
  function turn(n) { if (zoom > 1) return; page = Math.max(1, Math.min(index.pages, n)); hide(); paint().catch(e => say(e.message)); }
  let down, swipeAt = 0, pinch = null;
  bed.onpointerdown = e => { down = e.isPrimary ? [e.clientX, e.clientY] : null; };
  bed.onpointerup = e => { if (!down || pinch) return; const dx = e.clientX - down[0], dy = e.clientY - down[1]; down = null; if (zoom <= 1 && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.25) { swipeAt = Date.now(); turn(page + (dx < 0 ? 1 : -1)); } };
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  bed.addEventListener('touchstart', e => { if (e.touches.length === 2) { pinch = {d: dist(e.touches), z: zoom}; down = null; e.preventDefault(); } }, {passive: false});
  bed.addEventListener('touchmove', e => { if (pinch && e.touches.length === 2) { e.preventDefault(); setZoom(pinch.z * dist(e.touches) / pinch.d); } }, {passive: false});
  bed.addEventListener('touchend', e => { if (pinch && e.touches.length < 2) { pinch = null; swipeAt = Date.now(); } });
  bed.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); setZoom(zoom * Math.exp(-e.deltaY / 300)); }, {passive: false});
  function pressed(k) { for (const b of view.querySelectorAll('.st-tools [data-do]')) if (['toc', 'clips', 'here'].includes(b.dataset.do)) b.setAttribute('aria-pressed', String(b.dataset.do === k)); }
  function hide() { shelfEl.hidden = true; shelfEl.dataset.k = ''; pressed(''); }
  function show(html, k = '') {   // 12-20 반투명 층으로 뜨고, 같은 단추를 다시 누르면 닫힌다
    if (k && !shelfEl.hidden && shelfEl.dataset.k === k) return hide();
    shelfEl.innerHTML = html; shelfEl.dataset.k = k; shelfEl.hidden = false; pressed(k);
  }
  bed.addEventListener('pointerdown', () => { if (!shelfEl.hidden) hide(); });
  async function sheet(id) {
    hide(); const m = await import('./st_save.js');
    await m.saveSheet({unit: id}, units.units[id].title); marks();
  }
  const sv = await import('./st_save.js'); sv.longPress(view.querySelector('#hits'), '.st-hit', b => sheet(b.dataset.do.slice(6)));
  events(view, {
    toc() {   // 12-21 계층 목차: PART(머리) > 단원(굵게) > 주제(들여씀) > 개념 43-1(접혀 있다가 ▸로 펼침, 누르면 그 쪽)
      if (!shelfEl.hidden && shelfEl.dataset.k === 'toc') return hide();
      const kids = new Map(); for (const u of all) (kids.get(u.section) || kids.set(u.section, []).get(u.section)).push(u);
      const row = (s, cls) => '<button type="button" class="li st-row ' + cls + (page >= s.start && page <= s.end ? ' here' : '') + '" data-do="page:' + s.start + '"><span class="grow">' + esc(s.title) + '</span><span class="num">' + N(s.start) + '</span></button>';
      let html = '';
      for (const s of index.sections) {
        if (s.level === 1) { html += s.title.startsWith('PART') ? '<div class="toc-part">' + esc(s.title) + '</div>' : row(s, 'toc-l1'); continue; }
        if (s.level === 2) { html += row(s, 'toc-l2'); continue; }
        const us = (kids.get(s.start) || []).sort((a, b) => a.pages[0].page - b.pages[0].page || String(a.code).localeCompare(String(b.code), 'en', {numeric: true}));
        if (!us.length) { html += row(s, 'toc-l3'); continue; }
        const inside = page >= s.start && page <= s.end;
        html += '<div class="toc-d"><button type="button" class="toc-tg" data-do="fold" aria-expanded="' + inside + '" aria-label="' + esc(s.title) + ' 개념 ' + us.length + '개 펼치기"></button>' + row(s, 'toc-l3')
          + '<div class="toc-units"' + (inside ? '' : ' hidden') + '>' + us.map(u => '<button type="button" class="li st-row toc-l4' + (u.pages.some(x => x.page === page) ? ' here' : '') + '" data-do="page:' + u.pages[0].page + '"><span class="toc-code num">' + esc(u.code) + '</span><span class="grow">' + esc(u.title) + '</span><span class="num">' + N(u.pages[0].page) + '</span></button>').join('') + '</div></div>';
      }
      show(html, 'toc');
      [...shelfEl.querySelectorAll('.here')].pop()?.scrollIntoView({block: 'center'});
    },
    clips() {
      const ids = Object.keys(shelfNow()?.units || {});
      show((ids.map(id => { const u = units.units[id]; if (!u) return ''; return '<div class="li h52"><button type="button" class="grow st-row st-bare" data-do="page:' + u.pages[0].page + '">' + esc(u.code + ' ' + u.title) + '</button>' + button('담기', 'pick:' + id, 'st-tg') + button('문제 요청', 'request:' + id, 'st-tg') + '</div>'; }).join('') || empty('스크랩한 개념이 없어요. 쪽에서 개념 제목을 누르면 담겨요.')) + '<p class="lab st-note">빼려면 <a href="#books/inbox">개념서 › 스크랩함</a>에서 지워요.</p>', 'clips');
    },
    here() {   // PC·휴대폰 공통: 이 쪽의 개념을 골라 저장 창 열기
      const here = all.filter(u => u.pages.some(x => x.page === page));
      show(here.map(u => '<button type="button" class="li h44 st-row" data-do="pick:' + u.id + '"><span class="grow">' + esc(u.code + ' ' + u.title) + '</span><span class="lab">' + (saved(u.id) ? '담김' : '') + '</span><span class="chev">›</span></button>').join('') || empty('이 쪽에는 담을 개념 제목이 없어요.'), 'here');
    },
    fold(_, b) { const open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(open)); b.parentElement.querySelector('.toc-units').hidden = !open; },
    pick: id => sheet(id),
    page: n => { zoom = 1; turn(+n); },
    in: () => setZoom(ZOOMS.find(z => z > zoom + .01) || 3, true), out: () => setZoom([...ZOOMS].reverse().find(z => z < zoom - .01) || .5, true), fit: () => setZoom(1, true),
    async scrap(id) {
      if (Date.now() - swipeAt < 450) return;
      if (saved(id)) return sheet(id);
      hide();
      const m = await import('./st_books.js'); await m.clipUnit(id); marks();
    },
    request(id) {
      show('<form id="exReq" class="form"><b>' + esc(units.units[id].title) + '</b><label>난이도<select name="level"><option>하</option><option>중</option><option>상</option><option>킬러</option></select></label>'
        + '<label>문항 수 (1~10)<input type="number" min="1" max="10" value="1" name="amount" class="num"></label><button class="btn full" type="submit">선생님께 요청</button></form>');
      shelfEl.querySelector('form').onsubmit = async e => {
        e.preventDefault(); const submit = e.target.querySelector('button'); if (submit.disabled) return; submit.disabled = true;
        try { await classroom('request-example', {unit: id, label: units.units[id].title, ...Object.fromEntries(new FormData(e.target))}); go('requests'); } catch (err) { say(err.message); } finally { submit.disabled = false; }
      };
    },
  });
  await paint(); let rz = 0; const resize = () => { clearTimeout(rz); rz = setTimeout(() => paint().catch(() => {}), 180); }; window.addEventListener('resize', resize);
  return () => { destroyed = true; clearTimeout(rz); clearTimeout(repaintAt); window.removeEventListener('resize', resize); };
}

/* ───────── 수업영상 ───────── */
const watch = (id, t = 0) => 'https://www.youtube.com/watch?v=' + id + (t ? '&t=' + t + 's' : '');
const embed = (id, t = 0) => 'https://www.youtube-nocookie.com/embed/' + id + '?playsinline=1&enablejsapi=1&origin=' + encodeURIComponent(location.origin) + (t ? '&start=' + t : '');
const dateLabel = stamp => new Intl.DateTimeFormat('ko-KR', {month: 'long', day: 'numeric', timeZone: 'Asia/Seoul'}).format(new Date(stamp));
const timeLabel = seconds => { const n = Math.floor(seconds), s = String(n % 60).padStart(2, '0'), m = Math.floor(n / 60) % 60; return n >= 3600 ? Math.floor(n / 3600) + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s; };
async function videoRpc(operation, entry = {}) {
  const {data, error} = await session().rpc('mm_class_videos', {operation, entry});
  if (error) throw Error(error.code === 'PGRST202' ? '수업영상을 준비 중이에요. 잠시 뒤 다시 열어 주세요.' : error.message);
  return data;
}
let youtubeApi;
function openApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!youtubeApi) youtubeApi = new Promise((resolve, reject) => {
    const script = document.createElement('script'), prev = window.onYouTubeIframeAPIReady;
    const timeout = setTimeout(() => failed(), 12000);
    function failed() { clearTimeout(timeout); script.remove(); youtubeApi = null; reject(Error('player unavailable')); }
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timeout); if (typeof prev === 'function') prev(); resolve(window.YT); };
    script.onerror = failed; script.src = 'https://www.youtube.com/iframe_api'; document.head.append(script);
  });
  return youtubeApi;
}
function player(view, video, alive, tick, from = 0) {
  const iframe = view.querySelector('iframe'), out = view.querySelector('[data-external]');
  iframe.src = embed(video.youtube, from); out.href = watch(video.youtube, from);
  let pl, ready = false, start = from, jumped = false;
  openApi().then(yt => {
    if (!alive() || !iframe.isConnected) return;
    if (tick) { const t = setInterval(() => { if (!alive() || !iframe.isConnected) return clearInterval(t); if (ready && pl.getCurrentTime) tick(pl.getCurrentTime()); }, 400); }
    pl = new yt.Player(iframe, {events: {onReady() { ready = true; if (jumped && alive()) { pl.seekTo(start, true); pl.playVideo(); } }, onError() { ready = false; }}});
  }).catch(() => {});
  view.querySelector('[data-chapters]').onclick = e => {
    const b = e.target.closest('[data-seconds]'); if (!b) return;
    start = Number(b.dataset.seconds); jumped = true; out.href = watch(video.youtube, start);
    for (const x of view.querySelectorAll('[data-seconds]')) { x.setAttribute('aria-pressed', String(x === b)); x.classList.toggle('on', x === b); }
    tick?.(start, true);
    if (ready && pl) { pl.seekTo(start, true); pl.playVideo(); } else iframe.src = embed(video.youtube, start) + '&autoplay=1';
  };
}
const lesson = async (op, data = {}) => { const {data: r, error} = await session().rpc('mm_lesson', {op, data}); if (error) throw Error(error.message); return r; };
const wide = () => matchMedia('(min-width:900px)').matches;
// 문제 한 줄: 번호 · 시험지 그림 · 시각. 첫 화면, 수업 탭, 영상 옆이 모두 같은 꼴이다.
const line = x => '<b class="num">' + (x.n || '') + '</b>' + (x.image ? '<img src="' + esc(x.image) + '" alt="' + x.n + '번 ' + esc(x.label) + '">' : '<span>' + esc(x.label) + '</span>') + '<span class="num">' + timeLabel(x.start) + '</span>';
const links = (id, items, now, at) => items.map((x, i) => '<a class="vx-r' + (i === now ? ' on' : '') + '" href="#videos/' + esc(id) + (i === now ? '' : '/' + x.n) + '"' + (i === now ? ' aria-current="true"' : '') + '>' + line(i === now ? {...x, start: Math.max(at, x.start)} : x) + '</a>').join('');
/* 첫 화면: 마지막으로 본 수업(없으면 가장 새 수업)의 문제 세 줄 */
export function lessonStrip(h) {
  if (!h?.items?.length) return '';
  return '<section class="vx vx-home"><a class="vx-hd" href="#videos/' + esc(h.id) + '"><b>' + esc(h.title) + '</b><span class="lab">' + esc(dateLabel(h.date)) + ' · 문제 ' + N(h.count) + '개</span></a>' + links(h.id, h.items, h.at == null ? -1 : 0, h.at) + '<a class="vx-all" href="#videos/list/' + esc(h.id) + '">' + h.count + '문제 모두 보기</a></section>';
}
// 제목 "BPSM 된오름 확통 2회차 3" → 반 BPSM · 과정 된오름 확통 · 2회차 · 영상 3. 회차가 없으면 제목 그대로 한 줄.
export function lecture(v) {
  const own = (v.classes || []).find(c => v.title.startsWith(c + ' ')) || '', m = /^(.*\S)\s+(\d+)\s*(회차|강)(?:\s+(\d+))?$/.exec(v.title.slice(own.length).trim());
  return m ? {v, own, course: m[1], no: Number(m[2]), unit: m[3], part: Number(m[4] || 0)} : {v, own, course: '', no: 0, unit: '', part: 0};
}
// 과정(새 영상이 있는 것 먼저) → 회차(새 회차 먼저) → 영상 순서
export function lectures(list) {
  const out = new Map();
  for (const x of [...list].sort((a, z) => new Date(z.date) - new Date(a.date)).map(lecture)) {
    if (!out.has(x.course)) out.set(x.course, new Map());
    const c = out.get(x.course), k = x.no ? x.no + x.unit : x.v.id; if (!c.has(k)) c.set(k, []); c.get(k).push(x);
  }
  return [...out].map(([course, r]) => ({course, rounds: [...r.values()].map(a => a.sort((p, q) => p.own.localeCompare(q.own) || p.part - q.part)).sort((a, z) => z[0].no - a[0].no)})).sort((a, z) => !a.course - !z.course);
}
const partName = (x, all) => (new Set(all.map(y => y.own)).size > 1 && x.own ? x.own + ' ' : '') + '영상 ' + (x.part || 1);
const tabs = (id, all) => '<nav class="vx-tabs" aria-label="수업 보기"><a href="#videos/list' + (id ? '/' + esc(id) : '') + '"' + (all ? '' : ' class="on" aria-current="page"') + '>문제</a><a href="#videos/all"' + (all ? ' class="on" aria-current="page"' : '') + '>강의 목록</a></nav>';
const parts = (list, id) => {
  const r = lectures(list).flatMap(c => c.rounds).find(a => a.some(x => x.v.id === id)) || [];
  return r.length > 1 ? '<nav class="vx-parts" aria-label="같은 회차 영상">' + r.map(x => '<a href="#videos/list/' + esc(x.v.id) + '"' + (x.v.id === id ? ' class="on" aria-current="page"' : '') + '>' + esc(partName(x, r)) + '</a>').join('') + '</nav>' : '';
};
/* 강의 목록: 과정마다 회차 순서. 회차를 펼치면 영상마다 어떤 문제를 풀었는지 나온다 */
const range = ns => { const a = Math.min(...ns), z = Math.max(...ns), k = new Set(ns).size; return a === z ? a + '번' : a + '~' + z + '번' + (k < z - a + 1 ? ' 중 ' + k + '문제' : ''); };
// 한 회차는 지난 숙제 해설 → 일일테스트 해설 → 진도 순서다. 시각표 제목의 '1회차 숙제:'·'1회차 일일테스트'로 가른다
export function span(items) {
  const out = new Map();
  for (const x of items) {
    const h = /^(\d+회차 숙제):/.exec(x.label || ''), t = !x.n && /^(\d+회차 일일테스트)/.exec(x.label || ''); if (!x.n && !t) continue;
    const k = h ? h[1] + ' 해설' : t ? t[1] + ' 해설' : '진도'; if (!out.has(k)) out.set(k, []); if (x.n) out.get(k).push(x.n);
  }
  return [...out].map(([k, ns]) => k + (ns.length ? ' ' + range(ns) : '')).join(' · ');
}
function lectureList(view, list, last, alive) {
  const row = (x, name) => '<a class="vl-a" href="#videos/' + esc(x.v.id) + '" data-v="' + esc(x.v.id) + '"><b>' + esc(name) + '</b><span class="lab" data-n></span><span class="lab">' + (x.v.id === last ? '보던 영상' : esc(dateLabel(x.v.date))) + '</span></a>';
  view.innerHTML = head('수업') + tabs(last, true) + '<div class="vl">' + lectures(list).map(c => '<section><h2>' + esc(c.course || '그 밖의 수업') + '</h2>' + c.rounds.map((r, i) => {
    const t = r[0].no + r[0].unit; if (!r[0].no) return row(r[0], r[0].v.title); if (r.length === 1) return row(r[0], t);
    return '<details' + (i === 0 || r.some(x => x.v.id === last) ? ' open' : '') + '><summary><b>' + esc(t) + '</b><span class="lab">영상 ' + N(r.length) + '개</span></summary>' + r.map(x => row(x, partName(x, r))).join('') + '</details>';
  }).join('') + '</section>').join('') + '</div>';
  const fill = box => box.querySelectorAll('[data-v]:not([data-ok])').forEach(async a => { a.dataset.ok = '1'; const g = await lesson('guide', {video: a.dataset.v}).catch(() => null); if (g && alive()) a.querySelector('[data-n]').textContent = span(g.items || []); });
  view.querySelectorAll('.vl details').forEach(d => { if (d.open) fill(d); d.addEventListener('toggle', () => { if (d.open) fill(d); }); });
  view.querySelectorAll('.vl section').forEach(s => s.querySelectorAll(':scope>.vl-a').forEach(a => fill({querySelectorAll: () => a.dataset.ok ? [] : [a]})));
}
export async function videos(view, path, alive) {
  const way = path.split('/'), all = way[1] === 'all', listing = all || !way[1] || way[1] === 'list';
  const [data, home] = await Promise.all([videoRpc('list'), listing && !way[2] ? lesson('home').catch(() => null) : null]); if (!alive()) return;
  if (!data.videos.length) { view.innerHTML = head('수업') + '<section class="sec first">' + empty('우리 반에 올라온 영상이 아직 없어요.') + '</section>'; return; }
  if (all) return lectureList(view, data.videos, home?.at == null ? '' : home.id, alive);
  const id = listing ? way[2] || home?.id || data.videos[0].id : way[1], v = data.videos.find(x => x.id === id);
  if (!v) { view.innerHTML = head('수업영상', '', 'videos', '수업', true) + '<section class="sec first">' + empty('이 영상은 볼 수 없어요. 목록에서 다시 골라 주세요.') + '</section>'; return; }
  const g = await lesson('guide', {video: id}).catch(() => null); if (!alive()) return;
  const items = g?.items || [], seen = g?.at;
  if (listing && !(wide() && items.length)) {
    const now = seen == null ? -1 : itemAt(items, seen);
    view.innerHTML = head('수업') + tabs(id) + (items.length ? '<div class="vx-now"><b>' + esc(v.title) + '</b>' + parts(data.videos, id) + '</div>' : parts(data.videos, id)) + '<div class="vx">' + (items.length ? links(id, items, now, seen)
      : '<div class="vx-plain"><b>' + esc(v.title) + '</b><span class="lab">' + esc(dateLabel(v.date)) + (v.bookmarks.length ? ' · 문항 ' + N(v.bookmarks.length) + '개' : '') + '</span><a class="btn lg" href="#videos/' + esc(id) + '">영상 보기</a></div>') + '</div>';
    return;
  }
  if (items.length) { const pick = items.find(x => String(x.n) === way[2] && !listing); return follow(view, v, items, alive, pick ? pick.start : seen || 0, tabs(id) + parts(data.videos, id)); }
  view.innerHTML = head(v.title, '', 'videos/list/' + id, '수업', true)
    + '<div class="st-player"><iframe title="' + esc(v.title) + '" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>'
    + '<div class="row sp base st-sub"><span class="lab">' + esc(v.classes.join(' · ')) + '</span><a class="link-s" data-external target="_blank" rel="noopener noreferrer">YouTube에서 열기</a></div>'
    + '<section class="sec st-flush"><div class="sec-hd st-in"><span class="sec-t">문항 북마크</span><span class="lab">누르면 그 풀이로 가요</span></div><div data-chapters>'
    + (v.bookmarks.map(m => '<button type="button" class="li h44 st-row" data-seconds="' + m.seconds + '" aria-pressed="false"><b class="num st-wn">' + m.number + '번</b><span class="grow">' + esc(m.label) + '</span><span class="num">' + timeLabel(m.seconds) + '</span></button>').join('') || empty('북마크가 없는 영상이에요.')) + '</div></section>';
  player(view, v, alive);
}
/* 문제를 크게 놓고 그 풀이 영상을 붙인다. 영상이 가는 대로 문제가 바뀐다. 넓은 화면은 왼쪽에 문제 목록. */
export const itemAt = (items, t) => items.reduce((k, x, i) => t >= x.start ? i : k, 0);
function follow(view, v, items, alive, from, others) {
  const seek = (x, cls, html, name = '') => '<button type="button" class="' + cls + '" data-seconds="' + x.start + '" aria-pressed="false"' + (name ? ' aria-label="' + name + '"' : '') + '>' + html + '</button>';
  view.innerHTML = '<div class="vg" data-chapters><header class="vg-h"><a class="back" href="#videos/list/' + esc(v.id) + '">‹ 수업</a><h1>' + esc(v.title) + '</h1>' + others + '</header>'
    + '<section class="vg-p" aria-live="polite"></section>'
    + '<div class="vg-v"><div class="st-player"><iframe title="' + esc(v.title) + '" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div></div><div class="vg-c"></div>'
    + '<section class="vg-l vx">' + items.map(x => seek(x, 'vx-r', line(x))).join('') + '</section>'
    + '<p class="vg-x"><a class="link-s" data-external target="_blank" rel="noopener noreferrer">YouTube에서 열기</a></p></div>';
  const pane = view.querySelector('.vg-p'), ctl = view.querySelector('.vg-c'), side = view.querySelector('.vg-l'); let at = -1, hold = from ? Date.now() + 15000 : 0;
  // 비슷한 문제 요청: 창을 띄우지 않고 영상 아래에서 바로 보낸다. 맞는 문제가 은행에 있는 문항(can)에만 나온다
  const WAIT = {wait: '선생님께 보냄', making: '만드는 중', check: '선생님이 확인 중', sent: '도착'};
  const controls = () => {
    const x = items[at], a = x.asked, prev = items[at - 1], next = items[at + 1], step = (y, l, r) => y ? seek(y, 'vg-s num', l + (y.n || '') + r, y.n ? y.n + '번 문제' : esc(y.label)) : '<i class="vg-s"></i>';
    ctl.innerHTML = step(prev, '‹ ', '') + '<div class="vg-a">' + (!x.can ? '' : a && a.state !== 'sent' ? '<span>비슷한 문제 · ' + WAIT[a.state] + '</span>' + (a.state === 'wait' ? '<button type="button" class="st-tg" data-undo>취소</button>' : '')
      : (a ? '<a class="btn" href="#requests">도착한 문제 보기</a><button type="button" class="btn ol" data-ask="pdf">더 요청</button>' : '<button type="button" class="btn" data-ask="pdf">비슷한 문제 요청</button><button type="button" class="btn ol" data-ask="print">출력으로 받기</button>')) + '</div>' + step(next, '', ' ›');
  };
  ctl.addEventListener('click', async e => {
    const b = e.target.closest('[data-ask],[data-undo]'), x = items[at]; if (!b || x.busy) return; x.busy = true; ctl.querySelectorAll('.vg-a button').forEach(q => { q.disabled = true; });
    try {
      if (b.dataset.ask) { x.asked = await lesson('ask', {video: v.id, n: x.n, how: b.dataset.ask}); say(x.n + '번과 비슷한 문제를 요청했어요.', {err: false}); }
      else { const {error} = await session().rpc('mm_sheet', {op: 'cancel', data: {id: x.asked.id}}); if (error) throw Error(error.message); x.asked = null; say('요청을 취소했어요.', {err: false}); }
    } catch (err) { say(err.message, {err: true}); }
    x.busy = false; if (alive()) controls();
  });
  // 문제가 바뀌어도 영상이 위아래로 움직이지 않게 자리를 잡아 둔다(다섯 중 넷이 들어가는 높이. 유난히 긴 문제만 늘어난다)
  const ratio = []; const fit = () => { const w = Math.min(pane.clientWidth - parseFloat(getComputedStyle(pane).paddingLeft) * 2, 560); const h = Math.ceil((ratio[Math.ceil(ratio.length * .8) - 1] || 0) * w + 94); pane.style.minHeight = h + 'px'; view.firstChild.style.setProperty('--ph', h + 'px'); };
  for (const x of items) if (x.image) { const m = new Image(); m.onload = () => { ratio.push(m.naturalHeight / m.naturalWidth); ratio.sort((a, b) => a - b); if (alive()) fit(); }; m.src = x.image; }
  const sized = () => alive() ? fit() : removeEventListener('resize', sized); addEventListener('resize', sized);
  // 본 자리는 15초마다, 화면을 떠날 때 남긴다
  let last = from, saved = from; const save = () => { const n = Math.floor(last); if (Math.abs(n - saved) < 5) return; saved = n; lesson('seen', {video: v.id, at: n}).catch(() => {}); };
  const beat = setInterval(() => { if (Math.abs(last - saved) >= 15 || !alive()) save(); if (!alive()) { clearInterval(beat); document.removeEventListener('visibilitychange', hide); } }, 1000), hide = () => document.hidden && save();
  document.addEventListener('visibilitychange', hide);
  const tick = (t, jump) => {
    if (jump) hold = Date.now() + 15000; const k = itemAt(items, t);
    if (!jump && Date.now() < hold) { if (k !== at) return; hold = 0; }   // 옮긴 뒤 그 시각에 닿을 때까지는 플레이어가 옛 시각을 돌려준다
    if (!jump) last = t;
    if (k === at) return; at = k; const x = items[k];
    pane.innerHTML = '<h2>' + (x.n ? '<b class="num">' + x.n + '</b>' : '') + '<span>' + esc(x.label) + '</span></h2>' + (x.image ? '<img src="' + esc(x.image) + '" alt="' + x.n + '번 문제">' : '');
    controls();
    side.querySelectorAll('[data-seconds]').forEach((b, i) => { b.setAttribute('aria-pressed', String(i === k)); b.classList.toggle('on', i === k); });
    if (wide()) { const y = side.children[k].offsetTop; if (y < side.scrollTop || y + 90 > side.scrollTop + side.clientHeight) side.scrollTo({top: y - 60, behavior: 'smooth'}); }
  };
  tick(from, true); if (!from) hold = 0; player(view, v, alive, (t, jump) => tick(t, jump), from);
}
