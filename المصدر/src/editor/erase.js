// الممحاة: فرشاة دائرية تمسح فقط ما تلمسه مما بدأ عليه الضغط — من المساحة (والتلّ والماء) والطريق الجزءَ الذي تمرّ عليه بحجمها
// (زاوية أو حافّة أو بقعة صغيرة: يُحفظ ضرباتٍ في العنصر erase)، ومن الجدار ما تمرّ عليه من طوله، ومن الطريق كله بعرضه إن كانت الفرشاة بعرضه
// أو كان جسراً (فينقسم طريقين). والمبنى والجسم والعلامة والنفق يُمسح كله بالنقر عليه. المسح يظهر أثناء السحب، ويُثبَّت عند الإفلات (Ctrl+Z يعيده)
import * as THREE from 'three';
import { ed } from './core.js';
import { pick, surfaceHit, placeBox } from './view.js';
import { remove, commit, deselect } from './actions.js';
import { revert } from './history.js';
import { newId, r2, DEG, toLocal } from '../kit/index.js';
import { toast } from './dom.js';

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

/** هل مُسح العنصر كله تقريباً (فيُحذف)؟ */
function allErased(e, kind) {
  const W = ed.world; let n = 0, k = 0;
  if (kind === 'areas') {
    const rot = (e.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot), hw = e.size[0] / 2, hd = e.size[1] / 2, N = 14;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const lx = (-1 + (2 * i + 1) / N) * hw, lz = (-1 + (2 * j + 1) / N) * hd; if (e.shape === 'circle' && (lx * lx) / (hw * hw) + (lz * lz) / (hd * hd) > 1) continue;
      n++; if (W.erasedAt(e, e.pos[0] + lx * c + lz * s, e.pos[1] - lx * s + lz * c)) k++;
    }
  } else {
    const sh = W.shapeOf(e); if (!sh) return false;
    for (let i = 0; i < sh.N; i += 2) for (const o of [-0.7, 0, 0.7]) { n++; if (W.erasedAt(e, sh.x[i] + sh.nx[i] * sh.hw * o, sh.z[i] + sh.nz[i] * sh.hw * o)) k++; }
  }
  return n > 0 && k >= n * 0.985;
}

export const eraseTool = {
  id: 'erase', name: 'ممحاة', icon: 'eraser', st: null, ringObj: null,
  hint() { return 'اضغط على ما تريد المسح منه واسحب: يُمسح منه ما تلمسه الفرشاة فقط (زاوية مساحة، حافّة طريق، جزء من تلّ أو ماء…) · قرّب الكاميرا لمسح أدقّ · المبنى والجسم والنفق يُمسح كله بنقرة · Ctrl+Z يعيد ما مُسح'; },
  down(ev) {
    if (ed.sel) deselect();
    const hit = pick(ev.ray), st = this.st = { hit, mode: null, targets: [], roads: new Map(), walls: new Map(), gen: new Set(), last: null, changed: false, t: 0, r0: 0 };
    // ما بدأ عليه الضغط هو ما يُمسح منه طوال هذه السحبة (كممحاة الطبقة الواحدة): لا يتعدّاه إلى ما تحته
    if (hit && hit.kind === 'walls' && !hit.e.tunnel) st.mode = 'walls';
    else if (hit && hit.kind === 'roads') {
      const p = surfaceHit(ev.ray), sh = ed.world.shapeOf(hit.e), R = p ? BRUSH_PX * mPerPxAt(p) : 1, loc = p && sh ? sh.locate(p.x, p.z, sh.hw + R) : null;
      const raised = !!(loc && sh && loc.y - ed.world.terrainY(p.x, p.z) > 0.6);
      // الفرشاة بعرض الطريق تقريباً، أو طريقٌ مرتفع (جسر): يُقصّ الطريق بعرضه كله كما كان — وإلا يُمسح منه ما تلمسه فقط
      if (!sh || raised || sh.river || R >= sh.hw * 0.85) { st.mode = 'cut'; st.road = hit.e; } else { st.mode = 'mask'; st.targets = [{ e: hit.e, kind: 'roads' }]; }   // (والنهر مجرى محفور: يُقصّ بعرضه)
    } else if (hit && hit.kind === 'areas') {
      st.mode = 'mask'; const a = hit.e; st.host = a; st.targets = [{ e: a, kind: 'areas' }];
      if (a.parts) { for (const q of a.parts.areas || []) st.targets.push({ e: q, kind: 'areas' }); for (const q of a.parts.roads || []) st.targets.push({ e: q, kind: 'roads' }); }   // المدمجة كيانٌ واحد: يُمسح منها كلها
    }
    this.stamp(ev); this.ring(ev);
    return 'tool';
  },
  move(ev) { if (!this.st) return; this.ring(ev); this.stamp(ev); },
  up(ev) {
    const st = this.st; this.st = null; if (!st) return;
    if (st.mode === 'mask') {
      if (!st.changed) return;
      for (const t of st.targets) if (t.stroke && t.stroke.length === 3) t.stroke.push(t.stroke[1], t.stroke[2]);   // نقرة بلا سحب: بقعة بحجم الفرشاة
      // ما مُسح كله يُحذف؛ وغيره يُعاد بناؤه (التلّ ينخفض نحو ما مُسح منه)
      const host = st.host || st.targets[0].e, hk = st.host ? 'areas' : 'roads';
      ed.world.refresh(hk, host);
      if (allErased(host, hk) && !(host.parts && st.targets.slice(1).some((t) => !allErased(t.e, t.kind)))) { remove(host, hk); toast('مُسح كله فحُذف'); }
      commit(); ed.invalidate(); return;
    }
    if (st.roads.size || st.walls.size) { this.apply(st, true); if (st.changed) commit(); return; }
    if (ev.moved || st.mode) return;
    const hit = st.hit; if (!hit) return;                           // مبنى أو جسم أو علامة أو نفق: يُمسح كله بالنقر عليه
    remove(hit.e, hit.kind); commit(); placeBox(ed.hoverBox, null);
  },
  cancel() { const st = this.st; this.st = null; if (st && st.changed) { revert(); ed.world.refreshAllRoads(); } },
  hover(ev) {
    this.ring(ev);
    const hit = pick(ev.ray);
    placeBox(ed.hoverBox, hit && hit.kind !== 'roads' && hit.kind !== 'walls' && hit.kind !== 'areas' && !hit.e.points ? ed.world.boxOf(hit.e) : null);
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
    if (st.mode === 'mask') {                                        // يُضاف ما مرّت عليه الفرشاة إلى ضربات المسح في العنصر (وأجزائه المدمجة)
      for (const t of st.targets) {
        const E = t.e.erase || (t.e.erase = []);
        if (!t.stroke || Math.abs(R - t.stroke[0]) > t.stroke[0] * 0.3) { t.stroke = [r2(R)]; E.push(t.stroke); t.fresh = t.fresh === undefined; }
        for (const q of pts) {
          const c = t.kind === 'areas' ? toLocal(t.e, q.x, q.z) : [q.x, q.z], n = t.stroke.length;
          if (n >= 3 && Math.hypot(c[0] - t.stroke[n - 2], c[1] - t.stroke[n - 1]) < R * 0.2) continue;
          t.stroke.push(r2(c[0]), r2(c[1]));
        }
      }
      st.changed = true;
      const first = st.targets.some((t) => t.fresh); for (const t of st.targets) t.fresh = false;
      if (first) ed.world.refresh(st.host ? 'areas' : 'roads', st.host || st.targets[0].e, true);     // أول مسح من هذا العنصر: تُبنى خامته بقناع المسح
      else for (const t of st.targets) ed.world.updateErase(t.e, t.kind);
      ed.invalidate(); return;
    }
    if (st.mode !== 'cut' && st.mode !== 'walls') return;
    for (const q of pts) {
      // الطرق: القطعة التي تمرّ عليها الفرشاة من عرض الطريق كله
      const cand = [];
      if (st.mode === 'cut') { if (st.roads.size) for (const en of st.roads.values()) cand.push([en.orig, en.sh]); else if (ed.map.roads.includes(st.road)) cand.push([st.road, ed.world.shapeOf(st.road)]); }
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
      if (st.mode === 'walls') for (const w of ed.map.walls) if (!st.gen.has(w) && !w.tunnel) wc.push(w);
      if (st.mode === 'walls') for (const en of st.walls.values()) wc.push(en.orig);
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
