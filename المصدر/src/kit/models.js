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
        const box = new THREE.Box3().setFromObject(scene);
        if (box.isEmpty()) throw new Error('المجسّم فارغ');
        const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
        const natural = Math.max(size.x, size.y, size.z) || 1;
        const longest = meta.longest > 0 ? meta.longest : (natural >= 0.4 && natural <= 40 ? Math.round(natural * 100) / 100 : 4);
        const k = longest / natural;
        const holder = new THREE.Group(); holder.add(scene);
        holder.scale.setScalar(k); holder.position.set(-c.x * k, -box.min.y * k, -c.z * k);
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
        const nb = new THREE.Box3(new THREE.Vector3(-size.x * k / 2, 0, -size.z * k / 2), new THREE.Vector3(size.x * k / 2, size.y * k, size.z * k / 2));
        const entry = { name, file: meta.file || name + '.glb', bytes: buffer, size: buffer.byteLength, longest, template, box: nb, tris: Math.round(tris), skinned };
        MODELS.set(name, entry); resolve(entry);
      } catch (e) { reject(e); }
    }, (err) => reject(new Error('تعذّر قراءة المجسّم: ' + (err && err.message ? err.message : err))));
  });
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
