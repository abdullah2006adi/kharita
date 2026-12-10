// الواجهة: شريط الأدوات، الشريط العلوي، شريط الخصائص، التلميح، أزرار الكاميرا، الاختصارات
import { ed, PALETTE } from './core.js';
import { rig, surfaceHit, rayAt, buildGrid } from './view.js';
import { $, el, icon, clear, toast } from './dom.js';
import { TOOLS, setTool } from './tools.js';
import { select, deselect, touch, add, deleteSelection, duplicateSelection, copySelection, paste, commit } from './actions.js';
import { undo, redo, canUndo, canRedo } from './history.js';
import { renderControls } from './controls.js';
import { PHOTO_THUMBS } from '../kit/photos.gen.js';
import { ROAD_EDGES, softGround, ROAD_PRESETS, ROAD_GROUND, ROAD_CENTERS, roadPreset, ROAD_TYPES, SHAPES, STYLES, ROOFS, GROUNDS, AREA_SHAPES, MARKERS, getPrefab, prefabInfo, getModel, setY, clamp, r2, DEG, hillH, hillMax } from '../kit/index.js';
import { openPanel, closePanel, panelOpen } from './panels.js';
import { mapsDialog, exportDialog, helpDialog, importFiles } from './dialogs.js';
import { startPlay } from './play.js';

/** أقل عرض مريح لعدد المسارات (3.5 م للمسار + كتفان) */
const laneWidth = (n) => (n <= 1 ? 8 : n * 7 + 2);
const opt = (o) => Object.keys(o).map((id) => ({ id, name: o[id].name }));
const C = { pr: opt(ROAD_PRESETS), ce: opt(ROAD_CENTERS), ln: [1, 2, 3, 4, 5, 6].map((n) => ({ id: n, name: String(n) })), st: opt(STYLES), sh: opt(SHAPES), rf: opt(ROOFS), rd: opt(ROAD_TYPES), ash: opt(AREA_SHAPES) };
const GR = Object.keys(GROUNDS).map((id) => ({ id, name: GROUNDS[id].name, color: GROUNDS[id].dot || GROUNDS[id].color, img: PHOTO_THUMBS[GROUNDS[id].tex] }));
let showNums = false;
/** نمط الطريق → مساحة (نوع الأرض تحت العجلات + نمط الطريق للمظهر) */
const presetToArea = (k, A) => { A.road = k; A.type = ROAD_GROUND[ROAD_PRESETS[k].type] || 'asphalt'; delete A.color; };
/** نمط مساحة → طريق */
const groundToRoad = (g, R) => { R.ground = g; delete R.color; R.edge = softGround(g) ? 'soft' : 'sharp'; };
const EDG = Object.keys(ROAD_EDGES).map((id) => ({ id, name: ROAD_EDGES[id].name, icon: id === 'soft' ? 'wave-sine' : 'line-segment' }));
const GRO = (g) => GR.find((o) => o.id === g);
const PRO = (k) => C.pr.find((o) => o.id === k);
const HILL = (v) => (v > 0 ? r2(v) + ' م' : 'سهل');           // ارتفاع التلّ: صفر = سهل مسطّح

/** خصائص العنصر المحدّد */
function selSpecs() {
  const e = ed.sel, k = ed.selKind, D = ed.defaults, S = [];
  const tail = () => { S.push({ t: 'sep' }, { t: 'btn', icon: 'copy', label: 'نسخة', fn: duplicateSelection }, { t: 'btn', icon: 'trash', label: 'حذف', cls: 'danger', fn: deleteSelection }, { t: 'toggle', icon: 'hash', label: 'أرقام', get: () => showNums, set: (v) => { showNums = v; } }); };
  if (k === 'roads') {
    if (e.ground) S.push({ t: 'chips', label: 'الخامة (من المساحات)', options: [GRO(e.ground), { id: '', name: 'خامة الطريق الأصلية', icon: 'arrow-counter-clockwise' }].filter(Boolean), get: () => e.ground, set: (v) => { if (!v) delete e.ground; } });
    S.push({ t: 'chips', label: 'النموذج', options: C.pr, get: () => roadPreset(e), set: (v) => { delete e.ground; const P = ROAD_PRESETS[v]; if (P.type === 'dirt') e.edge = 'soft'; else delete e.edge; e.type = P.type; e.width = P.width; if (P.lanes > 1) e.lanes = P.lanes; else delete e.lanes; if (P.center && P.center !== 'dash') e.center = P.center; else delete e.center; Object.assign(D.road, { type: P.type, width: P.width, lanes: P.lanes || 1, center: P.center || 'dash' }); } });
    if (e.type === 'asphalt') {
      S.push({ t: 'chips', label: 'المسارات في كل اتجاه', options: C.ln, get: () => e.lanes || 1, set: (v) => { if (v > 1) e.lanes = v; else delete e.lanes; e.width = Math.max(e.width, laneWidth(v)); D.road.lanes = v; D.road.width = e.width; } });
      S.push({ t: 'chips', label: 'خط الوسط', options: C.ce, get: () => e.center || 'dash', set: (v) => { if (v !== 'dash') e.center = v; else delete e.center; D.road.center = v; } });
    }
    S.push({ t: 'chips', label: 'الأطراف', options: EDG, get: () => e.edge || 'sharp', set: (v) => { if (v === 'soft') e.edge = v; else delete e.edge; D.road.edge = v; } });
    S.push({ t: 'step', label: 'العرض', unit: ' م', step: 1, min: 2, max: 60, get: () => e.width, set: (v) => { e.width = v; D.road.width = v; } });
    if (e.points.length >= 3) S.push({ t: 'toggle', icon: 'infinity', label: 'حلقة مغلقة', get: () => !!e.closed, set: (v) => { e.closed = v; } });
    S.push({ t: 'toggle', icon: 'bridge', label: 'حواجز الجسر', get: () => e.rails !== false, set: (v) => { if (v) delete e.rails; else e.rails = false; } });
    const p = e.points[ed.selPoint];
    if (p) {
      S.push({ t: 'sep' }, { t: 'step', label: 'ارتفاع النقطة', unit: ' م', step: 0.5, min: 0, max: 80, get: () => p[1], set: (v) => { p[1] = v; } });
      if (e.points.length > 2) S.push({ t: 'btn', icon: 'minus', label: 'حذف النقطة', fn: deleteSelection });
    }
    tail();
    if (showNums && p) S.push({ t: 'nums', fields: [{ label: 'x', get: () => p[0], set: (v) => { p[0] = v; } }, { label: 'z', get: () => p[2], set: (v) => { p[2] = v; } }, { label: 'الارتفاع y', get: () => p[1], set: (v) => { p[1] = Math.max(0, v); } }] });
  } else if (k === 'buildings') {
    S.push({ t: 'chips', label: 'الشكل', options: C.sh, get: () => e.shape, set: (v) => { e.shape = v; D.building.shape = v; if (v === 'ramp' && e.style === 'windows') e.style = 'plain'; } });
    S.push({ t: 'chips', label: 'الجدران', options: C.st, get: () => e.style, set: (v) => { e.style = v; D.building.style = v; } });
    if (e.shape !== 'ramp') S.push({ t: 'chips', label: 'السقف', options: C.rf, get: () => e.roof || 'flat', set: (v) => { e.roof = v; D.building.roof = v; } });
    S.push({ t: 'colors', label: 'اللون', get: () => e.color, set: (v) => { e.color = v; D.building.color = v; } });
    S.push({ t: 'step', label: 'الارتفاع', unit: ' م', step: 0.5, min: 0.5, max: 400, get: () => e.size[1], set: (v) => { e.size[1] = v; D.building.height = v; } });
    tail();
    if (showNums) S.push({ t: 'nums', fields: [
      { label: 'x', get: () => e.pos[0], set: (v) => { e.pos[0] = v; } }, { label: 'z', get: () => e.pos[e.pos.length - 1], set: (v) => { e.pos[e.pos.length - 1] = v; } },
      { label: 'ارتفاع القاعدة', get: () => (e.pos.length === 3 ? e.pos[1] : 0), set: (v) => setY(e, v > 0 ? v : null) },
      { label: 'العرض', get: () => e.size[0], set: (v) => { e.size[0] = Math.max(0.2, v); } }, { label: 'العمق', get: () => e.size[2], set: (v) => { e.size[2] = Math.max(0.2, v); } },
      { label: 'الدوران°', step: 5, get: () => e.rot || 0, set: (v) => { e.rot = v; } }] });
  } else if (k === 'walls') {
    S.push({ t: 'chips', label: 'الخامة', options: C.st.filter((o) => o.id !== 'windows' && o.id !== 'glass'), get: () => e.style, set: (v) => { e.style = v; D.wall.style = v; } });
    S.push({ t: 'colors', label: 'اللون', get: () => e.color, set: (v) => { e.color = v; D.wall.color = v; } });
    S.push({ t: 'step', label: 'الارتفاع', unit: ' م', step: 0.5, min: 0.5, max: 200, get: () => e.height, set: (v) => { e.height = v; D.wall.height = v; } });
    S.push({ t: 'step', label: 'السماكة', unit: ' م', step: 0.1, min: 0.1, max: 6, get: () => e.thick, set: (v) => { e.thick = v; D.wall.thick = v; } });
    tail();
    if (showNums) S.push({ t: 'nums', fields: [
      { label: 'من x', get: () => e.from[0], set: (v) => { e.from[0] = v; } }, { label: 'من z', get: () => e.from[1], set: (v) => { e.from[1] = v; } },
      { label: 'إلى x', get: () => e.to[0], set: (v) => { e.to[0] = v; } }, { label: 'إلى z', get: () => e.to[1], set: (v) => { e.to[1] = v; } },
      { label: 'ارتفاع القاعدة', get: () => e.y || 0, set: (v) => { e.y = Math.max(0, v); } }] });
  } else if (k === 'areas') {
    if (e.road) S.push({ t: 'chips', label: 'نمط الطريق', options: [PRO(e.road), { id: '', name: 'بلا نمط طريق', icon: 'arrow-counter-clockwise' }].filter(Boolean), get: () => e.road, set: (v) => { if (!v) delete e.road; } });
    S.push({ t: 'chips', label: 'النوع', options: GR, get: () => (e.road ? null : e.type), set: (v) => { e.type = v; delete e.road; delete e.color; D.area.type = v; delete D.area.road; } });
    S.push({ t: 'chips', label: 'الشكل', options: C.ash, get: () => e.shape, set: (v) => { e.shape = v; D.area.shape = v; } });
    S.push({ t: 'step', label: 'ارتفاع التلّ', step: 0.5, min: 0, max: hillMax(e), fmt: HILL, get: () => hillH(e), set: (v) => { if (v > 0) e.height = v; else delete e.height; } });
    S.push({ t: 'colors', label: 'اللون', get: () => e.color || '', set: (v) => { if (v) e.color = v; else delete e.color; }, reset: 'اللون الأصلي' });
    tail();
    if (showNums) S.push({ t: 'nums', fields: [
      { label: 'x', get: () => e.pos[0], set: (v) => { e.pos[0] = v; } }, { label: 'z', get: () => e.pos[1], set: (v) => { e.pos[1] = v; } },
      { label: 'العرض', get: () => e.size[0], set: (v) => { e.size[0] = Math.max(0.5, v); } }, { label: 'العمق', get: () => e.size[1], set: (v) => { e.size[1] = Math.max(0.5, v); } },
      { label: 'الدوران°', step: 5, get: () => e.rot || 0, set: (v) => { e.rot = v; } }] });
  } else if (k === 'objects') {
    const isModel = e.type.startsWith('model:'), def = isModel ? null : getPrefab(e.type), info = isModel ? null : prefabInfo(e.type);
    S.push({ t: 'label', text: isModel ? e.type.slice(6) : (def ? def.name : e.type) });
    if (info && info.texts.length) S.push({ t: 'text', label: 'النص', get: () => (e.text === undefined ? def.text || '' : e.text), set: (v) => { e.text = v; } });
    if (info && (info.tint || info.texts.length)) S.push({ t: 'colors', label: 'اللون', get: () => e.color || def.tint || '', set: (v) => { e.color = v; } });
    if (isModel) S.push({ t: 'colors', label: 'صبغة', get: () => e.color || '', set: (v) => { if (v) e.color = v; else delete e.color; }, reset: 'الأصلي' });
    const uni = !Array.isArray(e.scale);
    if (uni) S.push({ t: 'step', label: 'الحجم', step: 0.05, min: 0.05, max: 50, fmt: (v) => '×' + r2(v), get: () => e.scale || 1, set: (v) => { e.scale = v; D.scale[e.type] = v; } });
    S.push({ t: 'step', label: 'الدوران', step: 15, min: -180, max: 180, fmt: (v) => r2(v) + '°', get: () => e.rot || 0, set: (v) => { e.rot = v; D.rot = v; } });
    if (e.pos.length === 3) S.push({ t: 'btn', icon: 'arrows-vertical', label: 'أنزله إلى السطح', fn: () => { setY(e, null); touch(); commit(); refreshCtx(); } });
    tail();
    if (showNums) S.push({ t: 'nums', fields: [
      { label: 'x', get: () => e.pos[0], set: (v) => { e.pos[0] = v; } }, { label: 'z', get: () => e.pos[e.pos.length - 1], set: (v) => { e.pos[e.pos.length - 1] = v; } },
      { label: 'الارتفاع y', blank: true, placeholder: 'على السطح', get: () => (e.pos.length === 3 ? e.pos[1] : null), set: (v) => setY(e, v === null ? null : Math.max(0, v)) },
      { label: 'الحجم', step: 0.05, get: () => (uni ? e.scale || 1 : e.scale[0]), set: (v) => { e.scale = Math.max(0.02, v); } }] });
  } else if (k === 'markers') {
    const T = MARKERS[e.type] || { name: e.type };
    S.push({ t: 'label', text: T.name });
    if (e.points) {
      S.push({ t: 'step', label: 'السرعة', unit: ' م/ث', step: 5, min: 5, max: 200, get: () => e.speed || 25, set: (v) => { e.speed = v; } });
      if (e.points.length >= 3) S.push({ t: 'toggle', icon: 'infinity', label: 'مسار دائري', get: () => !!e.loop, set: (v) => { e.loop = v; } });
      const p = e.points[ed.selPoint];
      if (p) { S.push({ t: 'sep' }, { t: 'step', label: 'ارتفاع النقطة', unit: ' م', step: 1, min: 1, max: 300, get: () => p[1], set: (v) => { p[1] = v; } }); if (e.points.length > 2) S.push({ t: 'btn', icon: 'minus', label: 'حذف النقطة', fn: deleteSelection }); }
    } else if (T.dir !== false) S.push({ t: 'step', label: 'الاتجاه', step: 15, min: -180, max: 180, fmt: (v) => r2(v) + '°', get: () => e.dir || 0, set: (v) => { e.dir = v; } });
    S.push({ t: 'sep' }, { t: 'btn', icon: 'copy', label: 'نسخة', fn: duplicateSelection }, { t: 'btn', icon: 'trash', label: 'حذف', cls: 'danger', fn: deleteSelection });
  }
  return S;
}
/** خيارات الأداة قبل الرسم */
function toolSpecs() {
  const D = ed.defaults, t = ed.tool;
  if (t === 'road') {
    const setPreset = (v) => { const P = ROAD_PRESETS[v]; delete D.road.ground; D.road.edge = P.type === 'dirt' ? 'soft' : 'sharp'; Object.assign(D.road, { type: P.type, width: P.width, lanes: P.lanes || 1, center: P.center || 'dash' }); };
    const S = [];
    if (D.road.ground) S.push({ t: 'chips', label: 'الخامة (من المساحات)', options: [GRO(D.road.ground), { id: '', name: 'خامة الطريق الأصلية', icon: 'arrow-counter-clockwise' }].filter(Boolean), get: () => D.road.ground, set: (v) => { if (!v) delete D.road.ground; } });
    S.push({ t: 'chips', label: 'النموذج — اضغطه لتختار: طريق أو مساحة', options: C.pr, get: () => (D.road.ground ? null : roadPreset(D.road)), set: setPreset,
      choices: (o) => [{ label: 'طريق', icon: 'path', fn: () => setPreset(o.id) }, { label: 'مساحة', icon: 'square', fn: () => { presetToArea(o.id, D.area); D.area.shape = 'rect'; setTool('area'); toast('ارسم مساحة بنمط «' + o.name + '»: الخطوط تمتدّ على طول الضلع الأطول'); } }] });
    if (D.road.type === 'asphalt') S.push({ t: 'chips', label: 'المسارات في كل اتجاه', options: C.ln, get: () => D.road.lanes || 1, set: (v) => { D.road.lanes = v; D.road.width = Math.max(D.road.width, laneWidth(v)); } },
      { t: 'chips', label: 'خط الوسط', options: C.ce, get: () => D.road.center || 'dash', set: (v) => { D.road.center = v; } });
    S.push({ t: 'chips', label: 'الأطراف', options: EDG, get: () => D.road.edge || 'sharp', set: (v) => { D.road.edge = v; } });
    S.push({ t: 'step', label: 'العرض', unit: ' م', step: 1, min: 2, max: 60, get: () => D.road.width, set: (v) => { D.road.width = v; } });
    if (ed.tools.road.click) S.push({ t: 'btn', icon: 'check', label: 'تم', cls: 'go', fn: () => ed.tools.road.finishClick() });
    return S;
  }
  if (t === 'building') return [{ t: 'chips', label: 'الشكل', options: C.sh, get: () => D.building.shape, set: (v) => { D.building.shape = v; } },
    { t: 'chips', label: 'الجدران', options: C.st, get: () => D.building.style, set: (v) => { D.building.style = v; } },
    { t: 'chips', label: 'السقف', options: C.rf, get: () => D.building.roof, set: (v) => { D.building.roof = v; } },
    { t: 'colors', label: 'اللون', get: () => D.building.color, set: (v) => { D.building.color = v; } }];
  if (t === 'wall') return [{ t: 'chips', label: 'الخامة', options: C.st.filter((o) => o.id !== 'windows' && o.id !== 'glass'), get: () => D.wall.style, set: (v) => { D.wall.style = v; } },
    { t: 'colors', label: 'اللون', get: () => D.wall.color, set: (v) => { D.wall.color = v; } },
    { t: 'step', label: 'الارتفاع', unit: ' م', step: 0.5, min: 0.5, max: 200, get: () => D.wall.height, set: (v) => { D.wall.height = v; } },
    { t: 'step', label: 'السماكة', unit: ' م', step: 0.1, min: 0.1, max: 6, get: () => D.wall.thick, set: (v) => { D.wall.thick = v; } }];
  if (t === 'area') return [
    D.area.road ? { t: 'chips', label: 'نمط الطريق', options: [PRO(D.area.road), { id: '', name: 'بلا نمط طريق', icon: 'arrow-counter-clockwise' }].filter(Boolean), get: () => D.area.road, set: (v) => { if (!v) delete D.area.road; } } : null,
    { t: 'chips', label: 'النوع — اضغطه لتختار: مساحة أو طريق', options: GR, get: () => (D.area.road ? null : D.area.type), set: (v) => { D.area.type = v; delete D.area.road; },
      choices: (o) => [{ label: 'مساحة', icon: 'square', fn: () => { D.area.type = o.id; delete D.area.road; } }, { label: 'طريق', icon: 'path', fn: () => { groundToRoad(o.id, D.road); setTool('road'); toast('ارسم طريقاً بخامة «' + o.name + '»'); } }] },
    { t: 'chips', label: 'الشكل', options: C.ash, get: () => D.area.shape, set: (v) => { D.area.shape = v; } },
    { t: 'step', label: 'ارتفاع التلّ', step: 0.5, min: 0, max: 100, fmt: HILL, get: () => D.area.height || 0, set: (v) => { D.area.height = v; } }];
  if (t === 'marker') return [{ t: 'chips', label: 'العلامة', options: Object.keys(MARKERS).map((id) => ({ id, name: MARKERS[id].name, color: MARKERS[id].color })), get: () => D.marker.type, set: (v) => { D.marker.type = v; } }];
  if (t === 'paint') return [{ t: 'colors', label: 'اللون', get: () => D.paint, set: (v) => { D.paint = v; } }];
  return [];
}

let ctxMode = '';
export function refreshCtx() {
  const host = $('ctx'), useSel = ed.sel && !['paint', 'erase'].includes(ed.tool) && !(ed.tool === 'road' && ed.tools.road.click);
  // أداة العلامات تُبقي خيار نوع العلامة ظاهراً دائماً
  const specs = useSel ? (ed.tool === 'marker' ? [...toolSpecs(), { t: 'sep' }, ...selSpecs()] : selSpecs()) : toolSpecs();
  ctxMode = useSel ? 'sel' : 'tool';
  host.style.display = specs.length ? '' : 'none';
  renderControls(host, specs, (final, soft) => {
    if (ctxMode === 'sel' && ed.sel) touch();
    if (final) { if (ctxMode === 'sel') commit(); if (!soft) refreshCtx(); ed.emit('hint'); }
  });
}
function refreshHint() { const t = ed.tools[ed.tool]; $('hint').textContent = t && t.hint ? t.hint() : ''; }
function refreshTop() {
  $('undo').disabled = !canUndo(); $('redo').disabled = !canRedo();
  $('snap').classList.toggle('on', ed.opts.snap);
  const n = $('mapname'); if (document.activeElement !== n) n.value = ed.map ? ed.map.name : '';
}

export function initUI() {
  // ----- شريط الأدوات -----
  const tb = $('tools');
  for (const t of TOOLS) tb.append(el('button', { class: 'tool', id: 'tool-' + t.id, title: t.name, onclick: () => { closePanel(); setTool(t.id); if (t.id === 'object') openPanel('library'); } }, el('span', { html: icon(t.icon) }), el('b', { text: t.name })));
  tb.append(el('span', { class: 'gap' }));
  tb.append(el('button', { class: 'tool', id: 'tool-world', title: 'الأرض والجو', onclick: () => { if (panelOpen() === 'world') closePanel(); else openPanel('world'); } }, el('span', { html: icon('cloud-sun') }), el('b', { text: 'الأرض والجو' })));
  // ----- الشريط العلوي -----
  const top = $('top');
  const tbtn = (id, ic, title, fn, cls = '') => el('button', { class: 'tbtn ' + cls, id, title, onclick: fn, html: icon(ic) });
  const name = el('input', { id: 'mapname', class: 'mapname', type: 'text', maxlength: 60, title: 'اسم الخريطة', onchange: (e) => { ed.map.name = e.target.value.trim() || 'خريطة'; e.target.value = ed.map.name; commit(); } });
  top.append(
    el('div', { class: 'brand' }, el('span', { class: 'logo', html: icon('cube') }), name, el('span', { id: 'saved', class: 'saved' })),
    el('div', { class: 'tgroup' }, tbtn('undo', 'arrow-u-up-right', 'تراجع (Ctrl+Z)', () => undo()), tbtn('redo', 'arrow-u-up-left', 'إعادة (Ctrl+Y)', () => redo()),
      el('button', { class: 'tbtn wide', id: 'snap', title: 'الالتصاق بالشبكة والزوايا (G)', onclick: () => { ed.opts.snap = !ed.opts.snap; ed.invalidate(); refreshTop(); toast(ed.opts.snap ? 'الالتصاق يعمل: العناصر تلتصق بالأمتار والزوايا' : 'الشبكة متوقفة: حركة حرّة'); } }, el('span', { html: icon('magnet') }), el('b', { text: 'شبكة' }))),
    el('span', { class: 'grow' }),
    el('button', { class: 'playbtn', id: 'playbtn', title: 'جرّب الخريطة', onclick: playMenu }, el('span', { html: icon('play') }), el('b', { text: 'جرّب الخريطة' })),
    el('div', { class: 'tgroup' },
      el('button', { class: 'tbtn wide', id: 'addmodel', title: 'أضف مجسّماً من جهازك (ملف GLB أو GLTF): يظهر في وسط المنظر ويُحفظ في «مجسّماتي»', onclick: () => $('file').click() }, el('span', { html: icon('file-arrow-up') }), el('b', { text: 'أضف مجسّماً' })),
      el('button', { class: 'tbtn wide', id: 'mapsbtn', title: 'خرائطي: جديد، فتح، أمثلة', onclick: mapsDialog }, el('span', { html: icon('folder-open') }), el('b', { text: 'خرائطي' })),
      el('button', { class: 'tbtn wide', id: 'exportbtn', title: 'حفظ الخريطة في ملف', onclick: exportDialog }, el('span', { html: icon('floppy-disk') }), el('b', { text: 'تصدير' })),
      tbtn('helpbtn', 'question', 'كيف أستعمل المحرّر؟', helpDialog)));
  // ----- أزرار الكاميرا -----
  const cam = $('cam'), cb = (ic, title, fn) => el('button', { class: 'rb', title, html: icon(ic), onclick: fn });
  cam.append(
    cb('arrow-counter-clockwise', 'تدوير المنظر يساراً (Q)', () => rig.set({ yaw: rig.g.yaw - Math.PI / 4 })),
    cb('arrow-clockwise', 'تدوير المنظر يميناً (E)', () => rig.set({ yaw: rig.g.yaw + Math.PI / 4 })),
    cb('magnifying-glass-plus', 'تقريب', () => rig.set({ dist: rig.g.dist * 0.7 })),
    cb('magnifying-glass-minus', 'تبعيد', () => rig.set({ dist: rig.g.dist / 0.7 })),
    cb('cube-focus', 'تغيير زاوية النظر: من الأعلى / مائل / قريب من الأرض', () => { const p = rig.g.pitch; rig.set({ pitch: p > 1.2 ? 0.8 : p > 0.55 ? 0.3 : 1.5 }); }),
    cb('house', 'أظهر الخريطة كلها', () => rig.frame(null)));

  ed.on('tool', () => { for (const t of TOOLS) $('tool-' + t.id).classList.toggle('on', ed.tool === t.id); if (ed.tool !== 'object' && panelOpen() === 'library') closePanel(); refreshCtx(); });
  ed.on('select', () => { refreshCtx(); refreshHint(); });
  ed.on('hint', () => { refreshHint(); if (ed.tool === 'road') refreshCtx(); });
  ed.on('history', refreshTop); ed.on('map', () => { refreshTop(); refreshCtx(); refreshHint(); });
  let gsz = ''; const regrid = () => { if (!ed.map) return; const k = ed.map.world.size.join('x'); if (k !== gsz) { gsz = k; buildGrid(); } };
  ed.on('map', regrid); ed.on('change', regrid);
  ed.on('change', () => { document.title = (ed.map ? ed.map.name + ' — ' : '') + 'محرّر الخرائط'; });
  ed.on('panel', () => { $('tool-world').classList.toggle('on', panelOpen() === 'world'); });
  ed.emit('tool'); refreshHint(); refreshTop();

  // ----- لوحة المفاتيح -----
  ed.on('key', (e) => {
    if (ed.playing) return;
    const t = ed.tools[ed.tool]; if (t && t.key && t.key(e)) { e.preventDefault(); return; }
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if (ctrl && e.code === 'KeyY') { e.preventDefault(); redo(); }
    else if (ctrl && e.code === 'KeyD') { e.preventDefault(); duplicateSelection(); }
    else if (ctrl && e.code === 'KeyC') copySelection();
    else if (ctrl && e.code === 'KeyV') paste();
    else if (ctrl && e.code === 'KeyS') { e.preventDefault(); exportDialog(); }
    else if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); deleteSelection(); }
    else if (e.code === 'Escape') { if (document.querySelector('.modal-back')) document.querySelector('.modal-back').remove(); else if (panelOpen() && ed.tool !== 'object') closePanel(); else if (ed.sel) deselect(); else setTool('select'); }
    else if (!ctrl && e.code === 'KeyG') $('snap').click();
    else if (!ctrl && e.code === 'KeyF') { const f = ed.sel && ed.world.frame(ed.sel); if (f) rig.set({ target: { x: f.x, y: 0, z: f.z }, dist: clamp(Math.max(f.w, f.d, f.h) * 3, 12, 600) }); }
    else if (!ctrl && /^Digit[1-9]$/.test(e.code)) { const t2 = TOOLS[+e.code.slice(5) - 1]; if (t2) $('tool-' + t2.id).click(); }
  });

  // ----- السحب والإفلات من الجهاز -----
  let depth = 0; const drop = $('drop');
  addEventListener('dragenter', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { depth++; drop.classList.add('show'); e.preventDefault(); } });
  addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) drop.classList.remove('show'); });
  addEventListener('drop', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); depth = 0; drop.classList.remove('show');
    if (ed.playing) return;
    const s = surfaceHit(rayAt(e.clientX, e.clientY)); importFiles(e.dataTransfer.files, s ? [s.x, s.z] : null);
  });
  $('file').addEventListener('change', (e) => { if (e.target.files.length) importFiles(e.target.files, null); e.target.value = ''; });
}

function playMenu() {
  const old = document.querySelector('.pop'); if (old) { old.remove(); return; }
  const b = $('playbtn').getBoundingClientRect();
  const go = (mode) => { pop.remove(); startPlay(mode); };
  const pop = el('div', { class: 'pop', style: `top:${b.bottom + 8}px;left:${Math.max(8, b.left + b.width / 2 - 150)}px` },
    el('button', { class: 'bigopt', onclick: () => go('drive') }, el('span', { html: icon('car') }), el('b', { text: 'قيادة سيارة' }), el('small', { text: 'مثل «تفحيط الأسئلة»' })),
    el('button', { class: 'bigopt', onclick: () => go('walk') }, el('span', { html: icon('person-simple-walk') }), el('b', { text: 'مشي بمنظور اللاعب' }), el('small', { text: 'مثل «قنّاص الإجابات»' })));
  document.body.append(pop);
  setTimeout(() => addEventListener('pointerdown', function h(e) { if (!pop.contains(e.target)) { pop.remove(); } removeEventListener('pointerdown', h); }), 0);
}
export { PALETTE };
