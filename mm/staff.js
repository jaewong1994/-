// 강사 A안 라우터. 화면 몸체는 tc_*.js 모듈이 맡는다(각 모듈: export async function render(view, page, ctx)).
// ctx = {alive, lay, director}: alive() → 아직 이 화면인지, lay = 'pc'(태블릿도 같은 화면) | 'phone', director = 원장 여부.
// 모듈이 화면을 떠날 때 정리할 것(타이머·구독)이 있으면 export function leave() 를 둔다.
import {who} from './school.js';

const ROUTES = {
  // PC
  home: ['tc_today.js'], exam: ['tc_exam.js'], publish: ['tc_exam.js'], assets: ['tc_exam.js'],
  recovery: ['tc_recovery.js'], requests: ['tc_recovery.js'], homework: ['tc_homework.js'], report: ['tc_report.js'], videos: ['tc_videos.js'],
  students: ['tc_people.js'], see: ['tc_see.js'], counsel: ['tc_counsel.js'], schedule: ['tc_schedule.js'], team: ['tc_team.js'],
};
const PHONE = {home: 'tc_phone.js', rates: 'tc_phone.js', study: 'tc_phone.js', more: 'tc_phone.js', students: 'tc_people.js', see: 'tc_see.js', counsel: 'tc_counsel.js', requests: 'tc_recovery.js', homework: 'tc_homework.js', schedule: 'tc_schedule.js', team: 'tc_team.js'};
// 다른 크기에서 열던 주소를 맞는 화면으로 돌린다
const TO_PHONE = {exam: 'rates', assets: 'rates', recovery: 'requests'}, TO_PC = {rates: 'exam', more: 'home', study: 'counsel'};
let current = null;
const loaded = new Set();

export async function staffScreen(view, page, alive, lay) {
  const sec = page.split('/')[0];
  let file = lay === 'pc' ? ROUTES[sec]?.[0] : PHONE[sec];
  if (!file) {
    const id = page.split('/')[1], to = (lay === 'pc' ? TO_PC : TO_PHONE)[sec];
    if (to) { location.replace('#' + to + (/^(exam|rates)$/.test(to) && /^[0-9a-f-]{36}$/.test(id || '') ? '/' + id : '')); return; }
    if (lay !== 'pc') { view.innerHTML = '<section class="sec first"><p>PC나 태블릿에서 열어 주세요.</p><a class="btn ol md" href="#home">오늘</a></section>'; return; }
    location.replace('#home'); return;
  }
  const mod = await import('./' + file);
  current = mod; loaded.add(mod);
  await mod.render(view, page, {alive, lay, director: who().me?.role === 'director'});
}
export function leaveStaff() { try { current?.leave?.(); } catch {} current = null; }
// 로그아웃할 때: 화면 모듈이 들고 있던 학생 정보와 쓰던 글을 비운다
export function forgetStaff() { for (const m of loaded) try { m.forget?.(); } catch {} }
