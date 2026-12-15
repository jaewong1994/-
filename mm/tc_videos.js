// 강사 PC · 수업영상 관리(위 막대에는 없고 시험 화면의 '수업영상'으로 들어온다): 목록 · 등록 · 보기 · 수정.
// 서버: mm_class_videos(operation, entry) — list · save. 북마크 해석은 예전 video-marks.js와 같은 규칙이다.
import {esc, go, say, session} from './school.js';

/* ───────── 북마크 해석 ───────── */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
export function youtubeId(raw) {
  const text = String(raw || '').trim();
  let u;
  try { u = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text); } catch { return null; }
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase(), parts = u.pathname.split('/').filter(Boolean);
  let id;
  if (host === 'youtu.be' && parts.length === 1) id = parts[0];
  else if (['www.youtube.com', 'youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(host)) {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else if (parts.length === 2 && ['embed', 'shorts', 'live'].includes(parts[0])) id = parts[1];
  }
  return id && VIDEO_ID.test(id) ? id : null;
}
export function timeLabel(seconds) {
  const n = Math.floor(seconds), s = String(n % 60).padStart(2, '0'), m = Math.floor(n / 60) % 60;
  return n >= 3600 ? Math.floor(n / 3600) + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s;
}
function toSeconds(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.floor(v) : NaN;
  const s = String(v ?? '').trim();
  if (/^\d+([.,]\d{1,3})?s?$/.test(s)) return Math.floor(Number(s.replace(',', '.').replace(/s$/, '')));
  if (!/^(?:\d{1,2}:[0-5]\d:[0-5]\d|\d{1,4}:[0-5]\d)(?:[.,]\d{1,3})?$/.test(s)) return NaN;
  return s.split(/[.,]/)[0].split(':').reduce((t, n) => t * 60 + Number(n), 0);
}
function checked(n, t, label, row) {
  const m = String(n ?? '').trim().match(/^(?:문제\s*|문항\s*|Q\s*)?(\d{1,4})(?:\s*번)?$/i);
  const number = m && Number(m[1]), seconds = toSeconds(t), title = String(label ?? '').trim();
  if (!number || !Number.isInteger(seconds) || seconds < 0 || seconds >= 86400 || title.length > 100) throw Error(row + '번째 항목의 문항 번호·시각·설명을 확인하세요.');
  return {number, seconds, label: title};
}
function fromObject(o, i) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw Error(i + '번째 항목은 문항과 시각이 있는 객체여야 합니다.');
  return checked(o.number ?? o.problem_number ?? o.question_number ?? o.problem ?? o.question ?? o['문항번호'] ?? o['문제번호'] ?? o['문항'] ?? o['문제'],
    o.seconds ?? o.start_seconds ?? o.startSeconds ?? o.timestamp ?? o.start_time ?? o.start ?? o.time ?? o['시각'] ?? o['시작시간'],
    o.label ?? o.title ?? o['설명'] ?? '', i);
}
function fromLine(raw, row) {
  const text = raw.trim().replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+(?=\D*\d+\s*번))/, '').replace(/[*_\x60]/g, '');
  if (!text || /^[|\s:-]+$/.test(text) || (!/\d/.test(text) && /^(?:[|#\s]*(?:문항|문제|번호|시각|시간|북마크|question|timestamp|time))/i.test(text))) return null;
  const time = text.match(/(?<![\d:])(?:\d{1,2}:[0-5]\d:[0-5]\d|\d{1,4}:[0-5]\d)(?:[.,]\d{1,3})?(?![\d:])/);
  if (!time) throw Error(row + '행에 시작 시각이 없습니다. 예: 7번 12:34');
  const other = text.slice(0, time.index) + ' ' + text.slice(time.index + time[0].length);
  const num = other.match(/(?:문제\s*|문항\s*|Q\s*)(\d{1,4})(?:\s*번)?|(?<!\d)(\d{1,4})\s*번/i) || other.match(/^[\s|,;:[(-]*(\d{1,4})(?=\s|[|,;:.)\]-]|$)/);
  if (!num) throw Error(row + '행에 문항 번호가 없습니다.');
  const label = (other.slice(0, num.index) + ' ' + other.slice(num.index + num[0].length)).replace(/^[\s|,;:·–—()[\]-]+|[\s|,;:·–—()[\]-]+$/g, '');
  return checked(num[1] || num[2], time[0], label, row);
}
export function parseMarks(value) {
  const raw = String(value ?? '').replace(/^﻿/, '').trim();
  if (!raw) return [];
  if (raw.length > 262144) throw Error('분석 결과는 256KB까지 넣을 수 있습니다.');
  const fenced = raw.match(/\x60{3}(?:json|text|markdown)?\s*\n([\s\S]*?)\n?\x60{3}/i);
  const text = (fenced ? fenced[1] : raw).trim();
  let rows, structured = false;
  if (text.startsWith('{') || text.startsWith('[') && !/^\[\d+:\d+/.test(text)) {
    structured = true; let obj; try { obj = JSON.parse(text); } catch { throw Error('JSON 형식을 확인하세요.'); }
    const list = Array.isArray(obj) ? obj : obj.bookmarks ?? obj.chapters ?? obj.markers ?? obj.questions;
    if (!Array.isArray(list)) throw Error('JSON에 bookmarks 목록이 필요합니다.');
    rows = list.map((item, i) => fromObject(item, i + 1));
  } else rows = text.split(/\r?\n/).map((line, i) => fromLine(line, i + 1)).filter(Boolean);
  if (rows.length > 300) throw Error('북마크는 300개까지입니다.');
  if (!rows.length && !structured) throw Error('문항 번호와 시각을 찾지 못했습니다. 예: 7번 12:34');
  const seen = new Set();
  for (const r of rows) { const key = r.number + '/' + r.seconds; if (seen.has(key)) throw Error(r.number + '번 ' + timeLabel(r.seconds) + ' 북마크가 두 번 있습니다.'); seen.add(key); }
  return rows.sort((a, b) => a.seconds - b.seconds || a.number - b.number);
}
const analysisPrompt = '이 수학 수업 영상에서 실제 문제 풀이를 시작하는 시점을 찾아 주세요. 화면이나 음성으로 확인한 문항 번호만 기록하세요. 번호가 불확실한 부분은 생략하고, 같은 문제를 다시 시작하면 별도 시각으로 기록하세요. 영상 맨 처음부터의 경과 시간을 정수 초로 변환하세요. 결과는 {"bookmarks":[{"number":7,"seconds":754,"label":"풀이 시작"}]} 형식의 JSON만 출력하세요. 이 예시의 값은 실제 영상에서 확인한 값으로 바꿔 주세요.';

/* ───────── 서버·플레이어 ───────── */
const watch = (id, t = 0) => 'https://www.youtube.com/watch?v=' + id + (t ? '&t=' + t + 's' : '');
const embed = (id, t = 0) => 'https://www.youtube-nocookie.com/embed/' + id + '?playsinline=1&enablejsapi=1&origin=' + encodeURIComponent(location.origin) + (t ? '&start=' + t : '');
const groupKey = g => g.staff + '/' + g.name;
const dateLabel = stamp => new Intl.DateTimeFormat('ko-KR', {month: 'long', day: 'numeric', timeZone: 'Asia/Seoul'}).format(new Date(stamp));
async function call(operation, entry = {}) {
  const {data, error} = await session().rpc('mm_class_videos', {operation, entry});
  if (error) throw Error(error.code === 'PGRST202' ? '수업영상은 서버 준비 뒤 열립니다. 잠시 뒤 다시 열어 주세요.' : error.message);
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
function player(view, video, ctx) {
  const iframe = view.querySelector('iframe'), link = view.querySelector('[data-external]');
  iframe.src = embed(video.youtube); link.href = watch(video.youtube);
  let p, ready = false, start = 0, jumped = false;
  openApi().then(api => {
    if (!ctx.alive() || !iframe.isConnected) return;
    p = new api.Player(iframe, {events: {onReady() { ready = true; if (jumped && ctx.alive()) { p.seekTo(start, true); p.playVideo(); } }, onError() { ready = false; }}});
  }).catch(() => {});
  view.querySelector('[data-chapters]').onclick = e => {
    const b = e.target.closest('[data-seconds]'); if (!b) return;
    start = Number(b.dataset.seconds); jumped = true; link.href = watch(video.youtube, start);
    for (const x of view.querySelectorAll('[data-seconds]')) x.setAttribute('aria-pressed', String(x === b));
    if (ready && p) { p.seekTo(start, true); p.playVideo(); } else iframe.src = embed(video.youtube, start) + '&autoplay=1';
  };
}

/* ───────── 화면 ───────── */
export async function render(view, page, ctx) {
  const data = await call('list');
  if (!ctx.alive()) return;
  const [, id, mode] = page.split('/');
  if (!id) return list(view, data);
  if (id === 'new') return editor(view, data, null, ctx);
  const v = data.videos.find(x => x.id === id);
  if (!v) { view.innerHTML = '<div class="x"><a class="back" href="#videos">‹ 수업영상</a><p class="x-p">이 영상을 열 수 없습니다. 목록에서 다시 고르세요.</p></div>'; return; }
  return mode === 'edit' ? editor(view, data, v, ctx) : detail(view, v, ctx);
}
const classNames = v => [...new Set((v.classes || []).map(c => c.name))];
function list(view, data) {
  const V = data.videos, split = new Set(V.flatMap(v => (v.classes || []).map(c => c.staff))).size > 1;
  view.innerHTML = '<div class="x"><a class="back" href="#exam">‹ 시험</a><div class="pc-title"><h1>수업영상</h1><span class="sum">올린 영상 ' + V.length + ' · 비공개 ' + V.filter(v => !v.published).length + '</span>'
    + '<span class="x-acts x-right"><a class="tb" href="#videos/new">영상 등록</a></span></div><div class="x-body">'
    + (V.length ? '<div class="wrap"><table class="t roomy"><thead><tr><th scope="col">수업</th><th scope="col">반</th><th scope="col">날짜</th><th scope="col">문항 북마크</th><th scope="col">상태</th><th scope="col"></th></tr></thead><tbody>'
      + V.map(v => '<tr><th scope="row"><a class="x-link" href="#videos/' + esc(v.id) + '">' + esc(v.title) + '</a></th><td>' + (esc((split ? (v.classes || []).map(c => c.name + ' · ' + c.teacher) : classNames(v)).join(', ')) || '<span class="lab">반 없음</span>')
        + '</td><td>' + esc(dateLabel(v.date)) + '</td><td class="num">' + v.bookmarks.length + '</td><td>' + (v.published ? '공개' : '<span class="is-warn">비공개</span>')
        + '</td><td><a class="x-link" href="#videos/' + esc(v.id) + '/edit">수정</a></td></tr>').join('') + '</tbody></table></div>'
      : '<p class="lab">올린 영상이 없습니다. ‘영상 등록’에서 유튜브 링크와 반을 넣으세요.</p>')
    + '<p class="lab">학생은 공개한 영상 가운데 자기 반 것만 봅니다.</p></div></div>';
}
function detail(view, v, ctx) {
  view.innerHTML = '<div class="x"><a class="back" href="#videos">‹ 수업영상</a><div class="pc-title"><h1>' + esc(v.title) + '</h1><span class="sum">' + (esc(classNames(v).join(' · ')) || '반 없음') + ' · ' + esc(dateLabel(v.date)) + ' · ' + (v.published ? '공개' : '<b class="is-warn">비공개</b>') + '</span>'
    + '<span class="x-acts x-right"><a class="tb ghost" href="#videos/' + esc(v.id) + '/edit">영상 수정</a><a class="tb ghost" data-external target="_blank" rel="noopener noreferrer">YouTube에서 열기</a></span></div>'
    + '<div class="pc-body"><div class="pc-main"><div class="x-player"><iframe title="' + esc(v.title) + '" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div></div>'
    + '<div class="pc-side"><section><h2 class="h2">문항 북마크 ' + v.bookmarks.length + '</h2><div data-chapters class="x-marks">'
    + (v.bookmarks.map(m => '<button type="button" class="li h36" data-seconds="' + m.seconds + '" aria-pressed="false"><b class="num">' + m.number + '번</b><span class="grow">' + esc(m.label) + '</span><time class="num lab">' + timeLabel(m.seconds) + '</time></button>').join('')
      || '<p class="lab">북마크가 없습니다. ‘영상 수정’에서 문항 시각을 넣으세요.</p>') + '</div></section></div></div></div>';
  player(view, v, ctx);
}
function editor(view, data, v, ctx) {
  const isNew = !v, id = v?.id || crypto.randomUUID(), existing = new Set((v?.classes || []).map(groupKey));
  const choices = [...new Map([...data.choices, ...(v?.classes || [])].map(g => [groupKey(g), g])).values()];
  const dup = new Set(choices.filter((g, i) => choices.some((c, j) => j !== i && c.name === g.name)).map(g => g.name));
  view.innerHTML = '<div class="x"><a class="back" href="' + (v ? '#videos/' + id : '#videos') + '">‹ ' + (v ? '영상' : '수업영상') + '</a><div class="pc-title"><h1>' + (v ? '영상 수정' : '영상 등록') + '</h1></div>'
    + '<div class="pc-body"><form class="form pc-list x-vform">'
    + '<label>유튜브 링크<input required type="text" inputmode="url" autocomplete="off" name="url" placeholder="https://youtu.be/…" value="' + esc(v ? watch(v.youtube) : '') + '"></label>'
    + '<label>수업 제목<input name="title" maxlength="120" placeholder="비워 두면 날짜와 반 이름으로 등록" value="' + esc(v?.title || '') + '"></label>'
    + '<div><div class="lab">수강반</div>' + (choices.map((g, i) => '<label class="chk-row"><input type="checkbox" data-group="' + i + '"' + (existing.has(groupKey(g)) ? ' checked' : '') + '> ' + esc(g.name) + (dup.has(g.name) ? ' · ' + esc(g.teacher) : '') + '</label>').join('')
      || '<p class="lab">맡은 반이 없습니다. <a class="x-link" href="#students">학생</a> 화면에서 명단에 반을 넣으세요.</p>') + '</div>'
    + '<label class="chk-row x-pub"><input type="checkbox" name="published"' + ((v ? v.published : choices.length > 0) ? ' checked' : '') + '> 고른 반에 공개</label>'
    + '<p role="alert" class="is-bad" data-error></p><button type="submit" class="tb h42 full">' + (isNew ? '영상 등록' : '바꾼 내용 저장') + '</button></form>'
    + '<div class="pc-detail form"><h2 class="h2">문항 북마크</h2><div class="x-acts"><button type="button" class="tb ghost" data-copy>Gemini 요청문 복사</button><label class="tb ghost x-up">분석 파일 열기<input type="file" accept=".json,.txt,.md,application/json,text/plain" data-file hidden></label></div>'
    + '<label>분석 결과<textarea name="analysis" rows="8" placeholder="7번 12:34&#10;8번 21:08&#10;또는 Gemini 분석 JSON 붙여넣기"></textarea></label>'
    + '<div data-preview class="x-preview" aria-live="polite"></div><p class="lab">한 줄에 문항 번호와 시각을 적거나, 영상 분석 JSON을 그대로 붙여 넣습니다. 300개까지.</p></div></div></div>';
  const f = view.querySelector('form'), analysis = view.querySelector('[name=analysis]'), preview = view.querySelector('[data-preview]'), err = view.querySelector('[data-error]'), save = f.querySelector('[type=submit]'), file = view.querySelector('[data-file]');
  let busy = false;
  if (v?.bookmarks.length) analysis.value = JSON.stringify({bookmarks: v.bookmarks}, null, 2);
  function review() {
    try {
      const marks = parseMarks(analysis.value);
      preview.innerHTML = marks.map(m => '<span class="li h30"><b class="num">' + esc(m.number) + '번</b>&nbsp;<time class="num">' + timeLabel(m.seconds) + '</time>' + (m.label ? '&nbsp;· ' + esc(m.label) : '') + '</span>').join('');
      err.textContent = ''; save.disabled = busy; return marks;
    } catch (e) { preview.replaceChildren(); err.textContent = e.message; save.disabled = true; return null; }
  }
  analysis.oninput = review; review();
  view.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(analysisPrompt); say('Gemini 요청문을 복사했습니다.'); } catch { window.prompt('Gemini에 넣을 요청문입니다. 복사해 쓰세요.', analysisPrompt); } };
  file.onchange = async () => {
    const x = file.files[0]; if (!x) return;
    try {
      if (x.size > 262144) throw Error('분석 파일은 256KB까지 열 수 있습니다.');
      const text = await x.text(); if (!ctx.alive()) return;
      parseMarks(text); analysis.value = text; review();
    } catch (e) { err.textContent = e.message; } finally { file.value = ''; }
  };
  f.onsubmit = async e => {
    e.preventDefault(); if (busy) return;
    const bookmarks = review(); if (!bookmarks) return;
    const youtube = youtubeId(f.elements.url.value);
    if (!youtube) { err.textContent = '유튜브 영상 링크를 확인하세요. 예: https://youtu.be/영상주소'; f.elements.url.focus(); return; }
    const classes = [...f.querySelectorAll('[data-group]:checked')].map(el => choices[Number(el.dataset.group)]);
    if (f.elements.published.checked && !classes.length) { err.textContent = '공개할 반을 고르거나 공개를 끄세요.'; return; }
    const title = f.elements.title.value.trim() || [dateLabel(Date.now()), classes[0]?.name, '수업'].filter(Boolean).join(' ');
    busy = true; save.disabled = true;
    try {
      await call('save', {id, revision: v?.revision || 0, title, youtube, bookmarks, classes: classes.map(({staff, name}) => ({staff, name})), published: f.elements.published.checked});
      if (ctx.alive()) { say('수업영상을 저장했습니다.'); go('videos/' + id); }
    } catch (e2) { err.textContent = e2.message; } finally { busy = false; save.disabled = false; }
  };
}
