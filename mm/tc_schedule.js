// 강사 A안 · 일정(#schedule): 학원 일정·디데이. 원장은 전체·반별, 강사는 맡은 반 일정을 적는다(mm_events list·save·delete).
// 학생은 자기 반 일정과 전체 대상 일정만 본다. 남이 적은 일정은 고치기 단추가 없다(editable).
import {esc, say, events, form, rpc} from './school.js';
import {kstToday, ddayLabel, dateLabel} from './dday.js';

const KIND = {suneung: '수능', mock: '모평', school: '학교', academy: '학원', etc: '기타'};
const uniq = a => [...new Set(a)].sort((x, y) => x.localeCompare(y, 'ko'));
const tb = (label, action, cls = '') => '<button type="button" class="tb ' + cls + '" data-do="' + esc(action) + '">' + esc(label) + '</button>';

export async function render(view, page, ctx) {
  const {alive, lay, director} = ctx;
  const S = {rows: [], classes: [], tab: 'all', edit: null, confirm: null};
  async function load() {
    const [rows, gr] = await Promise.all([rpc('mm_events', 'list'), rpc('mm_followup', 'groups').catch(() => [])]);
    S.rows = rows || []; S.classes = uniq((gr || []).map(g => g.name));
  }
  await load(); if (!alive()) return;

  // 강사에게는 전체 대상 일정과 맡은 반 일정만 보인다.
  const mine = e => director || !e.groups.length || e.groups.some(g => S.classes.includes(g));
  const shown = () => S.rows.filter(mine).filter(e => S.tab === 'all' ? true : S.tab === 'every' ? !e.groups.length : e.groups.includes(S.tab.slice(2)));
  const target = e => e.groups.length ? e.groups.map(esc).join(' · ') : '전체';

  view.innerHTML = '<div class="p2 ' + (lay === 'pc' ? 'lay-pc' : 'lay-phone') + '"><div class="p2-head"><h1>일정</h1><span class="sum" id="p2-sum"></span></div>'
    + '<div class="p2-cols"><div class="p2-left"><section class="p2-sec"><div class="p2-bar"><nav class="tabs p2-tabs" id="p2-tabs"></nav></div><div id="p2-list"></div></section></div>'
    + '<div class="p2-right"><section class="p2-sec" id="p2-form"></section></div></div></div>';

  function drawList() {
    const today = kstToday(), rows = shown(), next = rows.filter(e => e.day >= today), past = rows.filter(e => e.day < today).reverse();
    const all = S.rows.filter(mine), head = all.filter(e => e.day >= today).find(e => e.kind === 'suneung') || all.find(e => e.day >= today);
    view.querySelector('#p2-sum').innerHTML = head ? esc(head.title) + ' <b>' + esc(ddayLabel(head.dday)) + '</b> · 다가오는 일정 <b>' + all.filter(e => e.day >= today).length + '</b>' : '다가오는 일정 <b>0</b>';
    const tabs = [['all', '전체'], ['every', '전체 대상'], ...S.classes.map(c => ['c:' + c, c])];
    view.querySelector('#p2-tabs').innerHTML = tabs.map(([k, l]) => '<button type="button" data-do="tab:' + esc(k) + '"' + (k === S.tab ? ' class="on" aria-current="true"' : '') + '>' + esc(l) + '</button>').join('');
    const line = e => {
      let act = '';
      if (S.confirm === e.id) act = '<span class="p2-ask">이 일정을 지웁니다. 학생 화면에서도 사라집니다.</span> ' + tb('지우기', 'delete:' + e.id) + tb('취소', 'ask:', 'ghost');
      else if (e.editable) act = tb('고치기', 'edit:' + e.id, 'ghost') + tb('지우기', 'ask:' + e.id, 'ghost');
      else act = '<span class="lab">다른 선생님 일정</span>';
      return '<tr' + (S.edit === e.id ? ' class="sel"' : '') + '><td class="num p2-dd' + (e.dday === 0 ? ' is-me' : '') + '">' + esc(ddayLabel(e.dday)) + '</td><td class="p2-day">' + esc(dateLabel(e.day)) + '</td>'
        + '<td><b>' + esc(e.title) + '</b>' + (e.tentative ? ' <span class="lab is-warn">예정</span>' : '') + '</td><td>' + esc(KIND[e.kind] || '기타') + '</td><td>' + target(e) + '</td><td class="p2-acts">' + act + '</td></tr>';
    };
    const table = (title, list) => list.length ? '<h2 class="h2 p2-h2">' + title + ' <span class="num">' + list.length + '</span></h2><div class="wrap"><table class="t p2-t"><thead><tr><th>디데이</th><th>날짜</th><th>일정</th><th>종류</th><th>대상</th><th>관리</th></tr></thead><tbody>' + list.map(line).join('') + '</tbody></table></div>' : '';
    view.querySelector('#p2-list').innerHTML = (table('다가오는 일정', next) + table('지난 30일', past))
      || '<p class="p2-empty">이 묶음에 일정이 없습니다. 오른쪽에서 제목과 날짜를 적어 추가하세요.</p>';
  }
  function drawForm() {
    const e = S.rows.find(r => r.id === S.edit) || null, g = new Set(e ? e.groups : S.tab.startsWith('c:') ? [S.tab.slice(2)] : []);
    const choices = uniq([...S.classes, ...g]);
    view.querySelector('#p2-form').innerHTML = '<h2 class="h2">' + (e ? '일정 고치기' : '새 일정') + '</h2><form id="p2-ev" class="p2-form">'
      + '<label class="p2-f">제목<input name="title" maxlength="40" required autocomplete="off" value="' + esc(e?.title || '') + '" placeholder="예: 1학기 중간고사"></label>'
      + '<div class="p2-two"><label class="p2-f">날짜<input name="day" type="date" required value="' + esc(e?.day || '') + '"></label>'
      + '<label class="p2-f">종류<select name="kind">' + Object.entries(KIND).map(([k, l]) => '<option value="' + k + '"' + (k === (e?.kind || 'academy') ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label></div>'
      + '<label class="p2-check"><input type="checkbox" name="tentative"' + (e?.tentative ? ' checked' : '') + '> 날짜가 아직 확정되지 않음 (학생 화면에 ‘예정’으로 표시)</label>'
      + '<fieldset class="p2-set"><legend class="lab">대상 반' + (director ? ' · 고르지 않으면 학원 전체' : ' · 하나 이상') + '</legend><div class="p2-checks">'
      + (choices.length ? choices.map(c => '<label class="p2-check"><input type="checkbox" name="g" value="' + esc(c) + '"' + (g.has(c) ? ' checked' : '') + '> ' + esc(c) + '</label>').join('')
        : '<span class="lab">' + (director ? '재원 학생이 있는 반이 없습니다. 전체 대상으로 저장됩니다.' : '맡은 반이 없습니다. 학생 화면에서 학생을 먼저 추가하세요.') + '</span>') + '</div></fieldset>'
      + '<div class="p2-do"><button type="submit" class="tb h40">' + (e ? '고친 내용 저장' : '일정 추가') + '</button>' + (e ? tb('새 일정으로', 'edit:', 'ghost h40') : '') + '</div></form>'
      + '<p class="lab">학생은 자기 반 일정과 전체 대상 일정을 봅니다. 로그인 화면의 디데이는 전체 대상 수능·모평만 씁니다.</p>';
    form('p2-ev', async (b, f) => {
      const groups = [...f.querySelectorAll('[name=g]:checked')].map(i => i.value), title = b.title.trim();
      if (!title) throw Error('일정 제목을 적으세요.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.day || '')) throw Error('날짜를 고르세요.');
      if (!director && !groups.length) throw Error('대상 반을 하나 이상 고르세요.');
      await rpc('mm_events', 'save', {...(S.edit ? {id: S.edit} : {}), title, day: b.day, kind: b.kind, tentative: !!b.tentative, groups});
      say(S.edit ? '일정을 고쳤습니다.' : '일정을 추가했습니다.');
      S.edit = null; await load(); if (alive()) draw();
    });
  }
  const draw = () => { drawList(); drawForm(); };

  events(view, {
    tab: k => { S.tab = k; S.confirm = null; drawList(); if (!S.edit) drawForm(); },
    edit: id => { S.edit = id || null; S.confirm = null; draw(); view.querySelector('#p2-ev [name=title]')?.focus(); },
    ask: id => { S.confirm = id || null; drawList(); },
    delete: async id => {
      await rpc('mm_events', 'delete', {id});
      if (S.edit === id) S.edit = null;
      S.confirm = null; say('일정을 지웠습니다.'); await load(); if (alive()) draw();
    },
  });
  draw();
}
