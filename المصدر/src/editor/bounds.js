// أداة «حدود»: خطٌّ مغلق حول الخريطة، واحدٌ في كل خريطة. يُرسم مستطيلاً بالسحب (أو يُؤخذ من الجدار المحيط بضغطة)، ثم تُسحب أركانه وأضلاعه
// وتُضاف إليه أركان. ولا تضع اللعبة شيئاً مما توزّعه (لوحات الإجابات، والقطع، والسيارات) خارجه: القاعدة نفسها في kit/bounds.js
import { ed, snap } from './core.js';
import { pick } from './view.js';
import { select, deselect, touch, add, commit, boundsOf } from './actions.js';
import { revert } from './history.js';
import { toast, tip } from './dom.js';
import { boundsMark, wallBounds, mapStart, inPoly } from '../kit/index.js';

const SMALL = 20;                                                         // أقصر ضلعٍ لمستطيل يُرسم: ما دونه نقرةٌ لا رسم
const flat = (e) => e.points.map((p) => [p[0], p[2]]);
export const theBounds = () => (ed.map ? boundsMark(ed.map) : null);
/** عرض الحدود وطولها */
export function sizeText(e) { const b = boundsOf(e, 'markers'); return Math.round(b[2] - b[0]) + ' × ' + Math.round(b[3] - b[1]) + ' م'; }
/** هل مكان بداية اللاعب داخلها؟ */
export function holdsStart(e) { const s = mapStart(ed.map, ed.world); return inPoly(flat(e), s.x, s.z); }
/** حال الخريطة قبل أن تُرسم حدودها: ما الذي تعمل به اللعبة الآن */
export function stateText() {
  const s = mapStart(ed.map, ed.world);
  return wallBounds(ed.map, s.x, s.z) ? 'الحدود الآن: الجدار المحيط' : 'الحدود الآن: الأرض كلها';
}
/** يجعل الحدود على الجدار المحيط بمكان البداية تماماً */
export function fromWall() {
  const s = mapStart(ed.map, ed.world), P = wallBounds(ed.map, s.x, s.z);
  if (!P) { toast('لا جدار مغلقاً يحيط بمكان بداية اللاعب — ارسم الحدود بيدك: اسحب على الأرض من ركن إلى الركن المقابل'); return; }
  const pts = P.map(([x, z]) => [x, 0, z]); let e = theBounds();
  if (e) { e.points = pts; ed.selPoint = -1; ed.selPts = []; touch(e, 'markers'); } else e = add('markers', { type: 'bounds', points: pts });
  select(e, 'markers'); commit(); ed.emit('select'); ed.emit('hint'); toast('صارت الحدود على الجدار المحيط: ' + sizeText(e));
}

export const boundsTool = {
  id: 'bounds', name: 'حدود', icon: 'bounding-box', st: null,
  hint() {
    return theBounds() ? 'اسحب ركناً أو ضلعاً لتعدّل حدود الخريطة، و«+» يضيف ركناً · لا تضع اللعبة لوحة إجابة ولا قطعة ولا سيارة خارجها'
      : 'اسحب على الأرض من ركن الخريطة إلى الركن المقابل لترسم حدودها — أو اضغط «خذها من الجدار المحيط»';
  },
  enter() { const e = theBounds(); if (e) select(e, 'markers'); else ed.canvas.style.cursor = 'crosshair'; },
  down(ev) {
    const e = theBounds(); this.st = null;
    if (e) { const h = pick(ev.ray, { only: ['markers'], locked: true }); select(e, 'markers', h && h.e === e && h.index !== undefined ? h.index : -1); return 'pan'; }
    const g = ev.ground; if (!g) return 'pan'; this.st = { a: [snap(g.x), snap(g.z)], e: null };
  },
  move(ev) {
    const st = this.st; if (!st || !ev.moved) return; const g = ev.ground; if (!g) return;
    const [x0, z0] = st.a, x1 = snap(g.x), z1 = snap(g.z); if (x1 === x0 || z1 === z0) return;
    const pts = [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]];
    if (!st.e) { deselect(); st.e = add('markers', { type: 'bounds', points: pts }); } else { st.e.points = pts; touch(st.e, 'markers', true); }
    tip('حدود الخريطة ' + sizeText(st.e), ev);
  },
  up() {
    tip(); const st = this.st; this.st = null; if (!st || !st.e) return;
    const b = boundsOf(st.e, 'markers'); if (Math.min(b[2] - b[0], b[3] - b[1]) < SMALL) { revert(); toast('المستطيل صغير جداً: اسحب من ركن الخريطة إلى ركنها المقابل'); return; }
    select(st.e, 'markers'); commit(); ed.emit('select'); ed.emit('hint'); ed.canvas.style.cursor = '';
  },
  hover(ev) { ed.lastGround = ev.ground; ed.canvas.style.cursor = theBounds() ? '' : 'crosshair'; },
  cancel() { this.st = null; revert(); },
  exit() { ed.canvas.style.cursor = ''; },
};
