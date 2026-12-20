// التراجع والإعادة: لقطات نصية خفيفة من الخريطة (حتى 200 خطوة)
import { snapshot, restore, fitWorldSize, KINDS } from '../kit/index.js';
import { ed } from './core.js';

const H = { stack: [], idx: -1, max: 200 };

export function resetHistory() { H.stack = [snapshot(ed.map)]; H.idx = 0; ed.emit('history'); }
/** يثبّت التعديل الحالي كخطوة. يعيد false إن لم يتغيّر شيء */
export function commit() {
  if (fitWorldSize(ed.map)) ed.world.refreshEnv();      // ما رُسم خارج الحدود القديمة: تتّسع الخريطة لتحيط به (الفراغ مفتوح)
  const s = snapshot(ed.map);
  if (s === H.stack[H.idx]) return false;
  H.stack.length = H.idx + 1; H.stack.push(s);
  if (H.stack.length > H.max) H.stack.shift();
  H.idx = H.stack.length - 1;
  ed.emit('history'); ed.emit('change');
  return true;
}
/** حالات العرض (وحدها ظاهرة، مخفيّة، مقفلة، إخفاء جدار النفق) ليست تعديلاً على الخريطة: لا يُتراجع عنها — تبقى كما هي الآن بعد التراجع والإعادة */
const VIEW = ['_solo', '_hide', '_lock', '_noShell'];
function keepView(next) {
  const cur = new Map();
  for (const k of KINDS) for (const e of (ed.map && ed.map[k]) || []) if (e && e._id) cur.set(e._id, e);
  for (const k of KINDS) for (const e of next[k] || []) {
    if (!e || !e._id) continue; const o = cur.get(e._id); if (!o) continue;        // (ما ليس في الخريطة الآن: يعود بحالته يوم حُذف)
    for (const f of VIEW) { if (o[f]) e[f] = o[f]; else delete e[f]; }
  }
  return next;
}
function apply() { ed.setMapState(keepView(restore(H.stack[H.idx]))); ed.emit('history'); ed.emit('change'); }
export function undo() { if (H.idx > 0) { H.idx--; apply(); return true; } return false; }
export function redo() { if (H.idx < H.stack.length - 1) { H.idx++; apply(); return true; } return false; }
/** يلغي عملية جارية لم تُثبَّت بعد */
export function revert() { if (H.idx >= 0 && snapshot(ed.map) !== H.stack[H.idx]) ed.setMapState(keepView(restore(H.stack[H.idx]))); }
export const canUndo = () => H.idx > 0;
export const canRedo = () => H.idx < H.stack.length - 1;
