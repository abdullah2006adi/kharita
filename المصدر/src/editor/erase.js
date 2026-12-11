// الممحاة: فرشاة دائرية تمسح من الطرق والجدران الجزء الذي تمرّ عليه فقط (طرفه أو وسطه، فينقسم الطريق طريقين)،
// وما سواها (مبنى، مساحة، جسم، علامة) يُمسح كله بالنقر عليه. المسح يظهر أثناء السحب، ويُثبَّت مرّة واحدة عند الإفلات (Ctrl+Z يعيده)
import * as THREE from 'three';
import { ed } from './core.js';
import { pick, surfaceHit, placeBox } from './view.js';
import { remove, commit, deselect } from './actions.js';
import { revert } from './history.js';
import { newId, r2 } from '../kit/index.js';

const BRUSH_PX = 24;                 // نصف قطر الفرشاة على الشاشة (بالبكسل): التقريب يدقّق المسح والتبعيد يوسّعه

/** يدمج المدى المتداخلة [[a,b]…] */
function merge(L) {
  const s = L.filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]), out = [];
  for (const [a, b] of s) { const l = out[out.length - 1]; if (l && a <= l[1] + 1e-6) l[1] = Math.max(l[1], b); else out.push([a, b]); }
  return out;
}

/** ما يبقى من [0,T] (أو من الدائرة إن كان مغلقاً) بعد مسح المدى er */
function keepOf(er, T, closed) {
  if (!closed) {
    const keep = []; let c = 0;
    for (const [a, b] of er) { if (a > c) keep.push([c, Math.min(a, T)]); c = Math.max(c, b); }
    if (c < T) keep.push([c, T]);
    return keep;
  }
  // الحلقة المغلقة: نردّ المدى إلى [0,T) ثم نأخذ المكمّل على الدائرة (القطعة التي تعبر الصفر تُضمّ قطعةً واحدة)
  const norm = [], L = [];
  for (const [a0, b0] of er) {
    const len = b0 - a0; if (len >= T) return [];
    const a = ((a0 % T) + T) % T, b = a + len;
    if (b <= T) norm.push([a, b]); else { norm.push([a, T]); norm.push([0, b - T]); }
  }
  const m = merge(norm); if (!m.length) return [[0, T]];
  for (let k = 0; k < m.length; k++) {
    const a = m[k][1], b = k + 1 < m.length ? m[k + 1][0] : m[0][0] + T;
    if (b > a) L.push([a, b]);
  }
  return L;
}

/** نقطة تحكّم من محور الطريق عند المسافة sv: [x, ارتفاع الطريق هناك, z] */
const ptAt = (sh, sv) => { const p = sh.pointAt(sv); return [r2(p.x), r2(Math.max(0, p.y)), r2(p.z)]; };

/** قطعة من الطريق بين a وb على محوره: نقاطها مأخوذة من منحناه نفسه، متقاربة حيث ينعطف أو يصعد ومتباعدة حيث يستقيم،
 * فيمرّ المنحنى الجديد على الأصلي نفسه (انحراف أقلّ من 15 سم تقريباً) */
function piece(road, sh, a, b) {
  const P = (sv) => sh.pointAt(sv), out = [a];
  const dev = (s0, s1) => {                                   // أبعد ما يبتعد المنحنى بين s0 وs1 عن الوتر الواصل بينهما (بالارتفاع أيضاً)
    const A = P(s0), B = P(s1), dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, L2 = dx * dx + dy * dy + dz * dz || 1e-9; let m = 0;
    for (let u = s0 + 1; u < s1; u += 1) {
      const Q = P(u), t = Math.max(0, Math.min(1, ((Q.x - A.x) * dx + (Q.y - A.y) * dy + (Q.z - A.z) * dz) / L2));
      m = Math.max(m, Math.hypot(Q.x - A.x - dx * t, Q.y - A.y - dy * t, Q.z - A.z - dz * t)); if (m > 0.15) return m;
    }
    return m;
  };
  let s0 = a;
  while (b - s0 > 2) {
    let best = Math.min(b, s0 + 3);
    for (let t = s0 + 4; t <= Math.min(b, s0 + 45) + 1e-6; t += 2) { if (dev(s0, Math.min(t, b)) > 0.15) break; best = Math.min(t, b); }
    if (b - best < 2) best = b;
    out.push(best); s0 = best;
  }
  if (out[out.length - 1] < b - 1e-6) out.push(b);
  const { _id, points, closed, ...rest } = road;
  return { ...rest, closed: false, points: out.map((v) => ptAt(sh, v)) };
}

/** أجزاء الطريق الباقية بعد مسح المدى iv (مسافات على محوره) */
export function cutRoad(road, sh, iv) {
  const keep = keepOf(merge(iv.map(([a, b]) => [a, b])), sh.total, !!(road.closed && sh.closed));
  const min = Math.max(2, (road.width || 10) * 0.25);
  return keep.filter(([a, b]) => b - a > min).map(([a, b]) => piece(road, sh, a, b));
}

/** أجزاء الجدار الباقية بعد مسح المدى iv (نسب من 0 إلى 1 على طوله) */
export function cutWall(w, iv) {
  const [ax, az] = w.from, [bx, bz] = w.to, L = Math.hypot(bx - ax, bz - az) || 1e-6;
  const keep = keepOf(merge(iv.map(([a, b]) => [Math.max(0, a), Math.min(1, b)])), 1, false).filter(([a, b]) => (b - a) * L > 0.3);
  const { _id, from, to, ...rest } = w, P = (t) => [r2(ax + (bx - ax) * t), r2(az + (bz - az) * t)];
  return keep.map(([a, b]) => ({ ...rest, from: P(a), to: P(b) }));
}

/** طول بكسل واحد بالمتر عند النقطة p */
function mPerPxAt(p) {
  const c = ed.camera, h = ed.canvas.clientHeight || innerHeight;
  return c.position.distanceTo(p) * 2 * Math.tan((c.fov * Math.PI) / 360) / h;
}

export const eraseTool = {
  id: 'erase', name: 'ممحاة', icon: 'eraser', st: null, ringObj: null,
  hint() { return 'اسحب فوق طريق أو جدار فيُمسح الجزء الذي تمرّ عليه فقط (طرفه أو وسطه) · وانقر أي شيء آخر لمسحه كله · قرّب الكاميرا لمسح أدقّ · Ctrl+Z يعيد ما مُسح'; },
  down(ev) {
    if (ed.sel) deselect();
    this.st = { roads: new Map(), walls: new Map(), gen: new Set(), last: null, changed: false, t: 0 };
    this.stamp(ev); this.ring(ev);
    return 'tool';
  },
  move(ev) { if (!this.st) return; this.ring(ev); this.stamp(ev); },
  up(ev) {
    const st = this.st; this.st = null; if (!st) return;
    if (st.roads.size || st.walls.size) { this.apply(st, true); if (st.changed) commit(); return; }
    if (ev.moved) return;
    const hit = pick(ev.ray); if (!hit) return;                     // لا طريق ولا جدار تحت الفرشاة: يُمسح الشيء المنقور كله
    remove(hit.e, hit.kind); commit(); placeBox(ed.hoverBox, null);
  },
  cancel() { const st = this.st; this.st = null; if (st && st.changed) { revert(); ed.world.refreshAllRoads(); } },
  hover(ev) {
    this.ring(ev);
    const hit = pick(ev.ray);
    placeBox(ed.hoverBox, hit && hit.kind !== 'roads' && hit.kind !== 'walls' && !hit.e.points ? ed.world.frame(hit.e) : null);
    ed.canvas.style.cursor = 'crosshair'; ed.invalidate();
  },
  exit() { placeBox(ed.hoverBox, null); if (this.ringObj) this.ringObj.visible = false; ed.canvas.style.cursor = ''; ed.invalidate(); },

  /** دائرة الفرشاة على السطح تحت المؤشّر */
  ring(ev) {
    const p = surfaceHit(ev.ray);
    if (!this.ringObj) {
      const g = new THREE.Group();
      const edge = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false }));
      const fill = new THREE.Mesh(new THREE.CircleGeometry(0.93, 64), new THREE.MeshBasicMaterial({ color: 0xff5a4f, transparent: true, opacity: 0.22, depthTest: false }));
      for (const m of [edge, fill]) { m.rotation.x = -Math.PI / 2; m.renderOrder = 60; g.add(m); }
      g.name = 'eraser-brush'; ed.helpers.add(g); this.ringObj = g;
    }
    const g = this.ringObj;
    if (!p) { g.visible = false; ed.invalidate(); return; }
    const R = BRUSH_PX * mPerPxAt(p);
    g.position.set(p.x, p.y + 0.05, p.z); g.scale.set(R, 1, R); g.visible = true; ed.invalidate();
  },

  /** يمسح تحت الفرشاة من موضعها السابق إلى الحالي (بلا ثغرات مهما أسرع السحب) */
  stamp(ev) {
    const st = this.st, p = surfaceHit(ev.ray); if (!p) return;
    const R = BRUSH_PX * mPerPxAt(p), pts = [];
    if (st.last) { const d = st.last.distanceTo(p), n = Math.max(1, Math.ceil(d / (R * 0.4))); for (let k = 1; k <= n; k++) pts.push(st.last.clone().lerp(p, k / n)); }
    else pts.push(p.clone());
    st.last = p.clone();
    for (const q of pts) {
      // الطرق: القطعة التي تمرّ عليها الفرشاة من عرض الطريق كله
      const cand = [];
      for (const r of ed.map.roads) if (!st.gen.has(r)) cand.push([r, ed.world.shapeOf(r)]);
      for (const en of st.roads.values()) cand.push([en.orig, en.sh]);
      for (const [r, sh] of cand) {
        if (!sh) continue;
        const loc = sh.locate(q.x, q.z, sh.hw + R); if (!loc) continue;
        if (Math.abs(loc.d) > sh.hw + R || Math.abs(loc.y + (sh.lift || 0) - q.y) > 2.5) continue;   // بعيد عنه، أو طريق فوقه أو تحته (جسر)
        let en = st.roads.get(r);
        if (!en) { en = { orig: r, sh, index: ed.map.roads.indexOf(r), iv: [], cur: [r] }; st.roads.set(r, en); }
        const half = Math.sqrt(Math.max(0, R * R - Math.max(0, Math.abs(loc.d) - sh.hw) ** 2));
        en.iv.push([loc.s - half, loc.s + half]); en.dirty = true;
      }
      // الجدران: الجزء من طولها الذي تغطّيه الفرشاة
      const wc = [];
      for (const w of ed.map.walls) if (!st.gen.has(w)) wc.push(w);
      for (const en of st.walls.values()) wc.push(en.orig);
      for (const w of wc) {
        const [ax, az] = w.from, [bx, bz] = w.to, dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; if (L2 < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((q.x - ax) * dx + (q.z - az) * dz) / L2)), cx = ax + dx * t, cz = az + dz * t;
        const d = Math.hypot(q.x - cx, q.z - cz) - (w.thick || 0.4) / 2; if (d > R) continue;
        const wy = (w.y || 0); if (q.y < wy - 1 || q.y > wy + (w.height || 3) + 1) continue;
        let en = st.walls.get(w);
        if (!en) { en = { orig: w, index: ed.map.walls.indexOf(w), iv: [], cur: [w] }; st.walls.set(w, en); }
        const L = Math.sqrt(L2), half = Math.sqrt(Math.max(0, R * R - Math.max(0, d) ** 2)) / L;
        en.iv.push([t - half, t + half]); en.dirty = true;
      }
    }
    const now = performance.now();
    if (now - st.t > 60) { st.t = now; this.apply(st, false); }
  },

  /** يطبّق المسح: كل طريق أو جدار مُسَّ يُستبدل بما بقي منه */
  apply(st, final) {
    let roads = false;
    for (const en of st.roads.values()) {
      if (!en.dirty) continue; en.dirty = false; roads = true;
      for (const p of en.cur) { const i = ed.map.roads.indexOf(p); if (i >= 0) ed.map.roads.splice(i, 1); ed.world.remove(p); st.gen.delete(p); }
      const parts = cutRoad(en.orig, en.sh, en.iv);
      for (const p of parts) { p._id = newId(); st.gen.add(p); }
      ed.map.roads.splice(Math.max(0, Math.min(en.index, ed.map.roads.length)), 0, ...parts);
      for (const p of parts) ed.world.refresh('roads', p, true);
      en.cur = parts; st.changed = true;
    }
    for (const en of st.walls.values()) {
      if (!en.dirty) continue; en.dirty = false;
      for (const p of en.cur) { const i = ed.map.walls.indexOf(p); if (i >= 0) ed.map.walls.splice(i, 1); ed.world.remove(p); st.gen.delete(p); }
      const parts = cutWall(en.orig, en.iv);
      for (const p of parts) { p._id = newId(); st.gen.add(p); }
      ed.map.walls.splice(Math.max(0, Math.min(en.index, ed.map.walls.length)), 0, ...parts);
      for (const p of parts) ed.world.refresh('walls', p);
      en.cur = parts; st.changed = true;
    }
    if (final && (roads || st.roads.size)) ed.world.refreshAllRoads();
    ed.invalidate();
  },
};
