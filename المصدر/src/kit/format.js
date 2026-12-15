// صيغة ملف الخريطة «kharita»: القراءة، القيم الافتراضية، والكتابة المقروءة
// الوحدة متر · y للأعلى · الزوايا بالدرجات (0 باتجاه +z، 90 باتجاه +x)
import { r2, num } from './util.js';

export const FORMAT = 'kharita';
export const VERSION = 1;
export const ABOUT = 'الوحدة متر · y للأعلى · الزوايا بالدرجات: 0 باتجاه +z و90 باتجاه +x · pos برقمين [x,z] يلتصق بالسطح، وبثلاثة [x,y,z] ارتفاع محدّد';

export const GROUNDS = {
  // صور حقيقية: اللون أبيض حتى تظهر الصورة بألوانها كما هي، و dot لون النقطة في الأزرار
  asphalt: { name: 'أسفلت', color: '#ffffff', dot: '#535150', tex: 'asphalt', tile: 2.5, photo: true },
  asphalt_gray: { name: 'أسفلت رمادي', color: '#ffffff', dot: '#5b5956', tex: 'asphalt_gray', tile: 2.6, photo: true },
  asphalt_light: { name: 'أسفلت فاتح', color: '#ffffff', dot: '#6a6663', tex: 'asphalt_light', tile: 2.9, photo: true },
  asphalt_dark: { name: 'أسفلت داكن', color: '#ffffff', dot: '#464340', tex: 'asphalt_dark', tile: 2.4, photo: true },
  asphalt_old: { name: 'أسفلت قديم', color: '#ffffff', dot: '#686660', tex: 'asphalt_old', tile: 3.0, photo: true },
  asphalt_coarse: { name: 'أسفلت خشن', color: '#ffffff', dot: '#554f4c', tex: 'asphalt_coarse', tile: 1.3, photo: true, st: [0.35, 0.6, 2.5, 0.3, 0.14] },
  asphalt_dusty: { name: 'أسفلت مغبّر', color: '#ffffff', dot: '#5c5a57', tex: 'asphalt_dusty', tile: 3.0, photo: true },
  asphalt_brown: { name: 'أسفلت بنّي', color: '#ffffff', dot: '#534f4b', tex: 'asphalt_brown', tile: 2.5, photo: true },
  asphalt_cracked: { name: 'أسفلت متشقّق', color: '#ffffff', dot: '#5e5a57', tex: 'asphalt_cracked', tile: 2.4, photo: true },
  asphalt_pale: { name: 'أسفلت باهت', color: '#ffffff', dot: '#68635d', tex: 'asphalt_pale', tile: 3.0, photo: true },
  grass: { name: 'عشب', color: '#ffffff', dot: '#395c21', tex: 'grass', tile: 1.8, photo: true },
  grass_field: { name: 'عشب ملعب', color: '#ffffff', dot: '#4b652f', tex: 'grass_field', tile: 2.4, photo: true, st: [0.5, 0.7, 3, 0.4, 0.14] },
  white: { name: 'أبيض', color: '#ffffff', tex: null, tile: 10, bright: 1.45 },
  // exact: تُعرض الصورة بألوانها وتباينها كما هي تماماً (انظر materials.js) · dot: متوسط لون الصورة
  // st: ضبط الترقيع العشوائي الذي يمنع تكرار الصورة (انظر photoLook): الرمل دورانه قليل ليبقى اتجاه تموّجاته واحداً
  // loose: سطح رخو (رمل، تراب) يثور غباره خلف عجلات السيارة وتبقى عليه آثارها (انظر fx.js)
  sand: { name: 'رمل', color: '#feffff', dot: '#c0a585', tex: 'sand', tile: 2.6, photo: true, exact: true, loose: true, st: [0.3, 0.9, 5, 0.6, 0.12, 0.18] },
  sand_gold: { name: 'رمل ذهبي', color: '#fffdfb', dot: '#d9934a', tex: 'sand_gold', tile: 3, photo: true, exact: true, loose: true, st: [0.3, 0.9, 3, 0.6, 0.12, 0.18] },
  dirt: { name: 'تراب', color: '#9b7a52', tex: 'dirt', tile: 8, loose: true },
  concrete: { name: 'خرسانة', color: '#b9b9b3', tex: 'concrete', tile: 8 },
  water: { name: 'ماء', color: '#2f8fd0', tex: 'water', tile: 22 },
};
/** خطوط الوسط: متقطع، مزدوج أبيض، مزدوج أصفر، بلا */
/** أطراف الطريق */
export const ROAD_EDGES = { auto: { name: 'تلقائية' }, sharp: { name: 'حادّة' }, soft: { name: 'ناعمة' } };
/** هل هذه الأرض تجعل الطريق المصنوع منها ناعم الأطراف افتراضياً؟ (رمل، عشب، تراب...) */
export const softGround = (g) => !!g && !/^(asphalt|concrete|white|water)/.test(g);
export const ROAD_CENTERS = {
  dash: { name: 'متقطّع' },
  double: { name: 'مزدوج أبيض' },
  yellow: { name: 'مزدوج أصفر' },
  none: { name: 'بلا' },
};
/** نماذج جاهزة للطريق: تختار واحداً ثم ترسمه بالسحب كالفرشاة */
export const ROAD_PRESETS = {
  street: { name: 'شارع', type: 'asphalt', width: 12, lanes: 1, center: 'dash' },
  avenue: { name: 'شارع مزدوج', type: 'asphalt', width: 16, lanes: 2, center: 'double' },
  highway: { name: 'طريق سريع', type: 'asphalt', width: 30, lanes: 4, center: 'double' },
  freeway: { name: 'سريع ١٠ مسارات', type: 'asphalt', width: 38, lanes: 5, center: 'yellow' },
  dirt: { name: 'ترابي', type: 'dirt', width: 8 },
  sidewalk: { name: 'رصيف', type: 'sidewalk', width: 3 },
};
/** نوع الأرض المقابل لسطح نموذج طريق (لمساحة بنمط طريق: ما تحت العجلات) */
export const ROAD_GROUND = { asphalt: 'asphalt', dirt: 'dirt', sidewalk: 'concrete' };
/** أيّ نموذج يطابق هذا الطريق (أو null) */
export function roadPreset(r) {
  for (const [k, P] of Object.entries(ROAD_PRESETS)) {
    if (P.type !== r.type) continue;
    if (P.type !== 'asphalt' || ((r.lanes || 1) === P.lanes && (r.center || 'dash') === P.center)) return k;
  }
  return null;
}
export const ROAD_TYPES = {
  asphalt: { name: 'أسفلت', width: 12, lift: 0.03, tex: 'asphalt', tile: 2.5, color: '#ffffff', marks: true },
  dirt: { name: 'ترابي', width: 8, lift: 0.03, tex: 'dirt', tile: 8, color: '#a17e54', marks: false },
  sidewalk: { name: 'رصيف', width: 3, lift: 0.16, tex: 'pavers', tile: 2.5, color: '#cfcabd', marks: false },
};
export const SKIES = {
  day: { name: 'نهار' }, sunset: { name: 'غروب' }, night: { name: 'ليل' }, cloudy: { name: 'غائم' },
};
export const BORDERS = { wall: { name: 'جدار' }, fence: { name: 'سياج' }, none: { name: 'بدون' } };
export const SHAPES = { box: { name: 'مربّع' }, cylinder: { name: 'دائري' }, ramp: { name: 'منحدر' } };
export const STYLES = {
  windows: { name: 'نوافذ' }, plain: { name: 'أملس' }, brick: { name: 'طوب' },
  wood: { name: 'خشب' }, glass: { name: 'زجاج' }, metal: { name: 'صاج' },
};
export const ROOFS = { flat: { name: 'مسطّح' }, gable: { name: 'مائل' }, dome: { name: 'قبّة' } };
export const AREA_SHAPES = { rect: { name: 'مستطيل' }, circle: { name: 'دائرة' } };
export const GAMES = { any: { name: 'اللعبتان' }, drift: { name: 'تفحيط الأسئلة' }, sniper: { name: 'قنّاص الإجابات' } };

/** علامات اللعب: نوعها واسمها ولونها وهل لها اتجاه أو مسار */
export const MARKERS = {
  start: { name: 'بداية اللاعب', color: '#16a34a', dir: true, hint: 'مكان واتجاه اللاعب أو السيارة عند بدء اللعب' },
  board: { name: 'لوحة إجابة', color: '#f59e0b', dir: false, hint: 'مكان تظهر فيه إحدى لوحات الإجابات' },
  plane: { name: 'مسار طائرة', color: '#0ea5e9', path: true, height: 30, hint: 'خط تطير عليه الطائرة التي تحمل اللوحات' },
  car: { name: 'سيارة واقفة', color: '#8b5cf6', dir: true, hint: 'مكان سيارة أخرى واقفة يمكن التبديل إليها' },
  enemy: { name: 'خصم', color: '#ef4444', dir: true, hint: 'مكان يظهر فيه خصم في لعبة التصويب' },
};

export const DEFAULTS = {
  world: { size: [400, 400], ground: 'white', border: 'none', sky: 'day', light: 1 },
  building: { shape: 'box', size: [12, 9, 12], rot: 0, color: '#d8c7a6', style: 'windows', roof: 'flat' },
  wall: { height: 3, thick: 0.4, color: '#c9c3b6', style: 'plain', y: 0 },
  area: { type: 'grass', shape: 'rect', size: [20, 20], rot: 0 },
  object: { rot: 0, scale: 1 },
};

let _idc = 1;
export const newId = () => 'e' + (_idc++).toString(36);
export const KINDS = ['roads', 'buildings', 'walls', 'areas', 'objects', 'markers'];

export function newMap(name = 'خريطة جديدة') {
  return {
    format: FORMAT, version: VERSION, name, game: 'any',
    world: { ...DEFAULTS.world, size: [...DEFAULTS.world.size] },
    roads: [], buildings: [], walls: [], areas: [], objects: [], markers: [], prefabs: {}, models: {},
  };
}

const isNum = (v) => typeof v === 'number' && isFinite(v);
const vec = (a, n, d) => (Array.isArray(a) && a.length >= n && a.slice(0, n).every(isNum) ? a.slice(0, n).map(Number) : d ? [...d] : null);
/** pos: [x,z] (على السطح) أو [x,y,z] */
function pos(a) {
  if (Array.isArray(a) && a.every(isNum)) { if (a.length === 2) return [a[0], a[1]]; if (a.length >= 3) return [a[0], a[1], a[2]]; }
  return [0, 0];
}
const p3 = (a) => (Array.isArray(a) && a.every(isNum) ? (a.length === 2 ? [a[0], 0, a[1]] : a.length >= 3 ? [a[0], Math.max(0, a[1]), a[2]] : null) : null);

/** يحوّل أي ملف (ولو ناقصاً أو مكتوباً باليد) إلى خريطة كاملة بقيم افتراضية */
export function normalizeMap(raw) {
  if (typeof raw === 'string') raw = JSON.parse(raw);
  if (!raw || typeof raw !== 'object') throw new Error('ليس ملف خريطة');
  const m = newMap(typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'خريطة');
  m.game = GAMES[raw.game] ? raw.game : 'any';
  for (const k in raw) if (!(k in m) && k !== 'about') m[k] = raw[k]; // مفاتيح غير معروفة تبقى كما هي
  const w = raw.world || {};
  m.world = { ...w };
  m.world.size = vec(w.size, 2, DEFAULTS.world.size).map((v) => Math.max(40, Math.min(MAX_WORLD, v)));
  m.world.ground = GROUNDS[w.ground] ? w.ground : DEFAULTS.world.ground;
  m.world.border = BORDERS[w.border] ? w.border : DEFAULTS.world.border;
  m.world.sky = SKIES[w.sky] ? w.sky : DEFAULTS.world.sky;
  m.world.light = Math.max(0.2, Math.min(2, num(w.light, 1)));
  if (w.outside && !GROUNDS[w.outside]) delete m.world.outside;

  for (const r of raw.roads || []) {
    if (!r || !Array.isArray(r.points)) continue;
    const tun = r.tunnel === true;                                       // نفق: نقاطه تنزل تحت الأرض (ارتفاع سالب)
    const pts = r.points.map((p) => (tun && Array.isArray(p) && p.length >= 3 && p.every(isNum) ? [p[0], Math.max(-1000, p[1]), p[2]] : p3(p))).filter(Boolean); if (pts.length < 2) continue;
    const type = ROAD_TYPES[r.type] ? r.type : 'asphalt';
    const rd = { ...r, _id: newId(), type, width: Math.max(2, Math.min(60, num(r.width, ROAD_TYPES[type].width))), closed: !!r.closed && pts.length >= 3, points: pts };
    if (rd.lanes !== undefined) { const l = Math.round(num(rd.lanes, 1)); if (l > 1) rd.lanes = Math.min(6, l); else delete rd.lanes; }
    if (rd.center !== undefined && (!ROAD_CENTERS[rd.center] || rd.center === 'dash')) delete rd.center;
    if (rd.ground !== undefined && !GROUNDS[rd.ground]) delete rd.ground;
    if (r.merge === true) { rd.merge = true; delete rd.tunnel; } else delete rd.merge;   // مدمج بالمساحة: على مستوى الأرض تماماً كلونٍ من ألوانها
    if (tun && !rd.merge) rd.tunnel = true; else delete rd.tunnel;
    if (rd.edge !== 'soft' && rd.edge !== 'sharp') delete rd.edge;          // الأطراف: ناعمة تذوب في الأرض، أو حادّة، أو (بلا قيمة) تلقائية: تذوب حيث يلاقي الطريق رملاً
    if (Number.isFinite(+r.z) && r.z !== null && r.z !== '') rd.z = +r.z; else delete rd.z;   // رتبة الطبقة بين الطرق والمساحات
    m.roads.push(rd);
  }
  for (const b of raw.buildings || []) {
    if (!b) continue; const D = DEFAULTS.building;
    m.buildings.push({ ...b, _id: newId(), shape: SHAPES[b.shape] ? b.shape : 'box', pos: pos(b.pos), size: vec(b.size, 3, D.size).map((v) => Math.max(0.2, v)), rot: num(b.rot, 0), color: b.color || D.color, style: STYLES[b.style] ? b.style : (b.shape === 'ramp' ? 'plain' : D.style), roof: ROOFS[b.roof] ? b.roof : 'flat' });
  }
  for (const wl of raw.walls || []) {
    if (!wl) continue; const D = DEFAULTS.wall; const a = vec(wl.from, 2), b = vec(wl.to, 2); if (!a || !b) continue;
    m.walls.push({ ...wl, _id: newId(), from: a, to: b, height: Math.max(0.2, num(wl.height, D.height)), thick: Math.max(0.1, num(wl.thick, D.thick)), y: Math.max(0, num(wl.y, 0)), color: wl.color || D.color, style: STYLES[wl.style] ? wl.style : D.style });
  }
  for (const a of raw.areas || []) {
    if (!a) continue; const D = DEFAULTS.area;
    if (a.road !== undefined && !ROAD_PRESETS[a.road]) delete a.road;     // مساحة بنمط طريق (شارع، طريق سريع...)
    const A = { ...a, _id: newId(), type: GROUNDS[a.type] ? a.type : D.type, shape: AREA_SHAPES[a.shape] ? a.shape : 'rect', pos: vec(a.pos, 2, [0, 0]), size: vec(a.size, 2, D.size).map((v) => Math.max(0.5, v)), rot: num(a.rot, 0) };
    if (num(a.height, 0) !== 0) A.height = Math.max(-100000, Math.min(100000, a.height)); else delete A.height;      // موجب: تلّ (ارتفاع قمته بالمتر)، سالب: وادٍ (عمقه) — بلا حدّ للمقاس
    if (A.type === 'water' && num(a.depth, 0) > 0) A.depth = Math.min(50, Math.max(0.2, a.depth)); else delete A.depth;   // ماء: عمقه الأقصى بالمتر
    if (A.type === 'water' && a.waves === true) A.waves = true; else delete A.waves;           // ماء: أمواج الشاطئ تتقدّم على اليابسة وتنحسر
    if (Number.isFinite(+a.z) && a.z !== null && a.z !== '') A.z = +a.z; else delete A.z;     // رتبة الطبقة بين الطرق والمساحات
    if (A.edge !== 'soft' && A.edge !== 'sharp') delete A.edge;          // الأطراف: مختلطة بما تحتها، أو حادّة، أو (بلا قيمة) تلقائية
    m.areas.push(A);
  }
  for (const o of raw.objects || []) {
    if (!o || typeof o.type !== 'string') continue;
    const sc = Array.isArray(o.scale) ? vec(o.scale, 3, [1, 1, 1]) : Math.max(0.01, num(o.scale, 1));
    const O = { ...o, _id: newId(), pos: pos(o.pos), rot: num(o.rot, 0), scale: sc };
    if (o.move === true) { O.move = true; O.mass = Math.min(100000, Math.max(0.1, num(o.mass, 50))); } else { delete O.move; delete O.mass; }   // يتزحزح مع قوة الاصطدام، ووزنه بالكيلوغرام
    m.objects.push(O);
  }
  for (const k of raw.markers || []) {
    if (!k || typeof k.type !== 'string') continue;
    const e = { ...k, _id: newId() };
    if (Array.isArray(k.points)) { e.points = k.points.map(p3).filter(Boolean); if (e.points.length < 2) continue; delete e.pos; }
    else { e.pos = pos(k.pos); e.dir = num(k.dir, 0); }
    m.markers.push(e);
  }
  if (raw.prefabs && typeof raw.prefabs === 'object') m.prefabs = raw.prefabs;
  m.models = {};
  if (raw.models && typeof raw.models === 'object') for (const k in raw.models) { const v = raw.models[k] || {}; m.models[k] = { ...v }; }
  return m;
}

// ---------- الكتابة ----------
function js(v) {
  if (typeof v === 'number') return String(r2(v));
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean' || v === null) return String(v);
  if (Array.isArray(v)) return '[' + v.map(js).join(',') + ']';
  if (typeof v === 'object') return '{' + Object.keys(v).filter((k) => k[0] !== '_' && v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + js(v[k])).join(',') + '}';
  return 'null';
}
const ORDER = {
  roads: ['type', 'width', 'closed', 'rails', 'tunnel', 'z', 'points'],
  buildings: ['shape', 'pos', 'size', 'rot', 'color', 'style', 'roof', 'roofColor'],
  walls: ['from', 'to', 'height', 'thick', 'y', 'color', 'style'],
  areas: ['type', 'shape', 'pos', 'size', 'height', 'depth', 'waves', 'rot', 'color', 'z'],
  objects: ['type', 'pos', 'rot', 'scale', 'color', 'text', 'move', 'mass'],
  markers: ['type', 'pos', 'dir', 'points', 'speed', 'loop'],
};
const SKIP = {
  roads: (k, v) => (k === 'closed' && !v) || (k === 'rails' && v !== false) || (k === 'tunnel' && !v) || (k === 'merge' && !v),
  buildings: (k, v) => (k === 'shape' && v === 'box') || (k === 'rot' && !v) || (k === 'roof' && v === 'flat') || (k === 'style' && v === 'windows'),
  walls: (k, v) => (k === 'y' && !v) || (k === 'style' && v === 'plain'),
  areas: (k, v) => (k === 'shape' && v === 'rect') || (k === 'rot' && !v) || (k === 'height' && !v) || (k === 'depth' && !(v > 0)) || (k === 'waves' && !v),
  objects: (k, v) => (k === 'rot' && !v) || (k === 'scale' && v === 1) || (k === 'text' && !v) || (k === 'move' && !v),
  markers: (k, v) => (k === 'dir' && !v) || (k === 'loop' && !v),
};
function ent(kind, e) {
  const out = {}; const ord = ORDER[kind];
  for (const k of ord) if (e[k] !== undefined && e[k] !== null && !SKIP[kind](k, e[k])) out[k] = e[k];
  for (const k in e) if (k[0] !== '_' && !ord.includes(k) && e[k] !== undefined) out[k] = e[k];
  return js(out);
}

/**
 * يكتب الخريطة نصاً مقروءاً: كل عنصر في سطر.
 * modelData: دالة تعيد نص base64 لمجسّم بالاسم (أو لا شيء لتصدير الوصف فقط)
 */
export function serializeMap(map, opts = {}) {
  const L = [];
  L.push('{');
  L.push(`"format": ${js(FORMAT)}, "version": ${VERSION},`);
  L.push(`"name": ${js(map.name || 'خريطة')},`);
  L.push(`"about": ${js(ABOUT)},`);
  L.push(`"game": ${js(map.game || 'any')},`);
  const w = { ...map.world }; L.push(`"world": ${js(w)},`);
  for (const kind of KINDS) {
    const arr = map[kind] || [];
    if (!arr.length) { L.push(`"${kind}": [],`); continue; }
    L.push(`"${kind}": [`);
    arr.forEach((e, i) => L.push('  ' + ent(kind, e) + (i < arr.length - 1 ? ',' : '')));
    L.push('],');
  }
  for (const k in map) { // مفاتيح إضافية غير معروفة
    if (['format', 'version', 'name', 'about', 'game', 'world', 'prefabs', 'models', ...KINDS].includes(k) || k[0] === '_') continue;
    L.push(`${JSON.stringify(k)}: ${JSON.stringify(map[k])},`);
  }
  const usedTypes = new Set((map.objects || []).map((o) => o.type));
  const pf = {}; for (const k in map.prefabs || {}) if (usedTypes.has(k) || opts.allPrefabs) pf[k] = map.prefabs[k];
  if (opts.recipe) for (const t of usedTypes) if (!pf[t] && !t.startsWith('model:')) { const r = opts.recipe(t); if (r) pf[t] = r; }
  const pk = Object.keys(pf);
  if (pk.length) { L.push('"prefabs": {'); pk.forEach((k, i) => L.push(`  ${JSON.stringify(k)}: ${JSON.stringify(pf[k])}${i < pk.length - 1 ? ',' : ''}`)); L.push('},'); }
  const names = Object.keys(map.models || {}).filter((n) => usedTypes.has('model:' + n) || opts.allModels);
  if (!names.length) L.push('"models": {}');
  else {
    L.push('"models": {');
    names.forEach((n, i) => {
      const meta = { ...map.models[n] }; delete meta.data;
      const data = opts.modelData ? opts.modelData(n) : null;
      let s = js(meta);
      if (data) s = s.slice(0, -1) + (s.length > 2 ? ',' : '') + '"data":"' + data + '"}';
      L.push(`  ${JSON.stringify(n)}: ${s}${i < names.length - 1 ? ',' : ''}`);
    });
    L.push('}');
  }
  L.push('}');
  return L.join('\n');
}

/** لقطة داخلية للتراجع والحفظ التلقائي (تحتفظ بالمعرّفات) */
export function snapshot(map) { return JSON.stringify(map); }

/** أقصى حجم للعالم بالمتر (الفراغ في المحرّر مفتوح، وهذا ما يُكتب في الملف) */
export const MAX_WORLD = 20000;
/** الصندوق المحيط بكل ما في الخريطة { x0, z0, x1, z1 }، أو null إن كانت فارغة */
export function contentBounds(m) {
  let b = null;
  const P = (x, z, r = 0) => { if (!b) b = { x0: x - r, z0: z - r, x1: x + r, z1: z + r }; else { b.x0 = Math.min(b.x0, x - r); b.z0 = Math.min(b.z0, z - r); b.x1 = Math.max(b.x1, x + r); b.z1 = Math.max(b.z1, z + r); } };
  for (const r of m.roads || []) for (const p of r.points) P(p[0], p[2], (r.width || 12) / 2 + 2);
  for (const a of m.areas || []) P(a.pos[0], a.pos[1], Math.hypot(a.size[0], a.size[1]) / 2);
  for (const o of m.buildings || []) P(o.pos[0], o.pos[o.pos.length - 1], Math.hypot(o.size[0], o.size[2]) / 2);
  for (const w of m.walls || []) { P(w.from[0], w.from[1]); P(w.to[0], w.to[1]); }
  for (const o of m.objects || []) P(o.pos[0], o.pos[o.pos.length - 1], 3);
  for (const k of m.markers || []) { if (k.points) for (const p of k.points) P(p[0], p[2]); else if (k.pos) P(k.pos[0], k.pos[k.pos.length - 1], 3); }
  return b;
}
/** يكبّر world.size (ولا يصغّره) ليحيط بكل ما في الخريطة مع هامش، فتبقى صحيحة في اللعبتين. يعيد true إن تغيّر */
export function fitWorldSize(m, margin = 30) {
  const b = contentBounds(m); if (!b) return false;
  const need = (h) => Math.min(MAX_WORLD, Math.ceil((2 * (h + margin)) / 50) * 50), s = m.world.size;
  const nx = Math.max(s[0], need(Math.max(-b.x0, b.x1))), nz = Math.max(s[1], need(Math.max(-b.z0, b.z1)));
  if (nx === s[0] && nz === s[1]) return false;
  m.world.size = [nx, nz]; return true;
}
export function restore(str) {
  const m = JSON.parse(str), seen = new Set();
  // المعرّفات المحفوظة من جلسة سابقة: يتقدّم العدّاد بعدها، وإلا أخذ العنصر الجديد معرّف عنصر قديم فاختلطا
  for (const kind of KINDS) for (const e of m[kind] || []) { const k = /^e([0-9a-z]+)$/.exec(e._id || ''); if (k) _idc = Math.max(_idc, parseInt(k[1], 36) + 1); }
  for (const kind of KINDS) for (const e of m[kind] || []) { if (!e._id || seen.has(e._id)) e._id = newId(); seen.add(e._id); }   // ويُصلَح ما تكرّر من قبل
  return m;
}

// ---------- مساعدات المواضع ----------
export const isSticky = (e) => e.pos.length === 2;
export const posX = (e) => e.pos[0];
export const posZ = (e) => e.pos[e.pos.length - 1];
export const setXZ = (e, x, z) => { e.pos[0] = x; e.pos[e.pos.length - 1] = z; };
export function setY(e, y) { const x = posX(e), z = posZ(e); e.pos = y === null || y === undefined ? [x, z] : [x, y, z]; }
