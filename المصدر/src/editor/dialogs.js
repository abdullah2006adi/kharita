// النوافذ: خرائطي، التصدير، المساعدة — والحفظ التلقائي واستقبال الملفات
import { ed } from './core.js';
import { rig } from './view.js';
import { $, el, icon, toast, modal, confirmBox } from './dom.js';
import { newMap, normalizeMap, snapshot, restore, upgradeMap, getModel, MARKERS, KINDS } from '../kit/index.js';
import { loadMap, add, select, commit } from './actions.js';
import { store } from './store.js';
import { takeFiles, readMapText, mapText, mapParts, download, copyText, safeName, syncMeta } from './io.js';
import { CARD, SAMPLES } from './data.gen.js';
import { setTool } from './tools.js';

// ---------------- الحفظ التلقائي ----------------
let saveT = 0, lastThumb = '';
function thumb() {
  try {
    ed.renderer.render(ed.scene, ed.camera);
    const c = document.createElement('canvas'); c.width = 260; c.height = 160; const g = c.getContext('2d'), s = ed.canvas;
    const k = Math.max(260 / s.width, 160 / s.height), w = s.width * k, h = s.height * k;
    g.drawImage(s, (260 - w) / 2, (160 - h) / 2, w, h);
    lastThumb = c.toDataURL('image/jpeg', 0.7);
  } catch (e) { /* */ }
  return lastThumb;
}
export async function saveNow(withThumb) {
  clearTimeout(saveT); if (!ed.map || !ed.mapId) return;
  syncMeta();
  const old = withThumb ? null : await store.get('maps', ed.mapId);
  await store.set('maps', ed.mapId, { id: ed.mapId, name: ed.map.name, updated: Date.now(), snap: snapshot(ed.map), thumb: withThumb ? thumb() : (old && old.thumb) || '' });
  await store.set('kv', 'last', ed.mapId);
  await store.set('kv', 'defaults', ed.defaults);
  const s = $('saved'); if (s) { s.textContent = 'حُفظت ✓'; s.classList.add('show'); setTimeout(() => s.classList.remove('show'), 1500); }
}
export function initAutosave() {
  ed.on('change', () => { clearTimeout(saveT); saveT = setTimeout(() => saveNow(false), 700); });
  addEventListener('visibilitychange', () => { if (document.hidden && !ed.playing) saveNow(true); });
  addEventListener('pagehide', () => { saveNow(false); });
}
const freshId = () => 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const isEmpty = (m) => KINDS.every((k) => !m[k].length);
async function leaveCurrent() { if (ed.map && isEmpty(ed.map)) { clearTimeout(saveT); await store.del('maps', ed.mapId); } else await saveNow(true); }
async function openMapObject(map, id) { await leaveCurrent(); loadMap(map, id || freshId()); await saveNow(false); setTool('select'); }

// ---------------- خرائطي ----------------
export async function mapsDialog() {
  await saveNow(true);
  const every = ((await store.all('maps')) || []).filter(Boolean);
  // سلة المحذوفات: الخريطة المحذوفة تبقى محفوظةً بعلامة deleted (وقت حذفها) فتُسترجع، وتُمحى نهائياً بعد 30 يوماً من حذفها
  const TRASH_DAYS = 30, now = Date.now();
  for (const m of every) if (m.deleted && now - m.deleted > TRASH_DAYS * 864e5) await store.del('maps', m.id);
  const all = every.filter((m) => !m.deleted).sort((a, b) => b.updated - a.updated);
  const trash = every.filter((m) => m.deleted && now - m.deleted <= TRASH_DAYS * 864e5).sort((a, b) => b.deleted - a.deleted);
  const body = el('div', { class: 'maps' });
  let close = () => {};
  const row = el('div', { class: 'bigrow' },
    el('button', { class: 'bigopt', onclick: async () => { close(); await openMapObject(newMap('خريطة جديدة')); toast('خريطة جديدة فارغة'); } }, el('span', { html: icon('file-plus') }), el('b', { text: 'خريطة جديدة' })),
    el('button', { class: 'bigopt', onclick: () => { close(); $('file').click(); } }, el('span', { html: icon('upload-simple') }), el('b', { text: 'فتح ملف من الجهاز' })));
  body.append(row, el('h3', { text: 'أمثلة جاهزة' }));
  const ex = el('div', { class: 'cards' });
  for (const s of SAMPLES) ex.append(el('button', { class: 'card sample', onclick: async () => { close(); await openMapObject(normalizeMap(s.json)); toast('فُتح المثال: ' + s.name); } },
    el('span', { class: 'cthumb', html: icon(s.game === 'drift' ? 'car' : 'target') }), el('b', { text: s.name }), el('small', { text: s.about })));
  body.append(ex, el('h3', { text: 'خرائطي المحفوظة في هذا المتصفح' }));
  const cards = el('div', { class: 'cards' });
  if (!all.length) cards.append(el('p', { class: 'note', text: 'لا توجد خرائط محفوظة بعد.' }));
  for (const m of all) {
    const d = new Date(m.updated), when = d.toLocaleDateString('ar', { day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
    const c = el('div', { class: 'card' + (m.id === ed.mapId ? ' cur' : '') },
      el('button', { class: 'copen', title: 'افتح', onclick: async () => { close(); if (m.id !== ed.mapId) { await leaveCurrent(); loadMap(upgradeMap(restore(m.snap)), m.id); await store.set('kv', 'last', m.id); setTool('select'); } } },
        m.thumb ? el('img', { src: m.thumb, alt: '' }) : el('span', { class: 'cthumb', html: icon('image-square') }), el('b', { text: m.name }), el('small', { text: (m.id === ed.mapId ? 'المفتوحة الآن · ' : '') + when })),
      el('button', { class: 'xbtn cdup', title: 'كرّر الخريطة: نسخةٌ منها باسمٍ جديد بين خرائطك (الأصل كما هو)', html: icon('copy'), onclick: async () => {
        if (m.id === ed.mapId) await saveNow(true);
        const src = m.id === ed.mapId ? await store.get('maps', m.id) : m, id = freshId(), names = new Set(all.map((x) => x.name));
        let name = src.name + ' (نسخة)', n = 2; while (names.has(name)) name = src.name + ' (نسخة ' + n++ + ')';
        const snap = (() => { try { const o = JSON.parse(src.snap); o.name = name; return JSON.stringify(o); } catch (er) { return src.snap; } })();
        await store.set('maps', id, { id, name, updated: Date.now(), snap, thumb: src.thumb || '' });
        close(); toast('كُرّرت الخريطة: «' + name + '» بين خرائطك'); mapsDialog();
      } }),
      m.id === ed.mapId ? null : el('button', { class: 'xbtn cdel', title: 'حذف', html: icon('trash'), onclick: () => confirmBox('حذف الخريطة', `هل تنقل «${m.name}» إلى سلة المحذوفات؟ تستطيع استرجاعها منها خلال ${TRASH_DAYS} يوماً.`, 'احذف', async () => { await store.set('maps', m.id, { ...m, deleted: Date.now() }); close(); toast('نُقلت «' + m.name + '» إلى سلة المحذوفات'); mapsDialog(); }) }));
    cards.append(c);
  }
  body.append(cards);
  if (trash.length) {
    const tc = el('div', { class: 'cards trash' });
    for (const m of trash) {
      const left = Math.max(1, Math.ceil((m.deleted + TRASH_DAYS * 864e5 - now) / 864e5));
      tc.append(el('div', { class: 'card del' },
        el('div', { class: 'copen' }, m.thumb ? el('img', { src: m.thumb, alt: '' }) : el('span', { class: 'cthumb', html: icon('image-square') }), el('b', { text: m.name }), el('small', { text: 'تُمحى نهائياً بعد ' + left + ' يوماً' })),
        el('div', { class: 'trow' },
          el('button', { class: 'btn go', onclick: async () => { const { deleted, ...r } = m; await store.set('maps', m.id, r); close(); toast('استُرجعت «' + m.name + '» إلى خرائطك'); mapsDialog(); } }, el('span', { html: icon('arrow-counter-clockwise') }), 'استرجاع'),
          el('button', { class: 'btn ghost', onclick: () => confirmBox('حذف نهائي', `هل تمحو «${m.name}» نهائياً؟ لن تستطيع استرجاعها بعد ذلك.`, 'امحُ نهائياً', async () => { await store.del('maps', m.id); close(); mapsDialog(); }) }, 'حذف نهائي'))));
    }
    const head = el('button', { class: 'trashhead', onclick: () => { tc.hidden = !tc.hidden; head.classList.toggle('open', !tc.hidden); } }, el('span', { html: icon('trash') }), 'سلة المحذوفات (' + trash.length + ')', el('small', { text: ' — اضغط لعرضها' }));
    tc.hidden = true; body.append(head, tc);
  }
  body.append(el('p', { class: 'note', text: 'الخرائط تُحفظ تلقائياً داخل هذا المتصفح. لنقل خريطة إلى جهاز آخر أو إلى اللعبة استعمل زر «تصدير».' }));
  close = modal('خرائطي', body, [], { cls: 'wide' });
}

// ---------------- التصدير ----------------
export function exportDialog() {
  syncMeta();
  const m = ed.map, st = ed.world.stats(), names = Object.keys(m.models);
  let mb = 0, heavy = false; for (const n of names) { const e = getModel(n); if (e) { mb += e.size / 1048576; if (e.size > 4 * 1048576) heavy = true; } }
  const starts = m.markers.filter((k) => k.type === 'start').length, boards = m.markers.filter((k) => k.type === 'board').length, planes = m.markers.filter((k) => k.type === 'plane').length;
  const warn = [];
  if (!starts) warn.push('لا توجد علامة «بداية اللاعب»: ستبدأ اللعبة من وسط الخريطة.');
  if (m.game !== 'sniper' && boards > 0 && boards < 4) warn.push('لوحات الإجابة أقل من 4: ستكمل اللعبة الباقي بأماكن عشوائية.');
  if (m.game === 'sniper' && !planes) warn.push('لا يوجد «مسار طائرة»: ستطير الطائرات في مسار افتراضي.');
  if (heavy || mb > 12) warn.push('بعض المجسّمات المستوردة ثقيلة (' + mb.toFixed(1) + ' م.ب): قد تبطئ الجوال.');
  if (st.tris > 400000) warn.push('عدد المضلّعات كبير (' + Math.round(st.tris / 1000) + ' ألف): قد يبطئ الأجهزة الضعيفة.');
  const fname = safeName(m.name);
  const body = el('div', { class: 'exp' },
    el('p', { class: 'stat', text: `${st.roads} طريق · ${st.buildings} مبنى · ${st.walls} جدار · ${st.areas} مساحة · ${st.objects} جسم · ${st.markers} علامة${names.length ? ' · ' + names.length + ' مجسّم مستورد (' + mb.toFixed(1) + ' م.ب)' : ''}` }),
    warn.length ? el('ul', { class: 'warn' }, warn.map((t) => el('li', { text: t }))) : null,
    el('div', { class: 'exprow main' }, el('div', {}, el('b', { text: 'ملف الخريطة الكامل' }), el('small', { text: 'للّعبة أو لجهاز آخر — يحمل معه المجسّمات المستوردة' })),
      el('button', { class: 'btn go', onclick: async (e) => { e.target.disabled = true; try { download(fname + '.json', await mapParts()); toast('نُزّل الملف: ' + fname + '.json'); } catch (er) { toast('تعذّر التصدير: ' + er.message, 'err'); } e.target.disabled = false; } }, el('span', { html: icon('download-simple') }), 'تنزيل')),
    el('div', { class: 'exprow' }, el('div', {}, el('b', { text: 'نص الخريطة فقط' }), el('small', { text: 'قصير ومقروء: الصقه في محادثة Claude ليعدّله (بدون بيانات المجسّمات)' })),
      el('button', { class: 'btn', onclick: async () => { toast((await copyText(mapText())) ? 'نُسخ نص الخريطة: الصقه في المحادثة' : 'تعذّر النسخ: استعمل زر التنزيل', ''); } }, el('span', { html: icon('clipboard-text') }), 'نسخ'),
      el('button', { class: 'btn ghost', onclick: () => download(fname + '-نص.json', [mapText()]) }, el('span', { html: icon('download-simple') }), 'تنزيل')),
    el('div', { class: 'exprow' }, el('div', {}, el('b', { text: 'البطاقة المرجعية للصيغة' }), el('small', { text: 'الصقها في أي محادثة جديدة مع Claude ليفهم خرائطك فوراً' })),
      el('button', { class: 'btn', onclick: async () => { toast((await copyText(CARD)) ? 'نُسخت البطاقة' : 'تعذّر النسخ: استعمل زر التنزيل'); } }, el('span', { html: icon('clipboard-text') }), 'نسخ'),
      el('button', { class: 'btn ghost', onclick: () => download('بطاقة-صيغة-الخرائط.txt', [CARD], 'text/plain') }, el('span', { html: icon('download-simple') }), 'تنزيل')));
  modal('تصدير الخريطة', body, [], { cls: 'wide' });
}

// ---------------- استقبال الملفات (إفلات أو اختيار) ----------------
export async function importFiles(files, at) {
  toast('جارٍ قراءة الملفات…');
  const res = await takeFiles(files);
  let placed = 0;
  for (const en of res.models) for (const o of ed.map.objects) if (o.type === 'model:' + en.name) ed.world.refresh('objects', o);
  for (const en of res.models) {
    const p = at || [rig.target.x + placed * 6, rig.target.z];
    const o = add('objects', { type: 'model:' + en.name, pos: [Math.round(p[0] * 2) / 2 + (at ? placed * 6 : 0), Math.round(p[1] * 2) / 2], rot: 0, scale: ed.defaults.scale['model:' + en.name] || 1 });
    select(o, 'objects'); placed++;
  }
  if (placed) {
    commit(); setTool('select'); const lastM = res.models[res.models.length - 1];
    if (!at) { const os = ed.map.objects.slice(-placed), L = Math.max(4, ...res.models.map((m) => m.real || m.longest || 4)) * 3.2; const xs = os.map((o) => o.pos[0]), zs = os.map((o) => o.pos[o.pos.length - 1]); rig.frame({ x0: Math.min(...xs) - L, x1: Math.max(...xs) + L, z0: Math.min(...zs) - L, z1: Math.max(...zs) + L }); } select(ed.map.objects[ed.map.objects.length - 1], 'objects');
    toast(placed === 1 ? `أُضيف «${lastM.name}» إلى العالم وإلى «مجسّماتي» · طوله ${lastM.real || lastM.longest} م: اسحب الدائرة الزرقاء لتكبيره أو تصغيره` : `أُضيفت ${placed} مجسّمات إلى العالم وإلى «مجسّماتي»`);
  }
  for (const text of res.maps) {
    try {
      const r = await readMapText(text);
      if (r.pack !== undefined) { toast(`أُضيف ${r.pack} جسماً جديداً إلى المكتبة`); continue; }
      await openMapObject(r.map);
      toast(r.missing.length ? `فُتحت «${r.map.name}» — ينقصها ${r.missing.length} مجسّم (يظهر صندوقاً وردياً): أضفه من «مجسّماتي»` : `فُتحت الخريطة «${r.map.name}»`, r.missing.length ? 'err' : '');
    } catch (e) { res.errors.push(e.message); }
  }
  if (res.errors.length) toast(res.errors.join(' · '), 'err');
  ed.invalidate();
}

// ---------------- المساعدة ----------------
export function helpDialog() {
  const tip = (ic, t, d) => el('div', { class: 'tip' }, el('span', { html: icon(ic) }), el('div', {}, el('b', { text: t }), el('small', { text: d })));
  const body = el('div', { class: 'help' },
    el('div', { class: 'tips' },
      tip('road-horizon', 'الطريق', 'اسحب على الأرض فيُرسم الطريق. اسحب نقطة بيضاء جانباً لينعطف، واسحب السهم الأخضر للأعلى ليرتفع.'),
      tip('buildings', 'المبنى', 'اسحب على الأرض لتحديد القاعدة، ثم حرّك للأعلى واضغط لتثبيت الارتفاع.'),
      tip('wall', 'الجدار', 'اسحب من نقطة إلى نقطة. ابدأ من طرف جدار سابق لتبني غرفة أو ممراً.'),
      tip('bounding-box', 'حدود الخريطة', 'بأداة «حدود»: اسحب على الأرض من ركن الخريطة إلى الركن المقابل، أو اضغط «خذها من الجدار المحيط». لا تضع اللعبة لوحة إجابة ولا قطعة خارجها.'),
      tip('park', 'المساحة والتلال', 'اسحب على الأرض لترسم عشباً أو رملاً أو ماءً. ولتصنع تلّاً: اضغط المساحة ثم اسحب السهم ↕ الذي في وسطها للأعلى.'),
      tip('tree-palm', 'الأجسام', 'اختر من المكتبة ثم اضغط في العالم. اسحب لتضع صفاً من الأقماع أو الأشجار.'),
      tip('file-arrow-up', 'مجسّماتك', 'اسحب ملف GLB من جهازك وأفلته داخل العالم، فيُضاف إلى «مجسّماتي».'),
      tip('hand-pointing', 'التعديل', 'اضغط أي عنصر ثم اسحبه. الدوائر حوله للتدوير والتكبير والرفع، وفي الأسفل اللون والنسخ والحذف.'),
      tip('road-horizon', 'تفريع الطرق', 'اسحب بأداة «طريق» من وسط طريق (أو من طرفه إلى جانبٍ آخر) فيتفرّع منه طريق جديد، ومن النقطة نفسها فروعٌ إلى جهات كثيرة. والطريق الذي ينتهي على طريق يصل إلى محوره. وقرّب طرف الطريق من فوهة نفق فيلتصق بها ويصير وشارعُ النفق طريقاً واحداً. ولتعريض الطريق اسحب المقبض الأزرق ↔ على جانبه.'),
      tip('stack', 'الطبقات', 'فيها كل ما في الخريطة: الأنفاق والمباني والجدران والأجسام (كل نوعٍ منها صفٌّ واحد) والعلامات، ثم الطرق والمساحات. بجانب كلٍّ ثلاثة أزرار: ◎ «هذه وحدها ظاهرة» (ومع غيرها مما ضغطته، وتختفي الأرض أيضاً فيُرى النفق كله فوقها وتحتها)، والعين لإخفائه، والقفل لحمايته من التحديد والتحريك والمسح والحذف — في المحرّر فقط، ولا يتغيّر بها شيء في اللعبة.'),
      tip('play', 'جرّب الخريطة', 'ادخل الخريطة فوراً سائقاً أو ماشياً، ثم عُد للتعديل بضغطة.')),
    el('div', { class: 'keys' },
      el('h3', { text: 'الكاميرا' }),
      el('p', { html: '<b>بالماوس:</b> اضغط الزر الأيمن وحرّك الماوس لتوجّه نظرك حيث تريد (ومعه W وS وA وD تطير حيث تنظر) · اسحب الأرض، أو Shift مع الزر الأيمن، للتنقّل · اضغط زر العجلة واسحب للإمالة والتدوير · لفّ العجلة للتقريب.<br><b>السير الحر:</b> W أماماً وS خلفاً وA وD جانباً (والأسهم كذلك)، وQ نزولاً وE صعوداً · السرعة من شريط «السرعة» تحت أزرار الكاميرا، أو العجلة والزر الأيمن مضغوط · Shift يضاعفها.<br><b>باللمس:</b> إصبع واحد للأداة · إصبعان للتنقّل والتقريب والتدوير.<br><b>بلوحة المفاتيح:</b> Ctrl+Z تراجع · Delete حذف · G الشبكة.<br><b>عدّة عناصر معاً:</b> اضغط Ctrl وانقر العناصر واحداً واحداً، أو Ctrl+A لتحديد الكل · اسحب أحدها لتحريكها معاً، والدائرة البنفسجية لتدويرها.<br><b>التدوير:</b> اسحب الدائرة البنفسجية فتدور المساحة أو الطريق بانسياب، ومع Shift بخطوات 15°.<br><b>الممحاة:</b> اسحبها فوق طريق فتمحوه من أصله حيث تلمسه (بعرضه كله ونقاطه وحواجزه، فينقسم طريقين أو يقصر)، وفوق جدار فتمسح الجزء الذي تمرّ عليه، وفوق مساحة فتمسح ما تلمسه منها فقط، وانقر أي شيء آخر لتمسحه كله. حجمها من الشريط أسفل الشاشة، أو Ctrl مع عجلة الماوس، أو Ctrl مع + و −. ولتمحو من عنصر واحد دون ما فوقه وما تحته: حدِّده ثم اضغط «ممحاة» في خصائصه.<br><b>الأرقام:</b> اضغط الرقم الذي بين − و + لتكتب القيمة مباشرة (الارتفاع، العرض…) ثم Enter.<br><b>مكان البدء:</b> في وضع التجربة اضغط «مكان البدء» ثم انقر مكاناً في الخريطة فتبدأ منه (على الطريق تتجه السيارة باتجاهه).<br><b>يتزحزح مع قوة الاصطدام:</b> اختره لمجسّم مستورد واكتب وزنه بالكيلوغرام، فإذا صدمته السيارة تحرّك بقدر وزنه ووزنها وسرعتها: الخفيف كالقمع يطير ويتدحرج، والثقيل كالسيارة يتزحزح قليلاً وتخسر سيارتك من سرعتها.' })),
    el('p', { class: 'note', text: 'محرّر الخرائط ' + ed.version + ' — يحفظ عملك تلقائياً في هذا المتصفح.' }));
  modal('كيف أستعمل المحرّر؟', body, [{ label: 'هيّا نبدأ', cls: 'go' }], { cls: 'wide' });
}
/** ترحيب أول مرة: خريطة فارغة أو مثال */
export function welcomeDialog() {
  let close = () => {};
  const body = el('div', { class: 'maps' },
    el('p', { class: 'lead', text: 'ابنِ خريطتك داخل العالم مباشرة: طرق ومبانٍ وأجسام… ثم جرّبها فوراً.' }),
    el('div', { class: 'bigrow' },
      el('button', { class: 'bigopt', onclick: () => { close(); helpDialog(); } }, el('span', { html: icon('file-plus') }), el('b', { text: 'خريطة فارغة' }), el('small', { text: 'أبدأ من الصفر' })),
      SAMPLES.map((s) => el('button', { class: 'bigopt', onclick: async () => { close(); await openMapObject(normalizeMap(s.json)); } }, el('span', { html: icon(s.game === 'drift' ? 'car' : 'target') }), el('b', { text: s.name }), el('small', { text: 'مثال جاهز' })))));
  close = modal('مرحباً بك في محرّر الخرائط', body, [], { cls: 'wide' });
}
export { MARKERS };
