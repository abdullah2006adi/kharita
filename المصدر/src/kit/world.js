// العالم: يحوّل ملف الخريطة إلى مشهد ثلاثي الأبعاد، ويجيب عن «ما ارتفاع السطح هنا؟»
// يستعمله المحرّر واللعبتان معاً، فما تراه في المحرّر هو ما يظهر في اللعبة.
import * as THREE from 'three';
import { KINDS, GROUNDS, TUNNEL, tunnelFloor } from './format.js';
import { RoadShape, buildRoad, DECK_H, DECK_T, pavedRoad } from './road.js';
import { buildTunnel, tunnelFrame } from './tunnel.js';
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
    this.map = null; this.R = []; this.A = []; this.tuns = []; this._host = new Map();
    this._other = (x, z, y, self) => {
      for (const r of this.R) {
        const v = this.views.get(r._id); if (!v || v.shape === self) continue;
        const h = v.shape.heightAt(x, z, y + 1.2); if (h !== null && h > y - 1.0) return true;
      }
      return false;
    };
    // طريق مرصوف آخر يغطّي النقطة على ارتفاع الطريق نفسه تقريباً (لحافة الطريق عند التقاء الطرق: حادّة، وتسدّ الفجوة الضيّقة)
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
  }
  rankOf(e) { if (!this.rank || !this.rank.has(e._id)) this._ranks(); return this.rank.get(e._id) ?? 0; }
  /** المساحة الظاهرة عند (x,z): الأعلى رتبةً (والتلّ الأعلى فوق ما يغطّيه) */
  /** هل النقطة (x,z) داخل شكل المساحة (مستطيلاً أو دائرة، بدورانها)؟ */
  inArea(a, x, z) {
    const dx = x - a.pos[0], dz = z - a.pos[1], rot = (a.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot);
    const lx = dx * c - dz * s, lz = dx * s + dz * c, hw = a.size[0] / 2, hd = a.size[1] / 2;
    return a.shape === 'circle' ? (lx * lx) / (hw * hw || 1) + (lz * lz) / (hd * hd || 1) <= 1 : Math.abs(lx) <= hw && Math.abs(lz) <= hd;
  }
  /** داخل المساحة أو أحد أجزائها المدمجة فيها (للالتقاط بالنقر) */
  inAreaDeep(a, x, z) {
    if (this.inArea(a, x, z)) return true; const p = a.parts; if (!p) return false;
    for (const q of p.areas || []) if (this.inArea(q, x, z)) return true;
    for (const r of p.roads || []) { const v = this.views.get(r._id); if (v && v.shape && v.shape.heightAt(x, z) !== null) return true; }
    return false;
  }
  areaAt(x, z) {
    const m = this.map; if (!m) return null; let top = null, th = -1, tr = -1;
    for (const a of this.A) {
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
    const old = this.map; this.map = map; this._flat(); this._ranks(); this._tunnels();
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
    for (const [id, v] of [...this.views]) if (!seen.has(id)) { if (v.kind === 'roads') roads = true; if (v.hill) hills = true; disposeObject(v.obj); this.views.delete(id); }
    if (areas || envChanged) roads = true;                    // أطراف الطرق التلقائية تتبع ما حولها من رمل
    if (roads) { for (const r of this.R) this._shape(r); for (const r of this.R) this._build('roads', r); }
    for (const [kind, e] of todo) this._build(kind, e);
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
      A[n].set(a.pos[0], a.pos[1], Math.cos(rot), Math.sin(rot)); B[n].set(Math.max(0.01, a.size[0] / 2 * k - 0.01), Math.max(0.01, a.size[1] / 2 * k - 0.01), circ ? 1 : 0, 0); n++;
    }
    CUT_U.uCutN.value = n;
    this._tunnels();
    let t = 0; const TA = CUT_U.uTunA.value, TB = CUT_U.uTunB.value;
    for (const q of this.tuns) { if (t >= TUN_MAX) break; const e = q.e; TA[t].set(e.from[0], q.F, e.from[1], q.f.hi + TUNNEL.wall * 0.5); TB[t].set(e.to[0], q.F, e.to[1], q.f.Hi - TUNNEL.floor + TUNNEL.roof * 0.5); t++; }   // (حتى منتصف سماكة الجدار والسقف: لا يبقى من الأرض خطٌّ على وجهيهما من الداخل)
    CUT_U.uTunN.value = t;
  }
  /** الأنفاق (جدران عليها tunnel) بمقاساتها ومستوياتها: y0 أسفل النفق، F سطح أرضيته، top سطحه الأعلى */
  _tunnels() {
    this.tuns = [];
    if (this.map) for (const e of this.map.walls) { if (!e.tunnel) continue; const f = tunnelFrame(e), y0 = (e.y || 0) + this.footY('walls', e); this.tuns.push({ e, f, y0, F: y0 + TUNNEL.floor, top: y0 + f.H }); }
  }
  /** النفق الذي تقع (x,z) في مسقطه (بجداريه)، مع موضعها فيه: _tAc بُعدها عن محوره. after: للبحث عمّا بعد نفقٍ سابق */
  _tunAt(x, z, from = 0) {
    const L = this.tuns;
    for (let i = from; i < L.length; i++) {
      const f = L[i].f, dx = x - f.cx, dz = z - f.cz, al = dx * f.ux + dz * f.uz; if (al < -f.hl || al > f.hl) continue;
      const ac = dz * f.ux - dx * f.uz; if (ac < -f.ho || ac > f.ho) continue;
      this._tAc = Math.abs(ac); this._tI = i; return L[i];
    }
    return null;
  }
  clear() { for (const v of this.views.values()) disposeObject(v.obj); this.views.clear(); CUT_U.uCutN.value = 0; CUT_U.uTunN.value = 0; this.tuns = []; }
  dispose() { this.clear(); this.scene.remove(this.root); }

  /** ارتفاع الأرض نفسها عند (x,z): 0 في السهل، وارتفاع التلّ فوق التلال، وعمق الوادي (سالباً) في الأودية (دون الطرق) */
  terrainY(x, z) {
    let best = 0, low = 0; const A = this.map ? this.A : null; if (!A) return 0;
    for (let i = 0; i < A.length; i++) { const a = A[i]; if (a.height) { const h = hillMeshAt(a, x, z); if (h > best) best = h; else if (h < low) low = h; } }   // من المثلثات المرسومة
    return best + low;
  }
  /** أعلى قمة تلّ في الخريطة (0 إن لم يكن فيها تلال) */
  hillTop() { let t = 0; if (this.map) for (const a of this.A) if (a.height > 0) t = Math.max(t, hillH(a)); return t; }
  /** أعمق قاع وادٍ في الخريطة (0 أو سالب) */
  valleyBottom() { let t = 0; if (this.map) for (const a of this.A) if (a.height < 0) t = Math.min(t, hillH(a)); return t; }
  /**
   * قاعدة المبنى أو الجدار الواقف على الأرض: أدنى ارتفاع للأرض تحته، فلا يطفو منه شيء فوق منحدر التلّ.
   * (المبنى الذي حُدّد له ارتفاع قاعدة صريح لا يمرّ من هنا.)
   */
  footY(kind, e) {
    if (!this.map || !this.A.some((a) => a.height)) return 0;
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
    const T0 = this.terrainY(x, z); let T = T0;
    const roads = this.R, yM = yBase === undefined ? yMax : Math.min(yMax, yBase + DECK_T + 0.15);
    let best = -Infinity;
    for (let i = 0; i < roads.length; i++) {
      const v = this.views.get(roads[i]._id); if (!v || !v.shape || v.shape.merged) continue;       // المدمج بالمساحة: أرضه أرضها نفسها
      const h = v.shape.heightAt(x, z, yM); if (h !== null && h > best) best = h;
    }
    // النفق: من كان فيه (تحت سطحه الأعلى) أرضُه أرضيةُ النفق — والأرضُ التي يخترقها النفق أو تغطّيه (التلّ فوقه، الرمل حوله) ليست أرضاً له.
    // ومن كان فوقه فسطحُ النفق أرضٌ له إن برز عن الأرض
    if (this.tuns.length) for (let t = this._tunAt(x, z); t; t = this._tunAt(x, z, this._tI + 1)) {
      if (yMax < t.top - 0.05) { if (T > t.F - 0.8) T = -Infinity; if (t.F <= yMax + 0.6 && t.F > best) best = t.F; }
      else if (t.top > best) best = t.top;
    }
    const g = Math.max(T, best);
    return g === -Infinity ? T0 : g;
  }
  /** (للتوافق مع ما سبق: لم يعد في الخريطة ما يظهر في المحرّر وحده) */
  setEditOnly(on) { this._edit = on; }
  /** أخفض بطن بلاطة جسر فوق الارتفاع y عند (x,z)، أو Infinity (الردم تحت DECK_H صلبٌ إلى الأرض: لا بطن له) */
  ceilY(x, z, y) {
    let best = Infinity;
    for (const r of this.R) {
      const v = this.views.get(r._id); if (!v || !v.shape || v.shape.merged) continue;
      const h = v.shape.heightAt(x, z); if (h !== null && h - v.shape.lift - (v.shape.drape ? this.terrainY(x, z) : 0) >= DECK_H && h - DECK_T >= y - 0.05 && h - DECK_T < best) best = h - DECK_T;
    }
    if (this.tuns.length) for (let t = this._tunAt(x, z); t; t = this._tunAt(x, z, this._tI + 1)) { const u = t.y0 + t.f.Hi; if (y > t.F - 1 && u >= y - 0.05 && u < best) best = u; }   // سقف النفق لمن بداخله
    return best;
  }
  /** النفق الذي بداخله جسمٌ قدماه على ارتفاع y عند (x,z)، أو null */
  tunnelAt(x, z, y) {
    if (this.tuns.length) for (let t = this._tunAt(x, z); t; t = this._tunAt(x, z, this._tI + 1)) if (y > t.F - 0.7 && y < t.y0 + t.f.Hi) return t;
    return null;
  }
  /** ارتفاع سطح الردم الذي تقع فيه النقطة (طريق مرتفع دون DECK_H، صلبٌ من سطحه إلى الأرض)، أو null */
  fillAt(x, z, y) {
    for (const r of this.R) {
      const v = this.views.get(r._id); if (!v || !v.shape) continue;
      const h = v.shape.heightAt(x, z), ry = h === null ? 0 : h - v.shape.lift - (v.shape.drape ? this.terrainY(x, z) : 0);
      if (h !== null && ry > 0.08 && ry < DECK_H && y < h) return h;
    }
    return null;
  }
  /** بلاطة الجسر التي يقع فيها الارتفاع y عند (x,z): { top, bot } أو null */
  slabAt(x, z, y) {
    for (const r of this.R) {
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
    const tn = this.tunnelAt(x, z, y); if (tn) return { kind: 'tunnel', e: tn.e };     // في النفق: أرضيته هي السطح، لا ما حوله ولا ما فوقه
    let road = null, rr = -1, rh = 0, rs = null;
    for (const r of this.R) {
      const v = this.views.get(r._id); if (!v || !v.shape) continue;
      const h = v.shape.heightAt(x, z, y + 0.6); if (h === null || h <= y - 0.6) continue;
      const k = this.rankOf(r); if (k > rr) { rr = k; road = r; rh = h; rs = v.shape; }
    }
    const ty = this.terrainY(x, z), a = y > ty + 0.5 ? null : this.areaAt(x, z);
    if (road && (!a || rh > ty + 0.3 || rr > this.rankOf(a))) return { kind: 'roads', e: road, shape: rs };
    return a ? { kind: 'areas', e: a } : null;
  }
  surfaceAt(x, z, y = 0, info) {                          // info (اختياري): يُملأ info.color بلون التلوين الخاص لذلك السطح إن وُجد
    const m = this.map; if (info) info.color = null; if (!m) return 'none';
    const t = this.topAt(x, z, y);
    if (t && t.kind === 'tunnel') { if (info) info.color = t.e.floorColor || null; return tunnelFloor(t.e.floor); }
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
    const t = this.topAt(x, z, y); if (!t || t.kind === 'tunnel') return 0;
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
  shapeOf(road) { const v = this.views.get(road._id); return v ? v.shape : null; }
  viewOf(e) { return this.views.get(e._id); }

  _shape(r) { let v = this.views.get(r._id); if (!v) this.views.set(r._id, v = { kind: 'roads', e: r, obj: null }); v.shape = new RoadShape(r, this._terr, this._host.has(r._id)); v.e = r; return v; }

  _build(kind, e) {
    let v = this.views.get(e._id); if (!v) this.views.set(e._id, v = { kind, e, obj: null });
    v.e = e; v.kind = kind;
    if (v.obj) { disposeObject(v.obj); v.obj = null; }
    let o = null;
    if (kind === 'roads') {
      if (!v.shape) v.shape = new RoadShape(e, this._terr, this._host.has(e._id));
      v.layer = this.rankOf(e); o = buildRoad(v.shape, { index: this.R.indexOf(e), rank: v.layer, onOtherRoad: this._other, groundAt: this._groundAt, pavedAt: this._paved, terrainAt: (px, pz) => this.terrainY(px, pz) });
    } else if (kind === 'buildings') {
      o = buildBuilding(e);
      o.position.set(e.pos[0], e.pos.length === 3 ? e.pos[1] : this.footY('buildings', e), e.pos[e.pos.length - 1]); o.rotation.y = (e.rot || 0) * DEG;
      const [w, h, d] = e.size; o.userData.box = new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, h, d / 2));
    } else if (kind === 'walls') {
      o = e.tunnel ? buildTunnel(e) : buildWall(e); const f = wallFrame(e); o.position.y += this.footY('walls', e); v.tun = !!e.tunnel;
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
    if (o) { o.userData.id = e._id; o.userData.kind = kind; this.layers[kind].add(o); v.obj = o; }
    v.sig = JSON.stringify(e);
    return v;
  }

  /** أعِد بناء عنصر واحد بعد تعديله. للطرق: fast=true أثناء السحب (يُحدَّث الطريق نفسه فقط) */
  refresh(kind, e, fast = false) {
    this._flat();
    if (kind === 'roads') {
      this._shape(e); this._build(kind, e);
      if (!fast) for (const r of this.R) if (r !== e) this._build('roads', r);
      this.restick();
    } else {
      const v = this.views.get(e._id), was = !!(v && v.hill), ob = kind === 'areas' && v ? v.box2 : null, wasTun = !!(v && v.tun);
      this._build(kind, e);
      if (kind === 'areas') this._parts(e);                             // وما دُمج فيها: يُبنى معها
      if (kind === 'areas' && (was || e.height)) this.restick();    // تغيّر التلّ أو الوادي: ما فوقه يتبع سطحه
      if (kind === 'areas' || (kind === 'walls' && (e.tunnel || wasTun))) this._cuts();
      if (kind === 'walls' && (e.tunnel || wasTun)) this.restick();      // ما في النفق أو عليه يتبع أرضيته
      if (kind === 'areas' && !fast) this._roadsNear(e, ob);           // أثناء السحب (fast) تُؤجَّل الطرق المجاورة إلى نهايته
      if (kind === 'areas' && !fast) this.relayer();                    // المساحات فوقها وتحتها: تختلط حدودها بها أو تحدّ
    }
  }
  /** يبني أجزاء المساحة المدمجة فيها (مساحاتها ثم طرقها) */
  _parts(a) {
    const p = a.parts; if (!p) return;
    for (const q of p.areas || []) this._build('areas', q);
    for (const r of p.roads || []) { this._shape(r); this._build('roads', r); }
  }
  /** يعيد بناء عدّة عناصر معاً (تحريك المحدَّد أو تدويره): أثناء السحب تُبنى هي وحدها، وفي النهاية (final) تُعاد الطرق كلها مرّة واحدة */
  refreshMany(items, final = false) {
    let lay = false, hill = false; this._flat();
    for (const { e, kind } of items) {
      if (kind === 'roads') { this._shape(e); if (!final) this._build('roads', e); lay = true; continue; }
      const v = this.views.get(e._id); if (v && v.hill) hill = true;
      this._build(kind, e);
      if (kind === 'walls' && e.tunnel) lay = true;
      if (kind === 'areas') {
        this._parts(e);
        lay = true; if (e.height) hill = true;
        if (final) { const R = Math.hypot(e.size[0], e.size[1]) / 2 + 6, w = this.views.get(e._id); if (w) w.box2 = [e.pos[0] - R, e.pos[1] - R, e.pos[0] + R, e.pos[1] + R]; }
      }
    }
    if (final && lay) this.refreshAllRoads(); else if (lay || hill) this.restick();
    if (lay) this._cuts();
  }
  refreshAllRoads() { this._flat(); for (const r of this.R) this._shape(r); for (const r of this.R) this._build('roads', r); this.restick(); }
  refreshEnv() { this.env.apply(this.map.world); for (const r of this.R) if (!r.edge) this._build('roads', r); }
  remove(e) {
    this._flat();
    const v = this.views.get(e._id); if (!v) return;
    disposeObject(v.obj); this.views.delete(e._id);
    if (e.parts) for (const q of [...(e.parts.areas || []), ...(e.parts.roads || [])]) { const w = this.views.get(q._id); if (w && !this._host.has(q._id) && !this.map.roads.includes(q) && !this.map.areas.includes(q)) { disposeObject(w.obj); this.views.delete(q._id); } }
    if (v.hill) this.restick();
    if (v.kind === 'areas') { this._roadsNear(e, v.box2); this.relayer(); this._cuts(); } else if (v.tun) { this._cuts(); this.restick(); }
  }
  /** بعد تغيير ترتيب المساحات (أو حذف إحداها): يُعاد بناء ما تغيّرت طبقته */
  relayer() {
    if (!this.map) return; this._flat(); this._ranks();
    for (const a of this.A) { const v = this.views.get(a._id); if (v && (v.layer !== this.rankOf(a) || v.soft !== this.areaSoft(a))) this._build('areas', a); }
    for (const r of this.R) { const v = this.views.get(r._id), mg = this._host.has(r._id) || !!r.merge; if (v && v.shape && (v.layer !== this.rankOf(r) || v.shape.merged !== mg)) { if (v.shape.merged !== mg) this._shape(r); this._build('roads', r); } }
  }
  /** الطرق ذات الأطراف التلقائية قرب مساحة تغيّرت (أو حُذفت) تُعاد، لتذوب حوافها حيث صار رمل */
  _roadsNear(a, old) {
    const R = Math.hypot(a.size[0], a.size[1]) / 2 + 6, b = [a.pos[0] - R, a.pos[1] - R, a.pos[0] + R, a.pos[1] + R];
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
    for (const r of this.R) { const v = this.views.get(r._id); if (!v || !v.shape || v.shape.merged) continue; const h = v.shape.heightAt(x, z, y + 0.6); if (h !== null && Math.abs(h - y) < 0.4) return v.shape; }
    return null;
  }

  /** يعيد وضع العناصر الملتصقة بالسطح بعد تغيّر الطرق أو التلال */
  restick() {
    if (this.tuns.length || this.map.walls.some((w) => w.tunnel)) this._tunnels();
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
    const m = this.map; return { tris: Math.round(tris), calls, roads: this.R.length, buildings: m.buildings.length, walls: m.walls.length, areas: m.areas.length, objects: m.objects.length, markers: m.markers.length };
  }
}
export { getPrefab };
