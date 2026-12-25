// نقطة البداية: يجمع أجزاء المحرّر ويفتح آخر خريطة عملت عليها
import { ed } from './core.js';
import { initView, rig } from './view.js';
import { initInput } from './input.js';
import { initHandles } from './handles.js';
import { initTools } from './tools.js';
import { initUI } from './ui.js';
import { initClip } from './clip.js';
import { initLayers } from './layers.js';
import { initPoints } from './points.js';
import { initCopies } from './copies.js';
import { initPickStart } from './pickstart.js';
import { initCoords } from './coords.js';
import { initPlay, startPlay, stopPlay, _debug } from './play.js';
import { initAutosave, saveNow, welcomeDialog } from './dialogs.js';
import { loadMap } from './actions.js';
import { loadStoredModels } from './io.js';
import { store, askPersist } from './store.js';
import { newMap, restore, upgradeMap, registerPrefab, onPhotoLoad, normalizeMap } from '../kit/index.js';
onPhotoLoad(() => ed.invalidate && ed.invalidate());
import { $, toast } from './dom.js';

async function boot() {
  try {
    initView($('view'));
  } catch (e) {
    document.body.innerHTML = '<div style="padding:40px;font:20px Cairo,sans-serif;text-align:center">تعذّر تشغيل العرض ثلاثي الأبعاد على هذا المتصفح.<br>جرّب متصفح Chrome أو Edge محدَّثاً.</div>';
    return;
  }
  // أجسام إضافية مكتوبة في الصفحة نفسها (انظر الوسم extra-library أعلى الملف)
  try { const x = JSON.parse($('extra-library').textContent || '{}'); for (const k in x) if (x[k] && Array.isArray(x[k].parts)) registerPrefab(k, { ...x[k], fixed: true }, false); } catch (e) { console.warn('extra-library: JSON غير سليم', e); }
  initTools(); initInput(); initHandles(); initPlay(); initUI(); initLayers(); initPoints(); initCopies(); initPickStart(); initCoords(); initClip();
  ed.map = newMap(); loadMap(ed.map);
  await loadStoredModels();
  try { const d = await store.get('kv', 'defaults'); if (d) for (const k in d) { if (d[k] && typeof d[k] === 'object' && ed.defaults[k] && typeof ed.defaults[k] === 'object') Object.assign(ed.defaults[k], d[k]); else if (k in ed.defaults) ed.defaults[k] = d[k]; } } catch (e) { /* */ }
  if (ed.defaults.object.type.startsWith('model:')) ed.defaults.object.type = 'palm';
  let opened = false;
  try {
    const last = await store.get('kv', 'last'), rec = last && (await store.get('maps', last));
    if (rec && rec.snap) { loadMap(upgradeMap(restore(rec.snap)), rec.id); opened = true; }
  } catch (e) { /* نبدأ بخريطة فارغة */ }
  initAutosave(); askPersist();
  if (!opened) { await saveNow(false); welcomeDialog(); }
  ed.emit('library');
  document.body.classList.add('ready');
}
addEventListener('error', (e) => { try { toast('حدث خطأ غير متوقع: ' + (e.message || ''), 'err'); } catch (x) { /* */ } });
addEventListener('unhandledrejection', (e) => { try { toast('حدث خطأ غير متوقع: ' + (e.reason && e.reason.message ? e.reason.message : e.reason), 'err'); } catch (x) { /* */ } });
// للتجارب الآلية وللتشخيص
window.kharita = { ed, rig, startPlay, stopPlay, toast, play: _debug, open: (raw) => loadMap(normalizeMap(raw)), openSnap: (str) => loadMap(upgradeMap(restore(str))) };
boot();
