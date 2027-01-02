// 강사 A안 · 학생(#students): 명단·여러 명 추가·수정·휴원/퇴원/복귀·가입 신청 승인(반 지정)·반 개설·비밀번호 코드·로그인 끊기·전화 고치기·안내 쪽지.
// 명단은 Edge roster(전화·닉네임·가입 여부, 재원만)와 mm_manage_accounts list(상태·revision, 전원)를 id로 합친다.
// PC·태블릿 = 두 단(왼쪽 명단, 오른쪽 자세히), 휴대폰 = 한 단(줄을 누르면 자세히 화면으로 바뀐다).
import {esc, say, events, api, rpc, session, ask} from './school.js';

const STATUS = {active: '재원', paused: '휴원', withdrawn: '퇴원'};
const NEW = '__new';
const uniq = a => [...new Set(a)].sort((x, y) => x.localeCompare(y, 'ko'));
const fmtPhone = p => /^\d{11}$/.test(p || '') ? p.slice(0, 3) + '-' + p.slice(3, 7) + '-' + p.slice(7) : (p || '');
const fmtCode = c => c.length === 8 ? c.slice(0, 4) + ' ' + c.slice(4) : c;
const digits = v => String(v || '').replace(/\D/g, '').replace(/^8210/, '010');
const joinUrl = () => location.origin + '/mm/';
const tb = (label, action, cls = '') => '<button type="button" class="tb ' + cls + '" data-do="' + esc(action) + '">' + esc(label) + '</button>';
let pollTimer = 0, tickTimer = 0;

export function leave() { clearInterval(pollTimer); clearInterval(tickTimer); pollTimer = tickTimer = 0; }

async function manage(op, changes = []) {
  const r = await session().rpc('mm_manage_accounts', {op, changes});
  if (r.error?.code === 'PGRST202') throw Error('이 기능은 준비 중입니다. 잠시 뒤 다시 열어 주세요.');
  if (r.error) throw Error(r.error.message || '다시 시도해 주세요.');
  return r.data;
}

// 구버전 accounts.js changeFor와 같은 규칙: 바뀌는 것이 없으면 null, 반은 1~12개.
export function changeFor(person, action, value, from) {
  const patch = {id: person.id, revision: person.revision};
  if (action === 'name') {
    const name = String(value || '').trim();
    if (!name || name.length > 40) throw Error('이름은 1~40자로 적습니다.');
    return name === person.name ? null : {...patch, name};
  }
  if (Object.hasOwn(STATUS, action)) return action === person.status ? null : {...patch, status: action};
  let groups;
  if (action === 'groups') groups = uniq(value.map(g => String(g).trim()).filter(Boolean));
  else {
    const target = String(value || '').trim();
    if (!target || target.length > 40) throw Error('반 이름은 1~40자로 적습니다.');
    if (action === 'move' && (!person.groups.includes(from) || target === from)) return null;
    groups = person.groups;
    if (action === 'move') groups = groups.filter(g => g !== from);
    groups = uniq(action === 'remove' ? groups.filter(g => g !== target) : [...groups, target]);
  }
  if (groups.some(g => g.length > 40)) throw Error('반 이름은 1~40자로 적습니다.');
  if (!groups.length) throw Error(person.name + ' 학생에게 반이 하나는 있어야 합니다.');
  if (groups.length > 12) throw Error(person.name + ' 학생의 반은 12개까지입니다.');
  if (groups.length === person.groups.length && groups.every(g => person.groups.includes(g))) return null;
  return {...patch, groups};
}

// 붙여넣은 한 줄 → [이름, 전화, 반들]. 쉼표·탭이 없으면 전화번호 자리를 찾아 나눈다.
export function parseLine(line) {
  let parts = line.split(/[,\t]/).map(v => v.trim());
  if (parts.length < 2) {
    const m = /^(.+?)\s+((?:\+?82[- ]?)?0?1[0-9][-. ]?\d{3,4}[-. ]?\d{4})(?:\s+(.*))?$/.exec(line.trim());
    if (m) parts = [m[1].trim(), m[2], m[3] || ''];
  }
  const [name = '', phone = '', ...g] = parts;
  return {name, phone: digits(phone), groups: g.flatMap(x => x.split('|')).map(t => t.trim()).filter(Boolean)};
}

export async function render(view, page, ctx) {
  leave();
  const {alive, lay, director} = ctx, pc = lay === 'pc';
  const S = {students: [], list: [], requests: [], apps: [], cls: [], pickCls: {}, rosterKey: '', teach: new Map(), tab: 'all', q: '', sel: null, mode: pc ? 'add' : null,
    chosen: new Set(), edit: null, confirm: null, code: null, devices: {}, F: {}, add: {text: '', rows: null, allowNew: false}, busy: false};

  function merge(ros) {
    const m = new Map(ros.map(r => [r.id, r]));
    S.students = S.list.map(p => { const r = m.get(p.id); return {...p, phone: r?.phone || '', nickname: r?.nickname || '', school: r?.school || '', joined: !!r?.active}; });
    S.rosterKey = JSON.stringify(ros);
  }
  async function load() {
    const [ro, li, gr, ap, cl] = await Promise.all([api('roster'), manage('list'), director ? rpc('mm_followup', 'groups').catch(() => []) : Promise.resolve([]),
      rpc('mm_enroll', 'applications').catch(() => []), rpc('mm_enroll', 'classes').catch(() => [])]);
    S.list = li || []; S.apps = ap || []; S.cls = cl || []; S.requests = S.apps; merge(ro.students || []);
    S.teach = new Map();
    for (const g of gr || []) S.teach.set(g.name, uniq([...(S.teach.get(g.name) || []), g.teacher]));
    for (const id of [...S.chosen]) if (!S.students.some(p => p.id === id)) S.chosen.delete(id);
    if (S.sel && !S.students.some(p => p.id === S.sel)) { S.sel = null; S.mode = pc ? 'add' : null; }
  }
  await load(); if (!alive()) return;

  const active = () => S.students.filter(p => p.status === 'active');
  const off = () => S.students.filter(p => p.status !== 'active');
  const cls = name => S.cls.find(c => c.name === name), special = name => cls(name)?.kind === 'special';
  const classes = () => uniq([...S.cls.map(c => c.name), ...active().flatMap(p => p.groups)]).sort((a, b) => special(a) - special(b));   // 정규반 먼저
  const md = d => Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일';
  const today = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10), ended = name => !!cls(name)?.ends && cls(name).ends < today();
  const term = c => !c ? '' : ended(c.name) ? md(c.ends) + ' 끝남' : c.starts && c.ends ? md(c.starts) + ' ~ ' + md(c.ends) : c.starts ? md(c.starts) + ' 시작' : c.ends ? md(c.ends) + '까지' : '';
  const person = id => S.students.find(p => p.id === id);
  const teacherOf = c => director && S.teach.get(c)?.length ? ' · ' + S.teach.get(c).join('·') : '';
  const $ = sel => view.querySelector(sel);

  view.innerHTML = '<div class="p2 ' + (pc ? 'lay-pc' : 'lay-phone') + '" id="p2">'
    + '<div id="p2-main"><div class="p2-head"><h1>학생</h1><span class="sum" id="p2-sum"></span>'
    + '<span class="p2-head-do">' + tb('학생 추가', 'mode:add', 'ghost') + tb('안내 쪽지', 'mode:handout', 'ghost') + '</span></div>'
    + '<div class="p2-cols"><div class="p2-left"><section id="p2-req" class="p2-sec"></section>'
    + '<section class="p2-sec"><div class="p2-bar"><nav class="tabs p2-tabs" id="p2-tabs"></nav>'
    + '<input class="find" id="p2-find" type="search" placeholder="이름·닉네임·전화 끝 4자리" aria-label="학생 찾기"></div><div id="p2-list"></div></section></div>'
    + (pc ? '<div class="p2-right" id="p2-side"></div>' : '') + '</div></div>'
    + (pc ? '' : '<div id="p2-side" class="p2-side-full" hidden></div>') + '</div>';

  /* ── 그리기 ── */
  function drawSum() {
    const a = active(), j = a.filter(p => p.joined).length;
    $('#p2-sum').innerHTML = '재원 <b>' + a.length + '</b>명 · 가입 <b>' + j + '</b> · 미가입 <b>' + (a.length - j) + '</b> · 가입 신청 <b>' + S.apps.length + '</b>';
  }
  function pickOf(q) {
    if (!S.pickCls[q.id]) {
      const known = (q.known?.groups || []).filter(g => S.cls.some(c => c.name === g));
      S.pickCls[q.id] = new Set(known.length ? known : S.cls.length === 1 ? [S.cls[0].name] : []);
    }
    return S.pickCls[q.id];
  }
  const clsFields = c => '<select name="kind" aria-label="반 종류"><option value="regular">정규반</option><option value="special"' + (c.kind === 'special' ? ' selected' : '') + '>특강</option></select>'
    + '<span class="p2-term"' + (c.kind === 'special' ? '' : ' hidden') + '><input type="date" name="starts" aria-label="시작하는 날" value="' + esc(c.starts || '') + '"> ~ <input type="date" name="ends" aria-label="끝나는 날" value="' + esc(c.ends || '') + '"></span>';
  const clsValue = f => { const on = f.elements.kind.value === 'special'; return {kind: f.elements.kind.value, starts: on ? f.elements.starts.value : '', ends: on ? f.elements.ends.value : ''}; };
  function drawReq() {
    const tail = ph => ph ? ph.slice(0, 3) + '-' + ph.slice(3, 7) + '-' + ph.slice(7) : '';
    const rows = S.apps.map(q => {
      const pick = pickOf(q);
      return '<div class="p2-app" data-app="' + esc(q.id) + '"><div class="p2-apphd"><b>' + esc(q.name) + '</b><span class="num lab">' + esc(tail(q.phone)) + '</span>'
        + '<span class="lab">' + (q.known ? (q.known.joined ? '가입했던 학생' : '명단에 있는 학생') : '새 학생') + '</span></div>'
        + '<div class="p2-chips" role="group" aria-label="' + esc(q.name) + ' 반 고르기">'
        + (S.cls.length ? S.cls.filter(c => !ended(c.name) || pick.has(c.name)).sort((a, b) => special(a.name) - special(b.name)).map(c => '<button type="button" class="p2-chip' + (pick.has(c.name) ? ' on' : '') + '" aria-pressed="' + pick.has(c.name) + '" data-do="appcls:' + esc(q.id) + ':' + esc(c.name) + '">' + esc(c.name) + (special(c.name) ? ' <small>특강</small>' : '') + '</button>').join('')
          : '<span class="lab">먼저 아래 ‘반 개설’에서 반을 만들어 주세요.</span>')
        + '</div><div class="p2-do">' + tb('승인', 'appok:' + q.id, 'h40') + tb('거절', 'appno:' + q.id, 'ghost h40') + '</div></div>';
    }).join('');
    $('#p2-req').innerHTML = '<div class="p2-sechd"><h2 class="h2">가입 신청 <span class="num" id="p2-reqn">' + S.apps.length + '</span></h2></div>'
      + (S.apps.length ? '<p class="lab">반을 고르고 승인하면 학생 화면이 바로 닉네임·비밀번호 정하기로 넘어갑니다.</p>' + rows
        : '<p class="lab">기다리는 신청이 없습니다. 학생이 첫 화면 ‘가입 신청’에서 이름·전화를 넣으면 여기에 뜹니다.</p>')
      + '<details class="p2-cls"' + (S.cls.length ? '' : ' open') + '><summary>반 개설 <span class="num lab">' + S.cls.length + '개</span></summary>'
      + '<ul class="p2-clslist">' + [...S.cls].sort((a, b) => special(a.name) - special(b.name)).map(c => S.clsEdit === c.name ? '<li><form class="p2-clsform" id="p2-clsedit"><b>' + esc(c.name) + '</b>' + clsFields(c) + '<button type="submit" class="h40">저장</button>' + tb('취소', 'clsedit:', 'ghost h40') + '</form></li>'
        : '<li><span>' + esc(c.name) + (special(c.name) ? ' <span class="lab">특강' + (term(c) ? ' · ' + term(c) : '') + '</span>' : '') + '</span><span class="num lab">' + c.students + '명</span>'
        + (director || c.mine ? tb('고치기', 'clsedit:' + c.name, 'ghost') : '') + (director && !c.students ? tb('닫기', 'clsdrop:' + c.name, 'ghost') : '') + '</li>').join('') + '</ul>'
      + '<form id="p2-clsform" class="p2-clsform"><input name="name" maxlength="40" placeholder="새 반 이름 (예: 고3 미적 A)" aria-label="새 반 이름" required>' + clsFields({kind: 'regular'}) + '<button type="submit" class="h40">반 만들기</button></form></details>';
    const edit = $('#p2-clsedit');
    for (const x of [edit, $('#p2-clsform')]) if (x) x.elements.kind.onchange = () => { x.querySelector('.p2-term').hidden = x.elements.kind.value !== 'special'; };
    if (edit) edit.onsubmit = async e => {
      e.preventDefault(); const name = S.clsEdit;
      try { await rpc('mm_enroll', 'class-set', {name, ...clsValue(edit)}); S.clsEdit = null; say(name + ' 반을 고쳤습니다.'); await reload(); $('.p2-cls').open = true; } catch (err) { say(err.message); }
    };
    const f = $('#p2-clsform');
    if (f) f.onsubmit = async e => {
      e.preventDefault(); const name = f.elements.name.value.trim(); if (!name) return;
      try { await rpc('mm_enroll', 'class-add', {name, ...clsValue(f)}); S.cls = await rpc('mm_enroll', 'classes'); say(name + ' 반을 만들었습니다.'); drawReq(); drawTabs(); $('.p2-cls').open = true; $('#p2-clsform input')?.focus(); }
      catch (err) { say(err.message); }
    };
  }

  function drawTabs() {
    const tabs = [['all', '전체', active().length], ...classes().map(c => ['c:' + c, c, active().filter(p => p.groups.includes(c)).length])];
    if (off().length) tabs.push(['off', '쉬는 학생', off().length]);
    if (!tabs.some(t => t[0] === S.tab)) S.tab = 'all';
    $('#p2-tabs').innerHTML = tabs.map(([k, l, n]) => '<button type="button" data-do="tab:' + esc(k) + '"' + (k === S.tab ? ' class="on" aria-current="true"' : '') + '>' + esc(l) + ' <span class="num">' + n + '</span></button>').join('');
  }
  function match(p) {
    const w = S.q.trim().toLocaleLowerCase();
    return !w || p.name.toLocaleLowerCase().includes(w) || (p.nickname || '').toLocaleLowerCase().includes(w) || String(p.phoneEnd || '').includes(w);
  }
  function sections() {   // [[제목, 학생들]]: 전체 = 반별 묶음, 반 탭 = 그 반, 쉬는 학생 = 휴원·퇴원
    if (S.tab === 'off') return [['휴원·퇴원', off().filter(match)]];
    const cs = S.tab === 'all' ? classes() : [S.tab.slice(2)];
    return cs.map(c => [c, active().filter(p => p.groups.includes(c) && match(p))]).filter(([, rows]) => rows.length);
  }
  const joinMark = p => p.status !== 'active' ? '<span class="is-warn">' + STATUS[p.status] + '</span>' : p.joined ? '<span class="is-ok">가입</span>' : '<span class="lab">미가입</span>';
  const phoneText = p => p.phone ? fmtPhone(p.phone) : '···-····-' + (p.phoneEnd || '');
  function drawList() {
    const secs = sections(), box = $('#p2-list');
    if (!S.students.length) { box.innerHTML = '<p class="p2-empty">아직 학생이 없습니다. ‘학생 추가’에 이름·전화·반을 붙여 넣으세요.</p>'; return; }
    if (!secs.length) { box.innerHTML = '<p class="p2-empty">찾는 학생이 없습니다. 찾기 칸을 지우거나 다른 반을 누르세요.</p>'; return; }
    if (pc) {
      box.innerHTML = '<div class="wrap"><table class="t p2-t"><thead><tr><th class="p2-c"><span class="lab">선택</span></th><th>학생</th><th>전화</th><th>반</th><th>가입</th></tr></thead><tbody>'
        + secs.map(([c, rows]) => '<tr class="p2-grp"><td colspan="5">' + esc(c) + ' <span class="num">' + rows.length + '</span>' + esc(teacherOf(c)) + '</td></tr>'
          + rows.map(p => '<tr' + (S.mode === 'student' && S.sel === p.id ? ' class="sel"' : '') + '><td class="p2-c"><input type="checkbox" data-pick="' + esc(p.id) + '" aria-label="' + esc(p.name) + ' 선택"' + (S.chosen.has(p.id) ? ' checked' : '') + '></td>'
            + '<td><button type="button" class="p2-name" data-do="pick:' + esc(p.id) + '"><b>' + esc(p.name) + '</b>' + (p.nickname ? ' <span class="lab">' + esc(p.nickname) + '</span>' : '') + '</button></td>'
            + '<td class="num">' + esc(phoneText(p)) + '</td><td>' + p.groups.map(esc).join(' · ') + '</td><td>' + joinMark(p) + '</td></tr>').join('')).join('')
        + '</tbody></table></div><p class="lab p2-foot">' + (S.chosen.size ? '<b>' + S.chosen.size + '</b>명 고름 · ' + '<button type="button" class="link-s p2-link" data-do="mode:bulk">고른 학생 한꺼번에 바꾸기</button> · <button type="button" class="link-s p2-link" data-do="unpick">선택 풀기</button>' : '여러 명을 고르면 반 이동·휴원·퇴원을 한꺼번에 처리합니다.') + '</p>';
    } else {
      box.innerHTML = secs.map(([c, rows]) => '<div class="p2-grp-h"><span class="sec-t">' + esc(c) + esc(teacherOf(c)) + '</span><span class="lab num">' + rows.length + '</span></div>'
        + rows.map(p => '<button type="button" class="li h52 p2-row" data-do="pick:' + esc(p.id) + '"><span class="grow"><b>' + esc(p.name) + '</b>' + (p.nickname ? ' <span class="lab">' + esc(p.nickname) + '</span>' : '')
          + '</span>' + joinMark(p) + '<span class="chev">›</span></button>').join('')).join('');
    }
  }

  // 반 고르기: 기존 반에서 고르고, 새 반은 '새 반 만들기'를 골라 이름을 적어야 한다.
  function classPick(key, label, list = classes(), allowNew = true) {
    const v = S.F[key] ?? '';
    return '<label class="p2-f">' + esc(label) + '<select data-f="' + key + '"><option value="">반 고르기</option>' + list.map(c => '<option' + (c === v ? ' selected' : '') + '>' + esc(c) + '</option>').join('')
      + (allowNew ? '<option value="' + NEW + '"' + (v === NEW ? ' selected' : '') + '>새 반 만들기…</option>' : '') + '</select></label>'
      + (v === NEW ? '<label class="p2-f">새 반 이름<input data-f="' + key + 'New" maxlength="40" value="' + esc(S.F[key + 'New'] || '') + '" placeholder="예: 고2 미적 B"></label>' : '');
  }
  const pickedClass = key => (S.F[key] === NEW ? String(S.F[key + 'New'] || '') : String(S.F[key] || '')).trim();
  const sideHead = (title, sub = '') => (pc ? '' : '<button type="button" class="back p2-back" data-do="close">‹ 학생</button>')
    + '<div><div class="d-title">' + title + '</div>' + (sub ? '<div class="d-sub">' + sub + '</div>' : '') + '</div>';

  function studentPanel() {
    const p = person(S.sel); if (!p) return '';
    const d = S.devices[p.id], on = p.status === 'active';
    const joined = d ? d.joined : p.joined;
    const sub = [p.groups.map(esc).join(' · '), esc(p.school || ''), STATUS[p.status], joined ? '가입함' : '아직 가입 안 함'].filter(Boolean).join(' · ');
    const row = (k, v, act) => '<div class="p2-kv"><span class="lab">' + k + '</span><span class="p2-v">' + v + '</span><span class="p2-act">' + act + '</span></div>';
    let h = sideHead(esc(p.name) + (p.nickname ? ' <small>' + esc(p.nickname) + '</small>' : ''), sub);
    h += '<div class="p2-do">' + (on ? tb(S.code?.person === p.id ? '새 비밀번호 코드' : '비밀번호 코드', 'code', 'h40') : '') + (S.confirm === 'reset' ? '' : tb('로그인 끊기', 'ask:reset', 'ghost h40')) + (director && joined ? '<a class="tb ghost h40 p2-a" href="#see/' + esc(p.id) + '">학생 화면 보기</a>' : '') + '</div>';
    if (S.confirm === 'reset') h += '<div class="p2-confirm"><p>' + esc(p.name) + ' 학생을 모든 기기에서 로그아웃시킵니다. 비밀번호·시험·순공 기록은 그대로 둡니다.</p><div class="p2-do">' + tb('로그인 끊기', 'reset', 'h40') + tb('취소', 'ask:', 'ghost h40') + '</div></div>';
    if (S.code?.person === p.id) h += '<div class="p2-codebox" aria-live="polite"><p class="lab">' + esc(p.name) + ' 학생 비밀번호 코드</p><p class="p2-code num" id="p2-code">' + esc(S.code.code.slice(0, 3) + ' ' + S.code.code.slice(3)) + '</p>'
      + '<p class="lab">남은 시간 <span class="num" id="p2-left"></span> · 한 번만 쓸 수 있습니다. 학생은 로그인 화면의 ‘비밀번호 다시 정하기’에 넣고 새 비밀번호를 정합니다. 다시 누르면 앞 코드는 못 씁니다.</p></div>';
    h += '<div class="p2-kvs">';
    h += S.edit === 'name'
      ? '<div class="p2-kv edit"><label class="p2-f">이름<input data-f="name" maxlength="40" value="' + esc(S.F.name ?? p.name) + '"></label><span class="p2-act">' + tb('저장', 'save-name') + tb('취소', 'edit:', 'ghost') + '</span></div>'
      : row('이름', esc(p.name), tb('고치기', 'edit:name', 'ghost'));
    h += S.edit === 'phone'
      ? '<div class="p2-kv edit"><label class="p2-f">휴대전화<input data-f="phone" type="tel" inputmode="numeric" maxlength="13" value="' + esc(S.F.phone ?? fmtPhone(p.phone)) + '" placeholder="010-0000-0000"></label><span class="p2-act">' + tb('저장', 'save-phone') + tb('취소', 'edit:', 'ghost') + '</span></div>'
        + '<p class="lab p2-hint">번호를 고치면 기다리던 가입 요청은 없어집니다. 학생이 새 번호로 다시 넣으면 됩니다.</p>'
      : row('전화', '<span class="num">' + esc(phoneText(p)) + '</span>', tb('고치기', 'edit:phone', 'ghost'));
    if (S.edit === 'groups') {
      const mine = new Set(S.F.groups || p.groups), all = uniq([...classes(), ...mine]);
      const pick = (label, list) => list.length ? '<span class="lab">' + label + '</span><div class="p2-checks">' + list.map(c => '<label class="p2-check"><input type="checkbox" data-g="' + esc(c) + '"' + (mine.has(c) ? ' checked' : '') + '> ' + esc(c) + (special(c) && term(cls(c)) ? ' <span class="lab">' + term(cls(c)) + '</span>' : '') + '</label>').join('') + '</div>' : '';
      h += '<div class="p2-kv edit col">' + pick('정규반 (하나)', all.filter(c => !special(c))) + pick('특강 (여러 개)', all.filter(c => special(c) && (!ended(c) || p.groups.includes(c))))
        + '<div class="p2-newrow"><label class="p2-f">새 반 이름<input data-f="newGroup" maxlength="40" value="' + esc(S.F.newGroup || '') + '" placeholder="기존 반에 없을 때만"></label>' + tb('새 반 추가', 'add-group', 'ghost') + '</div>'
        + '<span class="p2-act">' + tb('저장', 'save-groups') + tb('취소', 'edit:', 'ghost') + '</span></div>';
    } else {
      const sp = p.groups.filter(special);
      h += row('반', p.groups.filter(c => !special(c)).map(esc).join(' · ') || '<span class="lab">정규반 없음</span>', tb('바꾸기', 'edit:groups', 'ghost'));
      if (sp.length) h += row('특강', sp.map(c => esc(c) + (term(cls(c)) ? ' <span class="lab">' + term(cls(c)) + '</span>' : '')).join('<br>'), '');
    }
    if (S.confirm === 'paused' || S.confirm === 'withdrawn') h += '<div class="p2-confirm"><p>' + esc(p.name) + ' 학생을 ' + STATUS[S.confirm] + ' 처리합니다. 학습실을 열 수 없게 되고 순공 순위에서 빠집니다. 시험·오답·순공 기록은 보관됩니다.</p><div class="p2-do">'
      + tb(STATUS[S.confirm] + ' 처리', 'status:' + S.confirm, 'h40') + tb('취소', 'ask:', 'ghost h40') + '</div></div>';
    else h += row('상태', STATUS[p.status], on ? tb('휴원', 'ask:paused', 'ghost') + tb('퇴원', 'ask:withdrawn', 'ghost') : tb('복귀', 'status:active') + (p.status === 'paused' ? tb('퇴원', 'ask:withdrawn', 'ghost') : tb('휴원', 'status:paused', 'ghost')));
    h += '</div>';
    if (on) h += '<p class="p2-do"><a class="tb ghost h40 p2-a" href="#counsel/' + esc(p.id) + '">상담 · 학습 기록</a></p>';
    return h;
  }

  function checkAdd() {   // 붙여넣은 글 → 미리 보기 줄. 오류가 하나라도 있으면 저장하지 않는다.
    let lines = S.add.text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(parseLine);
    if (lines[0]?.name === '이름' && /전화|연락처/.test(S.add.text.split(/\r?\n/).find(l => l.trim()) || '')) lines.shift();
    const fallback = pickedClass('addClass'), known = new Set(classes()), seen = new Map(), rows = [];
    for (const l of lines) {
      const r = {...l, groups: uniq(l.groups.length ? l.groups : fallback ? [fallback] : []), note: '추가', bad: ''};
      if (!r.name || r.name.length > 40) r.bad = '이름 확인';
      else if (!/^010\d{8}$/.test(r.phone)) r.bad = '전화는 010으로 시작하는 11자리';
      else if (!r.groups.length) r.bad = '반 없음 · 아래에서 반을 고르세요';
      else if (r.groups.some(g => g.length > 40) || r.groups.length > 12) r.bad = '반 이름 40자·12개까지';
      const key = r.name + '|' + r.phone;
      if (!r.bad && seen.has(key)) { const first = seen.get(key); first.groups = uniq([...first.groups, ...r.groups]); continue; }
      if (!r.bad) {
        seen.set(key, r);
        const same = S.students.find(p => p.name === r.name && (p.phone ? p.phone === r.phone : p.phoneEnd === r.phone.slice(-4)));
        if (same && same.status !== 'active') r.bad = STATUS[same.status] + ' 명단에 있음 · 쉬는 학생에서 복귀시키세요';
        else if (same) r.note = r.groups.every(g => same.groups.includes(g)) ? '이미 있음 · 그대로' : '이미 있음 · 반 합침';
        else { const twin = active().find(p => p.phone === r.phone); if (twin) r.note = '추가 · ' + twin.name + ' 학생과 같은 번호'; }
      }
      rows.push(r);
    }
    const fresh = uniq(rows.filter(r => !r.bad).flatMap(r => r.groups).filter(g => !known.has(g)));
    return {rows, fresh, bad: rows.filter(r => r.bad).length};
  }
  function addPanel() {
    const a = S.add;
    let h = sideHead('학생 추가', '한 줄에 한 명: 이름, 전화, 반. 엑셀에서 그대로 붙여 넣어도 됩니다.');
    h += '<label class="p2-f">명단<textarea id="p2-paste" rows="' + (pc ? 7 : 6) + '" placeholder="홍길동, 010-1234-5678, 고2 미적&#10;김하나 01022223333">' + esc(a.text) + '</textarea></label>';
    h += classPick('addClass', '줄에 반이 없으면 이 반으로');
    h += '<div class="p2-do">' + tb('미리 보기', 'add-check', 'ghost h40') + '</div>';
    if (a.rows) {
      const {rows, fresh, bad} = a.rows, good = rows.length - bad;
      h += rows.length ? '<div class="wrap"><table class="t p2-pre"><thead><tr><th>이름</th><th>전화</th><th>반</th><th>처리</th></tr></thead><tbody>'
        + rows.map(r => '<tr><td>' + esc(r.name) + '</td><td class="num">' + esc(fmtPhone(r.phone) || r.phone) + '</td><td>' + r.groups.map(esc).join(' · ') + '</td><td class="' + (r.bad ? 'is-bad' : '') + '">' + esc(r.bad || r.note) + '</td></tr>').join('')
        + '</tbody></table></div>' : '<p class="p2-empty">읽은 줄이 없습니다. 이름과 전화를 한 줄에 한 명씩 적으세요.</p>';
      if (fresh.length) h += '<label class="p2-check warn"><input type="checkbox" data-f="allowNew"' + (a.allowNew ? ' checked' : '') + '> 새 반을 만듭니다: <b>' + fresh.map(esc).join(', ') + '</b></label><p class="lab p2-hint">기존 반 이름과 한 글자라도 다르면 다른 반이 됩니다. 오타라면 명단을 고치고 다시 미리 보세요.</p>';
      if (bad) h += '<p class="is-bad p2-hint">' + bad + '줄을 고쳐야 저장할 수 있습니다.</p>';
      if (rows.length > 200) h += '<p class="is-bad p2-hint">한 번에 200명까지 저장합니다.</p>';
      const ok = good > 0 && !bad && rows.length <= 200 && (!fresh.length || a.allowNew);
      h += '<div class="p2-do"><button type="button" class="tb h40" data-do="add-save"' + (ok ? '' : ' disabled') + '>' + good + '명 저장</button></div>';
    }
    return h;
  }
  function bulkEdits() {
    const people = S.students.filter(p => S.chosen.has(p.id)), a = S.F.action || 'move', edits = [], lines = []; let err = '';
    const value = a === 'remove' ? String(S.F.remove || '') : pickedClass('to');
    try {
      if (['move', 'add', 'remove'].includes(a) && !value) throw Error('');
      for (const p of people) {
        const patch = changeFor(p, a, value, S.F.from); if (!patch) continue;
        edits.push(patch);
        lines.push('<li><b>' + esc(p.name) + '</b> ' + esc(patch.groups ? p.groups.join(' · ') : STATUS[p.status]) + ' → ' + esc(patch.groups ? patch.groups.join(' · ') : STATUS[patch.status]) + '</li>');
      }
    } catch (e) { err = e.message; edits.length = 0; lines.length = 0; }
    return {people, edits, lines, err};
  }
  function bulkPanel() {
    const {people, edits, lines, err} = bulkEdits(), a = S.F.action || 'move', own = uniq(people.flatMap(p => p.groups));
    if (!S.F.from || !own.includes(S.F.from)) S.F.from = own[0] || '';
    let h = sideHead('고른 학생 ' + people.length + '명', esc(people.slice(0, 6).map(p => p.name).join(', ')) + (people.length > 6 ? ' 외 ' + (people.length - 6) + '명' : ''));
    h += '<label class="p2-f">바꿀 것<select data-f="action">' + [['move', '반 이동'], ['add', '반 추가'], ['remove', '반 제외'], ['paused', '휴원 처리'], ['withdrawn', '퇴원 처리'], ['active', '재원으로 복귀']]
      .map(([k, l]) => '<option value="' + k + '"' + (k === a ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>';
    if (a === 'move') h += '<label class="p2-f">지금 반<select data-f="from">' + own.map(c => '<option' + (c === S.F.from ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></label>' + classPick('to', '옮길 반');
    else if (a === 'add') h += classPick('to', '추가할 반');
    else if (a === 'remove') h += '<label class="p2-f">뺄 반<select data-f="remove"><option value="">반 고르기</option>' + own.map(c => '<option' + (c === S.F.remove ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></label>';
    else if (a !== 'active') h += '<p class="p2-hint">저장하면 고른 학생의 학습실 이용이 멈춥니다. 시험·오답·순공 기록은 보관됩니다.</p>';
    if (S.F.to === NEW) h += tb('새 반 이름 반영', 'bulk-refresh', 'ghost');
    if (err) h += '<p class="is-bad p2-hint">' + esc(err) + '</p>';
    h += lines.length ? '<ul class="p2-preview">' + lines.join('') + '</ul>' : '<p class="lab">바뀌는 학생이 없습니다.</p>';
    h += '<div class="p2-do"><button type="button" class="tb h40" data-do="bulk-save"' + (edits.length && people.length <= 200 ? '' : ' disabled') + '>' + edits.length + '명 변경 저장</button>' + tb('선택 풀기', 'unpick', 'ghost h40') + '</div>';
    return h;
  }
  function handoutPanel() {
    const cs = classes(), c = S.F.handClass || '';
    return sideHead('안내 쪽지', '반에 한 장 붙이거나 나눠 줍니다. 학생마다 다른 내용은 없습니다.')
      + (cs.length ? '<label class="p2-f p2-noprint">쪽지에 적을 반<select data-f="handClass"><option value="">반 이름 없이</option>' + cs.map(x => '<option' + (x === c ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></label>' : '')
      + '<section class="p2-print p2-slip" aria-label="가입 안내 쪽지"><h2>MM 학습실 처음 가입' + (c ? ' <small>' + esc(c) + '</small>' : '') + '</h2>'
      + '<p class="p2-url num">' + esc(joinUrl().replace(/^https?:\/\//, '')) + '</p>'
      + '<ol><li>휴대폰의 크롬이나 사파리에서 위 주소를 열어요.</li>'
      + '<li>‘처음이에요 · 가입 신청’을 누르고 이름과 휴대전화 번호를 넣어요.</li>'
      + '<li>선생님이 승인하면 화면이 저절로 넘어가요. 닉네임과 비밀번호를 정하면 끝이에요.</li>'
      + '<li>다음부터는 ‘로그인’에서 이름과 내 비밀번호를 넣어요. 자동 로그인이 켜져 있으면 바로 들어와요.</li></ol>'
      + '<p>비밀번호를 잊으면 선생님께 코드 6자리를 받아 ‘비밀번호 다시 정하기’에 넣어요.</p></section>'
      + '<div class="p2-do p2-noprint">' + tb('인쇄', 'print', 'h40') + tb('주소 복사', 'copy', 'ghost h40') + '<a class="tb ghost h40 p2-a" href="/mm/join-card.html" target="_blank" rel="noopener">QR 카드 열기</a></div>';
  }
  function drawSide() {
    const side = $('#p2-side'), m = S.mode;
    side.innerHTML = m === 'student' ? studentPanel() : m === 'bulk' ? bulkPanel() : m === 'handout' ? handoutPanel() : m === 'add' ? addPanel() : '';
    if (!pc) { side.hidden = !m; $('#p2-main').hidden = !!m; }
    tick();
  }
  // 좁은 PC 창에서는 자세히 단이 명단 아래로 내려간다. 눌렀을 때 보이는 곳으로 옮긴다.
  function reveal() { const side = $('#p2-side'); if (pc && side.getBoundingClientRect().top > innerHeight - 160) side.scrollIntoView({block: 'start'}); else if (!pc) view.scrollTop = 0; }
  function tick() {
    const el = $('#p2-left'); if (!S.code) return;
    const left = Math.ceil((Date.parse(S.code.until) - Date.now()) / 1000);
    if (left <= 0) { S.code = null; clearInterval(tickTimer); tickTimer = 0; if (S.mode === 'student') drawSide(); say('비밀번호 코드 시간이 끝났습니다. 다시 누르면 새 코드가 나옵니다.'); return; }
    if (el) el.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  }
  function drawAll() { drawSum(); drawReq(); drawTabs(); drawList(); drawSide(); }
  function setMode(m, sel = null) { S.mode = m; S.sel = sel; S.edit = null; S.confirm = null; S.F = {}; if (m !== 'student') { /* 코드는 그 학생 화면에서만 보인다 */ } }

  /* ── 서버 ── */
  async function reload() { await load(); if (alive()) drawAll(); }
  async function poll(force) {
    if (!alive() || (!force && (S.busy || document.hidden))) return;
    S.busy = true;
    try {
      const ro = await api('roster'); if (!alive()) return;
      const ap = await rpc('mm_enroll', 'applications').catch(() => S.apps); if (!alive()) return;
      const stKey = JSON.stringify(ro.students || []);
      if (JSON.stringify(ap) !== JSON.stringify(S.apps) && !S.clsEdit && !view.querySelector('#p2-clsform :focus')) { S.apps = ap; S.requests = ap; drawReq(); drawSum(); }
      if (stKey !== S.rosterKey) {
        if ((ro.students || []).some(r => !S.list.some(p => p.id === r.id))) { S.list = await manage('list'); if (!alive()) return; }
        merge(ro.students || []); drawSum(); drawTabs(); drawList();
        if (S.mode === 'student' && !S.edit && !S.confirm) drawSide();
      }
    } catch {} finally { S.busy = false; }
  }
  async function apply(changes, done) {
    try { const n = await manage('apply', changes); say(done(n)); }
    catch (e) { if (/새로고침/.test(e.message)) { await reload(); throw Error('다른 곳에서 명단이 바뀌었습니다. 새 명단을 불러왔으니 다시 해 주세요.'); } throw e; }
    S.edit = null; S.confirm = null; S.F = {};
    await reload();
  }
  async function devices(id) {
    try { const d = await rpc('mm_join', 'devices', {person: id}); if (alive() && S.sel === id) { S.devices[id] = d; if (S.mode === 'student' && !S.edit && !S.confirm) drawSide(); } } catch {}
  }

  events(view, {
    tab: k => { S.tab = k; drawTabs(); drawList(); },
    mode: m => { setMode(m); if (m === 'add') S.add.rows = null; drawList(); drawSide(); reveal(); },
    close: () => { setMode(pc ? 'add' : null); drawList(); drawSide(); },
    pick: id => { setMode('student', id); drawList(); drawSide(); reveal(); devices(id); },
    unpick: () => { S.chosen.clear(); if (S.mode === 'bulk') setMode(pc ? 'add' : null); drawList(); drawSide(); },
    edit: what => { S.edit = what || null; S.confirm = null; S.F = {}; drawSide(); view.querySelector('#p2-side [data-f]')?.focus(); },
    ask: what => { S.confirm = what || null; S.edit = null; drawSide(); },
    appcls: arg => {
      const i = arg.indexOf(':'), id = arg.slice(0, i), name = arg.slice(i + 1), q = S.apps.find(x => x.id === id); if (!q) return;
      const pick = pickOf(q); pick.has(name) ? pick.delete(name) : pick.add(name); drawReq();
    },
    appok: async id => {
      const q = S.apps.find(x => x.id === id); if (!q) return;
      const groups = [...pickOf(q)]; if (!groups.length) throw Error(q.name + ' 학생의 반을 골라 주세요.');
      await rpc('mm_enroll', 'approve', {id, groups}); delete S.pickCls[id];
      say(q.name + ' 학생을 ' + groups.join(' · ') + ' 반으로 승인했습니다.'); await reload();
    },
    appno: async id => {
      const q = S.apps.find(x => x.id === id); if (!q || !await ask({title: q.name + ' 학생의 가입 신청을 거절할까요?', body: '신청이 지워집니다.', rows: [['되돌리기', '안 됨 · 학생이 다시 신청해야 함']], ok: '거절', danger: true})) return;
      await rpc('mm_enroll', 'reject', {id}); delete S.pickCls[id]; say(q.name + ' 학생의 신청을 거절했습니다.'); await reload();
    },
    clsedit: name => { S.clsEdit = name || null; drawReq(); $('.p2-cls').open = true; },
    clsdrop: async name => {
      if (!await ask({title: name + ' 반을 닫을까요?', body: '반 목록에서 지워집니다. 학생이 남아 있는 반은 닫히지 않습니다.', rows: [['되돌리기', '같은 이름으로 다시 만들면 됨']], ok: '반 닫기', danger: true})) return;
      await rpc('mm_enroll', 'class-drop', {name}); say(name + ' 반을 닫았습니다.'); await reload();
    },
    code: async () => {
      const r = await rpc('mm_join', 'issue', {person: S.sel});
      S.code = {person: S.sel, code: r.code, until: r.until}; S.confirm = null; S.edit = null;
      clearInterval(tickTimer); tickTimer = setInterval(tick, 1000); drawSide();
    },
    reset: async () => {
      const p = person(S.sel), r = await rpc('mm_join', 'reset', {person: S.sel});
      if (S.code?.person === S.sel) S.code = null;
      S.confirm = null; delete S.devices[S.sel];
      say(p.name + ' 학생을 모든 기기에서 로그아웃시켰습니다.');
      await reload(); devices(S.sel);
    },
    'save-name': async () => {
      const patch = changeFor(person(S.sel), 'name', S.F.name ?? person(S.sel).name);
      if (!patch) { S.edit = null; drawSide(); return; }
      await apply([patch], () => '이름을 고쳤습니다.');
    },
    'save-phone': async () => {
      const p = person(S.sel), ph = digits(S.F.phone ?? p.phone);
      if (!/^010\d{8}$/.test(ph)) throw Error('휴대전화는 010으로 시작하는 11자리입니다.');
      if (ph === p.phone) { S.edit = null; drawSide(); return; }
      await rpc('mm_join', 'phone', {person: p.id, phone: ph});
      if (S.code?.person === p.id) S.code = null;
      S.edit = null; S.F = {}; say('전화번호를 고쳤습니다.'); await reload();
    },
    'add-group': () => {
      const g = String(S.F.newGroup || '').trim(), p = person(S.sel);
      if (!g || g.length > 40) throw Error('새 반 이름은 1~40자로 적습니다.');
      S.F.groups = uniq([...(S.F.groups || p.groups), g]); S.F.newGroup = ''; drawSide();
    },
    'save-groups': async () => {
      const p = person(S.sel);
      if (String(S.F.newGroup || '').trim()) throw Error('새 반 이름을 적었으면 ‘새 반 추가’를 먼저 누르세요.');
      const patch = changeFor(p, 'groups', S.F.groups || p.groups);
      if (!patch) { S.edit = null; drawSide(); return; }
      await apply([patch], () => '반을 바꿨습니다.');
    },
    status: async to => {
      const p = person(S.sel), patch = changeFor(p, to);
      if (!patch) { S.confirm = null; drawSide(); return; }
      if (S.code?.person === p.id) S.code = null;
      await apply([patch], () => p.name + ' 학생을 ' + (to === 'active' ? '재원으로 돌렸습니다.' : STATUS[to] + ' 처리했습니다.'));
    },
    'add-check': () => { S.add.rows = checkAdd(); S.add.allowNew = false; drawSide(); },
    'add-save': async () => {
      const c = checkAdd(); S.add.rows = c;
      const rows = c.rows.filter(r => !r.bad);
      if (c.bad || !rows.length || rows.length > 200 || (c.fresh.length && !S.add.allowNew)) { drawSide(); throw Error('미리 보기를 다시 확인하세요.'); }
      try { await api('save', {rows: rows.map(r => ({name: r.name, phone: r.phone, groups: r.groups}))}); }
      catch (e) { throw Error(e.message + ' 다른 선생님 명단에 이미 있는 학생이 섞여 있으면 저장되지 않습니다.'); }
      S.add = {text: '', rows: null, allowNew: false}; S.F = {};
      say(rows.length + '명 저장했습니다. 학생이 가입하면 가입 요청에 뜹니다.'); await reload();
    },
    'bulk-refresh': () => drawSide(),
    'bulk-save': async () => {
      const {edits} = bulkEdits(); if (!edits.length) return;
      await apply(edits, n => n + '명 변경했습니다.');
      S.chosen.clear(); setMode(pc ? 'add' : null); drawAll();
    },
    print: () => {
      document.body.classList.add('p2-printing');
      addEventListener('afterprint', () => document.body.classList.remove('p2-printing'), {once: true});
      window.print();
    },
    copy: async () => { try { await navigator.clipboard.writeText(joinUrl()); say('주소를 복사했습니다.'); } catch { say('복사하지 못했습니다. 쪽지의 주소를 길게 눌러 복사하세요.'); } },
  });

  // 입력값은 상태에 담아 둔다. 고르는 칸(select·체크)만 화면을 다시 그린다.
  view.oninput = e => {
    const t = e.target;
    if (t.id === 'p2-find') { S.q = t.value; drawList(); return; }
    if (t.id === 'p2-paste') { S.add.text = t.value; return; }
    if (t.dataset.f && t.type !== 'checkbox' && t.tagName !== 'SELECT') S.F[t.dataset.f] = t.value;
  };
  view.onchange = e => {
    const t = e.target;
    if (t.dataset.pick) { t.checked ? S.chosen.add(t.dataset.pick) : S.chosen.delete(t.dataset.pick); if (S.mode === 'bulk' && !S.chosen.size) setMode('add'); drawList(); if (S.mode === 'bulk') drawSide(); return; }
    if (t.dataset.g) { const p = person(S.sel), g = new Set(S.F.groups || p.groups); t.checked ? g.add(t.dataset.g) : g.delete(t.dataset.g);
      if (t.checked && !special(t.dataset.g)) for (const c of [...g]) if (c !== t.dataset.g && !special(c)) { g.delete(c); const b = [...view.querySelectorAll('[data-g]')].find(x => x.dataset.g === c); if (b) b.checked = false; }   // 정규반은 하나만
      S.F.groups = [...g]; return; }
    if (t.dataset.f === 'allowNew') { S.add.allowNew = t.checked; drawSide(); return; }
    if (t.dataset.f && t.tagName === 'SELECT') { S.F[t.dataset.f] = t.value; if (S.mode === 'add') S.add.rows = null; drawSide(); }
  };
  view.onkeydown = e => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    const f = e.target.dataset.f, b = f === 'name' ? 'save-name' : f === 'phone' ? 'save-phone' : f === 'newGroup' ? 'add-group' : f === 'toNew' ? 'bulk-refresh' : '';
    if (b) { e.preventDefault(); view.querySelector('[data-do="' + b + '"]')?.click(); }
  };

  drawAll();
  pollTimer = setInterval(poll, 4000);
}
