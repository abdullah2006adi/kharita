// النسخ واللصق بين الخرائط: Ctrl+C ينسخ المحدَّد (شارع، نفق، تضاريس، مساحة، مبنى، جدار، جسم، علامة… أو عدة أشياء معاً)
// إلى حافظة الجهاز وإلى ذاكرة المتصفّح، و Ctrl+V يلصقه عند المؤشّر في هذه الخريطة أو في أي خريطة أخرى
// (ولو في نافذة أخرى، أو بعد إعادة تحميل الصفحة). يرافق النسخةَ ما تحتاجه: الأجسامُ المخصّصة ووصفاتها،
// والمجسّماتُ المستوردة (GLB) — فتُلصق حتى في متصفّح أو جهاز آخر ليست فيه
import { ed } from './core.js';
import { copySelection, paste, picked, countAr } from './actions.js';
import { toast } from './dom.js';
import { getModel, hasModel, customPrefabs, getPrefab } from '../kit/index.js';
import { b64encode, b64decode, addModel, addPrefabPack } from './io.js';

const KEY = 'kharita-clip', TAG = 'kharita-clip', MODEL_MAX = 24e6;   // بيانات المجسّمات ترافق النسخة إن لم تتجاوز 24 ميغابايت
const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable); };

/** اسم ما نُسخ بالعربية: «الشارع»، «النفق»، «التلّ»… أو عدده */
function nameOf(items) {
  if (items.length !== 1) return countAr(items.length);
  const { kind } = items[0], e = JSON.parse(items[0].json);
  if (kind === 'roads') return e.tunnel ? 'النفق' : 'الشارع';
  if (kind === 'areas') return e.height > 0 ? 'التلّ' : e.height < 0 ? 'الوادي' : 'المساحة';
  if (kind === 'walls') return e.tunnel ? 'النفق' : 'الجدار';
  if (kind === 'markers' && e.type === 'bounds') return 'حدود الخريطة';
  return { buildings: 'المبنى', objects: 'الجسم', markers: 'العلامة' }[kind] || 'العنصر';
}
/** ما يحتاجه المنسوخ من خارج الخريطة: وصفات الأجسام المخصّصة، والمجسّمات المستوردة */
function deps(items) {
  const types = new Set();
  const scan = (e) => { if (e && e.type) types.add(e.type); };
  for (const { kind, json } of items) if (kind === 'objects') scan(JSON.parse(json));
  const cp = customPrefabs(), prefabs = {}, models = {};
  for (const t of types) {
    if (t.startsWith('model:')) { const n = t.slice(6), m = getModel(n); models[n] = m ? { file: m.file, longest: m.longest } : {}; }
    else if (cp[t]) prefabs[t] = cp[t];
  }
  return { prefabs, models };
}

let lastText = '';
/** ينسخ المحدَّد. ev: حدث النسخ من المتصفّح (فتُكتب الحافظة في الحال)، أو لا شيء (زرّ «انسخ») */
export function doCopy(ev) {
  if (!picked().length) { toast('حدّد شيئاً أولاً ثم اضغط Ctrl+C'); return false; }
  copySelection();
  const c = { tag: TAG, v: 1, from: ed.mapId, items: ed.clip.items, ...deps(ed.clip.items) };
  ed.clip = c; lastText = JSON.stringify(c);
  if (ev && ev.clipboardData) { ev.clipboardData.setData('text/plain', lastText); ev.preventDefault(); }
  else if (navigator.clipboard) navigator.clipboard.writeText(lastText).catch(() => {});
  try { localStorage.setItem(KEY, lastText); } catch (e) { /* أكبر من ذاكرة المتصفّح: تبقى الحافظة */ }
  toast('نُسخ ' + nameOf(c.items) + ' — الصقه بـ Ctrl+V هنا أو في أي خريطة أخرى');
  withModels(c);
  return true;
}
/** يضمّ بيانات المجسّمات المستوردة إلى النسخة (بعد لحظة: الترميز يأخذ وقتاً) ليُلصق في جهاز آخر ليست فيه */
async function withModels(c) {
  const names = Object.keys(c.models || {}); if (!names.length) return;
  let total = 0; for (const n of names) { const m = getModel(n); total += m && m.bytes ? m.bytes.byteLength : 0; }
  if (!total || total > MODEL_MAX) return;
  const full = { ...c, models: {} };
  for (const n of names) { const m = getModel(n); full.models[n] = { ...c.models[n], ...(m && m.bytes ? { data: await b64encode(m.bytes) } : {}) }; }
  if (ed.clip !== c) return;                                          // نُسخ شيء آخر في هذه الأثناء
  lastText = JSON.stringify(full); ed.clip = full;
  if (navigator.clipboard && document.hasFocus()) navigator.clipboard.writeText(lastText).catch(() => {});
  try { localStorage.setItem(KEY, lastText); } catch (e) { /* كبير: تبقى النسخة بلا بيانات في ذاكرة المتصفّح، والمجسّم في مكتبته */ }
}
const parse = (t) => { try { const j = JSON.parse(t); return j && j.tag === TAG && Array.isArray(j.items) && j.items.length ? j : null; } catch (e) { return null; } };

/** يلصق: من نصّ حافظة الجهاز إن كان نسخةً من المحرّر، وإلا من ذاكرة المتصفّح، وإلا ممّا نُسخ في هذه الصفحة */
export async function doPaste(text) {
  let c = parse(text || '');
  if (!c) { try { c = parse(localStorage.getItem(KEY) || ''); } catch (e) { c = null; } }
  if (!c && ed.clip && ed.clip.items) c = ed.clip;
  if (!c) { toast('لا شيء منسوخ بعد: حدّد شيئاً واضغط Ctrl+C، ثم Ctrl+V'); return false; }
  // ما يحتاجه: الأجسام المخصّصة الناقصة، والمجسّمات المستوردة الناقصة من مكتبة هذا المتصفّح
  const pf = {}; for (const k in c.prefabs || {}) if (!getPrefab(k)) pf[k] = c.prefabs[k];
  if (Object.keys(pf).length) await addPrefabPack(pf);
  let items = c.items; const missing = [];
  for (const n in c.models || {}) {
    if (hasModel(n)) continue;
    const meta = c.models[n] || {};
    if (!meta.data) { missing.push(n); continue; }
    try {
      const en = await addModel(n, b64decode(meta.data), { file: meta.file, longest: meta.longest });
      if (en.name !== n) items = items.map((g) => ({ kind: g.kind, json: g.json.split('"model:' + n + '"').join('"model:' + en.name + '"') }));
    } catch (e) { missing.push(n); }
  }
  // من خريطة أخرى: يوضع فوق طبقات هذه الخريطة (لا يأخذ رقم طبقته من تلك)
  if (c.from !== ed.mapId) items = items.map((g) => { const e = JSON.parse(g.json); delete e.z; return { kind: g.kind, json: JSON.stringify(e) }; });
  if (paste({ items }) === false) return false;
  toast('لُصق ' + nameOf(items) + ' عند المؤشّر' + (missing.length ? ' — لكن مجسّماً مستورداً لم يُنسخ معه (' + missing.join('، ') + '): استورده في هذا المتصفّح من زرّ «أضف مجسّماً»' : ''));
  return true;
}

/** زرّ «الصق»: يقرأ حافظة الجهاز إن سمح المتصفّح، وإلا ذاكرته */
export async function pasteButton() {
  let t = '';
  try { if (navigator.clipboard && navigator.clipboard.readText) t = await navigator.clipboard.readText(); } catch (e) { t = ''; }
  return doPaste(t);
}
export const hasClip = () => { if (ed.clip && ed.clip.items) return true; try { return !!localStorage.getItem(KEY); } catch (e) { return false; } };

/** اختصارا لوحة المفاتيح: حدثا النسخ واللصق من المتصفّح نفسه — فتُقرأ حافظة الجهاز وتُكتب بلا إذن، ومن أي نافذة */
export function initClip() {
  document.addEventListener('copy', (e) => {
    if (typing() || ed.playing || !ed.map) return;
    if (!picked().length) return;
    doCopy(e);
  });
  document.addEventListener('paste', (e) => {
    if (typing() || ed.playing || !ed.map) return;
    e.preventDefault();
    doPaste(e.clipboardData ? e.clipboardData.getData('text/plain') : '');
  });
}
