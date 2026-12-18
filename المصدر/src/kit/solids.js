// المباني والجدران والمساحات الأرضية
import * as THREE from 'three';
import { MeshBuilder, DEG, color, shade } from './util.js';
import { GROUNDS, ROAD_PRESETS, ROAD_TYPES } from './format.js';
import { straightMarks } from './road.js';
import { surfaceMat, groundOpts, layerY, layerOrder, areaFeather } from './materials.js';
import { hillH, hillRes, areaGrid, drapeRes, gridHeights, gridGeometry, drapeLift, waterMax, waterBeach, WATER_OUT, WAVE_AMP } from './terrain.js';
import { waterMaterial } from './water.js';

const FLOOR = 3.2; // ارتفاع الطابق وعرض الفتحة (متر)
const TILE = { plain: 4, brick: 1.6, wood: 2, metal: 1.2 };
const ROOF_UV = [[0.02, 0.02], [0.03, 0.02], [0.03, 0.03], [0.02, 0.03]];
const isBay = (st) => st === 'windows' || st === 'glass';

function wallUV(style, len, h) {
  if (isBay(style)) { const u = Math.max(1, Math.round(len / FLOOR)), v = Math.max(1, Math.round(h / FLOOR)); return [[0, 0], [u, 0], [u, v], [0, v]]; }
  const t = TILE[style] || 4, u = len / t, v = h / t; return [[0, 0], [u, 0], [u, v], [0, v]];
}
let _dome = null;
function domeGeo() { if (!_dome) { _dome = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2); _dome.userData.shared = true; } return _dome; }

/** مبنى: box | cylinder | ramp — القاعدة عند y=0 محلياً ومركزه على المحور */
export function buildBuilding(b) {
  const [w, h, d] = b.size, hw = w / 2, hd = d / 2, st = b.style || 'windows';
  const mb = new MeshBuilder();
  const root = new THREE.Group();
  const roofHex = b.roofColor || (b.roof === 'gable' ? '#b4553d' : b.roof === 'dome' ? '#ece7dc' : shade(b.color, 0.72));
  if (b.shape === 'cylinder') {
    const n = 28, bays = Math.max(4, Math.round(Math.PI * (w + d) / 2 / FLOOR)), fl = Math.max(1, Math.round(h / FLOOR));
    const per = Math.PI * (w + d) / 2;
    const uOf = (k) => (isBay(st) ? k / n * bays : k / n * per / (TILE[st] || 4)), vTop = isBay(st) ? fl : h / (TILE[st] || 4);
    mb.material(0);
    for (let k = 0; k < n; k++) {
      const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2;
      const p0 = [Math.sin(a0) * hw, 0, Math.cos(a0) * hd], p1 = [Math.sin(a1) * hw, 0, Math.cos(a1) * hd];
      mb.quad(p0, p1, [p1[0], h, p1[2]], [p0[0], h, p0[2]], null, [[uOf(k), 0], [uOf(k + 1), 0], [uOf(k + 1), vTop], [uOf(k), vTop]]);
    }
    mb.material(1);
    for (let k = 0; k < n; k++) {
      const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2;
      const p0 = [Math.sin(a0) * hw, h, Math.cos(a0) * hd], p1 = [Math.sin(a1) * hw, h, Math.cos(a1) * hd];
      if (b.roof === 'gable') mb.tri(p0, p1, [0, h + Math.min(w, d) * 0.45, 0], null, ROOF_UV);
      else mb.tri(p0, p1, [0, h, 0], null, ROOF_UV);
    }
  } else if (b.shape === 'ramp') {
    const sl = Math.hypot(d, h), t = TILE[st] || 4;
    mb.material(0);
    mb.quad([-hw, h, hd], [hw, h, hd], [hw, 0, -hd], [-hw, 0, -hd], null, [[0, sl / t], [w / t, sl / t], [w / t, 0], [0, 0]]);
    mb.quad([-hw, 0, hd], [hw, 0, hd], [hw, h, hd], [-hw, h, hd], null, wallUV(st === 'windows' ? 'plain' : st, w, h));
    mb.tri([hw, 0, hd], [hw, 0, -hd], [hw, h, hd], null, [[0, 0], [d / t, 0], [0, h / t]]);
    mb.tri([-hw, 0, -hd], [-hw, 0, hd], [-hw, h, hd], null, [[d / t, 0], [0, 0], [0, h / t]]);
  } else {
    mb.material(0);
    mb.quad([-hw, 0, hd], [hw, 0, hd], [hw, h, hd], [-hw, h, hd], null, wallUV(st, w, h));
    mb.quad([hw, 0, -hd], [-hw, 0, -hd], [-hw, h, -hd], [hw, h, -hd], null, wallUV(st, w, h));
    mb.quad([hw, 0, hd], [hw, 0, -hd], [hw, h, -hd], [hw, h, hd], null, wallUV(st, d, h));
    mb.quad([-hw, 0, -hd], [-hw, 0, hd], [-hw, h, hd], [-hw, h, -hd], null, wallUV(st, d, h));
    if (b.roof === 'gable') {
      const rh = Math.min(w, d) * 0.34, e = 0.35; // بروز بسيط للسقف
      if (w >= d) {
        mb.quad([hw, h, hd], [hw, h, -hd], [hw, h + rh, 0], [hw, h + rh, 0], null, wallUV('plain', d, rh));
        mb.quad([-hw, h, -hd], [-hw, h, hd], [-hw, h + rh, 0], [-hw, h + rh, 0], null, wallUV('plain', d, rh));
        mb.material(1);
        mb.quad([-hw - e, h - 0.1, hd + e], [hw + e, h - 0.1, hd + e], [hw + e, h + rh, 0], [-hw - e, h + rh, 0], null, ROOF_UV);
        mb.quad([hw + e, h - 0.1, -hd - e], [-hw - e, h - 0.1, -hd - e], [-hw - e, h + rh, 0], [hw + e, h + rh, 0], null, ROOF_UV);
      } else {
        mb.quad([-hw, h, hd], [hw, h, hd], [0, h + rh, hd], [0, h + rh, hd], null, wallUV('plain', w, rh));
        mb.quad([hw, h, -hd], [-hw, h, -hd], [0, h + rh, -hd], [0, h + rh, -hd], null, wallUV('plain', w, rh));
        mb.material(1);
        mb.quad([hw + e, h - 0.1, hd + e], [hw + e, h - 0.1, -hd - e], [0, h + rh, -hd - e], [0, h + rh, hd + e], null, ROOF_UV);
        mb.quad([-hw - e, h - 0.1, -hd - e], [-hw - e, h - 0.1, hd + e], [0, h + rh, hd + e], [0, h + rh, -hd - e], null, ROOF_UV);
      }
    } else {
      mb.material(1);
      mb.quad([-hw, h, hd], [hw, h, hd], [hw, h, -hd], [-hw, h, -hd], null, ROOF_UV);
    }
  }
  const mesh = new THREE.Mesh(mb.geometry(), [surfaceMat(st, b.color), surfaceMat('plain', roofHex, 0, b.roof === 'gable' ? { side: THREE.DoubleSide } : null)]);
  mesh.castShadow = mesh.receiveShadow = true; root.add(mesh);
  if (b.roof === 'dome' && b.shape !== 'ramp') {
    const dm = new THREE.Mesh(domeGeo(), surfaceMat('plain', roofHex));
    const k = b.shape === 'cylinder' ? 1 : 0.8;
    dm.scale.set(hw * k, Math.min(hw, hd) * k, hd * k); dm.position.y = h; dm.castShadow = true; root.add(dm);
  }
  return root;
}

/** جدار من نقطة إلى نقطة. rel: ارتفاع قاعدته على طوله (من from إلى to، عيّنات متساوية البعد) حين يتبع أرضاً مائلة؛ وبلا rel قاعدته مستوية */
export function buildWall(wl, rel) {
  const dx = wl.to[0] - wl.from[0], dz = wl.to[1] - wl.from[1], len = Math.max(0.05, Math.hypot(dx, dz));
  const h = wl.height, t = wl.thick, hl = len / 2, ht = t / 2, st = wl.style || 'plain';
  const mb = new MeshBuilder();
  const uvT = wallUV(st === 'windows' || st === 'glass' ? 'plain' : st, t, h);
  const B = rel && rel.length > 1 ? rel : [0, 0], n = B.length - 1, uv = wallUV(st, len, h), U = uv[1][0], V = uv[2][1];
  for (let i = 0; i < n; i++) {
    const x0 = -hl + len * i / n, x1 = -hl + len * (i + 1) / n, b0 = B[i], b1 = B[i + 1], u0 = U * i / n, u1 = U * (i + 1) / n;
    mb.quad([x0, b0, ht], [x1, b1, ht], [x1, b1 + h, ht], [x0, b0 + h, ht], null, [[u0, 0], [u1, 0], [u1, V], [u0, V]]);
    mb.quad([x1, b1, -ht], [x0, b0, -ht], [x0, b0 + h, -ht], [x1, b1 + h, -ht], null, [[U - u1, 0], [U - u0, 0], [U - u0, V], [U - u1, V]]);
    mb.quad([x0, b0 + h, ht], [x1, b1 + h, ht], [x1, b1 + h, -ht], [x0, b0 + h, -ht], null, ROOF_UV);
  }
  mb.quad([hl, B[n], ht], [hl, B[n], -ht], [hl, B[n] + h, -ht], [hl, B[n] + h, ht], null, uvT);
  mb.quad([-hl, B[0], -ht], [-hl, B[0], ht], [-hl, B[0] + h, ht], [-hl, B[0] + h, -ht], null, uvT);
  const mesh = new THREE.Mesh(mb.geometry(), surfaceMat(st, wl.color));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set((wl.from[0] + wl.to[0]) / 2, wl.y || 0, (wl.from[1] + wl.to[1]) / 2);
  mesh.rotation.y = Math.atan2(-dz, dx);
  return mesh;
}
export function wallFrame(wl) {
  const dx = wl.to[0] - wl.from[0], dz = wl.to[1] - wl.from[1];
  return { cx: (wl.from[0] + wl.to[0]) / 2, cz: (wl.from[1] + wl.to[1]) / 2, len: Math.max(0.05, Math.hypot(dx, dz)), ang: Math.atan2(-dz, dx) };
}

/** مساحة ماء: سطح شفاف يمتد قليلاً خارج حدودها (لتداخل الشاطئ، ولتصعد عليه أمواج الشاطئ إن فُعّلت) */
function buildWater(a, index, base, er) {
  const [w, d] = a.size, hw = w / 2, hd = d / 2, waves = !!a.waves, m = waves ? WAVE_AMP / WATER_OUT + 1.5 : 0.6, mb = new MeshBuilder();
  let geo = null;
  if (base) { const g = areaGrid(a, drapeRes(a, m), m); geo = gridGeometry(g, drapeLift(a, g, gridHeights(a, g, base), base, 0.02), 1, 0); }      // الماء على تضاريس: يُفرش على ما تحته
  else if (a.shape === 'circle') {
    const n = 72, rx = hw + m, rz = hd + m;
    for (let k = 0; k < n; k++) {
      const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2, p0 = [Math.sin(a0) * rx, 0, Math.cos(a0) * rz], p1 = [Math.sin(a1) * rx, 0, Math.cos(a1) * rz];
      mb.tri(p0, p1, [0, 0, 0], null, [[0, 0], [0, 0], [0, 0]]);
    }
  } else mb.quad([-hw - m, 0, hd + m], [hw + m, 0, hd + m], [hw + m, 0, -hd - m], [-hw - m, 0, -hd - m], null, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const mesh = new THREE.Mesh(geo || mb.geometry(), waterMaterial({ hw, hd, depth: waterMax(a), beach: waterBeach(a), shape: a.shape === 'circle' ? 1 : 0, waves, color: a.color, layer: index, erase: er && er.id }));
  mesh.position.set(a.pos[0], layerY(index), a.pos[1]);
  mesh.rotation.y = (a.rot || 0) * DEG; mesh.renderOrder = layerOrder(index); mesh.userData.water = true;
  return mesh;
}

/** مساحة أرضية (عشب، ماء، رمل...): مسطّحة، أو تلّ إن كان لها ارتفاع "height" */
/** soft: حدود مختلطة بما تحت المساحة (يقرّرها العالم من edge وما تحتها) */
/** base(x, z): ارتفاع ما تحت المساحة من طبقات (تضاريس أدنى منها رتبةً) — تُفرش عليه؛ وبلا base تجلس على أرضٍ مستوية */
/** er (اختياري): ما مُسح منها بالممحاة — { id: رقم قناعها (يُسقط به الظلّ ما مُسح), fade(x, z): معامل التضاريس قرب ما مُسح } */
/** tol (اختياري): دقّة مطابقة المجسّم للسطح الناعم — 0 أثناء السحب في المحرّر (شبكةٌ خام سريعة، تُدقَّق عند التوقّف) */
export function buildArea(a, index = 0, soft = false, base = null, er = null, tol = undefined) {
  if (a.type === 'water' && !(a.road && ROAD_PRESETS[a.road])) return buildWater(a, index, base, er);
  const erase = er && er.id ? { erase: er.id } : null;
  const RP = a.road && ROAD_PRESETS[a.road], RT = RP && ROAD_TYPES[RP.type];   // مساحة بنمط طريق: سطحه وخطوطه
  const G = RT || GROUNDS[a.type] || GROUNDS.grass, [w, d] = a.size, hw = w / 2, hd = d / 2, t = G.tile;
  const H0 = hillH(a), hill = H0 !== 0, dig = H0 < 0, mb = new MeshBuilder();   // الوادي يمتدّ مجسّمه خارج حدّه كالمسطّحة: فلا يبقى عند حافته شريطٌ شفاف تُرى منه السماء
  const sf = soft && !RT, ex = sf && (!hill || dig) ? areaFeather(hw, hd) * 1.3 : 0, ew = hw + ex, ed = hd + ex;   // المختلطة: يمتدّ المسطّح خارج حدّه ليذوب فيما حوله
  let grid = null, hy = null;
  if (hill || base) { grid = areaGrid(a, hill ? hillRes(a) : drapeRes(a, ex), hill ? (dig ? ex : 0) : ex); hy = gridHeights(a, grid, base, er && er.fade); if (!hill) drapeLift(a, grid, hy, base); }   // تلّ أو وادٍ، أو مسطّحة تُفرش على تضاريس
  else if (a.shape === 'circle') {
    const n = 44;
    for (let k = 0; k < n; k++) {
      const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2;
      const p0 = [Math.sin(a0) * ew, 0, Math.cos(a0) * ed], p1 = [Math.sin(a1) * ew, 0, Math.cos(a1) * ed];
      mb.tri(p0, p1, [0, 0, 0], null, [[p0[0] / t, p0[2] / t], [p1[0] / t, p1[2] / t], [0, 0]]);
    }
  } else {
    mb.quad([-ew, 0, ed], [ew, 0, ed], [ew, 0, -ed], [-ew, 0, -ed], null, [[-ew / t, ed / t], [ew / t, ed / t], [ew / t, -ed / t], [-ew / t, -ed / t]]);
  }
  const cut = { cut: true };                                    // كل طبقة تنفتح داخل الأودية التي فوقها في الترتيب، وداخل أجواف الأنفاق
  const mesh = new THREE.Mesh(grid ? gridGeometry(grid, hy, t, tol) : mb.geometry(), RT ? surfaceMat(RT.tex, a.color || RT.color, 1, { layer: index, ...cut, ...erase }) : surfaceMat(G.tex, a.color || G.color, 1, { ...(groundOpts(G, !!a.color) || {}), layer: index, ...cut, ...erase, ...(sf ? { asoft: [hw, hd, a.shape === 'circle' ? 1 : 0, dig ? 2 : hill ? 1 : 0] } : null) }));
  if (sf) {
    mesh.renderOrder = layerOrder(index);                       // الشفاف يُرسم بترتيب طبقته فوق ما تحته
    if (ex) {                                                   // النقر يلتقط المساحة داخل حدّها فقط، لا شريطها الممتدّ خارجه
      const rc = mesh.raycast.bind(mesh), _l = new THREE.Vector3();
      mesh.raycast = (r, out) => { const tmp = []; rc(r, tmp); for (const h of tmp) { mesh.worldToLocal(_l.copy(h.point)); if (a.shape === 'circle' ? (_l.x * _l.x) / (hw * hw) + (_l.z * _l.z) / (hd * hd) <= 1 : Math.abs(_l.x) <= hw && Math.abs(_l.z) <= hd) out.push(h); } };
    }
  }
  if (hill) mesh.castShadow = true;                             // التلّ يلقي ظله على ما حوله (وجدار الوادي على قاعه)
  if (grid) { mesh.userData.grid = grid; mesh.userData.hy = hy; mesh.userData.tile = t; }  // منها يسأل العالم «ما ارتفاع الأرض هنا؟» (التلّ والوادي، والمسطّحة المفروشة على تضاريس)
  if (hy) { let lo = Infinity, hi = -Infinity; for (let i = 0; i < hy.length; i++) { if (hy[i] < lo) lo = hy[i]; if (hy[i] > hi) hi = hy[i]; } mesh.userData.span = [lo, hi]; }
  if (RT && RT.marks && a.shape !== 'circle' && !grid) {                 // الخطوط على طول الضلع الأطول
    const along = w >= d, len = along ? w : d, wid = along ? d : w;
    for (const m of straightMarks(len, wid, RP.lanes, RP.center, 0.0015, index, er && er.id)) { if (!along) m.rotation.y = Math.PI / 2; m.receiveShadow = true; m.raycast = () => {}; mesh.add(m); }
  }
  mesh.receiveShadow = true;
  mesh.position.set(a.pos[0], layerY(index), a.pos[1]);
  mesh.rotation.y = (a.rot || 0) * DEG;
  mesh.userData.water = a.type === 'water';
  return mesh;
}
