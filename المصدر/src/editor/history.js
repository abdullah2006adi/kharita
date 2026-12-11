// التراجع والإعادة: لقطات نصية خفيفة من الخريطة (حتى 200 خطوة)
import { snapshot, restore, fitWorldSize } from '../kit/index.js';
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
function apply() { ed.setMapState(restore(H.stack[H.idx])); ed.emit('history'); ed.emit('change'); }
export function undo() { if (H.idx > 0) { H.idx--; apply(); return true; } return false; }
export function redo() { if (H.idx < H.stack.length - 1) { H.idx++; apply(); return true; } return false; }
/** يلغي عملية جارية لم تُثبَّت بعد */
export function revert() { if (H.idx >= 0 && snapshot(ed.map) !== H.stack[H.idx]) ed.setMapState(restore(H.stack[H.idx])); }
export const canUndo = () => H.idx > 0;
export const canRedo = () => H.idx < H.stack.length - 1;
