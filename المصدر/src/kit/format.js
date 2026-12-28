// صيغة ملف الخريطة «kharita»: القراءة، القيم الافتراضية، والكتابة المقروءة
// الوحدة متر · y للأعلى · الزوايا بالدرجات (0 باتجاه +z، 90 باتجاه +x)
import { r2, num, hyp } from './util.js';
/** مواد الأجسام (أسماؤها وأوزانها في materials-obj.js) */
const MAT_IDS = ['plastic', 'wood', 'metal', 'stone', 'rubber', 'glass', 'cardboard'];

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
  // plain: نقشٌ منتظم (طوبٌ مرصوف): تتكرر الصورة كما هي بلا ترقيعٍ عشوائي يكسر خطوط النقش
  pavers_red: { name: 'رصيف أحمر', color: '#ffffff', dot: '#997062', tex: 'pavers_red', tile: 1.2, photo: true, st: 'plain' },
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
export const softGround = (g) => !!g && !/^(asphalt|concrete|white|water|pavers)/.test(g);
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
  bounds: { name: 'حدود الخريطة', color: '#ff2d55', dir: false, ring: true, hint: 'خط مغلق حول الخريطة (واحد في كل خريطة): لا تضع اللعبة لوحة إجابة ولا قطعة ولا سيارة خارجه' },
};

export const DEFAULTS = {
  world: { size: [400, 400], ground: 'white', border: 'none', sky: 'day', light: 1 },
  building: { shape: 'box', size: [12, 9, 12], rot: 0, color: '#d8c7a6', style: 'windows', roof: 'flat' },
  wall: { height: 3, thick: 0.4, color: '#c9c3b6', style: 'plain', y: 0 },
  tunnel: { height: 6.8, thick: 13.2, floor: 'asphalt' },   // (من الداخل: 12 × 6 م)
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
/** ضربات الممحاة: [[نصف القطر, x0, z0, x1, z1, ...], ...] — أو null */
const strokes = (E) => { if (!Array.isArray(E)) return null; const out = E.filter((s) => Array.isArray(s) && s.length >= 3 && s.length % 2 === 1 && s.every(isNum) && s[0] > 0).map((s) => s.slice()); return out.length ? out : null; };
const p3n = (a) => (Array.isArray(a) && a.every(isNum) ? (a.length === 2 ? [a[0], 0, a[1]] : a.length >= 3 ? [a[0], Math.max(-1000, a[1]), a[2]] : null) : null);   // (الطريق المستقيم level: ارتفاعاته مطلقة، وقد يبدأ في قاع منخفض)

/** هل النقطة (x,z) داخل شكل المساحة (مستطيلاً أو دائرة، بدورانها)؟ */
export function inAreaXZ(a, x, z) {
  const dx = x - a.pos[0], dz = z - a.pos[1], rot = (a.rot || 0) * Math.PI / 180, c = Math.cos(rot), s = Math.sin(rot);
  const lx = dx * c - dz * s, lz = dx * s + dz * c, hw = a.size[0] / 2, hd = a.size[1] / 2;
  return a.shape === 'circle' ? (lx * lx) / (hw * hw || 1) + (lz * lz) / (hd * hd || 1) <= 1 : Math.abs(lx) <= hw && Math.abs(lz) <= hd;
}
/** الطريق حين يصير جزءاً من مساحة: لونٌ على سطحها — بلا ارتفاع ولا حواجز ولا رتبة طبقة */
export function flatRoad(rd) { for (const p of rd.points) p[1] = 0; delete rd.merge; delete rd.rails; delete rd.z; delete rd.tunnel; delete rd.level; return rd; }
/** النفق: سماكة جداره وسقفه وأرضيته، وأصغر مقاس كلي له */
export const TUNNEL = { wall: 0.6, roof: 0.8, floor: 0.1, minW: 5.2, minH: 3.3 };
/** أرضية النفق: ستايل من ستايلات الأرض (لا الماء)، والأصل أسفلت */
export const tunnelFloor = (k) => (GROUNDS[k] && k !== 'water' ? k : 'asphalt');
/**
 * صيغة قديمة: الطريق «المدمج» كان طبقةً عليها علامة merge. الآن يصير جزءاً من المساحة التي يمرّ بها — أعلاها رتبةً، فيبقى ظاهراً فوق كل ما يعبره
 * كما كان؛ وإن لم تكن تحته مساحة بقي كما هو
 */
function mergeLegacy(m) {
  const zOf = (A) => (Number.isFinite(A.z) ? A.z : m.areas.indexOf(A));
  for (const rd of (m.roads || []).filter((r) => r.merge)) {
    let host = null; const P = rd.points;
    for (let i = 0; i < P.length; i++) {                                  // على طول محوره كل 8 م تقريباً، لا عند نقاط التحكّم وحدها
      const q = P[Math.min(P.length - 1, i + 1)], n = Math.max(1, Math.ceil(hyp(q[0] - P[i][0], q[2] - P[i][2]) / 8));
      for (let k = 0; k < n; k++) { const x = P[i][0] + (q[0] - P[i][0]) * k / n, z = P[i][2] + (q[2] - P[i][2]) * k / n; for (const A of m.areas) if (A.type !== 'water' && inAreaXZ(A, x, z) && (!host || zOf(A) >= zOf(host))) host = A; }
    }
    if (!host) continue;
    m.roads.splice(m.roads.indexOf(rd), 1); flatRoad(rd);
    const H = host.parts || (host.parts = {}); (H.roads || (H.roads = [])).push(rd);
  }
}
/**
 * يرقّي خريطةً محفوظة من نسخة سابقة (لقطة تُفتح بلا تدقيق) إلى الصيغة الحالية، في مكانها: طريق «النفق» القديم يصير طريقاً عادياً على الأرض
 * (النفق الآن جسم مستقل يُرسم بأداته)، والطريق «المدمج» ينتقل إلى أجزاء مساحته. يُنادى عند فتح خريطة محفوظة، لا مع التراجع والإعادة
 */
export function upgradeMap(m) {
  for (const r of m.roads || []) { delete r.tunnel; if (!r.level) for (const p of r.points || []) if (p[1] < 0) p[1] = 0; }
  for (const w of m.walls || []) { if (!w.tunnel && w.y < 0) w.y = 0; if (w.tunnel && !(Array.isArray(w.points) && w.points.length >= 2) && w.from && w.to) w.points = [[w.from[0], 0, w.from[1]], [w.to[0], 0, w.to[1]]]; }
  mergeLegacy(m);
  return m;
}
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
  if (w.shadows === false) m.world.shadows = false; else delete m.world.shadows;   // "shadows": false — خريطة بلا ظلال: أخفّ على كل جهاز يلعبها
  if (w.outside && !GROUNDS[w.outside]) delete m.world.outside;

  // (النفق لم يعد صفةً للطريق: صار جسماً مستقلاً يُرسم بأداته — انظر الجدران. طريقُ نفقٍ قديم يُقرأ طريقاً عادياً على الأرض)
  const road = (r) => {
    if (!r || !Array.isArray(r.points)) return null;
    const pts = r.points.map(r.level === true ? p3n : p3).filter(Boolean); if (pts.length < 2) return null;
    const type = ROAD_TYPES[r.type] ? r.type : 'asphalt';
    const rd = { ...r, _id: newId(), type, width: Math.max(2, Math.min(60, num(r.width, ROAD_TYPES[type].width))), closed: !!r.closed && pts.length >= 3, points: pts };
    if (rd.lanes !== undefined) { const l = Math.round(num(rd.lanes, 1)); if (l > 1) rd.lanes = Math.min(6, l); else delete rd.lanes; }
    if (rd.center !== undefined && (!ROAD_CENTERS[rd.center] || rd.center === 'dash')) delete rd.center;
    if (rd.ground !== undefined && !GROUNDS[rd.ground]) delete rd.ground;
    delete rd.tunnel;
    if (r.merge === true) rd.merge = true; else delete rd.merge;          // (صيغة قديمة: طريق مدمج بالمساحة يبقى طبقةً — يُنقل أدناه إلى مساحته)
    if (r.level === true) rd.level = true; else delete rd.level;
    const er = strokes(r.erase); if (er) rd.erase = er; else delete rd.erase;   // ما مُسح منه بالممحاة: ضربات [نصف القطر, x, z, x, z, ...] بإحداثيات العالم          // مستقيم لا يتبع ميل الأرض (رُسم مع Shift): ارتفاعاته مطلقة، فيعبر المنخفض جسراً ويشقّ التلّ
    if (Array.isArray(r.noCorner)) { const L = r.noCorner.filter((q) => /^[ab][+-]$/.test(q)); if (L.length) rd.noCorner = [...new Set(L)]; else delete rd.noCorner; } else delete rd.noCorner;   // أركان فم الفرع التي مسحها المستخدم
    if (rd.edge !== 'soft' && rd.edge !== 'sharp') delete rd.edge;          // الأطراف: ناعمة تذوب في الأرض، أو حادّة، أو (بلا قيمة) تلقائية: تذوب حيث يلاقي الطريق رملاً
    if (Number.isFinite(+r.z) && r.z !== null && r.z !== '') rd.z = +r.z; else delete rd.z;   // رتبة الطبقة بين الطرق والمساحات
    return rd;
  };
  for (const r of raw.roads || []) { const rd = road(r); if (rd) m.roads.push(rd); }
  for (const b of raw.buildings || []) {
    if (!b) continue; const D = DEFAULTS.building;
    m.buildings.push({ ...b, _id: newId(), shape: SHAPES[b.shape] ? b.shape : 'box', pos: pos(b.pos), size: vec(b.size, 3, D.size).map((v) => Math.max(0.2, v)), rot: num(b.rot, 0), color: b.color || D.color, style: STYLES[b.style] ? b.style : (b.shape === 'ramp' ? 'plain' : D.style), roof: ROOFS[b.roof] ? b.roof : 'flat' });
  }
  for (const wl of raw.walls || []) {
    if (!wl) continue; const D = DEFAULTS.wall;
    // النفق مسارٌ حرّ من نقاط [x, ارتفاع فوق قاعدته, z] (نقطتان فأكثر: ينعطف ويصعد وينزل)؛ from و to فوهتاه (أول نقطة وآخرها). والنفق القديم المستقيم يُقرأ من فوهتيه
    let tp = null;
    if (wl.tunnel === true && Array.isArray(wl.points)) { tp = wl.points.map(p3n).filter(Boolean).map((p) => [p[0], Math.max(-2000, Math.min(2000, p[1])), p[2]]); if (tp.length < 2) tp = null; }
    const a = tp ? [tp[0][0], tp[0][2]] : vec(wl.from, 2), b = tp ? [tp[tp.length - 1][0], tp[tp.length - 1][2]] : vec(wl.to, 2); if (!a || !b) continue;
    if (wl.tunnel === true) {                                             // نفق: جسم مستقل مفتوح من طرفيه (from و to فوهتاه). thick عرضه الكلي وheight ارتفاعه الكلي
      const T = DEFAULTS.tunnel, t = { ...wl, _id: newId(), tunnel: true, from: a, to: b, height: Math.max(TUNNEL.minH, Math.min(60, num(wl.height, T.height))), thick: Math.max(TUNNEL.minW, Math.min(120, num(wl.thick, T.thick))), y: Math.max(-2000, Math.min(2000, num(wl.y, 0))), floor: tunnelFloor(wl.floor) };
      delete t.color; delete t.style; delete t.level; if (wl.lights === false) t.lights = false; else delete t.lights;
      if (wl.edge !== 'soft' && wl.edge !== 'sharp') delete t.edge;      // طرف أرضيّته عند الفوهة: ناعم يذوب في الأرض، أو حادّ، أو (بلا قيمة) تلقائي
      t.points = tp || [[a[0], 0, a[1]], [b[0], 0, b[1]]];
      m.walls.push(t); continue;
    }
    delete wl.tunnel; delete wl.floor; delete wl.points; if (wl.level !== true) delete wl.level;      // level: جدار مستقيم القاعدة لا يتبع ميل الأرض (رُسم مع Shift)
    m.walls.push({ ...wl, _id: newId(), from: a, to: b, height: Math.max(0.2, num(wl.height, D.height)), thick: Math.max(0.1, num(wl.thick, D.thick)), y: Math.max(0, num(wl.y, 0)), color: wl.color || D.color, style: STYLES[wl.style] ? wl.style : D.style });
  }
  const area = (a, part) => {
    if (!a) return null; const D = DEFAULTS.area;
    if (a.road !== undefined && !ROAD_PRESETS[a.road]) delete a.road;     // مساحة بنمط طريق (شارع، طريق سريع...)
    const A = { ...a, _id: newId(), type: GROUNDS[a.type] ? a.type : D.type, shape: AREA_SHAPES[a.shape] ? a.shape : 'rect', pos: vec(a.pos, 2, [0, 0]), size: vec(a.size, 2, D.size).map((v) => Math.max(0.5, v)), rot: num(a.rot, 0) };
    if (num(a.height, 0) !== 0) A.height = Math.max(-100000, Math.min(100000, a.height)); else delete A.height;      // موجب: تلّ (ارتفاع قمته بالمتر)، سالب: وادٍ (عمقه) — بلا حدّ للمقاس
    if (A.type === 'water' && num(a.depth, 0) > 0) A.depth = Math.min(50, Math.max(0.2, a.depth)); else delete A.depth;   // ماء: عمقه الأقصى بالمتر
    if (A.type === 'water' && a.waves === true) A.waves = true; else delete A.waves;           // ماء: أمواج الشاطئ تتقدّم على اليابسة وتنحسر
    if (Number.isFinite(+a.z) && a.z !== null && a.z !== '') A.z = +a.z; else delete A.z;     // رتبة الطبقة بين الطرق والمساحات
    if (A.edge !== 'soft' && A.edge !== 'sharp') delete A.edge;          // الأطراف: مختلطة بما تحتها، أو حادّة، أو (بلا قيمة) تلقائية
    const er = strokes(a.erase); if (er) A.erase = er; else delete A.erase;   // ما مُسح منها بالممحاة: ضربات [نصف القطر, x, z, ...] بإحداثياتها المحلية (من مركزها، قبل دورانها)
    // parts: ما دُمج في هذه المساحة فصار جزءاً منها — طرقٌ هي لونٌ على سطحها (بلا ارتفاع ولا حافّة) ومساحاتٌ اتّحدت بها. بإحداثيات العالم،
    // وليست طبقاتٍ: تتحرّك وتُحذف مع مساحتها. (لا أجزاء داخل الأجزاء)
    delete A.parts;
    if (!part && a.parts && typeof a.parts === 'object') {
      const P = { roads: [], areas: [] };
      for (const r of Array.isArray(a.parts.roads) ? a.parts.roads : []) { const rd = road(r); if (rd) { flatRoad(rd); P.roads.push(rd); } }
      for (const q of Array.isArray(a.parts.areas) ? a.parts.areas : []) { const B = area(q, true); if (B) { delete B.z; P.areas.push(B); } }
      if (P.roads.length || P.areas.length) A.parts = P;
    }
    return A;
  };
  for (const a of raw.areas || []) { const A = area(a, false); if (A) m.areas.push(A); }
  mergeLegacy(m);
  for (const o of raw.objects || []) {
    if (!o || typeof o.type !== 'string') continue;
    const sc = Array.isArray(o.scale) ? vec(o.scale, 3, [1, 1, 1]) : Math.max(0.01, num(o.scale, 1));
    const O = { ...o, _id: newId(), pos: pos(o.pos), rot: num(o.rot, 0), scale: sc };
    // يتزحزح مع قوة الاصطدام، ووزنه بالكيلوغرام (ولأجسام المكتبة الخفيفة وزنٌ يُختار وإن لم يُختر لها «يتزحزح» فهي تتطاير أصلاً)
    if (o.move === true) { O.move = true; O.mass = Math.min(100000, Math.max(0.1, num(o.mass, 50))); } else { delete O.move; if (+o.mass > 0) O.mass = Math.min(100000, Math.max(0.1, +o.mass)); else delete O.mass; }
    if (MAT_IDS.includes(o.mat)) O.mat = o.mat; else delete O.mat;   // المادّة: صوت الاصطدام به وأثره   // يتزحزح مع قوة الاصطدام، ووزنه بالكيلوغرام
    m.objects.push(O);
  }
  for (const k of raw.markers || []) {
    if (!k || typeof k.type !== 'string') continue;
    const e = { ...k, _id: newId() };
    if (k.type === 'bounds') {                                             // حدود الخريطة: مضلّع واحد من ثلاثة أركان فأكثر، بلا ارتفاع
      e.points = (Array.isArray(k.points) ? k.points : []).map(p3).filter(Boolean).map((p) => [p[0], 0, p[2]]); if (e.points.length < 3 || m.markers.some((q) => q.type === 'bounds')) continue;
      m.markers.push(e); continue;
    }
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
  roads: ['type', 'width', 'closed', 'rails', 'z', 'points'],
  buildings: ['shape', 'pos', 'size', 'rot', 'color', 'style', 'roof', 'roofColor'],
  walls: ['tunnel', 'from', 'to', 'points', 'height', 'thick', 'y', 'floor', 'color', 'style'],
  areas: ['type', 'shape', 'pos', 'size', 'height', 'depth', 'waves', 'rot', 'color', 'z'],
  objects: ['type', 'pos', 'rot', 'scale', 'color', 'text', 'move', 'mass', 'mat'],
  markers: ['type', 'pos', 'dir', 'points', 'speed', 'loop'],
};
const SKIP = {
  roads: (k, v) => (k === 'closed' && !v) || (k === 'rails' && v !== false) || (k === 'merge' && !v) || k === 'tunnel' || (k === 'level' && !v),
  buildings: (k, v) => (k === 'shape' && v === 'box') || (k === 'rot' && !v) || (k === 'roof' && v === 'flat') || (k === 'style' && v === 'windows'),
  walls: (k, v) => (k === 'y' && !v) || (k === 'style' && v === 'plain') || (k === 'tunnel' && !v) || (k === 'level' && !v),
  areas: (k, v) => (k === 'shape' && v === 'rect') || (k === 'rot' && !v) || (k === 'height' && !v) || (k === 'depth' && !(v > 0)) || (k === 'waves' && !v),
  objects: (k, v) => (k === 'rot' && !v) || (k === 'scale' && v === 1) || (k === 'text' && !v) || (k === 'move' && !v),
  markers: (k, v) => (k === 'dir' && !v) || (k === 'loop' && !v),
};
function ent(kind, e) {
  const out = []; const ord = ORDER[kind], put = (k, v) => out.push(JSON.stringify(k) + ':' + v);
  for (const k of ord) if (e[k] !== undefined && e[k] !== null && !SKIP[kind](k, e[k])) put(k, js(e[k]));
  for (const k in e) if (k[0] !== '_' && !ord.includes(k) && e[k] !== undefined && k !== 'parts') put(k, js(e[k]));
  if (kind === 'areas' && e.parts) {                                     // الأجزاء المدمجة: تُكتب بصيغة الطرق والمساحات نفسها
    const P = []; for (const q of ['roads', 'areas']) if ((e.parts[q] || []).length) P.push(JSON.stringify(q) + ':[' + e.parts[q].map((x) => ent(q, x)).join(',') + ']');
    if (P.length) put('parts', '{' + P.join(',') + '}');
  }
  return '{' + out.join(',') + '}';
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
  for (const a of m.areas || []) { P(a.pos[0], a.pos[1], hyp(a.size[0], a.size[1]) / 2); if (a.parts) { for (const q of a.parts.areas || []) P(q.pos[0], q.pos[1], hyp(q.size[0], q.size[1]) / 2); for (const r of a.parts.roads || []) for (const p of r.points) P(p[0], p[2], (r.width || 12) / 2 + 2); } }
  for (const o of m.buildings || []) P(o.pos[0], o.pos[o.pos.length - 1], hyp(o.size[0], o.size[2]) / 2);
  for (const w of m.walls || []) { const r = w.tunnel ? w.thick / 2 : 0; P(w.from[0], w.from[1], r); P(w.to[0], w.to[1], r); if (w.tunnel && w.points) for (const p of w.points) P(p[0], p[2], r); }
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
  const all = []; for (const kind of KINDS) for (const e of m[kind] || []) { all.push(e); if (kind === 'areas' && e.parts) all.push(...(e.parts.areas || []), ...(e.parts.roads || [])); }   // (ومعها الأجزاء المدمجة في المساحات)
  for (const e of all) { const k = /^e([0-9a-z]+)$/.exec(e._id || ''); if (k) _idc = Math.max(_idc, parseInt(k[1], 36) + 1); }
  for (const e of all) { if (!e._id || seen.has(e._id)) e._id = newId(); seen.add(e._id); }   // ويُصلَح ما تكرّر من قبل
  return m;
}

// ---------- مساعدات المواضع ----------
export const isSticky = (e) => e.pos.length === 2;
export const posX = (e) => e.pos[0];
export const posZ = (e) => e.pos[e.pos.length - 1];
export const setXZ = (e, x, z) => { e.pos[0] = x; e.pos[e.pos.length - 1] = z; };
export function setY(e, y) { const x = posX(e), z = posZ(e); e.pos = y === null || y === undefined ? [x, z] : [x, y, z]; }
