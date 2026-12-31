// 강사 PC · 오늘: 반별 최근 시험의 제출·미제출, 최근 시험 정답률, 가입 요청, 리커버리 출력, 다가오는 일정.
import {esc, classroom, session, academyEvents} from './school.js';
import {kstToday, daysUntil, ddayLabel, dateLabel} from './dday.js';
import * as D from './tc_exam_data.js';
import * as IN from './tc_exam_intake.js';
import * as SH from './tc_sheets.js';
import {counsel, dueToday, points} from './tc_counsel.js';
import * as WK from './tc_insight.js';

let timer = null;
export function leave() { clearInterval(timer); timer = null; SH.leave(); }

export async function render(view, page, ctx) {
  leave();
  await show(view, ctx);
  timer = setInterval(() => { if (!ctx.alive()) return leave(); if (!document.hidden) show(view, ctx).catch(() => {}); }, 30000);   // 제출·가입 요청은 30초마다 다시 센다
}

async function show(view, ctx) {
  const [base, jobs, health, events, requests, people, weak] = await Promise.all([
    D.loadBase(), classroom('print-jobs').catch(() => []), session().rpc('mm_station_status').then(r => r.data).catch(() => null),
    academyEvents(), D.followup('requests').catch(() => []), counsel('overview').then(r => r.students).catch(() => []),
    WK.insight('misses').then(WK.shape).catch(() => []),
  ]);
  const due = dueToday(people), latest = D.latestByClass(base.exams).slice(0, 12);
  const results = (await Promise.all(latest.map(x => D.loadResult(x, base).catch(() => null)))).filter(Boolean);
  if (!ctx.alive()) return;
  const day = D.today(), split = latest.some(x => !x.mine), todays = results.filter(r => r.day === day);
  const missing = results.reduce((n, r) => n + r.missing.length, 0), waiting = base.roster.requests || [];
  const seen = health?.seen && Date.parse(health.seen), online = !!seen && Date.now() - seen < 150000;
  const pendingAsk = requests.filter(r => !r.material).length;
  const L = base.intake.intakes.filter(j => ['passed', 'needs_check', 'uploading'].includes(j.status));
  IN.bind({sel: null, list: base.intake});

  const rowsOf = list => list.map(r => '<tr>' + (split ? '<td class="x-who">' + esc(r.teacher) + '</td>' : '') + '<th scope="row">' + esc(r.group) + '</th>'
    + '<td><a class="x-link" href="#exam/' + esc(r.id) + '">' + esc(r.title) + '</a>' + (r.day ? ' <span class="lab">' + esc(D.dayShort(r.day)) + '</span>' : '') + '</td>'
    + '<td>' + D.num(r.takers + (r.known ? ' / ' + (r.takers + r.missing.length) : '')) + '</td>'
    + '<td class="' + (r.missing.length ? 'is-bad' : 'lab') + '">' + (r.missing.length ? r.missing.map(p => esc(D.personText(p))).join(' · ') : r.known ? '모두 냄' : '–') + '</td>'
    + '<td>' + D.num(r.average ?? '–') + '</td></tr>').join('');
  const order = [...results].sort((a, b) => (b.day === day) - (a.day === day));
  const pick = order.find(r => r.takers) || null;   // 정답률을 그릴 시험: 오늘 시험 먼저, 없으면 가장 최근에 낸 학생이 있는 시험
  const bars = pick ? '<div class="vbars" style="grid-template-columns:repeat(' + pick.items.length + ',minmax(0,1fr))">'
      + pick.items.map(it => '<div' + (it.rate < 40 ? ' class="low"' : '') + '><span class="num n-10' + (it.rate < 40 ? ' is-bad' : '') + '">' + it.rate + '</span><i style="height:' + Math.round(it.rate * 1.2) + 'px"></i></div>').join('') + '</div>'
      + '<div class="vbars-x" style="grid-template-columns:repeat(' + pick.items.length + ',minmax(0,1fr))">' + pick.items.map(it => '<span>' + it.n + (pick.items.length > 12 ? '' : '번') + '</span>').join('') + '</div>' : '';
  const next = events.filter(e => e.day >= kstToday()).slice(0, 3);

  const W = WK.home(weak);
  const took = todays.reduce((n, r) => n + r.takers, 0), all = todays.reduce((n, r) => n + r.takers + r.missing.length, 0);
  view.innerHTML = '<div class="x"><div class="pc-title has-act"><h1>' + esc(D.todayLabel()) + '</h1><a class="tb ghost" href="#homework">추가 숙제 보내기</a></div><div id="sheets"></div>'
    + '<dl class="kpi-line"><div><dt>오늘 시험 제출</dt><dd>' + (todays.length ? took + '<small>/ ' + all + '</small>' : '–') + '</dd>' + (todays.length ? '' : '<a href="#exam">시험 보기</a>') + '</div>'
    + '<div><dt>아직 안 낸 학생</dt><dd class="' + (missing ? 'warn' : '') + '">' + missing + '<small>명</small></dd></div>'
    + '<div><dt>리커버리 출력 대기</dt><dd class="' + (jobs.length ? 'warn' : '') + '">' + jobs.length + '<small>명</small></dd>' + (jobs.length ? '<a href="#recovery">출력함</a>' : '') + '</div>'
    + '<div><dt>가입 요청</dt><dd class="' + (waiting.length ? 'warn' : '') + '">' + waiting.length + '<small>건</small></dd>' + (waiting.length ? '<a href="#students">학생 화면</a>' : '') + '</div></dl>'
    + W.top + '<div class="pc-body"><div class="pc-main"><div class="in-home" id="in-home">' + W.body + '</div>'
    + (L.length ? '<section><h2 class="h2">세션에서 온 시험 — 정답·배점 대조 뒤 반 배정</h2><div class="wrap"><table class="t roomy"><thead><tr><th scope="col">시험</th><th scope="col">문항</th><th scope="col">정답 대조</th><th scope="col">들어옴</th><th scope="col">상태</th></tr></thead><tbody>'
      + L.map(j => '<tr><th scope="row"><a class="x-link" href="#exam/intake/' + esc(j.id) + '">' + esc(j.title) + '</a><div class="lab">' + esc(j.kind) + '</div></th><td>' + D.num(j.items.length) + '</td><td>' + IN.answerCell(j)
        + '</td><td>' + D.num(D.when(j.createdAt)) + '</td><td>' + IN.statusCell(j) + '</td></tr>').join('') + '</tbody></table></div></section>' : '')
    + '<section><h2 class="h2">' + (todays.length ? '오늘 시험 제출' : '반별 최근 시험 제출') + '</h2>'
    + (results.length ? '<div class="wrap"><table class="t roomy"><thead><tr>' + (split ? '<th scope="col">강사</th>' : '') + '<th scope="col">반</th><th scope="col">시험</th><th scope="col">제출</th><th scope="col">아직 안 냄</th><th scope="col">평균</th></tr></thead><tbody>'
      + rowsOf(order) + '</tbody></table></div><p class="lab">반마다 가장 최근 시험 하나입니다. 마감이 없어 늦게 낸 학생도 순위에 들어갑니다.</p>'
      : '<p class="lab">등록한 시험이 없습니다. <a class="x-link" href="#exam">시험</a>에서 첫 시험을 올리세요.</p>') + '</section>'
    + (pick ? '<section><div class="sec-hd"><h2 class="h2">' + esc(pick.title) + ' · 문항별 정답률</h2><span class="lab">' + esc(pick.group) + ' · 낸 학생 ' + pick.takers + '명 · 평균 ' + pick.average + '</span></div>'
      + bars + '<p class="x-acts"><a class="tb ghost" href="#exam/' + esc(pick.id) + '">등수·틀린 학생·문항 자료</a></p></section>' : '')
    + '</div><div class="pc-side">'
    + (due.length ? '<section><h2 class="h2">오늘 상담 ' + due.length + '</h2>' + due.slice(0, 6).map(s => '<a class="li h34 cs-due" href="#counsel/' + esc(s.id) + '"><b class="grow">' + esc(s.name) + '</b><span class="lab">' + esc(points(s)[0]?.t || '') + '</span></a>').join('')
      + (due.length > 6 ? '<p class="x-acts"><a class="tb ghost" href="#counsel">상담</a></p>' : '') + '</section>' : '')
    + '<section><h2 class="h2">가입 요청 ' + waiting.length + '</h2>' + (waiting.length
      ? waiting.slice(0, 6).map(q => '<div class="li h34"><span class="grow">' + esc(q.name) + '</span><span class="num lab">' + esc(String(q.id).slice(0, 4) + ' ' + String(q.id).slice(4)) + '</span></div>').join('')
        + '<p class="x-acts"><a class="tb" href="#students">학생 화면에서 승인</a></p>'
      : '<p class="lab">기다리는 학생이 없습니다. 학생이 가입을 누르면 여기에 뜹니다.</p><p class="x-acts"><a class="tb ghost" href="#students">학생</a></p>') + '</section>'
    + '<section><div class="sec-hd"><h2 class="h2">리커버리 출력함</h2><span class="lab ' + (online ? 'is-ok' : 'is-warn') + '">' + (online ? '학원 PC 연결됨' : '학원 PC 대기 중') + '</span></div>'
    + '<p class="x-p">출력 대기 ' + D.num(jobs.length) + '명' + (pendingAsk ? ' · 학생 요청자료 ' + D.num(pendingAsk) + '건' : '') + '</p>'
    + jobs.slice(0, 5).map(j => '<div class="li h34"><span class="grow">' + esc(j.name) + '</span><span class="lab">' + D.num(D.nums(j.wrong)) + '번 → ' + j.wrong.length + '문항</span></div>').join('')
    + '<p class="x-acts"><a class="tb ghost" href="#recovery">출력함</a>' + (pendingAsk ? '<a class="tb ghost" href="#requests">요청자료</a>' : '') + '</p></section>'
    + '<section><h2 class="h2">다가오는 일정</h2>' + (next.length
      ? next.map(e => '<div class="li h34"><span class="num x-dd">' + esc(ddayLabel(daysUntil(e.day))) + '</span><span class="grow">' + esc(e.title) + (e.tentative ? ' <span class="lab">예정</span>' : '') + '</span><span class="lab">' + esc(dateLabel(e.day)) + '</span></div>').join('')
      : '<p class="lab">적어 둔 일정이 없습니다.</p>') + '<p class="x-acts"><a class="tb ghost" href="#schedule">일정</a></p></section>'
    + '</div></div></div>';
  view.querySelector('#in-home').onclick = e => { const b = e.target.closest('[data-do^="ingroup:"]'); if (b) { WK.setGroup(b.dataset.do.slice(8)); view.querySelector('#in-home').innerHTML = WK.home(weak).body; } };
  SH.mount(view.querySelector('#sheets'), ctx, {pending: pendingAsk}).catch(() => {});
}
