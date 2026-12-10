// يولّد «البطاقة المرجعية» لصيغة الخرائط من بيانات العدّة نفسها حتى تبقى مطابقة دائماً
import { LIBRARY, GROUPS } from './kit/library.js';
import { GROUNDS, ROAD_TYPES, ROAD_CENTERS, ROAD_PRESETS, SKIES, BORDERS, SHAPES, STYLES, ROOFS, MARKERS, VERSION } from './kit/format.js';

export function makeCard() {
  const ids = (o) => Object.keys(o).join(' | ');
  const byGroup = {};
  for (const id in LIBRARY) { const d = LIBRARY[id]; (byGroup[d.group] = byGroup[d.group] || []).push(`${id} (${d.name})`); }
  const lib = Object.keys(byGroup).map((g) => `  ${GROUPS[g] ? GROUPS[g].name : g}: ${byGroup[g].join('، ')}`).join('\n');
  const tint = Object.keys(LIBRARY).filter((id) => LIBRARY[id].parts.some((p) => p.tint)).join('، ');
  const text = Object.keys(LIBRARY).filter((id) => LIBRARY[id].parts.some((p) => p.text)).join('، ');
  const push = Object.keys(LIBRARY).filter((id) => LIBRARY[id].hit === 'push').join('، ');
  const surf = Object.keys(LIBRARY).filter((id) => LIBRARY[id].surface).join('، ');
  return `بطاقة صيغة الخرائط «kharita» — الإصدار ${VERSION}
ألصق هذه البطاقة في المحادثة مع Claude ليقرأ خرائطي ويعدّلها أو يكتب خرائط جديدة تعمل في «محرّر الخرائط» وفي لعبتَي «تفحيط الأسئلة» و«قنّاص الإجابات».

القواعد العامة
- ملف JSON واحد. الوحدة متر. المحور y للأعلى والأرض عند y=0 ومركز الخريطة [0,0]. المحاور كما في Three.js: ‏x يميناً و z نحو المشاهد.
- الزوايا بالدرجات: rot و dir = 0 يتجه نحو ‎+z‏ و 90 نحو ‎+x‏ (هي نفسها rotation.y واتجاه السيارة في اللعبة).
- في «قنّاص الإجابات» اللاعب ينظر نحو ‎-z‏ عند yaw=0، فالتحويل: yaw بالراديان = (dir + 180) × π ÷ 180. تصادمها صناديق وأسطوانات قائمة والأرض مستوية، فالمنحدرات فيها تُحوَّل إلى درجات.
- pos برقمين [x,z] = ملتصق بالسطح (أرض أو طريق) ويرتفع معه · pos بثلاثة [x,y,z] = ارتفاع محدّد.
- الألوان "#rrggbb". كل مفتاح اختياري له قيمة افتراضية، فاكتب ما يلزم فقط. كل عنصر في سطر واحد.

الهيكل
{
"format": "kharita", "version": ${VERSION},
"name": "اسم الخريطة",
"game": "drift" | "sniper" | "any",
"world": {"size":[400,400],"ground":"grass","border":"wall","sky":"day","light":1},
"roads": [], "buildings": [], "walls": [], "areas": [], "objects": [], "markers": [],
"prefabs": {}, "models": {}
}

world — الأرض والجو
- size: [عرض على x، طول على z] · ground: ${ids(GROUNDS)} · groundColor: لون اختياري · outside: نوع ما خلف الحدود
- border: ${ids(BORDERS)} · sky: ${ids(SKIES)} · skyColor: لون اختياري · light: من 0.4 إلى 1.6

roads — طريق منحنٍ ناعم يمرّ بالنقاط كلها
{"type":"asphalt","width":12,"closed":true,"points":[[x,y,z],[x,y,z],[x,y,z]]}
- type: ${Object.keys(ROAD_TYPES).map((k) => `${k} (${ROAD_TYPES[k].name})`).join(' | ')} · closed: حلقة مغلقة · "rails":false يزيل حواجز الجسر
- للأسفلت: lanes عدد المسارات في كل اتجاه (1–6، الافتراضي 1) · center خط الوسط: ${Object.keys(ROAD_CENTERS).map((k) => `${k} (${ROAD_CENTERS[k].name})`).join(' | ')}، الافتراضي dash
- النماذج الجاهزة: ${Object.values(ROAD_PRESETS).filter((P) => P.lanes).map((P) => `${P.name} = width ${P.width}, lanes ${P.lanes}, center ${P.center}`).join(' · ')}
- "ground": اسم نوع أرض (كأنواع ground في world، مثل sand) يجعل سطح الطريق بخامته؛ الخطوط تظهر على الأسفلت فقط، والرمل يتطاير عليه كالمساحة
- "edge": "soft" أطراف ناعمة متعرّجة تذوب في الأرض (للطرق الرملية والترابية، مع مسارَي عجلات) · "sharp" حادّة · بدونه تلقائية: الطريق المرصوف تذوب حافته حيث يلاقي رملاً أو تراباً وتبقى حادّة حيث سواه، وطريق الماء ضفّته ناعمة
- طريق الماء ("ground": "water"): الأطراف الناعمة ضفّة ضحلة متعرّجة، والحادّة قناة يبلغ ماؤها حافتها
- "z" (للطرق والمساحات، اختياري): رتبة الطبقة — الأعلى رقماً يُرسم فوق ما يتداخل معه ويكون هو السطح تحت العجلة. بدونه: المساحات بترتيبها في القائمة، والطرق فوقها
- y في كل نقطة هو ارتفاع الطريق هناك (0 = على الأرض)، وينساب الارتفاع بين النقاط دون أن يتجاوزها.
  حتى 3.2 م يُردم ما تحت الطريق، وفوق ذلك يصير جسراً على أعمدة يمرّ تحته طريق آخر.
- للمنعطف الناعم نقطة كل 20–40 م. لطلعة ثم نزلة: نقاط ارتفاعها 0 ثم 3 ثم 6 ثم 3 ثم 0.
- الطرق المتقاطعة تتداخل ببساطة (تختفي الخطوط البيضاء عند التقاطع).

buildings — مبانٍ
{"shape":"box","pos":[x,z],"size":[عرض,ارتفاع,عمق],"rot":0,"color":"#d8c7a6","style":"windows","roof":"flat"}
- shape: ${ids(SHAPES)} (ramp منحدر يصعد نحو ‎+z‏ المحلي ويُمشى ويُقاد عليه) · pos: مركز القاعدة
- style: ${ids(STYLES)} · roof: ${ids(ROOFS)} · roofColor اختياري · السطح المستوي يُوقف عليه

walls — جدار مستقيم (غرف، ممرات، سواتر)
{"from":[x,z],"to":[x,z],"height":3,"thick":0.4,"color":"#c9c3b6","style":"plain"}   ("y": ارتفاع القاعدة، اختياري)

areas — مساحة أرضية: مسطّحة، أو تلّ إن أُعطيت ارتفاعاً
{"type":"water","shape":"circle","pos":[x,z],"size":[عرض,عمق],"rot":0}   (type كأنواع ground · shape: rect | circle)
- "road": اسم نموذج طريق (street | avenue | highway | freeway | dirt | sidewalk) يجعل المساحة بمظهره وخطوطه على طول ضلعها الأطول
- "height": ارتفاع القمة بالمتر يجعل المساحة تلّاً: قبّة ناعمة أعلاها في الوسط وتنزل إلى مستوى الأرض عند الأطراف، تُقاد وتُمشى فوقها، وما وُضع عليها يقف على سطحها. أقصاه ربع الضلع الأصغر (ما زاد يُقصّ)، والتلال المتداخلة يظهر أعلاها. الطرق لا تصعد التلّ تلقائياً: ارفع نقاطها
- "depth" (لمساحة الماء water فقط): أقصى عمق بالمتر، الافتراضي 1.5. القاع ينحدر من الشاطئ إلى العمق، فيُرى الماء رقيقاً شفافاً عند أطرافه تظهر من تحته الأرض المجاورة، ثم فيروزياً، ثم أزرق كلما عمق. السيارة تغوص فيه وتثقل حركتها ويطشّ الماء حولها، والماشي يبطئ فيه
- "waves": true (لمساحة الماء فقط): أمواج الشاطئ — يتقدّم الماء على اليابسة المجاورة نحو 4 أمتار ثم ينحسر ويترك الأرض مبتلّة
- sand و sand_gold رمل رخو: حين تسير عليه السيارة يتطاير خلف عجلاتها ويثور غباره وتبقى آثار الإطارات عليه

objects — أجسام جاهزة أو مجسّمات مستوردة
{"type":"palm","pos":[x,z],"rot":0,"scale":1,"color":"#e23b3b","text":"نص"}
- الأنواع الجاهزة:
${lib}
- تقبل color: ${tint} · تقبل text: ${text}
- خفيفة تطير عند صدمها بالسيارة: ${push} · لها سطح يُصعد عليه: ${surf}
- مجسّم مستورد: "type":"model:الاسم" حيث «الاسم» مفتاح في قسم models (و color يصبغه).

markers — علامات اللعب
{"type":"start","pos":[x,z],"dir":90}     بداية اللاعب أو السيارة واتجاهها (الأولى هي الأساسية)
{"type":"board","pos":[x,z]}              مكان لوحة إجابة (ضع 4 فأكثر، بينها 13 م على الأقل)
{"type":"plane","points":[[x,y,z],[x,y,z]],"speed":25,"loop":false}   مسار الطائرة التي تحمل اللوحات
{"type":"car","pos":[x,z],"dir":0}        سيارة واقفة · {"type":"enemy","pos":[x,z],"dir":0} خصم

prefabs — أجسام مخصّصة تُعرَّف بالنص (داخل الخريطة، أو في ملف مستقل {"prefabs":{...}} يُسحب إلى المحرّر فيُضاف إلى المكتبة)
"my_id": {"name":"اسم عربي","group":"road","hit":"solid","parts":[{"shape":"box","size":[1,1,1],"pos":[0,0,0],"color":"#888888"}]}
- أشكال الأجزاء: box (size) · cyl (radius أو [أعلى,أسفل]، height، sides) · cone · sphere (radius، squash) · ball · dome · torus (radius، tube) · wedge (size) · roof (size) · panel (size [عرض,ارتفاع])
- pos: مركز قاعدة الجزء · rot: [x,y,z] بالدرجات (إمالة حول x ثم دوران حول y) · squash: [x,y,z] مطّ
- tint:true يأخذ لون النسخة · glow:true مضيء · ring:n تكرار دائري · mirror:"x"|"z"|"xz" · text:true على panel · solid:true هذا الجزء وحده يصدّ
- للجسم كله: group: ${Object.keys(GROUPS).join(' | ')} · hit: solid | push | none · hitRadius · surface: wedge | flat · tint (اللون الافتراضي) · text

models — المجسّمات المستوردة (GLB)
"الاسم": {"file":"car.glb","longest":4.8,"bytes":123456,"data":"<GLB بترميز base64>"}
- longest: طول أطول ضلع بالمتر عند scale=1. تُوضع قاعدة المجسّم على y=0 ومركزه على المحور.
- لإرسال خريطة إلى Claude استعمل «نص الخريطة فقط» من زر التصدير (بلا data)؛ وعند فتحها في المحرّر يُؤخذ المجسّم من «مجسّماتي» بالاسم نفسه.

تعليمات لـ Claude
- عند التعديل أعد الملف كاملاً بالصيغة نفسها، وأبقِ قسم models كما وصلك، ولا تحذف مفاتيح لا تعرفها.
- دوّر الإحداثيات إلى نصف متر، وأبقِ كل شيء داخل حدود world.size.
- مقاسات مفيدة: السيارة 4.8×1.9 م · طريق الأسفلت 10–14 م · الطابق 3.2 م · لوحة الإجابة 4.2×1.7 م ومركزها على ارتفاع 2.5 م · اللاعب طوله 1.75 م ويصعد درجة 0.5 م ويقفز 1.2 م · ساتر منخفض 1 م وساتر كامل 2 م.
- بعد الكتابة يفتح المستخدم الملف في المحرّر من «خرائطي» ← «فتح ملف من الجهاز» ليراه ويجرّبه.
`;
}
