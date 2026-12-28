// نافذة الطبقات (مثل برامج المونتاج): كل ما في الخريطة — الأنفاق والمباني والجدران والأجسام (كل نوعٍ منها صفٌّ واحد بعدده) والعلامات،
// ثم الطرق والمساحات من الأعلى إلى الأسفل بترتيب رسمها. لكلٍّ: «وحدها ظاهرة» والإخفاء والقفل (للتحرير فقط).
// النقر يحدّد (ومع Ctrl يضيف أو يزيل، ومع Shift يحدّد ما بينهما)، والسحب يضع الطريق أو المساحة فوق طبقة أو تحتها، والنقر المزدوج يقرّب الكاميرا.
// و«وحدها ظاهرة» تُخفي الأرض أيضاً: فيُرى النفق كله، ما فوق الأرض منه وما تحتها
import { ed } from './core.js';
import { el, icon, clear, toast } from './dom.js';
import { select, setGroup, toggleSelect, picked, commit, countAr, boundsOf, layerList, kindOf, layerHidden, soloOn } from './actions.js';
import { rig, placeBox } from './view.js';
import { setTool } from './tools.js';
import { GROUNDS, ROAD_PRESETS, ROAD_TYPES, roadPreset, MARKERS, getPrefab, STYLES } from '../kit/index.js';
import { PHOTO_THUMBS } from '../kit/photos.gen.js';

let host = null, collapsed = false, raf = 0, anchor = null, drag = null;
const open = new Set(), shut = new Set();               // مجموعات الأجسام المكرّرة المفتوحة، وما أغلقه المستخدم بنفسه
const KEY = 'kharita-layers-open';

/** صفوف ما ليس طبقةً مسطّحة: [{ items, kind, name, icon, kd }] — كل جسمٍ طبقةٌ وحده، والمكرَّر (نخلة ×24) مجموعةٌ واحدة تُفتح فتظهر نسخه تحتها */
function solids() {
  const m = ed.map, out = [];
  m.walls.filter((w) => w.tunnel).forEach((w, i) => out.push({ items: [w], kind: 'walls', name: 'نفق ' + (i + 1), icon: 'subway', kd: 'نفق' }));
  m.buildings.forEach((b, i) => out.push({ items: [b], kind: 'buildings', name: ((STYLES[b.style] || {}).name || 'مبنى') + ' ' + (i + 1), icon: 'buildings', kd: 'مبنى' }));
  m.walls.filter((w) => !w.tunnel).forEach((w, i) => out.push({ items: [w], kind: 'walls', name: 'جدار ' + (i + 1), icon: 'wall', kd: 'جدار' }));
  const byType = new Map();
  for (const o of m.objects) { let g = byType.get(o.type); if (!g) byType.set(o.type, g = []); g.push(o); }
  for (const [t, L] of byType) {
    const d = t.startsWith('model:') ? { name: t.slice(6) } : getPrefab(t), nm = d ? d.name : t;
    if (L.length === 1) { out.push({ items: L, kind: 'objects', name: nm, icon: 'tree-palm', kd: 'جسم' }); continue; }
    out.push({ items: L, kind: 'objects', name: nm + ' ×' + L.length, icon: 'tree-palm', kd: 'مجموعة', group: t,
      kids: L.map((o, i) => ({ items: [o], kind: 'objects', name: nm + ' ' + (i + 1), icon: 'tree-palm', kd: 'نسخة', sub: true })) });
  }
  m.markers.forEach((k) => { const T = MARKERS[k.type] || {}; out.push({ items: [k], kind: 'markers', name: T.name || 'علامة', icon: T.ring ? 'bounding-box' : 'flag', kd: 'علامة' }); });
  return out;
}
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
  ed.world.hideFn = (e) => !ed.playing && layerHidden(e);
  // «إخفاء الجدار» في خصائص النفق: جداره وسقفه وإنارته تختفي أثناء التحرير ويبقى شارعه وخطوطه (وفي «جرّب الخريطة» وفي اللعبة يظهر كاملاً)
  ed.world.partFn = (e, kind, part) => !ed.playing && kind === 'walls' && !!e.tunnel && ((!!e._noShell && (part === 'structure' || part === 'lamps')) || (part === 'apron' && !!ed.groundHidden));   // (طرف الأرضيّة الناعم يذوب في أرضٍ مخفيّة: يُخفى معها)
  ed.on('play', () => { applyHide(); ed.invalidate(); });
  ed.on('map', () => { applyHide(); });
  ed.on('tool', () => { applyHide(); ed.invalidate(); later(); });          // «وحدها» في خيارات الأداة تتبع الأداة المختارة
  render();
}
/** يُظهر العناصر أو يخفيها، والأرض (أرض العالم وما خلف حدوده) تختفي ما دام شيءٌ ظاهراً وحده: فيُرى النفق كله فوق الأرض وتحتها */
function applyHide() {
  const E = ed.world.env, off = !ed.playing && soloOn();
  ed.groundHidden = off; ed.world.applyHide();
  for (const g of [E && E.ground, E && E.outside]) if (g) g.visible = !off;
  ed.groundHidden = off;                                              // (والكاميرا تنزل تحت الأرض حينئذ: view.js)
}
/** أزرار الطبقة الثلاثة (كبرامج المونتاج): «وحدها ظاهرة»، والإخفاء، والقفل. items: عنصرٌ واحد، أو كل أجسام النوع الواحد */
let TYPES = new Map();                                                // نوع الطبقة ← كل عناصره (لقائمة «اقفل جميع طبقات النوع»)
function flagBtns(items, solo, type) {
  const e = items[0], all = (k) => items.every((o) => o[k]);
  const set = (k, v, msg) => {
    for (const o of items) { if (v) o[k] = true; else delete o[k]; }
    applyHide(); ed.invalidate(); ed.emit('select'); render();
    if (msg) toast(msg);
  };
  const B = (cls, on, ic, title, fn) => {
    const b = el('button', { class: 'lbtn ' + cls + (on ? ' on' : ''), title, html: icon(ic) });
    b.addEventListener('pointerdown', (ev) => ev.stopPropagation()); b.addEventListener('dblclick', (ev) => ev.stopPropagation());
    b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
    return b;
  };
  const S = all('_solo'), H = all('_hide'), K = all('_lock');
  return el('span', { class: 'lbtns' },
    typeMenu(B('lsolo', S, 'target', S ? 'إلغاء «هذه وحدها»' : 'أظهر هذه الطبقة وحدها (ومع غيرها مما ضغطت عليه هذا الزر): يختفي كل ما سواها أثناء التحرير، والأرضُ أيضاً — فيُرى النفق كله فوق الأرض وتحتها',
      () => set('_solo', !S, !S ? (solo ? 'أُضيفت إلى الطبقات الظاهرة وحدها' : 'هذه الطبقة وحدها ظاهرة الآن (والأرض مخفيّة) — اضغط الزر نفسه لتعود البقية') : (soloOn() ? '' : 'عادت كل الطبقات ظاهرة'))), type, '_solo'),
    typeMenu(B('lhide', H, H ? 'eye-slash' : 'eye', H ? 'أظهر الطبقة' : 'أخفِ الطبقة (أثناء التحرير فقط، ولا تختفي في اللعبة)', () => set('_hide', !H)), type, '_hide'),
    typeMenu(B('llock', K, K ? 'lock-simple' : 'lock-simple-open', (K ? 'افتح قفل الطبقة' : 'اقفل الطبقة: تُحدَّد بالنقر عليها وتُرى خصائصها، لكن لا تُحرَّك ولا تُعدَّل ولا تُمحى ولا تُحذف') + '', () => set('_lock', !K)), type, '_lock'));
}
/** قفل عناصر كثيرة أو فتحها معاً (أو إخفاؤها، أو إظهارها وحدها): k حالة العرض */
function setMany(items, k, v, msg) {
  for (const o of items) { if (v) o[k] = true; else delete o[k]; }
  applyHide(); ed.invalidate(); ed.emit('select'); render(); if (msg) toast(msg);
}
const lockMany = (items, v, msg) => setMany(items, '_lock', v, msg);
// بالزر الأيمن على أيّ زرٍّ من الثلاثة: قائمةٌ تطبّقه على جميع طبقات النوع نفسه
const MENU = {
  _lock: [['lock-simple', 'اقفل جميع طبقات', true, 'قُفلت جميع طبقات'], ['lock-simple-open', 'افتح قفل جميع طبقات', false, 'فُتح قفل جميع طبقات']],
  _hide: [['eye-slash', 'أخفِ جميع طبقات', true, 'أُخفيت جميع طبقات'], ['eye', 'أظهر جميع طبقات', false, 'ظهرت جميع طبقات']],
  _solo: [['target', 'أظهر جميع طبقات', true, 'ظاهرةٌ وحدها الآن جميع طبقات', ' وحدها'], ['target', 'ألغِ «وحدها» عن جميع طبقات', false, 'أُلغي «وحدها» عن جميع طبقات']],
};
function typeMenu(b, type, k) {
  if (!type) return b;
  b.title += ' — وبالزر الأيمن: لجميع طبقات «' + type + '»';
  b.addEventListener('contextmenu', (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const items = TYPES.get(type) || []; closeMenu();
    const m = el('div', { class: 'lmenu' });
    for (const [ic, t, v, msg, tail] of MENU[k]) {
      const x = el('button', { class: 'lmi', html: icon(ic) }); x.append(el('span', { text: t + ' (' + type + ')' + (tail || '') + (v ? ' — ' + items.length : '') }));
      x.addEventListener('click', (u) => { u.stopPropagation(); closeMenu(); setMany(items, k, v, msg + ' (' + type + ')'); }); m.append(x);
    }
    document.body.append(m);
    const r = m.getBoundingClientRect(); m.style.left = Math.min(ev.clientX, innerWidth - r.width - 6) + 'px'; m.style.top = Math.min(ev.clientY, innerHeight - r.height - 6) + 'px';
    menu = m; setTimeout(() => addEventListener('pointerdown', outside, true), 0);
  });
  return b;
}
let menu = null;
const outside = (ev) => { if (menu && !menu.contains(ev.target)) closeMenu(); };
function closeMenu() { if (menu) { menu.remove(); menu = null; } removeEventListener('pointerdown', outside, true); }

/** بعد تغيير حالات العرض من خارج النافذة (خيارات الأداة) */
export function refreshView() { applyHide(); ed.invalidate(); ed.emit('select'); render(); }
function render() {
  if (!host || !ed.map) return;
  document.body.classList.toggle('has-layers', !collapsed);
  const L = layerList().reverse(), sel = new Set(picked().map((g) => g.e)), SO = solids();      // الأعلى أولاً كما في الفوتوشوب
  const keepTop = (host.querySelector('.llist') || {}).scrollTop || 0;   // القائمة تبقى حيث مرّرها المستخدم بعد إعادة رسمها (عند التحديد وغيره)
  clear(host);
  host.append(el('button', { class: 'lhead', title: collapsed ? 'افتح نافذة الطبقات' : 'صغّر نافذة الطبقات', onclick: () => { collapsed = !collapsed; try { localStorage.setItem(KEY, collapsed ? '0' : '1'); } catch (er) { /* */ } render(); } },
    el('span', { html: icon('stack') }), el('b', { text: 'الطبقات' }), el('small', { text: String(L.length + SO.length) }), el('span', { class: 'lcar', html: icon(collapsed ? 'caret-up' : 'caret-down') })));
  {                                                                     // قفل جميع الطبقات (أو فتحها كلها) من ترويسة النافذة
    const every = L.concat(...SO.map((g) => g.items)), allK = every.length > 0 && every.every((o) => o._lock);
    const b = el('button', { class: 'lockall' + (allK ? ' on' : ''), title: allK ? 'افتح قفل جميع الطبقات' : 'اقفل جميع الطبقات', html: icon(allK ? 'lock-simple' : 'lock-simple-open') });
    b.addEventListener('click', (ev) => { ev.stopPropagation(); lockMany(every, !allK, allK ? 'فُتح قفل جميع الطبقات' : 'قُفلت جميع الطبقات'); });
    host.append(b);
  }
  if (collapsed) return;
  if (!L.length && !SO.length) { host.append(el('div', { class: 'lempty', text: 'ارسم طريقاً أو مساحة أو نفقاً… فيظهر هنا' })); return; }
  // ترقيم الأسماء المتكرّرة من الأسفل إلى الأعلى (رمل 1، رمل 2…)
  const infos = L.map((e) => info(e, kindOf(e))), cnt = {}, seen = {};
  for (const f of infos) cnt[f.name] = (cnt[f.name] || 0) + 1;
  for (let i = infos.length - 1; i >= 0; i--) { const f = infos[i]; if (cnt[f.name] > 1) { seen[f.name] = (seen[f.name] || 0) + 1; f.label = f.name + ' ' + seen[f.name]; } else f.label = f.name; }
  TYPES = new Map(); const addT = (t, o) => { if (!TYPES.has(t)) TYPES.set(t, []); TYPES.get(t).push(o); };
  L.forEach((e, i) => addT(infos[i].kind, e)); const soT = (g) => (g.kind === 'objects' ? 'مجسم' : g.kd); for (const g of SO) if (!g.sub) for (const o of g.items) addT(soT(g), o);
  const list = el('div', { class: 'llist' }), solo = soloOn();
  // ما ليس طبقةً مسطّحة: لا يُسحب (لا ترتيب رسمٍ له)، والنقر يحدّده (والأجسام: كل النوع)
  const rowsOf = [];
  for (const g of SO) {
    rowsOf.push(g);
    if (!g.group) continue;
    if (g.items.some((o) => sel.has(o)) && !shut.has(g.group)) open.add(g.group);   // نسخةٌ منها محدَّدة: تُفتح لتُرى
    if (open.has(g.group)) rowsOf.push(...g.kids);
  }
  for (const g of rowsOf) {
    const on = g.items.every((o) => sel.has(o)), hid = g.items.every((o) => layerHidden(o)), lk = g.items.every((o) => o._lock);
    const car = g.group ? el('button', { class: 'lcaret', title: open.has(g.group) ? 'أغلق المجموعة' : 'افتح المجموعة: تظهر نسخها تحتها', html: icon(open.has(g.group) ? 'caret-down' : 'caret-left') }) : el('span', { class: 'lgrip', html: '' });
    if (g.group) car.addEventListener('click', (u) => { u.stopPropagation(); if (open.has(g.group)) { open.delete(g.group); shut.add(g.group); } else { open.add(g.group); shut.delete(g.group); } render(); });
    const row = el('div', { class: 'lrow solid' + (g.group ? ' lgroup' : '') + (g.sub ? ' lsub' : '') + (on ? ' on' : '') + (hid ? ' hid' : '') + (lk ? ' locked' : ''), title: g.kd + ': ' + g.name + (g.group ? ' — انقر لتحديد نسخها كلها وفتحها' : ' — انقر لتحديده') },
      car, el('span', { class: 'lthumb lic', html: icon(g.icon) }),
      el('span', { class: 'lname', text: g.name }), el('small', { class: 'lkind', text: g.kd }), flagBtns(g.items, solo, soT(g)));
    row.addEventListener('click', (u) => {
      if (ed.tool !== 'select') setTool('select');
      const live = g.items.filter((o) => ed.map[g.kind].includes(o)); if (!live.length) return;
      if (g.group) { open.add(g.group); shut.delete(g.group); }
      if (u.ctrlKey || u.metaKey) { for (const o of live) toggleSelect(o, g.kind); return; }
      if (live.length > 1) setGroup(live.map((o) => ({ e: o, kind: g.kind }))); else select(live[0], g.kind);
      render();
    });
    row.addEventListener('pointerenter', () => { if (drag || g.items.length > 1) return; placeBox(ed.hoverBox, ed.world.boxOf(g.items[0])); ed.invalidate(); });
    row.addEventListener('pointerleave', () => { placeBox(ed.hoverBox, null); ed.invalidate(); });
    row.addEventListener('dblclick', () => { const b = g.items.map((o) => boundsOf(o, g.kind)).filter(Boolean).reduce((a, q) => a ? [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[2], q[2]), Math.max(a[3], q[3])] : q.slice(), null); if (b) rig.frame({ x0: b[0], z0: b[1], x1: b[2], z1: b[3] }); });
    list.append(row);
  }
  L.forEach((e, i) => {
    const f = infos[i], row = el('div', { class: 'lrow' + (sel.has(e) ? ' on' : '') + (layerHidden(e) ? ' hid' : '') + (e._lock ? ' locked' : ''), title: f.kind + ': ' + f.label + ' — انقر لتحديدها، واسحبها لتضعها فوق طبقة أو تحتها' },
      el('span', { class: 'lgrip', html: icon('dots-six-vertical') }),
      f.img ? el('img', { class: 'lthumb', src: f.img, alt: '' }) : el('span', { class: 'lthumb', style: 'background:' + (f.color || '#888') }),
      el('span', { class: 'lname', text: f.label }), el('small', { class: 'lkind', text: f.kind }), flagBtns([e], solo, f.kind));
    row.addEventListener('pointerdown', (ev) => down(ev, row, list, L, i));
    row.addEventListener('pointerenter', () => { if (drag) return; const k = kindOf(e); placeBox(ed.hoverBox, k === 'areas' ? ed.world.boxOf(e) : null); ed.invalidate(); });
    row.addEventListener('pointerleave', () => { placeBox(ed.hoverBox, null); ed.invalidate(); });
    row.addEventListener('dblclick', () => { const b = boundsOf(e, kindOf(e)); if (b) rig.frame({ x0: b[0], z0: b[1], x1: b[2], z1: b[3] }); });
    list.append(row);
  });
  host.append(list); list.scrollTop = keepTop;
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
      for (const [k, r] of [...list.children].filter((c) => c.classList.contains('lrow') && !c.classList.contains('solid')).entries()) if (moving.includes(L[k])) r.classList.add('drag');
      placeBox(ed.hoverBox, null);
    }
    const rows = [...list.querySelectorAll('.lrow:not(.solid)')]; let at = rows.length;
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
