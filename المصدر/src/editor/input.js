// الإدخال: الماوس واللمس ولوحة المفاتيح → الكاميرا أو الأداة الفعّالة
import { ed } from './core.js';
import { rig, rayAt, planeHit, groundHit } from './view.js';

const P = new Map();
let g = null; // الحركة الجارية: tool | pan | orbit | look | pinch

// ----- التنقّل الحر: الزر الأيمن مع تحريك الماوس يوجّه النظر، وW/S/A/D تسير (وQ/E نزولاً وصعوداً)، وشريط السرعة يحدّد سرعة السير -----
// السرعة درجاتٌ من 1 إلى 10 (كلٌّ 1.7 ضعف سابقتها: من 4 م/ث إلى نحو 475 م/ث)، وShift يضاعفها ثلاثاً، والعجلة مع الزر الأيمن تغيّرها
export const FLY_MIN = 1, FLY_MAX = 10;
const FLY_KEY = 'kharita-fly-speed';
let flyLv = 4; try { const v = +localStorage.getItem(FLY_KEY); if (v >= FLY_MIN && v <= FLY_MAX) flyLv = Math.round(v); } catch (er) { /* */ }
export const flyLevel = () => flyLv;
export const flySpeed = (lv = flyLv) => 4 * Math.pow(1.7, lv - 1);
export function setFlyLevel(lv) {
  const v = Math.max(FLY_MIN, Math.min(FLY_MAX, Math.round(lv))); if (v === flyLv) return false;
  flyLv = v; try { localStorage.setItem(FLY_KEY, String(v)); } catch (er) { /* */ } ed.emit('fly'); return true;
}
const _o = { x: 0, y: 0, z: 0 };
/** اتجاه الكاميرا من هدفها (الكاميرا = الهدف + هذا × البُعد) */
function camOff(yaw, pitch, out = _o) { const cp = Math.cos(pitch); out.x = Math.sin(yaw) * cp; out.y = Math.sin(pitch); out.z = Math.cos(yaw) * cp; return out; }
/** توجيه النظر: تبقى الكاميرا في مكانها ويدور ما تنظر إليه (كالألعاب وبرامج المونتاج ثلاثية الأبعاد).
 *  بمرّةٍ ونصف ما يتحرّك به المشهد تحت المؤشّر (زاوية رؤية الكاميرا ÷ ارتفاع اللوحة): نحو 8° لكل 100 بكسل على شاشة المستخدم.
 *  كان 0.0035 لكل «حركة ماوس خام» مع قفل المؤشّر، فيدور المشهد أضعافاً مع الماوس الحسّاس */
function look(dx, dy) {
  const G = rig.g, o = camOff(rig.yaw, rig.pitch), d = rig.dist;
  const px = rig.target.x + o.x * d, py = rig.target.y + o.y * d, pz = rig.target.z + o.z * d;
  const k = 1.5 * (ed.camera.fov || 50) * Math.PI / 180 / Math.max(300, ed.canvas.clientHeight || 900);
  const yaw = rig.yaw - dx * k, pitch = Math.max(-1.45, Math.min(1.53, rig.pitch + dy * k)), n = camOff(yaw, pitch);
  G.target.set(px - n.x * d, py - n.y * d, pz - n.z * d); G.yaw = yaw; G.pitch = pitch; G.dist = d;
  rig.set({}, true);
}
/**
 * بعد توجيه النظر أو السير بالمفاتيح: يعود «ما تنظر إليه» إلى الأرض في وسط الشاشة، والكاميرا في مكانها لا تتحرّك.
 * التقريب بالعجلة وسحب الأرض والتدوير بالزر الأوسط كلها تُحسب من هذا الهدف: كان بعد السير معلّقاً في الهواء أو بعيداً عند الأفق،
 * فتتسارع أضعافاً. (إن كان النظر إلى الأفق أو السماء، أو الأرض مخفيّة، أو الكاميرا في جوف نفق: يبقى كما هو)
 */
function reanchor() {
  const w = ed.world; if (!w || !w.map || ed.groundHidden) return;
  const o = camOff(rig.yaw, rig.pitch), d = rig.dist, px = rig.target.x + o.x * d, py = rig.target.y + o.y * d, pz = rig.target.z + o.z * d;
  if (w.tunnelAt(px, pz, py - 1.5)) return;
  if (py < w.terrainY(px, pz) + 0.5) return;                            // (تحت الأرض بعد الطيران الحرّ: يبقى ما تنظر إليه كما هو)
  const r = ed.canvas.getBoundingClientRect(), ray = rayAt(r.left + r.width / 2, r.top + r.height / 2), h = o.y > 0.02 ? groundHit(ray) : null;
  const cap = reach(), t = h ? h.distanceTo(ray.origin) : Infinity;
  // الأرض في وسط النظر قريبة: هي الهدف. وإلا (النظر نحو الأفق أو السماء) فنقطةٌ على خطّ النظر على بُعدٍ معتدل
  if (t >= 4 && t <= cap) rig.set({ target: h, dist: t }, true);
  else rig.set({ target: ray.at(cap, ray.origin.clone()), dist: cap }, true);
}
/** أبعد ما يُحسب منه التقريب والتدوير: مرّتان ونصف ارتفاعُ الكاميرا عن الأرض تحتها (بين 40 و2600 م) — كما كان الهدف حين كانت الكاميرا تنظر إلى الأرض من فوقها */
function reach() {
  const c = ed.camera.position, w = ed.world, gy = w && w.map && !ed.groundHidden ? w.terrainY(c.x, c.z) : 0;
  return Math.max(40, Math.min(2600, 2.5 * Math.abs(c.y - gy)));
}
/** ارتفاع ما يُمسك عند سحب الأرض والتقريب بالعجلة: الأرض تحت المؤشّر نفسها (وإلا فمستوى الهدف، أو الأرض تحته إن كان الهدف في الهواء) */
function anchorY(ray) {
  const p = groundHit(ray); if (p) return p.y;
  const w = ed.world, T = rig.target; return w && w.map && T.y > w.terrainY(T.x, T.z) + 3 ? w.terrainY(T.x, T.z) : T.y;
}

/** حدث موحّد يُعطى للأدوات */
export function mkEvent(e, st) {
  const ev = { x: e.clientX, y: e.clientY, type: e.pointerType || 'mouse', shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, button: e.button, raw: e };
  ev.ray = rayAt(e.clientX, e.clientY);
  let gr; Object.defineProperty(ev, 'ground', { get() { if (gr === undefined) gr = groundHit(ev.ray); return gr; } });
  if (st) {
    ev.sx = st.sx; ev.sy = st.sy;
    if (!st.moved && Math.hypot(e.clientX - st.sx, e.clientY - st.sy) > (ev.type === 'mouse' ? 4 : 10)) st.moved = true;
    ev.moved = st.moved;
  }
  return ev;
}
const tool = () => ed.tools[ed.tool];
/** Ctrl مضغوطاً في أداةٍ غير «تحريك»: الماوس يعمل مؤقتاً أداةَ تحريكٍ واختيار (والحدث يصلها بلا Ctrl: نقرةٌ تختار، وسحبٌ يحرّك) */
let wheelAcc = 0;      // ما تجمّع من تمرير ناعم مع Ctrl والممحاة مفتوحة
let kMoved = false;    // سارت الكاميرا بالمفاتيح في الإطار السابق (فإذا توقّفت أُعيد هدفها إلى الأرض)
const ctrlOn = (e) => (e.ctrlKey || e.metaKey) && e.pointerType !== 'touch' && !!ed.tools.select && ed.tool !== 'select' && ed.tool !== 'pickstart';
const evOf = (e, st, via) => { const ev = mkEvent(e, st); if (via) { ev.ctrl = false; ev.via = true; } return ev; };   // via: Ctrl مضغوطٌ في أداةٍ أخرى (سحب المحدَّد معه يأخذ نسخةً منه)
let hoverVia = false;
const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable); };

function pinchInfo() {
  const [a, b] = [...P.values()];
  return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x) };
}
function grabStart(x, y) { const r = rayAt(x, y), h = anchorY(r), p = planeHit(r, h); if (p) p.h = h; return p; }
function grabMove(g0, x, y) { if (!g0) return; const c = planeHit(rayAt(x, y), g0.h); if (c) rig.nudge(g0.x - c.x, g0.z - c.z); }

export function initInput() {
  const cv = ed.canvas;
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  for (const t of ['mousedown', 'auxclick']) cv.addEventListener(t, (e) => { if (e.button === 1) e.preventDefault(); });   // زر العجلة لا يفتح التمرير التلقائي
  cv.addEventListener('pointerdown', (e) => {
    if (ed.playing) return;
    if (document.pointerLockElement === cv) {       // أثناء الطيران: الماوس يوجّه الكاميرا فقط، والزر الأيمن يُظهر المؤشّر ويوقف التوجيه
      e.preventDefault(); if (e.button === 2) { try { document.exitPointerLock(); } catch (er) { /* */ } } return;
    }
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    ed.touch = e.pointerType === 'touch';
    try { cv.setPointerCapture(e.pointerId); } catch (er) { /* */ }
    P.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType === 'touch' && P.size === 2) {
      if (g && g.kind === 'tool') { const t = tool(); if (t && t.cancel) t.cancel(); }
      const pi = pinchInfo();
      g = { kind: 'pinch', d0: pi.d, a0: pi.ang, dist0: rig.g.dist, yaw0: rig.g.yaw, g0: grabStart(pi.cx, pi.cy) };
      return;
    }
    if (P.size !== 1) return;
    const st = { sx: e.clientX, sy: e.clientY, moved: false };
    // الضغط على زر العجلة (لا لفّها) أو Alt مع الأيسر: إمالة وتدوير حول ما تنظر إليه · الزر الأيمن: توجيه النظر (ومعه W/S/A/D سيرٌ حرّ)
    // · Shift مع الأيمن، أو المسافة مع الأيسر: سحب الأرض
    if (e.pointerType === 'mouse' && (e.button === 1 || (e.button === 0 && e.altKey))) { e.preventDefault(); g = { kind: 'orbit', st, lx: e.clientX, ly: e.clientY }; cv.style.cursor = 'grabbing'; return; }
    if (e.pointerType === 'mouse' && ((e.button === 2 && e.shiftKey) || (e.button === 0 && ed.keys.Space))) { e.preventDefault(); g = { kind: 'pan', st, g0: grabStart(e.clientX, e.clientY) }; cv.style.cursor = 'grabbing'; return; }
    if (e.pointerType === 'mouse' && e.button === 2) {
      // بلا قفل المؤشّر: يُحسب الدوران من حركة المؤشّر نفسه على الشاشة (مع القفل تصل حركة الماوس الخام، فيدور المشهد أضعافاً مع الماوس الحسّاس)
      e.preventDefault(); g = { kind: 'look', st, lx: e.clientX, ly: e.clientY }; cv.style.cursor = 'move';
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Ctrl مضغوطاً، من أي أداة كانت: الماوس أداة «تحريك» مؤقتاً — النقرة العادية تختار ما تحتها، والضغط مع السحب يحرّكه. وبإفلات Ctrl تعود الأداة كما كانت
    let t = tool(); const via = ctrlOn(e);
    if (via) { if (t && t.exit) t.exit(); t = ed.tools.select; }
    const r = t && t.down ? t.down(evOf(e, st, via)) : 'pan';
    if (r === 'pan') g = { kind: 'pan', st, g0: grabStart(e.clientX, e.clientY), viaTool: true, tool: t, via };
    else g = { kind: 'tool', st, tool: t, via };
  });
  cv.addEventListener('pointermove', (e) => {
    if (ed.playing) return;
    if (document.pointerLockElement === cv) return;
    const p = P.get(e.pointerId); if (p) { p.x = e.clientX; p.y = e.clientY; }
    if (!g) {
      if (e.pointerType === 'mouse') {
        const via = ctrlOn(e), t = via ? ed.tools.select : tool();
        if (via !== hoverVia) { hoverVia = via; const o = via ? tool() : ed.tools.select; if (via) { if (o.ghost) o.ghost.visible = false; if (o.ringObj) o.ringObj.visible = false; } else if (o.exit) o.exit(); ed.invalidate(); }
        if (via && tool().ringObj && tool().ringObj.visible) { tool().ringObj.visible = false; ed.invalidate(); }
        if (t && t.hover) t.hover(evOf(e, null, via));
      }
      return;
    }
    if (g.kind === 'tool') { const t = g.tool || tool(); if (t && t.move) t.move(evOf(e, g.st, g.via)); }
    else if (g.kind === 'pan') { mkEvent(e, g.st); if (g.st.moved) { grabMove(g.g0, e.clientX, e.clientY); cv.style.cursor = 'grabbing'; } }
    else if (g.kind === 'orbit') { rig.set({ yaw: rig.g.yaw - (e.clientX - g.lx) * 0.006, pitch: Math.max(Math.min(0.12, rig.g.pitch), rig.g.pitch + (e.clientY - g.ly) * 0.005) }, true); g.lx = e.clientX; g.ly = e.clientY; }   // التدوير لا ينزل تحت الأفق (كما كان)
    else if (g.kind === 'look') {
      const dx = e.clientX - g.lx, dy = e.clientY - g.ly;
      g.lx = e.clientX; g.ly = e.clientY; if (dx || dy) look(dx, dy);
    }
    else if (g.kind === 'pinch' && P.size >= 2) {
      const pi = pinchInfo(); let da = pi.ang - g.a0; da = Math.atan2(Math.sin(da), Math.cos(da));
      rig.set({ dist: g.dist0 * g.d0 / pi.d, yaw: g.yaw0 + da }, true);   // الأرض تدور مع الإصبعين
      grabMove(g.g0, pi.cx, pi.cy);
    }
  });
  const end = (e) => {
    if (!P.has(e.pointerId)) return;
    P.delete(e.pointerId);
    try { cv.releasePointerCapture(e.pointerId); } catch (er) { /* */ }
    if (!g) return;
    const cur = g;
    if (cur.kind === 'pinch') { if (P.size === 0) g = null; return; }
    g = null; cv.style.cursor = '';
    if (cur.kind === 'look') { reanchor(); return; }
    if (ed.playing) return;
    const t = cur.tool || tool();
    if (cur.kind === 'tool' || cur.viaTool) {
      const ev = evOf(e, cur.st, cur.via); ev.panned = !!cur.viaTool; ev.cancelled = e.type === 'pointercancel';
      if (ev.cancelled) { if (t && t.cancel) t.cancel(); } else if (t && t.up) t.up(ev);
    }
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => {
    if (ed.playing) return; e.preventDefault();
    // Ctrl مع العجلة والممحاة مفتوحة: تكبير فرشاتها وتصغيرها (لا تقريب الكاميرا)، وتظهر دائرتها بحجمها الجديد تحت المؤشّر
    // (المفتاح مضغوطٌ بالفعل: حركة القرص على لوحة اللمس تصل عجلةً معها ctrlKey دون المفتاح، وتلك تقريبٌ للكاميرا كما كانت.
    //  ودرجة العجلة العادية خطوة واحدة، والتمرير الناعم يُجمع حتى يبلغ خطوة)
    const K = ed.keys;
    // العجلة والزر الأيمن مضغوط (توجيه النظر): سرعة السير لا التقريب
    if ((g && g.kind === 'look') || document.pointerLockElement === cv) { const d = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY; if (Math.abs(d) > 0.5) setFlyLevel(flyLv + (d < 0 ? 1 : -1)); return; }
    if (ed.tool === 'erase' && (e.ctrlKey || e.metaKey) && (K.ControlLeft || K.ControlRight || K.MetaLeft || K.MetaRight)) {
      const d = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY; let n = 0;
      if (Math.abs(d) >= 50) { n = Math.sign(d); wheelAcc = 0; } else { wheelAcc += d; n = Math.trunc(wheelAcc / 50); wheelAcc -= n * 50; }
      const T = ed.tools.erase; T.ring({ ray: rayAt(e.clientX, e.clientY) }); T.resize(-n); return;
    }
    const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY, f = Math.exp(Math.max(-120, Math.min(120, dy)) * 0.0016);
    // التقريب نحو ما تحت المؤشّر: تقترب الكاميرا منه بجزءٍ من بُعدها عنه — وبُعده محدودٌ بـ reach(): فالكاميرا الواطئة الناظرة إلى الأفق
    // لا تقفز مئات الأمتار في درجة عجلة واحدة نحو نقطة بعيدة
    const wr = rayAt(e.clientX, e.clientY), nd = Math.max(4, Math.min(2600, rig.g.dist * f)), k = nd / rig.g.dist;
    let at = planeHit(wr, anchorY(wr)); const cap = reach();
    if (!at || at.distanceTo(wr.origin) > cap) at = wr.at(cap, wr.origin.clone());
    if (at.distanceTo(rig.g.target) < rig.g.dist * 3 + cap) rig.g.target.set(at.x + (rig.g.target.x - at.x) * k, at.y + (rig.g.target.y - at.y) * k, at.z + (rig.g.target.z - at.z) * k);
    rig.set({ dist: nd });
  }, { passive: false });
  cv.addEventListener('dblclick', (e) => { if (ed.playing) return; const t = tool(); if (t && t.dbl) t.dbl(mkEvent(e)); });

  addEventListener('keydown', (e) => {
    if (typing()) { if (e.key === 'Escape') document.activeElement.blur(); return; }
    ed.keys[e.code] = true;
    if (FLYKEYS.has(e.code) && !ed.playing && !e.ctrlKey && !e.metaKey && !e.altKey) flyStart();
    if (e.code === 'Space') e.preventDefault();
    ed.emit('key', e);
  });
  addEventListener('keyup', (e) => { ed.keys[e.code] = false; });
  addEventListener('blur', () => { ed.keys = {}; });

  // الطيران الحرّ (طلب المستخدم): ما دامت مفاتيح الحركة مضغوطة يختفي المؤشّر ويوجّه الماوس الكاميرا بلا حدود (قفل المؤشّر)،
  // وتطير الكاميرا حيث تنظر — تحت الأرض وعبر الجدران وفي جوف الأنفاق. ويبقى كذلك بعد التوقف حتى يُضغط الزر الأيمن (أو Esc) فيعود المؤشّر للتعديل
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== cv || ed.playing) return;
    const dx = e.movementX || 0, dy = e.movementY || 0; if (!dx && !dy) return;
    const G = rig.g, o = camOff(rig.yaw, rig.pitch), d = rig.dist, px = rig.target.x + o.x * d, py = rig.target.y + o.y * d, pz = rig.target.z + o.z * d;
    const k = 1.5 * (ed.camera.fov || 50) * Math.PI / 180 / Math.max(300, ed.canvas.clientHeight || 900), yaw = rig.yaw - dx * k,   // (بسرعة توجيه النظر بالزر الأيمن نفسها)
      _u = 0, pitch = Math.max(-1.56, Math.min(1.56, rig.pitch + dy * k)), n = camOff(yaw, pitch);
    G.target.set(px - n.x * d, py - n.y * d, pz - n.z * d); G.yaw = yaw; G.pitch = pitch; G.dist = d; rig.set({}, true); ed.invalidate();
  });
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== cv) { flyT = 0; reanchor(); } });
  // السير الحر بـ W/S (أماماً وخلفاً) وA/D (جانباً) والأسهم، وQ/E نزولاً وصعوداً، بسرعة شريط السرعة (وShift ثلاثة أضعافها).
  // بلا زرٍّ مضغوط يسير أفقياً في اتجاه النظر؛ ومع الزر الأيمن (توجيه النظر) يطير حيث ينظر تماماً، صعوداً أو نزولاً
  ed.on('frame', (dt) => {
    if (ed.playing || typing()) return;
    const k = ed.keys; if (k.ControlLeft || k.ControlRight || k.MetaLeft || k.MetaRight) return;
    const f = (k.ArrowUp || k.KeyW ? 1 : 0) - (k.ArrowDown || k.KeyS ? 1 : 0), s = (k.ArrowRight || k.KeyD ? 1 : 0) - (k.ArrowLeft || k.KeyA ? 1 : 0);
    const u = (k.KeyE ? 1 : 0) - (k.KeyQ ? 1 : 0), z = (k.Minus || k.NumpadSubtract ? 1 : 0) - (k.Equal || k.NumpadAdd ? 1 : 0);
    // (طلب المستخدم) لا يعود المؤشّر بالتوقف عن المشي؛ يبقى التوجيه بالماوس حتى يضغط الزر الأيمن أو Esc
    if (!f && !s && !u && !z) { if (kMoved) { kMoved = false; if (!(g && g.kind === 'look') && document.pointerLockElement !== cv) reanchor(); } return; }
    kMoved = true;
    const sp = flySpeed() * (k.ShiftLeft || k.ShiftRight ? 3 : 1) * Math.min(dt, 0.1), o = camOff(rig.yaw, rig.pitch), sy = Math.sin(rig.yaw), cy = Math.cos(rig.yaw);
    const fly = (g && g.kind === 'look') || document.pointerLockElement === cv, hl = Math.hypot(o.x, o.z) || 1;
    // الأمام: اتجاه النظر (معاكس موضع الكاميرا من هدفها) — أفقياً فقط بلا الزر الأيمن
    const fx = fly ? -o.x : -o.x / hl, fy = fly ? -o.y : 0, fz = fly ? -o.z : -o.z / hl;
    const dx = (fx * f + cy * s) * sp, dy = (fy * f + u) * sp, dz = (fz * f - sy * s) * sp;
    if (dx || dy || dz) { rig.g.target.x += dx; rig.g.target.y += dy; rig.g.target.z += dz; rig.target.x += dx; rig.target.y += dy; rig.target.z += dz; rig.limit(); rig.apply(); ed.invalidate(); }
    if (z) rig.set({ dist: rig.g.dist * Math.exp(z * 1.4 * dt) });
  });
}
const FLYKEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
let flyT = 0;
/** يبدأ الطيران الحرّ: يُخفى المؤشّر ويصير الماوس لتوجيه الكاميرا، ولا تُردّ الكاميرا فوق الأرض بعدها (rig.apply) */
function flyStart() {
  const cv = ed.canvas; ed.freeCam = true; flyT = 0;
  if (!cv || document.pointerLockElement === cv || g) return;
  try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (er) { /* */ }
}
/** هل توجد حركة سحب جارية على اللوحة؟ */
export const dragging = () => !!g;
