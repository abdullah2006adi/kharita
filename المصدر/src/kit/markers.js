// علامات اللعب كما تُرى في المحرّر، ومجسّمات المعاينة (لوحة الإجابة والطائرة)
import * as THREE from 'three';
import { DEG, color, MeshBuilder } from './util.js';
import { MARKERS } from './format.js';
import { textTexture } from './textures.js';
import { MARKER_UNITS } from './materials.js';
import { registerPrefab, buildPrefab } from './prefabs.js';

registerPrefab('_plane', { name: 'طائرة', group: '_', hit: 'none', parts: [
  { shape: 'cyl', radius: [0.5, 0.72], height: 6, sides: 10, pos: [0, 0, -3], rot: [90, 0, 0], color: '#f4f4f2' },
  { shape: 'cone', radius: 0.5, height: 1.1, sides: 10, pos: [0, 0, 3], rot: [90, 0, 0], color: '#d92f2f' },
  { shape: 'box', size: [9.6, 0.14, 1.5], pos: [0, 0.05, 0.4], color: '#f4f4f2' },
  { shape: 'box', size: [1.6, 0.15, 1.52], pos: [4.0, 0.05, 0.4], mirror: 'x', color: '#d92f2f' },
  { shape: 'box', size: [3.2, 0.1, 0.9], pos: [0, 0.15, -2.7], color: '#f4f4f2' },
  { shape: 'box', size: [0.12, 1.25, 1.0], pos: [0, 0.3, -2.75], color: '#d92f2f' },
  { shape: 'ball', radius: 0.42, pos: [0, 0.22, 1.2], color: '#22303f' },
  { shape: 'box', size: [2.3, 0.14, 0.06], pos: [0, -0.07, 4.05], color: '#26272b' }] }, true);
registerPrefab('_person', { name: 'شخص', group: '_', hit: 'none', tint: '#ef4444', parts: [
  { shape: 'box', size: [0.2, 0.85, 0.24], pos: [0.13, 0, 0], mirror: 'x', color: '#30343b' },
  { shape: 'box', size: [0.52, 0.65, 0.3], pos: [0, 0.85, 0], tint: true },
  { shape: 'box', size: [0.14, 0.6, 0.16], pos: [0.34, 0.86, 0], mirror: 'x', tint: true, shade: 0.8 },
  { shape: 'ball', radius: 0.17, pos: [0, 1.52, 0], color: '#e6b99a' },
  { shape: 'box', size: [0.08, 0.08, 0.5], pos: [0.2, 1.2, 0.2], color: '#1c1d20' }] }, true);

const _mats = new Map();
function flat(hex, opacity = 1) {
  const k = hex + opacity; let m = _mats.get(k);
  if (!m) { m = new THREE.MeshBasicMaterial({ color: color(hex).clone(), transparent: opacity < 1, opacity, depthWrite: opacity >= 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: MARKER_UNITS }); _mats.set(k, m); }
  return m;
}
function arrowGeo(len, w) { // سهم مسطّح على الأرض يشير إلى +z
  const mb = new MeshBuilder(), s = w * 0.28, h = len * 0.42;
  mb.quad([-s, 0, len / 2 - h], [s, 0, len / 2 - h], [s, 0, -len / 2], [-s, 0, -len / 2]);
  mb.tri([-w / 2, 0, len / 2 - h], [w / 2, 0, len / 2 - h], [0, 0, len / 2]);
  return mb.geometry();
}
function label(text, hex, y, w = 3.4) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(text, hex, '#ffffff', 3.2), depthTest: false, transparent: true }));
  sp.scale.set(w, w / 3.2, 1); sp.position.y = y; sp.renderOrder = 20; sp.userData.label = true; return sp;
}

/** لوحة إجابة بمقاسات لعبة التفحيط نفسها (4.2 × 1.72 متر على عمودين) */
export function buildBoard(text = 'إجابة', hex = '#1f6fe0', ghost = false) {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ map: textTexture(text, hex, '#ffffff', 2.44), side: THREE.DoubleSide, transparent: ghost, opacity: ghost ? 0.82 : 1 });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.72), mat); panel.position.y = 2.55; panel.castShadow = !ghost; g.add(panel);
  const pm = new THREE.MeshLambertMaterial({ color: 0xdddddd });
  for (const x of [-1.7, 1.7]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.7, 8), pm); p.position.set(x, 0.85, 0); p.castShadow = !ghost; g.add(p); }
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.6, 36).rotateX(-Math.PI / 2), flat('#ffb020', 0.75)); ring.position.y = 0.05; g.add(ring);
  g.userData.box = new THREE.Box3(new THREE.Vector3(-2.3, 0, -0.6), new THREE.Vector3(2.3, 3.5, 0.6));
  return g;
}
/** طائرة تحمل لوحتين (معاينة لعبة القنّاص) */
export function buildPlane(texts = ['إجابة ١', 'إجابة ٢']) {
  const g = new THREE.Group(); g.add(buildPrefab('_plane'));
  const rope = new THREE.MeshBasicMaterial({ color: 0x333333 });
  [['#1f6fe0', -2.7], ['#e0482f', 2.7]].forEach(([hex, x], i) => {
    const mat = new THREE.MeshBasicMaterial({ map: textTexture(texts[i] || '', hex, '#ffffff', 2.44), side: THREE.DoubleSide });
    const b = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.72), mat); b.position.set(x, -2.4, 0.4); b.rotation.y = Math.PI / 2; g.add(b);
    for (const dz of [-1.7, 1.7]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 4), rope); r.position.set(x, -0.75, 0.4 + dz); g.add(r); }
  });
  return g;
}

/** منحنى ناعم يمرّ بنقاط مسار الطائرة */
export function pathCurve(points, loop) {
  return new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), !!loop && points.length > 2, 'centripetal');
}

// ---------- خط حدود الخريطة ----------
// خطٌّ عرضه ثابت على الشاشة مهما بعدت الكاميرا (يُرى فوق كل شيء)، وستارة شفافة تقوم عليه (يحجبها ما أمامها فيُعرف موضعه)
const _res = new THREE.Vector2();
const LINE = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, uniforms: { uRes: { value: _res }, uW: { value: 4 } },
  vertexShader: `attribute vec3 other; attribute vec2 side; uniform vec2 uRes; uniform float uW; varying float vS;
    void main() {
      vec4 a = modelViewMatrix * vec4(position, 1.0), b = modelViewMatrix * vec4(other, 1.0); const float N = -0.25;
      if (a.z > N && b.z < N) a = mix(a, b, (a.z - N) / (a.z - b.z)); else if (b.z > N && a.z < N) b = mix(b, a, (b.z - N) / (b.z - a.z));
      vec4 p = projectionMatrix * a, q = projectionMatrix * b; vec2 d = (q.xy / q.w - p.xy / p.w) * uRes; float l = length(d); d = l > 1e-3 ? d / l : vec2(1.0, 0.0);
      p.xy += (vec2(-d.y, d.x) * side.x - d * 0.5) * uW / uRes * p.w; vS = side.y; gl_Position = p;
    }`,
  fragmentShader: `varying float vS; void main() { float s = abs(vS); gl_FragColor = vec4(mix(vec3(1.0, 0.18, 0.33), vec3(1.0), smoothstep(0.5, 0.68, s)), 1.0 - smoothstep(0.84, 1.0, s)); }` });
const VEIL = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
  vertexShader: 'attribute float up; varying float vU; void main() { vU = up; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'varying float vU; void main() { gl_FragColor = vec4(1.0, 0.18, 0.33, 0.34 * (1.0 - vU)); }' });
/** نقاط الخط على الأرض: كل ضلع مقسوم حتى يتبع التلال */
function ringLine(points, groundY) {
  const n = points.length, L = points.map((p, i) => { const q = points[(i + 1) % n]; return Math.hypot(q[0] - p[0], q[2] - p[2]); }), step = Math.max(4, L.reduce((a, b) => a + b, 0) / 700), out = [];
  points.forEach((p, i) => { const q = points[(i + 1) % n], k = Math.max(1, Math.ceil(L[i] / step)); for (let j = 0; j < k; j++) { const x = p[0] + (q[0] - p[0]) * j / k, z = p[2] + (q[2] - p[2]) * j / k; out.push([x, (groundY ? groundY(x, z) : 0) + 0.3, z]); } });
  return out;
}
function buildRing(mk, groundY) {
  const g = new THREE.Group(), P = ringLine(mk.points, groundY), n = P.length, H = 5; g.userData.marker = true;
  const a = [], o = [], s = [], ix = [], v = [], u = [], vx = [];
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % n], k = i * 4;
    a.push(...p, ...p, ...q, ...q); o.push(...q, ...q, ...p, ...p); s.push(1, 1, -1, -1, -1, 1, 1, -1); ix.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);      // (side: جهة الإزاحة — معكوسة في الطرف الثاني، فاتجاهه إلى الأول — ثم الجهة نفسها على الخط)
    v.push(p[0], p[1], p[2], p[0], p[1] + H, p[2]); u.push(0, 1); const c = i * 2, d = ((i + 1) % n) * 2; vx.push(c, d, c + 1, c + 1, d, d + 1);
  }
  const F = (arr, k) => new THREE.Float32BufferAttribute(arr, k), G = new THREE.BufferGeometry(); G.setAttribute('position', F(a, 3)); G.setAttribute('other', F(o, 3)); G.setAttribute('side', F(s, 2)); G.setIndex(ix);
  const line = new THREE.Mesh(G, LINE); line.frustumCulled = false; line.renderOrder = 46;
  line.onBeforeRender = (r) => { r.getDrawingBufferSize(_res); LINE.uniforms.uW.value = 4.4 * r.getPixelRatio(); LINE.uniformsNeedUpdate = true; };
  const V = new THREE.BufferGeometry(); V.setAttribute('position', F(v, 3)); V.setAttribute('up', F(u, 1)); V.setIndex(vx); const veil = new THREE.Mesh(V, VEIL); veil.renderOrder = 6;
  g.add(veil, line); g.userData.line = P;
  const bb = new THREE.Box3(); for (const p of P) bb.expandByPoint(new THREE.Vector3(p[0], p[1], p[2])); g.userData.worldBox = bb;
  return g;
}

/** شكل العلامة داخل المحرّر. groundY(x,z) يعطي ارتفاع السطح للعلامات الملتصقة */
export function buildMarker(mk, groundY) {
  const T = MARKERS[mk.type] || { name: mk.type, color: '#64748b', dir: true };
  if (mk.type === 'bounds' && mk.points) return buildRing(mk, groundY);
  const g = new THREE.Group(); g.userData.marker = true;
  if (mk.points) {
    const pts = mk.points, curve = pathCurve(pts, mk.loop);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(16, pts.length * 14), 0.28, 5, !!mk.loop && pts.length > 2), flat(T.color, 0.9));
    g.add(tube);
    const stem = flat(T.color, 0.35), ball = flat(T.color, 1);
    pts.forEach((p, i) => {
      const gy = groundY ? groundY(p[0], p[2]) : 0, h = Math.max(0.1, p[1] - gy);
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, h, 5), stem); s.position.set(p[0], gy + h / 2, p[2]); g.add(s);
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.75, 10, 8), ball); b.position.set(p[0], p[1], p[2]); b.userData.point = i; g.add(b);
    });
    if (mk.type === 'plane') {
      const pl = buildPrefab('_plane'), a = curve.getPoint(0.02), b = curve.getPoint(0.06);
      pl.position.copy(a); pl.rotation.y = Math.atan2(b.x - a.x, b.z - a.z); g.add(pl);
    }
    const lb = label(T.name, T.color, 0); lb.position.set(pts[0][0], pts[0][1] + 2.6, pts[0][2]); g.add(lb);
    const bb = new THREE.Box3(); pts.forEach((p) => bb.expandByPoint(new THREE.Vector3(p[0], p[1], p[2]))); bb.expandByScalar(1); g.userData.worldBox = bb;
    return g;
  }
  const x = mk.pos[0], z = mk.pos[mk.pos.length - 1], y = mk.pos.length === 3 ? mk.pos[1] : (groundY ? groundY(x, z) : 0);
  g.position.set(x, y, z); g.rotation.y = (mk.dir || 0) * DEG;
  if (mk.type === 'board') {
    g.add(buildBoard('إجابة', '#f59e0b', true));
    g.userData.box = new THREE.Box3(new THREE.Vector3(-2.3, 0, -0.8), new THREE.Vector3(2.3, 3.5, 0.8));
    return g;
  }
  if (T.dir !== false) { const a = new THREE.Mesh(arrowGeo(5.4, 2.6), flat(T.color, 0.85)); a.position.set(0, 0.07, 0.6); a.renderOrder = 5; g.add(a); }
  if (mk.type === 'car') { const c = buildPrefab('car', { color: T.color }); g.add(c); }
  else if (mk.type === 'enemy') { g.add(buildPrefab('_person', { color: T.color })); }
  else { // سارية وعلم
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 6), flat('#e5e7eb')); pole.position.y = 1.6; g.add(pole);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.8), flat(T.color)); fl.position.set(0.68, 2.75, 0); g.add(fl);
  }
  g.add(label(T.name, T.color, mk.type === 'car' ? 2.6 : mk.type === 'enemy' ? 2.5 : 4.0));
  g.userData.box = new THREE.Box3(new THREE.Vector3(-1.3, 0, -2.2), new THREE.Vector3(1.3, 3.2, 3.3));
  return g;
}
