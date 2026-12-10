// الاستيراد والتصدير: ملف الخريطة، المجسّمات GLB/GLTF، والنسخ إلى الحافظة
import { serializeMap, normalizeMap, getModel, hasModel, parseModel, registerPrefabs, customPrefabs, prefabRecipe, getPrefab } from '../kit/index.js';
import { ed } from './core.js';
import { store } from './store.js';

// ---------- base64 ----------
export function b64encode(buffer) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => { const s = fr.result; res(s.slice(s.indexOf(',') + 1)); };
    fr.onerror = () => rej(fr.error); fr.readAsDataURL(new Blob([buffer]));
  });
}
export function b64decode(s) {
  if (s.startsWith('data:')) s = s.slice(s.indexOf(',') + 1);
  if (/[^A-Za-z0-9+/=]/.test(s)) s = s.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = s.length, pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0, out = new Uint8Array(Math.floor(len / 4) * 3 - pad), CH = 262144;
  let o = 0;
  for (let p = 0; p < len; p += CH) { const bin = atob(s.slice(p, p + CH)); for (let j = 0; j < bin.length; j++) out[o++] = bin.charCodeAt(j); }
  return out.buffer;
}

// في الموقع المنشور على Claude يُحفظ الملف عبر خدمة «downloads»؛ وفي الملف العادي بالطريقة المعتادة
const dlNs = (() => { try { return window.claude && typeof window.claude.use === 'function' ? window.claude.use('downloads').catch(() => null) : null; } catch (e) { return null; } })();
export async function download(name, parts, mime = 'application/json') {
  const blob = new Blob(parts, { type: mime });
  const ns = dlNs ? await Promise.race([dlNs, new Promise((r) => setTimeout(() => r(null), 1500))]) : null;
  if (ns) {
    try { await ns.save({ filename: name, data: blob }); return true; }
    catch (e) { if (e && (e.code === 'declined' || e.code === 'rate_limited')) return false; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
}
export async function copyText(text) {
  try { if (navigator.clipboard && window.isSecureContext !== false) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* نجرّب الطريقة القديمة */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch (e) { return false; }
}
export const safeName = (s) => (s || 'خريطة').trim().replace(/[\\/:*?"<>|#&']+/g, ' ').replace(/\s+/g, '-').slice(0, 60) || 'خريطة';

// ---------- تصدير الخريطة ----------
/** نص الوصف فقط (بدون بيانات المجسّمات) — قصير ويُلصق في المحادثة */
export function mapText() { syncMeta(); return serializeMap(ed.map); }
/** أجزاء الملف الكامل مع المجسّمات المستعملة */
export async function mapParts() {
  syncMeta();
  const text = serializeMap(ed.map, { modelData: (n) => (getModel(n) ? '\u0001' + n + '\u0001' : null), recipe: prefabRecipe });
  const bits = text.split('\u0001'), parts = [];
  for (let i = 0; i < bits.length; i++) parts.push(i % 2 ? await b64encode(getModel(bits[i]).bytes) : bits[i]);
  return parts;
}
/** يحدّث قسمَي models و prefabs في الخريطة بما هو مستعمل فعلاً */
export function syncMeta() {
  const m = ed.map, used = new Set(m.objects.map((o) => o.type));
  const models = {};
  for (const t of used) if (t.startsWith('model:')) {
    const n = t.slice(6), e = getModel(n), old = m.models[n] || {};
    models[n] = e ? { file: e.file, longest: e.longest, bytes: e.size } : { ...old };
    delete models[n].data;
  }
  m.models = models;
  const cp = customPrefabs(), pf = {}; for (const k in cp) if (used.has(k)) pf[k] = cp[k];
  m.prefabs = pf;
}

// ---------- استيراد الخريطة ----------
/** يقرأ نص ملف خريطة: يعيد الخريطة ويسجّل ما فيها من مجسّمات وأجسام مخصّصة */
export async function readMapText(text) {
  let raw;
  try { raw = JSON.parse(text); } catch (e) { throw new Error('الملف ليس نص JSON سليماً: ' + e.message); }
  if (!raw || typeof raw !== 'object' || (!raw.world && !raw.roads && !raw.objects && !raw.buildings)) {
    if (raw && raw.prefabs && !raw.format) { const n = await addPrefabPack(raw.prefabs); return { pack: n }; }
    throw new Error('هذا الملف ليس خريطة');
  }
  const missing = [], rename = {};
  for (const name of Object.keys(raw.models || {})) {
    const meta = raw.models[name] || {}; const data = meta.data; delete meta.data;
    if (data && typeof data === 'string') {
      try { const en = await addModel(name, b64decode(data), meta); if (en.name !== name) rename[name] = en.name; } catch (e) { missing.push(name); }
    } else if (!hasModel(name)) missing.push(name);
  }
  for (const from in rename) { // الاسم مستعمل لمجسّم آخر في مكتبتك: نحفظه باسم جديد
    raw.models[rename[from]] = raw.models[from]; delete raw.models[from];
    for (const o of raw.objects || []) if (o && o.type === 'model:' + from) o.type = 'model:' + rename[from];
  }
  if (raw.prefabs) await addPrefabPack(raw.prefabs);
  return { map: normalizeMap(raw), missing };
}
export async function addPrefabPack(prefabs) {
  registerPrefabs(prefabs, false);
  const all = (await store.get('kv', 'prefabs')) || {};
  let n = 0; for (const k in prefabs) { const d = getPrefab(k); if (prefabs[k] && Array.isArray(prefabs[k].parts) && d && !d.builtin && !d.fixed) { all[k] = prefabs[k]; n++; } }
  await store.set('kv', 'prefabs', all); ed.emit('library');
  return n;
}

// ---------- المجسّمات ----------
export const modelSlug = (file) => (file || 'model').replace(/\.[^.]+$/, '').trim().replace(/[\s:"'\\/]+/g, '-').slice(0, 40) || 'model';
/** يسجّل مجسّماً في المكتبة (الذاكرة + التخزين). إن كان الاسم مستعملاً لمجسّم مختلف يُضاف رقم */
export async function addModel(name, buffer, meta = {}) {
  if (hasModel(name)) {
    const ex = getModel(name);
    if (ex.size === buffer.byteLength) return ex;       // نفسه موجود
    let k = 2; while (hasModel(name + '-' + k) && getModel(name + '-' + k).size !== buffer.byteLength) k++;
    name = name + '-' + k; if (hasModel(name)) return getModel(name);
  }
  const entry = await parseModel(name, buffer, meta);
  await store.set('models', name, { name, file: entry.file, longest: entry.longest, bytes: buffer });
  ed.emit('library');
  return entry;
}
export async function loadStoredModels() {
  const all = (await store.all('models')) || [];
  for (const m of all) { try { if (m && m.bytes) await parseModel(m.name, m.bytes, { file: m.file, longest: m.longest }); } catch (e) { /* مجسّم تالف: نتجاهله */ } }
  const pf = await store.get('kv', 'prefabs'); if (pf) registerPrefabs(pf, false);
}

const readBuf = (f) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsArrayBuffer(f); });
export const readText = (f) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsText(f); });

/** يحوّل ملف .gltf مع ملفاته المرافقة (bin وصور) إلى GLB واحد دون أي تغيير في المحتوى */
async function gltfToGlb(gltfFile, others) {
  const json = JSON.parse(await readText(gltfFile));
  const byName = new Map(others.map((f) => [f.name.toLowerCase(), f]));
  const fetchUri = async (uri) => {
    if (uri.startsWith('data:')) return new Uint8Array(b64decode(uri));
    const base = decodeURIComponent(uri).split('/').pop().toLowerCase(), f = byName.get(base);
    if (!f) throw new Error('ينقص الملف المرافق «' + decodeURIComponent(uri).split('/').pop() + '» — اسحب كل ملفات المجسّم معاً');
    return new Uint8Array(await readBuf(f));
  };
  const chunks = [], base = []; let total = 0;
  const push = (u8) => { const off = total; chunks.push(u8); total += u8.byteLength; const p = (4 - (total % 4)) % 4; if (p) { chunks.push(new Uint8Array(p)); total += p; } return off; };
  for (const b of json.buffers || []) { const u8 = b.uri ? await fetchUri(b.uri) : new Uint8Array(0); base.push(push(u8)); }
  for (const bv of json.bufferViews || []) { bv.byteOffset = (bv.byteOffset || 0) + base[bv.buffer || 0]; bv.buffer = 0; }
  json.bufferViews = json.bufferViews || [];
  for (const im of json.images || []) {
    if (!im.uri) continue;
    const u8 = await fetchUri(im.uri), ext = im.uri.startsWith('data:') ? '' : im.uri.split('.').pop().toLowerCase();
    const off = push(u8); json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: u8.byteLength });
    im.bufferView = json.bufferViews.length - 1; if (!im.mimeType) im.mimeType = im.uri.startsWith('data:') ? im.uri.slice(5, im.uri.indexOf(';')) : (ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg');
    delete im.uri;
  }
  json.buffers = [{ byteLength: total }];
  return writeGlb(json, chunks, total);
}
function writeGlb(json, chunks, total) {
  let jb = new TextEncoder().encode(JSON.stringify(json)); const jp = (4 - (jb.byteLength % 4)) % 4;
  if (jp) { const t = new Uint8Array(jb.byteLength + jp); t.set(jb); t.fill(0x20, jb.byteLength); jb = t; }
  const out = new Uint8Array(12 + 8 + jb.byteLength + 8 + total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.byteLength, true);
  dv.setUint32(12, jb.byteLength, true); dv.setUint32(16, 0x4e4f534a, true); out.set(jb, 20);
  let o = 20 + jb.byteLength; dv.setUint32(o, total, true); dv.setUint32(o + 4, 0x004e4942, true); o += 8;
  for (const c of chunks) { out.set(c, o); o += c.byteLength; }
  return out.buffer;
}

/**
 * يخفّف مجسّماً بتصغير صوره الكبيرة إلى max بكسل (الشكل الهندسي لا يتغيّر).
 * يعيد البيانات الجديدة أو null إن لم يكن هناك ما يُصغَّر.
 */
export async function shrinkGlb(buffer, max = 1024) {
  const dv = new DataView(buffer); if (buffer.byteLength < 28 || dv.getUint32(0, true) !== 0x46546c67) return null;
  const jlen = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jlen)));
  if (20 + jlen + 8 > buffer.byteLength || !json.images || !json.bufferViews) return null;
  const bin = new Uint8Array(buffer, 20 + jlen + 8, dv.getUint32(20 + jlen, true)), repl = new Map();
  for (const im of json.images) {
    if (im.bufferView === undefined) continue;
    const bv = json.bufferViews[im.bufferView], mime = im.mimeType || 'image/png';
    if (!bv || (bv.buffer || 0) !== 0 || !/png|jpe?g|webp/.test(mime)) continue;
    const bytes = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    let bmp; try { bmp = await createImageBitmap(new Blob([bytes], { type: mime })); } catch (e) { continue; }
    const big = Math.max(bmp.width, bmp.height);
    if (big > max) {
      const k = max / big, c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const outMime = mime === 'image/png' ? 'image/png' : 'image/jpeg';
      const blob = await new Promise((r) => c.toBlob(r, outMime, 0.86));
      if (blob && blob.size < bytes.byteLength) { repl.set(im.bufferView, new Uint8Array(await blob.arrayBuffer())); im.mimeType = outMime; }
    }
    if (bmp.close) bmp.close();
  }
  if (!repl.size) return null;
  const chunks = []; let total = 0;
  json.bufferViews.forEach((bv, i) => {
    if ((bv.buffer || 0) !== 0) return;
    const src = repl.get(i) || bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    bv.byteOffset = total; bv.byteLength = src.byteLength; chunks.push(src); total += src.byteLength;
    const p = (4 - (total % 4)) % 4; if (p) { chunks.push(new Uint8Array(p)); total += p; }
  });
  json.buffers[0].byteLength = total; delete json.buffers[0].uri;
  return writeGlb(json, chunks, total);
}
/** يخفّف مجسّماً في المكتبة ويحفظه مكان الأصل. يعيد الحجم الجديد أو 0 إن لم يتغيّر */
export async function shrinkModel(name) {
  const e = getModel(name); if (!e) return 0;
  const nb = await shrinkGlb(e.bytes); if (!nb || nb.byteLength >= e.size) return 0;
  const en = await parseModel(name, nb, { file: e.file, longest: e.longest });
  await store.set('models', name, { name, file: en.file, longest: en.longest, bytes: nb });
  return nb.byteLength;
}

/**
 * يستقبل ملفات أُفلتت أو اختيرت: خرائط json، مجسّمات glb/gltf.
 * يعيد { models:[entry], maps:[text], errors:[msg] }
 */
export async function takeFiles(fileList) {
  const files = [...fileList], out = { models: [], maps: [], errors: [] };
  const ext = (f) => (f.name.split('.').pop() || '').toLowerCase();
  const gltfs = files.filter((f) => ext(f) === 'gltf'), rest = files.filter((f) => !['gltf', 'glb', 'json', 'txt'].includes(ext(f)));
  for (const f of files) {
    try {
      const x = ext(f);
      if (x === 'glb') out.models.push(await addModel(modelSlug(f.name), await readBuf(f), { file: f.name }));
      else if (x === 'gltf') out.models.push(await addModel(modelSlug(f.name), await gltfToGlb(f, rest), { file: f.name.replace(/\.gltf$/i, '.glb') }));
      else if (x === 'json' || x === 'txt') out.maps.push(await readText(f));
      else if (!gltfs.length) out.errors.push('«' + f.name + '»: نوع غير معروف. المقبول: خرائط json ومجسّمات glb أو gltf');
    } catch (e) { out.errors.push('«' + f.name + '»: ' + (e && e.message ? e.message : e)); }
  }
  return out;
}
