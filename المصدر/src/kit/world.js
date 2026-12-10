// العالم: يحوّل ملف الخريطة إلى مشهد ثلاثي الأبعاد، ويجيب عن «ما ارتفاع السطح هنا؟»
// يستعمله المحرّر واللعبتان معاً، فما تراه في المحرّر هو ما يظهر في اللعبة.
import * as THREE from 'three';
import { KINDS, GROUNDS } from './format.js';
import { RoadShape, buildRoad } from './road.js';
import { buildBuilding, buildWall, buildArea, wallFrame } from './solids.js';
import { registerPrefabs, buildPrefab, getPrefab } from './prefabs.js';
import { LIBRARY } from './library.js';
import { buildModel } from './models.js';
import { buildMarker } from './markers.js';
import { Env } from './env.js';
import { DEG, disposeObject } from './util.js';
import { hillAt, hillH, waterDepthAt, WATER_DEPTH } from './terrain.js';
import { ROAD_PRESETS } from './format.js';

registerPrefabs(LIBRARY, true);

export class World {
  /** opts.markers: أظهِر علامات اللعب (في المحرّر فقط) */
  constructor(scene, opts = {}) {
    this.scene = scene; this.opts = opts;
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
    this.groundY = this.groundY.bind(this);
  }

  setMap(map) { this.clear(); this.map = null; this.sync(map); }

  /** يطابق المشهد مع خريطة جديدة ويعيد بناء ما تغيّر فقط (للتراجع والإعادة والاستيراد) */
  sync(map) {
    const old = this.map; this.map = map;
    registerPrefabs(map.prefabs, false);
    if (!old || JSON.stringify(old.world) !== JSON.stringify(map.world)) this.env.apply(map.world);
    const seen = new Set(), todo = []; let roads = false;
    let hills = false;                                     // تغيّر تلّ (أُضيف أو عُدّل أو حُذف): ما فوقه يُعاد إلصاقه بالسطح
    for (const kind of KINDS) for (const e of map[kind]) {
      seen.add(e._id); const v = this.views.get(e._id);
      if (v && v.sig === JSON.stringify(e) && (kind !== 'areas' || v.layer === map.areas.indexOf(e))) { v.e = e; continue; }   // المساحة تُعاد إن تغيّر ترتيبها
      if (kind === 'areas' && (e.height > 0 || (v && v.hill))) hills = true;
      if (kind === 'roads') roads = true; else todo.push([kind, e]);
    }
    for (const [id, v] of [...this.views]) if (!seen.has(id)) { if (v.kind === 'roads') roads = true; if (v.hill) hills = true; disposeObject(v.obj); this.views.delete(id); }
    if (roads) { for (const r of map.roads) this._shape(r); for (const r of map.roads) this._build('roads', r); }
    for (const [kind, e] of todo) this._build(kind, e);
    if (roads || hills) this.restick();
  }
  clear() { for (const v of this.views.values()) disposeObject(v.obj); this.views.clear(); }
  dispose() { this.clear(); this.scene.remove(this.root); }

  /** ارتفاع الأرض نفسها عند (x,z): 0 في السهل، وارتفاع التلّ فوق التلال (دون الطرق) */
  terrainY(x, z) {
    let best = 0; const A = this.map ? this.map.areas : null; if (!A) return 0;
    for (let i = 0; i < A.length; i++) { const a = A[i]; if (a.height > 0) { const h = hillAt(a, x, z); if (h > best) best = h; } }
    return best;
  }
  /** أعلى قمة تلّ في الخريطة (0 إن لم يكن فيها تلال) */
  hillTop() { let t = 0; if (this.map) for (const a of this.map.areas) if (a.height > 0) t = Math.max(t, hillH(a)); return t; }
  /**
   * قاعدة المبنى أو الجدار الواقف على الأرض: أدنى ارتفاع للأرض تحته، فلا يطفو منه شيء فوق منحدر التلّ.
   * (المبنى الذي حُدّد له ارتفاع قاعدة صريح لا يمرّ من هنا.)
   */
  footY(kind, e) {
    if (!this.map || !this.map.areas.some((a) => a.height > 0)) return 0;
    if (kind === 'walls') return Math.min(this.terrainY(e.from[0], e.from[1]), this.terrainY(e.to[0], e.to[1]));
    const x = e.pos[0], z = e.pos[e.pos.length - 1], hw = e.size[0] / 2, hd = e.size[2] / 2, rot = (e.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot);
    let y = this.terrainY(x, z);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const lx = sx * hw, lz = sz * hd; y = Math.min(y, this.terrainY(x + lx * c + lz * s, z - lx * s + lz * c)); }
    return y;
  }
  /** ارتفاع الأرض أو سطح الطريق عند (x,z). yMax لتجاهل الجسور الأعلى */
  groundY(x, z, yMax = Infinity) {
    let best = this.terrainY(x, z);
    const roads = this.map.roads;
    for (let i = 0; i < roads.length; i++) {
      const v = this.views.get(roads[i]._id); if (!v) continue;
      const h = v.shape.heightAt(x, z, yMax); if (h !== null && h > best) best = h;
    }
    return best;
  }
  /**
   * نوع السطح تحت النقطة: 'road:<النوع>' إن كانت على طريق، أو مفتاح من GROUNDS (رمل، عشب...)، أو 'none' فوق مبنى أو منحدر.
   * y: ارتفاع الجسم الواقف هناك (حتى لا يُحسب الجسر الذي فوقه ولا الأرض التي تحت الجسر)
   */
  surfaceAt(x, z, y = 0, info) {                          // info (اختياري): يُملأ info.color بلون التلوين الخاص لذلك السطح إن وُجد
    const m = this.map; if (info) info.color = null; if (!m) return 'none';
    for (let i = 0; i < m.roads.length; i++) {
      const v = this.views.get(m.roads[i]._id); if (!v || !v.shape) continue;
      const h = v.shape.heightAt(x, z, y + 0.6); if (h !== null && h > y - 0.6) { const r = m.roads[i]; if (r.ground && GROUNDS[r.ground]) { if (info) info.color = r.color || null; return r.ground; } return 'road:' + r.type; }
    }
    if (y > this.terrainY(x, z) + 0.5) return 'none';
    let top = null, th = -1;
    for (let i = m.areas.length - 1; i >= 0; i--) {         // الأحدث فوق الأقدم، والتلّ فوق ما يغطّيه
      const a = m.areas[i], dx = x - a.pos[0], dz = z - a.pos[1], rot = (a.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot);
      const lx = dx * c - dz * s, lz = dx * s + dz * c, hw = a.size[0] / 2, hd = a.size[1] / 2;
      if (a.shape === 'circle' ? (lx * lx) / (hw * hw || 1) + (lz * lz) / (hd * hd || 1) <= 1 : Math.abs(lx) <= hw && Math.abs(lz) <= hd) {
        const h = a.height > 0 ? hillAt(a, x, z) : 0; if (h > th + 1e-4) { th = h; top = a; }
      }
    }
    if (top) { if (info) info.color = top.color || null; return GROUNDS[top.type] ? top.type : 'grass'; }
    const w = m.world, out = Math.abs(x) > w.size[0] / 2 || Math.abs(z) > w.size[1] / 2;
    const key = out && GROUNDS[w.outside] ? w.outside : (GROUNDS[w.ground] ? w.ground : 'grass');
    if (info && key === w.ground) info.color = w.groundColor || null;
    return key;
  }
  /** عمق الماء عند (x,z) بالمتر، أو 0 إن لم يكن هناك ماء (الطريق فوق المساحة، والأحدث من المساحات فوق الأقدم) */
  waterAt(x, z, y = 0) {
    const m = this.map; if (!m) return 0;
    for (let i = 0; i < m.roads.length; i++) {
      const v = this.views.get(m.roads[i]._id); if (!v || !v.shape) continue;
      const h = v.shape.heightAt(x, z, y + 0.6); if (h === null || h < y - 0.6) continue;
      if (m.roads[i].ground !== 'water') return 0;
      const L = v.shape.locate(x, z); if (!L) return 0;
      const hw = v.shape.hw, e = hw - Math.abs(L.d), t = Math.min(1, Math.max(0, e / Math.min(hw * 0.9, Math.max(1.5, WATER_DEPTH * 4.5))));
      return WATER_DEPTH * t * t * (3 - 2 * t);
    }
    if (y > this.terrainY(x, z) + 0.5) return 0;
    for (let i = m.areas.length - 1; i >= 0; i--) {
      const a = m.areas[i], dx = x - a.pos[0], dz = z - a.pos[1], rot = (a.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot);
      const lx = dx * c - dz * s, lz = dx * s + dz * c, hw = a.size[0] / 2, hd = a.size[1] / 2;
      if (!(a.shape === 'circle' ? (lx * lx) / (hw * hw || 1) + (lz * lz) / (hd * hd || 1) <= 1 : Math.abs(lx) <= hw && Math.abs(lz) <= hd)) continue;
      if (a.type !== 'water' || (a.road && ROAD_PRESETS[a.road])) return 0;
      return Math.max(0, waterDepthAt(a, x, z));
    }
    return 0;
  }
  shapeOf(road) { const v = this.views.get(road._id); return v ? v.shape : null; }
  viewOf(e) { return this.views.get(e._id); }

  _shape(r) { let v = this.views.get(r._id); if (!v) this.views.set(r._id, v = { kind: 'roads', e: r, obj: null }); v.shape = new RoadShape(r); v.e = r; return v; }

  _build(kind, e) {
    let v = this.views.get(e._id); if (!v) this.views.set(e._id, v = { kind, e, obj: null });
    v.e = e; v.kind = kind;
    if (v.obj) { disposeObject(v.obj); v.obj = null; }
    let o = null;
    if (kind === 'roads') {
      if (!v.shape) v.shape = new RoadShape(e);
      o = buildRoad(v.shape, { index: this.map.roads.indexOf(e), onOtherRoad: this._other });
    } else if (kind === 'buildings') {
      o = buildBuilding(e);
      o.position.set(e.pos[0], e.pos.length === 3 ? e.pos[1] : this.footY('buildings', e), e.pos[e.pos.length - 1]); o.rotation.y = (e.rot || 0) * DEG;
      const [w, h, d] = e.size; o.userData.box = new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, h, d / 2));
    } else if (kind === 'walls') {
      o = buildWall(e); const f = wallFrame(e); o.position.y += this.footY('walls', e);
      o.userData.box = new THREE.Box3(new THREE.Vector3(-f.len / 2, 0, -e.thick / 2), new THREE.Vector3(f.len / 2, e.height, e.thick / 2));
    } else if (kind === 'areas') {
      v.layer = this.map.areas.indexOf(e); o = buildArea(e, v.layer); v.hill = hillH(e) > 0;
      o.userData.box = new THREE.Box3(new THREE.Vector3(-e.size[0] / 2, 0, -e.size[1] / 2), new THREE.Vector3(e.size[0] / 2, Math.max(0.06, hillH(e)), e.size[1] / 2));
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
    if (kind === 'roads') {
      this._shape(e); this._build(kind, e);
      if (!fast) for (const r of this.map.roads) if (r !== e) this._build('roads', r);
      this.restick();
    } else {
      const v = this.views.get(e._id), was = !!(v && v.hill);
      this._build(kind, e);
      if (kind === 'areas' && (was || e.height > 0)) this.restick();    // تغيّر التلّ: ما فوقه يتبع سطحه
    }
  }
  refreshAllRoads() { for (const r of this.map.roads) this._shape(r); for (const r of this.map.roads) this._build('roads', r); this.restick(); }
  refreshEnv() { this.env.apply(this.map.world); }
  remove(e) { const v = this.views.get(e._id); if (v) { disposeObject(v.obj); this.views.delete(e._id); if (v.hill) this.restick(); if (v.kind === 'areas') this.relayer(); } }
  /** بعد تغيير ترتيب المساحات (أو حذف إحداها): يُعاد بناء ما تغيّرت طبقته */
  relayer() { if (this.map) this.map.areas.forEach((a, i) => { const v = this.views.get(a._id); if (v && v.layer !== i) this._build('areas', a); }); }
  /** في الخريطة ماء (يتحرك سطحه وأمواجه فيُرسم المشهد باستمرار) */
  get hasWater() { const m = this.map; return !!m && (m.areas.some((a) => a.type === 'water' && !a.road) || m.roads.some((r) => r.ground === 'water')); }
  /** الطريق الذي يقف عليه جسم عند (x,z) وقدماه على ارتفاع y، أو null */
  roadUnder(x, z, y) {
    if (!this.map) return null;
    for (const r of this.map.roads) { const v = this.views.get(r._id); if (!v || !v.shape) continue; const h = v.shape.heightAt(x, z, y + 0.6); if (h !== null && Math.abs(h - y) < 0.4) return v.shape; }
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
    if (kind === 'areas') return { x: e.pos[0], y: 0, z: e.pos[1], w: e.size[0], h: Math.max(0.1, hillH(e)), d: e.size[1], rot: (e.rot || 0) * DEG };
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
