// فصل الأجزاء المتفرّقة في مجسّم GLB: كل جزء يصير مجسّماً مستقلاً في المكتبة، ويُوضع في مكانه تماماً فيبدو المشهد كما كان
// الفصل على مستوى الملف نفسه (بلا إعادة تصدير): كل جزء يأخذ ما يخصّه فقط من شبكات وخامات وصور، فلا يتغيّر شكله ولا جودته
import * as THREE from 'three';
import { ed } from './core.js';
import { getModel, parseModel, removeModel, readGlbJson } from '../kit/index.js';
import { addModel, modelSlug } from './io.js';
import { add, remove, select, commit } from './actions.js';

const localM = (n) => {
  const m = new THREE.Matrix4();
  if (n.matrix) m.fromArray(n.matrix);
  else m.compose(new THREE.Vector3(...(n.translation || [0, 0, 0])), new THREE.Quaternion(...(n.rotation || [0, 0, 0, 1])), new THREE.Vector3(...(n.scale || [1, 1, 1])));
  return m;
};

/** أجزاء المجسّم: { json, bin, chain, parts:[رقم العقدة] } أو null إن لم يكن فيه أكثر من جزء (أو كان متحرّكاً بهيكل عظمي) */
export function glbParts(buffer) {
  const json = readGlbJson(buffer); if (!json || !json.nodes || !json.meshes) return null;
  if ((json.skins || []).length) return null;                                    // الشخصيات ذات الهيكل العظمي لا تُفصل
  const N = json.nodes, hasMesh = (i, seen = new Set()) => { if (seen.has(i)) return false; seen.add(i); const n = N[i]; return !!n && (n.mesh !== undefined || (n.children || []).some((c) => hasMesh(c, seen))); };
  const sc = (json.scenes || [])[json.scene || 0]; if (!sc || !sc.nodes) return null;
  let parts = sc.nodes.filter((i) => hasMesh(i)), chain = new THREE.Matrix4();
  // ننزل في الفروع الوحيدة (عقد التغليف) حتى نصل إلى أول مكان يتفرّع فيه المجسّم إلى أجزاء
  while (parts.length === 1) {
    const n = N[parts[0]]; if (n.mesh !== undefined) break;
    const kids = (n.children || []).filter((c) => hasMesh(c)); if (!kids.length) break;
    chain = chain.clone().multiply(localM(n)); parts = kids;
  }
  if (parts.length < 2) return null;
  const dv = new DataView(buffer), jlen = dv.getUint32(12, true), bin = 20 + jlen + 8 <= buffer.byteLength ? new Uint8Array(buffer, 20 + jlen + 8, dv.getUint32(20 + jlen, true)) : new Uint8Array(0);
  return { json, bin, chain, parts };
}
export function partCount(name) {
  const e = getModel(name); if (!e || !e.bytes) return 0;
  if (e._parts === undefined) { try { const p = glbParts(e.bytes); e._parts = p ? p.parts.length : 0; } catch (er) { e._parts = 0; } }
  return e._parts;
}

/** ملف GLB لجزء واحد: عقدته وما تحتها، بموضعها في المجسّم الأصلي (chain)، وما تحتاجه فقط من البيانات */
function partGlb(P, idx) {
  const J = P.json, map = (arr) => { const m = new Map(); return { m, get: (i) => { if (!m.has(i)) { m.set(i, m.size); arr.push(i); } return m.get(i); } }; };
  const nodesL = [], meshesL = [], matsL = [], texL = [], imgL = [], smpL = [], accL = [], bvL = [];
  const NO = map(nodesL), ME = map(meshesL), MA = map(matsL), TX = map(texL), IM = map(imgL), SM = map(smpL), AC = map(accL), BV = map(bvL);
  const walk = (i) => { NO.get(i); for (const c of J.nodes[i].children || []) walk(c); }; walk(idx);
  const out = { asset: J.asset || { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [], meshes: [], materials: [], textures: [], images: [], samplers: [], accessors: [], bufferViews: [], buffers: [] };
  if (J.extensionsUsed) out.extensionsUsed = J.extensionsUsed; if (J.extensionsRequired) out.extensionsRequired = J.extensionsRequired;
  const ch = P.chain.toArray(), ident = P.chain.equals(new THREE.Matrix4());
  out.nodes.push({ name: J.nodes[idx].name || 'part', ...(ident ? {} : { matrix: ch }), children: [1] });
  const texRef = (o) => {                                                         // كل مرجع صورة في الخامة (…Texture: {index}) يُعاد ترقيمه
    if (!o || typeof o !== 'object') return o;
    if (Array.isArray(o)) return o.map(texRef);
    const r = {}; for (const k in o) { const v = o[k]; r[k] = v && typeof v === 'object' && typeof v.index === 'number' && /texture$/i.test(k) ? { ...texRef(v), index: TX.get(v.index) } : texRef(v); }
    return r;
  };
  for (let q = 0; q < nodesL.length; q++) {
    const n = { ...J.nodes[nodesL[q]] }; delete n.skin; delete n.camera; delete n.extensions;
    if (n.children) n.children = n.children.map((c) => NO.get(c) + 1);
    if (n.mesh !== undefined) n.mesh = ME.get(n.mesh);
    out.nodes.push(n);
  }
  for (let q = 0; q < meshesL.length; q++) {
    const m = J.meshes[meshesL[q]];
    out.meshes.push({ ...m, primitives: m.primitives.map((p) => {
      const np = { ...p, attributes: {} }; for (const a in p.attributes) np.attributes[a] = AC.get(p.attributes[a]);
      if (p.indices !== undefined) np.indices = AC.get(p.indices);
      if (p.material !== undefined) np.material = MA.get(p.material);
      if (p.targets) np.targets = p.targets.map((t) => { const o = {}; for (const a in t) o[a] = AC.get(t[a]); return o; });
      return np;
    }) });
  }
  for (let q = 0; q < matsL.length; q++) out.materials.push(texRef(J.materials[matsL[q]]));
  for (let q = 0; q < texL.length; q++) {
    const t = { ...J.textures[texL[q]] };
    if (t.source !== undefined) t.source = IM.get(t.source);
    if (t.sampler !== undefined) t.sampler = SM.get(t.sampler);
    if (t.extensions) { t.extensions = JSON.parse(JSON.stringify(t.extensions)); for (const k in t.extensions) if (typeof t.extensions[k].source === 'number') t.extensions[k].source = IM.get(t.extensions[k].source); }
    out.textures.push(t);
  }
  for (let q = 0; q < imgL.length; q++) { const im = { ...J.images[imgL[q]] }; if (im.bufferView !== undefined) im.bufferView = BV.get(im.bufferView); out.images.push(im); }
  for (let q = 0; q < smpL.length; q++) out.samplers.push(J.samplers[smpL[q]]);
  for (let q = 0; q < accL.length; q++) {
    const a = JSON.parse(JSON.stringify(J.accessors[accL[q]]));
    if (a.bufferView !== undefined) a.bufferView = BV.get(a.bufferView);
    if (a.sparse) { a.sparse.indices.bufferView = BV.get(a.sparse.indices.bufferView); a.sparse.values.bufferView = BV.get(a.sparse.values.bufferView); }
    out.accessors.push(a);
  }
  const chunks = []; let total = 0;
  for (let q = 0; q < bvL.length; q++) {
    const bv = J.bufferViews[bvL[q]]; if ((bv.buffer || 0) !== 0) throw new Error('صيغة المجسّم غير مدعومة للفصل');
    const src = P.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength), nb = { ...bv, buffer: 0, byteOffset: total };
    chunks.push(src); total += src.byteLength; const p = (4 - (total % 4)) % 4; if (p) { chunks.push(new Uint8Array(p)); total += p; }
    out.bufferViews.push(nb);
  }
  out.buffers.push({ byteLength: total });
  for (const k of ['materials', 'textures', 'images', 'samplers', 'accessors', 'bufferViews', 'meshes']) if (!out[k].length) delete out[k];
  let jb = new TextEncoder().encode(JSON.stringify(out)); const jp = (4 - (jb.byteLength % 4)) % 4;
  if (jp) { const t = new Uint8Array(jb.byteLength + jp); t.set(jb); t.fill(0x20, jb.byteLength); jb = t; }
  const buf = new Uint8Array(12 + 8 + jb.byteLength + 8 + total), dv = new DataView(buf.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, buf.byteLength, true);
  dv.setUint32(12, jb.byteLength, true); dv.setUint32(16, 0x4e4f534a, true); buf.set(jb, 20);
  let o = 20 + jb.byteLength; dv.setUint32(o, total, true); dv.setUint32(o + 4, 0x004e4942, true); o += 8;
  for (const c of chunks) { buf.set(c, o); o += c.byteLength; }
  return buf.buffer;
}

/**
 * يفصل المجسّم الموضوع e إلى أجزائه: يسجّل كل جزء مجسّماً في المكتبة (بمقياس الأصل نفسه)، ويضعه في مكانه داخل المشهد،
 * ويحذف الأصل من الخريطة (يبقى في المكتبة). Ctrl+Z يعيده كما كان. يعيد عدد الأجزاء
 */
export async function splitObject(e) {
  const name = e.type.slice(6), src = getModel(name); if (!src) throw new Error('المجسّم غير محمّل');
  const P = glbParts(src.bytes); if (!P) throw new Error('هذا المجسّم قطعة واحدة: لا أجزاء متفرّقة فيه');
  const hO = src.template.children[0], kO = hO.scale.x, base = name.slice(0, 30), used = new Set();
  const s = Array.isArray(e.scale) ? e.scale : [e.scale || 1, e.scale || 1, e.scale || 1], th = (e.rot || 0) * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
  const X = e.pos[0], Z = e.pos[e.pos.length - 1], Y0 = e.pos.length === 3 ? e.pos[1] : ed.world.groundY(X, Z);
  const keep = {}; for (const k in e) if (!['type', 'pos', 'rot', 'scale', '_id'].includes(k) && k[0] !== '_') keep[k] = e[k];
  const placed = [];
  for (let i = 0; i < P.parts.length; i++) {
    const buf = partGlb(P, P.parts[i]);
    let nm = modelSlug(P.json.nodes[P.parts[i]].name || '').replace(/\.(fbx|obj|glb|gltf)$/i, ''); nm = base + '-' + (nm && nm !== 'model' ? nm.slice(0, 24) : 'جزء' + (i + 1));
    while (used.has(nm)) nm += '-' + (i + 1); used.add(nm);
    // مقياس الجزء = مقياس الأصل (فيبقى بحجمه الحقيقي نفسه): نقيس طوله الطبيعي أوّلاً
    const tmp = '__split_probe__'; const pr = await parseModel(tmp, buf, { longest: 1 }); const k1 = pr.template.children[0].scale.x; removeModel(tmp);
    const ent = await addModel(nm, buf, { file: nm + '.glb', longest: Math.round((kO / k1) * 10000) / 10000 });
    const hP = ent.template.children[0], dx = (hO.position.x - hP.position.x) * s[0], dy = (hO.position.y - hP.position.y) * s[1], dz = (hO.position.z - hP.position.z) * s[2];
    const px = X + dx * c + dz * sn, pz = Z - dx * sn + dz * c, py = Y0 + dy;
    const o = { type: 'model:' + ent.name, pos: e.pos.length === 3 || Math.abs(dy) > 0.01 ? [r3(px), r3(py), r3(pz)] : [r3(px), r3(pz)], rot: e.rot || 0, scale: Array.isArray(e.scale) ? [...e.scale] : (e.scale || 1), ...keep };
    placed.push(o);
  }
  remove(e, 'objects');
  for (const o of placed) add('objects', o, true);
  ed.world.refreshAllRoads && ed.world.refreshAllRoads();
  commit(); select(placed[0], 'objects'); ed.emit('library');
  return placed.length;
}
const r3 = (v) => Math.round(v * 1000) / 1000;
