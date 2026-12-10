// صور مصغّرة حقيقية للأجسام والمجسّمات (تُرسم مرة واحدة ثم تُخزَّن)
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildPrefab, buildModel, prefabInfo, getModel, disposeObject } from '../kit/index.js';

let r = null, scene = null, cam = null, timer = 0;
const cache = new Map();

function ensure() {
  if (r) return;
  r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(160, 160, false); r.toneMapping = THREE.ACESFilmicToneMapping; r.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  try { const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); } catch (e) { /* */ }
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.25));
  const d = new THREE.DirectionalLight(0xffffff, 2.4); d.position.set(-2, 4, 3); scene.add(d);
  cam = new THREE.PerspectiveCamera(28, 1, 0.05, 4000);
}
/** نحرّر سياق الرسم بعد قليل حتى لا يبقى يحجز ذاكرة */
function release() {
  clearTimeout(timer);
  timer = setTimeout(() => { if (!r) return; try { r.dispose(); r.forceContextLoss(); } catch (e) { /* */ } r = null; scene = null; }, 4000);
}
function shoot(obj, box) {
  ensure();
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()), rad = Math.max(0.2, s.length() / 2);
  scene.add(obj);
  const dir = new THREE.Vector3(0.9, 0.62, 1.25).normalize(), dist = rad / Math.sin(14 * Math.PI / 180) * 1.02;
  cam.position.copy(c).addScaledVector(dir, dist); cam.near = dist / 50; cam.far = dist * 4; cam.updateProjectionMatrix(); cam.lookAt(c);
  r.render(scene, cam);
  const url = r.domElement.toDataURL('image/png');
  scene.remove(obj); release();
  return url;
}
/** صورة مصغّرة لنوع جسم ("palm" أو "model:اسم") */
export function thumbOf(type) {
  if (cache.has(type)) return cache.get(type);
  let url = '';
  try {
    if (type.startsWith('model:')) { const m = getModel(type.slice(6)); if (m) { const o = buildModel(m.name); url = shoot(o, m.box); disposeObject(o); } }
    else { const info = prefabInfo(type); if (info) { const o = buildPrefab(type, {}); url = shoot(o, info.box); disposeObject(o); } }
  } catch (e) { url = ''; }
  cache.set(type, url); return url;
}
export function dropThumb(type) { cache.delete(type); }
