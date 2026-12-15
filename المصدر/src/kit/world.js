// العالم: يحوّل ملف الخريطة إلى مشهد ثلاثي الأبعاد، ويجيب عن «ما ارتفاع السطح هنا؟»
// يستعمله المحرّر واللعبتان معاً، فما تراه في المحرّر هو ما يظهر في اللعبة.
import * as THREE from 'three';
import { KINDS, GROUNDS } from './format.js';
import { RoadShape, buildRoad, DECK_H, DECK_T, TUN_H, TUN_ROOF, pavedRoad } from './road.js';
import { buildBuilding, buildWall, buildArea, wallFrame } from './solids.js';
import { registerPrefabs, buildPrefab, getPrefab } from './prefabs.js';
import { LIBRARY } from './library.js';
import { buildModel } from './models.js';
import { buildMarker } from './markers.js';
import { Env } from './env.js';
import { DEG, disposeObject } from './util.js';
import { hillAt, hillMeshAt, hillH, waterDepthAt, WATER_DEPTH, waterBank } from './terrain.js';
import { CUT_U, CUT_MAX, TUN_MAX } from './materials.js';
import { ROAD_PRESETS } from './format.js';

registerPrefabs(LIBRARY, true);

export class World {
  /** opts.markers: أظهِر علامات اللعب (في المحرّر فقط) */
  constructor(scene, opts = {}) {
    this.scene = scene; this.opts = opts; this.cutU = CUT_U;      // قائمة فتحات الأرض التي يرسم منها الظلّ (للفحص)
    // الشارع مطبوع على الأرض؛ وعلى التلّ والوادي يعلوها بضعة سنتيمترات زيادة (مثلثاته ومثلثات الأرض لا تتطابق بين الرؤوس)
    this._terr = (x, z) => { const t = this.terrainY(x, z); return t + 0.08 * Math.min(1, Math.abs(t) / 0.5); };
    this.root = new THREE.Group(); this.root.name = 'map'; scene.add(this.root);
    this.layers = {};
    for (const k of KINDS) { const g = new THREE.Group(); g.name = k; this.root.add(g); this.layers[k] = g; }
    this.env = new Env(scene);
    this.views = new Map(); // _id → { kind, e, obj, shape }
    this.map = null;
    this._other = (x, z, y, self) => {
      for (const r of this.map.roads) {
        const v = this.views.get(r._id); if (!v || v.shape === self) continue;
        const h = v.shape.heightAt(x, z, y + 1.2); if (h !== null && h > y - 1.0) return true;
      }
      return false;
    };
    // طريق مرصوف آخر يغطّي النقطة على ارتفاع الطريق نفسه تقريباً (لحافة الطريق عند التقاء الطرق: حادّة، وتسدّ الفجوة الضيّقة)
    this._paved = (x, z, y, self) => {
      for (const r of this.map.roads) {
        const v = this.views.get(r._id); if (!v || !v.shape || v.shape === self || !pavedRoad(r)) continue;
        const h = v.shape.heightAt(x, z, y + v.shape.lift + 0.35); if (h !== null && h > y + v.shape.lift - 0.35) return true;
      }
      return false;
    };
    this.groundY = this.groundY.bind(this);
    this._groundAt = (x, z) => this.groundKeyAt(x, z);           // نوع الأرض تحت نقطة بلا الطرق (لأطراف الطريق التلقائية)
    this.rank = null;
  }

  /** ترتيب طبقات الطرق والمساحات معاً (الأعلى رتبةً فوق): بـ z إن وُجد، وإلا المساحات بترتيبها ثم الطرق فوقها */
  _ranks() {
    const m = this.map, L = []; if (!m) { this.rank = new Map(); return; }
    m.areas.forEach((a, i) => L.push([a, Number.isFinite(a.z) ? a.z : i, 0, i]));
    m.roads.forEach((r, i) => L.push([r, Number.isFinite(r.z) ? r.z : 1e6 + i, 1, i]));
    L.sort((p, q) => p[1] - q[1] || p[2] - q[2] || p[3] - q[3]);
    this.rank = new Map(L.map((p, k) => [p[0]._id, k]));
  }
  rankOf(e) { if (!this.rank || !this.rank.has(e._id)) this._ranks(); return this.rank.get(e._id) ?? 0; }
  /** المساحة الظاهرة عند (x,z): الأعلى رتبةً (والتلّ الأعلى فوق ما يغطّيه) */
  /** هل النقطة (x,z) داخل شكل المساحة (مستطيلاً أو دائرة، بدورانها)؟ */
  inArea(a, x, z) {
    const dx = x - a.pos[0], dz = z - a.pos[1], rot = (a.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot);
    const lx = dx * c - dz * s, lz = dx * s + dz * c, hw = a.size[0] / 2, hd = a.size[1] / 2;
    return a.shape === 'circle' ? (lx * lx) / (hw * hw || 1) + (lz * lz) / (hd * hd || 1) <= 1 : Math.abs(lx) <= hw && Math.abs(lz) <= hd;
  }
  areaAt(x, z) {
    const m = this.map; if (!m) return null; let top = null, th = -1, tr = -1;
    for (const a of m.areas) {
      if (!this.inArea(a, x, z)) continue;
      // الوادي يغلب المسطّح فوقه (الأرض تنفتح له)، والتلّ الأعلى يغلب ما تحته
      const h0 = a.height ? hillAt(a, x, z) : 0, h = hillH(a) < 0 ? 1e6 + h0 : h0, r = this.rankOf(a);
      if (h > th + 1e-4 || (Math.abs(h - th) <= 1e-4 && r > tr)) { th = h; tr = r; top = a; }
    }
    return top;
  }
  /** نوع الأرض عند (x,z) بلا الطرق: المساحة الظاهرة، وإلا أرض العالم (أو ما خلف حدوده) */
  groundKeyAt(x, z) {
    const a = this.areaAt(x, z); if (a) return a.road && ROAD_PRESETS[a.road] ? 'asphalt' : a.type;
    const w = this.map.world, out = Math.abs(x) > w.size[0] / 2 || Math.abs(z) > w.size[1] / 2;
    return out && GROUNDS[w.outside] ? w.outside : w.ground;
  }

  setMap(map) { this.clear(); this.map = null; this.sync(map); }

  /** يطابق المشهد مع خريطة جديدة ويعيد بناء ما تغيّر فقط (للتراجع والإعادة والاستيراد) */
  sync(map) {
    const old = this.map; this.map = map; this._ranks();
    registerPrefabs(map.prefabs, false);
    let envChanged = false;
    if (!old || JSON.stringify(old.world) !== JSON.stringify(map.world)) { this.env.apply(map.world); envChanged = true; }
    const seen = new Set(), todo = []; let roads = false, areas = false;
    let hills = false;                                     // تغيّر تلّ (أُضيف أو عُدّل أو حُذف): ما فوقه يُعاد إلصاقه بالسطح
    for (const kind of KINDS) for (const e of map[kind]) {
      seen.add(e._id); const v = this.views.get(e._id);
      if (v && v.sig === JSON.stringify(e) && ((kind !== 'areas' && kind !== 'roads') || v.layer === this.rankOf(e))) { v.e = e; continue; }   // الطريق والمساحة يُعادان إن تغيّرت رتبة طبقتهما
      if (kind === 'areas') areas = true;
      if (kind === 'areas' && (e.height || (v && v.hill))) hills = true;
      if (kind === 'roads') roads = true; else todo.push([kind, e]);
    }
    for (const [id, v] of [...this.views]) if (!seen.has(id)) { if (v.kind === 'roads') roads = true; if (v.hill) hills = true; disposeObject(v.obj); this.views.delete(id); }
    if (areas || envChanged) roads = true;                    // أطراف الطرق التلقائية تتبع ما حولها من رمل
    if (roads) { for (const r of map.roads) this._shape(r); for (const r of map.roads) this._build('roads', r); }
    for (const [kind, e] of todo) this._build(kind, e);
    if (areas || envChanged) for (const a of map.areas) { const v = this.views.get(a._id); if (v && v.soft !== this.areaSoft(a)) this._build('areas', a); }   // ما تحت المساحة تغيّر: حدودها تختلط أو تحدّ
    if (roads || hills) this.restick();
    this._cuts();
  }
  /** قائمة الأودية التي تنفتح لها الأرض المسطّحة (CUT_U في الخامات) */
  _cuts() {
    let n = 0; const A = CUT_U.uCutA.value, B = CUT_U.uCutB.value;
    if (this.map) for (const a of this.map.areas) {
      if (n >= CUT_MAX || !(hillH(a) < 0)) continue;
      const rot = (a.rot || 0) * DEG, circ = a.shape === 'circle', k = circ ? 0.9985 : 1;   // الدائرة: حدّ مجسّمها مضلّع داخل الدائرة
      A[n].set(a.pos[0], a.pos[1], Math.cos(rot), Math.sin(rot)); B[n].set(Math.max(0.01, a.size[0] / 2 * k - 0.01), Math.max(0.01, a.size[1] / 2 * k - 0.01), circ ? 1 : 0, 0); n++;
    }
    CUT_U.uCutN.value = n;
    let t = 0; const TA = CUT_U.uTunA.value, TB = CUT_U.uTunB.value;
    if (this.map) for (const r of this.map.roads) {
      const v = this.views.get(r._id), tu = v && v.shape && v.shape.tun; if (!tu) continue;
      for (const c of tu.cut) { if (t >= TUN_MAX) break; TA[t].set(c[0], c[1], c[2], c[6]); TB[t].set(c[3], c[4], c[5], c[7]); t++; }
    }
    CUT_U.uTunN.value = t;
  }
  clear() { for (const v of this.views.values()) disposeObject(v.obj); this.views.clear(); CUT_U.uCutN.value = 0; }
  dispose() { this.clear(); this.scene.remove(this.root); }

  /** ارتفاع الأرض نفسها عند (x,z): 0 في السهل، وارتفاع التلّ فوق التلال، وعمق الوادي (سالباً) في الأودية (دون الطرق) */
  terrainY(x, z) {
    let best = 0, low = 0; const A = this.map ? this.map.areas : null; if (!A) return 0;
    for (let i = 0; i < A.length; i++) { const a = A[i]; if (a.height) { const h = hillMeshAt(a, x, z); if (h > best) best = h; else if (h < low) low = h; } }   // من المثلثات المرسومة
    return best + low;
  }
  /** أعلى قمة تلّ في الخريطة (0 إن لم يكن فيها تلال) */
  hillTop() { let t = 0; if (this.map) for (const a of this.map.areas) if (a.height > 0) t = Math.max(t, hillH(a)); return t; }
  /** أعمق قاع وادٍ في الخريطة (0 أو سالب) */
  valleyBottom() { let t = 0; if (this.map) for (const a of this.map.areas) if (a.height < 0) t = Math.min(t, hillH(a)); return t; }
  /**
   * قاعدة المبنى أو الجدار الواقف على الأرض: أدنى ارتفاع للأرض تحته، فلا يطفو منه شيء فوق منحدر التلّ.
   * (المبنى الذي حُدّد له ارتفاع قاعدة صريح لا يمرّ من هنا.)
   */
  footY(kind, e) {
    if (!this.map || !this.map.areas.some((a) => a.height)) return 0;
    if (kind === 'walls') return Math.min(this.terrainY(e.from[0], e.from[1]), this.terrainY(e.to[0], e.to[1]));
    const x = e.pos[0], z = e.pos[e.pos.length - 1], hw = e.size[0] / 2, hd = e.size[2] / 2, rot = (e.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot);
    let y = this.terrainY(x, z);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const lx = sx * hw, lz = sz * hd; y = Math.min(y, this.terrainY(x + lx * c + lz * s, z - lx * s + lz * c)); }
    return y;
  }
  /** ارتفاع الأرض أو سطح الطريق عند (x,z). yMax لتجاهل الجسور الأعلى */
  /**
   * أعلى أرض عند (x,z) لا تتجاوز yMax. yBase (اختياري): قاعدة من يسأل (سيارة، ماشٍ، جسم، كاميرا) — بلاطة الجسر أرضٌ له
   * إن كان عند مستواها فقط، لا تحتها: فمن تحت الجسر لا يُرفع إلى سطحه ما دامت البلاطة (سماكتها DECK_T) فوقه
   */
  groundY(x, z, yMax = Infinity, yBase) {
    const T = this.terrainY(x, z);
    const roads = this.map.roads, yM = yBase === undefined ? yMax : Math.min(yMax, yBase + DECK_T + 0.15);
    let best = -Infinity, tun = -Infinity;
    for (let i = 0; i < roads.length; i++) {
      const v = this.views.get(roads[i]._id); if (!v || v.shape.merged) continue;       // المدمج بالمساحة: أرضه أرضها نفسها
      const h = v.shape.heightAt(x, z, yM); if (h === null) continue;
      if (h > best) best = h; if (v.shape.tun && h > tun) tun = h;
    }
    // داخل النفق: الأرض فوقه (سقفه أو التلّ) ليست أرضاً لمن تحته — يقف على طريق النفق. وفي الخندق المفتوح لا أرض أصلاً،
    // وحيث تعلو الأرض طريقَ النفق بقليل (أول الخندق) فالطريق محفورٌ فيها
    if (tun > -Infinity && (T > yMax + 0.3 || T < tun + 0.4 || this.inTrench(x, z, T))) return best;
    // تحت الأرض قرب نفقٍ (خارج عرض طريقه، في الصخر حوله): لا يُرفع إلى سطح الأرض فوقه أبداً — أرضه أرض النفق
    if (T > yMax + 0.3 && best === -Infinity) { const g = this.tunnelNear(x, z, yMax); if (g !== null) return g; }
    return Math.max(T, best);
  }
  /** ما يظهر في المحرّر وحده (مسار النفق فوق الأرض): يُخفى في اللعب */
  setEditOnly(on) { this._edit = on; for (const v of this.views.values()) if (v.kind === 'roads' && v.obj) v.obj.traverse((c) => { if (c.userData.editOnly) c.visible = on && !!this.opts.markers; }); }
  /** أرض أقرب نفقٍ تحت yMax حول (x,z) إلى 8 م من حافته، أو null */
  tunnelNear(x, z, yMax) {
    let best = null, bd = Infinity;
    for (const r of this.map.roads) {
      const v = this.views.get(r._id), sh = v && v.shape; if (!sh || !sh.tun) continue;
      const L = sh.locate(x, z, 10); if (!L) continue;
      const d = L.dist, y = L.y + sh.lift;
      if (d < sh.hw + 8 && y <= yMax && d < bd) { bd = d; best = y; }
    }
    return best;
  }
  /** هل الأرض عند (x,z) وارتفاعها T منفتحةٌ في خندق نفق (داخل صناديق فتح الأرض)؟ */
  inTrench(x, z, T) {
    for (const r of this.map.roads) {
      const v = this.views.get(r._id), tu = v && v.shape && v.shape.tun; if (!tu) continue;
      for (const c of tu.cut) {
        const ax = c[3] - c[0], az = c[5] - c[2], L2 = ax * ax + az * az || 1e-9, t = ((x - c[0]) * ax + (z - c[2]) * az) / L2;
        if (t < 0 || t > 1) continue;
        const qx = c[0] + ax * t - x, qz = c[2] + az * t - z, ry = c[1] + (c[4] - c[1]) * t;
        if (qx * qx + qz * qz <= c[6] * c[6] && T > ry - 0.8 && T < ry + c[7]) return true;
      }
    }
    return false;
  }
  /** أخفض بطن بلاطة جسر فوق الارتفاع y عند (x,z)، أو Infinity (الردم تحت DECK_H صلبٌ إلى الأرض: لا بطن له) */
  ceilY(x, z, y) {
    let best = Infinity;
    for (const r of this.map.roads) {
      const v = this.views.get(r._id); if (!v || !v.shape) continue;
      if (v.shape.tun) {                                         // سقف النفق حيث الأرض فوقه
        const h = v.shape.heightAt(x, z, y + 0.5); if (h !== null && h <= y + 0.5 && this.terrainY(x, z) >= h + TUN_H + TUN_ROOF - 0.1 && h + TUN_H >= y - 0.05) best = Math.min(best, h + TUN_H - v.shape.lift);
        continue;
      }
      const h = v.shape.heightAt(x, z); if (h !== null && h - v.shape.lift - (v.shape.drape ? this.terrainY(x, z) : 0) >= DECK_H && h - DECK_T >= y - 0.05 && h - DECK_T < best) best = h - DECK_T;
    }
    return best;
  }
  /** ارتفاع سطح الردم الذي تقع فيه النقطة (طريق مرتفع دون DECK_H، صلبٌ من سطحه إلى الأرض)، أو null */
  fillAt(x, z, y) {
    for (const r of this.map.roads) {
      const v = this.views.get(r._id); if (!v || !v.shape) continue;
      const h = v.shape.heightAt(x, z), ry = h === null ? 0 : h - v.shape.lift - (v.shape.drape ? this.terrainY(x, z) : 0);
      if (h !== null && ry > 0.08 && ry < DECK_H && y < h) return h;
    }
    return null;
  }
  /** بلاطة الجسر التي يقع فيها الارتفاع y عند (x,z): { top, bot } أو null */
  slabAt(x, z, y) {
    for (const r of this.map.roads) {
      const v = this.views.get(r._id); if (!v || !v.shape) continue;
      const h = v.shape.heightAt(x, z, y + DECK_T); if (h !== null && h > y && h - DECK_T < y && h > 0.5) return { top: h, bot: h - DECK_T };
    }
    return null;
  }
  /**
   * نوع السطح تحت النقطة: 'road:<النوع>' إن كانت على طريق، أو مفتاح من GROUNDS (رمل، عشب...)، أو 'none' فوق مبنى أو منحدر.
   * y: ارتفاع الجسم الواقف هناك (حتى لا يُحسب الجسر الذي فوقه ولا الأرض التي تحت الجسر)
   */
  /** ما يظهر على الأرض عند (x,z) لجسم قدماه على ارتفاع y: طريق أو مساحة، الأعلى رتبةً (والطريق المرتفع أو الجسر لمن فوقه) */
  topAt(x, z, y = 0) {
    const m = this.map; if (!m) return null;
    let road = null, rr = -1, rh = 0, rs = null;
    for (const r of m.roads) {
      const v = this.views.get(r._id); if (!v || !v.shape) continue;
      const h = v.shape.heightAt(x, z, y + 0.6); if (h === null || h <= y - 0.6) continue;
      const k = this.rankOf(r); if (k > rr) { rr = k; road = r; rh = h; rs = v.shape; }
    }
    const ty = this.terrainY(x, z), a = y > ty + 0.5 ? null : this.areaAt(x, z);
    if (road && (!a || rh > ty + 0.3 || rr > this.rankOf(a) || (rs.tun && rh < ty - 0.2))) return { kind: 'roads', e: road, shape: rs };   // طريق النفق تحت الأرض: هو السطح لا الرمل فوقه
    return a ? { kind: 'areas', e: a } : null;
  }
  surfaceAt(x, z, y = 0, info) {                          // info (اختياري): يُملأ info.color بلون التلوين الخاص لذلك السطح إن وُجد
    const m = this.map; if (info) info.color = null; if (!m) return 'none';
    const t = this.topAt(x, z, y);
    if (t && t.kind === 'roads') { const r = t.e; if (r.ground && GROUNDS[r.ground]) { if (info) info.color = r.color || null; return r.ground; } return 'road:' + r.type; }
    if (t) { if (info) info.color = t.e.color || null; return t.e.road && ROAD_PRESETS[t.e.road] ? 'road:' + (ROAD_PRESETS[t.e.road].type || 'asphalt') : (GROUNDS[t.e.type] ? t.e.type : 'grass'); }
    if (y > this.terrainY(x, z) + 0.5) return 'none';
    const w = m.world, out = Math.abs(x) > w.size[0] / 2 || Math.abs(z) > w.size[1] / 2;
    const key = out && GROUNDS[w.outside] ? w.outside : (GROUNDS[w.ground] ? w.ground : 'grass');
    if (info && key === w.ground) info.color = w.groundColor || null;
    return key;
  }
  /** عمق الماء عند (x,z) بالمتر، أو 0 إن لم يكن هناك ماء ظاهر هناك */
  waterAt(x, z, y = 0) {
    const t = this.topAt(x, z, y); if (!t) return 0;
    if (t.kind === 'roads') {
      if (t.e.ground !== 'water') return 0;
      const L = t.shape.locate(x, z); if (!L) return 0;
      const hw = t.shape.hw, e = hw - Math.abs(L.d), tt = Math.min(1, Math.max(0, e / waterBank(hw, t.e.edge !== 'sharp')));
      return WATER_DEPTH * tt * tt * (3 - 2 * tt);
    }
    const a = t.e; if (a.type !== 'water' || (a.road && ROAD_PRESETS[a.road])) return 0;
    return Math.max(0, waterDepthAt(a, x, z));
  }
  /** نوع الأرض تحت المساحة عند (x,z): أعلى مساحة أدنى منها رتبةً، وإلا أرض العالم */
  _under(e, x, z) {
    const r0 = this.rankOf(e); let top = null, tr = -1;
    for (const a of this.map.areas) { if (a === e || !this.inArea(a, x, z)) continue; const r = this.rankOf(a); if (r < r0 && r > tr) { tr = r; top = a; } }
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
  shapeOf(road) { const v = this.views.get(road._id); return v ? v.shape : null; }
  viewOf(e) { return this.views.get(e._id); }

  _shape(r) { let v = this.views.get(r._id); if (!v) this.views.set(r._id, v = { kind: 'roads', e: r, obj: null }); v.shape = new RoadShape(r, this._terr); v.e = r; return v; }

  _build(kind, e) {
    let v = this.views.get(e._id); if (!v) this.views.set(e._id, v = { kind, e, obj: null });
    v.e = e; v.kind = kind;
    if (v.obj) { disposeObject(v.obj); v.obj = null; }
    let o = null;
    if (kind === 'roads') {
      if (!v.shape) v.shape = new RoadShape(e, this._terr);
      v.layer = this.rankOf(e); o = buildRoad(v.shape, { index: this.map.roads.indexOf(e), rank: v.layer, onOtherRoad: this._other, groundAt: this._groundAt, pavedAt: this._paved, terrainAt: (px, pz) => this.terrainY(px, pz) });
    } else if (kind === 'buildings') {
      o = buildBuilding(e);
      o.position.set(e.pos[0], e.pos.length === 3 ? e.pos[1] : this.footY('buildings', e), e.pos[e.pos.length - 1]); o.rotation.y = (e.rot || 0) * DEG;
      const [w, h, d] = e.size; o.userData.box = new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, h, d / 2));
    } else if (kind === 'walls') {
      o = buildWall(e); const f = wallFrame(e); o.position.y += this.footY('walls', e);
      o.userData.box = new THREE.Box3(new THREE.Vector3(-f.len / 2, 0, -e.thick / 2), new THREE.Vector3(f.len / 2, e.height, e.thick / 2));
    } else if (kind === 'areas') {
      v.layer = this.rankOf(e); o = buildArea(e, v.layer, this.areaSoft(e)); v.hill = hillH(e) !== 0; v.soft = this.areaSoft(e);
      o.userData.box = new THREE.Box3(new THREE.Vector3(-e.size[0] / 2, Math.min(0, hillH(e)), -e.size[1] / 2), new THREE.Vector3(e.size[0] / 2, Math.max(0.06, hillH(e)), e.size[1] / 2));
    } else if (kind === 'objects') {
      o = e.type.startsWith('model:') ? buildModel(e.type.slice(6), e.color) : (buildPrefab(e.type, e) || buildModel('\u0000'));
      const x = e.pos[0], z = e.pos[e.pos.length - 1];
      o.position.set(x, e.pos.length === 3 ? e.pos[1] : this.groundY(x, z), z); o.rotation.y = (e.rot || 0) * DEG;
      if (Array.isArray(e.scale)) o.scale.set(e.scale[0], e.scale[1], e.scale[2]); else o.scale.setScalar(e.scale || 1);
    } else if (kind === 'markers') {
      if (!this.opts.markers) { v.sig = JSON.stringify(e); return v; }
      o = buildMarker(e, this.groundY);
    }
    if (o) { o.userData.id = e._id; o.userData.kind = kind; this.layers[kind].add(o); v.obj = o; if (kind === 'roads') { const sh = this.opts.markers && this._edit !== false; o.traverse((c) => { if (c.userData.editOnly) c.visible = sh; }); if (v.shape && (v.shape.tun || v._tun)) this._cuts(); v._tun = !!(v.shape && v.shape.tun); } }
    v.sig = JSON.stringify(e);
    return v;
  }

  /** أعِد بناء عنصر واحد بعد تعديله. للطرق: fast=true أثناء السحب (يُحدَّث الطريق نفسه فقط) */
  refresh(kind, e, fast = false) {
    if (kind === 'roads') {
      this._shape(e); this._build(kind, e);
      if (!fast) for (const r of this.map.roads) if (r !== e) this._build('roads', r);
      this.restick();
    } else {
      const v = this.views.get(e._id), was = !!(v && v.hill), ob = kind === 'areas' && v ? v.box2 : null;
      this._build(kind, e);
      if (kind === 'areas' && (was || e.height)) this.restick();    // تغيّر التلّ أو الوادي: ما فوقه يتبع سطحه
      if (kind === 'areas') this._cuts();
      if (kind === 'areas' && !fast) this._roadsNear(e, ob);           // أثناء السحب (fast) تُؤجَّل الطرق المجاورة إلى نهايته
      if (kind === 'areas' && !fast) this.relayer();                    // المساحات فوقها وتحتها: تختلط حدودها بها أو تحدّ
    }
  }
  /** يعيد بناء عدّة عناصر معاً (تحريك المحدَّد أو تدويره): أثناء السحب تُبنى هي وحدها، وفي النهاية (final) تُعاد الطرق كلها مرّة واحدة */
  refreshMany(items, final = false) {
    let lay = false, hill = false;
    for (const { e, kind } of items) {
      if (kind === 'roads') { this._shape(e); if (!final) this._build('roads', e); lay = true; continue; }
      const v = this.views.get(e._id); if (v && v.hill) hill = true;
      this._build(kind, e);
      if (kind === 'areas') {
        lay = true; if (e.height) hill = true;
        if (final) { const R = Math.hypot(e.size[0], e.size[1]) / 2 + 6, w = this.views.get(e._id); if (w) w.box2 = [e.pos[0] - R, e.pos[1] - R, e.pos[0] + R, e.pos[1] + R]; }
      }
    }
    if (final && lay) this.refreshAllRoads(); else if (lay || hill) this.restick();
    if (lay) this._cuts();
  }
  refreshAllRoads() { for (const r of this.map.roads) this._shape(r); for (const r of this.map.roads) this._build('roads', r); this.restick(); }
  refreshEnv() { this.env.apply(this.map.world); for (const r of this.map.roads) if (!r.edge) this._build('roads', r); }
  remove(e) { const v = this.views.get(e._id); if (v) { disposeObject(v.obj); this.views.delete(e._id); if (v.hill) this.restick(); if (v.kind === 'areas') { this._roadsNear(e, v.box2); this.relayer(); this._cuts(); } else if (v._tun) this._cuts(); } }
  /** بعد تغيير ترتيب المساحات (أو حذف إحداها): يُعاد بناء ما تغيّرت طبقته */
  relayer() {
    if (!this.map) return; this._ranks();
    for (const a of this.map.areas) { const v = this.views.get(a._id); if (v && (v.layer !== this.rankOf(a) || v.soft !== this.areaSoft(a))) this._build('areas', a); }
    for (const r of this.map.roads) { const v = this.views.get(r._id); if (v && v.shape && v.layer !== this.rankOf(r)) this._build('roads', r); }
  }
  /** الطرق ذات الأطراف التلقائية قرب مساحة تغيّرت (أو حُذفت) تُعاد، لتذوب حوافها حيث صار رمل */
  _roadsNear(a, old) {
    const R = Math.hypot(a.size[0], a.size[1]) / 2 + 6, b = [a.pos[0] - R, a.pos[1] - R, a.pos[0] + R, a.pos[1] + R];
    if (old) { b[0] = Math.min(b[0], old[0]); b[1] = Math.min(b[1], old[1]); b[2] = Math.max(b[2], old[2]); b[3] = Math.max(b[3], old[3]); }
    const v0 = this.views.get(a._id); if (v0) v0.box2 = [a.pos[0] - R, a.pos[1] - R, a.pos[0] + R, a.pos[1] + R];
    for (const r of this.map.roads) {
      const v = this.views.get(r._id); if (!v || !v.shape) continue; const x = v.shape.box;
      if (x.x0 <= b[2] && x.x1 >= b[0] && x.z0 <= b[3] && x.z1 >= b[1]) { const hl = a.height || (v0 && v0.hill) || v.shape.drape; if (r.edge && !hl) continue; if (hl) this._shape(r); this._build('roads', r); }
    }
  }
  /** في الخريطة ماء (يتحرك سطحه وأمواجه فيُرسم المشهد باستمرار) */
  get hasWater() { const m = this.map; return !!m && (m.areas.some((a) => a.type === 'water' && !a.road) || m.roads.some((r) => r.ground === 'water')); }
  /** الطريق الذي يقف عليه جسم عند (x,z) وقدماه على ارتفاع y، أو null */
  roadUnder(x, z, y) {
    if (!this.map) return null;
    for (const r of this.map.roads) { const v = this.views.get(r._id); if (!v || !v.shape || v.shape.merged) continue; const h = v.shape.heightAt(x, z, y + 0.6); if (h !== null && Math.abs(h - y) < 0.4) return v.shape; }
    return null;
  }

  /** يعيد وضع العناصر الملتصقة بالسطح بعد تغيّر الطرق أو التلال */
  restick() {
    for (const e of this.map.buildings) { if (e.pos.length !== 2) continue; const v = this.views.get(e._id); if (v && v.obj) v.obj.position.y = this.footY('buildings', e); }
    for (const e of this.map.walls) { const v = this.views.get(e._id); if (v && v.obj) v.obj.position.y = (e.y || 0) + this.footY('walls', e); }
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
    if (kind === 'walls') { const f = wallFrame(e); return { x: f.cx, y: (e.y || 0) + this.footY('walls', e), z: f.cz, w: f.len, h: e.height, d: e.thick, rot: f.ang }; }
    if (kind === 'areas') { const H = hillH(e); return { x: e.pos[0], y: Math.min(0, H), z: e.pos[1], w: e.size[0], h: Math.max(0.1, Math.abs(H)), d: e.size[1], rot: (e.rot || 0) * DEG }; }
    if ((kind === 'objects' || kind === 'markers') && v.obj && v.obj.userData.box) {
      const o = v.obj, b = o.userData.box, sx = o.scale.x, sy = o.scale.y, sz = o.scale.z, rot = o.rotation.y;
      const cx = (b.min.x + b.max.x) / 2 * sx, cz = (b.min.z + b.max.z) / 2 * sz, s = Math.sin(rot), c = Math.cos(rot);
      return { x: o.position.x + cx * c + cz * s, y: o.position.y + b.min.y * sy, z: o.position.z - cx * s + cz * c, w: (b.max.x - b.min.x) * sx, h: (b.max.y - b.min.y) * sy, d: (b.max.z - b.min.z) * sz, rot, ox: o.position.x, oz: o.position.z };
    }
    return null;
  }

  stats() {
    let tris = 0, calls = 0;
    this.root.traverse((o) => { if (o.isMesh && o.geometry) { calls++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3; } });
    const m = this.map; return { tris: Math.round(tris), calls, roads: m.roads.length, buildings: m.buildings.length, walls: m.walls.length, areas: m.areas.length, objects: m.objects.length, markers: m.markers.length };
  }
}
export { getPrefab };
