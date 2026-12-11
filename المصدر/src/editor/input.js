// الإدخال: الماوس واللمس ولوحة المفاتيح → الكاميرا أو الأداة الفعّالة
import { ed } from './core.js';
import { rig, rayAt, planeHit, groundHit, pick } from './view.js';

const P = new Map();
let g = null; // الحركة الجارية: tool | pan | orbit | pinch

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
const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable); };

function pinchInfo() {
  const [a, b] = [...P.values()];
  return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x) };
}
function grabStart(x, y) { return planeHit(rayAt(x, y), rig.target.y); }
function grabMove(g0, x, y) { const c = planeHit(rayAt(x, y), rig.target.y); if (g0 && c) rig.nudge(g0.x - c.x, g0.z - c.z); }

export function initInput() {
  const cv = ed.canvas;
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  for (const t of ['mousedown', 'auxclick']) cv.addEventListener(t, (e) => { if (e.button === 1) e.preventDefault(); });   // زر العجلة لا يفتح التمرير التلقائي
  cv.addEventListener('pointerdown', (e) => {
    if (ed.playing) return;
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
    // الضغط على زر العجلة (لا لفّها) أو Alt مع الأيسر: إمالة وتدوير · الزر الأيمن أو المسافة مع الأيسر: تنقّل
    if (e.pointerType === 'mouse' && (e.button === 1 || (e.button === 0 && e.altKey))) { e.preventDefault(); g = { kind: 'orbit', st, lx: e.clientX, ly: e.clientY }; cv.style.cursor = 'grabbing'; return; }
    if (e.pointerType === 'mouse' && (e.button === 2 || (e.button === 0 && ed.keys.Space))) { e.preventDefault(); g = { kind: 'pan', st, g0: grabStart(e.clientX, e.clientY) }; cv.style.cursor = 'grabbing'; return; }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Ctrl مع النقر على عنصر، من أي أداة رسم: ننتقل إلى «تحريك» ليُضاف العنصر إلى المحدَّد
    if ((e.ctrlKey || e.metaKey) && ed.setTool && !['select', 'paint', 'erase'].includes(ed.tool) && pick(rayAt(e.clientX, e.clientY))) ed.setTool('select');
    const t = tool(), r = t && t.down ? t.down(mkEvent(e, st)) : 'pan';
    if (r === 'pan') g = { kind: 'pan', st, g0: grabStart(e.clientX, e.clientY), viaTool: true };
    else g = { kind: 'tool', st };
  });
  cv.addEventListener('pointermove', (e) => {
    if (ed.playing) return;
    const p = P.get(e.pointerId); if (p) { p.x = e.clientX; p.y = e.clientY; }
    if (!g) { if (e.pointerType === 'mouse') { const t = tool(); if (t && t.hover) t.hover(mkEvent(e)); } return; }
    if (g.kind === 'tool') { const t = tool(); if (t && t.move) t.move(mkEvent(e, g.st)); }
    else if (g.kind === 'pan') { mkEvent(e, g.st); if (g.st.moved) { grabMove(g.g0, e.clientX, e.clientY); cv.style.cursor = 'grabbing'; } }
    else if (g.kind === 'orbit') { rig.set({ yaw: rig.g.yaw - (e.clientX - g.lx) * 0.006, pitch: rig.g.pitch + (e.clientY - g.ly) * 0.005 }, true); g.lx = e.clientX; g.ly = e.clientY; }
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
    if (ed.playing) return;
    const t = tool();
    if (cur.kind === 'tool' || cur.viaTool) {
      const ev = mkEvent(e, cur.st); ev.panned = !!cur.viaTool; ev.cancelled = e.type === 'pointercancel';
      if (ev.cancelled) { if (t && t.cancel) t.cancel(); } else if (t && t.up) t.up(ev);
    }
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => {
    if (ed.playing) return; e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY, f = Math.exp(Math.max(-120, Math.min(120, dy)) * 0.0016);
    const at = planeHit(rayAt(e.clientX, e.clientY), rig.g.target.y), nd = Math.max(4, Math.min(2600, rig.g.dist * f)), k = nd / rig.g.dist;
    if (at && at.distanceTo(rig.g.target) < rig.g.dist * 3) rig.g.target.set(at.x + (rig.g.target.x - at.x) * k, rig.g.target.y, at.z + (rig.g.target.z - at.z) * k);
    rig.set({ dist: nd });
  }, { passive: false });
  cv.addEventListener('dblclick', (e) => { if (ed.playing) return; const t = tool(); if (t && t.dbl) t.dbl(mkEvent(e)); });

  addEventListener('keydown', (e) => {
    if (typing()) { if (e.key === 'Escape') document.activeElement.blur(); return; }
    ed.keys[e.code] = true;
    if (e.code === 'Space') e.preventDefault();
    ed.emit('key', e);
  });
  addEventListener('keyup', (e) => { ed.keys[e.code] = false; });
  addEventListener('blur', () => { ed.keys = {}; });

  // تحريك الكاميرا بالأسهم أو WASD، والتدوير بـ Q و E
  ed.on('frame', (dt) => {
    if (ed.playing || typing()) return;
    const k = ed.keys; if (k.ControlLeft || k.ControlRight || k.MetaLeft || k.MetaRight) return;
    const f = (k.ArrowUp || k.KeyW ? 1 : 0) - (k.ArrowDown || k.KeyS ? 1 : 0), s = (k.ArrowRight || k.KeyD ? 1 : 0) - (k.ArrowLeft || k.KeyA ? 1 : 0);
    const r = (k.KeyE ? 1 : 0) - (k.KeyQ ? 1 : 0), z = (k.Minus || k.NumpadSubtract ? 1 : 0) - (k.Equal || k.NumpadAdd ? 1 : 0);
    if (!f && !s && !r && !z) return;
    const sp = rig.g.dist * 0.9 * dt, sy = Math.sin(rig.g.yaw), cy = Math.cos(rig.g.yaw);
    rig.g.target.x += (-sy * f + cy * s) * sp; rig.g.target.z += (-cy * f - sy * s) * sp;
    rig.set({ yaw: rig.g.yaw + r * 1.6 * dt, dist: rig.g.dist * Math.exp(z * 1.4 * dt) });
  });
}
/** هل توجد حركة سحب جارية على اللوحة؟ */
export const dragging = () => !!g;
