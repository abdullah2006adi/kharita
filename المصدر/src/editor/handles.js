// مقابض التعديل: أزرار دائرية كبيرة فوق العالم تُسحب بالماوس أو الإصبع
import * as THREE from 'three';
import { ed, snap, snapAngle } from './core.js';
import { rig, planeHit, verticalHit, toScreen, placeBox } from './view.js';
import { mkEvent } from './input.js';
import { touch, commit, poseOf, setPose, shift, rotateFrom, groupBounds, boundsOf, touchGroup, turnParts, layerHidden, selPts } from './actions.js';
import { icon, el, tip, toast } from './dom.js';
import { DEG, clamp, r2, MARKERS, ROAD_TYPES, wallFrame, setY, pathCurve, hillH, hillMax, tunnelPoints, sweepPoint } from '../kit/index.js';
import { tunnelSnap, mergeTunnels, absHeights, rebase, tunnelBase, mouthSnap } from './tunnels.js';

let layer, list = [], active = null, stale = false;
const pad = () => clamp(rig.dist * 0.035, 0.7, 16);
const l2w = (f, lx, lz) => [f.x + lx * Math.cos(f.rot) + lz * Math.sin(f.rot), f.z - lx * Math.sin(f.rot) + lz * Math.cos(f.rot)];
const w2l = (f, x, z) => { const dx = x - f.x, dz = z - f.z, s = Math.sin(f.rot), c = Math.cos(f.rot); return [dx * c - dz * s, dx * s + dz * c]; };
const norm = (d) => { d = ((d % 360) + 360) % 360; return d > 180 ? d - 360 : d; };
function H(kind, pos, o = {}) { const h = { kind, pos, ...o }; list.push(h); return h; }

function mount(h) {
  h.ro = !!(ed.sel && ed.sel._lock && !ed.group.length);
  const n = h.el = el('div', { class: 'hd hd-' + h.kind + (h.sel ? ' on' : '') + (h.ro ? ' ro' : ''), title: h.title || '', html: h.icon ? icon(h.icon) : (h.text || ''), 'data-n': h.num });
  n.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return; e.preventDefault(); e.stopPropagation();
    if (h.ro && h.kind !== 'pt') { toast('هذه الطبقة مقفلة: افتح قفلها من نافذة الطبقات لتعدّلها'); return; }   // المقفلة: النقطة تُحدَّد فقط، وغيرها لا يُسحب
    try { n.setPointerCapture(e.pointerId); } catch (er) { /* */ }
    ed.touch = e.pointerType === 'touch';
    const st = { sx: e.clientX, sy: e.clientY, moved: false }; active = { h, st };
    n.classList.add('drag'); if (h.start) h.start(mkEvent(e, st));
  });
  n.addEventListener('pointermove', (e) => {
    if (!active || active.h !== h) return;
    const ev = mkEvent(e, active.st); if (ev.moved && h.drag && !h.ro) { h.drag(ev); place(); if (h.tip) tip(h.tip(), ev); }
  });
  const up = (e) => {
    if (!active || active.h !== h) return;
    const ev = mkEvent(e, active.st); active = null; n.classList.remove('drag'); tip();
    if (!ev.moved && h.click && !h.ro) h.click(ev);
    if (h.end && !h.ro) h.end(ev);
    if (ev.moved && ed.sel && ed.selKind === 'areas') touch();     // أثناء السحب بُنيت المساحة وحدها: الآن الطرق المجاورة أيضاً
    commit(); rebuild(); ed.emit('select');
  };
  n.addEventListener('pointerup', up); n.addEventListener('pointercancel', up);
  layer.append(n);
}

// ---------------- إطار المحدَّد المتعدّد: صندوق أصفر حول كل عنصر، وحدود صفراء للطرق والمسارات ----------------
const GMAT = new THREE.LineBasicMaterial({ color: 0xffd23f, depthTest: false, transparent: true, opacity: 0.95 });
const GBOX = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
let gviz = null, gStale = true;
function roadOutline(sh, line) {
  const N = sh.N, cl = sh.closed, A = [], B = [];
  for (let i = 0; i < N; i++) {
    const a = cl ? (i - 1 + N) % N : Math.max(0, i - 1), b = cl ? (i + 1) % N : Math.min(N - 1, i + 1);
    let tx = sh.x[b] - sh.x[a], tz = sh.z[b] - sh.z[a]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const y = sh.y[i] + (sh.lift || 0) + 0.08;
    A.push(sh.x[i] - tz * sh.hw, y, sh.z[i] + tx * sh.hw); B.push(sh.x[i] + tz * sh.hw, y, sh.z[i] - tx * sh.hw);
  }
  if (cl) { line(A, true); line(B, true); return; }
  for (let i = N - 1; i >= 0; i--) A.push(B[3 * i], B[3 * i + 1], B[3 * i + 2]);
  line(A, true);
}
function groupViz() {
  gStale = false;
  if (gviz) { ed.helpers.remove(gviz); gviz.traverse((o) => { if (o.geometry && o.geometry !== GBOX) o.geometry.dispose(); }); gviz = null; }
  // المحدَّد المتعدّد: يُحدّ كل عنصر بالأصفر. (المساحة المدمجة كيانٌ واحد: إطارٌ واحد يحيط بها وبكل ما دُمج فيها، لا إطار لكل جزء)
  const items = ed.group;
  if (!items.length || ed.playing) return;
  const g = gviz = new THREE.Group();
  const line = (arr, loop) => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); const l = new (loop ? THREE.LineLoop : THREE.Line)(geo, GMAT); l.renderOrder = 50; g.add(l); };
  for (const { e, kind } of items) {
    if (kind === 'roads') { const sh = ed.world.shapeOf(e); if (sh) roadOutline(sh, line); continue; }
    if (e.points) { line(e.points.flat(), !!e.loop && e.points.length > 2); continue; }
    const f = ed.world.boxOf(e); if (!f) continue;
    const b = new THREE.LineSegments(GBOX, GMAT); b.renderOrder = 50; b.position.set(f.x, f.y, f.z); b.rotation.y = f.rot;
    b.scale.set(Math.max(f.w, 0.05), Math.max(f.h, 0.05), Math.max(f.d, 0.05)); g.add(b);
  }
  ed.helpers.add(g);
}

function place() {
  if (stale && !active) { rebuild(); return; }
  if (gStale) groupViz();
  const e = ed.sel;
  // (والممحاة المقيَّدة بطريق: مقابضه مخفيّة، فيُحاط بإطارٍ ليُعرف أنه هو الذي يُمسح منه)
  placeBox(ed.selBox, e && !ed.playing && !e.points && ed.selKind !== 'roads' ? ed.world.boxOf(e) : e && !ed.playing && ed.tool === 'erase' && ed.selKind === 'roads' ? roadFrame(e) : null);
  const W = innerWidth, Hh = innerHeight;
  for (const h of list) {
    const p = h.pos(), s = toScreen(p[0], p[1], p[2]), ox = h.off ? h.off[0] : 0, oy = h.off ? h.off[1] : 0;
    const x = s.x + ox, y = s.y + oy;
    if (s.behind || x < -40 || y < -40 || x > W + 40 || y > Hh + 40) { h.el.style.display = 'none'; continue; }
    h.el.style.display = ''; h.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`; h._sx = x; h._sy = y;
  }
  // قاعدة: مقبض «إضافة نقطة» لا يقع فوق نقطةٍ ولا فوق مقبض إضافةٍ آخر على الشاشة (نقطتان متقاربتان، أو منظرٌ من فوق) — يُخفى، فالنقطة تُمسك هي لا هو
  // (وضلعٌ قصير على الشاشة: بلا مقبض له ولا «+» — أركانه تكفي)
  for (const h of list) if (h.edge && (h.kind === 'side' || !(active && active.h === h))) { const [a, b] = h.edge.map((p) => toScreen(p[0], ed.world.terrainY(p[0], p[2]), p[2])); if (a.behind || b.behind) continue; if (Math.hypot(a.x - b.x, a.y - b.y) < 110) h.el.style.display = 'none'; else if (h.kind === 'side' && h.el.firstElementChild) h.el.firstElementChild.style.transform = `rotate(${(Math.atan2(b.y - a.y, b.x - a.x) / DEG + 90).toFixed(0)}deg)`; }   // (وسهماه إلى جهتَي حركته)
  const shown = list.filter((h) => h.el.style.display !== 'none'), pts = shown.filter((h) => h.kind === 'pt'), adds = [];
  for (const h of shown) {
    if (h.kind !== 'add' || (active && active.h === h)) continue;
    const near = (o) => Math.hypot(o._sx - h._sx, o._sy - h._sy) < 24;
    if (pts.some(near) || adds.some(near)) h.el.style.display = 'none'; else adds.push(h);
  }
}

const SPIN_TITLE = 'اسحب لتدويره بانسياب — ومع Shift يدور بخطوات 15°';
/** زاوية التدوير من السحب: بانسياب (عُشر درجة)، أو بخطوات 15° مع Shift */
const smoothDeg = (d, ev) => (ev.shift ? Math.round(d / 15) * 15 : Math.round(d * 10) / 10);
function rotHandle(getFrame, getDeg, setDeg, center, smooth = false) {
  let a0 = 0, r0 = 0, c = null, y = 0;
  const ctr = () => { if (center) return center(); const f = getFrame(); return [f.x, f.z]; };
  H('rot', () => { const f = getFrame(), R = Math.hypot(f.w, f.d) / 2 + pad(), q = ctr(); return [q[0] + Math.sin(f.rot + Math.PI / 4) * R, f.y, q[1] + Math.cos(f.rot + Math.PI / 4) * R]; }, {
    icon: 'arrows-clockwise', off: [-26, 12], title: smooth ? SPIN_TITLE : 'تدوير',
    start(ev) { const f = getFrame(); c = ctr(); y = f.y; const p = planeHit(ev.ray, y); a0 = p ? Math.atan2(p.x - c[0], p.z - c[1]) : 0; r0 = getDeg(); },
    drag(ev) {
      const p = planeHit(ev.ray, y); if (!p) return; const d = r0 + (Math.atan2(p.x - c[0], p.z - c[1]) - a0) / DEG;
      setDeg(norm(smooth ? smoothDeg(d, ev) : snapAngle(d))); touch(ed.sel, ed.selKind, true);
    },
    tip: () => r2(getDeg()) + '°',
  });
}
/** تدوير طريق أو عدّة عناصر معاً حول مركزها بانسياب: المقبض يدور مع المؤشّر، والعناصر تدور من حالتها الأصلية */
function spinHandle(items, box, apply) {
  let base = null, c = [0, 0], R = 0, a0 = 0, th = 0, phi = 0;
  const away = () => Math.atan2(-Math.sin(rig.yaw) - Math.cos(rig.yaw), Math.sin(rig.yaw) - Math.cos(rig.yaw));   // أعلى يسار الشاشة: بعيداً عن الألواح
  const ctr = () => { const b = box(); return b ? [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2] : [0, 0]; };
  const rad = () => { const b = box(); return (b ? Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2 : 5) + pad(); };
  H('rot', () => { const q = base ? c : ctr(), r = base ? R : rad(), a = (base ? phi : away()) + th; return [q[0] + Math.sin(a) * r, 0, q[1] + Math.cos(a) * r]; }, {
    icon: 'arrows-clockwise', title: SPIN_TITLE,
    start(ev) { c = ctr(); R = rad(); th = 0; phi = away(); const p = planeHit(ev.ray, 0); a0 = p ? Math.atan2(p.x - c[0], p.z - c[1]) : 0; base = items().map(({ e, kind }) => ({ e, kind, o: poseOf(e) })); },
    drag(ev) {
      const p = planeHit(ev.ray, 0); if (!p || !base) return;
      th = smoothDeg(norm((Math.atan2(p.x - c[0], p.z - c[1]) - a0) / DEG), ev) * DEG;
      for (const b of base) rotateFrom(b.e, b.kind, b.o, c[0], c[1], th); apply(false);
    },
    end(ev) { if (ev.moved && base) apply(true); base = null; th = 0; },
    tip: () => r2(th / DEG) + '°',
  });
}
/** مقبض في وسط المحدَّد المتعدّد يحرّكه كله */
function groupMove() {
  let g0 = null, base = null;
  H('move', () => { const b = groupBounds(); return b ? [(b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2] : [0, 0, 0]; }, { icon: 'arrows-out-cardinal', title: 'اسحب لتحريك المحدَّد كله',
    start(ev) { g0 = planeHit(ev.ray, 0); base = ed.group.map(({ e, kind }) => ({ e, kind, o: poseOf(e) })); },
    drag(ev) { const q = planeHit(ev.ray, 0); if (!q || !g0) return; const dx = snap(q.x - g0.x), dz = snap(q.z - g0.z); for (const b of base) { setPose(b.e, b.o); shift(b.e, b.kind, dx, dz); } touchGroup(false); },
    end(ev) { if (ev.moved) touchGroup(true); base = null; } });
}
function groupHandles() {
  spinHandle(() => ed.group, () => groupBounds(), (final) => touchGroup(final));
  groupMove();
}
/** مقابض الجوانب الأربعة لتغيير العرض والعمق (المباني والمساحات) */
function sideHandles(getFrame, e, zi) {
  for (const [ax, sg] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
    let f0 = null, p0 = null, s0 = null;
    H('side', () => { const f = getFrame(), k = (ax ? f.d : f.w) / 2 + pad() * 0.35, q = l2w(f, ax ? 0 : sg * k, ax ? sg * k : 0); return [q[0], f.y + Math.min(f.h, 1), q[1]]; }, {
      icon: 'arrows-horizontal', title: 'اسحب لتغيير المقاس',
      start() { f0 = getFrame(); p0 = [e.pos[0], e.pos[e.pos.length - 1]]; s0 = e.size.slice(); },
      drag(ev) {
        const p = planeHit(ev.ray, f0.y); if (!p) return;
        const l = w2l(f0, p.x, p.z), half = (ax ? f0.d : f0.w) / 2, i = ax ? zi : 0;
        const nw = clamp(snap(sg * l[ax] + half, 0.5), 0.5, 1500), sh = sg * (nw - s0[i]) / 2;
        const q = l2w({ x: p0[0], z: p0[1], rot: f0.rot }, ax ? 0 : sh, ax ? sh : 0);
        e.size[i] = nw; e.pos[0] = r2(q[0]); e.pos[e.pos.length - 1] = r2(q[1]); touch(ed.sel, ed.selKind, true);
      },
      tip: () => r2(e.size[0]) + ' × ' + r2(e.size[zi]) + ' م',
    });
  }
}
function heightHandle(getTop, get, set, min = 0.3, o = {}) {
  let h0 = 0, v0 = null, c = null;
  H('top', getTop, { icon: 'arrows-vertical', off: [0, -30], title: o.title || 'اسحب للأعلى أو للأسفل لتغيير الارتفاع',
    start(ev) { c = getTop(); h0 = get(); v0 = verticalHit(ev.ray, c[0], c[2]); },
    drag(ev) { const v = verticalHit(ev.ray, c[0], c[2]); if (v === null || v0 === null) return; set(clamp(snap(h0 + v - v0, 0.5), min, o.max ? o.max() : 400)); touch(ed.sel, ed.selKind, true); },
    tip: o.tip || (() => 'الارتفاع ' + r2(get()) + ' م') });
}

function objectHandles(e) {
  const fr = () => ed.world.frame(e); if (!fr()) return;
  rotHandle(fr, () => e.rot || 0, (v) => { e.rot = v; }, () => { const f = fr(); return [f.ox, f.oz]; });
  let d0 = 1, s0 = 1, c = null;
  H('scale', () => { const f = fr(), q = l2w(f, f.w / 2, -f.d / 2); return [q[0], f.y + f.h, q[1]]; }, {
    icon: 'arrows-out', off: [26, -8], title: 'تكبير وتصغير',
    start(ev) { const f = fr(); c = toScreen(f.ox, f.y + f.h / 2, f.oz); d0 = Math.max(12, Math.hypot(ev.x - c.x, ev.y - c.y)); s0 = Array.isArray(e.scale) ? e.scale.slice() : (e.scale || 1); },
    drag(ev) {
      const k = clamp(Math.hypot(ev.x - c.x, ev.y - c.y) / d0, 0.05, 40);
      e.scale = Array.isArray(s0) ? s0.map((v) => Math.max(0.02, r2(v * k))) : Math.max(0.05, Math.round(s0 * k * 20) / 20);
      ed.defaults.scale[e.type] = e.scale; touch();
    },
    tip: () => { const f = fr(); return f ? r2(f.w) + ' × ' + r2(f.h) + ' × ' + r2(f.d) + ' م' : ''; } });
  let y0 = 0, v0 = null;
  H('lift', () => { const f = fr(); return [f.ox, f.y + f.h, f.oz]; }, { icon: 'arrow-fat-up', off: [0, -34], title: 'اسحب للأعلى لرفعه عن الأرض، أو للأسفل لغرسه فيها',
    start(ev) { const v = ed.world.viewOf(e); y0 = v.obj.position.y; v0 = verticalHit(ev.ray, e.pos[0], e.pos[e.pos.length - 1]); },
    drag(ev) {
      const x = e.pos[0], z = e.pos[e.pos.length - 1], v = verticalHit(ev.ray, x, z); if (v === null || v0 === null) return;
      const gy = ed.world.groundY(x, z), raw = y0 + v - v0, f = fr();
      // للأعلى: يرتفع الجسم · للأسفل (سحب واضح): يُغرس في الأرض بخطوات 5 سم، لجذور شجرة أو قاعدة مجسّم
      let y = Math.max(gy, snap(raw, 0.5));
      if (raw < gy - 0.15) y = Math.max(gy - (f ? f.h * 0.9 : 5), gy - Math.round((gy - 0.15 - raw) * 20) / 20);
      setY(e, (y >= gy && y - gy < 0.26) || Math.abs(y - gy) < 0.02 ? null : r2(y)); touch();
    },
    tip: () => { if (e.pos.length !== 3) return 'على السطح'; const gy = ed.world.groundY(e.pos[0], e.pos[2]); return e.pos[1] < gy - 0.001 ? 'مغروس ' + r2(gy - e.pos[1]) + ' م' : 'مرفوع ' + r2(e.pos[1] - gy) + ' م'; } });
}
function markerHandles(e) {
  const T = MARKERS[e.type] || { dir: true }; if (T.dir === false) return;
  const fr = () => { const v = ed.world.viewOf(e); return { x: v.obj.position.x, y: v.obj.position.y, z: v.obj.position.z, w: 3, d: 5, h: 3, rot: (e.dir || 0) * DEG }; };
  rotHandle(fr, () => e.dir || 0, (v) => { e.dir = v; });
}
function buildingHandles(e) {
  const fr = () => ed.world.frame(e);
  sideHandles(fr, e, 2);
  heightHandle(() => { const f = fr(); return [f.x, f.y + f.h, f.z]; }, () => e.size[1], (v) => { e.size[1] = v; ed.defaults.building.height = v; });
  rotHandle(fr, () => e.rot || 0, (v) => { e.rot = v; });
}
function areaHandles(e) {
  const fr = () => ed.world.frame(e);
  sideHandles(fr, e, 1);
  // رفع السهل تلّاً: مقبض في وسط المساحة يُسحب للأعلى (وللأسفل ليعود سهلاً). الماء لا يكون تلّاً فلا مقبض له
  if (!(e.type === 'water' && !e.road)) heightHandle(() => { const f = fr(); return [f.x, hillH(e), f.z]; }, () => hillH(e), (v) => { if (v) e.height = v; else delete e.height; }, -hillMax(e), {
    title: 'اسحب للأعلى لترفع الأرض فتصير تلّاً، وللأسفل لتخفضها فتصير وادياً — بلا حدّ', max: () => hillMax(e),
    tip: () => { const h = hillH(e); return h > 0 ? 'ارتفاع التلّ ' + r2(h) + ' م' : h < 0 ? 'عمق الوادي ' + r2(-h) + ' م' : 'سهل مسطّح — اسحب للأعلى لتلّ، وللأسفل لوادٍ'; } });
  rotHandle(fr, () => e.rot || 0, (v) => { turnParts(e, v - (e.rot || 0)); e.rot = v; }, null, true);
}
/** أقرب طرف جدار آخر (للالتصاق عند رسم الغرف) */
export function wallSnap(x, z, skip) {
  const lim = Math.max(0.9, rig.dist * 0.93 / Math.max(300, innerHeight) * 14); let best = null, bd = lim * lim;
  for (const w of ed.map.walls) { if (w === skip || w.tunnel) continue; for (const p of [w.from, w.to]) { const d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < bd) { bd = d; best = p; } } }
  return best ? [best[0], best[1]] : null;
}
/**
 * مقابض النفق: نقاط مساره (تُسحب فينعطف ويطول؛ وفوهتاه تلتقطان نفقاً آخر فتلتحمان به أو تلتصقان بجنبه)، و«+» تضيف نقطة أو تطيله،
 * وسهمٌ يرفعه كله أو يُنزله في الأرض — وللنقطة المحدَّدة يرفعها وحدها فيميل النفق صعوداً أو نزولاً — ودائرة تديره يميناً ويساراً
 */
function tunnelHandles(w) {
  if (!w.points) w.points = tunnelPoints(w).map((p) => p.slice());
  const P = w.points, base = () => tunnelBase(w), done = (ev) => { if (ev.moved) touch(w, 'walls'); };
  const total = () => { const T = ed.world.tunList.find((q) => q.e === w); return T ? T.p.total : 0; }, lenTip = () => 'طول النفق ' + r2(total()) + ' م';
  const SP = selPts();
  P.forEach((p, i) => {
    const isEnd = i === 0 || i === P.length - 1; let abs = null, sn = null, pk = null;
    H('pt', () => [p[0], base() + p[1] + w.height * 0.5, p[2]], { index: i, num: i + 1, sel: SP.includes(i), title: (isEnd ? 'فوهة النفق: اسحبها ليطول أو ينعطف — وقرّبها من نفق آخر لتلتحم به أو تلتصق بجنبه · مع Shift زوايا مضبوطة' : 'نقطة من مسار النفق: اسحبها لينعطف') + ' · مع Ctrl تُضاف إلى النقاط المحدَّدة (فتُرفع وتُسحب كلها معاً)',
      start(ev) { pk = pickPoint(i, ev, P); abs = absHeights(w); sn = null; },
      drag(ev) {
        if (pk && pk.toggle) return;
        const q = planeHit(ev.ray, base() + p[1]); if (!q) return;
        if (pk && pk.group) {                                    // النقاط المحدَّدة كلها تتحرّك معاً: المسافات بينها كما هي
          const o = pk.group.find((g) => g[0] === i), dx = snap(q.x, 0.5) - o[1], dz = snap(q.z, 0.5) - o[2];
          for (const [k, x0, z0] of pk.group) { P[k][0] = r2(x0 + dx); P[k][2] = r2(z0 + dz); }
          rebase(w, abs); touch(w, 'walls', true); return;
        }
        let x = snap(q.x, 0.5), z = snap(q.z, 0.5); sn = isEnd ? tunnelSnap(q.x, q.z, w) : null;
        if (sn) { x = sn.p[0]; z = sn.p[1]; }
        else if (ev.shift && P.length > 1) { const o = P[i === 0 ? 1 : i - 1], dx = q.x - o[0], dz = q.z - o[2], L = Math.max(4, snap(Math.hypot(dx, dz), 0.5)), an = Math.round(Math.atan2(dz, dx) / (15 * DEG)) * 15 * DEG; x = r2(o[0] + Math.cos(an) * L); z = r2(o[2] + Math.sin(an) * L); }
        const nb = [P[i - 1], P[i + 1]].filter(Boolean); if (nb.some((o) => Math.hypot(x - o[0], z - o[2]) < 3)) return;
        p[0] = x; p[2] = z; rebase(w, abs); if (sn) p[1] = r2(sn.y - tunnelBase(w));
        touch(w, 'walls', true);
      },
      end(ev) {
        settlePoint(i, ev, pk);
        if (!ev.moved || (pk && pk.group)) { if (ev.moved) touch(w, 'walls'); return; }
        if (sn && sn.type === 'end' && isEnd && ed.map.walls.includes(sn.e)) { mergeTunnels(w, i !== 0, sn.e, sn.atStart); ed.selPoint = -1; ed.selPts = []; toast('التحمت الفوهتان فصارا نفقاً واحداً'); }
        touch(w, 'walls');
      },
      tip: () => lenTip() + (sn ? (sn.type === 'end' ? ' · يلتحم بفوهة النفق' : ' · يلتصق بجنب النفق') : '') });
  });
  const sp = P[ed.selPoint]; let y0 = 0, v0 = null, c = null;
  if (sp) {                                                            // النقطة المحدَّدة (أو النقاط): ترتفع وحدها فيميل النفق
    let L = [], ys = [];
    H('lift', () => [sp[0], base() + sp[1] + w.height, sp[2]], { icon: 'arrow-fat-up', off: [0, -40], title: SP.length > 1 ? 'اسحب للأعلى أو للأسفل لترفع النقاط المحدَّدة كلها أو تُنزلها بالقدر نفسه' : 'اسحب للأعلى أو للأسفل لترفع هذه النقطة وحدها أو تُنزلها: يميل النفق صعوداً أو نزولاً',
      start(ev) { L = selPts(); ys = L.map((k) => P[k][1]); y0 = sp[1]; v0 = verticalHit(ev.ray, sp[0], sp[2]); },
      drag(ev) {
        const v = verticalHit(ev.ray, sp[0], sp[2]); if (v === null || v0 === null) return;
        if (L.length > 1) { const d = snap(v - v0, ev.shift ? 0.1 : 0.5); L.forEach((k, j) => { P[k][1] = clamp(r2(ys[j] + d), -2000, 2000); }); }
        else sp[1] = clamp(snap(y0 + v - v0, ev.shift ? 0.1 : 0.5), -2000, 2000);
        touch(w, 'walls', true);
      },
      end: done, tip: () => (L.length > 1 ? L.length + ' نقاط · ' : '') + (sp[1] > 0 ? 'النقطة مرفوعة ' + r2(sp[1]) + ' م' : sp[1] < 0 ? 'النقطة منزَلة ' + r2(-sp[1]) + ' م' : 'النقطة على مستوى النفق') });
  } else {
    const mid = () => { const T = ed.world.tunList.find((q) => q.e === w); return T ? sweepPoint(T.p, T.p.total / 2, 0, 0) : [P[0][0], 0, P[0][2]]; };
    H('lift', () => { const m = mid(); return [m[0], base() + m[1] + w.height, m[2]]; }, { icon: 'arrow-fat-up', off: [0, -34], title: 'اسحب للأسفل لتُنزل النفق كله في الأرض، وللأعلى لترفعه — بلا حدّ (ولرفع طرفٍ واحد: حدّد نقطته أولاً)',
      start(ev) { const m = mid(); c = [m[0], m[2]]; y0 = w.y || 0; v0 = verticalHit(ev.ray, c[0], c[1]); },
      drag(ev) { const v = verticalHit(ev.ray, c[0], c[1]); if (v === null || v0 === null) return; const y = clamp(snap(y0 + v - v0, ev.shift ? 0.1 : 0.5), -2000, 2000); if (y) w.y = y; else delete w.y; touch(ed.sel, ed.selKind, true); },
      end: done, tip: () => { const y = w.y || 0; return y < 0 ? 'منزَل في الأرض ' + r2(-y) + ' م' : y > 0 ? 'مرفوع ' + r2(y) + ' م' : 'على الأرض'; } });
  }
  // «+» بين كل نقطتين: نقطة جديدة على المسار
  const T = ed.world.tunList.find((q) => q.e === w);
  if (T) {
    const p = T.p, near = (pt) => { let b = 0, bd = Infinity; for (let k = 0; k < p.n; k++) { const d = (p.X[k] - pt[0]) ** 2 + (p.Z[k] - pt[2]) ** 2; if (d < bd) { bd = d; b = k; } } return p.S[b]; };
    const CS = P.map(near);
    for (let k = 0; k < P.length - 1; k++) {
      const m = sweepPoint(p, (CS[k] + CS[k + 1]) / 2, 0, 0); let np = null, abs = null;
      H('add', () => (np ? [np[0], base() + np[1] + w.height * 0.5, np[2]] : [m[0], base() + m[1] + w.height * 0.5, m[2]]), { text: '+', title: 'أضف نقطة هنا لينعطف النفق عندها',
        start() { abs = absHeights(w); np = [r2(m[0]), r2(m[1]), r2(m[2])]; abs.splice(k + 1, 0, base() + m[1]); P.splice(k + 1, 0, np); ed.selPoint = k + 1; ed.selPts = [k + 1]; touch(w, 'walls', true); },
        drag(ev) { const q = planeHit(ev.ray, base() + np[1]); if (!q) return; np[0] = snap(q.x, 0.5); np[2] = snap(q.z, 0.5); touch(w, 'walls', true); },
        end() { touch(w, 'walls'); }, tip: lenTip });
    }
    for (const atStart of [true, false]) {                              // إطالة النفق من فوهته
      const vi = atStart ? 0 : p.n - 1, sgm = p.seg[atStart ? 0 : p.seg.length - 1], sg = atStart ? -1 : 1, e0 = atStart ? P[0] : P[P.length - 1]; let np = null, abs = null;
      const out = () => { const k = Math.max(w.thick * 0.5 + 3, pad() * 2.2); return [p.X[vi] + sgm.ux * sg * k, p.Z[vi] + sgm.uz * sg * k]; };
      H('add', () => { if (np) return [np[0], base() + np[1] + w.height * 0.5, np[2]]; const o = out(); return [o[0], base() + e0[1] + w.height * 0.5, o[1]]; }, { text: '+', title: 'أطِل النفق من هذه الفوهة',
        start() { abs = absHeights(w); const o = out(); np = [r2(o[0]), e0[1], r2(o[1])]; if (atStart) { P.unshift(np); abs.unshift(abs[0]); ed.selPoint = 0; } else { P.push(np); abs.push(abs[abs.length - 1]); ed.selPoint = P.length - 1; } ed.selPts = [ed.selPoint]; rebase(w, abs); touch(w, 'walls', true); },
        drag(ev) { const q = planeHit(ev.ray, base() + np[1]); if (!q) return; const sn = tunnelSnap(q.x, q.z, w); np[0] = sn ? sn.p[0] : snap(q.x, 0.5); np[2] = sn ? sn.p[1] : snap(q.z, 0.5); rebase(w, abs); touch(w, 'walls', true); },
        end() { touch(w, 'walls'); }, tip: lenTip });
    }
  }
  moveAll(w, 'walls');
  spinHandle(() => [{ e: w, kind: 'walls' }], () => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const q of P) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]); } return { x0, z0, x1, z1 }; }, (final) => touch(w, 'walls', !final));
}
function wallHandles(w) {
  if (w.tunnel) return tunnelHandles(w);
  const gy = (p) => (w.level ? ed.world.footY('walls', w) : ed.world.terrainY(p[0], p[1])) + (w.y || 0);      // الجدار يقف على الأرض: مقابضه عندها
  for (const key of ['from', 'to']) {
    H('pt', () => [w[key][0], gy(w[key]) + 0.3, w[key][1]], { title: 'طرف الجدار: اسحبه',
      drag(ev) { const q = ev.ground || planeHit(ev.ray, w.y || 0); if (!q) return; const s = wallSnap(q.x, q.z, w) || [snap(q.x, 0.5), snap(q.z, 0.5)]; w[key] = s; touch(); },
      tip: () => 'الطول ' + r2(wallFrame(w).len) + ' م' });
  }
  heightHandle(() => { const f = wallFrame(w), q = [f.cx, f.cz]; return [f.cx, gy(q) + w.height, f.cz]; }, () => w.height, (v) => { w.height = v; ed.defaults.wall.height = v; });
}
/** بطاقة قياس الطريق أثناء السحب: طوله الكلي وعرضه */
export function roadTip(r) {
  const sh = ed.world.shapeOf(r); let len = sh ? sh.total : 0;
  if (!sh) for (let i = 1; i < r.points.length; i++) len += Math.hypot(r.points[i][0] - r.points[i - 1][0], r.points[i][2] - r.points[i - 1][2]);
  return 'الطول ' + (len >= 20 ? Math.round(len) : r2(len)) + ' م · العرض ' + r2(r.width) + ' م';
}
function markPoint(i) { ed.selPoint = i; ed.selPts = [i]; showPts(); }
function showPts() { const S = selPts(); for (const h of list) if (h.kind === 'pt') h.el.classList.toggle('on', S.includes(h.index)); }
/**
 * الضغط على نقطة طريق أو نفق: وحده يحدّدها وحدها — ومع Ctrl يضيفها إلى النقاط المحدَّدة أو يزيلها منها (فتُعدَّل كلها معاً).
 * والضغط على نقطةٍ من المحدَّدة (بلا Ctrl) يُبقيها كلها محدَّدة ليُسحب الكل؛ وإن لم يُسحب صارت هي وحدها المحدَّدة (في end)
 * يعيد: { toggle: ضغطٌ مع Ctrl (لا سحب)، group: مواضع النقاط المحدَّدة قبل السحب [رقم، x، z] إن كانت أكثر من واحدة }
 */
function pickPoint(i, ev, P) {
  let S = selPts();
  if (ev && ev.ctrl) {
    const k = S.indexOf(i);
    if (k >= 0) { if (S.length > 1) S.splice(k, 1); } else S.push(i);
    ed.selPts = S; ed.selPoint = S.includes(i) ? i : S[S.length - 1]; showPts(); return { toggle: true, group: null };
  }
  if (!S.includes(i)) { ed.selPts = S = [i]; }
  ed.selPoint = i; showPts();
  return { toggle: false, group: S.length > 1 ? S.map((k) => [k, P[k][0], P[k][2]]) : null };
}
/** بعد الضغط على نقطةٍ من المحدَّدة بلا سحب ولا Ctrl: تصير هي وحدها المحدَّدة */
function settlePoint(i, ev, pk) { if (pk && !pk.toggle && !ev.moved && !ev.ctrl && selPts().length > 1) { ed.selPts = [i]; ed.selPoint = i; } }

function roadHandles(r) {
  const lift = (ROAD_TYPES[r.type] || ROAD_TYPES.asphalt).lift, done = (ev) => { if (ev.moved) touch(r, 'roads'); };
  const gy = (p) => ed.world.terrainY(p[0], p[2]);          // الشارع مطبوع على الأرض: ارتفاع نقطته فوق سطحها
  const SP = selPts();
  r.points.forEach((p, i) => {
    const isEnd = !r.closed && (i === 0 || i === r.points.length - 1); let ms = null, pk = null;
    H('pt', () => [p[0], p[1] + gy(p) + lift, p[2]], { index: i, num: i + 1, sel: SP.includes(i), title: (isEnd ? 'طرف الطريق: اسحبه ليتغيّر مساره — وقرّبه من فوهة نفق ليلتصق بها فيصير وشارعُ النفق طريقاً واحداً' : 'نقطة تحكّم: اسحبها ليتغيّر مسار الطريق') + ' · مع Ctrl تُضاف إلى النقاط المحدَّدة (فتُرفع وتُسحب كلها معاً)',
      start(ev) { pk = pickPoint(i, ev, r.points); ms = null; },
      drag(ev) {
        if (pk && pk.toggle) return;
        const q = planeHit(ev.ray, p[1] + gy(p)); if (!q) return;
        if (pk && pk.group) {                                    // النقاط المحدَّدة كلها تتحرّك معاً: المسافات بينها كما هي
          const o = pk.group.find((g) => g[0] === i), dx = snap(q.x) - o[1], dz = snap(q.z) - o[2];
          for (const [k, x0, z0] of pk.group) { r.points[k][0] = r2(x0 + dx); r.points[k][2] = r2(z0 + dz); }
          touch(r, 'roads', true); return;
        }
        p[0] = snap(q.x); p[2] = snap(q.z);
        ms = isEnd ? mouthSnap(q.x, q.z) : null; if (ms) { p[0] = ms.p[0]; p[2] = ms.p[1]; p[1] = ms.h; }
        touch(r, 'roads', true);
      },
      end(ev) { settlePoint(i, ev, pk); done(ev); if (ev.moved && ms) toast('التصق الطريق بفوهة النفق: صار هو وشارعُ النفق طريقاً واحداً (بخطوطه وعرضه)'); },
      tip: () => roadTip(r) + (pk && pk.group ? ' · ' + pk.group.length + ' نقاط تتحرّك معاً' : '') + (ms ? ' · يلتصق بفوهة النفق' : '') });
  });
  const sp = r.points[ed.selPoint];
  if (sp) {
    let y0 = null, v0 = null, L = [];
    H('lift', () => [sp[0], sp[1] + gy(sp) + lift, sp[2]], { icon: 'arrow-fat-up', off: [0, -46], title: SP.length > 1 ? 'اسحب للأعلى أو للأسفل لترفع النقاط المحدَّدة كلها أو تُنزلها بالقدر نفسه' : 'اسحب للأعلى ليرتفع الطريق',
      start(ev) { L = selPts(); y0 = L.map((k) => r.points[k][1]); v0 = verticalHit(ev.ray, sp[0], sp[2]); },
      drag(ev) {
        const v = verticalHit(ev.ray, sp[0], sp[2]); if (v === null || v0 === null) return;
        if (L.length > 1) { const d = snap(v - v0, 0.5); L.forEach((k, j) => { r.points[k][1] = clamp(r2(y0[j] + d), 0, 80); }); }
        else sp[1] = clamp(snap(y0[0] + v - v0, 0.5), 0, 80);
        touch(r, 'roads', true);
      }, end: done,
      tip: () => (L.length > 1 ? L.length + ' نقاط · ' : '') + 'الارتفاع ' + r2(sp[1]) + ' م' });
  }
  const sh = ed.world.shapeOf(r);
  if (sh) for (let k = 0; k < sh.nodeS.length - 1; k++) {
    const mid = sh.pointAt((sh.nodeS[k] + sh.nodeS[k + 1]) / 2); let np = null;
    H('add', () => (np ? [np[0], np[1] + lift, np[2]] : [mid.x, mid.y + lift, mid.z]), { text: '+', title: 'أضف نقطة تحكّم هنا',
      start() { np = [r2(mid.x), Math.round(mid.y * 2) / 2, r2(mid.z)]; r.points.splice(k + 1, 0, np); ed.selPoint = k + 1; ed.selPts = [k + 1]; touch(r, 'roads', true); },
      drag(ev) { const q = planeHit(ev.ray, np[1]); if (!q) return; np[0] = snap(q.x); np[2] = snap(q.z); touch(r, 'roads', true); },
      end() { touch(r, 'roads'); }, tip: () => roadTip(r) });
  }
  if (sh && !r.closed) for (const atStart of [true, false]) { // إطالة الطريق من طرفه
    const q = sh.pointAt(atStart ? 0 : sh.total), sg = atStart ? -1 : 1; let np = null;
    H('add', () => { if (np) return [np[0], np[1] + lift, np[2]]; const k = Math.max(r.width * 0.5 + 3, pad() * 2.2); return [q.x + q.tx * sg * k, q.y + lift, q.z + q.tz * sg * k]; }, { text: '+', title: 'أطِل الطريق من هنا',
      start() { const k = Math.max(r.width * 0.5 + 3, pad() * 2.2); np = [r2(q.x + q.tx * sg * k), q.y < 0.05 ? 0 : Math.round(q.y * 2) / 2, r2(q.z + q.tz * sg * k)]; if (atStart) { r.points.unshift(np); ed.selPoint = 0; } else { r.points.push(np); ed.selPoint = r.points.length - 1; } ed.selPts = [ed.selPoint]; touch(r, 'roads', true); },
      drag(ev) { const g = planeHit(ev.ray, np[1]); if (!g) return; np[0] = snap(g.x); np[2] = snap(g.z); touch(r, 'roads', true); },
      end() { touch(r, 'roads'); }, tip: () => roadTip(r) });
  }
  // تعريض الطريق بالسحب: مقبضان على جانبيه (عند النقطة المحدَّدة، وإلا في منتصفه) — يتّسع أو يضيق من الجهتين معاً
  if (sh) {
    const at = () => { const S2 = ed.world.shapeOf(r) || sh, s = ed.selPoint >= 0 && S2.nodeS && S2.nodeS.length ? S2.nodeS[Math.min(ed.selPoint, S2.nodeS.length - 1)] : S2.total / 2; return S2.pointAt(s); };
    for (const sg of [1, -1]) {
      let q0 = null;
      H('side', () => { const q = at(), k = r.width / 2 + 1.4; return [q.x + q.tz * sg * k, q.y + lift, q.z - q.tx * sg * k]; }, { icon: 'arrows-horizontal', title: 'اسحب لتعرّض الطريق أو تضيّقه (من الجهتين معاً)',
        start() { q0 = at(); },
        drag(ev) { const g = planeHit(ev.ray, q0.y); if (!g) return; const d = Math.abs((g.x - q0.x) * q0.tz - (g.z - q0.z) * q0.tx); r.width = clamp(Math.round((d - 1.4) * 2 * 2) / 2, 2, 60); ed.defaults.road.width = r.width; touch(r, 'roads', true); },
        end: done, tip: () => 'عرض الطريق ' + r2(r.width) + ' م' });
    }
  }
  moveAll(r, 'roads');
  spinHandle(() => [{ e: r, kind: 'roads' }], () => { const sh = ed.world.shapeOf(r); return sh && sh.box; }, (final) => touch(r, 'roads', !final));
}
function moveAll(e, kind) {
  let g0 = null, base = null;
  const cen = () => { let x = 0, z = 0; for (const p of e.points) { x += p[0]; z += p[2]; } return [x / e.points.length, 0, z / e.points.length]; };
  H('move', cen, { icon: 'arrows-out-cardinal', title: 'حرّك الكل',
    start(ev) { g0 = planeHit(ev.ray, 0); base = e.points.map((p) => [p[0], p[2]]); },
    drag(ev) { const q = planeHit(ev.ray, 0); if (!q || !g0) return; const dx = snap(q.x - g0.x), dz = snap(q.z - g0.z); e.points.forEach((p, i) => { p[0] = base[i][0] + dx; p[2] = base[i][1] + dz; }); touch(e, kind, true); },
    end(ev) { if (ev.moved) touch(e, kind); } });
}
function pathHandles(m) {
  m.points.forEach((p, i) => {
    H('pt', () => p, { index: i, sel: i === ed.selPoint, title: 'نقطة المسار: اسحبها',
      start() { markPoint(i); },
      drag(ev) { const q = planeHit(ev.ray, p[1] + gy(p)); if (!q) return; p[0] = snap(q.x); p[2] = snap(q.z); touch(m, 'markers'); } });
  });
  const sp = m.points[ed.selPoint];
  if (sp) {
    let y0 = 0, v0 = null;
    H('lift', () => sp, { icon: 'arrow-fat-up', off: [0, -46], title: 'ارتفاع الطيران',
      start(ev) { y0 = sp[1]; v0 = verticalHit(ev.ray, sp[0], sp[2]); },
      drag(ev) { const v = verticalHit(ev.ray, sp[0], sp[2]); if (v === null || v0 === null) return; sp[1] = clamp(snap(y0 + v - v0, 1), 1, 300); touch(m, 'markers'); },
      tip: () => 'الارتفاع ' + r2(sp[1]) + ' م' });
  }
  const n = m.points.length, closed = !!m.loop && n > 2, cv = pathCurve(m.points, m.loop), segs = closed ? n : n - 1;
  for (let k = 0; k < segs; k++) {
    const mid = cv.getPoint((k + 0.5) / segs); let np = null;
    H('add', () => (np || [mid.x, mid.y, mid.z]), { text: '+', title: 'أضف نقطة هنا',
      start() { np = [r2(mid.x), Math.round(mid.y), r2(mid.z)]; m.points.splice(k + 1, 0, np); ed.selPoint = k + 1; ed.selPts = [k + 1]; touch(m, 'markers'); },
      drag(ev) { const q = planeHit(ev.ray, np[1]); if (!q) return; np[0] = snap(q.x); np[2] = snap(q.z); touch(m, 'markers'); } });
  }
  moveAll(m, 'markers');
}

/** حدود الخريطة: ركنٌ يُسحب، وضلعٌ يُسحب كله إلى الداخل أو الخارج، و«+» عند ربع الضلع يضيف ركناً */
function boundsHandles(m) {
  const P = m.points, SP = selPts(), at = (x, z) => [x, ed.world.terrainY(x, z) + 0.3, z], gy = (p) => ed.world.terrainY(p[0], p[2]), upd = () => touch(m, 'markers', true), n = P.length;
  const size = () => { const b = boundsOf(m, 'markers'); return 'حدود الخريطة ' + Math.round(b[2] - b[0]) + ' × ' + Math.round(b[3] - b[1]) + ' م'; };
  const put = (p, q) => { const s = wallSnap(q.x, q.z, null); p[0] = s ? s[0] : snap(q.x); p[2] = s ? s[1] : snap(q.z); };
  P.forEach((p, i) => {
    let pk = null, y = 0;
    H('pt', () => at(p[0], p[2]), { index: i, sel: SP.includes(i), title: 'ركن من حدود الخريطة: اسحبه (وقرّبه من طرف جدار ليلتصق به) · ومفتاح Delete يحذفه',
      start(ev) { pk = pickPoint(i, ev, P); y = gy(p); },
      drag(ev) {
        if (pk && pk.toggle) return; const q = planeHit(ev.ray, y); if (!q) return;
        if (pk && pk.group) { const o = pk.group.find((g) => g[0] === i), dx = snap(q.x) - o[1], dz = snap(q.z) - o[2]; for (const [k, x0, z0] of pk.group) { P[k][0] = r2(x0 + dx); P[k][2] = r2(z0 + dz); } } else put(p, q);
        upd();
      },
      end(ev) { settlePoint(i, ev, pk); if (ev.moved) touch(m, 'markers'); }, tip: size });
  });
  for (let k = 0; k < n; k++) {
    const a = P[k], b = P[(k + 1) % n], edge = [a, b]; let g0 = null, base = null, u = null, np = null, y = 0;
    H('side', () => at((a[0] + b[0]) / 2, (a[2] + b[2]) / 2), { icon: 'arrows-horizontal', edge, title: 'اسحب الضلع كله إلى الداخل أو إلى الخارج',
      start(ev) { const mid = at((a[0] + b[0]) / 2, (a[2] + b[2]) / 2), l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1; y = mid[1]; g0 = planeHit(ev.ray, y); u = [-(b[2] - a[2]) / l, (b[0] - a[0]) / l]; base = [a[0], a[2], b[0], b[2]]; },
      drag(ev) { const q = planeHit(ev.ray, y); if (!q || !g0) return; const d = snap((q.x - g0.x) * u[0] + (q.z - g0.z) * u[1]); a[0] = r2(base[0] + u[0] * d); a[2] = r2(base[1] + u[1] * d); b[0] = r2(base[2] + u[0] * d); b[2] = r2(base[3] + u[1] * d); upd(); },
      end(ev) { if (ev.moved) touch(m, 'markers'); }, tip: size });
    const q0 = [a[0] + (b[0] - a[0]) / 4, a[2] + (b[2] - a[2]) / 4];
    H('add', () => (np ? at(np[0], np[2]) : at(q0[0], q0[1])), { text: '+', edge, title: 'أضف ركناً هنا، ثم اسحبه',
      start() { np = [r2(q0[0]), 0, r2(q0[1])]; y = gy(np); P.splice(k + 1, 0, np); ed.selPoint = k + 1; ed.selPts = [k + 1]; upd(); },
      drag(ev) { const q = planeHit(ev.ray, y); if (!q) return; put(np, q); upd(); },
      end() { touch(m, 'markers'); }, tip: size });
  }
  moveAll(m, 'markers');
}

/** إطار يحيط بالطريق كله */
function roadFrame(r) {
  const sh = ed.world.shapeOf(r); if (!sh) return null;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < sh.N; i++) for (const o of [-1, 1]) {
    const x = sh.x[i] + sh.nx[i] * sh.hw * o, z = sh.z[i] + sh.nz[i] * sh.hw * o;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; if (sh.y[i] < y0) y0 = sh.y[i]; if (sh.y[i] > y1) y1 = sh.y[i];
  }
  return { x: (x0 + x1) / 2, y: y0, z: (z0 + z1) / 2, w: x1 - x0, h: y1 - y0 + 0.8, d: z1 - z0, rot: 0 };
}
function rebuild() {
  if (active) { stale = true; return; }
  stale = false;
  for (const h of list) h.el.remove(); list = [];
  const e = ed.sel, kind = ed.selKind;
  gStale = true;
  if (ed.group.length && !ed.playing) { groupHandles(); for (const h of list) mount(h); }
  else if (e && !ed.playing && ed.tool !== 'erase' && !layerHidden(e)) {   // المقفلة: مقابضها تظهر كغيرها، لكنها لا تُسحب (انظر mount)   // الممحاة المقيَّدة بالمحدَّد: بلا مقابض (تحجب الفرشاة وتلتقط الضغط)؛ والطبقة المقفلة أو المخفيّة لا تُحرَّك
    if (kind === 'roads') roadHandles(e); else if (kind === 'markers' && e.type === 'bounds') boundsHandles(e); else if (kind === 'markers' && e.points) pathHandles(e);
    else if (kind === 'buildings') buildingHandles(e); else if (kind === 'walls') wallHandles(e);
    else if (kind === 'areas') areaHandles(e); else if (kind === 'objects') objectHandles(e); else if (kind === 'markers') markerHandles(e);
    for (const h of list) mount(h);
  }
  place();
}

export function initHandles() {
  layer = document.getElementById('handles');
  ed.on('select', rebuild); ed.on('map', rebuild); ed.on('play', rebuild); ed.on('tool', rebuild);
  ed.on('touch', () => { stale = true; gStale = true; });
  ed.on('render', place);
}
export const handleActive = () => !!active;
