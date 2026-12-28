// أفعال التعديل الأساسية: تحديد (عنصر واحد أو عدّة عناصر)، إضافة، حذف، نسخ، تحريك وتدوير المحدَّد، تحميل خريطة
import { KINDS, MARKERS, newId, snapshot, r2, DEG } from '../kit/index.js';
import { ed, snap } from './core.js';
import { rig } from './view.js';
import { commit, resetHistory } from './history.js';
import { toast } from './dom.js';

export function kindOf(e) { for (const k of KINDS) if (ed.map[k].includes(e)) return k; return null; }
export function select(e, kind, point = -1) {
  if (ed.sel === e && ed.selPoint === point && !ed.group.length && ed.selPts.length <= 1) return;
  ed.group = []; ed.sel = e; ed.selKind = kind || kindOf(e); ed.selPoint = point; ed.selPts = point >= 0 ? [point] : []; ed.emit('select'); ed.invalidate();
}
export function deselect() { if (!ed.sel && !ed.group.length) return; ed.group = []; ed.sel = null; ed.selKind = null; ed.selPoint = -1; ed.selPts = []; ed.emit('select'); ed.invalidate(); }
/** نقاط المحدَّد (طريق أو نفق) المحدَّدة الآن: أرقامها مرتّبة — بالضغط مع Ctrl، أو من قائمة النقاط — وفيها دائماً النقطة المحدَّدة (selPoint) */
export function selPts() {
  const e = ed.sel, n = e && e.points ? e.points.length : 0;
  const L = ed.selPts.filter((i) => Number.isInteger(i) && i >= 0 && i < n);
  if (ed.selPoint >= 0 && ed.selPoint < n && !L.includes(ed.selPoint)) L.push(ed.selPoint);
  return [...new Set(L)].sort((a, b) => a - b);
}
/** يحدّد نقاطاً من المحدَّد (primary: التي تُرفع بالسهم ويُرى ارتفاعها في الشريط؛ وإلا آخرها) */
export function setPts(list, primary) {
  const n = ed.sel && ed.sel.points ? ed.sel.points.length : 0;
  ed.selPts = [...new Set(list)].filter((i) => i >= 0 && i < n).sort((a, b) => a - b);
  ed.selPoint = ed.selPts.includes(primary) ? primary : ed.selPts.length ? ed.selPts[ed.selPts.length - 1] : -1;
  ed.emit('select'); ed.invalidate();
}
/** العدد بالعربية: عنصر واحد، عنصران، 3 عناصر، 11 عنصراً */
export function countAr(n) { const k = n % 100; return n === 1 ? 'عنصر واحد' : n === 2 ? 'عنصران' : k >= 3 && k <= 10 ? n + ' عناصر' : k >= 11 ? n + ' عنصراً' : n + ' عنصر'; }
/** التحديد المتعدّد: عنصران فأكثر يحدَّدان معاً، والعنصر الواحد يصير تحديداً عادياً */
export function setGroup(items) {
  const seen = new Set(), L = items.filter((g) => g && g.e && !seen.has(g.e) && seen.add(g.e));
  ed.selPoint = -1; ed.selPts = [];
  if (L.length >= 2) { ed.group = L; ed.sel = null; ed.selKind = null; } else { ed.group = []; ed.sel = L.length ? L[0].e : null; ed.selKind = L.length ? L[0].kind : null; }
  ed.emit('select'); ed.invalidate();
}
export const inGroup = (e) => ed.group.some((g) => g.e === e);
/** المحدَّد الآن قائمةً [{ e, kind }]: عدّة عناصر أو عنصر واحد أو لا شيء */
export const picked = () => (ed.group.length ? ed.group : ed.sel ? [{ e: ed.sel, kind: ed.selKind }] : []);
/** Ctrl مع النقر: يضيف العنصر إلى المحدَّد أو يزيله منه */
export function toggleSelect(e, kind) {
  const L = picked().slice(), i = L.findIndex((g) => g.e === e);
  if (i >= 0) L.splice(i, 1); else L.push({ e, kind: kind || kindOf(e) });
  setGroup(L);
}
/** Ctrl+A: كل ما في الخريطة. يعيد عدد العناصر */
export function selectAll() { const L = []; for (const k of KINDS) for (const e of ed.map[k]) L.push({ e, kind: k }); setGroup(L); return L.length; }
/** طبقات الطرق والمساحات معاً، من الأسفل إلى الأعلى (كما يرسمها العالم) */
export function layerList() {
  const m = ed.map, L = [];
  m.areas.forEach((a, i) => L.push([a, Number.isFinite(a.z) ? a.z : i, 0, i]));
  m.roads.forEach((r, i) => L.push([r, Number.isFinite(r.z) ? r.z : 1e6 + i, 1, i]));
  return L.sort((p, q) => p[1] - q[1] || p[2] - q[2] || p[3] - q[3]).map((p) => p[0]);
}
/** الصندوق المحيط بالعنصر على الأرض [x0, z0, x1, z1] */
export function boundsOf(e, kind) {
  if (kind === 'roads') { const sh = ed.world.shapeOf(e); if (sh) return [sh.box.x0, sh.box.z0, sh.box.x1, sh.box.z1]; }
  if (e.points) { const xs = e.points.map((p) => p[0]), zs = e.points.map((p) => p[2]); return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]; }
  const f = ed.world.frame(e); if (!f) return null;
  const c = Math.abs(Math.cos(f.rot)), s = Math.abs(Math.sin(f.rot)), hx = (f.w * c + f.d * s) / 2, hz = (f.w * s + f.d * c) / 2;
  return [f.x - hx, f.z - hz, f.x + hx, f.z + hz];
}
/** الصندوق المحيط بكل المحدَّد { x0, z0, x1, z1 } */
export function groupBounds(L = picked()) {
  let b = null;
  for (const { e, kind } of L) { const q = boundsOf(e, kind); if (!q) continue; if (!b) b = q.slice(); else { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[2]); b[3] = Math.max(b[3], q[3]); } }
  return b && { x0: b[0], z0: b[1], x1: b[2], z1: b[3] };
}
/** موضع العنصر ودورانه (نسخة) ليُطبَّق التحريك أو التدوير من الأصل أثناء السحب */
export const poseOf = (e) => JSON.parse(JSON.stringify({ points: e.points, pos: e.pos, from: e.from, to: e.to, rot: e.rot, dir: e.dir, parts: e.parts, erase: e.points && !e.pos ? e.erase : undefined }));
export function setPose(e, o) {
  if (o.points) o.points.forEach((p, i) => { const q = e.points[i]; if (q) { q[0] = p[0]; q[1] = p[1]; q[2] = p[2]; } });
  for (const k of ['pos', 'from', 'to']) if (o[k]) e[k] = o[k].slice();
  for (const k of ['rot', 'dir']) { if (o[k] !== undefined) e[k] = o[k]; else delete e[k]; }
  if (o.parts && e.parts) e.parts = JSON.parse(JSON.stringify(o.parts));          // وما دُمج في المساحة يرجع معها
  if (o.erase && e.erase) e.erase = JSON.parse(JSON.stringify(o.erase));          // وما مُسح من الطريق (بإحداثيات العالم) يرجع معه
}
const normDeg = (d) => { d = ((d % 360) + 360) % 360; return d > 180 ? d - 360 : d; };
/** يدوّر العنصر من حالته الأصلية o حول (cx, cz) بزاوية th (راديان): موضعه يدور حول المركز، ودورانه يزيد بالزاوية نفسها */
export function rotateFrom(e, kind, o, cx, cz, th) {
  const c = Math.cos(th), s = Math.sin(th), X = (x, z) => r2(cx + (x - cx) * c + (z - cz) * s), Z = (x, z) => r2(cz - (x - cx) * s + (z - cz) * c);
  if (o.points) {
    o.points.forEach((p, i) => { const q = e.points[i]; if (q) { q[0] = X(p[0], p[2]); q[2] = Z(p[0], p[2]); } });
    if (o.erase && e.erase) o.erase.forEach((st, k) => { const t = e.erase[k]; if (t) for (let i = 1; i + 1 < st.length; i += 2) { t[i] = X(st[i], st[i + 1]); t[i + 1] = Z(st[i], st[i + 1]); } });   // ما مُسح منه يدور معه
    return;
  }
  if (kind === 'walls') { e.from = [X(o.from[0], o.from[1]), Z(o.from[0], o.from[1])]; e.to = [X(o.to[0], o.to[1]), Z(o.to[0], o.to[1])]; return; }
  if (!o.pos) return;
  const n = o.pos.length, x = o.pos[0], z = o.pos[n - 1], deg = th / DEG;
  e.pos[0] = X(x, z); e.pos[n - 1] = Z(x, z);
  if (kind === 'areas' && o.parts && e.parts) {                          // ما دُمج في المساحة يدور معها حول المركز نفسه
    (o.parts.roads || []).forEach((q, i) => { const r = e.parts.roads[i]; if (r) rotateFrom(r, 'roads', q, cx, cz, th); });
    (o.parts.areas || []).forEach((q, i) => { const a = e.parts.areas[i]; if (a) rotateFrom(a, 'areas', q, cx, cz, th); });
  }
  if (kind === 'markers') { if ((MARKERS[e.type] || {}).dir !== false) e.dir = normDeg(Math.round(((o.dir || 0) + deg) * 10) / 10); }
  else e.rot = normDeg(Math.round(((o.rot || 0) + deg) * 10) / 10);
}
/** أعِد بناء شكل العنصر بعد تغيير خصائصه */
export function touch(e = ed.sel, kind = ed.selKind, fast = false) { if (!e) return; ed.world.refresh(kind, e, fast); ed.emit('touch'); ed.invalidate(); }
/** أعِد بناء المحدَّد كله (بعد تحريكه أو تدويره معاً). final في نهاية السحب: تُعاد الطرق المجاورة مرّة واحدة */
export function touchGroup(final = false, L = ed.group) { ed.world.refreshMany(L, final); ed.emit('touch'); ed.invalidate(); }
export function add(kind, e, batch = false) {
  e._id = e._id || newId(); if ((kind === 'areas' || kind === 'roads') && !Number.isFinite(e.z)) placeLayer(kind, e);
  { const tv = ed.toolView && ed.toolView[ed.tool], T = TOOL_KIND[ed.tool]; if (tv && tv.solo && T && T[0] === kind) e._solo = true; }   // «وحدها» في خيارات الأداة: ما ترسمه يظهر وحده كذلك
  ed.map[kind].push(e); ed.world.refresh(kind, e, batch); ed.invalidate(); return e;   // batch: عدّة عناصر معاً، تُعاد الطرق بعدها مرّة واحدة
}
/** إن رُتّبت الطبقات يدوياً: الطريق الجديد فوق الكل، والمساحة الجديدة فوق المساحات وتحت ما فوقها من طرق (كالترتيب الافتراضي) */
function placeLayer(kind, e) {
  const m = ed.map, zs = [...m.areas, ...m.roads].filter((o) => Number.isFinite(o.z)).map((o) => o.z); if (!zs.length) return;
  if (kind === 'roads') { e.z = Math.max(...zs) + 1; return; }
  const az = m.areas.filter((o) => Number.isFinite(o.z)).map((o) => o.z), top = az.length ? Math.max(...az) : -1, above = zs.filter((z) => z > top);
  e.z = above.length ? (top + Math.min(...above)) / 2 : top + 1;
}
export function remove(e, kind = kindOf(e)) {
  if (!kind) return;
  const a = ed.map[kind], i = a.indexOf(e); if (i >= 0) a.splice(i, 1);
  ed.world.remove(e); if (kind === 'roads') ed.world.refreshAllRoads();
  if (ed.sel === e) deselect();
  if (inGroup(e)) setGroup(ed.group.filter((g) => g.e !== e));
  ed.invalidate();
}
/** طبقة مخفيّة (بزرّ العين، أو لأن طبقاتٍ أخرى «وحدها ظاهرة») — في المحرّر فقط، ولا تتغيّر بها اللعبة */
export function layerHidden(e) { return !!(e && (e._hide || (soloOn() && !e._solo))); }
/** هل في الخريطة طبقةٌ «وحدها ظاهرة»؟ */
export function soloOn() { const m = ed.map, tv = ed.toolView && ed.toolView[ed.tool]; return !!m && (!!(tv && tv.solo) || KINDS.some((k) => (m[k] || []).some((e) => e._solo))); }
/** ما ترسمه كل أداة: نوعه في الخريطة وأيّ عناصره (للزرّين «وحدها» و«إخفاء» في خيارات الأداة قبل الرسم) */
export const TOOL_KIND = {
  tunnel: ['walls', (e) => !!e.tunnel], road: ['roads', () => true], area: ['areas', (e) => !e.height], relief: ['areas', (e) => !!e.height],
  object: ['objects', () => true], building: ['buildings', () => true],
};
export function toolItems(tool) { const T = TOOL_KIND[tool]; return T && ed.map ? ed.map[T[0]].filter(T[1]) : []; }
export function deleteSelection() {
  { const L = ed.group.length ? ed.group.map((g) => g.e) : ed.sel ? [ed.sel] : []; if (L.some((o) => o._lock)) { toast('في المحدَّد طبقةٌ مقفلة: افتح قفلها من نافذة الطبقات أولاً'); return; } }
  if (ed.group.length) {
    const L = ed.group; let roads = false; ed.group = [];
    for (const { e, kind } of L) { const a = ed.map[kind], i = a.indexOf(e); if (i >= 0) a.splice(i, 1); ed.world.remove(e); if (kind === 'roads') roads = true; }
    if (roads) ed.world.refreshAllRoads();
    ed.world.relayer(); deselect(); ed.emit('select'); ed.invalidate(); commit();
    toast('حُذف ' + countAr(L.length) + ' — Ctrl+Z يعيدها'); return;
  }
  const e = ed.sel, kind = ed.selKind; if (!e) return;
  // نقطة محدّدة (أو عدّة نقاط) في طريق أو نفق أو مسار: تُحذف النقاط وحدها ما دام يبقى نقطتان
  const P = selPts();
  const least = kind === 'markers' && e.type === 'bounds' ? 3 : 2;                 // حدود الخريطة: ثلاثة أركان على الأقل
  if (P.length && e.points && e.points.length > least) {
    if (e.points.length - P.length < least) { toast((least > 2 ? 'لا بدّ أن تبقى ثلاثة أركان' : 'لا بدّ أن تبقى نقطتان') + ' على الأقل — حدِّد نقاطاً أقلّ، أو احذفه كله بعد إلغاء تحديد النقاط'); return; }
    for (const i of P.slice().reverse()) e.points.splice(i, 1);
    if (e.closed && e.points.length < 3) e.closed = false;
    ed.selPoint = -1; ed.selPts = []; touch(e, kind); commit(); ed.emit('select');
    if (P.length > 1) toast('حُذفت ' + P.length + ' نقاط — Ctrl+Z يعيدها');
    return;
  }
  remove(e, kind); commit();
}
export function shift(e, kind, dx, dz) {
  if (e.points) { for (const p of e.points) { p[0] += dx; p[2] += dz; } if (e.erase && kind === 'roads') for (const st of e.erase) for (let i = 1; i + 1 < st.length; i += 2) { st[i] += dx; st[i + 1] += dz; } }   // وما مُسح من الطريق يتحرّك معه
  else if (kind === 'walls') { e.from[0] += dx; e.from[1] += dz; e.to[0] += dx; e.to[1] += dz; }
  else if (e.pos) { e.pos[0] += dx; e.pos[e.pos.length - 1] += dz; }
  if (e.parts) { for (const r of e.parts.roads || []) shift(r, 'roads', dx, dz); for (const a of e.parts.areas || []) shift(a, 'areas', dx, dz); }   // وما دُمج في المساحة يتحرّك معها
}
/** يدير ما دُمج في المساحة حول مركزها بزاوية deg (درجات) — حين تُدار المساحة وحدها بمقبضها أو برقم دورانها */
export function turnParts(a, deg) {
  const p = a.parts; if (!p || !deg) return;
  const th = deg * DEG, c = Math.cos(th), s = Math.sin(th), cx = a.pos[0], cz = a.pos[1];
  const R = (x, z) => [cx + (x - cx) * c + (z - cz) * s, cz - (x - cx) * s + (z - cz) * c];
  for (const r of p.roads || []) { for (const q of r.points) { const v = R(q[0], q[2]); q[0] = v[0]; q[2] = v[1]; } for (const st of r.erase || []) for (let i = 1; i + 1 < st.length; i += 2) { const v = R(st[i], st[i + 1]); st[i] = v[0]; st[i + 1] = v[1]; } }
  for (const b of p.areas || []) { const v = R(b.pos[0], b.pos[1]); b.pos[0] = v[0]; b.pos[1] = v[1]; b.rot = normDeg((b.rot || 0) + deg); }
}
/** معرّفات جديدة لما دُمج في المساحة (بعد نسخها أو لصقها: لا يتكرّر معرّف في الخريطة) */
export function reidParts(e) { if (e.parts) for (const q of [...(e.parts.roads || []), ...(e.parts.areas || [])]) q._id = newId(); return e; }
export function cloneEntity(e, kind, dx, dz, batch = false) {
  const c = JSON.parse(JSON.stringify(e)); c._id = newId(); reidParts(c); shift(c, kind, dx, dz); add(kind, c, batch);
  if (kind === 'roads' && !batch) ed.world.refreshAllRoads();
  return c;
}
/** ما يُنسخ من المحدَّد: كله إلا حدود الخريطة (واحدة في كل خريطة) */
export const copyable = (L) => L.filter((g) => g.e.type !== 'bounds' || g.kind !== 'markers');
export function duplicateSelection() {
  if (ed.group.length) {
    const b = groupBounds(), off = b ? Math.max(2, snap(b.x1 - b.x0 + 2)) : 12;
    const L = copyable(ed.group).map(({ e, kind }) => ({ e: cloneEntity(e, kind, off, 0, true), kind }));
    if (L.some((g) => g.kind === 'roads' || g.kind === 'areas')) ed.world.refreshAllRoads();
    setGroup(L); commit(); toast('نسخة من ' + countAr(L.length) + ' بجانبها'); return;
  }
  const e = ed.sel, kind = ed.selKind; if (!e) return;
  if (!copyable(picked()).length) { toast('حدود الخريطة واحدة في كل خريطة: لا تُنسخ فيها'); return; }
  const f = ed.world.frame(e), off = f ? Math.max(2, snap(Math.max(f.w, 1) + 1)) : 12;
  const c = cloneEntity(e, kind, off, 0); select(c, kind); commit();
}
export function copySelection() {
  const L = picked(); if (!L.length) return;
  ed.clip = { items: L.map(({ e, kind }) => ({ kind, json: JSON.stringify(e) })) };
  if (L.length > 1) toast('تم نسخ ' + countAr(L.length) + ' — Ctrl+V يلصقها حيث المؤشّر');
}
function centerOf(e, kind) {
  if (e.points) { let x = 0, z = 0; for (const p of e.points) { x += p[0]; z += p[2]; } return [x / e.points.length, z / e.points.length]; }
  if (kind === 'walls') return [(e.from[0] + e.to[0]) / 2, (e.from[1] + e.to[1]) / 2];
  return e.pos ? [e.pos[0], e.pos[e.pos.length - 1]] : [0, 0];
}
export function paste(C = ed.clip) {
  if (!C) return;
  let L = (C.items || [{ kind: C.kind, json: C.json }]).map(({ kind, json }) => { const e = JSON.parse(json); e._id = newId(); reidParts(e); return { e, kind }; });
  if (ed.map.markers.some((k) => k.type === 'bounds')) L = copyable(L);          // للخريطة حدودها: لا تُلصق فيها حدودٌ أخرى
  if (!L.length) { toast('لهذه الخريطة حدودها، ولا يكون لها إلا حدود واحدة'); return false; }
  const at = ed.lastGround || rig.target; let cx = 0, cz = 0;
  for (const { e, kind } of L) { const c = centerOf(e, kind); cx += c[0] / L.length; cz += c[1] / L.length; }
  const dx = snap(at.x - cx), dz = snap(at.z - cz), many = L.length > 1;
  for (const { e, kind } of L) { shift(e, kind, dx, dz); add(kind, e, many); }
  if (L.some((g) => g.kind === 'roads' || (many && g.kind === 'areas'))) ed.world.refreshAllRoads();
  if (many) setGroup(L); else select(L[0].e, L[0].kind);
  commit();
}

/** يستبدل حالة الخريطة (تراجع/إعادة) مع إبقاء التحديد إن أمكن */
ed.setMapState = (m) => {
  const id = ed.sel && ed.sel._id, kind = ed.selKind, pt = ed.selPoint, gids = ed.group.map((g) => [g.e._id, g.kind]);
  const t = ed.tools[ed.tool]; if (t) { t.st = null; if (t.click) { t.click = null; if (t.showDot) t.showDot(null); } }
  ed.map = m; ed.world.sync(m); if (ed.applyShadows) ed.applyShadows();
  const again = id && kind ? m[kind].find((x) => x._id === id) : null;
  ed.sel = again || null; ed.selKind = again ? kind : null; ed.selPoint = again && again.points && pt < again.points.length ? pt : -1;
  ed.selPts = ed.selPoint >= 0 ? ed.selPts.filter((i) => i < again.points.length) : [];
  let G = gids.map(([gid, k]) => { const e = m[k].find((x) => x._id === gid); return e ? { e, kind: k } : null; }).filter(Boolean);
  if (G.length < 2) { if (G.length === 1 && !ed.sel) { ed.sel = G[0].e; ed.selKind = G[0].kind; } G = []; }
  ed.group = G;
  ed.emit('select'); ed.emit('map'); ed.invalidate();
};
/** يفتح خريطة جديدة في المحرّر */
export function loadMap(map, id) {
  ed.sel = null; ed.selKind = null; ed.selPoint = -1; ed.selPts = []; ed.group = [];
  ed.map = map; ed.mapId = id || ('m' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
  ed.world.setMap(map); if (ed.applyShadows) ed.applyShadows(); resetHistory(); rig.frame(null, true);
  ed.emit('select'); ed.emit('map'); ed.invalidate();
}
export { commit, snapshot };
