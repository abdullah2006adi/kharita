// نافذة الطبقات (مثل الفوتوشوب): الطرق والمساحات من الأعلى إلى الأسفل فوق أزرار الكاميرا.
// النقر يحدّد الطبقة (ومع Ctrl يضيف أو يزيل، ومع Shift يحدّد ما بينهما)، والسحب يضعها فوق طبقة أو تحتها، والنقر المزدوج يقرّب الكاميرا إليها
import { ed } from './core.js';
import { el, icon, clear, toast } from './dom.js';
import { select, setGroup, toggleSelect, picked, commit, countAr, boundsOf, layerList, kindOf, layerHidden, soloOn } from './actions.js';
import { rig, placeBox } from './view.js';
import { setTool } from './tools.js';
import { GROUNDS, ROAD_PRESETS, ROAD_TYPES, roadPreset } from '../kit/index.js';
import { PHOTO_THUMBS } from '../kit/photos.gen.js';

let host = null, collapsed = false, raf = 0, anchor = null, drag = null;
const KEY = 'kharita-layers-open';

/** اسم الطبقة وصورتها ونوعها */
function info(e, kind) {
  if (kind === 'areas') {
    const kd = e.parts ? 'مساحة مدمجة' : 'مساحة';                          // فيها ما دُمج فصار جزءاً منها (طريق أو مساحة)
    if (e.road && ROAD_PRESETS[e.road]) return { name: ROAD_PRESETS[e.road].name, img: PHOTO_THUMBS.asphalt, kind: kd };
    const G = GROUNDS[e.type] || {}; return { name: G.name || e.type, img: PHOTO_THUMBS[G.tex], color: e.color || G.dot || G.color, kind: kd };
  }
  if (e.ground && GROUNDS[e.ground]) { const G = GROUNDS[e.ground]; return { name: G.name, img: PHOTO_THUMBS[G.tex], color: G.dot || G.color, kind: e.merge ? 'طريق مدمج' : 'طريق' }; }
  const P = ROAD_PRESETS[roadPreset(e)], T = ROAD_TYPES[e.type] || ROAD_TYPES.asphalt;
  return { name: P ? P.name : T.name, img: PHOTO_THUMBS[T.tex], color: T.color, kind: e.merge ? 'طريق مدمج' : 'طريق' };
}

export function initLayers() {
  host = el('div', { id: 'layers' }); document.body.append(host);
  try { const v = localStorage.getItem(KEY); collapsed = v === null ? innerWidth <= 720 : v === '0'; } catch (er) { collapsed = innerWidth <= 720; }
  const later = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (!drag) render(); }); };
  for (const ev of ['select', 'map', 'change', 'history']) ed.on(ev, later);
  // إخفاء الطبقات في المحرّر فقط (اللعبة وعرض «جرّب الخريطة» يُظهران كل شيء)
  ed.world.hideFn = (e, kind) => !ed.playing && (kind === 'roads' || kind === 'areas') && layerHidden(e);
  ed.on('play', () => { ed.world.applyHide(); ed.invalidate(); });
  ed.on('map', () => { ed.world.applyHide(); });
  render();
}
/** أزرار الطبقة الثلاثة (كبرامج المونتاج): «وحدها ظاهرة»، والإخفاء، والقفل */
function flagBtns(e, solo) {
  const set = (k, v, msg) => {
    if (v) e[k] = true; else delete e[k];
    ed.world.applyHide(); ed.invalidate(); ed.emit('select'); render();
    if (msg) toast(msg);
  };
  const B = (cls, on, ic, title, fn) => {
    const b = el('button', { class: 'lbtn ' + cls + (on ? ' on' : ''), title, html: icon(ic) });
    b.addEventListener('pointerdown', (ev) => ev.stopPropagation()); b.addEventListener('dblclick', (ev) => ev.stopPropagation());
    b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
    return b;
  };
  return el('span', { class: 'lbtns' },
    B('lsolo', !!e._solo, 'target', e._solo ? 'إلغاء «هذه وحدها»' : 'أظهر هذه الطبقة وحدها (ومع غيرها مما ضغطت عليه هذا الزر): تختفي بقية الطرق والمساحات أثناء التحرير',
      () => set('_solo', !e._solo, !e._solo ? (solo ? 'أُضيفت إلى الطبقات الظاهرة وحدها' : 'هذه الطبقة وحدها ظاهرة الآن — اضغط الزر نفسه لتعود البقية') : (soloOn() ? '' : 'عادت كل الطبقات ظاهرة'))),
    B('lhide', !!e._hide, e._hide ? 'eye-slash' : 'eye', e._hide ? 'أظهر الطبقة' : 'أخفِ الطبقة (أثناء التحرير فقط، ولا تختفي في اللعبة)', () => set('_hide', !e._hide)),
    B('llock', !!e._lock, e._lock ? 'lock-simple' : 'lock-simple-open', e._lock ? 'افتح قفل الطبقة' : 'اقفل الطبقة: لا تُحدَّد بالنقر عليها ولا تُحرَّك ولا تُمحى ولا تُحذف', () => set('_lock', !e._lock)));
}

function render() {
  if (!host || !ed.map) return;
  document.body.classList.toggle('has-layers', !collapsed);
  const L = layerList().reverse(), sel = new Set(picked().map((g) => g.e));      // الأعلى أولاً كما في الفوتوشوب
  clear(host);
  host.append(el('button', { class: 'lhead', title: collapsed ? 'افتح نافذة الطبقات' : 'صغّر نافذة الطبقات', onclick: () => { collapsed = !collapsed; try { localStorage.setItem(KEY, collapsed ? '0' : '1'); } catch (er) { /* */ } render(); } },
    el('span', { html: icon('stack') }), el('b', { text: 'الطبقات' }), el('small', { text: String(L.length) }), el('span', { class: 'lcar', html: icon(collapsed ? 'caret-up' : 'caret-down') })));
  if (collapsed) return;
  if (!L.length) { host.append(el('div', { class: 'lempty', text: 'ارسم طريقاً أو مساحة فتظهر هنا' })); return; }
  // ترقيم الأسماء المتكرّرة من الأسفل إلى الأعلى (رمل 1، رمل 2…)
  const infos = L.map((e) => info(e, kindOf(e))), cnt = {}, seen = {};
  for (const f of infos) cnt[f.name] = (cnt[f.name] || 0) + 1;
  for (let i = infos.length - 1; i >= 0; i--) { const f = infos[i]; if (cnt[f.name] > 1) { seen[f.name] = (seen[f.name] || 0) + 1; f.label = f.name + ' ' + seen[f.name]; } else f.label = f.name; }
  const list = el('div', { class: 'llist' }), solo = soloOn();
  L.forEach((e, i) => {
    const f = infos[i], row = el('div', { class: 'lrow' + (sel.has(e) ? ' on' : '') + (layerHidden(e) ? ' hid' : '') + (e._lock ? ' locked' : ''), title: f.kind + ': ' + f.label + ' — انقر لتحديدها، واسحبها لتضعها فوق طبقة أو تحتها' },
      el('span', { class: 'lgrip', html: icon('dots-six-vertical') }),
      f.img ? el('img', { class: 'lthumb', src: f.img, alt: '' }) : el('span', { class: 'lthumb', style: 'background:' + (f.color || '#888') }),
      el('span', { class: 'lname', text: f.label }), el('small', { class: 'lkind', text: f.kind }), flagBtns(e, solo));
    row.addEventListener('pointerdown', (ev) => down(ev, row, list, L, i));
    row.addEventListener('pointerenter', () => { if (drag) return; const k = kindOf(e); placeBox(ed.hoverBox, k === 'areas' ? ed.world.boxOf(e) : null); ed.invalidate(); });
    row.addEventListener('pointerleave', () => { placeBox(ed.hoverBox, null); ed.invalidate(); });
    row.addEventListener('dblclick', () => { const b = boundsOf(e, kindOf(e)); if (b) rig.frame({ x0: b[0], z0: b[1], x1: b[2], z1: b[3] }); });
    list.append(row);
  });
  host.append(list);
}

/** النقر: تحديد · السحب: ترتيب */
function down(ev, row, list, L, i) {
  if (ev.button > 0) return; ev.preventDefault();
  try { row.setPointerCapture(ev.pointerId); } catch (er) { /* */ }
  const y0 = ev.clientY, e = L[i];
  const move = (m) => {
    if (!drag && Math.abs(m.clientY - y0) < 6) return;
    if (!drag) {                                              // يبدأ السحب: الطبقة (أو المحدَّد كله إن كانت منه)
      const P = picked().map((g) => g.e).filter((o) => L.includes(o));
      const moving = P.includes(e) && P.length > 1 ? L.filter((o) => P.includes(o)) : [e];
      drag = { moving, line: el('div', { class: 'ldrop' }), at: i };
      list.append(drag.line);
      for (const [k, r] of [...list.children].filter((c) => c.classList.contains('lrow')).entries()) if (moving.includes(L[k])) r.classList.add('drag');
      placeBox(ed.hoverBox, null);
    }
    const rows = [...list.querySelectorAll('.lrow')]; let at = rows.length;
    for (let k = 0; k < rows.length; k++) { const b = rows[k].getBoundingClientRect(); if (m.clientY < b.top + b.height / 2) { at = k; break; } }
    drag.at = at;
    const ref = rows[Math.min(at, rows.length - 1)], lb = list.getBoundingClientRect(), rb = ref.getBoundingClientRect();
    drag.line.style.top = ((at < rows.length ? rb.top : rb.bottom) - lb.top + list.scrollTop - 1.5) + 'px';
    if (m.clientY < lb.top + 20) list.scrollTop -= 8; else if (m.clientY > lb.bottom - 20) list.scrollTop += 8;   // يتمرّر عند الحافة
  };
  const up = (u) => {
    row.removeEventListener('pointermove', move); row.removeEventListener('pointerup', up); row.removeEventListener('pointercancel', up);
    if (drag) { const d = drag; drag = null; if (u.type === 'pointerup') reorder(L, d.moving, d.at); else render(); return; }
    if (u.type !== 'pointerup') return;
    if (ed.tool !== 'select') setTool('select');
    const k = kindOf(e);
    if (u.ctrlKey || u.metaKey) toggleSelect(e, k);
    else if (u.shiftKey && anchor && L.includes(anchor)) { const a = L.indexOf(anchor), lo = Math.min(a, i), hi = Math.max(a, i); setGroup(L.slice(lo, hi + 1).map((o) => ({ e: o, kind: kindOf(o) }))); return; }
    else select(e, k);
    anchor = e;
  };
  row.addEventListener('pointermove', move); row.addEventListener('pointerup', up); row.addEventListener('pointercancel', up);
}

/** يضع الطبقات المسحوبة (بترتيبها) في الموضع at من القائمة (الأعلى أولاً) */
function reorder(L, moving, at) {
  const before = L.slice(0, at).filter((o) => !moving.includes(o)).length, rest = L.filter((o) => !moving.includes(o));
  const N = rest.slice(0, before).concat(moving, rest.slice(before));
  if (N.every((o, k) => o === L[k])) { render(); return; }
  N.slice().reverse().forEach((o, k) => { o.z = k; });        // من الأسفل إلى الأعلى
  ed.world.relayer(); commit(); ed.invalidate();
  if (moving.length > 1) setGroup(moving.map((o) => ({ e: o, kind: kindOf(o) }))); else select(moving[0], kindOf(moving[0]));
  toast(moving.length > 1 ? 'نُقلت ' + countAr(moving.length) + ' إلى موضعها الجديد بين الطبقات' : 'نُقلت الطبقة إلى موضعها الجديد');
  render();
}
