// المجسّمات المستوردة (GLB): تحميلها وضبط حجمها وإنشاء نسخ منها
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
try { loader.setMeshoptDecoder(MeshoptDecoder); } catch (e) { /* اختياري */ }

const MODELS = new Map(); // الاسم → { name, file, bytes, longest, template, box, tris, skinned }
export const getModel = (name) => MODELS.get(name);
export const listModels = () => [...MODELS.values()];
export const hasModel = (name) => MODELS.has(name);
export function removeModel(name) { MODELS.delete(name); }

/** يقرأ جزء JSON من ملف GLB (للتحقق السريع قبل التحميل) */
export function readGlbJson(buffer) {
  try {
    const dv = new DataView(buffer);
    if (dv.getUint32(0, true) !== 0x46546c67) return null;
    const len = dv.getUint32(12, true);
    return JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, len)));
  } catch (e) { return null; }
}

const _p = new THREE.Vector3();
/**
 * الصندوق الدقيق لما يُرى فعلاً من المجسّم، محسوباً من رؤوسه رأساً رأساً في وضعه النهائي.
 * (الصندوق التقريبي Box3.setFromObject ينتفخ حين تكون في المجسّم أجزاء مدوَّرة، فيبدو المجسّم معلّقاً في الهواء.)
 * لا تدخل فيه الأجزاء المخفية، ولا الألواح الشفافة المسطّحة (ظل زائف أو لوح مساعد تحت المجسّم).
 */
function visibleBox(scene) {
  const parts = [];
  scene.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const pos = o.geometry.getAttribute('position'); if (!pos || !pos.count) return;
    for (let a = o; a; a = a.parent) { if (a.visible === false) return; if (a === scene) break; }
    const mats = (Array.isArray(o.material) ? o.material : [o.material]).filter(Boolean);
    if (mats.length && mats.every((m) => m.visible === false || (m.transparent && m.opacity <= 0.02))) return;
    const b = new THREE.Box3();
    if (o.isInstancedMesh) { if (o.boundingBox === null) o.computeBoundingBox(); b.copy(o.boundingBox).applyMatrix4(o.matrixWorld); }
    else {
      const n = pos.count, posed = o.isSkinnedMesh || !!(o.morphTargetInfluences && o.morphTargetInfluences.some((w) => w));
      // الرؤوس التي لا يستعملها أي مثلث لا تُرى، فلا تُحسب
      let used = null; const idx = o.geometry.index;
      if (idx && idx.count <= n * 12) { used = new Uint8Array(n); const ia = idx.array; for (let j = 0; j < ia.length; j++) used[ia[j]] = 1; }
      const step = posed && n > 240000 ? Math.ceil(n / 120000) : 1;
      for (let i = 0; i < n; i += step) {
        if (used && !used[i]) continue;
        if (posed) o.getVertexPosition(i, _p); else _p.fromBufferAttribute(pos, i);
        b.expandByPoint(_p.applyMatrix4(o.matrixWorld));
      }
    }
    if (b.isEmpty() || !isFinite(b.min.y) || !isFinite(b.max.y)) return;
    parts.push({ b, clear: mats.length > 0 && mats.every((m) => m.transparent && !(m.alphaTest > 0)) });
  });
  if (!parts.length) return null;
  const all = new THREE.Box3(); for (const q of parts) all.union(q.b);
  const H = all.max.y - all.min.y;
  const solid = parts.filter((q) => !(q.clear && q.b.max.y - q.b.min.y <= H * 0.02));
  const box = new THREE.Box3(); for (const q of (solid.length ? solid : parts)) box.union(q.b);
  return box;
}

/**
 * يحمّل مجسّماً من بيانات GLB ويسجّله بالاسم.
 * meta.longest: طول أطول ضلع بالمتر عند المقياس 1 (إن غاب يُختار حجم معقول)
 */
export function parseModel(name, buffer, meta = {}) {
  return new Promise((resolve, reject) => {
    const json = readGlbJson(buffer);
    if (json && (json.extensionsRequired || []).includes('KHR_draco_mesh_compression')) {
      reject(new Error('هذا المجسّم مضغوط بطريقة Draco غير المدعومة هنا. أعد تنزيله أو تصديره بصيغة GLB بدون ضغط.')); return;
    }
    loader.parse(buffer, '', (gltf) => {
      try {
        const scene = gltf.scene || gltf.scenes[0];
        scene.updateMatrixWorld(true);
        // المقياس يُحسب من الصندوق التقريبي كما كان دائماً، حتى لا يتغيّر حجم أي مجسّم موضوع في خريطة سابقة
        const box = new THREE.Box3().setFromObject(scene);
        if (box.isEmpty()) throw new Error('المجسّم فارغ');
        const size = box.getSize(new THREE.Vector3());
        const natural = Math.max(size.x, size.y, size.z) || 1;
        // أما القاعدة والمركز والإطار فمن الصندوق الدقيق لما يُرى، فيقف المجسّم على الأرض تماماً
        let vis = null; try { vis = visibleBox(scene); } catch (e) { vis = null; }
        if (!vis || vis.isEmpty()) vis = box;
        const vs = vis.getSize(new THREE.Vector3()), c = vis.getCenter(new THREE.Vector3());
        const longest = meta.longest > 0 ? meta.longest : (natural >= 0.4 && natural <= 40 ? Math.round(natural * 100) / 100 : 4);
        const k = longest / natural;
        const holder = new THREE.Group(); holder.add(scene);
        holder.scale.setScalar(k); holder.position.set(-c.x * k, -vis.min.y * k, -c.z * k);
        const template = new THREE.Group(); template.add(holder);
        let tris = 0, skinned = false;
        scene.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true; o.receiveShadow = true;
            const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
            g.userData.shared = true;
            if (o.isSkinnedMesh) { skinned = true; o.frustumCulled = false; }
          }
        });
        const nb = new THREE.Box3(new THREE.Vector3(-vs.x * k / 2, 0, -vs.z * k / 2), new THREE.Vector3(vs.x * k / 2, vs.y * k, vs.z * k / 2));
        const real = Math.round(Math.max(vs.x, vs.y, vs.z) * k * 100) / 100;          // الطول الظاهر فعلاً بالمتر عند المقياس 1
        const entry = { name, file: meta.file || name + '.glb', bytes: buffer, size: buffer.byteLength, longest, real, template, box: nb, tris: Math.round(tris), skinned };
        MODELS.set(name, entry); resolve(entry);
      } catch (e) { reject(e); }
    }, (err) => reject(new Error('تعذّر قراءة المجسّم: ' + (err && err.message ? err.message : err))));
  });
}

/**
 * سطح المجسّم كما هو (لا صندوقه): شبكة نقاط في فضاء المجسّم (قاعدته y=0) لكلٍّ منها أعلى ما فيها من المجسّم (top) وأدناه (bot)،
 * و«الارتفاع المفاجئ» عن جيرانها (rise): حافة يُصطدم بها إن تجاوزت ما تصعده العجلة. يُحسب مرّة لكل مجسّم.
 * { x0, z0, cs, nx, nz, top, bot, rise, ymin, ymax } — العقد الفارغة top = NaN
 */
export function modelSurface(name) {
  const e = MODELS.get(name); if (!e) return null;
  if (e.surf === undefined) { try { e.surf = buildSurface(e.template); } catch (err) { e.surf = null; } }
  return e.surf;
}
function buildSurface(root) {
  root.updateMatrixWorld(true);
  const T = [], v = new THREE.Vector3(), box = new THREE.Box3();
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.geometry || !o.geometry.attributes.position) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count, W = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); W[i * 3] = v.x; W[i * 3 + 1] = v.y; W[i * 3 + 2] = v.z; box.expandByPoint(v); }
    for (let t = 0; t + 2 < n; t += 3) for (const q of [t, t + 1, t + 2]) { const k = (idx ? idx.getX(q) : q) * 3; T.push(W[k], W[k + 1], W[k + 2]); }
  });
  if (!T.length || box.isEmpty()) return null;
  const ext = Math.max(box.max.x - box.min.x, box.max.z - box.min.z), cs = Math.max(ext / 128, 0.04);
  const x0 = box.min.x, z0 = box.min.z, nx = Math.floor((box.max.x - x0) / cs) + 2, nz = Math.floor((box.max.z - z0) / cs) + 2;
  const top = new Float32Array(nx * nz).fill(NaN), bot = new Float32Array(nx * nz).fill(NaN);
  const put = (k, y) => { if (!(top[k] >= y)) top[k] = y; if (!(bot[k] <= y)) bot[k] = y; };
  const near = (x, z, y) => { const i = Math.round((x - x0) / cs), j = Math.round((z - z0) / cs); if (i >= 0 && j >= 0 && i < nx && j < nz) put(j * nx + i, y); };
  for (let t = 0; t < T.length; t += 9) {
    const ax = T[t], ay = T[t + 1], az = T[t + 2], bx = T[t + 3], by = T[t + 4], bz = T[t + 5], cx = T[t + 6], cy = T[t + 7], cz = T[t + 8];
    // حواف المثلث: تلتقط الأجزاء الرقيقة والعمودية (أرجل، جوانب، حواف)
    for (const [px, py, pz, qx, qy, qz] of [[ax, ay, az, bx, by, bz], [bx, by, bz, cx, cy, cz], [cx, cy, cz, ax, ay, az]]) {
      const m = Math.max(1, Math.ceil(Math.hypot(qx - px, qz - pz, qy - py) / (cs * 0.5)));
      for (let k = 0; k <= m; k++) { const f = k / m; near(px + (qx - px) * f, pz + (qz - pz) * f, py + (qy - py) * f); }
    }
    // وجه المثلث من فوق: كل عقدة داخله تأخذ ارتفاعه عندها
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-12) continue;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - x0) / cs - 1e-6)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - x0) / cs + 1e-6));
    const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - z0) / cs - 1e-6)), j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - z0) / cs + 1e-6));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = x0 + i * cs, pz = z0 + j * cs;
      const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d, l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d, l3 = 1 - l1 - l2;
      if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
      put(j * nx + i, l1 * ay + l2 * by + l3 * cy);
    }
  }
  // الارتفاع المفاجئ عن الجيران (والفارغ منها أرضٌ عند القاعدة)
  const rise = new Float32Array(nx * nz); let ymin = Infinity, ymax = -Infinity;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, t = top[k]; if (Number.isNaN(t)) continue;
    ymin = Math.min(ymin, bot[k]); ymax = Math.max(ymax, t);
    let r = 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj, q = a >= 0 && b >= 0 && a < nx && b < nz ? top[b * nx + a] : NaN;
      r = Math.max(r, t - (Number.isNaN(q) ? 0 : q));
    }
    rise[k] = r;
  }
  if (!isFinite(ymin)) return null;
  return { x0, z0, cs, nx, nz, top, bot, rise, ymin, ymax };
}

let _phGeo = null, _phMat = null;
const _tinted = new Map();
/** خامة مصبوغة (تُضرب ألوانها في اللون المطلوب) — تُخزَّن ليتشاركها كل من له اللون نفسه */
function tinted(mat, hex) {
  if (!mat || !mat.color) return mat;
  const k = mat.uuid + hex; let m = _tinted.get(k);
  if (!m) { m = mat.clone(); m.color.multiply(new THREE.Color(hex)); _tinted.set(k, m); }
  return m;
}
/** نسخة من المجسّم (أو صندوق بديل إن لم يكن محمّلاً). tint: لون اختياري يُصبغ به */
export function buildModel(name, tint) {
  const e = MODELS.get(name);
  if (!e) {
    if (!_phGeo) { _phGeo = new THREE.BoxGeometry(2, 2, 2).translate(0, 1, 0); _phGeo.userData.shared = true; _phMat = new THREE.MeshLambertMaterial({ color: 0xff4fd8, transparent: true, opacity: 0.55 }); }
    const m = new THREE.Mesh(_phGeo, _phMat); const g = new THREE.Group(); g.add(m);
    g.userData.box = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1)); g.userData.missing = true;
    return g;
  }
  const g = e.skinned ? SkeletonUtils.clone(e.template) : e.template.clone();
  if (tint && /^#[0-9a-f]{6}$/i.test(tint)) g.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map((m) => tinted(m, tint)) : tinted(o.material, tint); });
  g.userData.box = e.box; g.userData.model = name;
  return g;
}
