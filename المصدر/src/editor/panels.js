// اللوحات الجانبية: مكتبة الأجسام، وإعدادات الأرض والجو
import { ed } from './core.js';
import { rayAt, surfaceHit } from './view.js';
import { $, el, icon, clear, toast, confirmBox } from './dom.js';
import { renderControls } from './controls.js';
import { PHOTO_THUMBS } from '../kit/photos.gen.js';
import { GROUPS, listPrefabs, listModels, removeModel, unregisterPrefab, GROUNDS, BORDERS, SKIES, GAMES, r2 } from '../kit/index.js';
import { thumbOf, dropThumb } from './thumbs.js';
import { add, select, touch, commit } from './actions.js';
import { store } from './store.js';
import { shrinkModel } from './io.js';
import { snap } from './core.js';

let open = '', tab = 'nature';
export const panelOpen = () => open;
export function closePanel() { if (!open) return; open = ''; const p = $('panel'); p.className = ''; clear(p); ed.emit('panel'); }
export function openPanel(which) { open = which; const p = $('panel'); p.className = 'show ' + which; if (which === 'library') library(p); else world(p); ed.emit('panel'); }
export function refreshPanel() { if (open) openPanel(open); }

function head(title) { return el('div', { class: 'phead' }, el('h3', { text: title }), el('button', { class: 'xbtn', title: 'إغلاق', html: icon('x'), onclick: closePanel })); }

// ---------------- مكتبة الأجسام ----------------
const queue = []; let busy = false;
function pump() { // نرسم الصور المصغّرة واحدة واحدة حتى لا تتوقف الواجهة
  if (busy) return; busy = true;
  const step = () => { const j = queue.shift(); if (!j) { busy = false; return; } const u = thumbOf(j.type); if (u && j.img.isConnected) j.img.src = u; setTimeout(step, 0); };
  setTimeout(step, 0);
}
function pickType(type) { ed.defaults.object.type = type; if (ed.tools.object.clearGhost) ed.tools.object.clearGhost(); ed.emit('hint'); for (const b of document.querySelectorAll('#panel .item')) b.classList.toggle('on', b.dataset.type === type); }

function itemButton(type, name, extra) {
  const img = el('img', { alt: '', draggable: 'false' }); queue.push({ type, img });
  const b = el('button', { class: 'item' + (ed.defaults.object.type === type ? ' on' : ''), 'data-type': type, title: name + ' — اضغط لاختياره أو اسحبه إلى العالم' }, img, el('span', { text: name }), extra || null);
  // سحب من المكتبة إلى العالم
  let st = null;
  b.addEventListener('pointerdown', (e) => { if (e.button > 0 || e.target.closest('.del')) return; st = { x: e.clientX, y: e.clientY, obj: null, drag: false }; try { b.setPointerCapture(e.pointerId); } catch (er) { /* */ } });
  b.addEventListener('pointermove', (e) => {
    if (!st) return;
    if (!st.drag && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 14) { st.drag = true; pickType(type); }
    if (!st.drag) return;
    const pr = $('panel').getBoundingClientRect(), inside = e.clientX > pr.left && e.clientX < pr.right && e.clientY > pr.top && e.clientY < pr.bottom;
    if (inside) return;
    const s = surfaceHit(rayAt(e.clientX, e.clientY)); if (!s) return;
    if (!st.obj) { st.obj = ed.tools.object.make(snap(s.x), snap(s.z)); select(st.obj, 'objects'); }
    else { st.obj.pos = [snap(s.x), snap(s.z)]; touch(st.obj, 'objects'); }
  });
  const up = () => { if (!st) return; const s = st; st = null; if (s.obj) commit(); else if (!s.drag) pickType(type); };
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  return b;
}

function library(p) {
  clear(p); queue.length = 0;
  const groups = { ...GROUPS };
  for (const d of listPrefabs()) if (d.group && d.group !== '_' && !groups[d.group]) groups[d.group] = { name: d.group };
  const hasOther = listPrefabs().some((d) => !d.group);
  if (hasOther) groups.other = { name: 'أخرى' };
  if (!groups[tab] && tab !== 'models') tab = 'nature';
  const tabs = el('div', { class: 'tabs' });
  for (const id of [...Object.keys(groups), 'models']) tabs.append(el('button', { class: 'chip' + (id === tab ? ' on' : ''), onclick: () => { tab = id; library(p); } }, id === 'models' ? 'مجسّماتي' : groups[id].name));
  const grid = el('div', { class: 'grid' });
  if (tab === 'models') {
    grid.append(el('button', { class: 'item addm', onclick: () => $('file').click() }, el('span', { class: 'plus', html: icon('file-arrow-up') }), el('span', { text: 'أضف مجسّماً من جهازي' })));
    for (const m of listModels()) {
      const mb = m.size / 1048576, del = el('span', { class: 'del', title: 'احذف من مكتبتي', html: icon('trash'), onclick: (e) => {
        e.stopPropagation();
        confirmBox('حذف المجسّم', `سيُحذف «${m.name}» من مكتبتك. النسخ الموضوعة منه في الخرائط ستظهر صناديق وردية.`, 'احذف', () => { removeModel(m.name); dropThumb('model:' + m.name); store.del('models', m.name); if (ed.defaults.object.type === 'model:' + m.name) ed.defaults.object.type = 'palm'; ed.world.setMap(ed.map); library(p); });
      } });
      const it = itemButton('model:' + m.name, m.name, el('small', { class: mb > 4 ? 'heavy' : '', text: (mb < 0.1 ? '<0.1' : mb.toFixed(1)) + ' م.ب' }));
      it.append(del);
      if (mb > 2) it.append(el('span', { class: 'del slim', title: 'خفّف المجسّم: تصغير صوره إلى 1024 بكسل ليناسب الجوال', html: icon('sparkle'), onclick: async (e) => {
        e.stopPropagation(); toast('جارٍ تخفيف المجسّم…');
        try { const n = await shrinkModel(m.name); if (n) { dropThumb('model:' + m.name); ed.world.setMap(ed.map); toast(`خُفّف «${m.name}» من ${mb.toFixed(1)} إلى ${(n / 1048576).toFixed(1)} م.ب`); library(p); } else toast('هذا المجسّم خفيف أصلاً: صوره صغيرة'); } catch (er) { toast('تعذّر التخفيف: ' + er.message, 'err'); }
      } }));
      grid.append(it);
    }
  } else for (const d of listPrefabs()) {
    if ((d.group || 'other') !== tab) continue;
    const it = itemButton(d.id, d.name || d.id);
    if (!d.builtin && !d.fixed) it.append(el('span', { class: 'del', title: 'احذف هذا الجسم المضاف من المكتبة', html: icon('trash'), onclick: (e) => {
      e.stopPropagation();
      confirmBox('حذف الجسم', `سيُحذف «${d.name || d.id}» من مكتبتك في هذا المتصفح.`, 'احذف', async () => { unregisterPrefab(d.id); dropThumb(d.id); const all = (await store.get('kv', 'prefabs')) || {}; delete all[d.id]; await store.set('kv', 'prefabs', all); if (ed.defaults.object.type === d.id) ed.defaults.object.type = 'palm'; ed.world.setMap(ed.map); library(p); });
    } }));
    grid.append(it);
  }
  p.append(head('المكتبة'), tabs, grid);
  if (tab === 'models') p.append(el('p', { class: 'note', text: 'يمكنك أيضاً سحب ملف المجسّم (GLB أو GLTF) من جهازك وإفلاته داخل العالم مباشرة.' }));
  pump();
}

// ---------------- الأرض والجو ----------------
const SKYPAL = ['#0d47c9', '#2f8fd0', '#6ec1f0', '#9fd8e8', '#f59e42', '#e8697a', '#7b5ad6', '#0c1330', '#8e9aa8'];
function world(p) {
  clear(p);
  const w = ed.map.world, box = el('div', { class: 'wctl' });
  const o = (obj, colors) => Object.keys(obj).map((id) => ({ id, name: obj[id].name, color: colors ? obj[id].dot || obj[id].color : undefined, img: colors ? PHOTO_THUMBS[obj[id].tex] : undefined }));
  const specs = [
    { t: 'chips', label: 'هذه الخريطة للعبة', options: o(GAMES), get: () => ed.map.game || 'any', set: (v) => { ed.map.game = v; } },
    { t: 'chips', label: 'نوع الأرض', options: o(GROUNDS, true), get: () => w.ground, set: (v) => { w.ground = v; delete w.groundColor; } },
    { t: 'colors', label: 'لون الأرض', get: () => w.groundColor || '', set: (v) => { if (v) w.groundColor = v; else delete w.groundColor; }, reset: 'اللون الأصلي' },
    { t: 'step', label: 'عرض الخريطة', unit: ' م', step: 50, min: 50, max: 20000, get: () => w.size[0], set: (v) => { w.size[0] = v; } },
    { t: 'step', label: 'طول الخريطة', unit: ' م', step: 50, min: 50, max: 20000, get: () => w.size[1], set: (v) => { w.size[1] = v; } },
    { t: 'chips', label: 'الحدود', options: o(BORDERS), get: () => w.border, set: (v) => { w.border = v; } },
    { t: 'chips', label: 'الوقت', options: o(SKIES), get: () => w.sky, set: (v) => { w.sky = v; delete w.skyColor; } },
    { t: 'colors', label: 'لون السماء', palette: SKYPAL, get: () => w.skyColor || '', set: (v) => { if (v) w.skyColor = v; else delete w.skyColor; }, reset: 'اللون الأصلي' },
    { t: 'range', label: 'شدّة الإضاءة', min: 0.4, max: 1.6, step: 0.05, get: () => w.light || 1, set: (v) => { w.light = r2(v); } },
    { t: 'chips', label: 'الظلال في هذه الخريطة', options: [{ id: 'on', name: 'تعمل' }, { id: 'off', name: 'بلا ظلال — أخفّ' }], get: () => (w.shadows === false ? 'off' : 'on'), set: (v) => { ed.setShadows(v === 'on'); toast(v === 'on' ? 'الظلال تعمل في هذه الخريطة' : 'هذه الخريطة بلا ظلال: من يلعبها من أي جهاز فبلا ظلال، فتكون أخفّ'); } },
  ];
  renderControls(box, specs, (final, soft) => { ed.world.refreshEnv(); ed.invalidate(); if (final) { commit(); if (!soft) world(p); } });
  p.append(head('الأرض والجو'), box);
}
ed.on('library', () => { if (open === 'library') library($('panel')); });
ed.on('map', () => { if (open === 'world') world($('panel')); });
export { toast };
