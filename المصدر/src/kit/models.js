// المجسّمات المستوردة (GLB): تحميلها وضبط حجمها وإنشاء نسخ منها
import * as THREE from 'three';
import { hyp3 } from './util.js';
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
  // سطح المجسّم الحقيقي: مثلّثاته نفسها (لا شبكة تقريبية)، موزّعة على خانات من فوق لسرعة البحث.
  // ارتفاع الأرض عند نقطة = أعلى مثلّث تحتها (دون حدّ أعلى)، والجدران = المثلّثات القائمة
  root.updateMatrixWorld(true);
  const T = [], v = new THREE.Vector3();
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, ymin = Infinity, ymax = -Infinity;
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.geometry || !o.geometry.attributes.position) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count, W = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); W[i * 3] = v.x; W[i * 3 + 1] = v.y; W[i * 3 + 2] = v.z; }
    for (let t = 0; t + 2 < n; t += 3) for (const q of [t, t + 1, t + 2]) {
      const k = (idx ? idx.getX(q) : q) * 3, X = W[k], Y = W[k + 1], Z = W[k + 2]; T.push(X, Y, Z);
      if (X < x0) x0 = X; if (X > x1) x1 = X; if (Z < z0) z0 = Z; if (Z > z1) z1 = Z; if (Y < ymin) ymin = Y; if (Y > ymax) ymax = Y;
    }
  });
  const n = T.length / 9; if (!n || !isFinite(ymin)) return null;
  const V = Float32Array.from(T), F = new Float32Array(n * 9), N = new Float32Array(n * 3), Y = new Float32Array(n * 2);
  for (let t = 0; t < n; t++) {
    const o = t * 9, ax = V[o], ay = V[o + 1], az = V[o + 2], bx = V[o + 3], by = V[o + 4], bz = V[o + 5], cx = V[o + 6], cy = V[o + 7], cz = V[o + 8];
    const ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const l = hyp3(nx, ny, nz);
    if (!(l > 1e-12)) { F[o] = NaN; Y[t * 2] = Infinity; Y[t * 2 + 1] = -Infinity; continue; }   // مثلّث بلا مساحة (رؤوسه على خطّ): لا أرض فيه ولا جدار
    nx /= l; ny /= l; nz /= l;
    N[t * 3] = nx; N[t * 3 + 1] = ny; N[t * 3 + 2] = nz; Y[t * 2] = Math.min(ay, by, cy); Y[t * 2 + 1] = Math.max(ay, by, cy);
    // معاملات الموضع داخل المثلّث من فوق (للارتفاع عند نقطة)؛ القائم تماماً لا أرض فيه
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-10 || Math.abs(ny) < 0.02) { F[o] = NaN; continue; }
    F[o] = (bz - cz) / d; F[o + 1] = (cx - bx) / d; F[o + 2] = (cz - az) / d; F[o + 3] = (ax - cx) / d; F[o + 4] = cx; F[o + 5] = cz; F[o + 6] = ay; F[o + 7] = by; F[o + 8] = cy;
  }
  const ext = Math.max(x1 - x0, z1 - z0), bs = Math.min(4, Math.max(0.12, ext / 64));
  const bnx = Math.floor((x1 - x0) / bs) + 1, bnz = Math.floor((z1 - z0) / bs) + 1, B = bnx * bnz;
  const start = new Int32Array(B + 1), span = (t, f) => {
    const o = t * 9, i0 = Math.max(0, Math.floor((Math.min(V[o], V[o + 3], V[o + 6]) - x0) / bs)), i1 = Math.min(bnx - 1, Math.floor((Math.max(V[o], V[o + 3], V[o + 6]) - x0) / bs));
    const j0 = Math.max(0, Math.floor((Math.min(V[o + 2], V[o + 5], V[o + 8]) - z0) / bs)), j1 = Math.min(bnz - 1, Math.floor((Math.max(V[o + 2], V[o + 5], V[o + 8]) - z0) / bs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * bnx + i);
  };
  for (let t = 0; t < n; t++) span(t, (k) => { start[k + 1]++; });
  for (let k = 0; k < B; k++) start[k + 1] += start[k];
  const fill = Int32Array.from(start), list = new Int32Array(start[B]);
  for (let t = 0; t < n; t++) span(t, (k) => { list[fill[k]++] = t; });
  return { n, V, F, N, Y, x0, x1, z0, z1, ymin, ymax, bs, bnx, bnz, start, list, mark: new Uint32Array(n), stamp: 0 };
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
