// 시험지 PDF에서 문항 원문을 잘라 그린다(구 papers.js를 그대로 옮김). 오답노트 PDF는 A4 2단.
import {fileLink} from './school.js';
let reader, writer; const docs = new Map();
async function pdfjs() { if (!reader) reader = import('./lib/pdf.mjs').then(m => { m.GlobalWorkerOptions.workerSrc = '/mm/lib/pdf.worker.mjs'; return m; }); return reader; }
export async function pdflib() { if (!writer) writer = new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/mm/lib/pdf-lib.min.js'; s.onload = () => ok(window.PDFLib); s.onerror = no; document.head.append(s); }); return writer; }
// suppliedUrl: 주소 글자, 바이트(Uint8Array), 또는 둘 중 하나를 돌려주는 함수(캐시에서 읽기)
export async function loadPdf(path, suppliedUrl) {
  if (!docs.has(path)) docs.set(path, (async () => { const m = await pdfjs(); const src = typeof suppliedUrl === 'function' ? await suppliedUrl() : suppliedUrl; return m.getDocument({...(src && typeof src !== 'string' ? {data: src} : {url: src || await fileLink(path)}), isEvalSupported: false, useSystemFonts: true}).promise; })().catch(e => { docs.delete(path); throw e; }));
  return docs.get(path);
}
export function clearPdfs() { for (const doc of docs.values()) doc.then(x => x.destroy()).catch(() => {}); docs.clear(); }
export async function drawCrop(canvas, pdf, n, box = [0, 0, 1, 1], target = 750, most = 3) {
  const page = await pdf.getPage(n), unit = page.getViewport({scale: 1}), width = Math.max(.02, box[2] - box[0]) * unit.width;
  const scale = Math.min(most, target / width), v = page.getViewport({scale});
  canvas.width = Math.ceil(width * scale); canvas.height = Math.max(1, Math.ceil((box[3] - box[1]) * v.height));
  await page.render({canvasContext: canvas.getContext('2d'), canvas, viewport: v, transform: [1, 0, 0, 1, -box[0] * v.width, -box[1] * v.height], background: '#fff'}).promise;
}
// 아래 풀이 여백을 잘라 낸다. 단 나눔 선처럼 위아래로 길게 이어진 열은 세지 않고, 마지막 글자·그림 아래로 여유를 둔다.
export function trimBottom(canvas) {
  const w = canvas.width, h = canvas.height, ctx = canvas.getContext('2d', {willReadFrequently: true}), px = ctx.getImageData(0, 0, w, h).data;
  const dark = (x, y) => { const i = (y * w + x) * 4; return px[i] < 236 || px[i + 1] < 236 || px[i + 2] < 236; };
  const rule = new Uint8Array(w);
  for (let x = 0; x < w; x++) { let n = 0; for (let y = 0; y < h; y += 4) if (dark(x, y)) n++; if (n > h / 4 * .8) rule[x] = 1; }
  let last = -1;
  for (let y = h - 1; y >= 0 && last < 0; y--) for (let x = 0; x < w; x++) if (!rule[x] && dark(x, y)) { last = y; break; }
  const keep = Math.min(h, last + 1 + Math.round(w * .05));
  if (last < 0 || keep >= h) return;
  const kept = ctx.getImageData(0, 0, w, keep); canvas.height = keep; ctx.putImageData(kept, 0, 0);
}
async function phoneImage(canvas, r) {
  const img = new Image(); img.crossOrigin = 'anonymous'; img.src = await fileLink(r.owner + '/' + r.exam + '/q' + r.n + '.png'); await img.decode();
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight; canvas.getContext('2d').drawImage(img, 0, 0);
}
async function paint(canvas, r, target) {
  if (r.original.phone && r.n) { try { return await phoneImage(canvas, r); } catch {} }   // 휴대폰 폭 그림이 없으면 시험지에서 오린다
  await drawCrop(canvas, await loadPdf(r.owner + '/' + r.exam + '/paper.pdf'), r.original.page, r.original.box, target, 8);
  trimBottom(canvas);
}
// 화면에 붙은 캔버스: 화면 폭 × 기기 배율로 그리고 여백을 자르고 '크게 보기'를 붙인다. 떠 있는 캔버스(PDF 만들기): 전과 같다.
export async function original(canvas, r) {
  if (!r.original?.box) throw Error('이 문항은 원문 그림이 없어요.');
  if (!canvas.isConnected) return drawCrop(canvas, await loadPdf(r.owner + '/' + r.exam + '/paper.pdf'), r.original.page, r.original.box);
  const css = canvas.clientWidth || canvas.parentElement?.clientWidth || 360;
  await paint(canvas, r, r.target || Math.min(1400, Math.round(css * (window.devicePixelRatio || 1))));
  if (canvas.nextElementSibling?.classList.contains('st-bigb')) return;
  const b = Object.assign(document.createElement('button'), {type: 'button', className: 'st-bigb', textContent: '크게 보기'});
  if (r.n) b.setAttribute('aria-label', r.n + '번 크게 보기');
  b.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); bigView(r, b); };
  canvas.after(b);
}
// 크게 보기: 화면 확대가 막혀 있어 여기서만 두 손가락·두 번 누르기·단추로 키운다.
function bigView(r, from) {
  const d = document.createElement('dialog'); d.className = 'st-big'; d.setAttribute('aria-label', (r.n ? r.n + '번 ' : '') + '크게 보기');
  d.innerHTML = '<div class="st-big-pan"><canvas></canvas></div><div class="st-big-bar"><button type="button" data-z="-1" aria-label="작게">−</button><button type="button" data-z="1" aria-label="크게">＋</button><button type="button" data-z="0">닫기</button></div>';
  document.body.append(d); d.showModal();
  const pan = d.firstChild, c = pan.firstChild, fit = pan.clientWidth; let k = 1, drawn = 0, wait;
  const sharp = async () => { const want = Math.min(2800, Math.round(fit * k * (window.devicePixelRatio || 1))); if (want <= drawn) return; drawn = want; const next = document.createElement('canvas'); await paint(next, r, want); if (!d.open || drawn !== want) return; c.width = next.width; c.height = next.height; c.getContext('2d').drawImage(next, 0, 0); };
  const zoom = (to, x = pan.clientWidth / 2, y = pan.clientHeight / 2) => {
    const old = k; k = Math.max(1, Math.min(4, to)); const px = (pan.scrollLeft + x) / old, py = (pan.scrollTop + y) / old;
    c.style.width = fit * k + 'px'; pan.scrollLeft = px * k - x; pan.scrollTop = py * k - y; clearTimeout(wait); wait = setTimeout(() => sharp().catch(() => {}), 180);
  };
  const gap = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  let pinch = null, tap = 0;
  pan.addEventListener('touchstart', e => { if (e.touches.length === 2) pinch = {g: gap(e.touches), k}; }, {passive: true});
  pan.addEventListener('touchmove', e => { if (!pinch || e.touches.length !== 2) return; e.preventDefault(); zoom(pinch.k * gap(e.touches) / pinch.g, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2); }, {passive: false});
  pan.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
  pan.addEventListener('click', e => { const now = Date.now(); if (now - tap < 320) { zoom(k > 1.2 ? 1 : 2.2, e.clientX, e.clientY); tap = 0; } else tap = now; });
  d.addEventListener('click', e => { const z = e.target.dataset?.z; if (z === '0') d.close(); else if (z) zoom(k * (z === '1' ? 1.4 : 1 / 1.4)); });
  const leave = () => d.close(); window.addEventListener('hashchange', leave);
  d.addEventListener('close', () => { clearTimeout(wait); window.removeEventListener('hashchange', leave); d.remove(); if (from?.isConnected) from.focus({preventScroll: true}); });
  c.style.width = fit + 'px'; sharp().catch(() => d.close());
}
export function saveBlob(bytes, name) { const url = URL.createObjectURL(new Blob([bytes], {type: 'application/pdf'})); const a = Object.assign(document.createElement('a'), {href: url, download: name}); a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); }
// 빠른정답 한 장(A4). 한글 글꼴을 PDF에 싣지 않으려고 캔버스에 그려 넣는다. rows: [{n, format, answer}]
export async function answerPDF(title, rows) {
  const {PDFDocument} = await pdflib(), k = 3, c = document.createElement('canvas'), g = c.getContext('2d'), F = '"Gothic A1", sans-serif';
  c.width = 595 * k; c.height = 842 * k;
  await Promise.all(['700 20px ' + F, '500 12px ' + F].map(f => document.fonts.load(f, title + '빠른정답0123456789①'))).catch(() => {});
  g.scale(k, k); g.fillStyle = '#fff'; g.fillRect(0, 0, 595, 842); g.fillStyle = '#111'; g.textBaseline = 'alphabetic';
  let size = 18; do g.font = '700 ' + size + 'px ' + F; while (g.measureText(title).width > 440 && --size > 10);
  g.fillText(title, 40, 62); g.font = '700 13px ' + F; g.textAlign = 'right'; g.fillText('빠른정답', 555, 62); g.fillRect(40, 74, 515, 1.2);
  const cols = 5, w = 515 / cols, rowsN = Math.ceil(rows.length / cols), h = Math.min(38, 690 / rowsN); g.textAlign = 'center';
  rows.forEach((r, i) => {
    const x = 40 + i % cols * w, y = 92 + Math.floor(i / cols) * h; g.fillStyle = '#eef0f2'; g.fillRect(x, y, 34, h); g.strokeStyle = '#8b929b'; g.lineWidth = .6; g.strokeRect(x, y, w, h);
    g.fillStyle = '#444'; g.font = '500 12px ' + F; g.fillText(r.n, x + 17, y + h / 2 + 4.5); g.fillStyle = '#111'; g.font = '700 ' + (r.format === 'choice' ? 17 : 15) + 'px ' + F; g.fillText(r.format === 'choice' ? '①②③④⑤'[r.answer - 1] : String(r.answer).replace('-', '−'), x + 34 + (w - 34) / 2, y + h / 2 + 5.5);
  });
  const out = await PDFDocument.create(), page = out.addPage([595, 842]); page.drawImage(await out.embedPng(c.toDataURL('image/png')), {x: 0, y: 0, width: 595, height: 842});
  return out.save();
}
export async function notebookPDF(rows) {
  const {PDFDocument, rgb} = await pdflib(), out = await PDFDocument.create(); let page, col = 0, y = 0;
  for (const row of rows) {
    if (!row.original?.box) continue;
    const canvas = document.createElement('canvas'); await original(canvas, row); const image = await out.embedPng(canvas.toDataURL('image/png'));
    const h = Math.min(475, 245 * image.height / image.width), cell = Math.max(303, h + 116);
    if (!page || y + cell > 770) { if (!page || col === 1) { page = out.addPage([595, 842]); col = 0; page.drawLine({start: {x: 297, y: 55}, end: {x: 297, y: 800}, thickness: .45, color: rgb(.84, .84, .82)}); } else col = 1; y = 0; }
    const x = col ? 315 : 34; page.drawImage(image, {x, y: 800 - y - h, width: Math.min(245, h * image.width / image.height), height: h}); y += cell;
  }
  if (!page) throw Error('PDF로 만들 원문 그림이 없어요.');
  return out.save();
}
