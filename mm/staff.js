// 강사 A안 라우터. 화면 몸체는 tc_*.js 모듈이 맡는다(각 모듈: export async function render(view, page, ctx)).
// ctx = {alive, lay, director}: alive() → 아직 이 화면인지, lay = 'pc' | 'tablet' | 'phone', director = 원장 여부.
// 모듈이 화면을 떠날 때 정리할 것(타이머·구독)이 있으면 export function leave() 를 둔다.
import {who} from './school.js';

const ROUTES = {
  // PC
  home: ['tc_today.js'], exam: ['tc_exam.js'], publish: ['tc_exam.js'], assets: ['tc_exam.js'],
  recovery: ['tc_recovery.js'], requests: ['tc_recovery.js'], report: ['tc_report.js'], videos: ['tc_videos.js'],
  students: ['tc_people.js'], counsel: ['tc_counsel.js'], schedule: ['tc_schedule.js'], team: ['tc_team.js'],
  // 휴대폰·태블릿 (home = 제출, rates = 정답률, study = 순공)
  rates: ['tc_phone.js'], study: ['tc_phone.js'],
};
const PHONE = {home: 'tc_phone.js', rates: 'tc_phone.js', study: 'tc_phone.js', students: 'tc_people.js', team: 'tc_team.js'};
let current = null;

export async function staffScreen(view, page, alive, lay) {
  const sec = page.split('/')[0];
  let file = lay === 'pc' ? ROUTES[sec]?.[0] : PHONE[sec];
  if (!file) {
    if (lay !== 'pc') { view.innerHTML = '<section class="sec first"><p>이 화면은 PC에서 열어 주세요.</p><a class="btn ol md" href="#home">제출 보기</a></section>'; return; }
    location.replace('#home'); return;
  }
  const mod = await import('./' + file);
  current = mod;
  await mod.render(view, page, {alive, lay, director: who().me?.role === 'director'});
}
export function leaveStaff() { try { current?.leave?.(); } catch {} current = null; }
