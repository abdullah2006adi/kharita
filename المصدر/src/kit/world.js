// العالم: يحوّل ملف الخريطة إلى مشهد ثلاثي الأبعاد، ويجيب عن «ما ارتفاع السطح هنا؟»
// يستعمله المحرّر واللعبتان معاً، فما تراه في المحرّر هو ما يظهر في اللعبة.
import * as THREE from 'three';
import { KINDS, GROUNDS, TUNNEL, tunnelFloor } from './format.js';
import { RoadShape, buildRoad, DECK_H, DECK_T, pavedRoad } from './road.js';
import { bakeRoadErase } from './roadcut.js';
import { buildTunnel, tunnelPath, tunnelDims, tunnelPoints, ringPoint, pathY, CUT_TOL } from './tunnel.js';
import { buildBuilding, buildWall, buildArea, wallFrame } from './solids.js';
import { registerPrefabs, buildPrefab, getPrefab } from './prefabs.js';
import { LIBRARY } from './library.js';
import { buildModel } from './models.js';
import { buildMarker } from './markers.js';
import { Env } from './env.js';
import { DEG, disposeObject, hyp } from './util.js';
import { hillH, gridLocate, gridSmoothY, gridGeometry, waterDepthAt, WATER_DEPTH, waterBank, RIVER_LIP } from './terrain.js';
import { CUT_U, CUT_MAX, TUN_MAX, TUNS_MAX, MOU_MAX, MOU_AT, TUN_DATA, areaFeather, setLayerDepths, layerY } from './materials.js';
import { EraseMask, strokesWorld } from './erase.js';
import { ROAD_PRESETS } from './format.js';

registerPrefabs(LIBRARY, true);

/** هل (x,z) في ركنٍ مستدير من أركان فم الفرع: داخل المثلث (رأس الزاوية X، ونقطتا التماسّ) وخارج دائرة القوس */
function inCorner(f, x, z) {
  const ax = f.X[0], az = f.X[1], bx = f.T1[0], bz = f.T1[1], cx = f.T2[0], cz = f.T2[1];     // (بلا تفكيك مصفوفات: يُنادى كثيراً في كل صورة)
  if (x < Math.min(ax, bx, cx) - 0.01 || x > Math.max(ax, bx, cx) + 0.01 || z < Math.min(az, bz, cz) - 0.01 || z > Math.max(az, bz, cz) + 0.01) return false;
  const d1 = (x - bx) * (az - bz) - (ax - bx) * (z - bz), d2 = (x - cx) * (bz - cz) - (bx - cx) * (z - cz), d3 = (x - ax) * (cz - az) - (cx - ax) * (z - az);
  if ((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)) return false;
  return hyp(x - f.O[0], z - f.O[1]) >= f.R;
}
export class World {
  /** opts.markers: أظهِر علامات اللعب (في المحرّر فقط) */
  constructor(scene, opts = {}) {
    this.scene = scene; this.opts = opts; this.cutU = CUT_U;      // قائمة فتحات الأرض التي يرسم منها الظلّ (للفحص)
    // الشارع مطبوع على الأرض؛ وعلى التلّ والوادي يعلوها بضعة سنتيمترات زيادة (مثلثاته ومثلثات الأرض لا تتطابق بين الرؤوس)
    this._up8 = (t) => t + 0.08 * Math.min(1, Math.abs(t) / 0.5);
    this._terr = (x, z) => this._up8(this.terrainY(x, z));
    this._rel = []; this._loc = { i0: 0, i1: 0, i2: 0, w0: 0, w1: 0, w2: 0 };
    this._er = new Map();                                       // ما مُسح بالممحاة من كل عنصر: رقمه → قناعه
    this._jm = new Map();                                       // الفرع: قناعٌ يُخفي سطحه حيث يقع على الطريق الذي تفرّع منه (رقمه → قناعه)
    this.root = new THREE.Group(); this.root.name = 'map'; scene.add(this.root);
    this.layers = {};
    for (const k of KINDS) { const g = new THREE.Group(); g.name = k; this.root.add(g); this.layers[k] = g; }
    this.env = new Env(scene);
    this.views = new Map(); // _id → { kind, e, obj, shape }
    this.map = null; this.R = []; this.A = []; this.tuns = []; this.tunList = []; this._ask = null; this._host = new Map();
    this._other = (x, z, y, self, skip) => {
      for (const r of this.R) {
        const v = this.views.get(r._id); if (!v || v.shape === self || (skip && skip.has(v.shape))) continue;
        const h = v.shape.heightAt(x, z, y + 1.2); if (h !== null && h > y - 1.0) return true;
      }
      return false;
    };
    // طريق مرصوف آخر يغطّي النقطة على ارتفاع الطريق نفسه تقريباً (لحافة الطريق عند التقاء الطرق: حادّة، وتسدّ الفجوة الضيّقة)
    // هل بين الارتفاعين y0 و y1 عند (x,z) سطحُ طريقٍ آخر (جسر تحت هذا الجسر)؟ pad: يُفحص حول النقطة أيضاً
    this._between = (x, z, y0, y1, self, pad = 0) => {
      if (y1 <= y0) return false;
      for (const r of this.R) {
        const v = this.views.get(r._id); if (!v || !v.shape || v.shape === self || v.shape.merged) continue;
        for (const [ox, oz] of pad ? [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]] : [[0, 0]]) { const h = v.shape.heightAt(x + ox, z + oz, y1); if (h !== null && h > y0) return true; }
      }
      return false;
    };
    this._paved = (x, z, y, self) => {
      for (const r of this.R) {
        const v = this.views.get(r._id); if (!v || !v.shape || v.shape === self || !pavedRoad(r)) continue;
        const h = v.shape.heightAt(x, z, y + v.shape.lift + 0.35); if (h !== null && h > y + v.shape.lift - 0.35) return true;
      }
      return false;
    };
    this.groundY = this.groundY.bind(this);
    this._groundAt = (x, z) => this.groundKeyAt(x, z);           // نوع الأرض تحت نقطة بلا الطرق (لأطراف الطريق التلقائية)
    this.rank = null;
  }

  /**
   * القوائم الفعلية: R كل الطرق وA كل المساحات — ومعها ما دُمج في المساحات (parts) فصار جزءاً منها: يُرسم ويُقاد عليه كغيره،
   * لكنه ليس طبقةً في الخريطة (لا يظهر في قائمة الطبقات ولا يُحدَّد وحده). _host: معرّف الجزء → مساحته
   */
  _flat() {
    const m = this.map; this._host = new Map();
    if (!m) { this.R = []; this.A = []; return; }
    if (!m.areas.some((a) => a.parts)) { this.R = m.roads; this.A = m.areas; return; }
    const R = m.roads.slice(), A = [];
    for (const a of m.areas) {
      A.push(a); const p = a.parts; if (!p) continue;
      for (const q of p.areas || []) { A.push(q); this._host.set(q._id, a); }
      for (const r of p.roads || []) { R.push(r); this._host.set(r._id, a); }
    }
    this.R = R; this.A = A;
  }
  /** المساحة التي دُمج فيها هذا العنصر، أو undefined */
  hostOf(e) { return this._host.get(e._id); }
  _list(kind) { return kind === 'roads' ? this.R : kind === 'areas' ? this.A : this.map[kind]; }
  /** ترتيب طبقات الطرق والمساحات معاً (الأعلى رتبةً فوق): بـ z إن وُجد، وإلا المساحات بترتيبها ثم الطرق فوقها. أجزاء المساحة فوقها مباشرة */
  _ranks() {
    const m = this.map, L = []; if (!m) { this.rank = new Map(); return; }
    m.areas.forEach((a, i) => {
      const k = Number.isFinite(a.z) ? a.z : i; L.push([a, k, 0, i, 0]); const p = a.parts; if (!p) return;
      (p.areas || []).forEach((q, j) => L.push([q, k, 0, i, 1 + j])); (p.roads || []).forEach((q, j) => L.push([q, k, 0, i, 1e4 + j]));
    });
    m.roads.forEach((r, i) => L.push([r, Number.isFinite(r.z) ? r.z : 1e6 + i, 1, i, 0]));
    L.sort((p, q) => p[1] - q[1] || p[2] - q[2] || p[3] - q[3] || p[4] - q[4]);
    this.rank = new Map(L.map((p, k) => [p[0]._id, k]));
    // عمق التراكب لكل رتبة: فوق أعلى ما يتراكب معه مما تحته بدرجة (بصناديق محيطة واسعة)، لا فوق كل ما قبله في الترتيب —
    // به تُحسب إزاحة العمق، فتكفي الطبقاتِ المتراكبة فعلاً وتبقى صغيرة مهما كثرت عناصر الخريطة
    const box = (e) => {
      if (Array.isArray(e.points) && e.points.length) {
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (const p of e.points) { const x = p[0], z = p[p.length - 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
        const g = (e.width || 10) / 2 + 15; return [x0 - g, z0 - g, x1 + g, z1 + g];
      }
      if (e.pos && e.size) { const g = hyp(e.size[0], e.size[1]) / 2 + 3; return [e.pos[0] - g, e.pos[1] - g, e.pos[0] + g, e.pos[1] + g]; }
      return null;
    };
    const B = [], D = new Map();
    L.forEach((p, k) => {
      const b = box(p[0]); let d = 0;
      for (const [q, dq] of B) if (dq >= d && (!b || !q || (q[0] <= b[2] && q[2] >= b[0] && q[1] <= b[3] && q[3] >= b[1]))) d = dq + 1;
      B.push([b, d]); D.set(k, d);
    });
    this.depth = D; setLayerDepths(D, this.root);
  }
  rankOf(e) { if (!this.rank || !this.rank.has(e._id)) this._ranks(); return this.rank.get(e._id) ?? 0; }
  /** المساحة الظاهرة عند (x,z): الأعلى رتبةً (والتلّ الأعلى فوق ما يغطّيه) */
  /** هل النقطة (x,z) داخل شكل المساحة (مستطيلاً أو دائرة، بدورانها) — وليست مما مُسح منها بالممحاة؟ */
  inArea(a, x, z) {
    const dx = x - a.pos[0], dz = z - a.pos[1], rot = (a.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot);
    const lx = dx * c - dz * s, lz = dx * s + dz * c, hw = a.size[0] / 2, hd = a.size[1] / 2;
    if (!(a.shape === 'circle' ? (lx * lx) / (hw * hw || 1) + (lz * lz) / (hd * hd || 1) <= 1 : Math.abs(lx) <= hw && Math.abs(lz) <= hd)) return false;
    if (a.erase && !(a.height < 0)) { const m = this._er.get(a._id); if (m && m.at(x, z)) return false; }      // (الوادي: ما مُسح منه يُردم ويبقى أرضاً من نوعه)
    return true;
  }
  /**
   * قناع ما مُسح من مساحة أو طريق (يُحدَّث من ضربات الممحاة erase)، أو null إن لم يُمسح منه شيء.
   * للتلّ والوادي يُحسب معه البعد عمّا مُسح: تنخفض التضاريس ناعمةً نحوه فلا يبقى حرفٌ قائم
   */
  _mask(e, kind) {
    const S = strokesWorld(e, kind); let m = this._er.get(e._id);
    if (!S.length) { if (m) { m.dispose(); this._er.delete(e._id); } return null; }
    if (!m) this._er.set(e._id, m = new EraseMask(e._id));
    const H = kind === 'areas' ? hillH(e) : 0;
    return m.update(S, H ? Math.max(2, Math.min(12, Math.abs(H) * 0.5)) : 0);
  }
  /** هل مُسحت النقطة (x,z) من هذا العنصر بالممحاة؟ */
  erasedAt(e, x, z) { const m = this._er.get(e._id); return !!m && m.at(x, z); }
  /** أثناء المسح: يُحدَّث القناع وحده (بلا إعادة بناء المجسّم) */
  updateErase(e, kind) { return this._mask(e, kind); }
  /** داخل المساحة أو أحد أجزائها المدمجة فيها (للالتقاط بالنقر) */
  inAreaDeep(a, x, z) {
    if (this.inArea(a, x, z)) return true; const p = a.parts; if (!p) return false;
    for (const q of p.areas || []) if (this.inArea(q, x, z)) return true;
    for (const r of p.roads || []) { const v = this.views.get(r._id); if (v && v.shape && v.shape.heightAt(x, z) !== null) return true; }
    return false;
  }
  /** المساحة الظاهرة عند (x,z): أعلاها في ترتيب الطبقات (كل طبقة تغطّي ما تحتها) */
  areaAt(x, z) {
    const m = this.map; if (!m) return null; let top = null, tr = -1;
    for (const a of this.A) { if (!this.inArea(a, x, z)) continue; const r = this.rankOf(a); if (r > tr) { tr = r; top = a; } }
    return top;
  }
  /** نوع الأرض عند (x,z) بلا الطرق: المساحة الظاهرة، وإلا أرض العالم (أو ما خلف حدوده) */
  groundKeyAt(x, z) {
    const a = this.areaAt(x, z); if (a) return a.road && ROAD_PRESETS[a.road] ? 'asphalt' : a.type;
    const w = this.map.world, out = Math.abs(x) > w.size[0] / 2 || Math.abs(z) > w.size[1] / 2;
    return out && GROUNDS[w.outside] ? w.outside : w.ground;
  }

  // كل خريطة تدخل العالم (فتحها في المحرّر، أو لعبها) تمرّ من هنا: ما مُسح من الطرق قديماً بقناع (لونٌ يختفي ويبقى اصطدامه وحواجزه) يصير قصّاً حقيقياً
  setMap(map) { this.clear(); this.map = null; bakeRoadErase(map); this.sync(map); }

  /** يطابق المشهد مع خريطة جديدة ويعيد بناء ما تغيّر فقط (للتراجع والإعادة والاستيراد) */
  sync(map) {
    const old = this.map; this.map = map; this._flat(); this._ranks(); this._relief(); this._tunnels();
    registerPrefabs(map.prefabs, false);
    let envChanged = false;
    if (!old || JSON.stringify(old.world) !== JSON.stringify(map.world)) { this.env.apply(map.world); envChanged = true; }
    const seen = new Set(), todo = []; let roads = false, areas = false;
    let hills = false;                                     // تغيّر تلّ (أُضيف أو عُدّل أو حُذف): ما فوقه يُعاد إلصاقه بالسطح
    for (const kind of KINDS) for (const e of this._list(kind)) {
      seen.add(e._id); const v = this.views.get(e._id);
      if (v && v.sig === JSON.stringify(e) && ((kind !== 'areas' && kind !== 'roads') || v.layer === this.rankOf(e)) && !(kind === 'roads' && v.shape && v.shape.merged !== (this._host.has(e._id) || !!e.merge))) { v.e = e; continue; }   // الطريق والمساحة يُعادان إن تغيّرت رتبة طبقتهما
      if (kind === 'areas') areas = true;
      if (kind === 'areas' && (e.height || (v && v.hill))) hills = true;
      if (kind === 'roads') roads = true; else todo.push([kind, e]);
    }
    for (const [id, v] of [...this.views]) if (!seen.has(id)) { if (v.kind === 'roads') roads = true; if (v.hill) hills = true; disposeObject(v.obj); this.views.delete(id); const m = this._er.get(id); if (m) { m.dispose(); this._er.delete(id); } const jm = this._jm.get(id); if (jm) { jm.dispose(); this._jm.delete(id); } }
    if (areas || envChanged) roads = true;                    // أطراف الطرق التلقائية تتبع ما حولها من رمل
    // المساحات أولاً، من أدنى طبقة إلى أعلاها (كلٌّ تجلس على ما تحتها)؛ وإن تغيّر تلّ أو وادٍ أُعيدت كلها. ثم الطرق (تُفرش على التضاريس)، ثم ما يقف على الأرض
    const byRank = (p, q) => this.rankOf(p) - this.rankOf(q);
    // (والنهر بين الطبقات: يُفرش على ما تحته، وما فوقه يُفرش على مجراه — فشكله يُحسب في دوره)
    const RV = (this._rivers || []).filter((q) => this.map.roads.includes(q.r)), rivCh = RV.some((q) => { const v = this.views.get(q.r._id); return !v || !v.shape || v.sig !== JSON.stringify(q.r); });
    const AB = hills || (rivCh && RV.length) ? this.A.slice() : todo.filter((t) => t[0] === 'areas').map((t) => t[1]);
    const seq = [...AB.map((e) => [this.rankOf(e), 0, e]), ...(roads || rivCh ? RV.map((q) => [q.rank, 1, q.r]) : [])].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    for (const [, isRiver, e] of seq) { if (isRiver) this._shape(e); else this._build('areas', e); }
    for (const a of map.areas) { const v = this.views.get(a._id); if (v) v.relParts = !!(a.parts && (a.parts.areas || []).some((q) => q.height)); }
    if (roads) { for (const r of this.R) this._shape(r); for (const r of this.R) this._build('roads', r); }
    this._tunnels();                                              // (بعد التضاريس: قاعدة كل نفق من أرضها) — ومنها فتحات الأنفاق المتقاطعة
    for (const [kind, e] of todo) if (kind !== 'areas') this._build(kind, e);
    this._retun();
    if (areas || envChanged) for (const a of this.A) { const v = this.views.get(a._id); if (v && v.soft !== this.areaSoft(a)) this._build('areas', a); }   // ما تحت المساحة تغيّر: حدودها تختلط أو تحدّ
    if (roads || hills) this.restick();
    this._cuts();
  }
  /** قائمة الأودية التي تنفتح لها الأرض المسطّحة، وأجواف الأنفاق التي تنفتح لها كل أرض (CUT_U في الخامات) */
  _cuts() {
    let n = 0; const A = CUT_U.uCutA.value, B = CUT_U.uCutB.value;
    if (this.map) for (const a of this.A) {
      if (n >= CUT_MAX || !(hillH(a) < 0)) continue;
      const rot = (a.rot || 0) * DEG, circ = a.shape === 'circle', k = circ ? 0.9985 : 1;   // الدائرة: حدّ مجسّمها مضلّع داخل الدائرة
      // والوادي المختلط حدّه: يُنقص الفتح بقدر شريط الاختلاط، فلا تنفتح الأرض تحت ما صار من الوادي شفافاً (وإلا رُئيت السماء من شقٍّ عند حافته)
      const sh = this.areaSoft(a) ? Math.min(areaFeather(a.size[0] / 2, a.size[1] / 2) * 0.95, Math.min(a.size[0], a.size[1]) * 0.12) : 0;
      A[n].set(a.pos[0], a.pos[1], Math.cos(rot), Math.sin(rot)); B[n].set(Math.max(0.01, a.size[0] / 2 * k - 0.01 - sh), Math.max(0.01, a.size[1] / 2 * k - 0.01 - sh), circ ? 1 : 0, this.rankOf(a)); n++;
    }
    CUT_U.uCutN.value = n;
    this._channels();
    this._tunnels();
    // كل نفق: صندوقه وقطعه (بلا حدٍّ عمليّ — TUN_MAX قطعة وTUNS_MAX نفقاً)
    const D = TUN_DATA, CO = TUNS_MAX * 2; let t = 0, nt = 0, bx0 = 1, bz0 = 1, bx1 = -1, bz1 = -1;
    for (const T of this.tunList) {
      if (nt >= TUNS_MAX) break; const s0 = t; let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const q of T.cuts) {
        if (t >= TUN_MAX) break; const o = (CO + t * 2) * 4;
        D[o] = q.ax; D[o + 1] = q.ya; D[o + 2] = q.az; D[o + 3] = q.hw; D[o + 4] = q.bx; D[o + 5] = q.yb; D[o + 6] = q.bz; D[o + 7] = q.top; t++;
        x0 = Math.min(x0, q.ax - q.hw, q.bx - q.hw); x1 = Math.max(x1, q.ax + q.hw, q.bx + q.hw); z0 = Math.min(z0, q.az - q.hw, q.bz - q.hw); z1 = Math.max(z1, q.az + q.hw, q.bz + q.hw);
      }
      if (t === s0) continue;
      const o = nt * 2 * 4; D[o] = x0; D[o + 1] = z0; D[o + 2] = x1; D[o + 3] = z1; D[o + 4] = s0; D[o + 5] = t - s0; nt++;
      if (bx1 < bx0) { bx0 = x0; bz0 = z0; bx1 = x1; bz1 = z1; } else { bx0 = Math.min(bx0, x0); bz0 = Math.min(bz0, z0); bx1 = Math.max(bx1, x1); bz1 = Math.max(bz1, z1); }
    }
    t = nt;
    CUT_U.uTunN.value = t; CUT_U.uTunBox.value.set(bx0, bz0, bx1, bz1);
    // الفوهات المفتوحة (لقاعدة «من في الجوف لا يرى أرض الخارج إلا من فوهة»): طرفا كل نفقٍ غير الملتحمَين بنفقٍ آخر. إن زادت على MOU_MAX عُطّلت القاعدة
    let mn = 0, over = false;
    for (const T of this.tunList) for (let e = 0; e < 2; e++) {
      if (T.G && T.G.joined && T.G.joined[e]) continue; if (mn >= MOU_MAX) { over = true; break; }
      const q = e ? T.segs[T.segs.length - 1] : T.segs[0]; if (!q) continue;
      const o = (MOU_AT + mn * 2) * 4; D[o] = e ? q.bx : q.ax; D[o + 1] = e ? q.yb : q.ya; D[o + 2] = e ? q.bz : q.az; D[o + 3] = T.D.hi; D[o + 4] = e ? -q.ux : q.ux; D[o + 5] = e ? -q.uz : q.uz; D[o + 6] = T.D.Hi; D[o + 7] = 0; mn++;
    }
    CUT_U.uMouN.value = over ? -1 : mn; if (over) CUT_U.uEye.value.w = 0;
    CUT_U.uTunTex.value.needsUpdate = true;
  }
  /** موضع العين (الكاميرا) في كل صورة: إن كانت في جوف نفق لم يُرسم لها من أرض الخارج إلا ما يُرى من فوهةٍ مفتوحة (انظر cutLook في materials.js) */
  eyeAt(p) { const u = CUT_U.uEye.value, inn = CUT_U.uMouN.value >= 0 && this.tuns.length > 0 && !!this.tunnelAt(p.x, p.z, p.y - 0.05); u.set(p.x, p.y, p.z, inn ? 1 : 0); return inn; }
  /** قناع مجاري الأنهار: تنفتح له كل أرضٍ رتبتها دون أدنى الأنهار رتبةً (فيُرى المجرى المنخفض وضفّتاه) */
  _channels() {
    const S = []; let low = 1e9;
    for (const q of this._rivers || []) {
      const sh = (this.views.get(q.r._id) || {}).shape; if (!sh || !sh.river) continue;
      const pts = [], cut = sh.closed ? 0 : sh.lip + 1.2;                 // (لا تنفتح الأرض وراء طرفَي النهر)
      for (let i = 0; i < sh.N; i++) { if (sh.s[i] < cut || sh.total - sh.s[i] < cut) continue; pts.push(sh.x[i], sh.z[i]); }
      if (sh.closed && pts.length) pts.push(pts[0], pts[1]);
      if (pts.length >= 4) { S.push({ r: sh.hw - sh.lip * 0.5, pts, butt: true }); low = Math.min(low, q.rank); }
    }
    if (!S.length) { if (this._chan) { this._chan.dispose(); this._chan = null; } CUT_U.uChan.value = null; CUT_U.uChanO.value.set(0, 0, 0, 0); CUT_U.uChanRank.value = 1e9; return; }
    const m = this._chan || (this._chan = new EraseMask('\u0000channel')); m.update(S, 0, 1536);
    CUT_U.uChan.value = m.tex; CUT_U.uChanO.value.copy(m.uni.uErO.value); CUT_U.uChanRank.value = low;
  }
  /**
   * الأنفاق (جدران عليها tunnel): tunList لكل نفق { e, p مساره, y0 قاعدته, D مقاساته, G فتحاته }، و tuns قطعُها المستقيمة كلها
   * { e, T, ax, az, bx, bz, ya, yb (قاعدة القطعة عند طرفيها), ux, uz, len, th0, th1 (امتدادها عند الزاويتين), ho, hi, H, Hi }.
   * وحيث يقطع نفقٌ نفقاً أو يلتحم به (وأرضيتاهما متقاربتان) تنفتح جدرانهما المتقاطعة تلقائياً: G.L و G.R فتحات الجدار الأيسر والأيمن على طول المسار
   */
  _tunnels() {
    const L = this.tunList = [], S = this.tuns = [];
    if (!this.map) return;
    for (const e of this.map.walls) {
      if (!e.tunnel) continue;
      const P = tunnelPoints(e); if (e.points) { e.from = [P[0][0], P[0][2]]; e.to = [P[P.length - 1][0], P[P.length - 1][2]]; }   // فوهتاه: أول نقطة وآخرها
      const p = tunnelPath(e), D = tunnelDims(e), y0 = (e.y || 0) + this.footY('walls', e), T = { e, p, y0, D, segs: [], cuts: [], G: { L: [], R: [], roof: [], joined: [false, false], lift: 0 } };
      for (const q of p.seg) { const r = { e, T, ax: q.ax, az: q.az, bx: q.bx, bz: q.bz, ya: y0 + q.ya, yb: y0 + q.yb, ux: q.ux, uz: q.uz, len: q.len, ang: q.ang, s0: q.s0, th0: p.th[q.i], th1: p.th[q.i + 1], ho: D.ho, hi: D.hi, H: D.H, Hi: D.Hi }; T.segs.push(r); S.push(r); }
      // صناديق فتح الأرض، من أوتار المسار (p.cut). القاعدة: الفتحة تحتوي جوف النفق ولا تخرج عن جسمه من أيّ جهة —
      //  · عرضاً: جوفه وسمك جداره كلّه إلا 4 سم قبل وجهه الخارجيّ، ناقصاً زيغ الوتر (الزيغ يزيح الصندوق: يتّسع بقدره من جهة ويضيق من الأخرى).
      //    (كانت تقف على 5 سم خلف الوجه الداخليّ، فتبقى أرض الخارج في سمك الجدار ملاصقةً لوجهه؛ وإزاحة عمق الطبقات تسحبها إلى أمامه خطوطاً عند الفوهات)
      //  · سُفلاً: تبدأ تحت قاعدة النفق بـ0.3 م (داخل أساسه العميق SKIRT)، فلا تنفتح أرضٌ تحت نفقٍ مرفوع
      //  · عُلواً: تنتهي في وسط سمك السقف، فلا تنفتح أرضٌ فوق نفقٍ مدفون
      const CUT = p.cut, hwMax = D.ho - 0.04, cLow = -0.3, cTop = (D.Hi + D.H) / 2, PT = CUT.map((c) => [p.xzAt(c.sa), p.xzAt(c.sb)]);
      for (let k = 0; k < CUT.length; k++) {
        const c = CUT[k], A = PT[k][0], B = PT[k][1], dv = Math.min(CUT_TOL, c.dev || 0), hw0 = hwMax - dv;   // حتى قرب الوجه الخارجيّ للجدار: لا أرض في سمك الجدار خلف وجهه الداخليّ
        const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.max(0.01, hyp(dx, dz)), ux = dx / len, uz = dz / len;
        const prev = k > 0 ? [A[0] - PT[k - 1][0][0], A[1] - PT[k - 1][0][1]] : null, next = k + 1 < CUT.length ? [PT[k + 1][1][0] - B[0], PT[k + 1][1][1] - B[1]] : null;
        // امتداد الركن: إلى نقطة الشطف لا أبعد، ولا يخرج ركن الصندوق عن غلاف النفق المشطوف (وإلا انفتحت الأرض حيث لا جسم يسدّها)
        const bend = (v) => { if (!v) return 0; const l = hyp(v[0], v[1]) || 1, cc = Math.max(-1, Math.min(1, (v[0] * ux + v[1] * uz) / l)); const ch = Math.sqrt(Math.max(0.02, (1 + cc) / 2)), e = hw0 * Math.sqrt(Math.max(0, 1 - cc * cc)) / Math.max(0.35, 1 + cc); return Math.min(e, Math.sqrt(Math.max(0, (D.ho / ch) * (D.ho / ch) - hw0 * hw0))); };
        const e0 = bend(prev), e1 = bend(next), ya = p.yLin(c.sa), yb = p.yLin(c.sb), sl = (yb - ya) / len;
        T.cuts.push({ ax: A[0] - ux * e0, az: A[1] - uz * e0, ya: y0 + ya - sl * e0 + cLow, bx: B[0] + ux * e1, bz: B[1] + uz * e1, yb: y0 + yb + sl * e1 + cLow, hw: hw0, top: cTop - cLow, sa: c.sa, sb: c.sb });
      }
      L.push(T);
    }
    if (L.length > 1) this._tunnelGaps();
    for (const T of L) { const r = this._tunRoad(T); if (r) T.G.road = r; const ap = this._tunAprons(T); if (ap) T.G.ap = ap; T.sig = JSON.stringify(T.G); }
  }
  /**
   * الطريق الملتصق بفوهة النفق (طرفه عند الفوهة وداخل عرضه، ويتّجه إلى داخل النفق): يصير وشارعُ النفق طريقاً واحداً — يأخذ النفق خطوطه
   * (الحافتين على عرضه، والوسط، والمسارات) وسطحه. يعيد وصفاً صغيراً يدخل في توقيع النفق، أو null
   */
  /**
   * طرف أرضيّة النفق عند الفوهة (e.edge، كأطراف الطريق): 'soft' ناعم — تمتدّ أرضيّته خارج الفوهة على الأرض وتذوب فيها بحافة متعرّجة لا خطٍّ
   * مستقيم · 'sharp' حادّ — تنتهي عند الفوهة · بلا قيمة: تلقائي — ناعمٌ حيث خارج الفوهة رملٌ أو تراب. لا امتداد حيث التصق بالفوهة طريق
   * أو نفقٌ آخر، ولا حيث الأرض خارجها بعيدة عن أرضيّته (فوهةٌ مرفوعة). يعيد ارتفاعات شبكة الامتداد (فوق قاعدة النفق) لكل فوهة
   */
  _tunAprons(T) {
    const e = T.e, mode = e.edge; if (mode === 'sharp') return null;
    const p = T.p, D = T.D, n = p.n, G = T.G, out = [];
    const F = Math.max(1.2, Math.min(4.5, D.hi * 0.6)), A = Math.round(F * 3.6) / 2, OW = D.hi + F * 0.9;
    for (const [vi, end] of [[0, 0], [n - 1, 1]]) {
      if ((G.joined && G.joined[end]) || (G.road && G.road.end === end)) continue;
      const sg = end ? p.seg[p.seg.length - 1] : p.seg[0], ux = end ? sg.ux : -sg.ux, uz = end ? sg.uz : -sg.uz;     // إلى الخارج
      const px = end ? ux : -ux, pz = end ? uz : -uz, nx = pz, nz = -px;                                          // عمودي المسار (كالمجسّم)
      const fy = T.y0 + p.yLin(end ? p.total : 0) + TUNNEL.floor + (G.lift || 0), cx = p.X[vi], cz = p.Z[vi];
      const g0 = this.groundY(cx + ux * 1.5, cz + uz * 1.5, fy + 1.5);
      if (!(Math.abs(g0 - fy) < 0.8)) continue;
      if (!mode) { const k = this.groundKeyAt(cx + ux * 1.5, cz + uz * 1.5); if (!(GROUNDS[k] && GROUNDS[k].loose)) continue; }
      const nl = Math.max(2, Math.round(A / 0.5)), nw = Math.max(2, Math.ceil(2 * OW)), h = [];
      for (let i = 0; i <= nl; i++) for (let j = 0; j <= nw; j++) {
        const s = i * A / nl, o = -OW + j * 2 * OW / nw, x = cx + ux * s + nx * o, z = cz + uz * s + nz * o;
        h.push(Math.round((this.groundY(x, z, fy + 1.5) - T.y0) * 100) / 100);
      }
      out.push({ end, A, ow: Math.round(OW * 100) / 100, nl, nw, h });
    }
    return out.length ? out : null;
  }
  _tunRoad(T) {
    const p = T.p, n = p.n, G = T.G || {};
    for (const [vi, end] of [[0, 0], [n - 1, 1]]) {
      if (G.joined && G.joined[end]) continue;
      const sg = end ? p.seg[p.seg.length - 1] : p.seg[0], ux = end ? -sg.ux : sg.ux, uz = end ? -sg.uz : sg.uz;
      for (const r of this.map.roads) {
        const P = r.points; if (r.closed || r.merge || P.length < 2 || !pavedRoad(r)) continue;
        for (const [a, b, atStart] of [[P[0], P[1], true], [P[P.length - 1], P[P.length - 2], false]]) {
          const dx = a[0] - p.X[vi], dz = a[2] - p.Z[vi], al = dx * ux + dz * uz, ac = dz * ux - dx * uz;
          if (al < -4 || al > 3 || Math.abs(ac) > T.D.hi) continue;
          const rx = a[0] - b[0], rz = a[2] - b[2], rl = hyp(rx, rz) || 1; if ((rx * ux + rz * uz) / rl < 0.64) continue;
          let len = 0; for (let k = 1; k < P.length; k++) len += hyp(P[k][0] - P[k - 1][0], P[k][2] - P[k - 1][2]);
          // استمرار تقطيع الخطوط: الطريق ينتهي عند بداية النفق فيكمل عدّه فيه
          const ph = !atStart && !end ? Math.round((len % 9) * 100) / 100 : 0;
          return { id: r._id, end, w: r.width, lanes: r.lanes || 1, center: r.center || 'dash', type: r.type || 'asphalt', ground: r.ground || '', color: r.color || '', off: Math.round((end ? ac : -ac) * 100) / 100, ph };
        }
      }
      // طريقٌ يدخل الفوهة ماراً بها (لا ينتهي عندها): ما وقع منه في الجوف لا يُرسم ولا يُصطدم به (جوف النفق فراغ)، فيكمله شارع النفق
      // بخطوطه وسطحه كأنه التصق بالفوهة. على أرضيّة الفوهة (±1 م)، وداخل عرض الجوف، ومتّجهٌ إليه ±50°
      const fy = T.y0 + p.yLin(end ? p.total : 0);
      for (const r of this.map.roads) {
        if (r.merge || !pavedRoad(r)) continue;
        const v = this.views.get(r._id), sh = v && v.shape; if (!sh || sh.merged || sh.river) continue;
        const { x, z, y, s: S, N, closed } = sh, segs = closed ? N : N - 1;
        for (let i = 0; i < segs; i++) {
          const j = (i + 1) % N, a1 = (x[i] - p.X[vi]) * ux + (z[i] - p.Z[vi]) * uz, a2 = (x[j] - p.X[vi]) * ux + (z[j] - p.Z[vi]) * uz;
          if ((a1 > 0) === (a2 > 0)) continue;
          const t = a1 / (a1 - a2), cx = x[i] + (x[j] - x[i]) * t, cz = z[i] + (z[j] - z[i]) * t, cy = y[i] + (y[j] - y[i]) * t;
          const ac = (cz - p.Z[vi]) * ux - (cx - p.X[vi]) * uz; if (Math.abs(ac) > T.D.hi || Math.abs(cy - fy) > 1) continue;
          const dx = x[j] - x[i], dz = z[j] - z[i], dl = hyp(dx, dz) || 1; if (Math.abs(dx * ux + dz * uz) / dl < 0.64) continue;
          const sc = S[i] + ((j > i ? S[j] : sh.total) - S[i]) * t, fwd = a2 > a1;              // fwd: الطريق بترتيب نقاطه يدخل النفق
          const ph = fwd && !end ? Math.round((sc % 9) * 100) / 100 : 0;
          return { id: r._id, end, w: r.width, lanes: r.lanes || 1, center: r.center || 'dash', type: r.type || 'asphalt', ground: r.ground || '', color: r.color || '', off: Math.round((end ? ac : -ac) * 100) / 100, ph, pass: 1 };
        }
      }
    }
    return null;
  }
  /** فتحات الجدران حيث تتقاطع الأنفاق، والفوهات الملتحمة بنفق آخر */
  _tunnelGaps() {
    const L = this.tunList, EXT = 1.6;
    // مدى القطعة [u0, u1] (نسبتان) من الخط a→b الواقع داخل صندوق قطعة نفقٍ آخر (جوفه، ممدوداً ext عند فوهتيه)
    const clip = (ax, az, bx, bz, q, half, e0, e1) => {
      let u0 = 0, u1 = 1; const dx = bx - ax, dz = bz - az;
      const slab = (p0, d, lo, hi) => { if (Math.abs(d) < 1e-9) return p0 >= lo && p0 <= hi; let t0 = (lo - p0) / d, t1 = (hi - p0) / d; if (t0 > t1) { const t = t0; t0 = t1; t1 = t; } if (t0 > u0) u0 = t0; if (t1 < u1) u1 = t1; return u1 > u0; };
      const rx = ax - q.ax, rz = az - q.az;
      if (!slab(rx * q.ux + rz * q.uz, dx * q.ux + dz * q.uz, -e0, q.len + e1)) return null;
      if (!slab(rz * q.ux - rx * q.uz, dz * q.ux - dx * q.uz, -half, half)) return null;
      return u1 - u0 > 1e-4 ? [u0, u1] : null;
    };
    const ends = (T) => [[T.p.X[0], T.p.Z[0]], [T.p.X[T.p.n - 1], T.p.Z[T.p.n - 1]]];
    L.forEach((A, ai) => {
      const p = A.p, n = p.n;
      for (const B of L) {
        if (B === A) continue; const lastB = B.segs.length - 1, eb = ends(B), ea = ends(A), R = Math.max(A.D.ho, B.D.ho) + 1;
        // فوهةُ B التي تقابل فوهةً لـ A (التحام طرفٍ بطرف): لا تُمدّ — المدّ لفوهةٍ تخترق جنب نفق آخر
        const m2m = eb.map((b) => ea.some((a) => hyp(a[0] - b[0], a[1] - b[1]) < R));
        // فوهةٌ تلاقي فوهةً (التحام طرفٍ بطرف، ولو بزاوية): ملتحمتان كلتاهما — فلا يُرسم إطارُ إحداهما داخل جوف الأخرى
        for (const end of [0, 1]) for (const bend of [0, 1]) {
          const vi = end ? n - 1 : 0, vb = bend ? B.p.n - 1 : 0;
          if (hyp(ea[end][0] - eb[bend][0], ea[end][1] - eb[bend][1]) < R && Math.abs(A.y0 + p.Y[vi] - (B.y0 + B.p.Y[vb])) < 1.5) A.G.joined[end] = true;
        }
        // أيّهما «الداخل» وأيّهما «المضيف»: فوهةُ A في جسم B ⇒ A داخلٌ فيه (تنتهي جدرانه عند وجه جدار B الخارجيّ، ولا أوجه أطرافٍ له هناك)،
        // وB مضيفٌ (يُفتح جداره على قدّ جوف A على كلّ وجهٍ من وجهيه، فحافّتا فتحته على مستوى جدارَي A تماماً مهما مال)
        const inBody = (X, Y) => (Q) => Q.segs.some((q) => { const P = X.p; return [0, P.n - 1].some((vi) => { const rx = P.X[vi] - q.ax, rz = P.Z[vi] - q.az, al = rx * q.ux + rz * q.uz, ac = rz * q.ux - rx * q.uz; return al > -1 && al < q.len + 1 && Math.abs(ac) < q.ho + 0.6; }); });
        const aIn = inBody(A)(B), bIn = inBody(B)(A), joiner = aIn && !bIn ? true : !aIn && bIn ? false : ai > L.indexOf(B);
        B.segs.forEach((q, qi) => {
          const e0 = qi === 0 ? (m2m[0] ? 0.05 : EXT) : q.hi * Math.abs(q.th0) + 0.05, e1 = qi === lastB ? (m2m[1] ? 0.05 : EXT) : q.hi * Math.abs(q.th1) + 0.05;
          // فوهة A داخل B (أو عند فوهته): التحمت به فلا إطار لها
          for (const end of [0, 1]) {
            const vi = end ? n - 1 : 0, rx = p.X[vi] - q.ax, rz = p.Z[vi] - q.az, al = rx * q.ux + rz * q.uz, ac = rz * q.ux - rx * q.uz;
            const fa = A.y0 + p.Y[vi], fb = q.ya + (q.yb - q.ya) * Math.max(0, Math.min(1, al / q.len));
            if (al > -Math.max(e0, 1) && al < q.len + Math.max(e1, 1) && Math.abs(ac) < q.ho + 0.6 && fa > fb - 1.5 && fa < fb + q.Hi - 1) A.G.joined[end] = true;   // فوهة A في جدار B على أيّ ارتفاع بين أرضه وسقفه
          }
          A.segs.forEach((a, k) => {
            const fa = (a.ya + a.yb) / 2, fb = (q.ya + q.yb) / 2;
            if (Math.min(a.ya, a.yb) + a.Hi < Math.min(q.ya, q.yb) + 0.5 || Math.min(q.ya, q.yb) + q.Hi < Math.min(a.ya, a.yb) + 0.5) return;      // أحدهما يمرّ فوق الآخر كلّه: لا فتحة
            for (const [sg, list] of [[1, A.G.L], [-1, A.G.R]]) {
              const off = sg * (a.hi + TUNNEL.wall / 2), w0 = ringPoint(p, k, off, 0), w1 = ringPoint(p, k + 1, off, 0);
              const c = clip(w0[0], w0[2], w1[0], w1[2], q, q.hi + 0.02, e0, e1); if (!c) continue;
              // القطع على كلّ وجهٍ وحده: الوجه الداخليّ (hi) والخارجيّ (ho) — للمضيف بجوف B، وللداخل بجسم B كلّه
              const face = (o) => { const v0 = ringPoint(p, k, sg * o, 0), v1 = ringPoint(p, k + 1, sg * o, 0), cc = clip(v0[0], v0[2], v1[0], v1[2], q, joiner ? q.ho : q.hi, e0, e1); return cc ? [a.s0 + cc[0] * a.len, a.s0 + cc[1] * a.len] : null; };
              const fi = face(a.hi) || [a.s0 + c[0] * a.len, a.s0 + c[1] * a.len], fo = face(a.ho) || fi;
              // الفتحة على قدّ مقطع B حيث يعبر هذا الجدار، على أيّ ارتفاع كان (فوهةٌ في وسط الجدار: جدارٌ تحتها وجدارٌ فوقها)
              let top = 1e9, bot = -1e9;
              // تُقاس على وجهَي الجدار ووسطه وعلى عرض الفتحة: الفتحة داخل مقطع B في سماكة الجدار كلّها، فبلاطتا أرضه وسقفه تستران حوافّها (لا شقّ يُرى منه الخارج)
              for (const o of [a.hi, a.hi + TUNNEL.wall / 2, a.hi + TUNNEL.wall]) {
                const v0 = ringPoint(p, k, sg * o, 0), v1 = ringPoint(p, k + 1, sg * o, 0);
                for (const u of [c[0], c[1], (c[0] + c[1]) / 2]) {
                  const wx = v0[0] + (v1[0] - v0[0]) * u, wz = v0[2] + (v1[2] - v0[2]) * u, bl = (wx - q.ax) * q.ux + (wz - q.az) * q.uz;
                  const fbl = q.ya + (q.yb - q.ya) * Math.max(0, Math.min(1, bl / q.len)), fal = a.ya + (a.yb - a.ya) * u;
                  top = Math.min(top, fbl + q.Hi - fal + 0.25); bot = Math.max(bot, fbl - fal - 0.25);
                }
              }
              top = Math.min(a.Hi, top); bot = bot < 0.3 ? 0 : bot; if (top - bot < 0.5) continue;
              list.push([Math.min(fi[0], fo[0]) - 0.02, Math.max(fi[1], fo[1]) + 0.02, top, bot, fi[0] - 0.02, fi[1] + 0.02, fo[0] - 0.02, fo[1] + 0.02, joiner ? 1 : 0]);
            }
            // A أعلى أرضاً من B وداخلٌ في جوفه (فوهةٌ في وسط الجدار): لا تمتدّ أرضيّته في هواء B — تنتهي عند الجدار
            { const c = clip(a.ax, a.az, a.bx, a.bz, q, q.hi, e0, e1);
              if (c) {
                // يُقاس عند طرفَي المقطع نفسه (لا بمتوسّط قطعةٍ مائلة — كان يقطع أرضيّة فوهةٍ نازلةٍ إلى أرض B فتسقط السيارة منها إلى سطح الأرض)
                let lo = Infinity; for (const u of c) { const x = a.ax + (a.bx - a.ax) * u, z = a.az + (a.bz - a.az) * u, bl = (x - q.ax) * q.ux + (z - q.az) * q.uz; lo = Math.min(lo, a.ya + (a.yb - a.ya) * u - (q.ya + (q.yb - q.ya) * Math.max(0, Math.min(1, bl / q.len)))); }
                if (lo > 0.3 && fa + a.Hi < fb + q.Hi + 0.5) (A.G.cut || (A.G.cut = [])).push([a.s0 + c[0] * a.len, a.s0 + c[1] * a.len]);
              } }
            if (fb + q.Hi > fa + a.Hi + 0.2) { const c = clip(a.ax, a.az, a.bx, a.bz, q, q.hi, e0, e1); if (c) A.G.roof.push([a.s0 + c[0] * a.len, a.s0 + c[1] * a.len]); }   // B أعلى: يُرفع سقف A داخله
            if (!A.G.lift && ai > 0 && clip(a.ax, a.az, a.bx, a.bz, q, q.hi + a.hi, e0, e1)) A.G.lift = 0.004 * ai;                                   // أرضيتان في مكان واحد: لكلٍّ ارتفاعٌ بشعرة فلا تتراقصان
          });
        });
      }
      for (const key of ['L', 'R']) {                                    // تُدمج الفتحات المتلاصقة (من قطع متتالية)، ويبقى لكلٍّ أعلاها
        const g = A.G[key].sort((x, y) => x[0] - y[0]), out = [];
        for (const it of g) { const l = out[out.length - 1]; if (l && it[0] <= l[1] + 0.05) { l[1] = Math.max(l[1], it[1]); l[2] = Math.max(l[2], it[2]); l[3] = Math.min(l[3] || 0, it[3] || 0); l[4] = Math.min(l[4], it[4]); l[5] = Math.max(l[5], it[5]); l[6] = Math.min(l[6], it[6]); l[7] = Math.max(l[7], it[7]); l[8] = l[8] && it[8]; } else out.push(it.slice()); }
        A.G[key] = out.map((it) => it.map((v, j) => j === 8 ? v : Math.round(v * 100) / 100));
      }
    });
  }
  /** أسطح الأنفاق التي تقع (x,z) في مسقطها: يملأ out بـ { id, top } لكل نفق (أعلى سطحٍ له هناك، من مساره الناعم) — لمن يقف على ظهر النفق */
  tunnelTops(x, z, out) {
    out.length = 0;
    if (this.tuns.length) for (let t = this._tunAt(x, z); t; t = this._tunAt(x, z, this._tI + 1)) { const id = t.e._id, top = t.top; let f = null; for (const o of out) if (o.id === id) f = o; if (f) { if (top > f.top) f.top = top; } else out.push({ id, top }); }
    return out;
  }
  /** قطعة النفق التي تقع (x,z) في مسقطها (بجداريها)؛ تعيد وصفاً عابراً { e, F أرضيته هناك, top سطحه الأعلى, y0 قاعدته, f: { Hi } }. from: للبحث عمّا بعد قطعةٍ سابقة */
  _tunAt(x, z, from = 0) {
    const L = this.tuns;
    for (let i = from; i < L.length; i++) {
      const q = L[i], rx = x - q.ax, rz = z - q.az, al = rx * q.ux + rz * q.uz; if (al < -q.ho * Math.abs(q.th0) || al > q.len + q.ho * Math.abs(q.th1)) continue;
      const ac = rz * q.ux - rx * q.uz; if (ac < -q.ho || ac > q.ho) continue;
      const am = al + (q.th0 || 0) * ac, dm = q.len + ((q.th0 || 0) + (q.th1 || 0)) * ac;   // موضعها بين طرفَي القطعة المشطوفين
      // عند المنعطف تقع النقطة في قطعةٍ واحدة: التي هي بين طرفيها المشطوفين (حدّهما المشترك منصّف الزاوية). ما وراء الطرف المشطوف
      // ليس من هذه القطعة (هو من جارتها، أو خارج الجدار عند الركن الخارجي) — كانت تُقبل بارتفاع طرفها المثبَّت، فيصير ظهر النفق عند
      // المنعطف أعلى أو أوطأ بمتر، وتُعدّ السيارة الواقفة على ظهره «في جوفه» فيدفعها سقفه إلى داخله
      const ov = Math.max(0, -am, am - dm); if (ov > 0.05) continue;
      const CT = q.T && q.T.G && q.T.G.cut; if (CT) { const sv = q.s0 + al; if (CT.some((c) => sv > c[0] + 0.05 && sv < c[1] - 0.05)) continue; }   // أرضيّة نفقٍ قُطعت في جوف نفقٍ أوسع (فوهةٌ في وسط جداره): لا أرض هناك ولا جوف — يسقط منها إلى أرضيّة الأوسع
      const y0 = pathY(q, al, ac), o = this._tq || (this._tq = { e: null, F: 0, top: 0, y0: 0, f: { Hi: 0, hi: 0, ho: 0 }, seg: null });
      this._tAc = Math.abs(ac); this._tI = i; this._tOv = ov; this._tS = q.s0 + al; o.e = q.e; o.y0 = y0; o.F = y0 + TUNNEL.floor; o.top = y0 + q.H; o.f.Hi = q.Hi; o.f.hi = q.hi; o.f.ho = q.ho; o.seg = q;
      return o;
    }
    return null;
  }
  clear() { if (this._rt) { clearTimeout(this._rt); this._rt = 0; } for (const v of this.views.values()) disposeObject(v.obj); this.views.clear(); for (const m of this._er.values()) m.dispose(); this._er.clear(); CUT_U.uCutN.value = 0; CUT_U.uTunN.value = 0; this.tuns = []; this.tunList = []; if (this._chan) { this._chan.dispose(); this._chan = null; } CUT_U.uChanO.value.set(0, 0, 0, 0); CUT_U.uChan.value = null; }
  dispose() { this.clear(); this.scene.remove(this.root); }

  /**
   * التضاريس طبقات: كل تلّ أو وادٍ يجلس على ما تحته في ترتيب الطبقات (التلّ في المنخفض يقوم على قاعه، والوادي في التلّ يُحفر في سطحه).
   * _rel: التضاريس مرتّبةً من الأعلى رتبةً إلى الأدنى، ولكلٍّ شبكةُ مجسّمه وارتفاعات رؤوسها (وفيها ارتفاع ما تحته) — فالسؤال
   * «ما ارتفاع الأرض هنا؟» يُجاب من مثلثات أعلى تضريسٍ يحوي النقطة: ما يُرى هو ما يُقاد عليه
   */
  _relief() {
    const L = [];
    if (this.map) {
      // من الأدنى رتبةً إلى الأعلى: التلّ والوادي تضاريس، والمسطّحة التي تحتها تضاريس تُفرش عليها فتصير جزءاً من سطح الأرض (الماء سطحٌ لا أرض)
      const A = this.A.slice().sort((p, q) => this.rankOf(p) - this.rankOf(q));
      for (const a of A) {
        const R = hyp(a.size[0], a.size[1]) / 2, x0 = a.pos[0] - R, x1 = a.pos[0] + R, z0 = a.pos[1] - R, z1 = a.pos[1] + R, hill = hillH(a) !== 0;
        if (!hill) { if (a.type === 'water' && !a.road) continue; let on = false; for (const q of L) if (q.x0 <= x1 + 8 && q.x1 >= x0 - 8 && q.z0 <= z1 + 8 && q.z1 >= z0 - 8) { on = true; break; } if (!on) continue; }
        const rot = (a.rot || 0) * DEG;
        L.push({ a, v: this.views.get(a._id), er: a.height < 0 ? null : this._er.get(a._id) || null, hill, rank: this.rankOf(a), px: a.pos[0], pz: a.pos[1], c: Math.cos(rot), s: Math.sin(rot), x0, x1, z0, z1 });
      }
    }
    // والأنهار (طرق بستايل الماء على الأرض): مجرى يحفر الأرض تحته — ومنها تُعرف دقّة قناع المجاري وعرض شريط الضفّة المستوي
    let rx0 = Infinity, rx1 = -Infinity, rz0 = Infinity, rz1 = -Infinity; const RV = [];
    if (this.map) for (const r of this.map.roads) {
      if (r.ground !== 'water' || r.level || r.merge || (r.width || 0) < 5.2 || r.points.some((p) => p[1] > 0.05)) continue;
      const hw = r.width / 2 + 6; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of r.points) { x0 = Math.min(x0, p[0] - hw); x1 = Math.max(x1, p[0] + hw); z0 = Math.min(z0, p[2] - hw); z1 = Math.max(z1, p[2] + hw); }
      RV.push({ river: true, r, a: r, v: this.views.get(r._id), rank: this.rankOf(r), x0, x1, z0, z1 });
      rx0 = Math.min(rx0, x0); rx1 = Math.max(rx1, x1); rz0 = Math.min(rz0, z0); rz1 = Math.max(rz1, z1);
    }
    this._lip = RV.length ? Math.max(RIVER_LIP, 1.7 * Math.max(rx1 - rx0, rz1 - rz0) / 1536) : RIVER_LIP;
    for (const q of RV) L.push(q);
    L.sort((p, q) => q.rank - p.rank); this._rel = L; this._rivers = RV;
  }
  /** ارتفاع الأرض من التضاريس التي رتبتها دون below (أو كلها) عند (x,z) */
  _terrain(x, z, below = Infinity) {
    const L = this._rel, o = this._loc; let dip = 0;
    for (let i = 0; i < L.length; i++) {
      const q = L[i]; if (q.rank >= below || x < q.x0 || x > q.x1 || z < q.z0 || z > q.z1) continue;
      if (q.river) { const sh = (q.v || (q.v = this.views.get(q.r._id)) || {}).shape; if (sh && sh.river) { const d = sh.dipAt(x, z); if (d > dip) dip = d; } continue; }   // مجرى نهر: تنخفض الأرض بميل ضفّته
      const v = q.v; if (!v || !v.hy) continue;
      const dx = x - q.px, dz = z - q.pz;
      if (!gridLocate(v.grid, dx * q.c - dz * q.s, dx * q.s + dz * q.c, o)) continue;
      if (q.er && q.er.at(x, z)) continue;                           // مُسح هذا الجزء منها: الأرض هنا ما تحتها
      const hy = v.hy, sm = gridSmoothY(v.grid, hy, dx * q.c - dz * q.s, dx * q.s + dz * q.c);   // سطحٌ ناعم يمرّ برؤوس الشبكة: ميله متّصل فلا ترتجّ السيارة على حدود المثلثات
      return (sm === null ? hy[o.i0] * o.w0 + hy[o.i1] * o.w1 + hy[o.i2] * o.w2 : sm) - dip;
    }
    return -dip;
  }
  /**
   * ارتفاع أرضيّة النفق عند مسافة al من بداية القطعة: منحنى إرميت بين طرفيها بميلين متّصلين مع جارتيها.
   * (المسار قطعٌ مستقيمة، فلو أُخذ الارتفاع خطّياً لانكسر الميل عند كل وصلة وارتجّت السيارة على الطلعة)
   */
  static segY(q, al) { return pathY(q, al); }

  /**
   * جدار النفق الذي النقطة في جوفه: يُحسب من المسار نفسه لا من صناديق — فلا ينشأ «جدار في الهواء» عند منعطفٍ ولا عند منحدر.
   * يملأ out بـ { dx, dz, depth } ويعيده، أو null إن كانت حرّة (أو ليست في نفق).
   */
  tunnelPush(x, z, y, r, out) {
    const t = this.tunnelAt(x, z, y); if (!t || !t.seg || !t.seg.T) return null;
    const T = t.seg.T, G = T.G || {}, Hi = T.D.Hi;
    let ov = Infinity, nx = 0, nz = 0;
    for (const q of T.segs) {
      const rx = x - q.ax, rz = z - q.az, al = rx * q.ux + rz * q.uz;
      if (al < -0.6 || al > q.len + 0.6) continue;
      const ac = rz * q.ux - rx * q.uz; if (Math.abs(ac) > q.ho + 2.5) continue;                 // بعيدةٌ عن هذه القطعة: لا شأن لها بها
      const yb = pathY(q, al, ac);
      if (y < yb + TUNNEL.floor - 0.9 || y > yb + q.Hi + 0.4) continue;         // ليس في ارتفاع جوف هذه القطعة
      const side = ac >= 0 ? 1 : -1, d = Math.abs(ac) + r - q.hi;
      if (d <= 0) return null;                                                   // حرّة في جوف هذه القطعة
      const list = side > 0 ? G.R : G.L, sv = q.s0 + al; let open = false;
      for (const g of list || []) if (sv >= g[0] - 0.01 && sv <= g[1] + 0.01 && !(g[2] < Hi - 0.15)) { open = true; break; }
      if (open) continue;                                                        // الجدار مفتوح هنا (ملتقى نفقين)
      if (d < ov) { ov = d; nx = -side * -q.uz; nz = -side * q.ux; }              // الدفع إلى داخل الجوف
    }
    if (!isFinite(ov) || ov <= 0) return null;
    const o = out || {}; o.dx = nx * ov; o.dz = nz * ov; o.depth = ov; o.nx = nx; o.nz = nz; return o;
  }
  /** ارتفاع الأرض نفسها عند (x,z): 0 في السهل، وسطح التلّ فوق التلال، وقاع الوادي (سالباً) في الأودية (دون الطرق) */
  terrainY(x, z) { return this._rel.length ? this._terrain(x, z) : 0; }
  /** ارتفاع ما تحت طبقةٍ رتبتها rank: ما تُفرش عليه (الطريق والمساحة والتلّ تجلس على ما دونها، وما فوقها يغطّيها) */
  terrainUnder(x, z, rank) { return this._rel.length ? this._terrain(x, z, rank) : 0; }
  /** هل تحت هذه المساحة (في ترتيب الطبقات) تضاريس تتقاطع معها؟ */
  _reliefUnder(e, rank) {
    const R = hyp(e.size[0], e.size[1]) / 2 + 8, x0 = e.pos[0] - R, x1 = e.pos[0] + R, z0 = e.pos[1] - R, z1 = e.pos[1] + R;
    for (const q of this._rel) if (q.rank < rank && q.a !== e && q.x0 <= x1 && q.x1 >= x0 && q.z0 <= z1 && q.z1 >= z0) return true;
    return false;
  }
  /** ارتفاع سطح هذه المساحة نفسها عند (x,z) (للالتقاط بالنقر): سطح التلّ أو الوادي، أو ما فُرشت عليه المسطّحة */
  surfY(e, x, z) {
    const v = this.views.get(e._id); if (!v) return 0;
    if (v.hy) { const rot = (e.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot), dx = x - e.pos[0], dz = z - e.pos[1], o = this._loc; if (gridLocate(v.grid, dx * c - dz * s, dx * s + dz * c, o)) { const sm = gridSmoothY(v.grid, v.hy, dx * c - dz * s, dx * s + dz * c); return sm === null ? v.hy[o.i0] * o.w0 + v.hy[o.i1] * o.w1 + v.hy[o.i2] * o.w2 : sm; } }
    return this.terrainUnder(x, z, this.rankOf(e));
  }
  /** أدنى وأعلى ارتفاع في مجسّم المساحة [lo, hi] */
  spanY(e) { const v = this.views.get(e._id); return (v && v.span) || [Math.min(0, hillH(e)), Math.max(0, hillH(e))]; }
  /** أعلى قمة تلّ في الخريطة (0 إن لم يكن فيها تلال) */
  hillTop() { let t = 0; for (const q of this._rel) if (!q.river && q.v && q.v.span) t = Math.max(t, q.v.span[1]); return t; }
  /** أعمق قاع وادٍ في الخريطة (0 أو سالب) */
  valleyBottom() { let t = 0; for (const q of this._rel) { if (q.river) t = Math.min(t, -0.5); else if (q.v && q.v.span) t = Math.min(t, q.v.span[0]); } return t; }
  /**
   * قاعدة المبنى أو الجدار الواقف على الأرض: أدنى ارتفاع للأرض تحته، فلا يطفو منه شيء فوق منحدر التلّ.
   * (المبنى الذي حُدّد له ارتفاع قاعدة صريح لا يمرّ من هنا.)
   */
  footY(kind, e) {
    if (!this.map || !this._rel.length) return 0;
    if (kind === 'walls') return Math.min(this.terrainY(e.from[0], e.from[1]), this.terrainY(e.to[0], e.to[1]));
    const x = e.pos[0], z = e.pos[e.pos.length - 1], hw = e.size[0] / 2, hd = e.size[2] / 2, rot = (e.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot);
    let y = this.terrainY(x, z);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const lx = sx * hw, lz = sz * hd; y = Math.min(y, this.terrainY(x + lx * c + lz * s, z - lx * s + lz * c)); }
    return y;
  }
  /**
   * الجدار يسير على الأرض متوافقاً معها: يميل مع ميلها ويستقيم مع استقامتها. يعيد ارتفاع قاعدته على طوله (rel: فوق أدنى نقطة y0، كل مترين تقريباً)
   * أو null إن كانت الأرض تحته مستوية، أو كان جداراً مستقيماً لا يتبع الأرض ("level": true، رُسم مع Shift)، أو نفقاً
   */
  wallProfile(e) {
    if (e.tunnel || e.level || !this._rel.length) return null;
    const f = wallFrame(e), n = Math.max(1, Math.min(200, Math.ceil(f.len / 2))), ys = new Array(n + 1); let lo = Infinity, hi = -Infinity;
    for (let i = 0; i <= n; i++) { const t = i / n, y = this.terrainY(e.from[0] + (e.to[0] - e.from[0]) * t, e.from[1] + (e.to[1] - e.from[1]) * t); ys[i] = y; if (y < lo) lo = y; if (y > hi) hi = y; }
    if (hi - lo < 0.02) return null;
    return { n, rel: ys.map((y) => y - lo), y0: lo, rise: hi - lo };
  }
  /** ارتفاع الأرض أو سطح الطريق عند (x,z). yMax لتجاهل الجسور الأعلى */
  /**
   * أعلى أرض عند (x,z) لا تتجاوز yMax. yBase (اختياري): قاعدة من يسأل (سيارة، ماشٍ، جسم، كاميرا) — بلاطة الجسر أرضٌ له
   * إن كان عند مستواها فقط، لا تحتها: فمن تحت الجسر لا يُرفع إلى سطحه ما دامت البلاطة (سماكتها DECK_T) فوقه
   */
  groundY(x, z, yMax = Infinity, yBase) {
    const T0 = this.terrainY(x, z); let T = T0, fUp = Infinity;
    const roads = this.R, yM = yBase === undefined ? yMax : Math.min(yMax, yBase + DECK_T + 0.15);
    let best = -Infinity;
    for (let i = 0; i < roads.length; i++) {
      const v = this.views.get(roads[i]._id); if (!v || !v.shape || v.shape.merged || v.shape.river) continue;       // المدمج بالمساحة: أرضه أرضها نفسها (والنهر: مجراه من الأرض)
      const h = v.shape.heightAt(x, z, yM); if (h !== null && h > best && !(roads[i].erase && this.erasedAt(roads[i], x, z)) && !(this.tuns.length && this.tunnelAt(x, z, h - 0.05))) best = h;   // (ما مرّ في جوف نفق من طريق لا وجود له)
    }
    // النفق: من كان فيه (تحت سطحه الأعلى) أرضُه أرضيةُ النفق — والأرضُ التي يخترقها النفق أو تغطّيه (التلّ فوقه، الرمل حوله) ليست أرضاً له.
    // ومن كان فوقه فسطحُ النفق أرضٌ له إن برز عن الأرض
    if (this.tuns.length) {
      // قطعتان متجاورتان تتداخلان عند الوصلة؛ أرضيّة النقطة من القطعة التي تحتويها حقّاً لا من جارتها الممتدّة فوقها (وإلا نشأت عتبة تُرتجّ عليها السيارة على الطلعة)
      let fIn = -Infinity, fOut = -Infinity;
      for (let t = this._tunAt(x, z); t; t = this._tunAt(x, z, this._tI + 1)) {
        if (yMax < t.top - 0.05 && !this._above(t, x, z)) {                  // (من كان فوقه فظهره أرضٌ صلبة له، مهما نزل ارتفاع سؤاله عنه)
          if (T > t.F - 0.8) T = -Infinity;
          if (t.F <= yMax + 0.6) { if (this._tOv <= 0.001) { if (t.F > fIn) fIn = t.F; } else if (t.F > fOut) fOut = t.F; }
          else if (t.F < fUp) fUp = t.F;
        } else if (t.top > best) best = t.top;
      }
      const pick = fIn > -Infinity ? fIn : fOut;
      if (pick > best) best = pick;
    }
    const g = Math.max(T, best);
    // لا شيء تحت yMax هنا: من كان تحت أرضيّة نفقٍ بقليل (على طلعته السريعة ترتفع أرضيّته بين إطارين أكثر من نافذة السؤال) فأقرب أرضٍ له
    // أرضيّته تلك — لا الأرض التي فوق النفق (كانت تُعاد هي، فتُرفع السيارة من جوف النفق إلى ظهر التلّ في إطارٍ واحد)
    return g === -Infinity ? (fUp < Infinity ? fUp : T0) : g;
  }
  /** (للتوافق مع ما سبق: لم يعد في الخريطة ما يظهر في المحرّر وحده) */
  setEditOnly(on) { this._edit = on; }
  /** أخفض بطن بلاطة جسر فوق الارتفاع y عند (x,z)، أو Infinity (الردم تحت DECK_H صلبٌ إلى الأرض: لا بطن له) */
  ceilY(x, z, y) {
    let best = Infinity;
    for (const r of this.R) {
      const v = this.views.get(r._id); if (!v || !v.shape || v.shape.merged) continue;
      const h = v.shape.heightAt(x, z); if (h !== null && h - v.shape.lift - this._terr(x, z) >= DECK_H && h - DECK_T >= y - 0.05 && h - DECK_T < best && !(this.tuns.length && this.tunnelAt(x, z, h - 0.05))) best = h - DECK_T;
    }
    if (this.tuns.length) for (let t = this._tunAt(x, z); t; t = this._tunAt(x, z, this._tI + 1)) { const u = t.y0 + t.f.Hi; if (y > t.F - 1 && u >= y - 0.05 && u < best && !this._above(t, x, z)) best = u; }   // سقف النفق لمن بداخله
    return best;
  }
  /** يُظهر كل عنصر أو يُخفيه بحسب hideFn (يضعها المحرّر لإخفاء الطبقات أثناء التحرير؛ اللعبة لا تضعها)، وأجزاءه بحسب partFn */
  applyHide() { for (const v of this.views.values()) if (v.obj) { v.obj.visible = !(this.hideFn && this.hideFn(v.e, v.kind)); this._partVis(v); } }
  /** أجزاء العنصر (userData.part) التي يطلب partFn إخفاءها — جدار النفق وسقفه أثناء التحرير ليُرى شارعه (اللعبة لا تضعها) */
  _partVis(v) { const f = this.partFn; if (!f && !v._partHid) return; let any = false; for (const c of v.obj.children) { const p = c.userData && c.userData.part; if (!p) continue; const h = !!(f && f(v.e, v.kind, p)); c.visible = !h; any = any || h; } v._partHid = any; }
  /** معرّفات الأنفاق التي في جوفها جسمٌ قدماه على ارتفاع y عند (x,z) — في الملتقى قد تكون أكثر من نفق (out: Set يُعاد استعماله) */
  tunnelsAt(x, z, y, out) {
    const S = out || new Set(); S.clear();
    if (this.tuns.length) for (let t = this._tunAt(x, z); t; t = this._tunAt(x, z, this._tI + 1)) if (y > t.F - 0.7 && y < t.y0 + t.f.Hi) S.add(t.e._id);
    return S;
  }
  // ---- علاقة السيارة بالنفق تتبع طريقها، لا ارتفاعها ----
  // «أفي جوف النفق هي أم على ظهره؟» كان يُجاب من ارتفاعها وحده: أدنى من سطحه الداخليّ فهي في جوفه. فالتي تنحدر على كثيبٍ شديد يبرز منه ظهر النفق
  // يكون أنفها المائل عند ملمس الظهر أدنى من سقف النفق (بلاطته 80 سم)، فتُحسب مقدّمتها «تحت السقف» فيدفعها السقف كلَّها إلى الجوف: تخترق ظهر النفق.
  // فالجواب الآن من طريقها: كل سيارةٍ تحمل معها قائمة الأنفاق التي هي فوقها (V.ov). من صار فوق نفقٍ (على الرمل الذي يغطّيه، أو على ظهره، أو طائراً فوقه)
  // بقي فوقه ما دام في مسقطه: ظهرُه أرضٌ صلبة له مهما نزل ارتفاعه أو مال أنفه أو قلّت إطاراته، ولا يكون سقفاً فوقه ولا جوفاً له. ولا يُدخل إلى الجوف إلا من فوهة.
  // ويُعرف الموضع من النفق بطوله أيضاً (s) لا باسمه وحده: نفقٌ يلتفّ فوق نفسه تكون السيارة فوق طبقةٍ منه وفي جوف أخرى
  static tunState() { return { n: 0, id: ['', '', '', '', '', '', '', ''], s: new Float64Array(8), x: 0, z: 0, bs: 0 }; }
  /** يبدأ أسئلة سيارةٍ حالتها V عند (x,z) — ما بعده من groundY و ceilY و boreAt يُجاب لها هي. ask(null): انتهت أسئلتها. (من نُقلت من مكانها تُعرف علاقتها من جديد) */
  ask(V, x, z) {
    if (!V) { this._ask = null; return; }
    const A = V.ov || (V.ov = World.tunState()); if (A.n && hyp(x - A.x, z - A.z) > 12) A.n = 0;
    this._ask = A;
  }
  /** (القطعة t الناتجة من _tunAt الآن، عند (x,z)) أهي من نفقٍ السائلُ فوقه؟ */
  _above(t, x, z) {
    const A = this._ask; if (A === null || A.n === 0) return false;
    const r = 2 * t.f.ho + 2 + hyp(x - A.x, z - A.z), id = t.e._id;
    for (let i = 0; i < A.n; i++) if (A.id[i] === id && Math.abs(A.s[i] - this._tS) < r) return true;
    return false;
  }
  /**
   * بعد كل خطوة: أيّ نفقٍ صارت في جوفه (V.bore)، وأيّ الأنفاق هي فوقها (V.ov)؟ (x,z) وسطها، و y ارتفاع قدميها وزيادةٌ يسيرة. wide: الجوف بسماكة جداريه (لجسمٍ يتقلّب)
   * النفق الذي كانت في جوفه يبقى جوفها ما دامت بين جدرانه مهما كان ارتفاعها، والذي كانت فوقه تبقى فوقه؛ وما دخلت مسقطه الآن فبارتفاعها عنده
   */
  follow(V, x, z, y, wide = false) {
    const A = V.ov || (V.ov = World.tunState()), was = V.bore == null ? null : V.bore, I = this._fi || (this._fi = ['', '', '', '', '', '', '', '']), S = this._fs || (this._fs = new Float64Array(8));
    let bore = null, bs = 0, held = false, hs = 0, m = 0; const ask = this._ask; this._ask = was === null ? A : null;
    for (let t = this._tunAt(x, z); t; t = this._tunAt(x, z, this._tI + 1)) {
      const id = t.e._id, s = this._tS;
      if (!this._above(t, x, z)) {
        const c = t.y0 + t.f.Hi;
        if (y > t.F - 0.7 && y < c) { if (bore === null) { bore = id; bs = s; } continue; }
        if (id === was && (wide || this._tAc <= t.f.hi) && Math.abs(s - A.bs) < 2 * t.f.ho + 2 + hyp(x - A.x, z - A.z)) { held = true; hs = s; continue; }
        if (y < c) continue;                                                   // تحت أرضيّته
      }
      if (m < 8) { I[m] = id; S[m++] = s; }
    }
    this._ask = ask;
    if (bore === null && held) { bore = was; bs = hs; }
    V.bore = bore; A.bs = bs; A.x = x; A.z = z; A.n = bore === null ? m : 0;
    for (let i = 0; i < A.n; i++) { A.id[i] = I[i]; A.s[i] = S[i]; }
    return bore;
  }
  /** ينقل العلاقة من حالةٍ إلى حالة (السيارة نفسها بين القيادة والصدمة) */
  sameTun(V, U) { const A = V.ov || (V.ov = World.tunState()), B = U.ov; V.bore = U.bore == null ? null : U.bore; A.n = 0; if (!B) return; A.n = B.n; A.x = B.x; A.z = B.z; A.bs = B.bs; for (let i = 0; i < B.n; i++) { A.id[i] = B.id[i]; A.s[i] = B.s[i]; } }
  /** سقف جوف النفق الذي كانت السيارة فيه (V.bore)، عند (x,z) — مهما كان ارتفاعها الآن؛ أو null إن خرجت النقطة من بين جدرانه */
  boreRoof(V, x, z) {
    if (V.bore == null || !this.tuns.length) return null; const A = V.ov;
    for (let t = this._tunAt(x, z); t; t = this._tunAt(x, z, this._tI + 1)) if (t.e._id === V.bore && this._tAc <= t.f.hi && (!A || Math.abs(this._tS - A.bs) < 2 * t.f.ho + 2 + hyp(x - A.x, z - A.z))) return t.y0 + t.f.Hi;
    return null;
  }
  /** النفق الذي يكون السائل (ask) في جوفه لو كانت قدماه على ارتفاع y عند (x,z)، أو null */
  boreAt(x, z, y) {
    if (this.tuns.length) for (let t = this._tunAt(x, z); t; t = this._tunAt(x, z, this._tI + 1)) if (y > t.F - 0.7 && y < t.y0 + t.f.Hi && !this._above(t, x, z)) return t;
    return null;
  }
  /** النفق الذي بداخله جسمٌ قدماه على ارتفاع y عند (x,z)، أو null */
  tunnelAt(x, z, y) {
    if (this.tuns.length) for (let t = this._tunAt(x, z); t; t = this._tunAt(x, z, this._tI + 1)) if (y > t.F - 0.7 && y < t.y0 + t.f.Hi) return t;
    return null;
  }
  /** ارتفاع سطح الردم الذي تقع فيه النقطة (طريق مرتفع دون DECK_H، صلبٌ من سطحه إلى الأرض)، أو null */
  fillAt(x, z, y) {
    for (const r of this.R) {
      const v = this.views.get(r._id); if (!v || !v.shape || v.shape.river) continue;
      const h = v.shape.heightAt(x, z), ry = h === null ? 0 : h - v.shape.lift - this._terr(x, z);
      if (h !== null && ry > 0.08 && ry < DECK_H && y < h && !(this.tuns.length && this.tunnelAt(x, z, h - 0.05))) return h;
    }
    return null;
  }
  /** بلاطة الجسر التي يقع فيها الارتفاع y عند (x,z): { top, bot } أو null */
  slabAt(x, z, y) {
    for (const r of this.R) {
      const v = this.views.get(r._id); if (!v || !v.shape || v.shape.river) continue;
      const h = v.shape.heightAt(x, z, y + DECK_T); if (h !== null && h > y && h - DECK_T < y && h > 0.5 && !(this.tuns.length && this.tunnelAt(x, z, h - 0.05))) return { top: h, bot: h - DECK_T };
    }
    return null;
  }
  /**
   * نوع السطح تحت النقطة: 'road:<النوع>' إن كانت على طريق، أو مفتاح من GROUNDS (رمل، عشب...)، أو 'none' فوق مبنى أو منحدر.
   * y: ارتفاع الجسم الواقف هناك (حتى لا يُحسب الجسر الذي فوقه ولا الأرض التي تحت الجسر)
   */
  /** ركن فم الفرع المستدير عند (x,z) إن وُجد: { road: الفرع، key } — تمسحه الممحاة */
  cornerAt(x, z) {
    for (const r of this.R) { const v = this.views.get(r._id), F = v && v.jun && v.jun.fillets; if (F) for (const f of F) if (inCorner(f, x, z)) return { road: f.road || r, key: f.key }; }
    return null;
  }
  /** ما يظهر على الأرض عند (x,z) لجسم قدماه على ارتفاع y: طريق أو مساحة، الأعلى رتبةً (والطريق المرتفع أو الجسر لمن فوقه) */
  topAt(x, z, y = 0) {
    const m = this.map; if (!m) return null;
    const tn = this.tunnelAt(x, z, y); if (tn) return { kind: 'tunnel', e: tn.e };     // في النفق: أرضيته هي السطح، لا ما حوله ولا ما فوقه
    let road = null, rr = -1, rh = 0, rs = null;
    // ركنا فم الفرع المستديران: أسفلت الفرع (ما يُرسم هو ما يُقاد عليه — لا رملٌ يُبطئ السيارة ويثير الغبار على زاويةٍ مرصوفة)
    for (const r of this.R) {
      const v = this.views.get(r._id), F = v && v.jun && v.jun.fillets; if (!F || !F.length) continue;
      for (const f of F) if (inCorner(f, x, z) && Math.abs(y - this.terrainY(x, z)) < 1.2) return { kind: 'roads', e: r, shape: v.shape };
    }
    for (const r of this.R) {
      const v = this.views.get(r._id); if (!v || !v.shape) continue;
      const h = v.shape.heightAt(x, z, y + 0.6); if (h === null || h <= y - 0.6) continue;
      if (r.erase && this.erasedAt(r, x, z)) continue;                 // مُسح هذا الجزء من الطريق
      const k = this.rankOf(r); if (k > rr) { rr = k; road = r; rh = h; rs = v.shape; }
    }
    const ty = this.terrainY(x, z), a = y > ty + 0.5 ? null : this.areaAt(x, z);
    if (road && (!a || rh > ty + 0.3 || rr > this.rankOf(a))) return { kind: 'roads', e: road, shape: rs };
    return a ? { kind: 'areas', e: a } : null;
  }
  surfaceAt(x, z, y = 0, info) {                          // info (اختياري): يُملأ info.color بلون التلوين الخاص لذلك السطح إن وُجد
    const m = this.map; if (info) { info.color = null; info.lift = 0; } if (!m) return 'none';
    const t = this.topAt(x, z, y);
    // كم يعلو السطح المرسوم هنا عن أرض الحركة: الطبقات (الطرق والمساحات) تُرسم مرفوعةً بحسب رتبتها لئلا تتنازع على العمق (layerY: 1.2 سم ثم 2 مم
    // لكل رتبة — 5.5 سم لطريقٍ رتبته 22)، وأرضيّة النفق وأرض العالم بلا رفع. من يرسم سيارةً على الأرض يرفعها بهذا المقدار، فلا تغوص عجلاتها في السطح
    if (info && t && t.kind !== 'tunnel') info.lift = layerY(this.rankOf(t.e));
    if (t && t.kind === 'tunnel') { if (info) info.color = t.e.floorColor || null; return tunnelFloor(t.e.floor); }
    if (t && t.kind === 'roads') {
      const r = t.e;
      if (t.shape && t.shape.river) { const L = t.shape.locate(x, z); if (L && t.shape.hw - Math.abs(L.d) < t.shape.bank - 0.4) { const k = this.groundKeyAt(x, z); return GROUNDS[k] && k !== 'water' ? k : 'sand'; } }   // ضفّة النهر الجافّة: أرضٌ لا ماء
      if (r.ground && GROUNDS[r.ground]) { if (info) info.color = r.color || null; return r.ground; } return 'road:' + r.type;
    }
    if (t) { if (info) info.color = t.e.color || null; return t.e.road && ROAD_PRESETS[t.e.road] ? 'road:' + (ROAD_PRESETS[t.e.road].type || 'asphalt') : (GROUNDS[t.e.type] ? t.e.type : 'grass'); }
    if (y > this.terrainY(x, z) + 0.5) return 'none';
    const w = m.world, out = Math.abs(x) > w.size[0] / 2 || Math.abs(z) > w.size[1] / 2;
    const key = out && GROUNDS[w.outside] ? w.outside : (GROUNDS[w.ground] ? w.ground : 'grass');
    if (info && key === w.ground) info.color = w.groundColor || null;
    return key;
  }
  /** عمق الماء عند (x,z) بالمتر، أو 0 إن لم يكن هناك ماء ظاهر هناك */
  waterAt(x, z, y = 0) {
    const t = this.topAt(x, z, y); if (!t || t.kind === 'tunnel') return 0;
    if (t.kind === 'roads') {
      if (t.e.ground !== 'water') return 0;
      const L = t.shape.locate(x, z); if (!L) return 0;
      const RB = t.shape.river ? t.shape.bank - 0.25 : 0, hw = t.shape.hw - RB, e = hw - Math.abs(L.d), tt = Math.min(1, Math.max(0, e / waterBank(hw, t.e.edge !== 'sharp')));   // (النهر: الماء يبدأ عند قدم ضفّته)
      return WATER_DEPTH * tt * tt * (3 - 2 * tt);
    }
    const a = t.e; if (a.type !== 'water' || (a.road && ROAD_PRESETS[a.road])) return 0;
    return Math.max(0, waterDepthAt(a, x, z));
  }
  /** نوع الأرض تحت المساحة عند (x,z): أعلى مساحة أدنى منها رتبةً، وإلا أرض العالم */
  _under(e, x, z) {
    const r0 = this.rankOf(e); let top = null, tr = -1;
    for (const a of this.A) { if (a === e || !this.inArea(a, x, z)) continue; const r = this.rankOf(a); if (r < r0 && r > tr) { tr = r; top = a; } }
    if (top) return top.road && ROAD_PRESETS[top.road] ? 'asphalt' : top.type;
    const w = this.map.world, out = Math.abs(x) > w.size[0] / 2 || Math.abs(z) > w.size[1] / 2;
    return out && GROUNDS[w.outside] ? w.outside : w.ground;
  }
  /**
   * هل تختلط حدود المساحة بما تحتها؟ edge: 'soft' نعم، 'sharp' لا، وبلا قيمة تلقائياً: حيث تقع على أرض رخوة (رمل، تراب)
   * أو كانت هي رخوة فوق أرض غيرها، كما تذوب حافة الطريق المرصوف في الرمل. الماء ونماذج الطرق حادّة دائماً
   */
  areaSoft(e) {
    if (e.edge === 'sharp' || (e.road && ROAD_PRESETS[e.road]) || e.type === 'water') return false;
    if (e.edge === 'soft') return true;
    const lo = (k) => !!(GROUNDS[k] && GROUNDS[k].loose), me = e.type, rot = (e.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot), hw = e.size[0] / 2 * 0.97, hd = e.size[1] / 2 * 0.97;
    for (const [lx, lz] of [[hw, 0], [-hw, 0], [0, hd], [0, -hd], [hw * 0.7, hd * 0.7], [-hw * 0.7, hd * 0.7], [hw * 0.7, -hd * 0.7], [-hw * 0.7, -hd * 0.7]]) {
      const k = this._under(e, e.pos[0] + lx * c + lz * s, e.pos[1] - lx * s + lz * c);
      if (k !== me && k !== 'water' && (lo(k) || lo(me))) return true;
    }
    return false;
  }
  /**
   * تقاطع التفرّع (كما تُبنى الطرق): طريقٌ ينتهي طرفه على طريقٍ آخر وعلى مستواه فرعٌ منه (ما لم ينتهِ ذاك عليه أيضاً: فهما ملتقى أو تقاطع).
   * الأصل يحتفظ بخطوط وسطه ومساراته كاملةً عبر التقاطع (لا يقطعها فرعه)، ولا ينفتح خطّ حافّته إلا عند فم الفرع (بين ركنيه المستديرين)؛
   * والفرع يبدأ سطحه وخطوطه من حافّة الأصل (قناعٌ يُخفي ما وقع منه على الأصل)، وعند ركنَي فمه قوسان (حافّة مستديرة بخطّها)
   * يعيد { kids: فروعه، mouths: أفواهها على حافّتيه [{ side, s0, s1 }]، fillets: أركان فمه إن كان فرعاً، skips: ما يُترك من خطّي حافّتيه عند الركن، parents }
   */
  _junctions(self) {
    const out = { kids: new Set(), mouths: [], fillets: [], skips: [], parents: [] };
    if (!self || self.merged || self.river) return out;
    // على سطحه: حتى متر ونصف فوقه أو تحته (الطريق الصاعد إلى تلٍّ يرتفع سطحه قبل التلّ بقليل، فيبقى الفرع المرسوم على الأرض تحته بمتر)
    const onIt = (P, C, k) => { const h = P.heightAt(C.x[k], C.z[k], C.y[k] + 2); return h !== null && Math.abs(h - P.lift - C.y[k]) < 1.5; };
    const endsOn = (C, P) => { if (C.closed) return []; const L = []; for (const k of [0, C.N - 1]) if (onIt(P, C, k)) L.push(k); return L; };
    for (const r of this.R) {
      const v = this.views.get(r._id), Q = v && v.shape; if (!Q || Q === self || Q.merged || Q.river || !pavedRoad(r)) continue;
      const qOnS = endsOn(Q, self), sOnQ = endsOn(self, Q);
      if (qOnS.length && !sOnQ.length) {                              // Q فرعٌ من هذا الطريق
        out.kids.add(Q);
        for (const k of qOnS) { const G = this._junGeo(Q, k, self); if (G) out.mouths.push(G.mouth); }
      } else if (sOnQ.length && !qOnS.length) {                       // هذا الطريق فرعٌ من Q
        for (const k of sOnQ) { const G = this._junGeo(self, k, Q); out.parents.push({ P: Q, k }); if (G) { out.fillets.push(...G.fillets); out.skips.push(...G.skips); } }
      }
    }
    return out;
  }
  /** هندسة فم الفرع C عند طرفه k على الأصل P: الركنان المستديران (قوسٌ مماسٌّ لحافّتيهما)، ومدى الفم على حافّة الأصل، وما يُترك من حافّتي الفرع */
  _junGeo(C, k, P) {
    if (!pavedRoad(C.road) || !pavedRoad(P.road)) return null;           // (والطريق ذو الأطراف الناعمة أيضاً: تُحدّ أطرافه عند الفم — road.js)
    if (C.y[k] - (C.tg ? C.tg[k] : 0) >= 0.08) return null;                // على الأرض فقط (لا جسر)
    const ex = C.x[k], ez = C.z[k], L = Math.max(2, Math.min(8, C.total / 3)), q = C.pointAt(k === 0 ? L : C.total - L);
    let ux = q.x - ex, uz = q.z - ez; const ul = hyp(ux, uz); if (ul < 1e-6) return null; ux /= ul; uz /= ul;
    const lo = P.locate(ex, ez, P.hw + 1); if (!lo) return null;
    const pp = P.pointAt(lo.s), tx = pp.tx, tz = pp.tz, pnx = tz, pnz = -tx, cn = ux * pnx + uz * pnz;
    if (Math.abs(cn) < 0.25) return null;                                  // يكاد يوازيه: اندماج لا فم
    const side = cn > 0 ? 1 : -1, ax = pp.x + pnx * side * P.hw, az = pp.z + pnz * side * P.hw, wx = -uz, wz = ux;
    const fillets = [], skips = [], sT = [];
    for (const sg of [1, -1]) {
      const cx = ex + wx * sg * C.hw, cz = ez + wz * sg * C.hw;
      // X: حيث تلتقي حافّة الفرع (cx,cz)+u·t بحافّة الأصل (ax,az)+tp·r
      const den = ux * (-tz) - uz * (-tx); if (Math.abs(den) < 1e-6) return null;
      const bx = ax - cx, bz = az - cz, t = (bx * (-tz) - bz * (-tx)) / den;
      const X = [cx + ux * t, cz + uz * t];
      const dps = (tx * wx + tz * wz) * sg >= 0 ? 1 : -1, dpx = tx * dps, dpz = tz * dps;      // على حافّة الأصل بعيداً عن الفرع من جهة sg
      const cosF = Math.max(-1, Math.min(1, ux * dpx + uz * dpz)), F = Math.acos(cosF);
      if (F > (170 * Math.PI) / 180 || F < (12 * Math.PI) / 180) return null;
      let R = Math.max(2.5, Math.min(15, Math.min(C.hw, P.hw) * 0.8)), d = R / Math.tan(F / 2);
      const dmax = Math.min(Math.max(C.hw, 4) * 2.5, 30); if (d > dmax) { d = dmax; R = d * Math.tan(F / 2); }
      const T1 = [X[0] + ux * d, X[1] + uz * d], T2 = [X[0] + dpx * d, X[1] + dpz * d];
      // قاعدة: الركن لا يُرسم إلا حيث تلتقي حافّة الفرع بحافّة الأصل فعلاً — رأسه X ونقطة تماسّه T2 كلتاهما على حافّة الأصل نفسها
      // (لا على امتداد حافّته المستقيم بعد منعطفه أو بعد نهايته: ذلك كان يرسم مثلّثاً أسود بعيداً في الأرض أمام الفرع ذي الزاوية الحادّة)
      // ولا يُرسم ركنٌ مسحه المستخدم بالممحاة (noCorner في الفرع)
      const key = (k === 0 ? 'a' : 'b') + (sg > 0 ? '+' : '-'), onEdge = (px, pz) => { const l = P.locate(px, pz, P.hw + 3); return !!l && Math.abs(l.dist - P.hw) < 1.5 && (P.closed || (l.s > 0.3 && l.s < P.total - 0.3)); };
      if (!(t > -C.hw && t < Math.max(C.hw, P.hw) * 4) || !onEdge(X[0], X[1]) || !onEdge(T2[0], T2[1]) || (Array.isArray(C.road.noCorner) && C.road.noCorner.includes(key))) {
        skips.push({ k, side: k === 0 ? -sg : sg, len: Math.max(0, Math.min(t, C.hw * 3)) }); continue;
      }
      let bxs = ux + dpx, bzs = uz + dpz; const bl = hyp(bxs, bzs) || 1; bxs /= bl; bzs /= bl;
      const oc = R / Math.sin(F / 2), O = [X[0] + bxs * oc, X[1] + bzs * oc];
      let a1 = Math.atan2(T1[1] - O[1], T1[0] - O[0]), a2 = Math.atan2(T2[1] - O[1], T2[0] - O[0]), da = a2 - a1; da = Math.atan2(Math.sin(da), Math.cos(da));
      fillets.push({ X, T1, T2, O, R, a1, da, side, tile: 0, key, road: C.road });
      // حافّة الفرع من طرفه إلى T1 ليست حافّةً (الركن صار قوساً): جهتها في الفرع — يسار الطريق (+) يمين السائر من طرفه k
      skips.push({ k, side: k === 0 ? -sg : sg, len: Math.max(0, t + d) });
      const l2 = P.locate(T2[0], T2[1], P.hw + 2); if (l2) sT.push(l2.s);
    }
    const mouth = sT.length === 2 ? { side, s0: Math.min(sT[0], sT[1]) - 0.3, s1: Math.max(sT[0], sT[1]) + 0.3 } : { side, s0: lo.s - C.hw, s1: lo.s + C.hw };
    return { mouth, fillets, skips };
  }
  /** قناع الفرع: سطحه (وخطوطه) لا يُرسم حيث يقع على الأصل — فيبقى سطح الأصل وخطوط وسطه ومساراته ظاهرةً عبر التقاطع */
  _junMask(e, J) {
    let m = this._jm.get(e._id);
    const S = [];
    for (const { P, k } of J.parents) {
      const v = this.views.get(e._id), C = v && v.shape; if (!C) continue;
      const pts = [], lim = P.hw + C.hw + 2;
      for (let i = 0; i < P.N; i++) {
        const near = !!C.locate(P.x[i], P.z[i], lim);                  // عيّنات الأصل التي يمرّ الفرع على عرضها (ولو مال عليه بزاوية ضيّقة)
        if (near) pts.push(P.x[i], P.z[i]);
        if ((!near || i === P.N - 1) && pts.length) { if (pts.length >= 4) S.push({ r: Math.max(0.2, P.hw - 0.02), pts: pts.splice(0), butt: true }); else pts.length = 0; }
      }
    }
    if (!S.length) { if (m) { m.dispose(); this._jm.delete(e._id); } return null; }
    if (!m) this._jm.set(e._id, m = new EraseMask(e._id + '#j'));
    m.update(S, 0, 1024); return m;
  }
  shapeOf(road) { const v = this.views.get(road._id); return v ? v.shape : null; }
  viewOf(e) { return this.views.get(e._id); }

  /**
   * الطريق يُفرش على ما تحته في ترتيب الطبقات (drape)، وما فوقه يغطّيه: التلّ الأعلى رتبةً يدفنه، والوادي الأعلى رتبةً يتركه جسراً فوقه.
   * و"level": true طريقٌ مستقيم لا يتبع الأرض (رُسم مع Shift): ارتفاعاته مطلقة، فيعبر المنخفض جسراً ويشقّ التلّ
   */
  _terrOf(r) {
    const rank = this.rankOf(r), up = this._up8;
    return { drape: r.level ? null : (x, z) => up(this._terrain(x, z, rank)), ground: this._terr, lip: this._lip };
  }
  _shape(r) { let v = this.views.get(r._id); if (!v) this.views.set(r._id, v = { kind: 'roads', e: r, obj: null }); v.shape = new RoadShape(r, this._rel.length ? this._terrOf(r) : (r.level ? { drape: null, ground: this._terr } : this._terr), this._host.has(r._id)); v.e = r; return v; }

  _build(kind, e) {
    let v = this.views.get(e._id); if (!v) this.views.set(e._id, v = { kind, e, obj: null });
    v.e = e; v.kind = kind;
    if (v.obj) { disposeObject(v.obj); v.obj = null; }
    let o = null;
    if (kind === 'roads') {
      if (!v.shape) this._shape(e);
      const er = this._mask(e, 'roads'), J = this._junctions(v.shape), jm = er ? null : this._junMask(e, J);
      v.jun = J; v.layer = this.rankOf(e); o = buildRoad(v.shape, { erase: er ? e._id : jm ? jm.id : '', index: this.R.indexOf(e), rank: v.layer, onOtherRoad: this._other, between: this._between, groundAt: this._groundAt, pavedAt: this._paved, terrainAt: (px, pz) => this.terrainY(px, pz), junction: J });
    } else if (kind === 'buildings') {
      o = buildBuilding(e);
      o.position.set(e.pos[0], e.pos.length === 3 ? e.pos[1] : this.footY('buildings', e), e.pos[e.pos.length - 1]); o.rotation.y = (e.rot || 0) * DEG;
      const [w, h, d] = e.size; o.userData.box = new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, h, d / 2));
    } else if (kind === 'walls') {
      const f = wallFrame(e), prof = this.wallProfile(e); v.tun = !!e.tunnel; v.prof = prof;
      const TT = e.tunnel ? this.tunList.find((q) => q.e === e) : null; v.tsig = TT ? TT.sig : null;
      o = e.tunnel ? buildTunnel(e, TT && TT.G) : buildWall(e, prof && prof.rel); o.position.y += prof ? prof.y0 : this.footY('walls', e);
      o.userData.box = new THREE.Box3(new THREE.Vector3(-f.len / 2, 0, -e.thick / 2), new THREE.Vector3(f.len / 2, e.height + (prof ? prof.rise : 0), e.thick / 2));
    } else if (kind === 'areas') {
      const rank = v.layer = this.rankOf(e), under = this._reliefUnder(e, rank), er = this._mask(e, 'areas'), dig = e.height < 0;
      o = buildArea(e, rank, this.areaSoft(e), under ? (x, z) => this._terrain(x, z, rank) : null, er ? { id: dig ? '' : e._id, fade: hillH(e) ? (x, z) => er.fade(x, z) : null } : null, this._coarse ? 0 : undefined); v.hill = hillH(e) !== 0; v.soft = this.areaSoft(e);
      v.coarse = !!(this._coarse && o.userData.grid); if (v.coarse) this._refineLater();
      v.grid = o.userData.grid || null; v.hy = e.type === 'water' && !e.road ? null : o.userData.hy || null; v.span = o.userData.span || null; v.under = under;
      for (const q of this._rel) if (q.a === e && !q.river) { q.v = v; q.er = dig ? null : er; }
      const sp = v.span || [Math.min(0, hillH(e)), Math.max(0, hillH(e))];
      o.userData.box = new THREE.Box3(new THREE.Vector3(-e.size[0] / 2, sp[0], -e.size[1] / 2), new THREE.Vector3(e.size[0] / 2, Math.max(sp[0] + 0.06, sp[1]), e.size[1] / 2));
    } else if (kind === 'objects') {
      o = e.type.startsWith('model:') ? buildModel(e.type.slice(6), e.color) : (buildPrefab(e.type, e) || buildModel('\u0000'));
      const x = e.pos[0], z = e.pos[e.pos.length - 1];
      o.position.set(x, e.pos.length === 3 ? e.pos[1] : this.groundY(x, z), z); o.rotation.y = (e.rot || 0) * DEG;
      if (Array.isArray(e.scale)) o.scale.set(e.scale[0], e.scale[1], e.scale[2]); else o.scale.setScalar(e.scale || 1);
    } else if (kind === 'markers') {
      if (!this.opts.markers) { v.sig = JSON.stringify(e); return v; }
      o = buildMarker(e, e.type === 'bounds' ? (x, z) => this.terrainY(x, z) : this.groundY);   // (خط الحدود على الأرض نفسها، لا على جسر يمرّ فوقها)
    }
    if (o) { o.userData.id = e._id; o.userData.kind = kind; this.layers[kind].add(o); v.obj = o; if (this.hideFn && this.hideFn(e, kind)) o.visible = false; if (this.partFn) this._partVis(v); }
    v.sig = JSON.stringify(e);
    return v;
  }

  /** أعِد بناء عنصر واحد بعد تعديله. للطرق: fast=true أثناء السحب (يُحدَّث الطريق نفسه فقط) */
  refresh(kind, e, fast = false) {
    // أثناء السحب (fast): مجسّمات التضاريس شبكةٌ خام بلا تدقيق — سريعة — ثم تُدقَّق كلها بعد توقّف السحب بلحظة (refineNow)
    const pc = this._coarse; this._coarse = !!fast;
    try { this._refresh(kind, e, fast); } finally { this._coarse = pc; }
  }
  _refineLater() { if (this._rt) clearTimeout(this._rt); this._rt = setTimeout(() => { this._rt = 0; this.refineNow(); }, 350); }
  /** يدقّق مجسّمات التضاريس التي بُنيت خاماً أثناء السحب: «ما يُرسم هو ما يُقاد عليه» */
  refineNow() {
    if (this._rt) { clearTimeout(this._rt); this._rt = 0; }
    let n = 0;
    for (const v of this.views.values()) {
      if (!v.coarse) continue; v.coarse = false;
      const m = v.obj; if (!m || !m.isMesh || !m.userData.grid) continue;
      const g = gridGeometry(m.userData.grid, m.userData.hy, m.userData.tile || 1);
      if (g.userData.fine) { const old = m.geometry; m.geometry = g; old.dispose(); n++; } else g.dispose();
    }
    if (n && this.opts.onRefine) this.opts.onRefine();
    return n;
  }
  _refresh(kind, e, fast = false) {
    this._flat(); this._ranks(); this._relief();
    if (kind === 'roads') {
      const v0 = this.views.get(e._id), wasRiver = !!(v0 && v0.shape && v0.shape.river);
      this._shape(e); this._build(kind, e);
      if (this.tunList.length) { this._tunnels(); this._retun(); }    // طريقٌ التصق بفوهة نفق (أو انفصل عنها، أو تغيّر ستايله): يُعاد النفق بخطوطه
      const isRiver = !!this.views.get(e._id).shape.river;
      if (isRiver || wasRiver) { this._channels(); if (!fast) this._overRiver(e); }       // مجرى النهر تغيّر: قناعه، وما فُرش فوقه
      if (!fast) for (const r of this.R) if (r !== e) this._build('roads', r);
      this.restick();
    } else {
      const v = this.views.get(e._id), was = !!(v && (v.hill || v.relParts)), ob = kind === 'areas' && v ? v.box2 : null, wasTun = !!(v && v.tun);
      if (kind === 'walls' && (e.tunnel || wasTun)) this._tunnels();
      this._build(kind, e);
      if (kind === 'walls' && (e.tunnel || wasTun)) this._retun(e);
      if (kind === 'areas') this._parts(e);                             // وما دُمج فيها: يُبنى معها
      const relP = kind === 'areas' && !!(e.parts && (e.parts.areas || []).some((q) => q.height)); if (kind === 'areas') this.views.get(e._id).relParts = relP;
      if (kind === 'areas' && (was || e.height || relP)) { this._areasOver(e, ob); this.restick(); }    // تغيّر التلّ أو الوادي: ما فوقه من طبقات وما يقف عليه يتبع سطحه
      if (kind === 'areas' || (kind === 'walls' && (e.tunnel || wasTun))) this._cuts();
      if (kind === 'walls' && (e.tunnel || wasTun)) this.restick();      // ما في النفق أو عليه يتبع أرضيته
      if (kind === 'areas' && !fast) this._roadsNear(e, ob);           // أثناء السحب (fast) تُؤجَّل الطرق المجاورة إلى نهايته
      if (kind === 'areas' && !fast) this.relayer();                    // المساحات فوقها وتحتها: تختلط حدودها بها أو تحدّ
    }
  }
  /** الطبقات التي فوق تلٍّ أو وادٍ تغيّر (أو حُذف) وتتقاطع معه تُعاد من الأدنى إلى الأعلى: كلٌّ تجلس على سطحه الجديد */
  _areasOver(e, old) {
    const R = hyp(e.size[0], e.size[1]) / 2 + 8, b = [e.pos[0] - R, e.pos[1] - R, e.pos[0] + R, e.pos[1] + R], r0 = this.rankOf(e);
    if (old) { b[0] = Math.min(b[0], old[0]); b[1] = Math.min(b[1], old[1]); b[2] = Math.max(b[2], old[2]); b[3] = Math.max(b[3], old[3]); }
    const L = this.A.filter((a) => { if (a === e || !(this.rankOf(a) > r0) || this._host.get(a._id) === e) return false; const q = hyp(a.size[0], a.size[1]) / 2 + 8; return a.pos[0] - q <= b[2] && a.pos[0] + q >= b[0] && a.pos[1] - q <= b[3] && a.pos[1] + q >= b[1]; });
    L.sort((p, q) => this.rankOf(p) - this.rankOf(q));
    for (const a of L) { const v = this.views.get(a._id); if (v && (v.hill || v.under || this._reliefUnder(a, this.rankOf(a)))) this._build('areas', a); }
  }
  /** المساحات التي فوق نهرٍ تغيّر (في الترتيب) وتتقاطع معه تُعاد: تُفرش على مجراه الجديد */
  _overRiver(r) {
    const rk = this.rankOf(r), sh = this.shapeOf(r), b = sh && sh.box; if (!b) return;
    const L = this.A.filter((a) => { if (!(this.rankOf(a) > rk)) return false; const q = hyp(a.size[0], a.size[1]) / 2 + 8; return a.pos[0] - q <= b.x1 && a.pos[0] + q >= b.x0 && a.pos[1] - q <= b.z1 && a.pos[1] + q >= b.z0; }).sort((p, q) => this.rankOf(p) - this.rankOf(q));
    for (const a of L) this._build('areas', a);
  }
  /** الأنفاق التي تغيّرت فتحاتها (لأن نفقاً آخر قطعها أو ابتعد عنها) يُعاد بناؤها */
  _retun(skip) {
    for (const T of this.tunList) { if (T.e === skip) continue; const v = this.views.get(T.e._id); if (v && v.obj && v.tsig !== T.sig) this._build('walls', T.e); }
  }
  /** يبني أجزاء المساحة المدمجة فيها (مساحاتها ثم طرقها) */
  _parts(a) {
    const p = a.parts; if (!p) return;
    for (const q of p.areas || []) this._build('areas', q);
    for (const r of p.roads || []) { this._shape(r); this._build('roads', r); }
  }
  /** يعيد بناء عدّة عناصر معاً (تحريك المحدَّد أو تدويره): أثناء السحب تُبنى هي وحدها، وفي النهاية (final) تُعاد الطرق كلها مرّة واحدة */
  refreshMany(items, final = false) {
    let lay = false, hill = false, tun = false; this._flat(); this._ranks(); this._relief(); if (items.some((g) => (g.kind === 'walls' && g.e.tunnel) || (g.kind === 'roads' && this.tunList.length))) this._tunnels();
    for (const { e, kind } of items) {
      if (kind === 'roads') { this._shape(e); if (!final) this._build('roads', e); lay = true; if (this.tunList.length) tun = true; continue; }
      const v = this.views.get(e._id), ob = v ? v.box2 : null; if (v && (v.hill || v.relParts)) hill = true;
      this._build(kind, e);
      if (kind === 'walls' && e.tunnel) { lay = true; tun = true; }
      if (kind === 'areas') {
        this._parts(e);
        const relP = !!(e.parts && (e.parts.areas || []).some((q) => q.height)); this.views.get(e._id).relParts = relP;
        lay = true; if (e.height || relP || (v && (v.hill || v.relParts))) { hill = true; this._areasOver(e, ob); }
        if (final) { const R = hyp(e.size[0], e.size[1]) / 2 + 6, w = this.views.get(e._id); if (w) w.box2 = [e.pos[0] - R, e.pos[1] - R, e.pos[0] + R, e.pos[1] + R]; }
      }
    }
    if (final && lay) this.refreshAllRoads(); else if (lay || hill) this.restick();
    if (lay) this._cuts();
    if (tun) this._retun();
  }
  refreshAllRoads() { this._flat(); this._ranks(); this._relief(); for (const r of this.R) this._shape(r); for (const r of this.R) this._build('roads', r); this._channels(); this.restick(); }
  refreshEnv() { this.env.apply(this.map.world); for (const r of this.R) if (!r.edge) this._build('roads', r); }
  remove(e) {
    this._flat();
    const v = this.views.get(e._id); if (!v) return;
    disposeObject(v.obj); this.views.delete(e._id); { const m = this._er.get(e._id); if (m) { m.dispose(); this._er.delete(e._id); } const jm = this._jm.get(e._id); if (jm) { jm.dispose(); this._jm.delete(e._id); } }
    if (e.parts) for (const q of [...(e.parts.areas || []), ...(e.parts.roads || [])]) { const w = this.views.get(q._id); if (w && !this._host.has(q._id) && !this.map.roads.includes(q) && !this.map.areas.includes(q)) { disposeObject(w.obj); this.views.delete(q._id); } }
    this._ranks(); this._relief();
    if (v.hill || v.relParts) { this.rank.set(e._id, -1); this._areasOver(e, v.box2); this.rank.delete(e._id); this.restick(); }
    if (v.kind === 'areas') { this._roadsNear(e, v.box2); this.relayer(); this._cuts(); } else if (v.tun) { this._cuts(); this._retun(); this.restick(); }
    else if (v.kind === 'roads' && v.shape && v.shape.river) { this._channels(); const L = this.A.filter((a) => { const w = this.views.get(a._id); return w && w.under; }).sort((p, q) => this.rankOf(p) - this.rankOf(q)); for (const a of L) this._build('areas', a); this.restick(); }
  }
  /** بعد تغيير ترتيب المساحات (أو حذف إحداها): يُعاد بناء ما تغيّرت طبقته */
  relayer() {
    if (!this.map) return; this._flat(); this._ranks(); this._relief();
    // تغيّر ترتيب طبقةٍ تضاريسية أو مفروشةٍ على تضاريس: يُعاد بناء كل ما يتبعها من الأدنى إلى الأعلى
    const A = this.A.slice().sort((p, q) => this.rankOf(p) - this.rankOf(q)), dep = (a, v) => v.hill || v.under || this._reliefUnder(a, this.rankOf(a));
    let terr = false;
    for (const a of A) { const v = this.views.get(a._id); if (v && v.layer !== this.rankOf(a) && dep(a, v)) { terr = true; break; } }
    for (const a of A) { const v = this.views.get(a._id); if (v && (v.layer !== this.rankOf(a) || v.soft !== this.areaSoft(a) || (terr && dep(a, v)))) this._build('areas', a); }
    for (const r of this.R) { const v = this.views.get(r._id), mg = this._host.has(r._id) || !!r.merge; if (v && v.shape && (terr || v.layer !== this.rankOf(r) || v.shape.merged !== mg)) { if (terr || v.shape.merged !== mg || this._rel.length) this._shape(r); this._build('roads', r); } }
    if (terr) { this._cuts(); this.restick(); }
  }
  /** الطرق ذات الأطراف التلقائية قرب مساحة تغيّرت (أو حُذفت) تُعاد، لتذوب حوافها حيث صار رمل */
  _roadsNear(a, old) {
    const R = hyp(a.size[0], a.size[1]) / 2 + 6, b = [a.pos[0] - R, a.pos[1] - R, a.pos[0] + R, a.pos[1] + R];
    if (old) { b[0] = Math.min(b[0], old[0]); b[1] = Math.min(b[1], old[1]); b[2] = Math.max(b[2], old[2]); b[3] = Math.max(b[3], old[3]); }
    const v0 = this.views.get(a._id); if (v0) v0.box2 = [a.pos[0] - R, a.pos[1] - R, a.pos[0] + R, a.pos[1] + R];
    for (const r of this.R) {
      const v = this.views.get(r._id); if (!v || !v.shape) continue; const x = v.shape.box;
      if (x.x0 <= b[2] && x.x1 >= b[0] && x.z0 <= b[3] && x.z1 >= b[1]) { const hl = a.height || (v0 && v0.hill) || v.shape.drape; if (r.edge && !hl) continue; if (hl) this._shape(r); this._build('roads', r); }
    }
  }
  /** في الخريطة ماء (يتحرك سطحه وأمواجه فيُرسم المشهد باستمرار) */
  get hasWater() { const m = this.map; return !!m && (this.A.some((a) => a.type === 'water' && !a.road) || this.R.some((r) => r.ground === 'water')); }
  /** الطريق الذي يقف عليه جسم عند (x,z) وقدماه على ارتفاع y، أو null */
  roadUnder(x, z, y) {
    if (!this.map) return null;
    for (const r of this.R) { const v = this.views.get(r._id); if (!v || !v.shape || v.shape.merged) continue; const h = v.shape.heightAt(x, z, y + 0.6); if (h !== null && Math.abs(h - y) < 0.4 && !(this.tuns.length && this.tunnelAt(x, z, h - 0.05))) return v.shape; }
    return null;
  }

  /** يعيد وضع العناصر الملتصقة بالسطح بعد تغيّر الطرق أو التلال */
  restick() {
    if (this.tuns.length || this.map.walls.some((w) => w.tunnel)) { this._tunnels(); this._retun(); }
    for (const e of this.map.buildings) { if (e.pos.length !== 2) continue; const v = this.views.get(e._id); if (v && v.obj) v.obj.position.y = this.footY('buildings', e); }
    for (const e of this.map.walls) {
      const v = this.views.get(e._id); if (!v || !v.obj) continue;
      if (!e.tunnel && !e.level && (v.prof || this._rel.length)) { const p = this.wallProfile(e); if (p || v.prof) { this._build('walls', e); continue; } }   // الجدار الذي يتبع الأرض يُعاد على سطحها الجديد
      v.obj.position.y = (e.y || 0) + this.footY('walls', e);
    }
    for (const e of this.map.objects) {
      if (e.pos.length !== 2) continue; const v = this.views.get(e._id);
      if (v && v.obj) v.obj.position.y = this.groundY(e.pos[0], e.pos[1]);
    }
    if (this.opts.markers) for (const e of this.map.markers) {
      const v = this.views.get(e._id); if (!v || !v.obj) continue;
      if (e.points) this._build('markers', e); else if (e.pos.length === 2) v.obj.position.y = this.groundY(e.pos[0], e.pos[1]);
    }
  }

  /** الإطار المحيط بالعنصر: المركز والحجم والدوران (للتحديد والمقابض والاصطدام) */
  frame(e) {
    const v = this.views.get(e._id); if (!v) return null;
    const kind = v.kind;
    if (kind === 'buildings') return { x: e.pos[0], y: e.pos.length === 3 ? e.pos[1] : this.footY('buildings', e), z: e.pos[e.pos.length - 1], w: e.size[0], h: e.size[1], d: e.size[2], rot: (e.rot || 0) * DEG };
    if (kind === 'walls' && e.tunnel) {
      const p = tunnelPath(e), ho = e.thick / 2, y = (e.y || 0) + this.footY('walls', e); let lo = Infinity, hi = -Infinity; for (const q of p.Y) { if (q < lo) lo = q; if (q > hi) hi = q; }
      if (p.n === 2) { const q = p.seg[0]; return { x: (q.ax + q.bx) / 2, y: y + lo, z: (q.az + q.bz) / 2, w: q.len, h: e.height + hi - lo, d: e.thick, rot: q.ang }; }
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < p.n; i++) { x0 = Math.min(x0, p.X[i]); x1 = Math.max(x1, p.X[i]); z0 = Math.min(z0, p.Z[i]); z1 = Math.max(z1, p.Z[i]); }
      return { x: (x0 + x1) / 2, y: y + lo, z: (z0 + z1) / 2, w: x1 - x0 + 2 * ho, h: e.height + hi - lo, d: z1 - z0 + 2 * ho, rot: 0 };
    }
    if (kind === 'walls') { const f = wallFrame(e), p = v.prof; return { x: f.cx, y: (e.y || 0) + (p ? p.y0 : this.footY('walls', e)), z: f.cz, w: f.len, h: e.height + (p ? p.rise : 0), d: e.thick, rot: f.ang }; }
    if (kind === 'areas') { const sp = this.spanY(e); return { x: e.pos[0], y: sp[0], z: e.pos[1], w: e.size[0], h: Math.max(0.1, sp[1] - sp[0]), d: e.size[1], rot: (e.rot || 0) * DEG }; }
    if ((kind === 'objects' || kind === 'markers') && v.obj && v.obj.userData.box) {
      const o = v.obj, b = o.userData.box, sx = o.scale.x, sy = o.scale.y, sz = o.scale.z, rot = o.rotation.y;
      const cx = (b.min.x + b.max.x) / 2 * sx, cz = (b.min.z + b.max.z) / 2 * sz, s = Math.sin(rot), c = Math.cos(rot);
      return { x: o.position.x + cx * c + cz * s, y: o.position.y + b.min.y * sy, z: o.position.z - cx * s + cz * c, w: (b.max.x - b.min.x) * sx, h: (b.max.y - b.min.y) * sy, d: (b.max.z - b.min.z) * sz, rot, ox: o.position.x, oz: o.position.z };
    }
    return null;
  }

  /** إطار واحد يحيط بالعنصر كله — وبالمساحة المدمجة مع كل ما دُمج فيها: كيانٌ واحد يُحدَّد بإطار واحد (للتحديد والتأشير، لا للمقابض) */
  boxOf(e) {
    const f = this.frame(e); if (!f || !e.parts) return f;
    const c = Math.cos(f.rot), s = Math.sin(f.rot); let x0 = -f.w / 2, x1 = f.w / 2, z0 = -f.d / 2, z1 = f.d / 2, y0 = f.y, y1 = f.y + f.h;
    const put = (x, z) => { const dx = x - f.x, dz = z - f.z, lx = dx * c - dz * s, lz = dx * s + dz * c; if (lx < x0) x0 = lx; if (lx > x1) x1 = lx; if (lz < z0) z0 = lz; if (lz > z1) z1 = lz; };
    for (const q of e.parts.areas || []) {
      const g = this.frame(q); if (!g) continue; const gc = Math.cos(g.rot), gs = Math.sin(g.rot);
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const lx = sx * g.w / 2, lz = sz * g.d / 2; put(g.x + lx * gc + lz * gs, g.z - lx * gs + lz * gc); }
      y0 = Math.min(y0, g.y); y1 = Math.max(y1, g.y + g.h);
    }
    for (const r of e.parts.roads || []) {
      const sh = this.shapeOf(r); if (!sh) continue;
      for (let i = 0; i < sh.N; i += 3) { put(sh.x[i] + sh.nx[i] * sh.hw, sh.z[i] + sh.nz[i] * sh.hw); put(sh.x[i] - sh.nx[i] * sh.hw, sh.z[i] - sh.nz[i] * sh.hw); if (sh.y[i] < y0) y0 = sh.y[i]; if (sh.y[i] > y1) y1 = sh.y[i]; }
    }
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    return { x: f.x + mx * c + mz * s, y: y0, z: f.z - mx * s + mz * c, w: x1 - x0, h: Math.max(0.1, y1 - y0), d: z1 - z0, rot: f.rot };
  }

  stats() {
    let tris = 0, calls = 0;
    this.root.traverse((o) => { if (o.isMesh && o.geometry) { calls++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3; } });
    const m = this.map; return { tris: Math.round(tris), calls, roads: this.R.length, buildings: m.buildings.length, walls: m.walls.length, areas: m.areas.length, objects: m.objects.length, markers: m.markers.length };
  }
}
export { getPrefab };
