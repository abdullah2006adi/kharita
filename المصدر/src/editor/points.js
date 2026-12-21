// قائمة نقاط الطريق أو النفق المحدَّد (بجانب شريط الأدوات): النقاط مرقّمة من 1 بترتيبها على المسار، ولكلٍّ ارتفاعها (يُكتب رقمه).
// الضغط على الرقم يحدّد النقطة، ومع Ctrl يضيفها إلى المحدَّدة أو يزيلها، ومع Shift يحدّد ما بينها وبين المحدَّدة — والمحدَّدة معاً تُرفع
// وتُسحب في العالم معاً. و«تدرّج الارتفاع»: نقطة بدء بارتفاعها ونقطة انتهاء بارتفاعها، فيتدرّج ارتفاع ما بينهما على طول المسار (ميلٌ ثابت)
import { ed } from './core.js';
import { el, icon, clear, toast } from './dom.js';
import { touch, commit, selPts, setPts, layerHidden } from './actions.js';
import { panelOpen } from './panels.js';
import { clamp, r2, tunnelPoints } from '../kit/index.js';

let host = null, mini = false, rows = [], sig = '', last = null;
const grad = { a: 1, b: 2, ha: 0, hb: 0 };
const KEY = 'kharita-points-mini';

/** المحدَّد الذي تُعرض نقاطه: طريق (غير مدمج بمساحة) أو نفق، وحده، في غير «جرّب الخريطة» والممحاة */
function target() {
  const e = ed.sel;
  if (!e || ed.group.length || ed.playing || ed.tool === 'erase' || layerHidden(e)) return null;
  if (ed.selKind === 'roads' && e.points && !e.merge) return { e, kind: 'roads', lo: 0, hi: 80, title: 'نقاط الطريق', what: 'الطريق' };
  if (ed.selKind === 'walls' && e.tunnel) { if (!e.points) e.points = tunnelPoints(e).map((p) => p.slice()); return { e, kind: 'walls', lo: -2000, hi: 2000, title: 'نقاط النفق', what: 'أرضية النفق' }; }
  return null;
}
/** المسافة على المسار من النقطة الأولى إلى كل نقطة (أفقياً، على الخط بين النقاط) */
function dists(P) { const d = [0]; for (let k = 1; k < P.length; k++) d.push(d[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][2] - P[k - 1][2])); return d; }

/** الضغط على رقم نقطة في القائمة */
function pickRow(i, ev) {
  let S = selPts();
  if (ev.ctrlKey || ev.metaKey) { const k = S.indexOf(i); if (k >= 0) { if (S.length > 1) S.splice(k, 1); } else S.push(i); setPts(S, S.includes(i) ? i : S[S.length - 1]); return; }
  if (ev.shiftKey && ed.selPoint >= 0) { const a = Math.min(ed.selPoint, i), b = Math.max(ed.selPoint, i), L = []; for (let k = a; k <= b; k++) L.push(k); setPts(L, i); return; }
  setPts([i], i);
}
/** يكتب ارتفاع نقطة واحدة من القائمة */
function setHeight(T, i, inp) {
  const v = parseFloat(inp.value);
  if (!isFinite(v)) { inp.value = r2(T.e.points[i][1]); return; }
  T.e.points[i][1] = clamp(r2(v), T.lo, T.hi); inp.value = T.e.points[i][1];
  touch(T.e, T.kind); commit(); ed.emit('select');
}
/** تدرّج الارتفاع بين نقطتين: كل نقطة بينهما ارتفاعها على الخط المستقيم بين ارتفاعَي الطرفين بحسب بُعدها على المسار */
function applyGrad(T) {
  const P = T.e.points; let a = grad.a - 1, b = grad.b - 1, ha = grad.ha, hb = grad.hb;
  if (!(a >= 0 && b >= 0 && a < P.length && b < P.length) || a === b) { toast('اختر نقطتين مختلفتين: نقطة البدء ونقطة الانتهاء'); return; }
  if (!isFinite(ha) || !isFinite(hb)) { toast('اكتب ارتفاع نقطة البدء وارتفاع نقطة الانتهاء'); return; }
  if (a > b) { [a, b] = [b, a]; [ha, hb] = [hb, ha]; }
  ha = clamp(ha, T.lo, T.hi); hb = clamp(hb, T.lo, T.hi);
  const d = dists(P), L = d[b] - d[a] || 1;
  for (let k = a; k <= b; k++) P[k][1] = clamp(r2(ha + (hb - ha) * (d[k] - d[a]) / L), T.lo, T.hi);
  touch(T.e, T.kind); commit();
  const R = []; for (let k = a; k <= b; k++) R.push(k);
  setPts(R, b);
  const pc = d[b] - d[a] > 0.5 ? Math.abs(hb - ha) / (d[b] - d[a]) * 100 : 0;
  toast('تدرّج ارتفاع النقاط من ' + (a + 1) + ' إلى ' + (b + 1) + ': من ' + r2(ha) + ' م إلى ' + r2(hb) + ' م على ' + Math.round(d[b] - d[a]) + ' م (ميل ' + r2(pc) + '%)');
}

function render() {
  const T = target();
  if (!T || panelOpen()) { host.style.display = 'none'; rows = []; last = null; return; }
  const e = T.e, P = e.points, S = selPts();
  host.style.display = '';
  // التدرّج: يبدأ من أول المحدَّدة وينتهي بآخرها (أو من أول الطريق إلى آخره)، بارتفاعيهما الحاليين — ما لم يتغيّر شيء منذ كتبتها
  const s2 = e._id + '|' + P.length + '|' + S.join(',');
  if (s2 !== sig || last !== e) {
    sig = s2; last = e;
    grad.a = S.length >= 2 ? S[0] + 1 : 1; grad.b = S.length >= 2 ? S[S.length - 1] + 1 : P.length;
    grad.ha = P[grad.a - 1][1]; grad.hb = P[grad.b - 1][1];
  }
  clear(host); rows = []; host.classList.toggle('locked', !!e._lock);   // المقفلة: النقاط تُرى وتُحدَّد، والارتفاعات للقراءة فقط
  host.append(el('div', { class: 'pts-head', onclick: () => { mini = !mini; try { localStorage.setItem(KEY, mini ? '1' : ''); } catch (er) { /* */ } render(); fit(); } },
    el('span', { class: 'pts-ic', html: icon('list-numbers') }), el('b', { text: T.title }), el('span', { class: 'cnt', text: P.length }),
    el('span', { class: 'pts-car', title: mini ? 'أظهر القائمة' : 'صغّر القائمة', html: icon(mini ? 'caret-down' : 'caret-up') })));
  if (mini) return;
  if (e._lock) host.append(el('div', { class: 'pts-lock', text: 'مقفلة: النقاط للعرض فقط — افتح قفلها من نافذة الطبقات لتعدّلها' }));
  host.append(el('div', { class: 'pts-note', text: 'اضغط رقم النقطة لتحديدها · مع Ctrl تضيف نقطة أو تزيلها · مع Shift ما بينهما · والارتفاع يُكتب في خانته' + (T.kind === 'walls' ? ' · ارتفاع أرضية النفق هنا فوق قاعدته («الرفع عن الأرض» في الشريط أسفل الشاشة)' : '') }));
  const list = el('div', { class: 'pts-list' });
  P.forEach((p, i) => {
    const inp = el('input', { type: 'number', dir: 'ltr', step: 0.5, min: T.lo, max: T.hi, value: r2(p[1]), title: 'ارتفاع ' + T.what + ' عند النقطة ' + (i + 1) + ' (بالمتر) — اكتب رقماً ثم Enter',
      onchange: () => setHeight(T, i, inp), onkeydown: (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') inp.blur(); } });
    const row = el('div', { class: 'pts-row' + (S.includes(i) ? ' on' : '') + (i === ed.selPoint ? ' main' : '') },
      el('button', { class: 'pts-n', title: 'النقطة ' + (i + 1) + (i === 0 ? ' (بداية المسار)' : i === P.length - 1 ? ' (نهاية المسار)' : ''), onclick: (ev) => pickRow(i, ev), text: i + 1 }),
      el('span', { class: 'pts-l', text: 'الارتفاع' }), inp, el('span', { class: 'pts-u', text: 'م' }));
    list.append(row); rows.push(inp);
  });
  host.append(list);
  // تدرّج الارتفاع
  const opts = (v) => P.map((_, k) => el('option', { value: k + 1, selected: k + 1 === v ? true : null, text: k + 1 }));
  const num = (key) => el('input', { type: 'number', dir: 'ltr', step: 0.5, min: T.lo, max: T.hi, value: r2(grad[key]), oninput: (ev) => { grad[key] = parseFloat(ev.target.value); }, onkeydown: (ev) => ev.stopPropagation() });
  const pickA = el('select', { title: 'نقطة البدء', onkeydown: (ev) => ev.stopPropagation(), onchange: (ev) => { grad.a = +ev.target.value; grad.ha = P[grad.a - 1][1]; render(); } }, opts(grad.a));
  const pickB = el('select', { title: 'نقطة الانتهاء', onkeydown: (ev) => ev.stopPropagation(), onchange: (ev) => { grad.b = +ev.target.value; grad.hb = P[grad.b - 1][1]; render(); } }, opts(grad.b));
  host.append(el('div', { class: 'pts-grad' },
    el('div', { class: 'pts-gt' }, el('span', { html: icon('chart-line-up') }), 'تدرّج الارتفاع'),
    el('div', { class: 'pts-gl' }, el('span', { text: 'من النقطة' }), pickA, el('span', { text: 'بارتفاع' }), num('ha'), el('span', { text: 'م' })),
    el('div', { class: 'pts-gl' }, el('span', { text: 'إلى النقطة' }), pickB, el('span', { text: 'بارتفاع' }), num('hb'), el('span', { text: 'م' })),
    el('button', { class: 'chip act go pts-go', title: 'كل نقطة بين البدء والانتهاء يصير ارتفاعها متدرّجاً بينهما بحسب بُعدها على المسار', onclick: () => applyGrad(T) }, el('span', { html: icon('check') }), 'طبّق التدرّج')));
  const on = host.querySelector('.pts-row.main'); if (on) on.scrollIntoView({ block: 'nearest' });
}
/** ارتفاع القائمة: لا تنزل إلى شريط الخصائص أسفل الشاشة */
function fit() {
  if (!host || host.style.display === 'none') return;
  const b = document.getElementById('bottom'), top = host.getBoundingClientRect().top;
  const lim = b && b.offsetHeight ? b.getBoundingClientRect().top - 10 : innerHeight - 12;
  host.style.maxHeight = Math.max(160, lim - top) + 'px';
}
/** بعد سحب نقطة أو رفعها: تُحدَّث الأرقام في مكانها (لا تُعاد القائمة فيضيع ما يُكتب) */
function soft() {
  const T = target(); if (!T || !rows.length) { render(); fit(); return; }
  if (T.e.points.length !== rows.length || last !== T.e) { render(); fit(); return; }
  T.e.points.forEach((p, i) => { const inp = rows[i]; if (inp && document.activeElement !== inp) inp.value = r2(p[1]); });
}

export function initPoints() {
  host = el('div', { id: 'pts', style: 'display:none' }); document.body.append(host);
  try { mini = localStorage.getItem(KEY) === '1'; } catch (er) { /* */ }
  host.addEventListener('pointerdown', (e) => e.stopPropagation());
  host.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  const again = () => { render(); requestAnimationFrame(fit); };
  for (const ev of ['select', 'map', 'tool', 'play', 'panel']) ed.on(ev, again);
  ed.on('touch', soft);
  addEventListener('resize', fit);
}
