// الأجسام الجاهزة: تُبنى من «وصفة» نصية (قائمة أجزاء بسيطة) فتُضاف أجسام جديدة دون تغيير الكود
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEG, color, MeshBuilder } from './util.js';
import { vertexMat, tintMat, glowMat } from './materials.js';
import { textTexture } from './textures.js';

const REG = new Map();    // id → الوصفة
const BUILT = new Map();  // id → الهندسة المجهّزة

export function registerPrefab(id, def, builtin = false) {
  const old = REG.get(id); if (old && old.builtin && !builtin) return;  // الأجسام الأساسية لا تستبدلها وصفة من ملف
  REG.set(id, { ...def, id, builtin }); BUILT.delete(id);
}
export function unregisterPrefab(id) { const d = REG.get(id); if (d && !d.builtin) { REG.delete(id); BUILT.delete(id); } }
/** وصفة الجسم كما تُكتب في الملف (بلا حقول داخلية) */
export function prefabRecipe(id) { const d = REG.get(id); if (!d) return null; const { id: _i, builtin: _b, fixed: _f, ...rest } = d; return rest; }
export function registerPrefabs(obj, builtin = false) { for (const id in obj || {}) if (obj[id] && Array.isArray(obj[id].parts)) registerPrefab(id, obj[id], builtin); }
export const getPrefab = (id) => REG.get(id);
export const listPrefabs = () => [...REG.values()];
export const customPrefabs = () => { const o = {}; for (const d of REG.values()) if (!d.builtin) { const { id, builtin, fixed, ...rest } = d; o[id] = rest; } return o; };

function strip(g) { // رؤوس غير مفهرسة: موضع + عمودي فقط
  if (g.index) g = g.toNonIndexed();
  for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal') g.deleteAttribute(a);
  return g;
}
function wedgeGeo(w, h, d) { // منحدر يرتفع باتجاه +z
  const hw = w / 2, hd = d / 2, mb = new MeshBuilder();
  mb.quad([-hw, h, hd], [hw, h, hd], [hw, 0, -hd], [-hw, 0, -hd]);
  mb.quad([-hw, 0, hd], [hw, 0, hd], [hw, h, hd], [-hw, h, hd]);
  mb.tri([hw, 0, hd], [hw, 0, -hd], [hw, h, hd]); mb.tri([-hw, 0, -hd], [-hw, 0, hd], [-hw, h, hd]);
  return mb.geometry();
}
function roofGeo(w, h, d) { // منشور مثلثي: القمّة على طول x
  const hw = w / 2, hd = d / 2, mb = new MeshBuilder();
  mb.quad([-hw, 0, hd], [hw, 0, hd], [hw, h, 0], [-hw, h, 0]); mb.quad([hw, 0, -hd], [-hw, 0, -hd], [-hw, h, 0], [hw, h, 0]);
  mb.tri([hw, 0, hd], [hw, 0, -hd], [hw, h, 0]); mb.tri([-hw, 0, -hd], [-hw, 0, hd], [-hw, h, 0]);
  return mb.geometry();
}
function partGeo(p) {
  const S = p.size || [1, 1, 1]; let g;
  const r = p.radius ?? 0.5, h = p.height ?? 1;
  switch (p.shape) {
    case 'cyl': g = new THREE.CylinderGeometry(Array.isArray(r) ? r[0] : r, Array.isArray(r) ? r[1] : r, h, p.sides || 12); g.translate(0, h / 2, 0); break;
    case 'cone': g = new THREE.ConeGeometry(r, h, p.sides || 12); g.translate(0, h / 2, 0); break;
    case 'sphere': g = new THREE.IcosahedronGeometry(r, p.detail ?? 1); g.translate(0, r, 0); break;
    case 'ball': g = new THREE.SphereGeometry(r, 14, 10); g.translate(0, r, 0); break;
    case 'dome': g = new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2); break;
    case 'torus': { const t = p.tube ?? 0.15; g = new THREE.TorusGeometry(r, t, 8, 16); g.rotateX(Math.PI / 2); g.translate(0, t, 0); break; }
    case 'wedge': g = wedgeGeo(S[0], S[1], S[2]); break;
    case 'roof': g = roofGeo(S[0], S[1], S[2]); break;
    case 'panel': g = new THREE.BoxGeometry(S[0], S[1], p.depth ?? 0.08); g.translate(0, S[1] / 2, 0); break;
    default: g = new THREE.BoxGeometry(S[0], S[1], S[2]); g.translate(0, S[1] / 2, 0);
  }
  return strip(g);
}
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
function partMatrix(pos, rot, sq) {
  _e.set((rot[0] || 0) * DEG, (rot[1] || 0) * DEG, (rot[2] || 0) * DEG, 'YXZ'); _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_v.set(pos[0] || 0, pos[1] || 0, pos[2] || 0), _q, _s.set(sq[0], sq[1], sq[2]));
}
/** كل نُسخ الجزء بعد التكرار الدائري (ring) والمرآة (mirror) */
function copies(p) {
  const pos = p.pos || [0, 0, 0], rot = p.rot || [0, 0, 0], sq = p.squash || [1, 1, 1];
  let list = [{ pos, rot }];
  if (p.mirror) {
    const mx = p.mirror.includes('x'), mz = p.mirror.includes('z'), out = [];
    for (const c of list) {
      out.push(c);
      if (mx) out.push({ pos: [-c.pos[0], c.pos[1], c.pos[2]], rot: [c.rot[0] || 0, -(c.rot[1] || 0), -(c.rot[2] || 0)] });
    }
    list = out;
    if (mz) { const o2 = []; for (const c of list) { o2.push(c); o2.push({ pos: [c.pos[0], c.pos[1], -c.pos[2]], rot: [-(c.rot[0] || 0), -(c.rot[1] || 0), c.rot[2] || 0] }); } list = o2; }
  }
  const mats = list.map((c) => partMatrix(c.pos, c.rot, sq));
  if (p.ring > 1) {
    const out = [];
    for (let k = 0; k < p.ring; k++) { const ry = new THREE.Matrix4().makeRotationY(((p.ringStart || 0) + k * 360 / p.ring) * DEG); for (const m of mats) out.push(ry.clone().multiply(m)); }
    return out;
  }
  return mats;
}

function compile(id) {
  let c = BUILT.get(id); if (c) return c;
  const def = REG.get(id); if (!def) return null;
  const bins = { fixed: [], tint: [], glow: [] }, texts = [], solids = [];
  for (const p of def.parts || []) {
    const base = partGeo(p);
    const col = p.tint ? new THREE.Color(p.shade ?? 1, p.shade ?? 1, p.shade ?? 1) : color(p.color || '#cccccc');
    const n = base.attributes.position.count, ca = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { ca[i * 3] = col.r; ca[i * 3 + 1] = col.g; ca[i * 3 + 2] = col.b; }
    base.setAttribute('color', new THREE.BufferAttribute(ca, 3));
    base.computeBoundingBox();
    for (const m of copies(p)) {
      const g = base.clone().applyMatrix4(m);
      bins[p.glow ? 'glow' : p.tint ? 'tint' : 'fixed'].push(g);
      if (p.text) texts.push({ m, w: p.size[0], h: p.size[1], depth: p.depth ?? 0.08, bg: p.color || '#1f6fe0', fg: p.textColor || '#ffffff' });
      if (p.solid) { const b = base.boundingBox.clone().applyMatrix4(m); solids.push(b); }
    }
    base.dispose();
  }
  c = { def, texts, solids, box: new THREE.Box3() };
  for (const k of ['fixed', 'tint', 'glow']) {
    if (!bins[k].length) { c[k] = null; continue; }
    const g = bins[k].length === 1 ? bins[k][0] : mergeGeometries(bins[k], false);
    if (bins[k].length > 1) bins[k].forEach((x) => x.dispose());
    g.computeBoundingBox(); g.computeBoundingSphere(); g.userData.shared = true;
    c.box.union(g.boundingBox); c[k] = g;
  }
  if (c.box.isEmpty()) c.box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
  BUILT.set(id, c); return c;
}
export function prefabInfo(id) { return compile(id); }

let _plane = null;
const _textMats = new Map();
function textMat(tex) { let m = _textMats.get(tex); if (!m) { m = new THREE.MeshBasicMaterial({ map: tex }); _textMats.set(tex, m); } return m; }
/** ينشئ نسخة من الجسم الجاهز (بلون ونص اختياريين) */
export function buildPrefab(id, obj = {}) {
  const c = compile(id); if (!c) return null;
  const g = new THREE.Group(), def = c.def;
  const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; g.add(m); };
  if (c.fixed) add(c.fixed, vertexMat());
  if (c.tint) add(c.tint, tintMat(obj.color || def.tint || '#d83a3a'));
  if (c.glow) { const m = new THREE.Mesh(c.glow, glowMat()); g.add(m); }
  const text = obj.text ?? def.text ?? '';
  if (c.texts.length && text) {
    if (!_plane) { _plane = new THREE.PlaneGeometry(1, 1); _plane.userData.shared = true; }
    for (const t of c.texts) {
      const mat = textMat(textTexture(text, obj.color || t.bg, t.fg, t.w / t.h));
      for (const side of [1, -1]) {
        const pl = new THREE.Mesh(_plane, mat);
        const local = new THREE.Matrix4().makeTranslation(0, t.h / 2, side * (t.depth / 2 + 0.012));
        if (side < 0) local.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
        local.multiply(new THREE.Matrix4().makeScale(t.w, t.h, 1));
        pl.applyMatrix4(new THREE.Matrix4().multiplyMatrices(t.m, local));
        g.add(pl);
      }
    }
  }
  g.userData.box = c.box;
  return g;
}
