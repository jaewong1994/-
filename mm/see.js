// 원장용 학생 화면 보기(/mm/?see=<학생 id>). tc_see.js가 iframe으로 연다. 로그인은 원장 것 그대로이고 학생 토큰은 만들지 않는다.
// 읽기는 서버 mm_see가 그 학생 자리에서 실행하고 되돌린다. 쓰기는 서버가 막는다.
const id = new URLSearchParams(location.search).get('see') || '';
export const SEE = /^[0-9a-f-]{36}$/.test(id) ? id : '';
export const SEE_ONLY = '보기 전용이에요. 학생 화면에서만 할 수 있어요.';
// 이 창이 남기는 값(답안 임시 저장·개념서 목록 등)은 메모리에만 둔다. 원장 로그인 값만 진짜 저장소를 쓴다.
if (SEE) {
  const P = Storage.prototype, {getItem, setItem, removeItem} = P, mem = new Map(), real = k => /^(mm\.school|mm\.keep$|mm\.shared$|sb-)/.test(k);
  P.getItem = function (k) { return real(String(k)) ? getItem.call(this, k) : mem.get(String(k)) ?? null; };
  P.setItem = function (k, v) { if (real(String(k))) setItem.call(this, k, v); else mem.set(String(k), String(v)); };
  P.removeItem = function (k) { if (real(String(k))) removeItem.call(this, k); else mem.delete(String(k)); };
}
export const seeClient = sb => ({auth: sb.auth, storage: sb.storage,
  rpc: (fn, a = {}) => sb.rpc('mm_see', {op: 'call', data: {person: SEE, fn, op: a.op ?? a.operation, data: a.data ?? a.entry ?? {}}})});
