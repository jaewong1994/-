// 강사 시험 화면 공용: 표기, 서버 호출, 결과 계산, 자료 올리기. tc_today·tc_exam·tc_recovery·tc_report·tc_phone이 같이 쓴다.
// 강사용 서버 응답에는 등수·정답률이 없다(mm_followup report = 학생별 점수·틀린 번호). 학생 화면과 같은 식으로 여기서 센다:
//   등수 = 1 + (나보다 점수 높은 사람 수), 정답률 = round(100 × 맞힌 학생 / 낸 학생).
import {api, classroom, rpc, session, fileLink, esc, who} from './school.js';

export const CIRCLE = '①②③④⑤';
const KST = 'Asia/Seoul';
export const ymd = d => new Intl.DateTimeFormat('en-CA', {timeZone: KST}).format(d);
export const hm = d => new Intl.DateTimeFormat('ko-KR', {timeZone: KST, hour: '2-digit', minute: '2-digit', hour12: false}).format(d);
export const today = () => ymd(new Date());
export function todayLabel() {
  const [, m, d] = today().split('-').map(Number);
  const wd = new Intl.DateTimeFormat('ko-KR', {timeZone: KST, weekday: 'long'}).format(new Date());
  return m + '월 ' + d + '일 ' + wd;
}
export function when(iso) {
  if (!iso) return '';
  const d = new Date(iso), yest = ymd(new Date(Date.now() - 864e5));
  if (ymd(d) === today()) return hm(d);
  if (ymd(d) === yest) return '어제 ' + hm(d);
  const [, m, dd] = ymd(d).split('-');
  return Number(m) + '월 ' + Number(dd) + '일';
}
export function dayShort(day) {   // 'YYYY-MM-DD' → 오늘 · 어제 · 12/13
  if (!day) return '';
  if (day === today()) return '오늘';
  if (day === ymd(new Date(Date.now() - 864e5))) return '어제';
  const [, m, d] = day.split('-');
  return Number(m) + '/' + Number(d);
}
export function weekStart() {   // 이번 주 월요일 0시(서울)
  const [y, m, d] = today().split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return Date.UTC(y, m - 1, d - (wd + 6) % 7) - 9 * 36e5;
}
export const answerText = (format, v) => (format === 'choice' && /^[1-5]$/.test(String(v)) ? CIRCLE[Number(v) - 1] : String(v ?? ''));
export const num = v => '<span class="num">' + esc(v) + '</span>';
export const nums = list => list.join('·');
export const person = s => esc(s.name) + (s.nickname ? '<small class="x-nick">' + esc(s.nickname) + '</small>' : '');
export const personText = s => s.name + (s.nickname ? '(' + s.nickname + ')' : '');

/* ───────── 서버 ───────── */
export const followup = (op, data = {}) => rpc('mm_followup', op, data);
export const notebook = (op, data = {}) => rpc('mm_notebook', op, data);
export const intakeStaff = (op, data = {}) => rpc('mm_intake_staff', op, data);
export async function intakeEdge(body) {
  const {data, error} = await session().functions.invoke('mm-intake', {body});
  if (error) {
    let m = '시험 배정 서버에 연결하지 못했습니다. 잠시 뒤 다시 눌러 주세요.';
    try { m = (await error.context.json()).error || m; } catch {}
    throw Error(m);
  }
  return data;
}
export async function myId() { return who().me?.id || (await session().auth.getUser()).data.user?.id; }
export async function openFile(path) {   // 팝업 차단을 피하려고 창을 먼저 연다
  const w = window.open('', '_blank');
  try { const u = await fileLink(path); if (w) w.location = u; else location.href = u; } catch (e) { w?.close(); throw e; }
}

// 빠른정답 한 장을 새 창에 연다. rows: [{n, format, answer}]
export async function openAnswers(title, rows) {
  const w = window.open('', '_blank');
  try { const m = await import('./st_papers.js'), bytes = await m.answerPDF(title, rows); if (w) w.location = URL.createObjectURL(new Blob([bytes], {type: 'application/pdf'})); else m.saveBlob(bytes, title + ' 빠른정답.pdf'); } catch (e) { w?.close(); throw e; }
}

// 시험 목록 + 반 + 세션 접수 + 명단. 세션 접수 함수가 아직 없으면 intake.off에 이유를 둔다.
export async function loadBase({roster = true} = {}) {
  const [exams, groups, intake, people] = await Promise.all([
    classroom('staff-exams'), followup('groups'),
    intakeStaff('list').catch(e => ({intakes: [], groups: [], off: e.message})),
    roster ? api('roster').catch(() => ({students: [], requests: [], off: true})) : null,
  ]);
  const me = await myId(), teacher = new Map(groups.map(g => [g.staff, g.teacher])), meta = new Map();
  for (const j of intake.intakes) {
    for (const e of j.exams || []) { meta.set(e.exam, {stamp: e.stamp, kind: j.kind, intake: j.id, total: j.total, students: Number(e.students), staff: e.staff}); if (e.staffName) teacher.set(e.staff, e.staffName); }
  }
  for (const x of exams) {
    const m = meta.get(x.id) || {};
    x.mine = x.owner === me; x.kind = m.kind || ''; x.intake = m.intake || null; x.total = m.total || null;
    x.teacher = x.mine ? (who().me?.name || '나') : (teacher.get(x.owner) || '강사');
    x.day = m.stamp ? ymd(new Date(m.stamp)) : titleDay(x.title);
  }
  return {exams, groups, intake, roster: people, me};
}
// 서버의 staff-exams에는 등록 날짜가 없다. 자동 제목(2026.12.15 반 일일테스트)의 날짜를 읽는다.
function titleDay(title) {
  const m = /(20\d{2})[.\-/]\s?(\d{1,2})[.\-/]\s?(\d{1,2})/.exec(title || '');
  return m ? m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0') : '';
}
// 반마다 가장 최근 시험 하나(staff-exams는 최근순).
export function latestByClass(exams) {
  const seen = new Map();
  for (const x of exams) { const k = x.owner + '|' + x.group; if (!seen.has(k)) seen.set(k, x); }
  return [...seen.values()];
}

/* ───────── 결과 계산 ───────── */
export async function loadResult(exam, base) {
  const id = typeof exam === 'string' ? exam : exam.id;
  const [report, assets] = await Promise.all([followup('report', {exam: id}), notebook('assets', {exam: id}).catch(() => null)]);
  const row = base?.exams.find(x => x.id === id);
  return grade(id, report, assets, base?.roster, row);
}
export function grade(id, report, assets, roster, row) {
  const S = report.students.map(s => ({...s, wrong: [...s.wrong].sort((a, b) => a - b)}));
  for (const s of S) s.rank = 1 + S.filter(o => o.score > s.score).length;
  for (const s of S) s.tie = S.filter(o => o.rank === s.rank).length > 1;
  S.sort((a, b) => a.rank - b.rank || String(a.nickname || '').localeCompare(String(b.nickname || ''), 'ko') || a.name.localeCompare(b.name, 'ko'));
  const takers = S.length, count = assets?.items.length || row?.count || Math.max(0, ...S.flatMap(s => s.wrong));
  const items = Array.from({length: count}, (_, i) => {
    const n = i + 1, a = assets?.items[i] || {}, who = S.filter(s => s.wrong.includes(n));
    return {n, format: a.format || '', answer: a.answer ?? '', kind: a.kind || '', hand: a.hand || null, recovery: a.recovery || null,
      wrong: who, rate: takers ? Math.round(100 * (takers - who.length) / takers) : null};
  });
  const sum = S.reduce((t, s) => t + s.score, 0), top = Math.max(100, ...S.map(s => s.score));
  const bins = Array(10).fill(0);
  for (const s of S) bins[Math.min(9, Math.floor(s.score / (top / 10)))]++;
  // 안 낸 학생: 그 반 재원 명단에서 낸 학생(이름+닉네임)을 뺀다.
  const left = new Map();
  for (const s of S) { const k = s.name + '\u0001' + (s.nickname || ''); left.set(k, (left.get(k) || 0) + 1); }
  const missing = [];
  for (const p of roster?.students || []) {
    if (!p.groups.includes(report.group)) continue;
    const k = p.name + '\u0001' + (p.nickname || '');
    if (left.get(k)) left.set(k, left.get(k) - 1); else missing.push(p);
  }
  return {id, title: report.title, group: report.group, students: S, takers, items, missing, bins, top,
    average: takers ? Math.round(sum / takers) : null, mine: assets ? assets.mine : !!row?.mine, owner: assets?.owner || row?.owner,
    hasAssets: !!assets, known: !!roster && !roster.off, day: row?.day || '', teacher: row?.teacher || '', kind: row?.kind || ''};
}
export const rankText = (s, takers) => (s.tie ? '공동 ' : '') + s.rank + ' / ' + takers;

/* ───────── 문항 자료(손풀이·리커버리) ───────── */
export const KIND = {hand: '손풀이', recovery: '리커버리'};
const MAX = 20 * 1024 * 1024;
const tag = () => [...crypto.getRandomValues(new Uint8Array(6))].map(x => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
// 저장소는 덮어쓰기가 막혀 있다. 리커버리 첫 PDF는 기본 이름 r{n}.pdf(리커버리 숙제·출력 PC가 읽는 이름),
// 그 밖(손풀이 전부, 바꾸는 리커버리)은 새 이름으로 올리고 mm_notebook attach로 잇는다. attach한 파일은 뺄 수 있다.
export async function uploadAsset(examId, item, kind, file) {
  const ext = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg' : '';
  if (!ext || (kind === 'recovery' && ext !== 'pdf')) throw Error(kind === 'recovery' ? '리커버리는 PDF만 올릴 수 있습니다.' : '손풀이는 PDF·PNG·JPG만 올릴 수 있습니다.');
  if (file.size > MAX) throw Error('20MB보다 큰 파일은 올릴 수 없습니다. 용량을 줄여 다시 올리세요.');
  const base = (kind === 'hand' ? 'h' : 'r') + item.n, plain = kind === 'recovery' && !item.recovery;
  const name = plain ? base + '.pdf' : base + '-' + tag() + '.' + ext, path = (await myId()) + '/' + examId + '/' + name;
  const up = await session().storage.from('mm-workbooks').upload(path, file, {contentType: file.type, upsert: false});
  if (up.error) throw Error('파일을 올리지 못했습니다. 연결을 확인하고 다시 올리세요.');
  if (!plain) await notebook('attach', {exam: examId, n: item.n, kind, path});
  return path;
}
export const detachable = path => !!path && !/\/[hr]\d+\.pdf$/.test(path);
export const detachAsset = (examId, n, kind) => notebook('detach', {exam: examId, n, kind});
// 태블릿을 세워 두 단이 위아래로 놓였을 때: 고른 것이 화면 밖이면 그 자리로 옮긴다
export function reveal(el) { if (el && el.getBoundingClientRect().top > innerHeight - 160) el.scrollIntoView({block: 'start'}); }
