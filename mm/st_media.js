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
function player(view, video, alive, tick) {
  const iframe = view.querySelector('iframe'), out = view.querySelector('[data-external]');
  iframe.src = embed(video.youtube); out.href = watch(video.youtube);
  let pl, ready = false, start = 0, jumped = false;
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
export async function videos(view, path, alive) {
  const data = await videoRpc('list'); if (!alive()) return;
  const id = path.split('/')[1];
  if (!id) {
    view.innerHTML = head('수업영상', '영상 ' + N(data.videos.length), 'more', '더보기')
      + '<section class="sec first st-flush">' + (data.videos.map(v => '<a class="li h52 st-link" href="#videos/' + esc(v.id) + '"><span class="grow st-two"><b>' + esc(v.title) + '</b><span class="lab">' + esc([...new Set(v.classes), dateLabel(v.date)].join(' · ')) + '</span></span>'
        + '<span class="lab">' + (v.bookmarks.length ? '문항 ' + N(v.bookmarks.length) + '개' : '') + '</span><span class="chev">›</span></a>').join('') || empty('우리 반에 올라온 영상이 아직 없어요.')) + '</section>';
    return;
  }
  const v = data.videos.find(x => x.id === id);
  if (!v) { view.innerHTML = head('수업영상', '', 'videos', '수업영상', true) + '<section class="sec first">' + empty('이 영상은 볼 수 없어요. 목록에서 다시 골라 주세요.') + '</section>'; return; }
  const {data: g} = await session().rpc('mm_lesson', {op: 'guide', data: {video: id}}); if (!alive()) return;
  if (g?.items?.length) return follow(view, v, g.items, alive);
  view.innerHTML = head(v.title, '', 'videos', '수업영상', true)
    + '<div class="st-player"><iframe title="' + esc(v.title) + '" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>'
    + '<div class="row sp base st-sub"><span class="lab">' + esc(v.classes.join(' · ')) + '</span><a class="link-s" data-external target="_blank" rel="noopener noreferrer">YouTube에서 열기</a></div>'
    + '<section class="sec st-flush"><div class="sec-hd st-in"><span class="sec-t">문항 북마크</span><span class="lab">누르면 그 풀이로 가요</span></div><div data-chapters>'
    + (v.bookmarks.map(m => '<button type="button" class="li h44 st-row" data-seconds="' + m.seconds + '" aria-pressed="false"><b class="num st-wn">' + m.number + '번</b><span class="grow">' + esc(m.label) + '</span><span class="num">' + timeLabel(m.seconds) + '</span></button>').join('') || empty('북마크가 없는 영상이에요.')) + '</div></section>';
  player(view, v, alive);
}
/* 문제 따라가기(2026-12-24): 영상이 가는 대로 지금 푸는 문제를 바꿔 보여 준다. 문제가 붙은 영상(mm_lesson guide)에서만 나온다. */
export const itemAt = (items, t) => items.reduce((k, x, i) => t >= x.start ? i : k, 0);
function follow(view, v, items, alive) {
  const seek = (x, cls, html) => '<button type="button" class="' + cls + '" data-seconds="' + x.start + '" aria-pressed="false">' + html + '</button>', Q = items.filter(x => x.n);
  view.innerHTML = head(v.title, '', 'videos', '수업영상', true)
    + '<div class="vg" data-chapters><div class="vg-v"><div class="st-player"><iframe title="' + esc(v.title) + '" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>'
    + '<nav class="vg-n" aria-label="문제 번호">' + Q.map(x => seek(x, 'num', x.n)).join('') + '</nav></div>'
    + '<section class="vg-p" aria-live="polite"></section>'
    + '<section class="vg-l">' + items.map(x => seek(x, 'li h44 st-row', '<b class="num st-wn">' + (x.n || '') + '</b><span class="grow">' + esc(x.label) + '</span><span class="num">' + timeLabel(x.start) + '</span>')).join('') + '</section>'
    + '<p class="vg-x"><a class="link-s" data-external target="_blank" rel="noopener noreferrer">YouTube에서 열기</a></p></div>';
  const pane = view.querySelector('.vg-p'), nav = view.querySelector('.vg-n'); let at = -1, hold = 0;
  const tick = (t, jump) => {
    if (jump) hold = Date.now() + 15000; const k = itemAt(items, t);
    if (!jump && Date.now() < hold) { if (k !== at) return; hold = 0; }   // 옮긴 뒤 그 시각에 닿을 때까지는 플레이어가 옛 시각을 돌려준다
    if (k === at) return; at = k; const x = items[k], next = items[k + 1];
    pane.innerHTML = x.n ? '<h2><b class="num">' + x.n + '</b>' + esc(x.label) + '</h2><img src="' + esc(x.image) + '" alt="' + x.n + '번 문제">'
      : '<h2>' + esc(x.label) + '</h2>' + (next ? seek(next, 'btn ol', next.n + '번 문제 ' + timeLabel(next.start)) : '');
    for (const b of view.querySelectorAll('.vg-n [data-seconds],.vg-l [data-seconds]')) { const on = +b.dataset.seconds === x.start; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); }
    const b = nav.querySelector('.on'); nav.scrollTo({left: b ? b.offsetLeft - nav.clientWidth / 2 + b.offsetWidth / 2 : 0, behavior: 'smooth'});
  };
  tick(0); player(view, v, alive, (t, jump) => tick(t, jump));
}
