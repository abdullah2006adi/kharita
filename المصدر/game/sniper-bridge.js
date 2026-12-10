// جسر «قنّاص الإجابات» ← ملفات الخرائط (kharita)
// يبني عالم الخريطة بالعدّة نفسها التي يستعملها المحرّر، ويجيب اللعبة عن التصادم والأرضية والرصاص.
// اللعبة تستعمل THREE العامّ، وهذا الملف يُحزَم ليستعمله هو أيضاً (انظر build-sniper.mjs).
import { World, Physics, normalizeMap, parseModel, registerPrefabs, getTexture, DEG, clamp, DECK_H, DECK_T } from '../src/kit/index.js';

// ---------------- قراءة ملف الخريطة ----------------
function b64decode(s) {
  if (s.startsWith('data:')) s = s.slice(s.indexOf(',') + 1);
  if (/[^A-Za-z0-9+/=]/.test(s)) s = s.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = s.length, pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0, out = new Uint8Array(Math.floor(len / 4) * 3 - pad), CH = 262144;
  let o = 0;
  for (let p = 0; p < len; p += CH) { const bin = atob(s.slice(p, p + CH)); for (let j = 0; j < bin.length; j++) out[o++] = bin.charCodeAt(j); }
  return out.buffer;
}

/** يقرأ نص الخريطة ويجهّز مجسّماتها. id يميّز مجسّمات كل خريطة عن غيرها */
async function prepare(text, id) {
  let raw;
  try { raw = JSON.parse(text); } catch (e) { throw new Error('الملف ليس ملف خريطة سليماً'); }
  if (!raw || typeof raw !== 'object' || (!raw.world && !raw.roads && !raw.objects && !raw.buildings && !raw.walls)) throw new Error('هذا الملف ليس خريطة من «محرّر الخرائط»');
  const missing = [];
  for (const name of Object.keys(raw.models || {})) {
    const meta = raw.models[name] || {}, nn = id + '/' + name;
    if (meta.data && typeof meta.data === 'string') {
      try { await parseModel(nn, b64decode(meta.data), { file: meta.file, longest: meta.longest }); } catch (e) { missing.push(name); }
    } else missing.push(name);
    for (const o of raw.objects || []) if (o && o.type === 'model:' + name) o.type = 'model:' + nn;
    delete meta.data;
  }
  if (raw.prefabs) registerPrefabs(raw.prefabs, false);
  const map = normalizeMap(raw);
  return { map, missing };
}

// ---------------- بناء العالم ----------------
/**
 * يبني الخريطة داخل المجموعة root ويعيد ما تحتاجه اللعبة:
 * colliders (للرصاص وخط النظر)، spawn، enemySpots، menuSpot، sun، exposure، navR، والدوال floorY و collide و blockedY و frame.
 */
function build(root, map) {
  const world = new World(root, { markers: false });
  world.setMap(map);
  const phys = new Physics(world), env = world.env;
  const [sx, sz] = map.world.size, hx = sx / 2, hz = sz / 2;

  // السماء والضباب على مدى كاميرا اللعبة (900 م)
  env.sky.scale.setScalar(0.25); env.stars.scale.setScalar(0.25); env.clouds.scale.setScalar(0.3);
  root.fog.near = Math.min(root.fog.near, 220); root.fog.far = Math.min(root.fog.far, 800);

  // الشمس ثابتة تغطي الخريطة (اللعبة ترسم الظلال مرة واحدة)
  const R = clamp(Math.max(hx, hz) + 6, 40, 170), sc = env.sun.shadow.camera;
  env.sun.position.copy(env.sunDir).multiplyScalar(Math.max(140, R * 2)); env.sun.target.position.set(0, 0, 0);
  sc.left = sc.bottom = -R; sc.right = sc.top = R; sc.near = 1; sc.far = Math.max(420, R * 5); sc.updateProjectionMatrix();
  env.sun.castShadow = true;
  root.traverse((o) => { if (o.isMesh && o.name !== 'border' && !o.material.transparent) o.receiveShadow = true; });

  // صناديق الرصاص وخط النظر بصيغة اللعبة: obb صندوق مائل، cyl أسطوانة
  const cols = [];
  const obb = (cx, cz, hw, hd, s, c, y0, y1, extra) => {
    const ex = Math.abs(hw * c) + Math.abs(hd * s), ez = Math.abs(hw * s) + Math.abs(hd * c);
    cols.push({ obb: true, cx, cz, hw, hd, s, c, minX: cx - ex, maxX: cx + ex, minY: y0, maxY: y1, minZ: cz - ez, maxZ: cz + ez, ...extra });
  };
  for (const it of phys.items) {
    if (it.t === 'circle') { cols.push({ cyl: true, x: it.cx, z: it.cz, r: it.r, y0: it.y0, y1: it.y1, minX: it.cx - it.r, maxX: it.cx + it.r, minZ: it.cz - it.r, maxZ: it.cz + it.r, minY: it.y0, maxY: it.y1 }); continue; }
    if (it.border) { obb(it.cx, it.cz, it.hw, it.hd, it.s, it.c, 0, 4, {}); continue; }
    if (it.top === 'wedge') { // المنحدر: شرائح متدرّجة
      const n = clamp(Math.ceil((it.y1 - it.y0) / 0.4), 1, 12), L = (2 * it.hd) / n;
      for (let k = 0; k < n; k++) { const lz = -it.hd + (k + 0.5) * L; obb(it.cx + lz * it.s, it.cz + lz * it.c, it.hw, L / 2, it.s, it.c, it.y0, it.y0 + (it.y1 - it.y0) * (k + 0.5) / n, {}); }
      continue;
    }
    obb(it.cx, it.cz, it.hw, it.hd, it.s, it.c, it.y0, it.y1, {});
  }
  for (const sh of phys.shapes) { // الطرق المرتفعة والجسور
    const { x, y, z, N, segs, hw, lift } = sh;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % N, top = (y[i] + y[j]) / 2 + (lift || 0); if (top < 0.25) continue;
      const ex = x[j] - x[i], ez = z[j] - z[i], L = Math.hypot(ex, ez); if (L < 1e-3) continue;
      const tx = ex / L, tz = ez / L;
      obb((x[i] + x[j]) / 2, (z[i] + z[j]) / 2, L / 2 + 0.05, hw, -tz, tx, top < DECK_H ? 0 : top - DECK_T, top, {});
    }
  }

  // نقطة البداية والخصوم
  const floorY = (x, z, yMax = Infinity) => phys.floorY(x, z, yMax);
  const at = (p) => (p && p.length === 3 ? { x: p[0], y: p[1], z: p[2] } : p ? { x: p[0], y: floorY(p[0], p[1]), z: p[1] } : null);
  const st = map.markers.find((m) => m.type === 'start'), sp = st ? at(st.pos) : null;
  const spawn = sp ? { x: clamp(sp.x, -hx + 1, hx - 1), y: sp.y, z: clamp(sp.z, -hz + 1, hz - 1), yaw: ((st.dir || 0) + 180) * DEG } : { x: 0, y: floorY(0, 0), z: Math.min(hz - 4, 20), yaw: 0 };
  const enemySpots = map.markers.filter((m) => m.type === 'enemy' && m.pos).map((m) => { const p = at(m.pos); return { x: p.x, z: p.z }; });

  // أدوات التصادم للّاعب والخصوم
  let q = 1;
  const blockedY = (x, z, r, ya, yb) => {
    let hit = false; q++;
    phys.grid.each(x - r, z - r, x + r, z + r, (it) => {
      if (hit || it.gone || it._q === q) return; it._q = q;
      if (yb <= it.y0 || ya >= (it.top === 'wedge' ? phys._top(it, x, z) : it.y1)) return;
      const dx = x - it.cx, dz = z - it.cz;
      if (it.t === 'circle') { if (dx * dx + dz * dz < (r + it.r) * (r + it.r)) hit = true; return; }
      const lx = dx * it.c - dz * it.s, lz = dx * it.s + dz * it.c, ex = lx - clamp(lx, -it.hw, it.hw), ez = lz - clamp(lz, -it.hd, it.hd);
      if (ex * ex + ez * ez < r * r) hit = true;
    });
    if (!hit && Math.abs(x) < hx + 1 && Math.abs(z) < hz + 1) { // ردم الطرق المرتفعة
      const top = world.groundY(x, z, ya + DECK_H);
      if (top > ya + 0.05 && top - (top < DECK_H ? top : DECK_T) < yb) hit = true;
    }
    return hit || Math.abs(x) > hx - r || Math.abs(z) > hz - r;
  };
  const collide = (pos, r, h, step) => {
    const a = { x: pos.x, z: pos.z, y: pos.y, r, h, step };
    phys.collide(a);
    pos.x = clamp(a.x, -hx + r, hx - r); pos.z = clamp(a.z, -hz + r, hz - r);
  };

  // كل إطار: السماء تتبع الكاميرا، والماء يتحرّك
  const water = getTexture('water');
  const frame = (cam, dt) => {
    env.sky.position.copy(cam.position); env.stars.position.copy(cam.position);
    env.clouds.position.set(cam.position.x, 0, cam.position.z);
    water.offset.x = (water.offset.x + dt * 0.012) % 1; water.offset.y = (water.offset.y + dt * 0.007) % 1;
  };

  return {
    world, phys, colliders: cols, spawn, enemySpots, sun: env.sun, hemi: env.hemi, exposure: env.exposure || 1,
    bounds: { minX: -hx, maxX: hx, minZ: -hz, maxZ: hz },
    menuSpot: { x: spawn.x, y: spawn.y, z: spawn.z }, navR: clamp(Math.max(hx, hz), 40, 110),
    floorY, collide, blockedY, frame,
  };
}

// ---------------- الرصاص على الصناديق المائلة ----------------
function rayOBB(ox, oy, oz, dx, dy, dz, b, maxT) {
  const px = ox - b.cx, pz = oz - b.cz;
  const o = [px * b.c - pz * b.s, oy, px * b.s + pz * b.c], d = [dx * b.c - dz * b.s, dy, dx * b.s + dz * b.c];
  const mn = [-b.hw, b.minY, -b.hd], mx = [b.hw, b.maxY, b.hd];
  let tmin = 0, tmax = maxT, nAxis = -1, nSign = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < mn[i] || o[i] > mx[i]) return null; continue; }
    const inv = 1 / d[i]; let t1 = (mn[i] - o[i]) * inv, t2 = (mx[i] - o[i]) * inv, s = -1;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
    if (t1 > tmin) { tmin = t1; nAxis = i; nSign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (nAxis < 0) return null;
  const ln = [0, 0, 0]; ln[nAxis] = nSign;
  return { t: tmin, nx: ln[0] * b.c + ln[2] * b.s, ny: ln[1], nz: -ln[0] * b.s + ln[2] * b.c };
}

// ---------------- حفظ الخرائط في المتصفح ----------------
const DB = 'qa_sniper_maps';
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('maps', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction('maps', mode), s = t.objectStore('maps'); const r = fn(s); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); });
}
const store = {
  all: () => tx('readonly', (s) => s.getAll()).catch(() => []),
  put: (rec) => tx('readwrite', (s) => s.put(rec)).catch(() => null),
  del: (id) => tx('readwrite', (s) => s.delete(id)).catch(() => null),
};

// ---------------- رسالة قصيرة فوق القائمة ----------------
let noteEl = null, noteT = 0;
function note(text, err) {
  if (!noteEl) {
    noteEl = document.createElement('div');
    noteEl.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:9999;max-width:min(92vw,620px);padding:10px 18px;border-radius:12px;font:800 15px/1.6 Cairo,sans-serif;color:#fff;direction:rtl;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.35);transition:opacity .3s;pointer-events:none';
    document.body.appendChild(noteEl);
  }
  noteEl.textContent = text; noteEl.style.background = err ? '#b4232a' : '#14532d'; noteEl.style.opacity = '1';
  clearTimeout(noteT); noteT = setTimeout(() => { noteEl.style.opacity = '0'; }, err ? 6500 : 3800);
}

// ---------------- قائمة الخرائط في اللعبة ----------------
let picker = null;
function pickFile() {
  return new Promise((res) => {
    if (!picker) { picker = document.createElement('input'); picker.type = 'file'; picker.accept = '.json,application/json,text/plain'; picker.style.display = 'none'; document.body.appendChild(picker); }
    picker.value = ''; picker.onchange = () => res(picker.files && picker.files[0] ? picker.files[0] : null); picker.click();
  });
}

/** يسجّل الخرائط (المثال المضمّن + ما أضافه المستخدم) في جدول خرائط اللعبة */
async function loadAll(MAPS, builder) {
  const reg = async (id, name, sub, text, user) => {
    const { map, missing } = await prepare(text, id);
    const key = 'k:' + id;
    MAPS[key] = { key, name: name || map.name || 'خريطة', sub, kharita: true, user: !!user, map, missing, build: (root) => builder(root, map) };
    return key;
  };
  const sample = document.getElementById('kharita-sample');
  if (sample) { try { await reg('sample', 'ساحة القنّاص', 'مثال من «محرّر الخرائط»', sample.textContent, false); } catch (e) { console.warn(e); } }
  const recs = (await store.all()) || [];
  recs.sort((a, b) => (a.added || 0) - (b.added || 0));
  for (const r of recs) { try { await reg(r.id, r.name, 'من «محرّر الخرائط»', r.text, true); } catch (e) { console.warn('خريطة تالفة', e); } }
  api.reg = reg; api.MAPS = MAPS;
}

/** يختار ملف خريطة من الجهاز ويضيفه. يعيد مفتاح الخريطة أو null */
async function addFromDevice() {
  const f = await pickFile(); if (!f) return null;
  note('جارٍ قراءة الخريطة…');
  try {
    const text = await f.text(), id = 'm' + Date.now().toString(36);
    const raw = JSON.parse(text), name = (raw && raw.name) || f.name.replace(/\.[^.]+$/, '');
    const key = await api.reg(id, name, 'من «محرّر الخرائط»', text, true);
    await store.put({ id, name, text, added: Date.now() });
    const mk = api.MAPS && api.MAPS[key];
    note(mk && mk.missing.length ? `أُضيفت «${name}» — ينقصها ${mk.missing.length} مجسّم لم يُحفظ داخل الملف` : `أُضيفت الخريطة «${name}»`, mk && mk.missing.length);
    return key;
  } catch (e) { note('تعذّرت إضافة الخريطة: ' + e.message, true); return null; }
}
async function removeMap(key) { await store.del(key.slice(2)); }

const api = { prepare, build, rayOBB, loadAll, addFromDevice, removeMap, note, MAPS: null };
window.KharitaGame = api;
