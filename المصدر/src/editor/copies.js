// قائمة نسخ الجسم المكرَّر (بجانب شريط الأدوات، كقائمة نقاط الطريق والنفق): حين يُحدَّد جسمٌ له نسخٌ أخرى من نوعه، أو المجموعة كلها
// من نافذة الطبقات، تظهر نسخه كلها مرقّمةً من 1، ولكلٍّ ارتفاعها عن السطح (يُكتب رقمه). الضغط على الرقم يحدّد النسخة، ومع Ctrl يضيفها
// أو يزيلها، ومع Shift يحدّد ما بينها وبين آخر ما ضُغط — و«حدّد الكل»، و«ارتفاع واحد لها كلها» للمحدَّدة منها
import { ed } from './core.js';
import { el, icon, clear, toast } from './dom.js';
import { select, setGroup, picked, commit, touch, layerHidden } from './actions.js';
import { panelOpen } from './panels.js';
import { placeBox, rig } from './view.js';
import { setTool } from './tools.js';
import { getPrefab, r2, setY } from '../kit/index.js';

let host = null, mini = false, rows = [], anchor = -1, last = '', all = 0;
const KEY = 'kharita-copies-mini';

/** النوع المعروض: المحدَّد أجسامٌ كلها من نوعٍ واحد له نسختان فأكثر في الخريطة */
function target() {
  if (ed.playing || ed.tool === 'erase') return null;
  const P = picked(); if (!P.length || P.some((g) => g.kind !== 'objects')) return null;
  const t = P[0].e.type; if (P.some((g) => g.e.type !== t)) return null;
  const L = ed.map.objects.filter((o) => o.type === t); if (L.length < 2) return null;
  const d = t.startsWith('model:') ? { name: t.slice(6) } : getPrefab(t);
  return { t, L, name: d ? d.name : t, sel: new Set(P.map((g) => g.e)) };
}
const gy = (o) => ed.world.groundY(o.pos[0], o.pos[o.pos.length - 1]);
const lift = (o) => (o.pos.length === 3 ? r2(o.pos[1] - gy(o)) : 0);
function deep(o) { const f = ed.world.frame(o); return f && f.h > 0 ? Math.max(0.5, r2(f.h * 0.9)) : 50; }
/** يرفع النسخة عن السطح تحتها بالمتر (بالسالب: يغرسها، حتى تسعة أعشار طولها) */
function setLift(o, v) { v = Math.max(-deep(o), r2(v)); setY(o, Math.abs(v) < 0.01 ? null : r2(gy(o) + v)); touch(o, 'objects'); }

function pick(T, i, ev) {
  if (ed.tool !== 'select') setTool('select');
  const o = T.L[i], S = T.L.filter((x) => T.sel.has(x));
  let N;
  if (ev.ctrlKey || ev.metaKey) N = S.includes(o) ? (S.length > 1 ? S.filter((x) => x !== o) : S) : S.concat(o);
  else if (ev.shiftKey && anchor >= 0 && anchor < T.L.length) { const a = Math.min(anchor, i), b = Math.max(anchor, i); N = T.L.slice(a, b + 1); }
  else N = [o];
  if (!ev.shiftKey) anchor = i;
  if (N.length === 1) select(N[0], 'objects'); else setGroup(N.map((e) => ({ e, kind: 'objects' })));
}

function render() {
  const T = target();
  if (!T || panelOpen()) { host.style.display = 'none'; rows = []; last = ''; return; }
  host.style.display = '';
  clear(host); rows = [];
  last = T.t + '|' + T.L.length;
  host.append(el('div', { class: 'pts-head', onclick: () => { mini = !mini; try { localStorage.setItem(KEY, mini ? '1' : ''); } catch (er) { /* */ } render(); fit(); } },
    el('span', { class: 'pts-ic', html: icon('copy') }), el('b', { text: 'نسخ: ' + T.name }), el('span', { class: 'cnt', text: T.L.length }),
    el('span', { class: 'pts-car', title: mini ? 'أظهر القائمة' : 'صغّر القائمة', html: icon(mini ? 'caret-down' : 'caret-up') })));
  if (mini) return;
  host.append(el('div', { class: 'pts-note', text: 'اضغط رقم النسخة لتحديدها · مع Ctrl تضيفها أو تزيلها · مع Shift ما بينهما · والنقر المزدوج يقرّب إليها · والارتفاع عن السطح يُكتب في خانته' }));
  const list = el('div', { class: 'pts-list' });
  T.L.forEach((o, i) => {
    const inp = el('input', { type: 'number', dir: 'ltr', step: 0.5, value: lift(o), title: 'ارتفاع النسخة ' + (i + 1) + ' عن السطح تحتها (بالمتر، وبالسالب تُغرس) — اكتب رقماً ثم Enter',
      onchange: () => { const v = parseFloat(inp.value); if (isFinite(v)) { setLift(o, v); commit(); } inp.value = lift(o); ed.emit('select'); },
      onkeydown: (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') inp.blur(); } });
    const hid = layerHidden(o) || o._lock;
    const n = el('button', { class: 'pts-n', title: 'النسخة ' + (i + 1) + (o._lock ? ' (مقفلة)' : ''), text: i + 1, onclick: (ev) => pick(T, i, ev),
      ondblclick: () => { const x = o.pos[0], z = o.pos[o.pos.length - 1]; rig.frame({ x0: x - 12, z0: z - 12, x1: x + 12, z1: z + 12 }); } });
    const row = el('div', { class: 'pts-row' + (T.sel.has(o) ? ' on' : '') + (hid ? ' hid' : '') }, n, el('span', { class: 'pts-l', text: 'الارتفاع' }), inp, el('span', { class: 'pts-u', text: 'م' }));
    row.addEventListener('pointerenter', () => { placeBox(ed.hoverBox, ed.world.boxOf(o)); ed.invalidate(); });
    row.addEventListener('pointerleave', () => { placeBox(ed.hoverBox, null); ed.invalidate(); });
    list.append(row); rows.push([o, inp]);
  });
  host.append(list);
  // للمحدَّدة منها: الكل، وارتفاعٌ واحد لها كلها
  const S = T.L.filter((o) => T.sel.has(o));
  const one = el('input', { type: 'number', dir: 'ltr', step: 0.5, value: S.length ? lift(S[0]) : 0, onkeydown: (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') go(); } });
  const go = () => { const v = parseFloat(one.value); if (!isFinite(v)) { toast('اكتب الارتفاع بالمتر'); return; } for (const o of S) setLift(o, v); commit(); ed.emit('select'); toast((S.length === 1 ? 'النسخة المحدَّدة' : S.length + ' نسخ') + ' على ارتفاع ' + r2(v) + ' م عن السطح'); };
  host.append(el('div', { class: 'pts-grad' },
    el('button', { class: 'chip act pts-go', title: 'حدّد نسخ هذا الجسم كلها', onclick: () => { if (ed.tool !== 'select') setTool('select'); setGroup(T.L.map((e) => ({ e, kind: 'objects' }))); } }, el('span', { html: icon('stack') }), 'حدّد النسخ كلها'),
    S.length ? el('div', { class: 'pts-gl' }, el('span', { text: (S.length === T.L.length ? 'كلها' : 'المحدَّدة (' + S.length + ')') + ' على ارتفاع' }), one, el('span', { text: 'م' }),
      el('button', { class: 'chip act go', onclick: go }, el('span', { html: icon('check') }), 'طبّق')) : null));
  const on = host.querySelector('.pts-row.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}
function fit() {
  if (!host || host.style.display === 'none') return;
  const b = document.getElementById('bottom'), top = host.getBoundingClientRect().top;
  const lim = b && b.offsetHeight ? b.getBoundingClientRect().top - 10 : innerHeight - 12;
  host.style.maxHeight = Math.max(160, lim - top) + 'px';
}
/** أثناء السحب أو الرفع في العالم: تُحدَّث الأرقام في مكانها */
function soft() {
  const T = target(); if (!T || !rows.length || last !== T.t + '|' + T.L.length) { render(); fit(); return; }
  for (const [o, inp] of rows) if (document.activeElement !== inp) inp.value = lift(o);
}

export function initCopies() {
  host = el('div', { id: 'cps', style: 'display:none' }); document.body.append(host);
  try { mini = localStorage.getItem(KEY) === '1'; } catch (er) { /* */ }
  host.addEventListener('pointerdown', (e) => e.stopPropagation());
  host.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  const again = () => { render(); requestAnimationFrame(fit); };
  for (const ev of ['select', 'map', 'tool', 'play', 'panel', 'history']) ed.on(ev, again);
  ed.on('touch', soft);
  addEventListener('resize', fit);
}
