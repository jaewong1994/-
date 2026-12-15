// 디데이: 날짜는 모두 서울 날짜(YYYY-MM-DD)로 센다. 학원 일정은 DB(mm_events), 학생 개인 일정은 이 기기에만 둔다.
const KEY = 'mm.myEvents';
const DAY = 86400000;

export function kstToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
}
const utc = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const daysUntil = (day, today = kstToday()) => Math.round((utc(day) - utc(today)) / DAY);
export const ddayLabel = n => n > 0 ? 'D-' + n : n === 0 ? 'D-DAY' : 'D+' + -n;
export function dateLabel(day) {
  const d = new Date(utc(day));
  return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 (' + '일월화수목금토'[d.getUTCDay()] + ')';
}

// 개인 일정: [{id, title, day}] — 서버로 보내지 않는다.
export function myEvents() {
  try { return (JSON.parse(localStorage.getItem(KEY) || '[]')).filter(e => e && e.title && /^\d{4}-\d{2}-\d{2}$/.test(e.day)); } catch { return []; }
}
export function addMyEvent(title, day) {
  title = String(title || '').trim().slice(0, 40);
  if (!title) throw Error('일정 이름을 적어 주세요.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '') || Number.isNaN(utc(day))) throw Error('날짜를 확인하세요.');
  const list = myEvents();
  if (list.length >= 20) throw Error('개인 일정은 20개까지 둘 수 있습니다.');
  list.push({id: 'me-' + Date.now().toString(36), title, day});
  localStorage.setItem(KEY, JSON.stringify(list));
}
export function removeMyEvent(id) {
  localStorage.setItem(KEY, JSON.stringify(myEvents().filter(e => e.id !== id)));
}

// 학원 일정 + 개인 일정을 날짜순으로 합친다. 지난 일정은 하루까지만 남긴다.
export function merged(academy = [], today = kstToday()) {
  const rows = academy.map(e => ({...e, dday: daysUntil(e.day, today), mine: false}))
    .concat(myEvents().map(e => ({...e, kind: 'mine', tentative: false, dday: daysUntil(e.day, today), mine: true})));
  return rows.filter(e => e.dday >= -1).sort((a, b) => a.day.localeCompare(b.day) || a.title.localeCompare(b.title));
}
// 첫 줄에 크게 보일 일정: 수능이 있으면 수능, 없으면 가장 가까운 일정.
export const headline = rows => rows.find(e => e.kind === 'suneung' && e.dday >= 0) || rows.find(e => e.dday >= 0) || null;
// 수능까지 한 해 진행선(0~1): 수능 364일 전을 출발점으로 본다.
export const yearProgress = dday => Math.max(0, Math.min(1, 1 - dday / 364));
