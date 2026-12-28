// الأدوات: أداة واحدة فعّالة في كل لحظة
import * as THREE from 'three';
import { ed, snap } from './core.js';
import { rig, pick, planeHit, surfaceHit, verticalHit, placeBox } from './view.js';
import { select, deselect, touch, add, remove, commit, inGroup, toggleSelect, poseOf, setPose, shift, touchGroup, countAr, picked, copyable, cloneEntity, setGroup } from './actions.js';
import { revert } from './history.js';
import { ROAD_TYPES, GROUNDS, MARKERS, getPrefab, prefabInfo, getModel, buildPrefab, buildModel, clamp, r2, disposeObject, DEG, tunnelPoints } from '../kit/index.js';
import { toast, tip } from './dom.js';

/** خصائص طريق جديد من الإعدادات الحالية (النموذج المختار) */
export function roadProps(D) {
  const r = { type: D.type, width: D.width };
  if (D.type === 'asphalt') { if (D.lanes > 1) r.lanes = D.lanes; if (D.center && D.center !== 'dash') r.center = D.center; }
  if (D.ground) r.ground = D.ground;
  if (D.edge === 'soft' || D.edge === 'sharp') r.edge = D.edge;            // بلا قيمة: تلقائية
  return r;
}
import { wallSnap, roadTip } from './handles.js';
import { tunnelSnap, mergeTunnels, absHeights, rebase, syncMouths, tunnelBase, mouthSnap } from './tunnels.js';
import { eraseTool, erasable } from './erase.js';
import { boundsTool } from './bounds.js';

const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mPerPx = () => rig.dist * 0.93 / Math.max(300, innerHeight);
const hint = () => ed.emit('hint');
function perp(p, a, b) { // بُعد النقطة p عن الخط a→b
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 1e-6) return dist2(p, a);
  return Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / L;
}

// ---------------- التحديد والتحريك ----------------
/** يبدأ سحب عدّة عناصر (أو طريق أو مساحة وحدها) معاً: تتحرك كلها بالمقدار نفسه على الأرض */
function startItems(st, ev, L) {
  const p0 = st.p0 || planeHit(ev.ray, 0); if (!p0) return false;
  Object.assign(st, { mode: 'items', p0, dx: 0, dz: 0, items: L.slice(), base: L.map((g) => ({ e: g.e, kind: g.kind, o: poseOf(g.e) })) });
  return true;
}
const selectTool = {
  id: 'select', name: 'تحريك', icon: 'hand-pointing', st: null,
  hint() {
    if (ed.group.length) return 'المحدَّد: ' + countAr(ed.group.length) + ' · اسحب أحدها لتحريكها معاً، والدائرة البنفسجية لتدويرها · Ctrl مع النقر يضيف عنصراً أو يزيله، ومع السحب يأخذ نسخةً منها';
    return ed.sel ? 'اسحب العنصر لتحريكه، واسحب الدوائر حوله لتدويره أو تكبيره أو رفعه · Ctrl مع النقر يحدّد أكثر من عنصر، ومع السحب يأخذ نسخةً منه'
      : 'اسحب أي عنصر لتحريكه، ومع Ctrl تحدّد أكثر من عنصر (Ctrl+A للكل) · للتنقّل اسحب مكاناً فارغاً أو بالزر الأيمن · للإمالة والتدوير اضغط زر العجلة واسحب';
  },
  down(ev) {
    // Ctrl مضغوطاً من أداةٍ أخرى (via): نقرةٌ تختار كالمعتاد، وسحبُ المحدَّد يأخذ نسخةً منه كما في أداة التحريك
    const hit = pick(ev.ray, { locked: true }), cp = !!(ev.via && hit && (hit.e === ed.sel || inGroup(hit.e))); this.st = { hit, ctrl: ev.ctrl || cp, via: !!ev.via };
    if (!hit) return 'pan';
    if (this.st.ctrl) { this.st.p0 = planeHit(ev.ray, 0); return; }   // Ctrl: النقر يضيف العنصر أو يزيله، والسحب يأخذ نسخةً من المحدَّد
    const { e, kind } = hit;
    if (ed.group.length && inGroup(e)) { const mv = ed.group.filter((g) => !g.e._lock); if (!mv.length || !startItems(this.st, ev, mv)) return 'pan'; return; }   // المقفلة بينها تبقى مكانها   // سحب أحد المحدَّدات: تتحرك كلها معاً
    if (e.points && kind === 'markers') { select(e, kind, hit.index === undefined ? -1 : hit.index); return 'pan'; }
    select(e, kind);
    if (e._lock) return 'pan';   // المقفلة: تُحدَّد وتُرى خصائصها ولا تُحرَّك
    if (kind === 'roads' || kind === 'areas' || (kind === 'walls' && e.tunnel)) { if (!startItems(this.st, ev, [{ e, kind }])) return 'pan'; return; }   // الطريق والمساحة والنفق تتحرك بسحبها مباشرة
    const f = ed.world.frame(e), sticky = (kind === 'objects' || kind === 'markers') && e.pos.length === 2, y = f ? f.y : 0;
    const p0 = sticky ? surfaceHit(ev.ray) : planeHit(ev.ray, y); if (!p0) return 'pan';
    Object.assign(this.st, { mode: 'move', sticky, y, p0, orig: kind === 'walls' ? [e.from.slice(), e.to.slice()] : [e.pos[0], e.pos[e.pos.length - 1]] });
  },
  move(ev) {
    const st = this.st; if (!st || !ev.moved) return;
    if (st.ctrl && !st.mode) {                     // Ctrl مع السحب: نسخةٌ من المحدَّد كله تُسحب ويبقى الأصل مكانه (كمربعات النص في باوربوينت)
      if (!st.hit) return;
      if (st.hit.e !== ed.sel && !inGroup(st.hit.e)) toggleSelect(st.hit.e, st.hit.kind);   // ما ضُغط عليه وليس محدَّداً يُضاف إلى المحدَّد أولاً
      const src = copyable(picked()); if (!src.length) { st.mode = 'none'; return; }
      const L = src.map(({ e, kind }) => ({ e: cloneEntity(e, kind, 0, 0, true), kind }));
      if (L.some((g) => g.kind === 'roads' || g.kind === 'areas')) ed.world.refreshAllRoads();
      setGroup(L); st.copy = L.length;
      if (!startItems(st, ev, L)) { st.mode = 'none'; return; }
    }
    if (st.mode === 'items') {
      const p = planeHit(ev.ray, 0); if (!p) return;
      const dx = snap(p.x - st.p0.x), dz = snap(p.z - st.p0.z); if (dx === st.dx && dz === st.dz) return;
      st.dx = dx; st.dz = dz; for (const b of st.base) { setPose(b.e, b.o); shift(b.e, b.kind, dx, dz); }
      ed.canvas.style.cursor = 'grabbing'; touchGroup(false, st.items); return;
    }
    if (st.mode !== 'move') return;
    const e = ed.sel, kind = ed.selKind, p = st.sticky ? surfaceHit(ev.ray) : planeHit(ev.ray, st.y); if (!p || !e) return;
    const g = kind === 'objects' || kind === 'markers' ? ed.opts.grid : 0.5;
    if (kind === 'walls') {
      const dx = snap(p.x - st.p0.x, g), dz = snap(p.z - st.p0.z, g);
      e.from = [st.orig[0][0] + dx, st.orig[0][1] + dz]; e.to = [st.orig[1][0] + dx, st.orig[1][1] + dz];
    } else { e.pos[0] = snap(st.orig[0] + p.x - st.p0.x, g); e.pos[e.pos.length - 1] = snap(st.orig[1] + p.z - st.p0.z, g); }
    ed.canvas.style.cursor = 'grabbing'; touch(e, kind);
  },
  up(ev) {
    const st = this.st; this.st = null; if (!st) return;
    if (st.mode === 'items') {
      if (st.copy && !(st.dx || st.dz)) { revert(); hint(); return; }   // نسخةٌ لم تُبعَد عن أصلها: تُلغى
      if (ev.moved && (st.dx || st.dz)) { touchGroup(true, st.items); commit(); if (st.copy) toast('نسخة من ' + countAr(st.copy)); }
      else if (!ev.moved && !st.ctrl && ed.group.length && st.hit) select(st.hit.e, st.hit.kind);   // نقرة على أحد المحدَّدات: يُحدَّد وحده
      hint(); return;
    }
    if (st.mode === 'move') { if (ev.moved) commit(); return; }
    if (ev.moved) return;
    if (st.ctrl) { if (st.hit) { if (st.via) select(st.hit.e, st.hit.kind); else toggleSelect(st.hit.e, st.hit.kind); } hint(); return; }
    if (st.hit) select(st.hit.e, st.hit.kind, st.hit.index === undefined ? -1 : st.hit.index); else deselect(); hint();
  },
  cancel() { const st = this.st; this.st = null; if (st && st.mode) revert(); },
  hover(ev) {
    ed.lastGround = ev.ground;
    const hit = pick(ev.ray, { locked: true }), mine = hit && (hit.e === ed.sel || inGroup(hit.e));
    placeBox(ed.hoverBox, hit && !mine && hit.kind !== 'roads' && !hit.e.points ? ed.world.boxOf(hit.e) : null);
    ed.canvas.style.cursor = hit ? (ev.ctrl ? 'copy' : 'grab') : '';
    ed.invalidate();
  },
  exit() { placeBox(ed.hoverBox, null); ed.canvas.style.cursor = ''; },
};

// ---------------- الطريق ----------------
function nearRoadEnd(x, z) {
  for (const r of ed.map.roads) {
    if (r.closed) continue; const n = r.points.length, lim = Math.max(r.width * 0.6, 5, mPerPx() * 14);
    if (Math.hypot(r.points[n - 1][0] - x, r.points[n - 1][2] - z) < lim) return { road: r, atStart: false };
    if (Math.hypot(r.points[0][0] - x, r.points[0][2] - z) < lim) return { road: r, atStart: true };
  }
  return null;
}
/**
 * طرفا طريقٍ رُسم: إن وقع طرفٌ عند فوهة نفق التصق بها (ويصير وشارعُ النفق طريقاً واحداً)، وإن وقع على طريق آخر وصل إلى محوره وبارتفاعه.
 * first/last: أيّ الطرفين يُفحص. يعيد true إن التصق طرفٌ بفوهة نفق
 */
function joinEnds(r, first, last) {
  let mouth = false, road = false;
  for (const [use, i] of [[first, 0], [last, r.points.length - 1]]) {
    if (!use) continue; const p = r.points[i], m = mouthSnap(p[0], p[2]);
    if (m) { p[0] = m.p[0]; p[2] = m.p[1]; p[1] = m.h; mouth = true; continue; }
    const on = roadOn(p[0], p[2], r); if (on) { p[0] = on.p[0]; p[2] = on.p[1]; p[1] = on.y; road = true; }
  }
  if (mouth) toast('التصق الطريق بفوهة النفق: صار هو وشارعُ النفق طريقاً واحداً (بخطوطه وعرضه)');
  else if (road) toast('وصل الطريق إلى الطريق الآخر فصار تقاطعاً');
  return mouth;
}
/** أطراف الطرق القريبة من (x, z): { road, atStart, p, y (ارتفاعه فوق الأرض), out (اتجاه الخروج من الطرف) } */
function roadEndsNear(x, z) {
  const out = [];
  for (const r of ed.map.roads) {
    if (r.closed || r.points.length < 2 || r._lock) continue; const P = r.points, n = P.length, lim = Math.max(r.width * 0.6, 5, mPerPx() * 14);
    for (const [atStart, a, b] of [[true, P[0], P[1]], [false, P[n - 1], P[n - 2]]]) {
      if (Math.hypot(a[0] - x, a[2] - z) >= lim) continue;
      const ox = a[0] - b[0], oz = a[2] - b[2], l = Math.hypot(ox, oz) || 1;
      out.push({ road: r, atStart, p: [a[0], a[2]], y: a[1], out: [ox / l, oz / l] });
    }
  }
  return out;
}
/** الطريق الذي تقع (x, z) على سطحه (الأعلى ترتيباً): نقطة محوره هناك وارتفاعه فوق الأرض — منه يتفرّع طريق جديد أو إليه يصل. skip: الطريق نفسه */
function roadOn(x, z, skip, extra = 0) {
  let best = null;
  for (const r of ed.map.roads) {
    if (r === skip || r.merge || r._lock || r._hide) continue; const sh = ed.world.shapeOf(r); if (!sh || sh.river) continue;
    const loc = sh.locate(x, z, sh.hw + extra); if (!loc || Math.abs(loc.d) > sh.hw + extra) continue;
    const rk = ed.world.rankOf(r); if (best && rk <= best.rk) continue;
    best = { road: r, rk, p: [r2(loc.cx), r2(loc.cz)], y: Math.max(0, Math.round((loc.y - ed.world.terrainY(loc.cx, loc.cz)) * 2) / 2) };
  }
  return best;
}
const roadTool = {
  id: 'road', name: 'طريق', icon: 'road-horizon', st: null, click: null, dot: null,
  hint() {
    if (this.branch && !this.click) return 'وضع «فرع»: اضغط على أي شارع — من وسطه أو من طرفه (تظهر نقطة برتقالية حيث يبدأ الفرع) — واسحب إلى حيث تريد الطريق الفرعي';
    if (this.click) return 'اضغط لإضافة نقطة أخرى · اضغط مرتين أو زر «تم» لإنهاء الطريق';
    if (ed.selKind === 'roads') return ed.selPoint >= 0 ? 'اسحب النقطة جانباً لينعطف الطريق، واسحب السهم الأخضر للأعلى ليرتفع' : 'اضغط نقطة بيضاء لتحديدها · «+» تضيف نقطة · أو اسحب على الأرض لرسم طريق آخر';
    return 'اسحب على الأرض لترسم طريقاً يتبع الأرض · مع Shift يستقيم ولا يتبع ميلها (جسر فوق المنخفض) · أو اضغط نقطةً نقطة';
  },
  // وضع «فرع» (من خيارات الأداة): الضغط على أي شارع — من وسطه أو من طرفه — والسحب يُخرج منه طريقاً جديداً يبدأ على محوره وبارتفاعه (لا يطيله)
  branch: false,
  branchAt(ev) {
    const h = surfaceHit(ev.ray) || ev.ground; if (!h) return null;
    const f = roadOn(h.x, h.z, null, Math.max(2, mPerPx() * 10)); if (!f) return null;
    const E = roadEndsNear(f.p[0], f.p[1]).find((q) => q.road === f.road && Math.hypot(q.p[0] - f.p[0], q.p[1] - f.p[1]) < Math.max(3, mPerPx() * 10));
    return E ? { road: f.road, p: E.p.slice(), y: E.y } : f;                     // قرب الطرف: من الطرف نفسه
  },
  down(ev) {
    if (this.branch && !this.click) {
      const f = this.branchAt(ev);
      if (!f) { toast('وضع «فرع»: اضغط على شارعٍ موجود (من وسطه أو طرفه) واسحب منه'); return 'pan'; }
      this.st = { g0: f.p.slice(), ext: null, bfrom: f }; return;
    }
    const g = ev.ground; if (!g) return 'pan'; this.st = { g0: [g.x, g.z], ext: null };
  },
  move(ev) {
    const st = this.st; if (!st || !ev.moved) return; const g = ev.ground; if (!g) return;
    const cur = [g.x, g.z], mpp = mPerPx();
    if (!st.drawing) {
      if (dist2(st.g0, cur) < Math.max(2.5, mpp * 14)) return;        // اتجاه السحب يُعرف بعد أن يبتعد قليلاً
      this.finishClick(); st.drawing = true; st.pending = [];
      // من طرف طريق: إن مضى السحب على امتداده (±25°) طال الطريق نفسه، وإلا تفرّع منه طريقٌ جديد. ومن وسط طريق: يتفرّع منه طريق جديد يبدأ على محوره وبارتفاعه.
      // فمن نقطةٍ واحدة تتفرّع طرقٌ إلى جهات كثيرة
      if (st.bfrom) st.from = st.bfrom;
      else if (!this.click) {
        const dx = cur[0] - st.g0[0], dz = cur[1] - st.g0[1], dl = Math.hypot(dx, dz) || 1, ends = roadEndsNear(st.g0[0], st.g0[1]); let bc = 0.9;
        for (const E of ends) { const c = (E.out[0] * dx + E.out[1] * dz) / dl; if (c > bc) { bc = c; st.ext = E; } }
        if (!st.ext) { const E = ends[0]; st.from = E ? { p: E.p, y: E.y } : roadOn(st.g0[0], st.g0[1]); }
      }
      if (st.ext) {
        const r = st.ext.road, p = st.ext.atStart ? r.points[0] : r.points[r.points.length - 1];
        st.road = r; st.base = r.points.map((q) => q.slice()); st.y = p[1]; st.committed = [[p[0], p[2]]];
      } else {
        const D = ed.defaults.road, f = st.from; if (f) st.g0 = f.p; st.committed = [st.g0]; st.y = f ? f.y : 0;
        st.road = add('roads', { ...roadProps(D), points: [[st.g0[0], st.y, st.g0[1]], [cur[0], st.y, cur[1]]] });
      }
      deselect();
    }
    // مع Shift: خطّ مستقيم من البداية إلى المؤشّر، مستوٍ لا يتبع ميل الأرض (يعبر المنخفض جسراً) — وبلا Shift يُرسم حرّاً ويُفرش على الأرض
    const straight = ev.shift && !st.ext;
    if (straight) { st.committed.length = 1; st.pending = []; if (!st.lv) { st.lv = true; st.y = Math.max(-1000, Math.round(ed.world.terrainY(st.g0[0], st.g0[1]) * 10) / 10); } st.road.level = true; }
    else if (st.lv) { st.lv = false; st.y = 0; delete st.road.level; }
    const last = st.pending.length ? st.pending[st.pending.length - 1] : st.committed[st.committed.length - 1];
    if (!straight && dist2(last, cur) >= Math.max(1.2, mpp * 3)) {
      st.pending.push(cur);
      const A = st.committed[st.committed.length - 1]; let k = -1, dm = 0;
      for (let i = 0; i < st.pending.length - 1; i++) { const d = perp(st.pending[i], A, cur); if (d > dm) { dm = d; k = i; } }
      if (dm > Math.max(1.8, mpp * 6) && dist2(A, st.pending[k]) >= 5) { st.committed.push(st.pending[k]); st.pending = st.pending.slice(k + 1); }
      else if (dist2(A, cur) > clamp(mpp * 70, 34, 140)) { st.committed.push(cur); st.pending = []; }
    }
    this.apply(st, cur);
    if (st.road) tip(roadTip(st.road), ev);
  },
  apply(st, cur) {
    const pts = st.committed.slice();
    if (cur && dist2(pts[pts.length - 1], cur) > 3) pts.push(cur);
    let P = pts.map((p) => [r2(p[0]), st.y, r2(p[1])]);
    const r = st.road;
    if (st.ext) { P = P.slice(1); r.points = st.ext.atStart ? [...P.reverse(), ...st.base.map((q) => q.slice())] : [...st.base.map((q) => q.slice()), ...P]; }
    else r.points = P;
    if (r.points.length >= 2) touch(r, 'roads', true);
  },
  up(ev) {
    const st = this.st; this.st = null; tip(); if (!st) return;
    if (!st.drawing) { if (st.bfrom) { toast('اسحب من الشارع إلى حيث تريد الطريق الفرعي'); return; } if (!ev.moved) this.clickAt(ev); return; }
    const r = st.road, g = ev.ground;
    if (g && st.committed.length >= 2 && dist2(st.committed[st.committed.length - 1], [g.x, g.z]) < Math.max(10, mPerPx() * 24)) st.committed.pop();
    this.apply(st, g ? [g.x, g.z] : null);
    if (ed.opts.snap) for (const p of r.points) { p[0] = Math.round(p[0] * 2) / 2; p[2] = Math.round(p[2] * 2) / 2; }
    let len = 0; for (let i = 1; i < r.points.length; i++) len += Math.hypot(r.points[i][0] - r.points[i - 1][0], r.points[i][2] - r.points[i - 1][2]);
    if (r.points.length < 2 || len < 6) { revert(); return; }
    const a = r.points[0], b = r.points[r.points.length - 1];
    if (r.points.length >= 4 && len > 50 && Math.hypot(a[0] - b[0], a[2] - b[2]) < Math.max(10, r.width, mPerPx() * 18)) { r.points.pop(); r.closed = true; toast('أُغلق الطريق فصار حلقة'); }
    else {
      const m = st.ext ? joinEnds(r, st.ext.atStart, !st.ext.atStart) : joinEnds(r, !st.from, true);
      // الفرع الجديد لا يبقى محدَّداً: مقبض طرفه على نقطة التفرّع كان يلتقط السحب التالي منها (لفرعٍ آخر إلى جهة أخرى)
      if (st.from && !m) { touch(r, 'roads'); deselect(); commit(); hint(); toast('تفرّع الطريق الجديد من الطريق — اسحب من النقطة نفسها مرةً أخرى لفرعٍ إلى جهة أخرى'); return; }
    }
    touch(r, 'roads'); select(r, 'roads'); commit(); hint();
  },
  // وضع «نقطة نقطة»
  clickAt(ev) {
    const g = ev.ground; if (!g) return;
    if (!this.click) {
      const hit = pick(ev.ray, { only: ['roads'], locked: true });
      if (hit) { select(hit.e, 'roads'); hint(); return; }
      this.click = { pts: [[snap(g.x), snap(g.z)]], road: null }; this.showDot(this.click.pts[0]); deselect(); hint(); return;
    }
    const c = this.click, p = [snap(g.x), snap(g.z)], last = c.pts[c.pts.length - 1];
    if (dist2(p, last) < Math.max(1.5, mPerPx() * 8)) { this.finishClick(); return; }
    if (c.pts.length >= 3 && dist2(p, c.pts[0]) < Math.max(6, mPerPx() * 14)) { c.closed = true; this.finishClick(); return; }
    c.pts.push(p); this.syncClick(null);
  },
  syncClick(cur) {
    const c = this.click; if (!c) return;
    const pts = c.pts.slice(); if (cur && dist2(cur, pts[pts.length - 1]) > 1) pts.push(cur);
    if (pts.length < 2) return;
    const P = pts.map((p) => [p[0], 0, p[1]]);
    if (!c.road) { const D = ed.defaults.road; c.road = add('roads', { ...roadProps(D), points: P }); this.showDot(null); }
    else { c.road.points = P; touch(c.road, 'roads', true); }
  },
  finishClick() {
    const c = this.click; tip(); if (!c) return; this.click = null; this.showDot(null);
    if (c.road) {
      if (c.pts.length < 2) remove(c.road, 'roads');
      else { c.road.points = c.pts.map((p) => [p[0], 0, p[1]]); c.road.closed = !!c.closed && c.pts.length >= 3; if (!c.road.closed) joinEnds(c.road, true, true); touch(c.road, 'roads'); select(c.road, 'roads'); }
      commit();
    }
    hint();
  },
  showDot(p, y = 0.2) {
    if (!p) { if (this.dot) this.dot.visible = false; ed.invalidate(); return; }
    if (!this.dot) { this.dot = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.3, 20), new THREE.MeshBasicMaterial({ color: 0xff6a13 })); ed.helpers.add(this.dot); }
    const s = clamp(rig.dist * 0.012, 0.6, 8); this.dot.scale.set(s, 1, s); this.dot.position.set(p[0], y, p[1]); this.dot.visible = true; ed.invalidate();
  },
  hover(ev) {
    ed.lastGround = ev.ground;
    if (this.branch && !this.click) { const f = this.branchAt(ev); this.showDot(f ? f.p : null, f ? ed.world.terrainY(f.p[0], f.p[1]) + f.y + 0.25 : 0); return; }
    if (this.click && ev.ground) { this.syncClick([snap(ev.ground.x), snap(ev.ground.z)]); if (this.click.road) tip(roadTip(this.click.road), ev); } },
  dbl() { this.finishClick(); },
  cancel() { this.st = null; revert(); },
  exit() { this.finishClick(); },
  key(e) { if (this.click && (e.key === 'Enter' || e.key === 'Escape')) { this.finishClick(); return true; } },
};

// ---------------- المبنى: اسحب القاعدة ثم ارفع ----------------
function baseDrag(kind, make, sizeIdx, lift) {
  return {
    st: null,
    down(ev) {
      if (this.st && this.st.phase === 'height') { this.finish(); return; }
      const g = ev.ground; if (!g) return 'pan';
      // القاعدة تُرسم محاذية لحواف الشاشة: يأخذ العنصر دوران الكاميرا الحالي
      const rot = ed.opts.snap ? Math.round(rig.yaw / (15 * DEG)) * 15 * DEG : rig.yaw;
      this.st = { phase: 'base', a: [snap(g.x, 0.5), snap(g.z, 0.5)], rot, e: null };
    },
    move(ev) {
      const st = this.st; if (!st || st.phase !== 'base' || !ev.moved) return; const g = ev.ground; if (!g) return;
      const dx = g.x - st.a[0], dz = g.z - st.a[1], c = Math.cos(st.rot), s = Math.sin(st.rot);
      const lx = snap(dx * c - dz * s, 0.5), lz = snap(dx * s + dz * c, 0.5), w = Math.abs(lx), d = Math.abs(lz);
      if (!st.e) { if (w < 0.5 && d < 0.5) return; st.e = add(kind, make(st.a, 1, 1)); deselect(); }
      let deg = Math.round(st.rot / DEG * 100) / 100; deg = ((deg % 360) + 360) % 360; if (deg > 180) deg -= 360;
      st.e.rot = deg; st.e.pos = [r2(st.a[0] + lx / 2 * c + lz / 2 * s), r2(st.a[1] - lx / 2 * s + lz / 2 * c)];
      st.e.size[0] = Math.max(0.5, w); st.e.size[sizeIdx] = Math.max(0.5, d);
      touch(st.e, kind); tip(r2(st.e.size[0]) + ' × ' + r2(st.e.size[sizeIdx]) + ' م', ev);
    },
    up(ev) {
      tip();
      const st = this.st; if (!st || st.phase !== 'base') return;
      if (!st.e) { // ضغطة بلا سحب: عنصر بالمقاس الافتراضي
        if (ev.moved) { this.st = null; return; }
        const hit = pick(ev.ray, { only: [kind], locked: true });
        if (hit) { select(hit.e, kind); this.st = null; return; }
        st.e = add(kind, make(st.a)); select(st.e, kind); commit(); this.st = null; hint(); return;
      }
      if (st.e.size[0] < 1 && st.e.size[sizeIdx] < 1) { revert(); this.st = null; return; }
      select(st.e, kind);
      if ((kind === 'buildings' || lift) && ev.type === 'mouse') { st.phase = 'height'; if (lift) { const f = ed.world.frame(st.e); st.v0 = f ? verticalHit(ev.ray, f.x, f.z) : null; st.h0 = 0; } hint(); } else { commit(); this.st = null; hint(); }
    },
    hover(ev) {
      ed.lastGround = ev.ground;
      const st = this.st; if (!st || st.phase !== 'height') return;
      const f = ed.world.frame(st.e); if (!f) { this.st = null; return; }   // حُذف المبنى (بتراجع مثلاً) أثناء رفعه
      const v = verticalHit(ev.ray, f.x, f.z); if (v === null) return;
      if (lift) { if (st.v0 === null || st.v0 === undefined) st.v0 = v; const h = lift(st.e, v - st.v0 + (st.h0 || 0)); touch(st.e, kind); tip(h > 0 ? 'تلّ ' + r2(h) + ' م' : h < 0 ? 'وادٍ ' + r2(-h) + ' م' : 'سهل — حرّك للأعلى أو للأسفل', ev); return; }
      st.e.size[1] = clamp(snap(v - f.y, 0.5), 0.5, 400); touch(st.e, kind); tip('الارتفاع ' + r2(st.e.size[1]) + ' م', ev);
    },
    finish() { tip(); const st = this.st; this.st = null; if (st && st.e) { if (kind === 'buildings' && !lift) ed.defaults.building.height = st.e.size[1]; if (lift && !st.e.height) { revert(); hint(); return; } commit(); ed.emit('select'); } hint(); },
    cancel() { this.st = null; revert(); },
    exit() { if (this.st) this.finish(); },
    key(e) { if (this.st && this.st.phase === 'height' && (e.key === 'Enter' || e.key === 'Escape')) { this.finish(); return true; } },
  };
}
const buildingTool = {
  id: 'building', name: 'مبنى', icon: 'buildings',
  ...baseDrag('buildings', (a, w, d) => { const D = ed.defaults.building; return { shape: D.shape, pos: [a[0], a[1]], size: [w || 12, D.shape === 'ramp' ? Math.min(D.height, 3) : D.height, d || 12], rot: 0, color: D.color, style: D.shape === 'ramp' ? 'plain' : D.style, roof: D.roof }; }, 2),
  hint() { return this.st && this.st.phase === 'height' ? 'حرّك الماوس للأعلى لتحديد الارتفاع، ثم اضغط للتثبيت' : 'اسحب على الأرض لتحديد قاعدة المبنى، ثم ارفعه للأعلى'; },
};
const areaTool = {
  id: 'area', name: 'مساحة', icon: 'park',
  ...baseDrag('areas', (a, w, d) => { const D = ed.defaults.area; return { type: D.type, ...(D.road ? { road: D.road } : {}), shape: D.shape, pos: [a[0], a[1]], size: [w || 20, d || 20], ...(D.height && D.type !== 'water' ? { height: D.height } : {}), ...(D.type === 'water' && !D.road ? { ...(D.depth > 0 ? { depth: D.depth } : {}), ...(D.waves ? { waves: true } : {}) } : {}), rot: 0 }; }, 1),
  hint() { return 'اسحب على الأرض لترسم مساحة: عشب أو ماء أو رمل… ولتصنع تلّاً: اسحب السهم ↕ الذي في وسطها للأعلى'; },
};

// ---------------- الجدار ----------------
const wallTool = {
  id: 'wall', name: 'جدار', icon: 'wall', st: null,
  hint() { return ed.selKind === 'walls' ? 'اسحب طرفَي الجدار لتغيير طوله، والسهم لتغيير ارتفاعه' : 'اسحب من نقطة إلى نقطة لتبني جداراً يسير على الأرض ويميل مع ميلها · مع Shift يبقى مستقيماً لا يتبعها · ابدأ من طرف جدار سابق لتكمل غرفة'; },
  down(ev) { const g = ev.ground; if (!g) return 'pan'; this.st = { a: wallSnap(g.x, g.z) || [snap(g.x, 0.5), snap(g.z, 0.5)], e: null }; },
  move(ev) {
    const st = this.st; if (!st || !ev.moved) return; const g = ev.ground; if (!g) return;
    let b = wallSnap(g.x, g.z, st.e);
    if (!b) {
      b = [snap(g.x, 0.5), snap(g.z, 0.5)];
      if (ed.opts.snap) { // زوايا مضبوطة كل 15 درجة
        const dx = g.x - st.a[0], dz = g.z - st.a[1], L = snap(Math.hypot(dx, dz), 0.5), an = Math.round(Math.atan2(dz, dx) / (15 * DEG)) * 15 * DEG;
        b = [r2(st.a[0] + Math.cos(an) * L), r2(st.a[1] + Math.sin(an) * L)];
      }
    }
    if (dist2(st.a, b) < 0.5) return;
    // الجدار يسير على الأرض ويميل مع ميلها؛ ومع Shift يبقى مستقيم القاعدة لا يتبعها
    if (!st.e) { const D = ed.defaults.wall; st.e = add('walls', { from: st.a.slice(), to: b, height: D.height, thick: D.thick, color: D.color, style: D.style, ...(ev.shift ? { level: true } : {}) }); deselect(); }
    else { st.e.to = b; if (ev.shift) st.e.level = true; else delete st.e.level; touch(st.e, 'walls'); }
    tip('الطول ' + r2(dist2(st.a, b)) + ' م' + (ev.shift ? ' · مستقيم لا يتبع ميل الأرض' : ''), ev);
  },
  up(ev) {
    tip();
    const st = this.st; this.st = null; if (!st) return;
    if (!st.e) { if (!ev.moved) { const hit = pick(ev.ray, { only: ['walls'], locked: true }); if (hit && !hit.e.tunnel) select(hit.e, 'walls'); else deselect(); } return; }
    deselect(); commit(); hint();
  },
  hover(ev) { ed.lastGround = ev.ground; },
  cancel() { this.st = null; revert(); },
};

// ---------------- النفق ----------------
// جسم مستقل لا علاقة له برسم الطريق: يُرسم حرّاً في أي اتجاه (ينعطف يميناً ويساراً كما يتحرك المؤشّر)، ومع Shift يمشي بخط مستقيم.
// إن بدأ الرسم من فوهة نفق سابق أكمله؛ وإن انتهى عند فوهة نفق آخر التحما نفقاً واحداً؛ وإن بدأ أو انتهى عند جنب نفق التصق به وانفتح له جداره.
// ثم يُمرَّر في تلّ أو يُنزل في الأرض وتبقى فوهتاه ظاهرتين
const tunnelTool = {
  id: 'tunnel', name: 'نفق', icon: 'subway', st: null,
  hint() { return ed.sel && ed.sel.tunnel ? 'اسحب نقاط النفق لتغيّر مساره، و«+» تضيف نقطة · السهم ↕ يرفعه أو يُنزله (وللنقطة المحدَّدة: يميل النفق صعوداً أو نزولاً) · الدائرة البنفسجية تديره' : 'اسحب لترسم نفقاً حرّاً في أي اتجاه · مع Shift يمشي بخط مستقيم · ابدأ من فوهة نفق لتكمله، أو مرّ بنفق آخر فتنفتح جدرانهما · اضغط نفقاً لتعديله'; },
  down(ev) { const g = ev.ground; if (!g) return 'pan'; const sn = tunnelSnap(g.x, g.z, null); this.st = { g0: sn ? sn.p.slice() : [snap(g.x, 0.5), snap(g.z, 0.5)], sn0: sn }; },
  move(ev) {
    const st = this.st; if (!st || !ev.moved) return; const g = ev.ground; if (!g) return;
    let cur = [g.x, g.z]; const mpp = mPerPx();
    if (!st.drawing) {
      if (dist2(st.g0, cur) < 4) return;
      st.drawing = true; st.pending = []; st.committed = [st.g0]; deselect();
      const D = ed.defaults.tunnel, sn = st.sn0;
      if (sn && sn.type === 'end') {                                  // من فوهة نفق سابق: يُكمَل النفق نفسه
        st.e = sn.e; st.atStart = sn.atStart; st.base = tunnelPoints(sn.e).map((p) => p.slice()); st.abs = absHeights(sn.e); st.ext = true;
        if (!sn.e.points) sn.e.points = st.base.map((p) => p.slice());
      } else st.e = add('walls', { tunnel: true, from: st.g0.slice(), to: cur.map(r2), points: [[st.g0[0], 0, st.g0[1]], [r2(cur[0]), 0, r2(cur[1])]], height: D.height, thick: D.thick, y: D.y || 0, floor: D.floor });
    }
    // مع Shift: خط مستقيم من البداية إلى المؤشّر (وبالالتصاق: زوايا مضبوطة كل 15°) — وبلا Shift يتبع المؤشّر حرّاً
    const straight = ev.shift;
    if (straight) {
      st.committed.length = 1; st.pending = [];
      if (ed.opts.snap) { const a = st.committed[0], dx = cur[0] - a[0], dz = cur[1] - a[1], L = snap(Math.hypot(dx, dz), 0.5), an = Math.round(Math.atan2(dz, dx) / (15 * DEG)) * 15 * DEG; cur = [a[0] + Math.cos(an) * L, a[1] + Math.sin(an) * L]; }
    } else {
      const last = st.pending.length ? st.pending[st.pending.length - 1] : st.committed[st.committed.length - 1];
      if (dist2(last, cur) >= Math.max(1.5, mpp * 3)) {
        st.pending.push(cur);
        const A = st.committed[st.committed.length - 1]; let k = -1, dm = 0;
        for (let i = 0; i < st.pending.length - 1; i++) { const d = perp(st.pending[i], A, cur); if (d > dm) { dm = d; k = i; } }
        if (dm > Math.max(2.2, mpp * 7) && dist2(A, st.pending[k]) >= 8) { st.committed.push(st.pending[k]); st.pending = st.pending.slice(k + 1); }
        else if (dist2(A, cur) > clamp(mpp * 80, 40, 160)) { st.committed.push(cur); st.pending = []; }
      }
    }
    const sn = tunnelSnap(cur[0], cur[1], st.e); st.sn1 = sn; if (sn) cur = sn.p.slice();        // طرفه يلتقط فوهة نفق آخر أو جنبه
    this.apply(st, cur);
    tip('طول النفق ' + r2(ed.world.tunList.find((T) => T.e === st.e)?.p.total || 0) + ' م' + (sn ? (sn.type === 'end' ? ' · يلتحم بفوهة النفق' : ' · يلتصق بجنب النفق') : ''), ev);
  },
  apply(st, cur) {
    const pts = st.committed.slice();
    if (cur) { if (st.sn1) while (pts.length > 1 && dist2(pts[pts.length - 1], cur) < 8) pts.pop(); if (dist2(pts[pts.length - 1], cur) > 2) pts.push(cur); }   // (طرفٌ التقط نفقاً: لا نقطة ملاصقة له تصنع انعطافة صغيرة)
    const e = st.e;
    if (st.ext) {
      const yE = st.atStart ? st.base[0][1] : st.base[st.base.length - 1][1], N = pts.slice(1).map((p) => [r2(p[0]), yE, r2(p[1])]);
      e.points = st.atStart ? [...N.reverse(), ...st.base.map((q) => q.slice())] : [...st.base.map((q) => q.slice()), ...N];
      rebase(e, st.atStart ? [...N.map(() => st.abs[0]), ...st.abs] : [...st.abs, ...N.map(() => st.abs[st.abs.length - 1])]);
    } else { if (pts.length < 2) return; e.points = pts.map((p) => [r2(p[0]), 0, r2(p[1])]); syncMouths(e); }
    touch(e, 'walls', true);
  },
  up(ev) {
    tip();
    const st = this.st; this.st = null; if (!st) return;
    if (!st.drawing) { if (!ev.moved) { const hit = pick(ev.ray, { only: ['walls'], locked: true }); if (hit && hit.e.tunnel) select(hit.e, 'walls'); else deselect(); } return; }
    let e = st.e; const P = e.points, n = P.length;
    let len = 0; for (let i = 1; i < n; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]);
    if (n < 2 || len < 4) { revert(); return; }
    // الارتفاع عند الالتحام: أرضيته تطابق أرضية النفق الذي التصق به (بدايةً ونهايةً)
    if (!st.ext) {
      const s0 = st.sn0, s1 = st.sn1; syncMouths(e);
      if (s0) { const y = r2(s0.y - ed.world.footY('walls', e)); if (y) e.y = y; else delete e.y; }
      if (s1) P[n - 1][1] = r2(s1.y - tunnelBase(e));
    }
    // انتهى عند فوهة نفق آخر: يلتحمان نفقاً واحداً
    const s1 = st.sn1;
    if (s1 && s1.type === 'end' && s1.e !== e && ed.map.walls.includes(s1.e)) { const endIsLast = !(st.ext && st.atStart); e = mergeTunnels(e, endIsLast, s1.e, s1.atStart); toast('التحمت الفوهتان فصارا نفقاً واحداً'); }
    touch(e, 'walls'); select(e, 'walls'); commit(); hint();
  },
  hover(ev) { ed.lastGround = ev.ground; },
  cancel() { this.st = null; revert(); },
};

// ---------------- الأجسام ----------------
function spacingOf(type, scale) {
  let w = 1, d = 1;
  if (type.startsWith('model:')) { const m = getModel(type.slice(6)); if (m) { w = m.box.max.x - m.box.min.x; d = m.box.max.z - m.box.min.z; } }
  else { const i = prefabInfo(type); if (i) { w = i.box.max.x - i.box.min.x; d = i.box.max.z - i.box.min.z; } }
  const s = Array.isArray(scale) ? Math.max(scale[0], scale[2]) : scale || 1;
  return Math.max(1.2, Math.max(w, d) * s * 1.12 + 0.3);
}
const objectTool = {
  id: 'object', name: 'أجسام', icon: 'tree-palm', st: null, ghost: null, ghostType: null,
  hint() { const t = ed.defaults.object.type, d = t.startsWith('model:') ? { name: t.slice(6) } : getPrefab(t); return `اختر جسماً من المكتبة ثم اضغط في العالم لوضع «${d ? d.name : ''}» · اسحب لتضع صفاً`; },
  make(x, z) {
    const type = ed.defaults.object.type, def = getPrefab(type), nat = def && def.group === 'nature';
    let scale = ed.defaults.scale[type] || 1;
    if (nat && !Array.isArray(scale)) scale = Math.round(scale * (0.88 + Math.random() * 0.28) * 20) / 20;
    return add('objects', { type, pos: [r2(x), r2(z)], rot: nat ? Math.round(Math.random() * 24) * 15 : (ed.defaults.rot || 0), scale });
  },
  clearGhost() { if (this.ghost) { disposeObject(this.ghost); this.ghost = null; this.ghostType = null; ed.invalidate(); } },
  hover(ev) {
    ed.lastGround = ev.ground;
    const type = ed.defaults.object.type, s = surfaceHit(ev.ray);
    if (!s) { if (this.ghost) this.ghost.visible = false; return; }
    if (this.ghostType !== type) {
      this.clearGhost();
      this.ghost = type.startsWith('model:') ? buildModel(type.slice(6)) : buildPrefab(type, {});
      if (!this.ghost) return; this.ghostType = type; ed.helpers.add(this.ghost);
      const sc = ed.defaults.scale[type] || 1; if (Array.isArray(sc)) this.ghost.scale.set(sc[0], sc[1], sc[2]); else this.ghost.scale.setScalar(sc);
    }
    const x = snap(s.x), z = snap(s.z);
    this.ghost.visible = true; this.ghost.position.set(x, ed.world.groundY(x, z), z); this.ghost.rotation.y = (ed.defaults.rot || 0) * DEG; ed.invalidate();
  },
  down(ev) {
    const s = surfaceHit(ev.ray); if (!s) return 'pan';
    if (this.ghost) this.ghost.visible = false;
    const o = this.make(snap(s.x), snap(s.z)); select(o, 'objects');
    this.st = { last: [o.pos[0], o.pos[1]], gap: Math.max(spacingOf(o.type, o.scale), mPerPx() * 26), n: 1 };
  },
  move(ev) {
    const st = this.st; if (!st || !ev.moved) return; const s = surfaceHit(ev.ray); if (!s) return;
    let guard = 0;
    while (dist2(st.last, [s.x, s.z]) >= st.gap && guard++ < 60) {
      const dx = s.x - st.last[0], dz = s.z - st.last[1], L = Math.hypot(dx, dz);
      st.last = [st.last[0] + dx / L * st.gap, st.last[1] + dz / L * st.gap];
      const o = this.make(st.last[0], st.last[1]); st.n++; select(o, 'objects');
    }
  },
  up() { if (this.st) { commit(); this.st = null; hint(); } },
  cancel() { this.st = null; revert(); },
  exit() { this.clearGhost(); },
};

// ---------------- علامات اللعب ----------------
const markerTool = {
  id: 'marker', name: 'علامات', icon: 'flag', st: null,
  hint() { const T = MARKERS[ed.defaults.marker.type]; return T.path ? 'اضغط في العالم لوضع مسار الطائرة، ثم اسحب نقاطه وارفعها' : `اضغط لوضع «${T.name}»${T.dir ? ' واسحب لتحديد الاتجاه' : ''}`; },
  down(ev) {
    const s = surfaceHit(ev.ray); if (!s) return 'pan';
    const hit = pick(ev.ray, { only: ['markers'], locked: true });
    if (hit) { select(hit.e, 'markers', hit.index === undefined ? -1 : hit.index); this.st = null; return 'pan'; }
    const type = ed.defaults.marker.type, T = MARKERS[type]; let e;
    if (T.path) {
      const rx = Math.cos(rig.yaw), rz = -Math.sin(rig.yaw), L = clamp(rig.dist * 0.3, 20, 160), h = T.height || 30;
      e = add('markers', { type, points: [[r2(s.x - rx * L), h, r2(s.z - rz * L)], [r2(s.x + rx * L), h, r2(s.z + rz * L)]], speed: 25 });
    } else {
      const dir = T.dir === false ? 0 : Math.round(Math.atan2(-Math.sin(rig.yaw), -Math.cos(rig.yaw)) / DEG / 15) * 15;
      e = add('markers', { type, pos: [snap(s.x), snap(s.z)], dir });
    }
    select(e, 'markers'); this.st = { e, T, x: s.x, z: s.z };
  },
  move(ev) {
    const st = this.st; if (!st || !ev.moved || st.T.path || st.T.dir === false) return;
    const p = planeHit(ev.ray, 0); if (!p || Math.hypot(p.x - st.x, p.z - st.z) < 1) return;
    st.e.dir = Math.round(Math.atan2(p.x - st.x, p.z - st.z) / DEG / (ed.opts.snap ? 15 : 1)) * (ed.opts.snap ? 15 : 1); touch(st.e, 'markers');
  },
  up() { if (this.st) { commit(); this.st = null; } },
  hover(ev) { ed.lastGround = ev.ground; },
  cancel() { this.st = null; revert(); },
};

// ---------------- التلوين والمسح ----------------
const paintTool = {
  id: 'paint', name: 'تلوين', icon: 'paint-bucket',
  hint() { return 'اختر لوناً ثم اضغط أي مبنى أو جدار أو جسم… أو اضغط الأرض لتلوينها'; },
  down() { return 'pan'; },
  up(ev) {
    if (ev.moved) return; const hit = pick(ev.ray), c = ed.defaults.paint;
    if (!hit) { ed.map.world.groundColor = c; ed.world.refreshEnv(); ed.invalidate(); commit(); return; }
    const { e, kind } = hit;
    if (kind === 'markers') { toast('العلامات لا تُلوَّن'); return; }
    if (kind === 'objects') {
      const info = e.type.startsWith('model:') ? null : prefabInfo(e.type);
      if (info && !info.tint && !info.texts.length) { toast('هذا الجسم لا يتلوّن'); return; }
    }
    if (kind === 'walls' && e.tunnel) e.floorColor = c; else e.color = c;      // النفق: يُلوَّن سطح أرضيته
    touch(e, kind); commit();
  },
  hover(ev) { const hit = pick(ev.ray); placeBox(ed.hoverBox, hit && hit.kind !== 'roads' && !hit.e.points ? ed.world.boxOf(hit.e) : null); ed.canvas.style.cursor = 'crosshair'; ed.invalidate(); },
  exit() { placeBox(ed.hoverBox, null); ed.canvas.style.cursor = ''; },
};

// ---------------- التضاريس: حدّد جزءاً من الأرض (فوق أي مساحة) ثم ارفعه تلّاً أو اخفضه وادياً ----------------
// الجزء الجديد مساحةٌ بنوع الأرض التي تحته ولونها، فيبدو أن الأرض نفسها ارتفعت أو انخفضت
const reliefTool = {
  id: 'relief', name: 'تضاريس', icon: 'mountains',
  ...baseDrag('areas', (a, w, d) => {
    const under = ed.world.areaAt(a[0], a[1]), key = ed.world.groundKeyAt(a[0], a[1]), D = ed.defaults.relief;
    const type = key === 'water' || !GROUNDS[key] ? 'sand' : key, col = under ? under.color : (key === ed.map.world.ground ? ed.map.world.groundColor : null);
    const h = D.height || 0;
    return { type, ...(under && under.road ? { road: under.road } : {}), ...(col ? { color: col } : {}), shape: D.shape, pos: [a[0], a[1]], size: [w || 40, d || 40], ...(h ? { height: h } : {}), rot: 0 };   // باللمس (بلا مرحلة رفع) يبقى بالارتفاع الافتراضي، ويُعدَّل بسهمه
  }, 1, (e, v) => { const h = snap(v, 0.5); if (h) e.height = h; else delete e.height; ed.defaults.relief.height = h || ed.defaults.relief.height; return h; }),
  hint() { return this.st && this.st.phase === 'height' ? 'حرّك الماوس للأعلى ليصير تلّاً، أو للأسفل ليصير وادياً، ثم اضغط للتثبيت' : 'اسحب على الأرض لتحدّد الجزء الذي تريد رفعه أو خفضه'; },
};
// ترتيب المستخدم: تحريك، مساحة، تضاريس، طريق، نفق، أجسام، جدار، ممحاة — ثم ما لم يذكره (مبنى، تلوين، حدود). وأداة «علامات» أُزيلت من الشريط بطلبه
// (العلامات الموجودة في الخرائط تبقى، وتُحرَّك وتُحذف بأداة التحريك)
export const TOOLS = [selectTool, areaTool, reliefTool, roadTool, tunnelTool, objectTool, wallTool, eraseTool, buildingTool, paintTool, boundsTool];
export function initTools() { for (const t of TOOLS) ed.tools[t.id] = t; ed.tool = 'select'; ed.setTool = setTool; }
export function setTool(id, keepSel = false) {
  if (ed.tool === id) return;
  // الممحاة والمحدَّد طريقٌ أو مساحة أو جدار: يبقى محدَّداً، وتمحو منه وحده (كزرّ «ممحاة» في خصائصه)
  if (id === 'erase' && !keepSel && ed.sel && ed.selKind && !ed.sel._lock && erasable(ed.sel, ed.selKind)) { eraseTool.pend = { kind: ed.selKind, set: new Set([ed.sel]), ids: [ed.sel._id], tun: !!ed.sel.tunnel }; keepSel = true; }
  const old = ed.tools[ed.tool]; if (old && old.exit) old.exit();
  if (id !== 'select' && !keepSel) deselect();
  ed.tool = id; const t = ed.tools[id]; if (t && t.enter) t.enter();
  ed.emit('tool'); ed.emit('hint'); ed.invalidate();
}
ed.setTool = setTool;      // لمن لا يستورد هذا الملف (الممحاة تُفتح من خصائص المحدَّد وتعود إلى أداة التحريك)
