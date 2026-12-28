// الواجهة: شريط الأدوات، الشريط العلوي، شريط الخصائص، التلميح، أزرار الكاميرا، الاختصارات
import { ed, PALETTE } from './core.js';
import { rig, surfaceHit, rayAt, buildGrid } from './view.js';
import { FLY_MIN, FLY_MAX, flyLevel, setFlyLevel } from './input.js';
import { $, el, icon, clear, toast } from './dom.js';
import { TOOLS, setTool } from './tools.js';
import { select, deselect, touch, touchGroup, add, deleteSelection, duplicateSelection, copySelection, paste, commit, selectAll, groupBounds, boundsOf, countAr, layerList, turnParts, selPts, TOOL_KIND, toolItems } from './actions.js';
import { doCopy, pasteButton } from './clip.js';
const COPY_T = 'انسخه (Ctrl+C) لتلصقه بـ Ctrl+V هنا أو في خريطة أخرى';
import { refreshView } from './layers.js';
import { undo, redo, canUndo, canRedo } from './history.js';
import { renderControls } from './controls.js';
import { PHOTO_THUMBS } from '../kit/photos.gen.js';
import { ROAD_EDGES, softGround, ROAD_PRESETS, ROAD_GROUND, ROAD_CENTERS, roadPreset, ROAD_TYPES, SHAPES, STYLES, ROOFS, GROUNDS, AREA_SHAPES, MARKERS, getPrefab, prefabInfo, getModel, setY, OBJ_MATS, objMat, objMass, pushPrefab, clamp, r2, DEG, hillH, hillMax, waterMax, WATER_DEPTH, TUNNEL, flatRoad, wallFrame } from '../kit/index.js';
import { openPanel, closePanel, panelOpen } from './panels.js';
import { mapsDialog, exportDialog, helpDialog, importFiles } from './dialogs.js';
import { startPlay } from './play.js';
import { guessMass } from './bodies.js';
import { partCount, splitObject } from './split.js';
import { ERASE_MIN, ERASE_MAX, onlyName, erasable } from './erase.js';
import { theBounds, sizeText, holdsStart, stateText, fromWall } from './bounds.js';

/** أقل عرض مريح لعدد المسارات (3.5 م للمسار + كتفان) */
const laneWidth = (n) => (n <= 1 ? 8 : n * 7 + 2);
const opt = (o) => Object.keys(o).map((id) => ({ id, name: o[id].name }));
const C = { pr: opt(ROAD_PRESETS), ce: opt(ROAD_CENTERS), ln: [1, 2, 3, 4, 5, 6].map((n) => ({ id: n, name: String(n) })), st: opt(STYLES), sh: opt(SHAPES), rf: opt(ROOFS), rd: opt(ROAD_TYPES), ash: opt(AREA_SHAPES) };
const GR = Object.keys(GROUNDS).map((id) => ({ id, name: GROUNDS[id].name, color: GROUNDS[id].dot || GROUNDS[id].color, img: PHOTO_THUMBS[GROUNDS[id].tex] }));
let showNums = false;
const MATS = Object.keys(OBJ_MATS).map((id) => ({ id, name: OBJ_MATS[id].name, color: OBJ_MATS[id].bits }));   // مواد الأجسام: صوت الاصطدام وأثره
const FLO = GR.filter((o) => o.id !== 'water');                    // ستايلات أرضية النفق: كل أنواع الأرض إلا الماء
const TW2 = TUNNEL.wall * 2, TRF = TUNNEL.roof;
/** نمط الطريق → مساحة (نوع الأرض تحت العجلات + نمط الطريق للمظهر) */
const presetToArea = (k, A) => { A.road = k; A.type = ROAD_GROUND[ROAD_PRESETS[k].type] || 'asphalt'; delete A.color; };
/** نمط مساحة → طريق */
const groundToRoad = (g, R) => { R.ground = g; delete R.color; if (softGround(g)) R.edge = 'soft'; else delete R.edge; };   // المرصوف والماء: أطراف تلقائية
const TEDG = [{ id: 'auto', name: 'تلقائية', icon: 'sparkle' }, { id: 'sharp', name: 'حادّة', icon: 'line-segment' }, { id: 'soft', name: 'ناعمة', icon: 'wave-sine' }];
const AEDG = [{ id: 'auto', name: 'تلقائية', icon: 'sparkle' }, { id: 'soft', name: 'مختلطة', icon: 'wave-sine' }, { id: 'sharp', name: 'حادّة', icon: 'line-segment' }];
const EDG = Object.keys(ROAD_EDGES).map((id) => ({ id, name: ROAD_EDGES[id].name, icon: id === 'soft' ? 'wave-sine' : id === 'auto' ? 'sparkle' : 'line-segment' }));
const GRO = (g) => GR.find((o) => o.id === g);
const PRO = (k) => C.pr.find((o) => o.id === k);
const HILL = (v) => (v > 0 ? 'تلّ ' + r2(v) + ' م' : v < 0 ? 'وادٍ ' + r2(-v) + ' م' : 'سهل');   // موجب تلّ، سالب وادٍ، صفر سهل
// الستايلات مشتركة بين أداة الطريق وأداة المساحة: قائمة واحدة بالترتيب نفسه (نماذج الطرق ثم أنواع الأرض) تظهر في الأداتين،
// وما تختاره يُطبَّق على ما ترسمه الأداة المفتوحة: طريقاً أو مساحة. المعرّف «r:» لنموذج طريق و«g:» لنوع أرض.
const STY = [...C.pr.map((o) => ({ ...o, id: 'r:' + o.id, icon: 'road-horizon' })), ...GR.map((o) => ({ ...o, id: 'g:' + o.id }))];
const roadSty = (r) => (r.ground ? 'g:' + r.ground : 'r:' + roadPreset(r));
const areaSty = (a) => (a.road ? 'r:' + a.road : 'g:' + a.type);
/** يطبّق ستايلاً على طريق (أو على إعدادات أداة الطريق) */
function styToRoad(v, r, isDefaults) {
  const k = v.slice(2);
  if (v[0] === 'g') { groundToRoad(k, r); return; }
  const P = ROAD_PRESETS[k]; delete r.ground;
  if (isDefaults) { if (P.type === 'dirt') r.edge = 'soft'; else delete r.edge; Object.assign(r, { type: P.type, width: P.width, lanes: P.lanes || 1, center: P.center || 'dash' }); return; }
  if (P.type === 'dirt') r.edge = 'soft'; else delete r.edge;
  r.type = P.type; r.width = P.width; if (P.lanes > 1) r.lanes = P.lanes; else delete r.lanes; if (P.center && P.center !== 'dash') r.center = P.center; else delete r.center;
}
/** يطبّق ستايلاً على مساحة (أو على إعدادات أداة المساحة) */
function styToArea(v, a) { const k = v.slice(2); if (v[0] === 'r') { presetToArea(k, a); a.shape = 'rect'; } else { a.type = k; delete a.road; delete a.color; } if (!isWater(a)) { delete a.depth; delete a.waves; } }
const isWater = (a) => a.type === 'water' && !a.road;
function layerBox(o) {
  if (o.points) { const sh = ed.world.shapeOf(o); if (sh) return [sh.box.x0, sh.box.z0, sh.box.x1, sh.box.z1]; }
  const R = Math.hypot(o.size[0], o.size[1]) / 2; return [o.pos[0] - R, o.pos[1] - R, o.pos[0] + R, o.pos[1] + R];
}
/** ترتيب الطبقة (طريقاً كانت أو مساحة، أو عدّة طبقات محدَّدة معاً): فوق المتداخل معها الذي فوقها أو تحت الذي تحتها، أو فوق الكل أو تحت الكل.
 *  المحدَّدة معاً تحافظ على ترتيبها بينها */
function moveLayer(sel, how) {
  const L = layerList(), S = new Set(sel.filter((o) => L.includes(o))), one = S.size === 1; if (!S.size) return;
  const ov = (a, o) => { const b = layerBox(a), c = layerBox(o); return c[0] <= b[2] && c[2] >= b[0] && c[1] <= b[3] && c[3] >= b[1]; };
  let moved = false;
  if (how === 'top' || how === 'bottom') {
    const mine = L.filter((o) => S.has(o)), rest = L.filter((o) => !S.has(o)), N = how === 'top' ? rest.concat(mine) : mine.concat(rest);
    moved = N.some((o, k) => o !== L[k]); L.splice(0, L.length, ...N);
  } else {
    const up = how === 'up', order = L.filter((o) => S.has(o)); if (up) order.reverse();
    for (const e of order) {
      const i = L.indexOf(e); let j = -1;
      for (let k = up ? i + 1 : i - 1; up ? k < L.length : k >= 0; k += up ? 1 : -1) {
        if (!ov(e, L[k])) continue;
        if (!S.has(L[k])) j = k;                  // يتجاوز أقرب طبقة متداخلة معه، ولا يتجاوز طبقة محدَّدة معه
        break;
      }
      if (j < 0) continue;
      L.splice(i, 1); L.splice(j, 0, e); moved = true;
    }
  }
  if (!moved) { toast(how === 'top' || how === 'up' ? (one ? 'هو فوق كل ما يتداخل معه' : 'المحدَّد فوق كل ما يتداخل معه') : (one ? 'هو تحت كل ما يتداخل معه' : 'المحدَّد تحت كل ما يتداخل معه')); return; }
  L.forEach((o, k) => { o.z = k; });
  ed.world.relayer(); commit(); ed.invalidate();
  toast(one ? { top: 'صار فوق كل الطرق والمساحات', bottom: 'صار تحت كل الطرق والمساحات', up: 'صعد فوق ما كان فوقه', down: 'نزل تحت ما كان تحته' }[how]
    : { top: 'صار المحدَّد فوق كل الطرق والمساحات', bottom: 'صار المحدَّد تحت كل الطرق والمساحات', up: 'صعد المحدَّد فوق ما كان فوقه', down: 'نزل المحدَّد تحت ما كان تحته' }[how]);
}
const layerBtns = (es) => [{ t: 'label', icon: 'stack', text: 'ترتيب الطبقة' },
  { t: 'btn', icon: 'arrow-line-up', label: 'فوق الكل', title: 'فوق كل الطرق والمساحات', fn: () => moveLayer(es, 'top') },
  { t: 'btn', icon: 'arrow-up', label: 'للأعلى', title: 'فوق الطريق أو المساحة المتداخلة معه التي فوقه', fn: () => moveLayer(es, 'up') },
  { t: 'btn', icon: 'arrow-down', label: 'للأسفل', title: 'تحت الطريق أو المساحة المتداخلة معه التي تحته', fn: () => moveLayer(es, 'down') },
  { t: 'btn', icon: 'arrow-line-down', label: 'تحت الكل', title: 'تحت كل الطرق والمساحات', fn: () => moveLayer(es, 'bottom') }];
/** المساحة التي تحت الطريق: أعلى ما يمرّ به رتبةً (لا الماء)، أو null */
function areaUnder(r) {
  let host = null, hr = -1;
  for (const p of r.points) for (const a of ed.map.areas) if (!isWater(a) && ed.world.inArea(a, p[0], p[2])) { const k = ed.world.rankOf(a); if (k > hr) { hr = k; host = a; } }
  return host;
}
/**
 * دمج الطبقات: المحدَّد كله يصير طبقةً واحدة هي المساحة — الطريق لونٌ على سطحها (على مستواها تماماً، بلا ارتفاع ولا حافّة تُصدم)،
 * والمساحة الأخرى تتّحد بها فيبقى شكلهما كما هو. لا تبقى طبقةٌ ملتصقة بطبقة: ما دُمج يصير من أجزاء المساحة (parts) يتحرّك ويُحذف معها.
 */
function mergeLayers(es) {
  const R = es.filter((o) => o.points), A = es.filter((o) => !o.points);
  let host = null;
  if (A.length) { for (const a of A) if (!host || ed.world.rankOf(a) < ed.world.rankOf(host)) host = a; }       // أدنى المساحات المحدَّدة هي الأساس، وما فوقها يُدمج فيها
  else for (const r of R) { host = areaUnder(r); if (host) break; }
  if (!host) { toast('لا مساحة تحت الطريق ليُدمج فيها — ارسم مساحة تحته، أو حدِّدها معه (Ctrl مع النقر) ثم اضغط «دمج الطبقات»'); return; }
  const rest = [...A.filter((a) => a !== host), ...R]; if (!rest.length) { toast('حدِّد مع المساحة طريقاً أو مساحة أخرى لتدمجهما'); return; }
  const P = host.parts || (host.parts = {}); P.roads = P.roads || []; P.areas = P.areas || [];
  let bridge = false;
  for (const o of layerList().filter((x) => rest.includes(x))) {                // من الأسفل إلى الأعلى: ما كان فوق يبقى ظاهراً فوق
    if (o.points) {
      const i = ed.map.roads.indexOf(o); if (i >= 0) ed.map.roads.splice(i, 1);
      if (o.points.some((p) => p[1] > 0)) bridge = true; flatRoad(o); P.roads.push(o);
    } else {
      const i = ed.map.areas.indexOf(o); if (i >= 0) ed.map.areas.splice(i, 1);
      const q = o.parts; delete o.parts; delete o.z; P.areas.push(o);
      if (q) { P.areas.push(...(q.areas || [])); P.roads.push(...(q.roads || [])); }      // وما كان مدمجاً فيها يصير من أجزاء الأساس
    }
  }
  ed.world.refresh('areas', host); ed.world.refreshAllRoads(); ed.world.relayer();
  select(host, 'areas'); commit(); ed.emit('map'); ed.emit('select'); ed.invalidate();
  toast((rest.length > 1 ? 'صار المحدَّد كله طبقة واحدة: مساحة' : rest[0].points ? 'صار الطريق لوناً على المساحة: طبقة واحدة (مساحة)' : 'صارت المساحتان مساحة واحدة، وشكلهما كما هو')
    + (bridge ? ' — وما كان مرتفعاً من الطريق نزل إلى سطحها' : ''));
}
/** فكّ الدمج: ما دُمج في المساحة يرجع طبقاتٍ مستقلة كما كان (المساحات فوقها، والطرق فوق الكل) */
function unmergeArea(a) {
  const P = a.parts; if (!P) return; delete a.parts;
  ed.world.refresh('areas', a);
  const L = [];
  for (const q of P.areas || []) { add('areas', q, true); L.push(q); }
  for (const r of P.roads || []) { add('roads', r, true); L.push(r); }
  ed.world.refreshAllRoads(); ed.world.relayer();
  select(a, 'areas'); commit(); ed.emit('map'); ed.emit('select'); ed.invalidate();
  toast('فُكّ الدمج: رجع ' + countAr(L.length) + ' طبقاتٍ مستقلة');
}
const partsCount = (a) => (a.parts ? (a.parts.roads || []).length + (a.parts.areas || []).length : 0);
const MERGE_TIP = 'اجعل المحدَّد كله طبقة واحدة هي المساحة: الطريق يصير لوناً على سطحها (على مستواها تماماً، فلا تصطدم به السيارة ولا تصعد عليه) ويبقى له نوعه وخطوطه، والمساحة الأخرى تتّحد بها ويبقى شكلهما كما هو';
const mergeBtns = (es) => [{ t: 'btn', icon: 'stack-plus', label: 'دمج الطبقات', title: MERGE_TIP, fn: () => mergeLayers(es) }];
/** خيارات المحدَّد المتعدّد: عدده، ترتيب طبقاته معاً، نسخة، حذف */
function groupSpecs() {
  const G = ed.group, lay = G.filter((g) => g.kind === 'areas' || g.kind === 'roads').map((g) => g.e);
  const S = [{ t: 'label', icon: 'selection-all', text: 'المحدَّد: ' + countAr(G.length) }];
  // كلها من نوع واحد (مجسّمات، أو طرق، أو أنفاق، أو مساحات…): تظهر خصائصها كما تظهر للواحد، وما يُغيَّر يُطبَّق على الجميع دفعة واحدة
  S.push(...sharedSpecs(G));
  if (lay.length) S.push({ t: 'sep' }, ...layerBtns(lay));
  if (lay.length > 1) S.push({ t: 'sep' }, ...mergeBtns(lay));
  S.push({ t: 'sep' }, { t: 'btn', icon: 'copy', label: 'نسخة', title: 'نسخة من المحدَّد كله بجانبه (Ctrl+D)', fn: duplicateSelection },
    { t: 'btn', icon: 'clipboard-text', label: 'انسخ', title: COPY_T, fn: () => doCopy() },
    { t: 'btn', icon: 'trash', label: 'حذف', cls: 'danger', title: 'احذف المحدَّد كله (Delete)', fn: deleteSelection });
  return S;
}
/** خصائص المحدَّد المتعدّد إن كان من نوع واحد: خصائص أحدها (المختار آخراً)، وكل تغيير يُعاد على كل واحد منها بخصائصه هو */
function sharedSpecs(G) {
  const k = G[0].kind; if (!G.every((g) => g.kind === k)) return [];
  const T = (e) => (k === 'walls' ? (e.tunnel ? 't' : 'w') : k === 'areas' ? (e.height ? 'h' : 'a') : '');   // الأنفاق مع الأنفاق، والتضاريس مع التضاريس
  if (!G.every((g) => T(g.e) === T(G[0].e))) return [];
  const lead = G.some((g) => g.e === ed.sel) ? ed.sel : G[G.length - 1].e;
  const build = (e) => { const sp = ed.selPoint; ed.selPoint = -1; try { return selSpecs(e, k); } finally { ed.selPoint = sp; } };
  const keep = (x) => x.t !== 'btn' && x.t !== 'nums' && !(x.t === 'toggle' && x.label === 'أرقام') && !(x.t === 'label' && /نقطة|نقاط/.test(x.text || ''));
  const key = (x) => x.t + '|' + (x.label || '');
  const base = build(lead).filter(keep);
  for (const x of base) if (typeof x.set === 'function') {
    const kx = key(x);
    x.set = (v) => { for (const g of G) { if (g.e._lock) continue; const m = build(g.e).find((y) => key(y) === kx && typeof y.set === 'function'); if (m) { try { m.set(v); } catch (er) { /* خاصية لا تنطبق على هذا العنصر */ } } } };
  }
  while (base.length && base[base.length - 1].t === 'sep') base.pop();
  return base.length ? [{ t: 'sep' }, ...base] : [];
}
/** خصائص الطبقة المقفلة: تُعرض كما هي للقراءة فقط — لا أزرار تعديل، وأي محاولة تغيير تُرفض بتنبيه */
function lockedView(S) {
  const out = [{ t: 'label', icon: 'lock-simple', text: 'مقفلة: للعرض فقط — افتح قفلها من نافذة الطبقات لتعدّلها' }];
  for (const x of S) {
    if (x.t === 'btn') continue;
    if (typeof x.set === 'function') out.push({ ...x, set: () => { toast('هذه الطبقة مقفلة: افتح قفلها من نافذة الطبقات لتعدّلها'); setTimeout(refreshCtx, 0); } });
    else out.push(x);
  }
  while (out.length && out[out.length - 1].t === 'sep') out.pop();
  return out;
}
const DEP = (v) => r2(v) + ' م';
const marked = (r) => r.type === 'asphalt' && (!r.ground || /^asphalt/.test(r.ground));   // طريق تُرسم عليه خطوط المسارات
/** عمق الماء وأمواج الشاطئ (لمساحة الماء)، أو ارتفاع التلّ (لغيرها) */
function areaExtra(a, hill) {
  if (!isWater(a)) return [hill, { t: 'num', label: 'اكتب الارتفاع', unit: 'م', step: 0.5, min: hill.min, max: hill.max, title: 'الارتفاع بالمتر: موجب لتلّ، سالب لوادٍ، صفر لسهل — بلا حدّ', note: 'مثلاً: 120 تلّ · ‎-40 وادٍ · 0 سهل', get: hill.get, set: hill.set }];
  return [{ t: 'step', label: 'العمق', step: 0.5, min: 0.5, max: 30, fmt: DEP, get: () => (a.depth > 0 ? a.depth : WATER_DEPTH), set: (v) => { a.depth = v; } },
    { t: 'toggle', icon: 'wave-sine', label: 'أمواج الشاطئ', title: 'الماء يتقدّم على اليابسة ثم ينحسر كأمواج الشاطئ', get: () => !!a.waves, set: (v) => { if (v) a.waves = true; else delete a.waves; } }];
}

/** خصائص العنصر المحدّد */
function selSpecs(e = ed.sel, k = ed.selKind) {
  const D = ed.defaults, S = [];
  const tail = () => {
    S.push({ t: 'sep' });
    // الممحاة من خصائص المحدَّد: تُفتح مقيَّدةً به، فلا يُمسح إلا منه ما دام هو المحدَّد (لا ما فوقه ولا ما تحته)
    if (erasable(e, k) && !e._lock) S.push({ t: 'btn', icon: 'eraser', label: 'ممحاة', title: 'امحُ من هذا العنصر وحده: تبقى الممحاة مقيَّدة به ما دام محدَّداً، فلا تمسّ ما فوقه ولا ما تحته', fn: () => ed.tools.erase.lockTo(e, k) });
    S.push({ t: 'btn', icon: 'copy', label: 'نسخة', fn: duplicateSelection }, { t: 'btn', icon: 'clipboard-text', label: 'انسخ', title: COPY_T, fn: () => doCopy() }, { t: 'btn', icon: 'trash', label: 'حذف', cls: 'danger', fn: deleteSelection }, { t: 'toggle', icon: 'hash', label: 'أرقام', get: () => showNums, set: (v) => { showNums = v; } });
  };
  if (k === 'roads') {
    S.push({ t: 'chips', label: 'الستايل', options: STY, get: () => roadSty(e), set: (v) => { styToRoad(v, e); styToRoad(v, D.road, true); } });
    if (marked(e)) {
      S.push({ t: 'chips', label: 'عدد المسارات في كل جهة', title: 'كم مساراً للسيارات في كل جهة من الطريق: يزيد عرضه وتُرسم بينها خطوط متقطّعة', options: C.ln, get: () => e.lanes || 1, set: (v) => { if (v > 1) e.lanes = v; else delete e.lanes; e.width = Math.max(e.width, laneWidth(v)); D.road.lanes = v; D.road.width = e.width; } });
      S.push({ t: 'chips', label: 'خط الوسط', options: C.ce, get: () => e.center || 'dash', set: (v) => { if (v !== 'dash') e.center = v; else delete e.center; D.road.center = v; } });
    }
    S.push({ t: 'chips', label: 'الأطراف', options: EDG, get: () => e.edge || 'auto', set: (v) => { if (v === 'auto') delete e.edge; else e.edge = v; D.road.edge = v; } });
    S.push({ t: 'step', label: 'العرض', unit: ' م', step: 1, min: 2, max: 60, get: () => e.width, set: (v) => { e.width = v; D.road.width = v; } });
    if (e.points.length >= 3) S.push({ t: 'toggle', icon: 'infinity', label: 'حلقة مغلقة', get: () => !!e.closed, set: (v) => { e.closed = v; } });
    if (e.merge) S.push({ t: 'btn', icon: 'stack', label: 'فكّ الدمج', title: 'أرجع الطريق طبقة عادية فوق الأرض', fn: () => { delete e.merge; touch(e, 'roads'); commit(); refreshCtx(); } });
    else S.push({ t: 'btn', icon: 'stack-plus', label: 'دمج بالمساحة التي تحته', title: 'يصير الطريق لوناً على المساحة التي تحته: طبقة واحدة (مساحة) على مستواها تماماً، فلا تصطدم به السيارة ولا تصعد عليه', fn: () => mergeLayers([e]) });
    if (!e.merge) S.push({ t: 'toggle', icon: 'bridge', label: 'حواجز الجسر', get: () => e.rails !== false, set: (v) => { if (v) delete e.rails; else e.rails = false; } });
    const p = e.points[ed.selPoint], SP = selPts();
    if (p && SP.length > 1) S.push(...multiPts(e, SP, 0, 80));
    else if (p) {
      S.push({ t: 'sep' });
      if (!e.merge) S.push({ t: 'step', label: 'ارتفاع النقطة ' + (ed.selPoint + 1), unit: ' م', step: 0.5, min: 0, max: 80, get: () => p[1], set: (v) => { p[1] = v; } });
      if (e.points.length > 2) S.push({ t: 'btn', icon: 'minus', label: 'حذف النقطة', fn: deleteSelection });
    }
    S.push(...layerBtns([e]));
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
  } else if (k === 'walls' && e.tunnel) {
    S.push({ t: 'label', icon: 'subway', text: 'نفق' });
    S.push({ t: 'chips', label: 'الأرضية', title: 'سطح أرضية النفق من الداخل، ولا يتأثر بما حوله: تحت الرمل يبقى أسفلتاً إن اخترت الأسفلت، فلا يثور تحت السيارة تراب', options: FLO, get: () => e.floor || 'asphalt', set: (v) => { e.floor = v; D.tunnel.floor = v; } });
    S.push({ t: 'step', label: 'العرض من الداخل', unit: ' م', step: 1, min: 4, max: 100, get: () => r2(e.thick - TW2), set: (v) => { e.thick = v + TW2; D.tunnel.thick = e.thick; } });
    S.push({ t: 'step', label: 'الارتفاع من الداخل', unit: ' م', step: 0.5, min: 2.5, max: 40, get: () => r2(e.height - TRF), set: (v) => { e.height = v + TRF; D.tunnel.height = e.height; } });
    if (!e.points || e.points.length === 2) S.push({ t: 'step', label: 'الطول', unit: ' م', step: 5, min: 5, max: 5000, get: () => r2(wallFrame(e).len),
      set: (v) => { const f = wallFrame(e), ux = (e.to[0] - e.from[0]) / f.len, uz = (e.to[1] - e.from[1]) / f.len; e.from = [r2(f.cx - ux * v / 2), r2(f.cz - uz * v / 2)]; e.to = [r2(f.cx + ux * v / 2), r2(f.cz + uz * v / 2)]; if (e.points) { e.points[0][0] = e.from[0]; e.points[0][2] = e.from[1]; e.points[1][0] = e.to[0]; e.points[1][2] = e.to[1]; } } });
    S.push({ t: 'step', label: 'الرفع عن الأرض (سالب: مُنزَل فيها)', unit: ' م', step: 0.5, min: -2000, max: 2000, get: () => e.y || 0, set: (v) => { if (v) e.y = v; else delete e.y; D.tunnel.y = v || 0; } });
    S.push({ t: 'chips', label: 'الأطراف', title: 'طرف أرضيّة النفق عند الفوهة حيث تلاقي الأرض خارجه: ناعمة تذوب في الأرض بحافة متعرّجة كأطراف الطريق، أو حادّة تنتهي بخطٍّ مستقيم عند الفوهة، أو تلقائية (ناعمة حيث خارج الفوهة رمل أو تراب)', options: TEDG, get: () => e.edge || 'auto', set: (v) => { if (v === 'auto') delete e.edge; else e.edge = v; } });
    S.push({ t: 'toggle', icon: 'lightbulb', label: 'إنارة', get: () => e.lights !== false, set: (v) => { if (v) delete e.lights; else e.lights = false; } });
    S.push({ t: 'toggle', icon: 'eye-slash', label: 'إخفاء الجدار', title: 'يُخفي جدار النفق وسقفه أثناء التحرير فقط، فترى شارعه وأنت ترفع نقاطه وتخفضها — ويظهر كاملاً في «جرّب الخريطة» وفي اللعبة', get: () => !!e._noShell, set: (v) => { if (v) e._noShell = true; else delete e._noShell; } });
    // النقطة المحدَّدة من مسار النفق: ارتفاعها بالأرقام (كنقطة الجسر) — يميل النفق صعوداً أو نزولاً
    const tp = e.points && e.points[ed.selPoint], TS = selPts();
    if (tp && TS.length > 1) S.push(...multiPts(e, TS, -2000, 2000));
    else if (tp) {
      S.push({ t: 'sep' });
      S.push({ t: 'step', label: 'ارتفاع النقطة ' + (ed.selPoint + 1), title: 'ارتفاع أرضية النفق عند هذه النقطة فوق قاعدته (بالسالب: تحتها) — اضغط الرقم لتكتبه', unit: ' م', step: 0.5, min: -2000, max: 2000, get: () => tp[1], set: (v) => { tp[1] = r2(v); } });
      if (e.points.length > 2) S.push({ t: 'btn', icon: 'minus', label: 'حذف النقطة', fn: deleteSelection });
    }
    tail();
    if (showNums) S.push({ t: 'nums', fields: [
      { label: 'من x', get: () => e.from[0], set: (v) => { e.from[0] = v; } }, { label: 'من z', get: () => e.from[1], set: (v) => { e.from[1] = v; } },
      { label: 'إلى x', get: () => e.to[0], set: (v) => { e.to[0] = v; } }, { label: 'إلى z', get: () => e.to[1], set: (v) => { e.to[1] = v; } },
      { label: 'الرفع y', get: () => e.y || 0, set: (v) => { if (v) e.y = v; else delete e.y; } }] });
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
    S.push({ t: 'chips', label: 'الستايل', options: STY, get: () => areaSty(e), set: (v) => { styToArea(v, e); styToArea(v, D.area); } });
    S.push({ t: 'chips', label: 'الشكل', options: C.ash, get: () => e.shape, set: (v) => { e.shape = v; D.area.shape = v; } });
    S.push(...areaExtra(e, { t: 'step', label: 'تلّ أو وادٍ', step: 0.5, min: -hillMax(e), max: hillMax(e), fmt: HILL, get: () => hillH(e), set: (v) => { if (v) e.height = v; else delete e.height; } }));
    S.push({ t: 'colors', label: 'اللون', get: () => e.color || '', set: (v) => { if (v) e.color = v; else delete e.color; }, reset: 'اللون الأصلي' });
    if (!isWater(e) && !(e.road && ROAD_PRESETS[e.road])) S.push({ t: 'chips', label: 'الحدود', title: 'حدود المساحة مع ما تحتها: مختلطة تذوب فيه بحافة متعرّجة كأطراف الطريق، أو حادّة، أو تلقائية (تختلط حيث تقع على رمل أو تراب)', options: AEDG, get: () => e.edge || 'auto', set: (v) => { if (v === 'auto') delete e.edge; else e.edge = v; } });
    if (e.parts) S.push({ t: 'sep' }, { t: 'label', icon: 'stack-plus', text: 'مساحة مدمجة: فيها ' + countAr(partsCount(e)) }, { t: 'btn', icon: 'stack', label: 'فكّ الدمج', title: 'أرجع ما دُمج فيها طبقاتٍ مستقلة كما كان', fn: () => unmergeArea(e) });
    S.push(...layerBtns([e]));
    tail();
    const mv = (dx, dz) => { const p = e.parts; if (!p) return; for (const r of p.roads || []) for (const q of r.points) { q[0] += dx; q[2] += dz; } for (const b of p.areas || []) { b.pos[0] += dx; b.pos[1] += dz; } };   // ما دُمج فيها يتبعها
    if (showNums) S.push({ t: 'nums', fields: [
      { label: 'x', get: () => e.pos[0], set: (v) => { mv(v - e.pos[0], 0); e.pos[0] = v; } }, { label: 'z', get: () => e.pos[1], set: (v) => { mv(0, v - e.pos[1]); e.pos[1] = v; } },
      { label: 'العرض', get: () => e.size[0], set: (v) => { e.size[0] = Math.max(0.5, v); } }, { label: 'العمق', get: () => e.size[1], set: (v) => { e.size[1] = Math.max(0.5, v); } },
      { label: 'الدوران°', step: 5, get: () => e.rot || 0, set: (v) => { turnParts(e, v - (e.rot || 0)); e.rot = v; } }] });
  } else if (k === 'objects') {
    const isModel = e.type.startsWith('model:'), def = isModel ? null : getPrefab(e.type), info = isModel ? null : prefabInfo(e.type);
    S.push({ t: 'label', text: isModel ? e.type.slice(6) : (def ? def.name : e.type) });
    if (info && info.texts.length) S.push({ t: 'text', label: 'النص', get: () => (e.text === undefined ? def.text || '' : e.text), set: (v) => { e.text = v; } });
    if (info && (info.tint || info.texts.length)) S.push({ t: 'colors', label: 'اللون', get: () => e.color || def.tint || '', set: (v) => { e.color = v; } });
    if (isModel && partCount(e.type.slice(6)) > 1) S.push({ t: 'btn', icon: 'arrows-out', label: 'فصل الأجزاء (' + partCount(e.type.slice(6)) + ')', title: 'في هذا المجسّم أجزاء متفرّقة: افصلها فيصير كل جزء جسماً مستقلاً في مكانه، تحرّكه وتدوّره وحده (ويُضاف كل جزء إلى «مجسّماتي») — Ctrl+Z يعيده كما كان',
      fn: async () => { try { toast('جارٍ فصل الأجزاء…'); const n = await splitObject(e); toast('فُصل المجسّم إلى ' + n + ' أجزاء: كل جزء الآن جسم مستقل، وأُضيفت إلى «مجسّماتي»'); refreshCtx(); } catch (er) { toast('تعذّر الفصل: ' + er.message, 'err'); } } });
    if (isModel) S.push({ t: 'colors', label: 'صبغة', get: () => e.color || '', set: (v) => { if (v) e.color = v; else delete e.color; }, reset: 'الأصلي' });
    // المادّة: صوت الاصطدام به وأثره في اللعبة (البلاستيك يطقطق ويتطاير قطعاً، والحديد يرنّ ويقدح شرراً…)
    S.push({ t: 'chips', label: 'المادّة', title: 'منها صوت الاصطدام بالجسم وما يتطاير منه في اللعبة', options: MATS, get: () => objMat(e), set: (v) => { e.mat = v; } });
    // يتزحزح مع قوة الاصطدام: يُدفع بقدر وزنه ووزن السيارة وسرعتها — وأجسام المكتبة الخفيفة (قمع، برميل…) تتزحزح أصلاً، ويُختار وزنها
    const box = () => { const v = ed.world.viewOf(e); return v && v.obj ? v.obj.userData.box : null; }, push = pushPrefab(e);
    if (!push) S.push({ t: 'toggle', icon: 'cube', label: 'يتزحزح مع قوة الاصطدام', title: 'إذا صدمته السيارة تحرّك بقدر وزنه ووزن السيارة وسرعتها: الخفيف يطير ويتدحرج، والثقيل يتزحزح أو يقع، والأثقل من السيارة يوقفها',
      get: () => !!e.move, set: (v) => { if (v) { e.move = true; if (!(e.mass > 0)) e.mass = guessMass(box(), e.scale); } else { delete e.move; delete e.mass; } } });
    if (e.move || push) S.push({ t: 'num', label: 'وزنه', unit: 'كغ', min: 0.1, max: 100000, title: 'وزن الجسم بالكيلوغرام: كلما خفّ طار أبعد، وكلما ثقل أوقف السيارة', note: 'مثلاً: قمع مروري 4 · برميل 20 · سيارة 1500', get: () => objMass(e), set: (v) => { e.mass = v; } });
    const uni = !Array.isArray(e.scale);
    if (uni) S.push({ t: 'step', label: 'الحجم', step: 0.05, min: 0.05, max: 50, fmt: (v) => '×' + r2(v), get: () => e.scale || 1, set: (v) => { e.scale = v; D.scale[e.type] = v; } });
    S.push({ t: 'step', label: 'الدوران', step: 15, min: -180, max: 180, fmt: (v) => r2(v) + '°', get: () => e.rot || 0, set: (v) => { e.rot = v; D.rot = v; } });
    {                                                      // ارتفاعه عن السطح تحته بالرقم: موجبٌ مرفوع، وسالبٌ مغروس في الأرض، وصفرٌ على السطح
      const gy = () => ed.world.groundY(e.pos[0], e.pos[e.pos.length - 1]);
      const deep = () => { const f = ed.world.frame(e); return f && f.h > 0 ? Math.max(0.5, r2(f.h * 0.9)) : 50; };   // يُغرس حتى تسعة أعشار طوله
      S.push({ t: 'step', label: 'الارتفاع عن السطح', unit: ' م', step: 0.5, min: -500, max: 500, title: 'كم يرتفع الجسم عن السطح تحته (بالسالب: كم يُغرس فيه) — اضغط الرقم لتكتبه، أو استعمل − و +',
        get: () => (e.pos.length === 3 ? r2(e.pos[1] - gy()) : 0), set: (v) => { v = Math.max(-deep(), r2(v)); setY(e, Math.abs(v) < 0.01 ? null : r2(gy() + v)); } });
    }
    if (e.pos.length === 3) S.push({ t: 'btn', icon: 'arrows-vertical', label: 'أنزله إلى السطح', fn: () => { setY(e, null); touch(); commit(); refreshCtx(); } });
    tail();
    if (showNums) S.push({ t: 'nums', fields: [
      { label: 'x', get: () => e.pos[0], set: (v) => { e.pos[0] = v; } }, { label: 'z', get: () => e.pos[e.pos.length - 1], set: (v) => { e.pos[e.pos.length - 1] = v; } },
      { label: 'الارتفاع y', blank: true, placeholder: 'على السطح', get: () => (e.pos.length === 3 ? e.pos[1] : null), set: (v) => setY(e, v === null ? null : Math.max(0, v)) },
      { label: 'الحجم', step: 0.05, get: () => (uni ? e.scale || 1 : e.scale[0]), set: (v) => { e.scale = Math.max(0.02, v); } }] });
  } else if (k === 'markers' && e.type === 'bounds') {
    S.push({ t: 'label', icon: 'bounding-box', text: 'حدود الخريطة: ' + sizeText(e) });
    if (!holdsStart(e)) S.push({ t: 'label', icon: 'warning-circle', text: 'تنبيه: بداية اللاعب خارجها' });
    S.push({ t: 'btn', icon: 'wall', label: 'طابقها مع الجدار المحيط', title: 'تصير الحدود على الجدار الذي يحيط بمكان بداية اللاعب تماماً، بأركانه كلها', fn: fromWall });
    const p = e.points[ed.selPoint];
    if (p && e.points.length > 3) S.push({ t: 'btn', icon: 'minus', label: 'حذف الركن', fn: deleteSelection });
    S.push({ t: 'sep' }, { t: 'btn', icon: 'trash', label: 'حذف الحدود', cls: 'danger', title: 'تعود اللعبة إلى الجدار المحيط، أو إلى الأرض كلها إن لم يكن جدار', fn: () => { ed.selPoint = -1; ed.selPts = []; deleteSelection(); } }, { t: 'toggle', icon: 'hash', label: 'أرقام', get: () => showNums, set: (v) => { showNums = v; } });
    if (showNums) {                                        // حدود مستطيلة: أطرافها الأربعة بالأرقام؛ وركنٌ محدَّد: موضعه
      if (p) S.push({ t: 'nums', fields: [{ label: 'الركن x', get: () => p[0], set: (v) => { p[0] = v; } }, { label: 'الركن z', get: () => p[2], set: (v) => { p[2] = v; } }] });
      else { const b = () => boundsOf(e, 'markers'), edge = (i, a, o) => ({ get: () => b()[i], set: (v) => { const q = b(), lo = q[a], hi = q[a + 2], l = i === a ? v : lo, h = i === a ? hi : v; if (h - l < 20) return; for (const w of e.points) w[o] = r2(l + (w[o] - lo) * (h - l) / (hi - lo)); } });
        S.push({ t: 'nums', fields: [{ label: 'من x', ...edge(0, 0, 0) }, { label: 'إلى x', ...edge(2, 0, 0) }, { label: 'من z', ...edge(1, 1, 2) }, { label: 'إلى z', ...edge(3, 1, 2) }] }); }
    }
  } else if (k === 'markers') {
    const T = MARKERS[e.type] || { name: e.type };
    S.push({ t: 'label', text: T.name });
    if (e.points) {
      S.push({ t: 'step', label: 'السرعة', unit: ' م/ث', step: 5, min: 5, max: 200, get: () => e.speed || 25, set: (v) => { e.speed = v; } });
      if (e.points.length >= 3) S.push({ t: 'toggle', icon: 'infinity', label: 'مسار دائري', get: () => !!e.loop, set: (v) => { e.loop = v; } });
      const p = e.points[ed.selPoint];
      if (p) { S.push({ t: 'sep' }, { t: 'step', label: 'ارتفاع النقطة', unit: ' م', step: 1, min: 1, max: 300, get: () => p[1], set: (v) => { p[1] = v; } }); if (e.points.length > 2) S.push({ t: 'btn', icon: 'minus', label: 'حذف النقطة', fn: deleteSelection }); }
    } else if (T.dir !== false) S.push({ t: 'step', label: 'الاتجاه', step: 15, min: -180, max: 180, fmt: (v) => r2(v) + '°', get: () => e.dir || 0, set: (v) => { e.dir = v; } });
    S.push({ t: 'sep' }, { t: 'btn', icon: 'copy', label: 'نسخة', fn: duplicateSelection }, { t: 'btn', icon: 'clipboard-text', label: 'انسخ', title: COPY_T, fn: () => doCopy() }, { t: 'btn', icon: 'trash', label: 'حذف', cls: 'danger', fn: deleteSelection });
  }
  return S;
}
/**
 * عدّة نقاط محدَّدة معاً (بالضغط عليها مع Ctrl، أو من قائمة النقاط): ارتفاعها يتغيّر معاً بالقدر نفسه (يُرى ارتفاع آخرها المحدَّدة)،
 * أو تُجعل كلها بارتفاع واحد، وتُحذف معاً
 */
function multiPts(e, SP, lo, hi) {
  const P = e.points, p = P[ed.selPoint], names = SP.map((i) => i + 1), txt = names.length > 12 ? names.slice(0, 12).join('، ') + '…' : names.join('، ');
  const out = [{ t: 'sep' }, { t: 'label', icon: 'list-numbers', text: SP.length + ' نقاط محدَّدة: ' + txt }];
  if (!e.merge) {
    out.push({ t: 'step', label: 'ارفعها أو أنزلها معاً', title: 'يُضاف الفرق نفسه إلى ارتفاع كل نقطة محدَّدة (فتبقى الفروق بينها كما هي) — الرقم ارتفاع النقطة ' + (ed.selPoint + 1), unit: ' م', step: 0.5, min: lo, max: hi,
      get: () => p[1], set: (v) => { const d = v - p[1]; for (const i of SP) P[i][1] = clamp(r2(P[i][1] + d), lo, hi); } });
    out.push({ t: 'num', label: 'ارتفاع واحد لها كلها', unit: 'م', min: lo, max: hi, title: 'اكتب رقماً لتصير النقاط المحدَّدة كلها بهذا الارتفاع', get: () => (SP.every((i) => P[i][1] === p[1]) ? p[1] : ''), set: (v) => { for (const i of SP) P[i][1] = clamp(r2(v), lo, hi); } });
  }
  if (P.length - SP.length >= 2) out.push({ t: 'btn', icon: 'minus', label: 'حذف النقاط المحدَّدة', fn: deleteSelection });
  return out;
}
/** زرّا «وحدها» و«إخفاء» في خيارات الأداة (قبل الرسم): لكل ما رسمته هذه الأداة، وما سترسمه بها يظهر وحده كذلك */
function viewSpecs(t) {
  if (!TOOL_KIND[t]) return [];
  const tv = (ed.toolView = ed.toolView || {})[t] = ed.toolView[t] || { solo: false };
  const what = { tunnel: 'الأنفاق', road: 'الطرق', area: 'المساحات', relief: 'التضاريس (التلال والأودية)', object: 'الأجسام', building: 'المباني' }[t];
  return [{ t: 'sep' },
    { t: 'toggle', icon: 'target', label: 'وحدها', title: 'أظهر ' + what + ' وحدها، وما سترسمه بهذه الأداة معها: يختفي كل ما سواها أثناء التحرير، والأرضُ أيضاً (فيُرى النفق تحت الأرض)',
      get: () => tv.solo, set: (v) => { tv.solo = !!v; for (const e of toolItems(t)) { if (v) e._solo = true; else delete e._solo; } refreshView(); } },
    { t: 'toggle', icon: 'eye-slash', label: 'إخفاء', title: 'أخفِ ' + what + ' كلها أثناء التحرير (ولا تختفي في اللعبة)',
      get: () => { const L = toolItems(t); return L.length > 0 && L.every((e) => e._hide); }, set: (v) => { for (const e of toolItems(t)) { if (v) e._hide = true; else delete e._hide; } refreshView(); } }];
}
/** خيارات الأداة قبل الرسم */
function toolSpecs() { const t = ed.tool, S = toolSpecs0(); return S.length || TOOL_KIND[t] ? S.concat(viewSpecs(t)) : S; }
function toolSpecs0() {
  const D = ed.defaults, t = ed.tool;
  if (t === 'road') {
    const S = [{ t: 'chips', label: 'الستايل', options: STY, get: () => roadSty(D.road), set: (v) => styToRoad(v, D.road, true) }];
    if (marked(D.road)) S.push({ t: 'chips', label: 'عدد المسارات في كل جهة', options: C.ln, get: () => D.road.lanes || 1, set: (v) => { D.road.lanes = v; D.road.width = Math.max(D.road.width, laneWidth(v)); } },
      { t: 'chips', label: 'خط الوسط', options: C.ce, get: () => D.road.center || 'dash', set: (v) => { D.road.center = v; } });
    S.push({ t: 'chips', label: 'الأطراف', options: EDG, get: () => D.road.edge || 'auto', set: (v) => { D.road.edge = v; } });
    S.push({ t: 'step', label: 'العرض', unit: ' م', step: 1, min: 2, max: 60, get: () => D.road.width, set: (v) => { D.road.width = v; } });
    S.push({ t: 'toggle', icon: 'path', label: 'فرع', title: 'اضغط على أي شارع — من وسطه أو من طرفه — واسحب: يخرج منه طريقٌ فرعي جديد يبدأ على محوره وبارتفاعه. يبقى الوضع مفعَّلاً لفروعٍ أخرى حتى تضغط الزر مرةً ثانية',
      get: () => !!ed.tools.road.branch, set: (v) => { const T = ed.tools.road; T.branch = !!v; if (v) deselect(); else T.showDot(null); refreshHint(); } });
    if (ed.tools.road.click) S.push({ t: 'btn', icon: 'check', label: 'تم', cls: 'go', fn: () => ed.tools.road.finishClick() });
    return S;
  }
  if (t === 'building') return [{ t: 'chips', label: 'الشكل', options: C.sh, get: () => D.building.shape, set: (v) => { D.building.shape = v; } },
    { t: 'chips', label: 'الجدران', options: C.st, get: () => D.building.style, set: (v) => { D.building.style = v; } },
    { t: 'chips', label: 'السقف', options: C.rf, get: () => D.building.roof, set: (v) => { D.building.roof = v; } },
    { t: 'colors', label: 'اللون', get: () => D.building.color, set: (v) => { D.building.color = v; } }];
  if (t === 'tunnel') return [{ t: 'chips', label: 'الأرضية', title: 'سطح أرضية النفق من الداخل، ولا يتأثر بما حوله', options: FLO, get: () => D.tunnel.floor, set: (v) => { D.tunnel.floor = v; } },
    { t: 'step', label: 'العرض من الداخل', unit: ' م', step: 1, min: 4, max: 100, get: () => r2(D.tunnel.thick - TW2), set: (v) => { D.tunnel.thick = v + TW2; } },
    { t: 'step', label: 'الارتفاع من الداخل', unit: ' م', step: 0.5, min: 2.5, max: 40, get: () => r2(D.tunnel.height - TRF), set: (v) => { D.tunnel.height = v + TRF; } },
    { t: 'step', label: 'الرفع عن الأرض (سالب: مُنزَل فيها)', unit: ' م', step: 0.5, min: -2000, max: 2000, title: 'النفق الذي سترسمه يُرفع عن الأرض بهذا القدر، وبالسالب يُنزل فيها', get: () => D.tunnel.y || 0, set: (v) => { D.tunnel.y = v || 0; } }];
  if (t === 'wall') return [{ t: 'chips', label: 'الخامة', options: C.st.filter((o) => o.id !== 'windows' && o.id !== 'glass'), get: () => D.wall.style, set: (v) => { D.wall.style = v; } },
    { t: 'colors', label: 'اللون', get: () => D.wall.color, set: (v) => { D.wall.color = v; } },
    { t: 'step', label: 'الارتفاع', unit: ' م', step: 0.5, min: 0.5, max: 200, get: () => D.wall.height, set: (v) => { D.wall.height = v; } },
    { t: 'step', label: 'السماكة', unit: ' م', step: 0.1, min: 0.1, max: 6, get: () => D.wall.thick, set: (v) => { D.wall.thick = v; } }];
  if (t === 'area') return [
    { t: 'chips', label: 'الستايل', options: STY, get: () => areaSty(D.area), set: (v) => styToArea(v, D.area) },
    { t: 'chips', label: 'الشكل', options: C.ash, get: () => D.area.shape, set: (v) => { D.area.shape = v; } },
    ...areaExtra(D.area, { t: 'step', label: 'تلّ أو وادٍ', step: 0.5, min: -hillMax(), max: hillMax(), fmt: HILL, get: () => D.area.height || 0, set: (v) => { D.area.height = v; } })];
  if (t === 'relief') return [{ t: 'chips', label: 'الشكل', options: C.ash, get: () => D.relief.shape, set: (v) => { D.relief.shape = v; } },
    { t: 'num', label: 'الارتفاع عند الضغط دون سحب', unit: 'م', step: 0.5, min: -hillMax(), max: hillMax(), title: 'موجب لتلّ، سالب لوادٍ', note: 'وبالسحب: حدّد الجزء ثم حرّك الماوس للأعلى أو للأسفل', get: () => D.relief.height, set: (v) => { D.relief.height = v; } }];
  if (t === 'marker') return [{ t: 'chips', label: 'العلامة', options: Object.keys(MARKERS).map((id) => ({ id, name: MARKERS[id].name, color: MARKERS[id].color })), get: () => D.marker.type, set: (v) => { D.marker.type = v; } }];
  if (t === 'bounds') { const b = theBounds();
    return b ? [{ t: 'label', icon: 'bounding-box', text: 'حدود الخريطة: ' + sizeText(b) }, { t: 'btn', icon: 'hand-pointing', label: 'عدّلها', title: 'أظهر أركان الحدود وأضلاعها لتسحبها', fn: () => select(b, 'markers') }]
      : [{ t: 'label', icon: 'bounding-box', text: stateText() }, { t: 'btn', icon: 'wall', label: 'خذها من الجدار المحيط', title: 'ترسم الحدود على الجدار الذي يحيط بمكان بداية اللاعب تماماً، بأركانه كلها', fn: fromWall }]; }
  if (t === 'paint') return [{ t: 'colors', label: 'اللون', get: () => D.paint, set: (v) => { D.paint = v; } }];
  if (t === 'erase') {
    const L = ed.tools.erase.only, S = [];
    if (L) S.push({ t: 'label', icon: 'eraser', text: 'تمحو من ' + onlyName(L) });
    S.push({ t: 'step', label: 'حجم الممحاة', step: 1, min: ERASE_MIN, max: ERASE_MAX, get: () => D.erase.size, set: (v) => { D.erase.size = Math.round(v); ed.invalidate(); } });
    if (L) S.push({ t: 'btn', icon: 'check', label: 'تم', cls: 'go', title: 'ارجع إلى خصائص المحدَّد (Esc)', fn: () => setTool('select') });
    return S;
  }
  return [];
}

let ctxMode = '';
export function refreshCtx() {
  const host = $('ctx'), useSel = ed.sel && !['paint', 'erase'].includes(ed.tool) && !(ed.tool === 'road' && (ed.tools.road.click || ed.tools.road.branch)), many = ed.group.length > 1;
  // أداة العلامات تُبقي خيار نوع العلامة ظاهراً دائماً
  let specs = many ? groupSpecs() : useSel ? (ed.tool === 'marker' ? [...toolSpecs(), { t: 'sep' }, ...selSpecs()] : selSpecs()) : toolSpecs();
  ctxMode = many ? 'group' : useSel ? 'sel' : 'tool';
  if (!many && useSel && ed.sel._lock) specs = lockedView(specs);
  host.style.display = specs.length ? '' : 'none';
  renderControls(host, specs, (final, soft) => {
    if (ctxMode === 'sel' && ed.sel) touch();
    if (ctxMode === 'group') touchGroup(!!final);
    if (final) { if (ctxMode === 'sel' || ctxMode === 'group') commit(); if (!soft) refreshCtx(); ed.emit('hint'); }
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
      tbtn('pastebtn', 'clipboard', 'الصق ما نسخته (Ctrl+V): من هذه الخريطة أو من خريطة أخرى، عند موضع المؤشّر أو وسط المنظر', () => pasteButton()),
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
    cb('arrow-counter-clockwise', 'تدوير المنظر يساراً', () => rig.set({ yaw: rig.g.yaw - Math.PI / 4 })),
    cb('arrow-clockwise', 'تدوير المنظر يميناً', () => rig.set({ yaw: rig.g.yaw + Math.PI / 4 })),
    cb('magnifying-glass-plus', 'تقريب', () => rig.set({ dist: rig.g.dist * 0.7 })),
    cb('magnifying-glass-minus', 'تبعيد', () => rig.set({ dist: rig.g.dist / 0.7 })),
    cb('cube-focus', 'تغيير زاوية النظر: من الأعلى / مائل / قريب من الأرض', () => { const p = rig.g.pitch; rig.set({ pitch: p > 1.2 ? 0.8 : p > 0.55 ? 0.3 : 1.5 }); }),
    cb('house', 'أظهر الخريطة كلها', () => rig.frame(null)));
  // شريط سرعة السير الحر (W/S/A/D، وQ/E نزولاً وصعوداً، والزر الأيمن مع تحريك الماوس يوجّه النظر)
  {
    const tip = 'سرعة السير في المنظر: اضغط الزر الأيمن للماوس وحرّكه لتوجّه نظرك، وسِر بأزرار W (أماماً) وS (خلفاً) وA وD (جانباً)، وQ نزولاً وE صعوداً · Shift يضاعف السرعة · العجلة والزر الأيمن مضغوط تغيّر السرعة';
    const spd = el('input', { type: 'range', min: String(FLY_MIN), max: String(FLY_MAX), step: '1', title: tip }), lab = el('b', { title: tip });
    const sync = () => { spd.value = String(flyLevel()); lab.textContent = 'السرعة ' + flyLevel(); };
    spd.addEventListener('input', () => { setFlyLevel(+spd.value); spd.blur(); });
    spd.addEventListener('keydown', (e) => e.stopPropagation());
    ed.on('fly', sync); sync();
    cam.append(el('div', { class: 'fly', title: tip }, lab, spd));
  }

  ed.on('tool', () => { if (ed.tool !== 'road' && ed.tools.road) ed.tools.road.showDot(null); for (const t of TOOLS) $('tool-' + t.id).classList.toggle('on', ed.tool === t.id); if (ed.tool !== 'object' && panelOpen() === 'library') closePanel(); refreshCtx(); });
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
    // Ctrl+C و Ctrl+V: يتولّاهما حدثا النسخ واللصق من المتصفّح (clip.js) — فيصلان حافظة الجهاز ويعملان بين الخرائط
    else if (ctrl && e.code === 'KeyS') { e.preventDefault(); exportDialog(); }
    else if (ctrl && e.code === 'KeyA') { e.preventDefault(); if (ed.tool !== 'select') setTool('select'); const n = selectAll(); toast(n ? 'تم تحديد كل ما في الخريطة: ' + countAr(n) : 'الخريطة فارغة'); }
    else if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); deleteSelection(); }
    else if (e.code === 'Escape') { if (document.querySelector('.modal-back')) document.querySelector('.modal-back').remove(); else if (panelOpen() && ed.tool !== 'object') closePanel(); else if (ed.sel || ed.group.length) deselect(); else setTool('select'); }
    else if (!ctrl && e.code === 'KeyG') $('snap').click();
    else if (!ctrl && e.code === 'KeyF') { const f = ed.sel && ed.world.frame(ed.sel); if (f) rig.set({ target: { x: f.x, y: 0, z: f.z }, dist: clamp(Math.max(f.w, f.d, f.h) * 3, 12, 600) }); else if (ed.group.length) { const b = groupBounds(); if (b) rig.frame(b); } }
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

let pickFirst = false;                     // «من مكان أختاره»: يبقى كما تركه المستخدم
function playMenu() {
  const old = document.querySelector('.pop'); if (old) { old.remove(); return; }
  const b = $('playbtn').getBoundingClientRect();
  const go = (mode) => { pop.remove(); if (pickFirst) ed.emit('pickstart', mode); else startPlay(mode); };
  const pf = el('button', { class: 'pickopt' + (pickFirst ? ' on' : ''), onclick: () => { pickFirst = !pickFirst; pf.classList.toggle('on', pickFirst); } }, el('span', { html: icon('map-pin') }), el('div', {}, el('b', { text: 'من مكان أختاره في الخريطة' }), el('small', { text: 'فعّله ثم اختر القيادة أو المشي، ثم انقر المكان' })));
  const pop = el('div', { class: 'pop', style: `top:${b.bottom + 8}px;left:${Math.max(8, b.left + b.width / 2 - 150)}px` },
    el('button', { class: 'bigopt', onclick: () => go('drive') }, el('span', { html: icon('car') }), el('b', { text: 'قيادة سيارة' }), el('small', { text: 'مثل «تفحيط الأسئلة»' })),
    el('button', { class: 'bigopt', onclick: () => go('walk') }, el('span', { html: icon('person-simple-walk') }), el('b', { text: 'مشي بمنظور اللاعب' }), el('small', { text: 'مثل «قنّاص الإجابات»' })), pf);
  document.body.append(pop);
  setTimeout(() => addEventListener('pointerdown', function h(e) { if (!pop.contains(e.target)) { pop.remove(); } removeEventListener('pointerdown', h); }), 0);
}
export { PALETTE };
