// العرض: المشهد، الكاميرا السهلة، حلقة الرسم، والتقاط العناصر تحت المؤشّر
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { World, clamp, pathCurve, hillH, hillAt, contentBounds } from '../kit/index.js';
import { ed } from './core.js';

const _rc = new THREE.Raycaster(), _v2 = new THREE.Vector2(), _v = new THREE.Vector3();

export const rig = {
  target: new THREE.Vector3(), yaw: 0, pitch: 0.85, dist: 150,
  g: { target: new THREE.Vector3(), yaw: 0, pitch: 0.85, dist: 150 },
  /** يحدّد الهدف (وفوراً إن طُلب) */
  set(o, instant) {
    const g = this.g;
    if (o.target) g.target.copy(o.target); if (o.yaw !== undefined) g.yaw = o.yaw;
    if (o.pitch !== undefined) g.pitch = o.pitch; if (o.dist !== undefined) g.dist = o.dist;
    this.limit();
    if (instant) { this.target.copy(g.target); this.yaw = g.yaw; this.pitch = g.pitch; this.dist = g.dist; this.apply(); }
    ed.invalidate();
  },
  limit() {                                     // الفراغ مفتوح: تصل الكاميرا إلى أي مكان
    const g = this.g;
    g.pitch = clamp(g.pitch, -1.45, 1.53); g.dist = clamp(g.dist, 4, 2600);     // (تحت الأفق: توجيه النظر بالزر الأيمن ينظر إلى الأعلى أيضاً)
    g.target.x = clamp(g.target.x, -60000, 60000); g.target.z = clamp(g.target.z, -60000, 60000);
    g.target.y = clamp(g.target.y, -100000, 100000);     // قمم التلال وقيعان الأودية بلا حدّ
  },
  apply() {
    const c = ed.camera, cp = Math.cos(this.pitch);
    c.position.set(this.target.x + this.dist * Math.sin(this.yaw) * cp, this.target.y + this.dist * Math.sin(this.pitch), this.target.z + this.dist * Math.cos(this.yaw) * cp);
    // لا تدخل الكاميرا في جوف التلّ — إلا والأرض مخفيّة («هذه وحدها» في الطبقات) أو هي في جوف نفق: فتُرى الأنفاق من تحت الأرض ومن داخلها
    if (ed.world && ed.world.map && !ed.groundHidden && !ed.freeCam && !ed.world.tunnelAt(c.position.x, c.position.z, c.position.y - 1.5)) { const gy = ed.world.terrainY(c.position.x, c.position.z) + 1.2; if (c.position.y < gy) c.position.y = gy; }
    c.lookAt(this.target);
    // (في الطيران الحرّ: لا يُقصّ ما أمام الكاميرا — تدخل النفق وتلامس الجدار)
    const near = ed.freeCam ? 0.2 : clamp(Math.max(this.dist * 0.02, this.dist * 0.06 - 20), 0.3, 250), far = Math.max(16000, this.dist * 3.5 + 1500);   // في التصغير البعيد: نرى أبعد، ودقّة العمق تبقى كافية
    if (Math.abs(c.near - near) > 0.01 || Math.abs(c.far - far) > 1) { c.near = near; c.far = far; c.updateProjectionMatrix(); }
    c.updateMatrixWorld();
  },
  /** يقرّب الحالة من الهدف بنعومة. يعيد true إن تحرّكت الكاميرا */
  update(dt) {
    const g = this.g, k = 1 - Math.exp(-dt * 16);
    let dy = g.yaw - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const moving = this.target.distanceToSquared(g.target) > 1e-6 || Math.abs(dy) > 1e-4 || Math.abs(g.pitch - this.pitch) > 1e-4 || Math.abs(g.dist - this.dist) > 1e-3 * this.dist;
    if (!moving) return false;
    this.target.lerp(g.target, k); this.yaw += dy * k; this.pitch += (g.pitch - this.pitch) * k; this.dist += (g.dist - this.dist) * k;
    this.apply(); return true;
  },
  /** تحريك فوري (أثناء السحب حتى تبقى الأرض «ممسوكة» تحت الإصبع) */
  nudge(dx, dz) { this.g.target.x += dx; this.g.target.z += dz; this.limit(); this.target.copy(this.g.target); this.apply(); ed.invalidate(); },
  /** إطار يُظهر الخريطة كلها أو صندوقاً معيّناً */
  frame(box, instant) {
    ed.freeCam = false;                          // (بعد الطيران الحرّ: «أظهر الخريطة» تعيد الكاميرا فوق الأرض)
    const s = ed.map.world.size;
    let cx = 0, cz = 0, w = s[0], d = s[1];
    if (!box) box = contentBounds(ed.map);       // «أظهر الخريطة كلها»: كل ما رُسم فيها
    if (box) { cx = (box.x0 + box.x1) / 2; cz = (box.z0 + box.z1) / 2; w = Math.max(10, box.x1 - box.x0); d = Math.max(10, box.z1 - box.z0); }
    const asp = ed.camera.aspect || 1.6, t = Math.tan(25 * Math.PI / 180);
    const dist = Math.max(w / 2 / (t * asp), d / 2 / t * Math.max(0.55, Math.sin(this.g.pitch))) * 1.22;
    this.set({ target: _v.set(cx, 0, cz), dist: clamp(dist, 12, 2400) }, instant);
  },
};

export function initView(host) {
  const renderer = ed.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  ed.pr = Math.min(window.devicePixelRatio || 1, 1.5); renderer.setPixelRatio(ed.pr);
  // الظلال: تثقل الأجهزة الضعيفة، فيمكن إيقافها من «الأرض والجو». والخيار يُحفظ في الخريطة نفسها: من فتحها في اللعبة من أي جهاز لعبها بلا ظلال
  renderer.shadowMap.enabled = ed.opts.shadows = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.appendChild(renderer.domElement); ed.canvas = renderer.domElement;
  const scene = ed.scene = new THREE.Scene();
  try { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); } catch (e) { /* بدون انعكاسات */ }
  ed.camera = new THREE.PerspectiveCamera(50, 1, 1, 16000);
  ed.world = new World(scene, { markers: true, onRefine: () => ed.invalidate() });   // (بعد السحب تُدقَّق مجسّمات التضاريس: يُعاد الرسم)
  // يطبّق خيار الظلال المحفوظ في الخريطة على العرض (يُنادى عند فتح خريطة وعند تغيير الخيار)
  ed.applyShadows = () => {
    const on = !(ed.map && ed.map.world && ed.map.world.shadows === false);
    ed.opts.shadows = on;
    if (renderer.shadowMap.enabled === on && ed.world.env.sun.castShadow === on) return;
    renderer.shadowMap.enabled = on; ed.world.env.sun.castShadow = on; renderer.shadowMap.needsUpdate = true;
    scene.traverse((o) => { const m = o.material; if (!m) return; for (const q of Array.isArray(m) ? m : [m]) q.needsUpdate = true; });   // الخامات تُعاد بلا حساب الظلّ (أو به)
    ed.invalidate();
  };
  ed.setShadows = (on) => { const w = ed.map.world; if (on) delete w.shadows; else w.shadows = false; ed.applyShadows(); };
  ed.helpers = new THREE.Group(); scene.add(ed.helpers);
  const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const mkBox = (c, op) => { const l = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: op })); l.renderOrder = 50; l.visible = false; ed.helpers.add(l); return l; };
  ed.selBox = mkBox(0xffd23f, 1); ed.hoverBox = mkBox(0xffffff, 0.7);
  const resize = () => {
    const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
    renderer.setSize(w, h); ed.camera.aspect = w / h; ed.camera.updateProjectionMatrix(); ed.invalidate();
  };
  addEventListener('resize', resize); resize();
  let last = performance.now(), slow = 0, fast = 0, level = 0, anim = 0;
  const loop = (t) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (t - last) / 1000), raw = t - last; last = t;
    ed.emit('frame', dt);
    let draw = ed._dirty;
    if (!ed.playing) { if (rig.update(dt)) draw = true; } else draw = true;
    const wet = !ed.playing && !ed.noAnim && ed.world.hasWater;               // الماء يتحرك وأمواجه تتقدّم وتنحسر: نرسمه نحو 30 مرة في الثانية
    if (wet) { anim += raw; if (anim >= (ed.quality >= 2 ? 66 : 33)) draw = true; }   // على الجهاز البطيء: نحو 15 مرة في الثانية
    if (!draw) return;
    ed._dirty = false;
    const adt = wet ? Math.min(0.1, anim / 1000) : 0; anim = 0;
    if (!ed.playing) ed.world.env.update(adt, ed.camera, rig.target, clamp(rig.dist * 0.9, 50, 420));
    ed.emit('render', dt);
    renderer.toneMappingExposure = ed.world.env.exposure;
    if (ed.world.eyeAt) ed.world.eyeAt(ed.camera.position);          // في جوف نفق: لا تُرسم أرض الخارج إلا ما يُرى من فوهة (خطوط الفوهات)
    renderer.render(scene, ed.camera);
    // حارس الأداء: إن بطؤ الرسم نخفّف الظلال ثم الدقة
    if (raw < 200 && !ed.noGuard) { if (raw > 36) slow++; else fast++; }
    if (slow + fast >= 50) {
      if (slow > 30 && level < 3) {
        level++;
        if (level === 1) ed.world.env.sun.castShadow = false;
        else { ed.pr = level === 2 ? 1 : 0.75; renderer.setPixelRatio(ed.pr); resize(); }
        ed.quality = level;
      }
      slow = fast = 0;
    }
  };
  requestAnimationFrame(loop);
}

/** شبكة أرضية خفيفة: مربّع كل 10 أمتار وخط أوضح كل 50 متراً */
export function buildGrid() {
  if (ed.grid) { ed.helpers.remove(ed.grid); ed.grid.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
  const g = ed.grid = new THREE.Group(), [sx, sz] = ed.map.world.size, hx = sx / 2, hz = sz / 2, a = [], b = [];
  for (let x = Math.ceil(-hx / 10) * 10; x <= hx; x += 10) (x % 50 === 0 ? b : a).push(x, 0, -hz, x, 0, hz);
  for (let z = Math.ceil(-hz / 10) * 10; z <= hz; z += 10) (z % 50 === 0 ? b : a).push(-hx, 0, z, hx, 0, z);
  for (const [arr, op] of [[a, 0.13], [b, 0.3]]) {
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: op, depthWrite: false })));
  }
  g.position.y = 0.026; g.visible = false;   // لا خطوط مرسومة: المساحة مفتوحة، والالتصاق يعمل دونها ed.helpers.add(g); ed.invalidate();
}

/** شعاع من موضع المؤشّر على الشاشة */
export function rayAt(cx, cy) {
  const r = ed.canvas.getBoundingClientRect();
  _v2.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  _rc.setFromCamera(_v2, ed.camera);
  return _rc.ray.clone();
}
/** تقاطع الشعاع مع مستوٍ أفقي عند الارتفاع y */
export function planeHit(ray, y = 0) {
  if (ray.direction.y > -1e-4 && ray.origin.y > y) return null;
  if (Math.abs(ray.direction.y) < 1e-6) return null;
  const t = (y - ray.origin.y) / ray.direction.y; if (t < 0 || t > 6000) return null;
  return new THREE.Vector3(ray.origin.x + ray.direction.x * t, y, ray.origin.z + ray.direction.z * t);
}
/**
 * أول نقطة يلمس فيها الشعاع سطحاً ارتفاعه hf(x,z) (لا ينزل عن الصفر)، بحثاً من أعلى ارتفاع ممكن top حتى مستوى الأرض.
 * above: يُحتسب اللمس حيث يزيد ارتفاع السطح عليه فقط (لالتقاط تلّ بعينه دون السهل حوله). يعيد { t, point } أو null
 */
export function heightHit(ray, top, hf, above = -1, bottom = 0) {
  const o = ray.origin, d = ray.direction; let t0 = 0, t1 = 3000;
  if (d.y < -1e-6) { t1 = Math.min(6000, (bottom - o.y) / d.y); if (o.y > top) t0 = (top - o.y) / d.y; } else if (o.y > top) return null;
  if (!(t1 > t0)) return null;
  const n = clamp(Math.ceil((t1 - t0) / 1.5), 4, 220), under = (t) => { const h = hf(o.x + d.x * t, o.z + d.z * t); return h > above && o.y + d.y * t <= h + 1e-6; };
  let pt = t0;
  for (let k = 0; k <= n; k++) {
    const t = t0 + (t1 - t0) * k / n;
    if (under(t)) {
      let a = pt, b = t; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (under(m)) b = m; else a = m; }
      const x = o.x + d.x * b, z = o.z + d.z * b; return { t: b, point: new THREE.Vector3(x, hf(x, z), z) };
    }
    pt = t;
  }
  return null;
}
/** أين يصيب الشعاعُ سطحَ هذه المساحة (المسافة على الشعاع)، أو null. gt/gx/gz: إصابة السهل المستوي */
function areaHit(w, e, ray, gt, gx, gz) {
  const v = w.viewOf(e);
  if (v && v.span) { const sp = v.span, q = heightHit(ray, sp[1] + 0.05, (x, z) => (w.inArea(e, x, z) ? w.surfY(e, x, z) : -1e9), sp[0] - 2, sp[0] - 0.05); return q ? q.t : null; }
  if (gt === null || !w.inArea(e, gx, gz)) return null;
  const r = w.rankOf(e); for (const q of w._rel) if (q.rank > r && hillH(q.a) < 0 && w.inArea(q.a, gx, gz)) return null;      // فوقها وادٍ أعلى منها رتبةً: انفتحت له
  return gt;
}
/** نقطة الأرض تحت الشعاع: السهل، أو سطح التلّ إن كان في الطريق تلّ */
export function groundHit(ray) {
  const top = ed.world && ed.world.map ? ed.world.hillTop() : 0, bot = ed.world && ed.world.map ? ed.world.valleyBottom() : 0;
  if (!(top > 0) && !(bot < 0)) return planeHit(ray, 0);
  const h = heightHit(ray, top, (x, z) => ed.world.terrainY(x, z), bot - 1, bot - 0.01);
  return h ? h.point : null;
}
/** ارتفاع نقطة السحب العمودي: تقاطع الشعاع مع مستوٍ رأسي يواجه الكاميرا ويمرّ بالنقطة */
export function verticalHit(ray, px, pz) {
  const nx = ed.camera.position.x - px, nz = ed.camera.position.z - pz, l = Math.hypot(nx, nz) || 1;
  const n = _v.set(nx / l, 0, nz / l), denom = ray.direction.dot(n); if (Math.abs(denom) < 1e-5) return null;
  const t = ((px - ray.origin.x) * n.x + (pz - ray.origin.z) * n.z) / denom; if (t < 0) return null;
  return ray.origin.y + ray.direction.y * t;
}
/** إسقاط نقطة من العالم على الشاشة (بكسل داخل نافذة المتصفح) */
export function toScreen(x, y, z) {
  _v.set(x, y, z).project(ed.camera);
  const r = ed.canvas.getBoundingClientRect();
  return { x: r.left + (_v.x + 1) / 2 * r.width, y: r.top + (1 - _v.y) / 2 * r.height, behind: _v.z > 1 };
}

function rayBox(ray, f, pad) {
  const s = Math.sin(f.rot), c = Math.cos(f.rot), dx = ray.origin.x - f.x, dz = ray.origin.z - f.z;
  const o = [dx * c - dz * s, ray.origin.y - f.y, dx * s + dz * c], d = [ray.direction.x * c - ray.direction.z * s, ray.direction.y, ray.direction.x * s + ray.direction.z * c];
  const lo = [-f.w / 2 - pad, -0.02, -f.d / 2 - pad], hi = [f.w / 2 + pad, f.h + pad, f.d / 2 + pad];
  let t0 = -Infinity, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return null; continue; }
    let a = (lo[i] - o[i]) / d[i], b = (hi[i] - o[i]) / d[i]; if (a > b) { const q = a; a = b; b = q; }
    if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return null;
  }
  return t1 < 0 ? null : Math.max(t0, 0);
}

/** خط حدود الخريطة تحت المؤشّر: على بُعد 7 بكسلات منه، وركنه على 13 (index). L: نقاط الخط على الأرض */
const _ra = new THREE.Vector3(), _rb = new THREE.Vector3(), _rp = new THREE.Vector3();
function ringHit(ray, e, L) {
  const px = 2 * Math.tan(ed.camera.fov * Math.PI / 360) / Math.max(200, ed.canvas.clientHeight) * (ed.touch ? 2 : 1), n = L.length; let best = null, ci = -1, cd = 13 * px;
  for (let i = 0; i < n; i++) { const d2 = ray.distanceSqToSegment(_ra.fromArray(L[i]), _rb.fromArray(L[(i + 1) % n]), _rp), t = _rp.distanceTo(ray.origin); if (t > 0.5 && d2 < (7 * px * t) ** 2 && (!best || t < best.t)) best = { t }; }
  if (!best) return null;
  e.points.forEach((p, i) => { _ra.set(p[0], ed.world.terrainY(p[0], p[2]) + 0.3, p[2]); const t = _rb.copy(_ra).sub(ray.origin).dot(ray.direction), d = Math.sqrt(ray.distanceSqToPoint(_ra)) / Math.max(1, t); if (t > 0 && d < cd) { cd = d; ci = i; } });
  if (ci >= 0) best.index = ci; return best;
}
/** أقرب عنصر تحت الشعاع: { kind, e, t, point, index? } */
export function pick(ray, opts = {}) {
  const m = ed.map, w = ed.world; let best = null;
  const take = (kind, e, t, index) => { if (t !== null && t >= 0 && (!best || t < best.t)) best = { kind, e, t, index }; };
  const pad = ed.touch ? 0.5 : 0.15;
  // المساحات المسطّحة والطرق التي على الأرض طبقاتٌ بعضها فوق بعض: المختار منها هو الظاهر (الأعلى ترتيباً)، لا الأقرب حساباً
  let flat = null; const layer = (kind, e, t) => { const r = w.rankOf(e); if (!flat || r > flat.r) flat = { kind, e, t, r }; };
  const gt = ray.direction.y < -1e-6 ? -ray.origin.y / ray.direction.y : null, gx = gt === null ? 0 : ray.origin.x + ray.direction.x * gt, gz = gt === null ? 0 : ray.origin.z + ray.direction.z * gt;
  const areaHits = [];
  // الطبقة المخفيّة لا تُلتقط، والمقفلة لا تلتقطها أدوات التعديل (الممحاة والتلوين…): النقر يمرّ إلى ما تحتها؛ أما التحديد (opts.locked) فيلتقطها لتُرى خصائصها
  const solo = ['roads', 'areas', 'walls', 'buildings', 'objects', 'markers'].some((k) => (m[k] || []).some((e) => e._solo)), off = (e) => (e._lock && !opts.locked) || e._hide || (solo && !e._solo);
  for (const kind of ['buildings', 'walls', 'objects', 'markers', 'areas']) {
    if (opts.only && !opts.only.includes(kind)) continue;
    for (const e of m[kind]) {
      if (opts.skip === e || off(e)) continue;
      if (kind === 'markers' && e.type === 'bounds') { const v = w.viewOf(e), h = v && v.obj && v.obj.userData.line && ringHit(ray, e, v.obj.userData.line); if (h) take(kind, e, h.t, h.index); continue; }
      if (kind === 'markers' && e.points) {
        e.points.forEach((p, i) => { const tt = _v.set(p[0], p[1], p[2]).sub(ray.origin).dot(ray.direction); if (tt > 0 && ray.distanceSqToPoint(_v.set(p[0], p[1], p[2])) < 2.6) take(kind, e, tt, i); });
        if (!best || best.e !== e) { const cv = pathCurve(e.points, e.loop); for (let q = 0; q <= 40; q++) { const p = cv.getPoint(q / 40); const tt = _v.copy(p).sub(ray.origin).dot(ray.direction); if (tt > 0 && ray.distanceSqToPoint(p) < 0.9) { take(kind, e, tt); break; } } }
        continue;
      }
      if (kind === 'areas') {                                            // سطح المساحة نفسها (تلّاً أو وادياً أو مفروشةً على ما تحتها)، أو أحد أجزائها المدمجة
        let t = areaHit(w, e, ray, gt, gx, gz); const P = e.parts;
        if (P) {
          for (const q of P.areas || []) { const tq = areaHit(w, q, ray, gt, gx, gz); if (tq !== null && (t === null || tq < t)) t = tq; }
          if ((P.roads || []).length) { const g = groundHit(ray); if (g) for (const r of P.roads) { const sh = w.shapeOf(r); if (sh && sh.heightAt(g.x, g.z) !== null) { const tq = _v.set(g.x, g.y, g.z).sub(ray.origin).dot(ray.direction); if (t === null || tq < t) t = tq; } } }
        }
        if (t !== null) areaHits.push({ e, t });
        continue;
      }
      if (kind === 'walls' && e.tunnel) {                                // النفق يُلتقط بقطع مساره (لا بصندوق واحد حول منحناه)
        const T = w.tunList.find((q) => q.e === e); let bt = null;
        if (T) for (const q of T.segs) { const t = rayBox(ray, { x: (q.ax + q.bx) / 2, y: Math.min(q.ya, q.yb), z: (q.az + q.bz) / 2, w: q.len, h: q.H + Math.abs(q.yb - q.ya), d: 2 * q.ho, rot: q.ang }, pad); if (t !== null && (bt === null || t < bt)) bt = t; }
        if (bt !== null) take(kind, e, bt);
        continue;
      }
      const f = w.frame(e); if (!f) continue;
      const t = rayBox(ray, f, pad);
      if (t !== null) take(kind, e, t);
    }
  }
  if (!opts.only || opts.only.includes('roads')) {
    _rc.ray.copy(ray); _rc.near = 0; _rc.far = Infinity;
    for (const r of m.roads) {
      if (opts.skip === r || off(r)) continue;
      const v = w.viewOf(r); if (!v || !v.obj) continue;
      const mesh = v.obj.children[0]; if (!mesh) continue; let hit = _rc.intersectObject(mesh, false)[0];
      // الجسر يُلتقط بجسمه كله أيضاً (جانب بلاطته وحواجزه وأعمدته)، لا بسطحه وحده: من يضغط على جانبه يريده هو، لا الأرض التي تحته
      if (!hit && r.points.some((p) => p[1] > 0.45)) { const hs = _rc.intersectObject(v.obj, true).filter((h) => h.object.visible !== false && h.object.isMesh); if (hs.length) hit = hs[0]; }
      if (!hit || (r.erase && w.erasedAt(r, hit.point.x, hit.point.z))) continue;
      if (hit.point.y < w.terrainY(hit.point.x, hit.point.z) + 0.45) layer('roads', r, hit.distance); else take('roads', r, hit.distance + 0.02);   // الجسر المرتفع يُلتقط بقربه
    }
  }
  if (areaHits.length) { let tm = Infinity; for (const h of areaHits) tm = Math.min(tm, h.t); for (const h of areaHits) if (h.t <= tm + 0.8) layer('areas', h.e, h.t); }   // من السطوح المتطابقة: الأعلى في ترتيب الطبقات
  if (flat) take(flat.kind, flat.e, flat.t + 0.05);
  if (best) best.point = ray.at(best.t, new THREE.Vector3());
  return best;
}

/** نقطة على السطح (طريق أو أرض) تحت الشعاع — لوضع الأجسام الملتصقة */
export function surfaceHit(ray) {
  _rc.ray.copy(ray); _rc.near = 0; _rc.far = Infinity;
  let best = null;
  for (const r of ed.map.roads) {
    const v = ed.world.viewOf(r); if (!v || !v.obj) continue;
    const hit = _rc.intersectObject(v.obj.children[0], false)[0];
    if (hit && (!best || hit.distance < best.distance)) best = hit;
  }
  const g = groundHit(ray);
  if (best && (!g || best.distance < g.distanceTo(ray.origin))) return best.point.clone();
  return g;
}

/** يضع صندوق التحديد الأصفر حول العنصر */
export function placeBox(line, f) {
  if (!f) { line.visible = false; return; }
  line.visible = true; line.position.set(f.x, f.y, f.z); line.rotation.y = f.rot;
  line.scale.set(Math.max(f.w, 0.05), Math.max(f.h, 0.05), Math.max(f.d, 0.05));
}
