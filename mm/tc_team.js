// 강사 A안 · 계정(#team): 원장 = 강사 계정 만들기·이름·비밀번호 초기화·정지/복구·배부 쪽지, 강사 = 내 계정.
// 계정 만들기·초기화·정지는 Edge quick-action(원장 전용), 목록·이름은 mm_staff_accounts. 비밀번호는 저장하지 않고 쪽지에 한 번만 보인다.
import {esc, say, events, form, rpc, session, who, refreshMe, go} from './school.js';

const DOMAIN = '@epsilon.local';
const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';   // 헷갈리는 글자(l·1·o·0·i) 뺌
const loginUrl = () => location.origin + '/mm/#staff-login';
const tb = (label, action, cls = '') => '<button type="button" class="tb ' + cls + '" data-do="' + esc(action) + '">' + esc(label) + '</button>';
const staff = (op, data = {}) => rpc('mm_staff_accounts', op, data);

export function newPassword(n = 8) {
  const v = crypto.getRandomValues(new Uint32Array(n));
  let s = '';
  for (const x of v) s += ALPHA[x % ALPHA.length];
  return /[0-9]/.test(s) && /[a-z]/.test(s) ? s : newPassword(n);
}
const QA_ERR = {director_required: '원장 계정이 필요합니다.', director_protected: '원장 계정은 바꿀 수 없습니다.', invalid_request: '입력을 확인하세요.',
  account_not_found: '계정을 찾지 못했습니다. 목록을 다시 여세요.', account_inactive: '지금 계정은 쓸 수 없습니다.', authentication_required: '다시 로그인하세요.'};
async function quick(body) {
  const {data, error} = await session().functions.invoke('quick-action', {body});
  if (error && !data) {
    let code = '';
    try { code = (await error.context?.json?.())?.code || ''; } catch {}
    throw Error(QA_ERR[code] || '계정 서버에 연결하지 못했습니다. 잠시 뒤 다시 누르세요.');
  }
  if (data?.ok === false && QA_ERR[data.code]) throw Error(QA_ERR[data.code]);
  return data || {};
}

function passwordForm(fresh) {
  return '<section class="p2-sec"><h2 class="h2">내 비밀번호 바꾸기</h2>'
    + (fresh ? '<p class="p2-note" role="note">처음 받은 비밀번호를 쓰고 있습니다. 새 비밀번호로 바꾸세요.</p>' : '')
    + '<form id="p2-pw" class="p2-form"><label class="p2-f">새 비밀번호 (8자 이상)<input name="password" type="password" minlength="8" maxlength="72" autocomplete="new-password" required></label>'
    + '<label class="p2-f">한 번 더<input name="again" type="password" minlength="8" maxlength="72" autocomplete="new-password" required></label>'
    + '<div class="p2-do"><button type="submit" class="tb h40">바꾸기</button></div></form></section>';
}
function bindPassword() {
  form('p2-pw', async b => {
    if (b.password.length < 8) throw Error('비밀번호는 8자 이상이어야 합니다.');
    if (b.password !== b.again) throw Error('두 비밀번호가 다릅니다.');
    const {error} = await session().auth.updateUser({password: b.password});
    if (error) throw Error(/reauth|nonce/i.test(error.message || '') ? '보안을 위해 다시 로그인한 뒤 바꾸세요.' : '비밀번호를 바꾸지 못했습니다. 다시 눌러 주세요.');
    await staff('password-changed');
    await refreshMe();
    say('비밀번호를 바꿨습니다.');
    go('team');
  });
}

export async function render(view, page, ctx) {
  const {alive, lay, director} = ctx, me = who().me || {};
  const wrap = body => '<div class="p2 ' + (lay === 'pc' ? 'lay-pc' : 'lay-phone') + '">' + body + '</div>';
  if (!director) {
    view.innerHTML = wrap('<div class="p2-head"><h1>내 계정</h1><span class="sum">' + esc(me.name || '이름 없음') + ' · 아이디 <b>' + esc(me.login || '') + '</b></span></div>'
      + '<div class="p2-cols"><div class="p2-right">' + passwordForm(me.fresh) + '<p class="lab">이름이 틀렸거나 비밀번호를 잊었으면 원장에게 말하세요. 원장이 고치거나 새 비밀번호 쪽지를 줍니다.</p></div></div>');
    bindPassword();
    return;
  }
  const S = {rows: [], slip: null, edit: null, editValue: '', confirm: null, draft: newPassword()};
  const load = async () => { S.rows = await staff('list'); };
  await load(); if (!alive()) return;
  const row = id => S.rows.find(r => r.id === id);
  const state = r => r.suspended ? '<span class="is-bad">정지</span>' : r.fresh ? '<span class="is-warn">초기 비밀번호</span>' : '사용 중';

  view.innerHTML = wrap('<div class="p2-head"><h1>계정</h1><span class="sum" id="p2-sum"></span></div>'
    + '<div class="p2-cols"><div class="p2-left"><section class="p2-sec"><h2 class="h2">강사 계정</h2><div id="p2-rows"></div></section></div>'
    + '<div class="p2-right"><div id="p2-slip"></div>'
    + '<section class="p2-sec"><h2 class="h2">새 강사 만들기</h2><form id="p2-new" class="p2-form">'
    + '<label class="p2-f">이름<input name="name" maxlength="20" required autocomplete="off" placeholder="예: 김수학T"></label>'
    + '<label class="p2-f">아이디 앞부분 (영문, 비우면 tc)<input name="prefix" maxlength="20" pattern="[A-Za-z][A-Za-z0-9_\\-]*" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="kim"></label>'
    + '<p class="lab">아이디는 앞부분 뒤에 번호가 붙습니다(kim001). 초기 비밀번호는 자동으로 만들어 쪽지에 한 번만 보여 줍니다.</p>'
    + '<div class="p2-do"><button type="submit" class="tb h40">만들고 쪽지 보기</button></div></form></section>'
    + passwordForm(me.fresh) + '</div></div>');

  function drawRows() {
    const t = S.rows.filter(r => r.role === 'teacher');
    view.querySelector('#p2-sum').innerHTML = '강사 <b>' + t.length + '</b>명 · 정지 <b>' + t.filter(r => r.suspended).length + '</b> · 초기 비밀번호 그대로 <b>' + t.filter(r => r.fresh && !r.suspended).length + '</b>';
    view.querySelector('#p2-rows').innerHTML = '<div class="wrap"><table class="t p2-t"><thead><tr><th>이름</th><th>아이디</th><th>상태</th><th>담당</th><th>시험</th><th>관리</th></tr></thead><tbody>'
      + S.rows.map(r => {
        const teacher = r.role === 'teacher', label = r.name || r.login;
        const name = S.edit === r.id
          ? '<span class="p2-inline"><input data-name="' + esc(r.id) + '" maxlength="20" value="' + esc(S.editValue) + '" aria-label="강사 이름" placeholder="이름">' + tb('저장', 'name-save:' + r.id) + tb('취소', 'name-edit:', 'ghost') + '</span>'
          : '<b>' + esc(r.name || '이름 없음') + '</b>' + (teacher ? '' : ' <span class="lab">원장</span>') + (r.id === me.id ? ' <span class="lab">나</span>' : '');
        let act = '';
        if (S.confirm?.id === r.id) {
          const k = S.confirm.kind;
          act = '<span class="p2-ask">' + esc(k === 'reset' ? label + ' 강사의 비밀번호를 새로 만듭니다. 지금 비밀번호는 못 쓰게 됩니다.' : k === 'suspend' ? label + ' 강사 계정을 정지합니다. 학생·시험 기록은 그대로 둡니다.' : label + ' 강사 계정을 다시 엽니다.') + '</span> '
            + tb(k === 'reset' ? '새 비밀번호 만들기' : k === 'suspend' ? '정지' : '복구', 'do:' + k + ':' + r.id) + tb('취소', 'ask:', 'ghost');
        } else if (teacher && S.edit !== r.id) {
          act = tb('이름', 'name-edit:' + r.id, 'ghost') + tb('비밀번호 초기화', 'ask:reset:' + r.id, 'ghost') + tb(r.suspended ? '복구' : '정지', 'ask:' + (r.suspended ? 'restore:' : 'suspend:') + r.id, 'ghost');
        }
        return '<tr><td>' + name + '</td><td class="num">' + esc(r.login || '') + '</td><td>' + state(r) + '</td><td>' + (teacher ? '<span class="num">' + r.students + '</span>명 · <span class="num">' + r.groups + '</span>반' : '') + '</td><td class="num">' + (r.exams || 0) + '</td><td class="p2-acts">' + act + '</td></tr>';
      }).join('') + '</tbody></table></div>'
      + '<p class="lab p2-foot">계정은 지우지 않습니다. 그만둔 강사는 정지하세요. 비밀번호는 저장하지 않으므로 잊으면 초기화해 새 쪽지를 줍니다.</p>';
  }
  function drawSlip() {
    const s = S.slip, box = view.querySelector('#p2-slip');
    box.innerHTML = s ? '<section class="p2-sec"><div class="p2-print p2-slip" aria-label="로그인 쪽지"><h2>MM 강사 계정</h2><dl>'
      + '<dt>이름</dt><dd>' + esc(s.name || '') + '</dd><dt>아이디</dt><dd class="num"><b id="p2-slip-login">' + esc(s.login) + '</b></dd>'
      + '<dt>' + (s.reset ? '새 비밀번호' : '초기 비밀번호') + '</dt><dd class="num"><b class="p2-pwtext" id="p2-slip-pw">' + esc(s.password) + '</b></dd><dt>주소</dt><dd class="num">' + esc(loginUrl().replace(/^https?:\/\//, '')) + '</dd></dl>'
      + '<p>‘선생님 로그인’에서 아이디만 넣으면 됩니다. 처음 들어온 뒤 ‘내 계정’에서 비밀번호를 바꾸세요.</p></div>'
      + '<p class="lab p2-noprint">이 비밀번호는 지금만 보입니다. 닫기 전에 인쇄하거나 복사해 전달하세요.</p>'
      + '<div class="p2-do p2-noprint">' + tb('인쇄', 'print', 'h40') + tb('복사', 'copy', 'ghost h40') + tb('닫기', 'close-slip', 'ghost h40') + '</div></section>' : '';
  }
  const draw = () => { drawRows(); drawSlip(); };

  events(view, {
    'name-edit': id => { S.edit = id || null; S.editValue = row(id)?.name || ''; S.confirm = null; drawRows(); view.querySelector('[data-name]')?.focus(); },
    'name-save': async id => {
      const name = (view.querySelector('[data-name="' + id + '"]')?.value || '').trim();
      if (!name || name.length > 20) throw Error('이름은 1~20자로 적습니다.');
      await staff('name', {id, name});
      if (S.slip && S.slip.id === id) S.slip.name = name;
      S.edit = null; say('이름을 저장했습니다.'); await load(); if (alive()) draw();
    },
    ask: arg => { const [kind, id] = arg.split(':'); S.confirm = id ? {kind, id} : null; S.edit = null; drawRows(); },
    do: async arg => {
      const [kind, id] = arg.split(':'), r = row(id);
      if (kind === 'reset') {
        const password = newPassword(), out = await quick({action: 'reset_password', id, password});
        if (!out.password_changed) throw Error('비밀번호를 바꾸지 못했습니다. 다시 눌러 주세요.');
        S.slip = {id, name: r.name, login: r.login, password, reset: true};
        say('비밀번호를 새로 만들었습니다. 쪽지를 전달하세요.');
      } else {
        const stop = kind === 'suspend', out = await quick({action: kind, id});
        if (out.ok !== true || out.is_suspended !== stop) throw Error('계정 상태를 바꾸지 못했습니다. 목록을 다시 확인하세요.');
        say(stop ? '정지했습니다.' : '복구했습니다.');
      }
      S.confirm = null; await load(); if (alive()) { draw(); if (kind === 'reset') view.querySelector('#p2-slip').scrollIntoView({block: 'nearest'}); }
    },
    print: () => {
      document.body.classList.add('p2-printing');
      addEventListener('afterprint', () => document.body.classList.remove('p2-printing'), {once: true});
      window.print();
    },
    copy: async () => {
      const s = S.slip; if (!s) return;
      const text = 'MM 강사 계정\n이름: ' + (s.name || '') + '\n아이디: ' + s.login + '\n비밀번호: ' + s.password + '\n주소: ' + loginUrl() + '\n처음 들어온 뒤 내 계정에서 비밀번호를 바꾸세요.';
      try { await navigator.clipboard.writeText(text); say('쪽지 내용을 복사했습니다.'); } catch { say('복사하지 못했습니다. 인쇄하거나 화면을 보여 주세요.'); }
    },
    'close-slip': () => { S.slip = null; drawSlip(); },
  });
  view.onkeydown = e => { if (e.key === 'Enter' && e.target.dataset.name) { e.preventDefault(); view.querySelector('[data-do="name-save:' + e.target.dataset.name + '"]')?.click(); } };

  form('p2-new', async (b, f) => {
    const name = b.name.trim(), prefix = b.prefix.trim() || 'tc', password = S.draft;
    if (!name || name.length > 20) throw Error('이름은 1~20자로 적습니다.');
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,19}$/.test(prefix)) throw Error('아이디 앞부분은 영문으로 시작하는 20자 이하로 적습니다.');
    const out = await quick({role: 'teacher', count: 1, prefix, password});
    const made = (out.accounts || []).find(a => !a.error && typeof a.email === 'string');
    if (!made) throw Error('계정을 만들지 못했습니다. 목록에 같은 아이디가 생겼는지 확인하고 다시 누르세요.');
    const login = made.email.replace(DOMAIN, '');
    let id = null, named = false;
    try { id = (await staff('find', {login}))?.id || null; if (id) { await staff('name', {id, name}); named = true; } } catch {}
    try { await load(); } catch {}
    if (!alive()) return;
    id = id || S.rows.find(r => r.login === login)?.id || null;
    S.slip = {id, name, login, password}; S.draft = newPassword(); S.confirm = null;
    if (named) { S.edit = null; say(name + ' 계정을 만들었습니다. 쪽지를 전달하세요.'); }
    else { S.edit = id; S.editValue = name; say('계정은 만들었지만 이름을 저장하지 못했습니다. 표에서 ‘저장’을 한 번 더 누르세요.'); }
    f.reset(); draw();
    if (!named) view.querySelector('[data-name]')?.focus();
  });
  bindPassword();
  draw();
}
