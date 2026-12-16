// 길눈 전자책 · 수업영상(학생). 구 book.js·videos.js의 동작을 그대로 옮기고 화면만 C안 꼴로 바꿨다.
import {session, classroom, esc, events, button, go, say} from './school.js';
import {head, empty, N} from './st_util.js';
import {loadPdf, drawCrop} from './st_papers.js';

/* ───────── 길눈 전자책 ───────── */
async function link(name) { const r = await session().storage.from('mm-library').createSignedUrl('gilnun/' + name, 3600); if (r.error) throw Error('전자책을 열 수 없어요. 잠시 뒤 다시 열어 주세요.'); return r.data.signedUrl; }
export async function book(view, state, alive, where) {
  let page = Math.max(1, Math.min(486, Number(where) || 1)), zoom = 1, destroyed = false;
  const [index, units, pdf] = await Promise.all([link('index.json').then(u => fetch(u)).then(r => r.json()), link('units.json').then(u => fetch(u)).then(r => r.json()), link('book.pdf').then(u => loadPdf('book:' + state.id, u))]);
  if (!alive()) return;
  let scraps = new Set(state.scraps), cancel = 0; const all = Object.values(units.units);
  view.innerHTML = head('길눈 전자책', '<span class="num" id="folio"></span>', 'more', '더보기', true)
    + '<nav class="st-tools">' + button('목차', 'toc') + button('스크랩', 'clips') + '<a href="#books">개념서</a>' + '<a href="#requests">요청한 문제</a><span class="grow"></span>' + button('−', 'out', 'st-zoom') + button('＋', 'in', 'st-zoom') + '</nav>'
    + '<div id="shelf" class="st-shelf" hidden></div><div id="bed" class="st-bed"><div id="leaf" style="position:relative"><canvas style="width:100%;display:block"></canvas><div id="hits"></div></div></div>'
    + '<p class="lab st-sub">좌우로 밀면 쪽이 넘어가요. 개념 제목을 누르면 이번 달 개념서에 담겨요.</p>';
  const bed = view.querySelector('#bed'), leaf = view.querySelector('#leaf'), shelf = view.querySelector('#shelf');
  async function paint() {
    const rev = ++cancel, pg = await pdf.getPage(page); if (destroyed || rev !== cancel) return;
    const unit = pg.getViewport({scale: 1}), crop = units.mobile[page] || [0, 0, unit.width, unit.height], box = [crop[0] / unit.width, crop[1] / unit.height, crop[2] / unit.width, crop[3] / unit.height], canvas = document.createElement('canvas');
    await drawCrop(canvas, pdf, page, box, Math.min(1600, Math.max(680, window.innerWidth * zoom))); if (destroyed || rev !== cancel) return;
    canvas.style.cssText = 'width:100%;display:block'; leaf.querySelector('canvas').replaceWith(canvas);
    const max = Math.max(180, innerHeight - bed.getBoundingClientRect().top - 8), width = Math.min(bed.clientWidth, max * canvas.width / canvas.height); leaf.style.width = (width * zoom) + 'px'; leaf.style.margin = '0 auto';
    view.querySelector('#folio').textContent = page + ' / ' + index.pages; const hits = view.querySelector('#hits'); hits.replaceChildren();
    for (const u of all) {
      const r = u.pages.find(x => x.page === page); if (!r) continue;
      const [x, y, X, Y] = r.rect, b = document.createElement('button'); b.type = 'button'; b.className = 'st-hit'; b.setAttribute('aria-label', u.title + (scraps.has(u.id) ? ' 스크랩됨' : ' 스크랩')); b.dataset.do = 'scrap:' + u.id; b.setAttribute('aria-pressed', String(scraps.has(u.id)));
      Object.assign(b.style, {left: 100 * (x - crop[0]) / (crop[2] - crop[0]) + '%', top: 100 * (y - crop[1]) / (crop[3] - crop[1]) + '%', width: 100 * (X - x) / (crop[2] - crop[0]) + '%', height: 100 * (Y - y) / (crop[3] - crop[1]) + '%'}); hits.append(b);
    }
  }
  function turn(n) { if (zoom !== 1) return; page = Math.max(1, Math.min(index.pages, n)); shelf.hidden = true; paint().catch(e => say(e.message)); }
  let down, swipeAt = 0; bed.style.touchAction = 'pan-y'; bed.onpointerdown = e => { down = [e.clientX, e.clientY]; };
  bed.onpointerup = e => { if (!down) return; const dx = e.clientX - down[0], dy = e.clientY - down[1]; down = null; if (zoom === 1 && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.25) { swipeAt = Date.now(); turn(page + (dx < 0 ? 1 : -1)); } };
  function show(html) { shelf.innerHTML = html; shelf.hidden = false; }
  events(view, {
    toc: () => show(index.sections.map(s => '<button type="button" class="li h44 st-row" data-do="page:' + s.start + '"><span class="grow">' + esc(s.title) + '</span>' + N(s.start) + '</button>').join('')),
    clips() {
      show([...scraps].map(id => { const u = units.units[id]; if (!u) return ''; return '<div class="li h52"><button type="button" class="grow st-row st-bare" data-do="page:' + u.pages[0].page + '">' + esc(u.code + ' ' + u.title) + '</button>' + button('문제 요청', 'request:' + id, 'st-tg') + '</div>'; }).join('') || empty('스크랩한 개념이 없어요. 쪽에서 개념 제목을 누르면 담겨요.')) + '<p class="lab st-note">빼려면 <a href="#books/inbox">개념서 › 스크랩함</a>에서 지워요.</p>';
    },
    page: n => { zoom = 1; turn(+n); }, in: () => { zoom = Math.min(3, zoom + .5); paint(); }, out: () => { zoom = Math.max(1, zoom - .5); paint(); },
    async scrap(id) {
      if (Date.now() - swipeAt < 450) return;
      shelf.hidden = true;
      if (scraps.has(id)) return say('이미 스크랩한 개념이에요. 빼려면 개념서 › 스크랩함에서 지워요.');
      const m = await import('./st_books.js'); await m.clipUnit(id); scraps.add(id); await paint();
    },
    request(id) {
      show('<form id="exReq" class="form"><b>' + esc(units.units[id].title) + '</b><label>난이도<select name="level"><option>하</option><option>중</option><option>상</option><option>킬러</option></select></label>'
        + '<label>문항 수 (1~10)<input type="number" min="1" max="10" value="1" name="amount" class="num"></label><button class="btn full" type="submit">선생님께 요청</button></form>');
      shelf.querySelector('form').onsubmit = async e => {
        e.preventDefault(); const submit = e.target.querySelector('button'); if (submit.disabled) return; submit.disabled = true;
        try { await classroom('request-example', {unit: id, label: units.units[id].title, ...Object.fromEntries(new FormData(e.target))}); go('requests'); } catch (err) { say(err.message); } finally { submit.disabled = false; }
      };
    },
  });
  await paint(); const resize = () => paint().catch(() => {}); window.addEventListener('resize', resize);
  return () => { destroyed = true; window.removeEventListener('resize', resize); };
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
function player(view, video, alive) {
  const iframe = view.querySelector('iframe'), out = view.querySelector('[data-external]');
  iframe.src = embed(video.youtube); out.href = watch(video.youtube);
  let pl, ready = false, start = 0, jumped = false;
  openApi().then(yt => {
    if (!alive() || !iframe.isConnected) return;
    pl = new yt.Player(iframe, {events: {onReady() { ready = true; if (jumped && alive()) { pl.seekTo(start, true); pl.playVideo(); } }, onError() { ready = false; }}});
  }).catch(() => {});
  view.querySelector('[data-chapters]').onclick = e => {
    const b = e.target.closest('[data-seconds]'); if (!b) return;
    start = Number(b.dataset.seconds); jumped = true; out.href = watch(video.youtube, start);
    for (const x of view.querySelectorAll('[data-seconds]')) { x.setAttribute('aria-pressed', String(x === b)); x.classList.toggle('on', x === b); }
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
  view.innerHTML = head(v.title, '', 'videos', '수업영상', true)
    + '<div class="st-player"><iframe title="' + esc(v.title) + '" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>'
    + '<div class="row sp base st-sub"><span class="lab">' + esc(v.classes.join(' · ')) + '</span><a class="link-s" data-external target="_blank" rel="noopener noreferrer">YouTube에서 열기</a></div>'
    + '<section class="sec st-flush"><div class="sec-hd st-in"><span class="sec-t">문항 북마크</span><span class="lab">누르면 그 풀이로 가요</span></div><div data-chapters>'
    + (v.bookmarks.map(m => '<button type="button" class="li h44 st-row" data-seconds="' + m.seconds + '" aria-pressed="false"><b class="num st-wn">' + m.number + '번</b><span class="grow">' + esc(m.label) + '</span><span class="num">' + timeLabel(m.seconds) + '</span></button>').join('') || empty('북마크가 없는 영상이에요.')) + '</div></section>';
  player(view, v, alive);
}
