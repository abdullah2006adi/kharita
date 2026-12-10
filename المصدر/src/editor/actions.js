// أفعال التعديل الأساسية: تحديد، إضافة، حذف، نسخ، تحميل خريطة
import { KINDS, newId, snapshot } from '../kit/index.js';
import { ed, snap } from './core.js';
import { rig } from './view.js';
import { commit, resetHistory } from './history.js';

export function kindOf(e) { for (const k of KINDS) if (ed.map[k].includes(e)) return k; return null; }
export function select(e, kind, point = -1) {
  if (ed.sel === e && ed.selPoint === point) return;
  ed.sel = e; ed.selKind = kind || kindOf(e); ed.selPoint = point; ed.emit('select'); ed.invalidate();
}
export function deselect() { if (!ed.sel) return; ed.sel = null; ed.selKind = null; ed.selPoint = -1; ed.emit('select'); ed.invalidate(); }
/** أعِد بناء شكل العنصر بعد تغيير خصائصه */
export function touch(e = ed.sel, kind = ed.selKind, fast = false) { if (!e) return; ed.world.refresh(kind, e, fast); ed.emit('touch'); ed.invalidate(); }
export function add(kind, e) { e._id = e._id || newId(); if ((kind === 'areas' || kind === 'roads') && !Number.isFinite(e.z)) placeLayer(kind, e); ed.map[kind].push(e); ed.world.refresh(kind, e); ed.invalidate(); return e; }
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
  ed.invalidate();
}
export function deleteSelection() {
  const e = ed.sel, kind = ed.selKind; if (!e) return;
  // نقطة محدّدة في طريق أو مسار: احذف النقطة فقط ما دام يبقى نقطتان
  if (ed.selPoint >= 0 && e.points && e.points.length > 2) {
    e.points.splice(ed.selPoint, 1); if (e.closed && e.points.length < 3) e.closed = false;
    ed.selPoint = -1; touch(e, kind); commit(); ed.emit('select'); return;
  }
  remove(e, kind); commit();
}
function shift(e, kind, dx, dz) {
  if (e.points) for (const p of e.points) { p[0] += dx; p[2] += dz; }
  else if (kind === 'walls') { e.from[0] += dx; e.from[1] += dz; e.to[0] += dx; e.to[1] += dz; }
  else if (e.pos) { e.pos[0] += dx; e.pos[e.pos.length - 1] += dz; }
}
export function cloneEntity(e, kind, dx, dz) {
  const c = JSON.parse(JSON.stringify(e)); c._id = newId(); shift(c, kind, dx, dz); add(kind, c);
  if (kind === 'roads') ed.world.refreshAllRoads();
  return c;
}
export function duplicateSelection() {
  const e = ed.sel, kind = ed.selKind; if (!e) return;
  const f = ed.world.frame(e), off = f ? Math.max(2, snap(Math.max(f.w, 1) + 1)) : 12;
  const c = cloneEntity(e, kind, off, 0); select(c, kind); commit();
}
export function copySelection() { if (ed.sel) ed.clip = { kind: ed.selKind, json: JSON.stringify(ed.sel) }; }
export function paste() {
  if (!ed.clip) return; const e = JSON.parse(ed.clip.json); e._id = newId();
  const at = ed.lastGround || rig.target; let cx = 0, cz = 0;
  if (e.points) { for (const p of e.points) { cx += p[0]; cz += p[2]; } cx /= e.points.length; cz /= e.points.length; }
  else if (ed.clip.kind === 'walls') { cx = (e.from[0] + e.to[0]) / 2; cz = (e.from[1] + e.to[1]) / 2; }
  else if (e.pos) { cx = e.pos[0]; cz = e.pos[e.pos.length - 1]; }
  shift(e, ed.clip.kind, snap(at.x - cx), snap(at.z - cz));
  add(ed.clip.kind, e); if (ed.clip.kind === 'roads') ed.world.refreshAllRoads();
  select(e, ed.clip.kind); commit();
}

/** يستبدل حالة الخريطة (تراجع/إعادة) مع إبقاء التحديد إن أمكن */
ed.setMapState = (m) => {
  const id = ed.sel && ed.sel._id, kind = ed.selKind, pt = ed.selPoint;
  const t = ed.tools[ed.tool]; if (t) { t.st = null; if (t.click) { t.click = null; if (t.showDot) t.showDot(null); } }
  ed.map = m; ed.world.sync(m);
  const again = id && kind ? m[kind].find((x) => x._id === id) : null;
  ed.sel = again || null; ed.selKind = again ? kind : null; ed.selPoint = again && again.points && pt < again.points.length ? pt : -1;
  ed.emit('select'); ed.emit('map'); ed.invalidate();
};
/** يفتح خريطة جديدة في المحرّر */
export function loadMap(map, id) {
  ed.sel = null; ed.selKind = null; ed.selPoint = -1;
  ed.map = map; ed.mapId = id || ('m' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
  ed.world.setMap(map); resetHistory(); rig.frame(null, true);
  ed.emit('select'); ed.emit('map'); ed.invalidate();
}
export { commit, snapshot };
