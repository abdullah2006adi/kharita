// مادّة الجسم ووزنه: منها صوت الاصطدام به وأثره (بلاستيك يطقطق ويتطاير قطعاً ملوّنة، خشب يطرق ويتشظّى، حديد يرنّ ويقدح شرراً، حجر يدوّي
// ويثير غباراً، مطاط يرتدّ مكتوماً، زجاج يتحطّم، كرتون وقش يُكتم) — ومنها أيضاً هل يتحرّك بالصدمة («جسمٌ حيّ») وكم وزنه
import { getPrefab } from './prefabs.js';

/** المواد التي يُختار منها للجسم (المحرّر)، ولونُ ما يتطاير منها إن لم يكن للجسم لون */
export const OBJ_MATS = {
  plastic: { name: 'بلاستيك', bits: '#f97316' },
  wood: { name: 'خشب', bits: '#8b5a2b' },
  metal: { name: 'حديد', bits: '#9ca3af' },
  stone: { name: 'حجر وخرسانة', bits: '#b8b2a6' },
  rubber: { name: 'مطاط', bits: '#1f2326' },
  glass: { name: 'زجاج', bits: '#c9e2f2' },
  cardboard: { name: 'كرتون وقش', bits: '#c9a46a' },
};
/** مادّة كل جسم من المكتبة */
const PREFAB_MAT = {
  tree: 'wood', palm: 'wood', pine: 'wood', bush: 'wood', rock: 'stone', cone: 'plastic', barrier: 'stone', barrier_rw: 'plastic', tires: 'rubber',
  lamp: 'metal', traffic_light: 'metal', sign: 'metal', arrow_sign: 'metal', billboard: 'metal', ramp: 'metal', ramp_big: 'metal', arch: 'metal',
  fence: 'metal', bollard: 'metal', hay: 'cardboard', crate: 'wood', crate_big: 'wood', barrel: 'metal', sandbags: 'cardboard', container: 'metal',
  concrete_block: 'stone', tcover: 'stone', watchtower: 'wood', tent: 'cardboard', car: 'metal', bench: 'wood', bin: 'plastic', flag: 'metal',
  minaret: 'stone', stairs: 'stone',
};
/** وزن ما يتطاير من المكتبة بالصدمة (كغ) */
const PREFAB_MASS = { cone: 4, barrier_rw: 12, tires: 40, hay: 30, crate: 20, barrel: 25, bin: 12 };

/** هل هو من أجسام المكتبة الخفيفة التي تتطاير بالصدمة أصلاً (قمع، برميل…) */
export const pushPrefab = (o) => { const d = o && !String(o.type).startsWith('model:') ? getPrefab(o.type) : null; return !!(d && d.hit === 'push'); };
/** هل يتحرّك بالصدمة: ما اختير له «يتزحزح مع قوة الاصطدام»، وأجسام المكتبة الخفيفة */
export const isBody = (o) => !!o && (o.move === true || pushPrefab(o));
/** وزنه بالكيلوغرام */
export function objMass(o) { if (+o.mass > 0) return +o.mass; return PREFAB_MASS[o.type] || 50; }
/** مادّته: ما اختاره المستخدم، وإلا مادّة جسم المكتبة، وإلا (مجسّمٌ مستورد) بحسب وزنه */
export function objMat(o) {
  if (o && OBJ_MATS[o.mat]) return o.mat;
  if (o && PREFAB_MAT[o.type]) return PREFAB_MAT[o.type];
  const m = o && +o.mass > 0 ? +o.mass : 0;
  return !m ? 'metal' : m < 30 ? 'plastic' : m < 400 ? 'wood' : 'metal';
}
/** مادّة الجدار من ستايله، والمبنى والنفق والجسر خرسانة */
export function wallMat(w) { const s = w && w.style; return s === 'wood' ? 'wood' : s === 'glass' ? 'glass' : s === 'metal' ? 'metal' : 'stone'; }
