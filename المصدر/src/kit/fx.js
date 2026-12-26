// أثر الأرض الرخوة (الرمل): حين تسير عليها السيارة يندفع الرمل من خلف عجلاتها كذيل الديك،
// وتتطاير حبيباته، وتتمدد وراءها سحابة غبار ثم تتلاشى، وتبقى آثار الإطارات على الأرض.
// الغبار نفثات حقيقية مقصوصة من صور غبار الصحراء (assets/fx/dust.webp)، ولونه لون رمل الخريطة وإضاءة المشهد.
// آثار الإطارات في الرمل مجرى غائر بلون الرمل، وعلى الإسفلت أثر مطاط أسود عند التفحيط فقط.
// يستعمله المحرّر في «جرّب الخريطة»، واللعبتان حين تُربطان بالخرائط.
import * as THREE from 'three';
import { hyp, hyp3 } from './util.js';
import { GROUNDS } from './format.js';
import { invTone, DECAL_UNITS, INV_GLSL } from './materials.js';
import { FX_DUST, FX_SPLASH, FX_SPLASH_AR } from './fx.gen.js';
import { foamTexture } from './water.js';

const MAXP = 3600;                                       // أقصى عدد للجسيمات الحيّة
const COVER = 22;                                        // ميزانية مساحة نفثات السحابة على الشاشة (بعدد مرات تغطية الشاشة)
const DUST_CAP = 240;                                    // أقصى عدد لنفثات السحابة الحيّة (هي الأكبر مساحةً على الشاشة)
const MAXT = 3600;                                       // أقصى عدد لقطع آثار الإطارات
const CS = THREE.ShaderChunk.colorspace_fragment ? 'colorspace_fragment' : 'encodings_fragment';
const WATER_C = [0.56, 0.62, 0.66];                     // لون قطرات الماء (تُضاء كما تُضاء الأرض فتظهر بيضاء مزرقّة)
const WHITE = [1, 1, 1];

// الأنواع: 0 حبيبات تُقذف وتسقط · 1 رذاذ تراب كثيف منخفض خلف العجلة · 2 سحابة غبار تتمدد وتتقلّب ثم تتلاشى
// الرذاذ والسحابة «فيلم» نفثة حجمية مخبوزة (الأطلس uAtlas: 8×8 خانات = تسلسلان × 32 إطاراً، انظر assets/fx):
// كل إطار فيه الشفافية (A) وإضاءة النفثة لو جاء الضوء من اليمين (R) ومن الأعلى (G) ومن اليسار (B)، محسوبةً باختراق الضوء لكثافتها فعلاً.
// هنا يُمزج الإطاران المتتاليان بحسب عمر النفثة (فتتقلّب وتتبدد بنعومة)، وتُمزج الإضاءات بحسب موضع الشمس أمام الكاميرا، واللون لون تراب الأرض.
// iMisc = (نصف القطر بالمتر، الدوران، النوع، العمر من 0 إلى 1) · iSeed = رقم عشوائي ثابت للنفثة (يختار التسلسل والقلب والميل)
const P_VERT = `
attribute vec3 iPos; attribute vec4 iCol; attribute vec4 iMisc; attribute vec4 iVel; attribute float iSeed;
uniform float uShutter; uniform float uPx; uniform vec3 uFocusV; uniform vec3 uCamVel;
varying vec2 vUv; varying vec4 vCol; varying vec4 vK; varying float vH; varying vec3 vWin; varying vec3 vAt;
void main(){
  vUv = position.xy; vCol = iCol; vK = vec4(iMisc.z, iMisc.y, iMisc.x, iMisc.w);
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  float size = iMisc.x, dist = max(-mv.z, 0.05);
  vec2 off; vAt = vec3(floor(iSeed * 2.0), fract(iSeed * 7.31) < 0.5 ? 1.0 : -1.0, fract(iSeed * 13.7));
  if (iMisc.z > 2.5) {                                   // رذاذ ماء مصوَّر: صورة قائمة قاعدتها على سطح الماء، عرضها بنسبة أبعاد مقطعها (iMisc.y)
    vAt.x = floor(iSeed * 8.0);
    off = vec2(position.x * iMisc.y, position.y + 1.0) * size;
    vCol.a *= smoothstep(0.9, 2.4, dist / size);
  } else if (iMisc.z < 1.5) {                            // الحبيبات والرذاذ تستطيل مع سرعتها أمام الكاميرا كما تلتقطها العين
    if (iMisc.z < 0.5) {                                 // الحبيبة البعيدة لا تصغر عن بكسل (حتى لا تومض) بل تبهت
      float k = max(1.0, 1.15 * dist / (size * uPx)); size *= k; vCol.a /= k;
    }
    vec3 vv = (viewMatrix * vec4(iVel.xyz - uCamVel, 0.0)).xyz; float sp = length(vv.xy);
    vec2 d = sp > 1e-4 ? vv.xy / sp : vec2(1.0, 0.0);
    float cap = iMisc.z < 0.5 ? 5.0 : 0.6, ex = min(sp * uShutter, size * cap), len = size + ex;
    off = d * position.x * len + vec2(-d.y, d.x) * position.y * size;
    vCol.a *= smoothstep(0.8, 3.6, dist) * (iMisc.z < 0.5 ? size / (size + ex * 0.5) : 1.0);
  } else {                                               // نفثة الغبار قائمة (ضوؤها محسوب للأعلى واليمين واليسار)، تميل قليلاً وتتمايل ببطء، ولكلٍّ نسبة عرض إلى ارتفاع
    float an = (fract(iSeed * 3.71) - 0.5) * 0.7 + sin(iMisc.y) * 0.12, c = cos(an), s = sin(an);
    off = mat2(c, -s, s, c) * (position.xy * vec2(mix(0.9, 1.3, fract(iSeed * 5.3)), mix(0.82, 1.12, fract(iSeed * 9.1)))) * size;
    vCol.a *= smoothstep(1.5, 3.2, dist / size);       // النفثة التي صارت الكاميرا داخلها أو لصقها تشفّ ثم لا تُرسم (لا تحجب الرؤية ولا تُثقل البطاقة)
  }
  vH = iPos.y - iVel.w + off.y;
  // موضع هذا الرأس منسوباً إلى السيارة على الشاشة (بالمتر عند عمقها)، ليخفّ قليلاً في المقطع ما يغطيها من جهة الكاميرا
  bool cover = uFocusV.z < -0.5 && dist < 0.8 - uFocusV.z && iMisc.z > 0.5;
  vWin = vec3(cover ? ((mv.xy + off) * (-uFocusV.z / dist) - uFocusV.xy) / vec2(2.9, 1.5) : vec2(9.0), 0.0);
  mv.xy += off;
  gl_Position = vCol.a < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;     // ما شفّ تماماً لا يُرسم أصلاً (يوفّر على البطاقة)
}`;
const P_FRAG = `
uniform vec3 uLight; uniform vec3 uSunL; uniform vec3 uAmbL; uniform vec3 uSunV; uniform sampler2D uNoise; uniform sampler2D uAtlas; uniform float uAtlasOn; uniform float uSee;
uniform sampler2D uSpray; uniform float uSprayOn; uniform float uExpo; uniform float uDay;
${INV_GLSL}
vec3 kLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
varying vec2 vUv; varying vec4 vCol; varying vec4 vK; varying float vH; varying vec3 vWin; varying vec3 vAt;
void main(){
  float a; vec3 col;
  if (vK.x < 0.5) { float r = length(vUv); if (r >= 1.0) discard; a = smoothstep(1.0, 0.45, r); col = vCol.rgb * uLight; }
  else if (vK.x > 2.5) {                                        // رذاذ الماء من الصورتين بلونه الحقيقي (معكوس منحنى الألوان) مضروباً في ضوء المشهد نسبةً إلى النهار
    vec2 q = vUv * 0.5 + 0.5; q.x = vAt.y > 0.0 ? q.x : 1.0 - q.x; q.y = 1.0 - q.y; q = clamp(q, 0.004, 0.996);
    vec4 m = texture2D(uSpray, (vec2(mod(vAt.x, 4.0), floor(vAt.x / 4.0)) + q) * vec2(0.25, 0.5));
    float thr = smoothstep(0.4, 1.0, vK.w) * 0.7;               // في آخر عمره يتفكك: يذهب الرذاذ الرقيق أولاً وتبقى القطرات الكثيفة ثم تتلاشى
    a = smoothstep(thr, thr + 0.22, m.a) * m.a * uSprayOn;
    col = kInvTone(kLin(min(m.rgb, vec3(0.97)))) * 0.6 / uExpo * uDay;
  }
  else {
    vec2 q = vUv * 0.5 + 0.5; q.x = vAt.y > 0.0 ? q.x : 1.0 - q.x; q.y = 1.0 - q.y; q = clamp(q, 0.006, 0.994);
    // الرذاذ يعرض أول الفيلم (النفثة كثيفة)، والسحابة تعرضه كله حتى تتبدد
    float fi = clamp((vK.x < 1.5 ? vK.w * 0.45 : vK.w) * 31.0, 0.0, 30.999), f0 = floor(fi), f1 = f0 + 1.0, row = vAt.x * 4.0;
    vec4 m = mix(texture2D(uAtlas, (vec2(mod(f0, 8.0), floor(f0 / 8.0) + row) + q) * 0.125), texture2D(uAtlas, (vec2(mod(f1, 8.0), floor(f1 / 8.0) + row) + q) * 0.125), fi - f0);
    float lr = vAt.y > 0.0 ? m.r : m.b, ll = vAt.y > 0.0 ? m.b : m.r, lt = m.g, av = (lr + ll + lt) / 3.0;
    // الشمس أمام الكاميرا: يمين · يسار · أعلى · خلف الكاميرا (تضيء الوجه كله) · خلف السحابة (تضيء حوافها الرقيقة) · تحت الأفق
    vec3 s = uSunV; float wr = max(s.x, 0.0), wl = max(-s.x, 0.0), wt = max(s.y, 0.0), wf = max(s.z, 0.0), wb = max(-s.z, 0.0), wd = max(-s.y, 0.0);
    float L = wr * wr * lr + wl * wl * ll + wt * wt * lt + wf * wf * (0.62 + 0.38 * av) + wb * wb * mix(1.0, 0.5, m.a * m.a) + wd * wd * 0.45;
    float g = texture2D(uNoise, vUv * vK.z * 0.6 + vec2(vAt.z * 9.0, vK.y)).g;                 // حُبيبات ناعمة تكسر نعومة النفثة حين تكبر
    vec3 dc = mix(vCol.rgb, vec3(dot(vCol.rgb, vec3(0.3, 0.55, 0.15))), 0.14) * 1.12;          // الغبار المعلّق أفتح وأبهت قليلاً من تراب الأرض (كما في الواقع)
    col = dc * (uSunL * mix(0.45, 1.0, L) + uAmbL * (0.8 + 0.2 * lt)) * (0.97 + 0.1 * g);
    a = m.a * (0.86 + 0.28 * g) * smoothstep(-0.1, 0.35, vH) * uAtlasOn;
    if (vK.x < 1.5) col *= mix(0.86, 1.0, smoothstep(0.0, 0.7, vK.w));                          // التراب المقذوف لتوّه أغمق قليلاً (أكثف)
  }
  a = min(1.0, a * vCol.a) * mix(uSee, 1.0, smoothstep(0.6, 1.2, length(vWin.xy))); if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <${CS}>
}`;
// آثار الإطارات. aSer = (الرقم التسلسلي، القوة، النوع: 0 أخدود في الرمل · 1 أثر مطاط أسود على الإسفلت · 2 بقعة تراب منثور على سطح صلب · 3 زبد الماء)
// aAc = اتجاه العرض في الأرض مضروباً في عرض الأثر بالمتر (للأخدود والمطاط) · aCol = لون الرمل الذي حُفر فيه الأخدود
// تُرسم بخامة الأرض نفسها (لامبرت): تأخذ ضوء الشمس والسماء وظلال الجسور والمباني وضباب المسافة كالأرض تماماً،
// وانخفاض الأخدود وحافتاه يُضاءان بالشمس الحقيقية من خلال ميل السطح (لا لون مرسوم)
const T_VDECL = `
attribute vec2 aUv; attribute vec3 aSer; attribute vec2 aAc; attribute vec3 aCol;
uniform float uHead; uniform float uMax; uniform float uTime;
varying vec2 vTUv; varying float vFade; varying float vKind; varying vec2 vAc; varying vec3 vCol; varying float vRoll; varying vec3 vWN;`;
const T_VMAIN = `
  vTUv = aUv; vKind = aSer.z; vAc = aAc; vCol = aCol; vRoll = aSer.y; vWN = normal;      // في الأخدود: aSer.y = مقدار الدحرجة (1 سير · 0 انزلاق جانبي)
  vFade = (aSer.z > 2.5 ? 1.0 - smoothstep(1.5, 7.0, uTime - aSer.y) : aSer.z > 0.5 && aSer.z < 1.5 ? aSer.y : 1.0) * (1.0 - smoothstep(uMax * 0.8, uMax * 0.97, uHead - aSer.x));`;
const T_FDECL = `
uniform sampler2D uNoise; uniform sampler2D uFoam; uniform vec3 uSun;
varying vec2 vTUv; varying float vFade; varying float vKind; varying vec2 vAc; varying vec3 vCol; varying float vRoll; varying vec3 vWN;
// ارتفاع سطح الأخدود بالمتر: u من 0 إلى 1 عبر الأثر (عرضه W)، v بالمتر على طوله. مجرى بعرض الإطار عمقه 2–5 سم (أعمق مع الانزلاق ودوران العجلات)
// جداره متكسّر غير مستقيم، وعلى جانبيه رمل مزاح كتلٌ غير منتظمة، وفي قاعه طبعة النقشة ليّنةً متقطّعة (الرمل الجاف ينهار فيها)
float tWob(float u, float v) {                                  // تعرّج الجدار والحافة: لكل جانب تعرّجه
  float sd = step(0.5, u);
  return 0.055 * (texture2D(uNoise, vec2(0.13 + 0.41 * sd, v * 0.06)).g - 0.5) + 0.03 * (texture2D(uNoise, vec2(0.67 + 0.29 * sd, v * 0.26)).g - 0.5);
}
float tH(float u, float v, float lugA) {
  float x = abs(u - 0.5), xe = x + tWob(u, v);
  float n1 = texture2D(uNoise, vec2(u * 0.3, v * 0.23)).g - 0.5;
  float depth = 0.04 * (1.0 + 0.45 * n1) * (1.0 + 0.6 * (1.0 - vRoll));
  float rut = -depth * smoothstep(0.35, 0.19, xe);
  float n2 = texture2D(uNoise, vec2(u * 0.21 + 0.3, v * 0.2)).g, n3 = texture2D(uNoise, vec2(u * 0.7 + 0.5, v * 0.55)).g;
  float berm = (0.003 + 0.02 * n2 * n2 + 0.006 * n3) * exp(-pow((xe - 0.39 - 0.03 * (n3 - 0.5)) / 0.075, 2.0));
  float ch = fract(v * 12.0 + x * 3.0), lug = smoothstep(0.02, 0.38, ch) * smoothstep(0.92, 0.58, ch);   // نقشة على شكل «V» بخطوة 8 سم
  float patchy = (0.35 + 0.65 * smoothstep(0.3, 0.72, texture2D(uNoise, vec2(v * 0.11, u * 0.2 + 0.7)).b)) * (0.75 + 0.6 * (texture2D(uNoise, vec2(u * 0.5 + 0.1, v * 0.4)).g - 0.5));
  float tread = (lug - 0.5) * 0.015 * lugA * clamp(patchy, 0.0, 1.0) * smoothstep(0.28, 0.15, xe);
  float grain = (texture2D(uNoise, vec2(u * 1.5, v * 0.9)).g - 0.5) * 0.007 * lugA;
  return rut + berm + tread + grain;
}`;
const T_FCOLOR = `
  vec3 tCol = vec3(0.0); float tA = 0.0; vec2 tSl = vec2(0.0);
  { float u = vTUv.x, v = vTUv.y;
  if (vKind > 2.5) {                                            // زبد الماء الهائج خلف العجلات: شبكة خيوط بيضاء متشابكة، تتخرّق وترقّ حتى تتلاشى
    vec2 q = vTUv * 2.0 - 1.0; float r = length(q), age = clamp(1.0 - vFade, 0.0, 1.0);
    vec2 fu = vTUv * 0.55 + vec2(vRoll * 0.37, vRoll * 0.71);
    vec4 ft = texture2D(uFoam, fu); float w = mix(0.2, 0.05, age), n = texture2D(uNoise, vTUv * 0.6 + vRoll).g;
    float lace = max(smoothstep(w, w * 0.3, ft.r), 0.7 * smoothstep(w * 0.75, w * 0.22, ft.g)) + smoothstep(0.5, 0.9, ft.a) * 0.5 * (1.0 - age);
    float core = smoothstep(0.75, 0.1, r + n * 0.25) * (1.0 - age) * 0.55;
    tA = clamp(max(lace, core), 0.0, 1.0) * smoothstep(1.0, 0.55, r + (n - 0.5) * 0.3) * vAc.x * min(1.0, vFade * 1.6);
    tCol = vec3(0.86, 0.9, 0.92) * (0.88 + 0.2 * n);
  } else if (vKind > 1.5) {                                     // بقعة تراب نثرته العجلات على الإسفلت المجاور
    vec2 q = vTUv * 2.0 - 1.0; float r = length(q);
    float n = texture2D(uNoise, vTUv * 0.5 + vec2(vRoll * 7.0, vRoll * 3.0)).g, n2 = texture2D(uNoise, vTUv * 2.3 + vRoll * 11.0).r;
    tA = smoothstep(1.0, 0.15, r) * (0.3 + 0.7 * smoothstep(0.3, 0.7, n * 0.6 + n2 * 0.4 + (1.0 - r) * 0.25)) * vAc.x * vFade;
    tCol = vCol * (0.9 + 0.2 * n2);
  } else if (vKind > 0.5) {                                     // إسفلت: أثر مطاط أسود
    float e = smoothstep(0.0, 0.22, u) * smoothstep(1.0, 0.78, u);
    float tread = smoothstep(0.3, 0.7, 0.5 + 0.5 * sin((v * 5.5 + abs(u - 0.5) * 1.5) * 6.2832));
    tA = e * (0.32 + 0.1 * tread + 0.12 * texture2D(uNoise, vec2(u * 0.3, v * 0.45)).g) * vFade;
    tCol = vec3(0.03, 0.03, 0.032);
  } else {                                                      // أخدود في الرمل أو التراب
    float W = max(length(vAc), 0.05), pv = max(fwidth(v), 1e-4), pa = max(fwidth(u) * W, 1e-4), pix = max(pv, pa);
    float lugA = vRoll * (1.0 - smoothstep(0.012, 0.03, pix));  // النقشة تُرى عن قرب وفي السير فقط (لا في الانزلاق، ولا ترتجف من بعيد)
    float relief = 1.0 - smoothstep(0.03, 0.09, pa);             // من بعيد يصير الجدار أدقّ من نقطة الشاشة: يُترك الميل ويبقى اللون وحده، فلا تلمع خطوط
    float du = 0.02, dv = 0.015;
    tSl = relief * vec2((tH(u + du, v, lugA) - tH(u - du, v, lugA)) / (2.0 * du * W), (tH(u, v + dv, lugA) - tH(u, v - dv, lugA)) / (2.0 * dv));
    float x = abs(u - 0.5), xe = x + tWob(u, v), aw = max(0.025, 1.2 * fwidth(u));
    float inside = smoothstep(0.31 + aw * 0.5, 0.22 - aw * 0.5, xe);
    float g = texture2D(uNoise, vec2(u * 0.8, v * 0.5)).g, g2 = texture2D(uNoise, vec2(u * 0.25 + 0.4, v * 0.13)).g;
    // ظل الجدار الذي من جهة الشمس على قاع المجرى: يطول كلما انخفضت الشمس
    vec2 dA = vAc / W; float la = dot(uSun.xz, dA), ly = max(uSun.y, 0.22);
    float p = (u - 0.5) * sign(la) + tWob(u, v), len = min(0.35, abs(la) / ly * 0.075);
    float shd = smoothstep(0.26 - len - 0.03, 0.26 - len + 0.03, p) * smoothstep(0.34, 0.27, p) * smoothstep(0.0, 0.05, len);
    float ao = 1.0 - 0.13 * exp(-pow((xe - 0.235) / 0.06, 2.0)) * inside;                       // قاع المجرى عند أقدام الجدارين يرى سماءً أقل
    float far = 1.0 - relief;                                                                   // من بعيد: أثر الجدارين معدّلاً في اللون
    tCol = vCol * mix(1.03, 0.9 - 0.04 * far, inside) * (0.95 + 0.07 * g + 0.04 * g2) * ao * (1.0 - 0.3 * shd * relief - 0.08 * shd * far);
    float edge = 0.5 - 0.06 * (texture2D(uNoise, vec2(u * 0.6 + 0.2, v * 0.3)).g - 0.5);        // حافة الرمل المزاح متكسّرة
    tA = smoothstep(edge, edge - max(0.08, aw), xe) * mix(0.5, 0.93, inside) * vFade;
  } }
  diffuseColor.rgb = tCol; diffuseColor.a = tA;`;
const T_FNORMAL = `
  { vec3 N = normalize(vWN); float W = max(length(vAc), 0.05);
    vec3 A = vec3(vAc.x, 0.0, vAc.y) / W; A = normalize(A - N * dot(A, N)); vec3 B = cross(N, A);
    vec3 nw = vKind < 0.5 ? normalize(N - A * tSl.x - B * tSl.y) : N;      // ميل سطح الأخدود يغيّر إضاءته بالشمس الحقيقية
    normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz); }`;
const LIVE = 8;                                             // قطع «حيّة» تمدّ كل أثر حتى موضع العجلة الآن (فلا فجوة بين العجلة وأثرها)

const U = (a, b) => a + (b - a) * Math.random();
const F = (n) => new Float32Array(n);

/** ضجيج متكرر بلا حواف: R كتل كبيرة (للسحاب) · G حبيبات دقيقة (للرذاذ) · B كتل متوسطة */
function noiseTexture() {
  const N = 64, d = new Uint8Array(N * N * 4);
  const lat = (P) => { const a = F(P * P); for (let i = 0; i < a.length; i++) a[i] = Math.random(); return a; };
  const val = (a, P, u, v) => {
    const iu = Math.floor(u), iv = Math.floor(v), x0 = ((iu % P) + P) % P, y0 = ((iv % P) + P) % P, x1 = (x0 + 1) % P, y1 = (y0 + 1) % P;
    let fx = u - iu, fy = v - iv; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    return (a[y0 * P + x0] * (1 - fx) + a[y0 * P + x1] * fx) * (1 - fy) + (a[y1 * P + x0] * (1 - fx) + a[y1 * P + x1] * fx) * fy;
  };
  const a4 = lat(4), a8 = lat(8), a16 = lat(16), a32 = lat(32), b8 = lat(8);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N, k = (j * N + i) * 4;
    d[k] = 255 * (0.62 * val(a4, 4, u * 4, v * 4) + 0.38 * val(a8, 8, u * 8, v * 8));
    d[k + 1] = 255 * (0.55 * val(a16, 16, u * 16, v * 16) + 0.45 * val(a32, 32, u * 32, v * 32));
    d[k + 2] = 255 * val(b8, 8, u * 8, v * 8); d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

/** أطلس «فيلم» نفثة الغبار الحجمية. بياناته خطّية (إضاءات وشفافية) لا ألوان، فلا يُحوَّل لونياً. */
function dustAtlas(on) {
  const t = new THREE.Texture();
  t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  if (typeof Image !== 'undefined') { const img = new Image(); img.onload = () => { t.image = img; t.needsUpdate = true; on(); }; img.src = FX_DUST; }
  return t;
}

/** أطلس رذاذ الماء المصوَّر (8 مقاطع 4×2): ألوانه sRGB كما في الصورتين، تُحوَّل في المظلّل */
function sprayAtlas(on) {
  const t = new THREE.Texture();
  t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.premultiplyAlpha = false;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  if (typeof Image !== 'undefined') { const img = new Image(); img.onload = () => { t.image = img; t.needsUpdate = true; on(); }; img.src = FX_SPLASH; }
  return t;
}
// مقاطع الأطلس: مراوح وستائر رذاذ قائمة · ماء أبيض منخفض عريض · قطرات متطايرة
const SPRAY_TALL = [0, 1, 4, 7], SPRAY_LOW = [5, 6, 2], SPRAY_DROPS = [3];
const pick = (a) => a[(Math.random() * a.length) | 0];

export class GroundFx {
  /**
   * scene: المشهد · opts.lightScale: 1/π للإضاءة الفيزيائية (الافتراضي في three الحديثة) أو 1 للقديمة
   * opts.quality: دالة تعيد معامل الكثافة (1 كامل، أقل للأجهزة الضعيفة). وفوق ذلك يخفّف الأثر نفسه تلقائياً إن بطؤ الرسم.
   * opts.aces: اجعله false إن كان الرسّام لا يستعمل منحنى ACES (فلا يُطبَّق معكوسه على لون الرمل المتطاير)
   * opts.heightAt(x, z, y): ارتفاع الأرض عند النقطة قرب الارتفاع y (للتلال والمنحدرات؛ بدونه تُعدّ الأرض مستوية عند ارتفاع العجلة)
   */
  constructor(scene, opts = {}) {
    this.scene = scene; this.opts = opts; this.n = 0; this.nd = 0; this.auto = 1; this._ft = 0.016; this._tp = 0;
    this.lightScale = opts.lightScale === undefined ? 1 / Math.PI : opts.lightScale;
    this.noise = noiseTexture();
    this.atlas = dustAtlas(() => { if (this.pMat) this.pMat.uniforms.uAtlasOn.value = 1; });
    this.spray = sprayAtlas(() => { if (this.pMat) this.pMat.uniforms.uSprayOn.value = 1; }); this.clock = 0;
    // بيانات الجسيمات
    this.x = F(MAXP); this.y = F(MAXP); this.z = F(MAXP); this.vx = F(MAXP); this.vy = F(MAXP); this.vz = F(MAXP);
    this.age = F(MAXP); this.life = F(MAXP); this.s0 = F(MAXP); this.s1 = F(MAXP); this.rot = F(MAXP); this.vr = F(MAXP);
    this.kind = new Uint8Array(MAXP); this.cr = F(MAXP); this.cg = F(MAXP); this.cb = F(MAXP); this.a0 = F(MAXP);
    this.drag = F(MAXP); this.grav = F(MAXP); this.gy = F(MAXP); this.seed = F(MAXP);
    this._ord = new Uint16Array(MAXP); this._bk = new Uint16Array(MAXP); this._dp = F(MAXP); this._over = 0; this.cover = 0; this._cnt = new Uint16Array(257);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const ia = (name, size) => { const a = new THREE.InstancedBufferAttribute(F(MAXP * size), size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.aPos = ia('iPos', 3); this.aCol = ia('iCol', 4); this.aMisc = ia('iMisc', 4); this.aVel = ia('iVel', 4); this.aSeed = ia('iSeed', 1);
    g.instanceCount = 0;
    this.pMat = new THREE.ShaderMaterial({ uniforms: { uLight: { value: new THREE.Vector3(1, 1, 1) }, uSunV: { value: new THREE.Vector3(0, 1, 0) }, uSunL: { value: new THREE.Vector3(1, 1, 1) }, uAmbL: { value: new THREE.Vector3(0.4, 0.4, 0.4) }, uSee: { value: 0.5 }, uCamVel: { value: new THREE.Vector3() }, uFocusV: { value: new THREE.Vector3() }, uShutter: { value: 0.011 }, uPx: { value: 700 }, uNoise: { value: this.noise }, uAtlas: { value: this.atlas }, uAtlasOn: { value: this.atlas.image ? 1 : 0 }, uSpray: { value: this.spray }, uSprayOn: { value: this.spray.image ? 1 : 0 }, uExpo: { value: 1 }, uDay: { value: 1 } }, vertexShader: P_VERT, fragmentShader: P_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.points = new THREE.Mesh(g, this.pMat); this.points.frustumCulled = false; this.points.renderOrder = 6; this.points.name = 'ground-fx';
    scene.add(this.points);
    // آثار الإطارات
    const tg = new THREE.BufferGeometry();
    const NQ = MAXT + LIVE;                              // القطع الدائمة، ثم قطعة حيّة لكل عجلة
    this.tPos = new THREE.BufferAttribute(F(NQ * 12), 3); this.tUv = new THREE.BufferAttribute(F(NQ * 8), 2); this.tSer = new THREE.BufferAttribute(F(NQ * 12), 3); this.tAc = new THREE.BufferAttribute(F(NQ * 8), 2); this.tCol = new THREE.BufferAttribute(F(NQ * 12), 3);
    this.tNor = new THREE.BufferAttribute(F(NQ * 12), 3);
    for (const a of [this.tPos, this.tUv, this.tSer, this.tAc, this.tCol, this.tNor]) a.setUsage(THREE.DynamicDrawUsage);
    this.tSer.array.fill(-1e9);                          // (الرقم التسلسلي، القوة) لكل رأس
    tg.setAttribute('position', this.tPos); tg.setAttribute('normal', this.tNor); tg.setAttribute('aUv', this.tUv); tg.setAttribute('aSer', this.tSer); tg.setAttribute('aAc', this.tAc); tg.setAttribute('aCol', this.tCol);
    const idx = new Uint16Array(NQ * 6); for (let i = 0; i < NQ; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    tg.setIndex(new THREE.BufferAttribute(idx, 1));
    // خامة الأرض نفسها (لامبرت): ضوء الشمس والسماء وظلال الجسور والمباني وضباب المسافة، وشكل الأثر يُحسب في الشيدر
    this.tU = { uHead: { value: 0 }, uMax: { value: MAXT }, uTime: { value: 0 }, uNoise: { value: this.noise }, uFoam: { value: foamTexture() }, uSun: { value: new THREE.Vector3(0.4, 0.8, 0.45) } };
    this.tMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3.5, polygonOffsetUnits: DECAL_UNITS });   // فوق كل طبقة (أقصى ميلها 3.19)
    this.tMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.tU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + T_VDECL).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + T_VMAIN);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + T_FDECL).replace('#include <map_fragment>', T_FCOLOR).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + T_FNORMAL);
    };
    this.tMat.customProgramCacheKey = () => 'tyre-tracks-lit-2';
    // الخامة في مصفوفة لتُرسم القطع على مجموعتين: الأقدم ثم الأحدث، فيعلو الأثر الجديد القديم عند التقاطع
    this.tracks = new THREE.Mesh(tg, [this.tMat]); this.tracks.frustumCulled = false; this.tracks.renderOrder = 3; this.tracks.name = 'tyre-tracks'; this.tracks.receiveShadow = true;
    scene.add(this.tracks);
    this.head = 0; this.last = []; this.acc = []; this._cols = {}; this.wind = [0.35, 0.12]; this._cx = 0; this._cz = 0;
    this.sunDir = new THREE.Vector3(0.4, 0.8, 0.45).normalize(); this._cam = null;
  }

  /** يأخذ إضاءة المشهد (الشمس والسماء) ليكون لون الرمل المتطاير كلون الأرض المضاءة */
  setLight(env) {
    const sun = new THREE.Color(0, 0, 0), amb = new THREE.Color(0, 0, 0), t = new THREE.Color(), k = this.lightScale;
    if (env && env.sun) sun.copy(env.sun.color).multiplyScalar(env.sun.intensity);
    if (env && env.hemi) amb.add(t.copy(env.hemi.color).multiplyScalar(env.hemi.intensity));
    if (env && env.amb) amb.add(t.copy(env.amb.color).multiplyScalar(env.amb.intensity));
    if (!env) { sun.setRGB(2.4, 2.4, 2.4); amb.setRGB(1, 1, 1); }
    if (env && env.sunDir) this.sunDir.copy(env.sunDir).normalize();
    const up = Math.max(0, this.sunDir.y), U = this.pMat.uniforms;
    this.tU.uSun.value.copy(this.sunDir);
    U.uLight.value.set(sun.r * up + amb.r, sun.g * up + amb.g, sun.b * up + amb.b).multiplyScalar(k);     // ضوء الأرض المستوية (للحبيبات والآثار)
    // النفثة الحجمية: وجهها المقابل للشمس يأخذ ضوءها كاملاً (فهو أفتح من الأرض المائلة عنها)، وظلّها يبقى له ضوء السماء
    U.uSunL.value.set(sun.r, sun.g, sun.b).multiplyScalar(k * (0.55 + 0.45 * up)); U.uAmbL.value.set(amb.r, amb.g, amb.b).multiplyScalar(k);
    // رذاذ الماء المصوَّر بلون الصورة في ضوء النهار، ويخفت مع ضوء المشهد (الغروب والليل)
    const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, cur = sun.clone().multiplyScalar(up).add(amb);
    U.uDay.value = env ? Math.min(1.3, Math.max(0.05, lum(cur) / 2.8)) : 1; U.uExpo.value = (env && env.exposure) || 1;
  }

  /** هل هذا السطح رخو يتطاير (رمل)؟ */
  loose(key) { const G = GROUNDS[key]; return !!(G && G.loose); }
  // لون الرمل المتطاير = متوسط لون صورته × صبغة السطح (صبغة المعايرة، أو لون التلوين الخاص إن لُوّنت المساحة) كما تُرسم الأرض نفسها
  _color(key, hex) {
    const id = hex ? key + hex : key; let c = this._cols[id];
    if (!c) {
      const G = GROUNDS[key] || {}, k = new THREE.Color(G.dot || G.color || '#c0a486'), t = new THREE.Color(hex || (G.dot ? G.color || '#ffffff' : '#ffffff'));
      const b = G.exact && this.opts.aces !== false ? invTone([k.r, k.g, k.b]) : [k.r, k.g, k.b];   // الأرض المطابِقة تماماً تُرسم بمعكوس منحنى الألوان، فكذلك رملها المتطاير
      c = this._cols[id] = [b[0] * t.r * 1.1, b[1] * t.g * 1.1, b[2] * t.b * 1.1];
    }
    return c;
  }
  _q() { return (this.opts.quality ? this.opts.quality() : 1) * this.auto; }
  // u: كم مضى من زمن الإطار على خروج هذه الحبيبة (تُوزَّع الحبيبات على مسار العجلة داخل الإطار، فيبقى الرذاذ متصلاً ولو قلّ عدد الإطارات)
  _emit(kind, x, y, z, vx, vy, vz, life, s0, s1, c, shade, a0, drag, grav, gy, u = 0) {
    if (this.n >= MAXP) return;
    const i = this.n++;
    if (u) { x += (vx - this._cx) * u; y += vy * u; z += (vz - this._cz) * u; }
    this.kind[i] = kind; this.x[i] = x; this.y[i] = y; this.z[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = u; this.life[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.rot[i] = Math.random() * 6.283; this.vr[i] = U(-0.5, 0.5);
    this.seed[i] = Math.random(); this.cr[i] = c[0] * shade; this.cg[i] = c[1] * shade; this.cb[i] = c[2] * shade; this.a0[i] = a0; this.drag[i] = drag; this.grav[i] = grav; this.gy[i] = gy;
  }

  /**
   * عجلة تسير على سطح رخو. slot: رقم العجلة · (x,y,z): نقطة تماسّها بالأرض · (bx,bz): اتجاه قذف التراب (وحدة، عادةً عكس اتجاه السيارة)
   * power: كمية الغبار من 0 إلى 2 — يحسبها المنادي من السرعة: صفر في السير البطيء، وتزداد مع السرعة، وتبلغ أقصاها في التفحيط
   * (cvx,cvz): سرعة السيارة · dt: زمن الإطار · (ox,oz) اختياري: اتجاه خارج السيارة عند هذه العجلة · hex اختياري: لون التلوين الخاص للسطح
   * drift من 0 إلى 1: مقدار التفحيط؛ معه تكبر النفثات وتنتشر في كل الجهات وتسير مع السيارة حتى تغمرها
   */
  wheel(slot, key, x, y, z, bx, bz, power, cvx, cvz, dt, ox = 0, oz = 0, hex = null, drift = 0) {
    if (!this.loose(key) || power <= 0.02) return;
    const q = this._q(), p = Math.min(2, power), pp = Math.min(1.3, p), c = this._color(key, hex), v = Math.min(45, hyp(cvx, cvz));
    const A = this.acc[slot] || (this.acc[slot] = [0, 0, 0]), sx = bz, sz = -bx, slip = 1 - 0.5 * Math.min(1, v / 25);
    this._cx = cvx; this._cz = cvz;
    // 1) الحبيبات: دقيقة وسريعة، تُرى خطوطاً قصيرة
    A[0] += dt * (70 + 4 * v) * p * q;
    while (A[0] >= 1) {
      A[0]--; const clump = Math.random() < 0.25, f = U(0.15, 0.6), kb = U(2.5, 9) * (0.4 + 0.6 * pp) * slip, ku = U(1.2, 5) * (0.4 + 0.6 * pp) + v * U(0.01, 0.06), ks = U(-2.2, 2.2) * (1 + v * 0.02), j = U(-0.15, 0.15), ko = U(0, 3.2) * (0.4 + 0.6 * pp) + v * U(0, 0.06);
      this._emit(0, x + bx * 0.15 + sx * j, y + 0.05, z + bz * 0.15 + sz * j, bx * kb + sx * ks + ox * ko + cvx * f, ku, bz * kb + sz * ks + oz * ko + cvz * f, 1.4, clump ? U(0.022, 0.05) : U(0.01, 0.024), 0, c, clump ? U(0.4, 0.65) : U(0.65, 1.1), 0.95, clump ? 0.25 : 0.45, 14, y, Math.random() * dt);
    }
    // 2) رذاذ التراب: نفثات صغيرة كثيفة تندفع من تحت العجلة للخلف وللأعلى ثم تهبط
    A[1] += dt * (22 + 1.3 * v) * p * q;
    while (A[1] >= 1) {
      A[1]--; const f = U(0.2, 0.5), kb = U(1.2, 5) * (0.35 + 0.65 * pp) * slip, ku = U(1, 3.6) * (0.4 + 0.6 * pp) + v * U(0.01, 0.05), ks = U(-1.2, 1.2), j = U(-0.14, 0.14), ko = U(0.2, 2.2) * (0.4 + 0.6 * pp);
      this._emit(1, x + bx * 0.25 + sx * j, y + 0.14, z + bz * 0.25 + sz * j, bx * kb + sx * ks + ox * ko + cvx * f, ku, bz * kb + sz * ks + oz * ko + cvz * f, U(0.7, 1.3), U(0.24, 0.36), U(0.75, 1.25) * (0.75 + 0.35 * pp), c, U(0.92, 1.06), U(0.5, 0.85) * Math.min(1, 0.35 + 0.65 * pp), 1.5, 6, y, Math.random() * dt);
    }
    // 3) سحابة الغبار: تخرج صغيرة ثم تتمدد وترتفع وتبقى معلّقة حتى تتبدد. حجمها وكثافتها وعمرها مع الكمية، وفي التفحيط تنتشر في كل الجهات
    const rate = (2.2 + 0.75 * v) * Math.min(1.6, p) * (1 + 0.6 * drift) * q;
    A[2] += dt * rate * (1 - this._over);                          // الشاشة امتلأت غباراً: يتوقف خروج الجديد حتى يتبدد بعض القائم
    if (this.nd > DUST_CAP * q) A[2] = Math.min(A[2], 0.5);       // سقف لعدد النفثات الحيّة: السحابة القائمة تكفي حتى يتبدد بعضها
    while (A[2] >= 1) {
      A[2]--; const big = 0.5 + 0.95 * Math.pow(pp, 0.7) + 0.6 * drift, f = drift > 0.2 ? U(0.4, 0.5 + 0.4 * drift) : U(0.25, 0.5), an = Math.random() * 6.283, sp = drift * U(0.4, 3.4), ko = U(0, 2) * (0.3 + 0.7 * pp);
      this._emit(2, x + bx * 0.35 + sx * U(-0.3, 0.3), y + 0.25, z + bz * 0.35 + sz * U(-0.3, 0.3), bx * U(0.3, 1.8) * slip + sx * U(-0.8, 0.8) + ox * ko + Math.cos(an) * sp + cvx * f, (U(0.35, 1.5) + 0.9 * drift) * (0.4 + 0.6 * pp) + v * 0.02, bz * U(0.3, 1.8) * slip + sz * U(-0.8, 0.8) + oz * ko + Math.sin(an) * sp + cvz * f,
        U(2.6, 4.4) * (0.7 + 0.35 * pp + 0.3 * drift), U(0.5, 0.85) * (0.55 + 0.45 * big), U(1.25, 2.2) * big, c, U(0.94, 1.06), Math.min(0.97, (0.42 + 0.55 * pp + 0.2 * drift) * U(0.85, 1.1)), 2.0, -0.3, y, Math.random() * dt);
    }
  }

  /** صورة رذاذ (من الأطلس) قاعدتها عند (x,y,z): cell رقم المقطع، h0→h1 نصف ارتفاعها من البداية إلى النهاية، تتحرك بالسرعة المعطاة */
  _spray(cell, x, y, z, vx, vy, vz, life, h0, h1, a0, u = 0) {
    if (this.n >= MAXP) return;
    this._emit(3, x, y, z, vx, vy, vz, life, h0, h1, WHITE, 1, a0, 1.4, 4.5, y, u);
    const i = this.n - 1; this.seed[i] = (cell + 0.02 + Math.random() * 0.96) / 8; this.rot[i] = FX_SPLASH_AR[cell] || 1.5; this.vr[i] = 0;
  }

  /**
   * عجلة (أو قدم) تخوض في الماء: يطشّ الماء من حولها رذاذاً كما في الصور (مراوح وستائر قائمة وماء أبيض)، وقطراتٍ تتطاير وتسقط.
   * power من 0 إلى 2 (يتبع السرعة وعمق الماء) · (bx,bz): اتجاه القذف · (cvx,cvz): سرعة الجسم · (ox,oz) اختياري: اتجاه خارج السيارة عند هذه العجلة
   * small: للماشي (رذاذ صغير عند الساقين)
   */
  splash(slot, x, y, z, bx, bz, power, cvx, cvz, dt, ox = 0, oz = 0, small = false) {
    if (power <= 0.02) return;
    const q = this._q(), p = Math.min(2, power), pp = Math.min(1.3, p), v = Math.min(45, hyp(cvx, cvz)), c = WATER_C;
    const A = this.acc[slot] || (this.acc[slot] = [0, 0, 0]);
    this._cx = cvx; this._cz = cvz;
    // 1) هيجان الماء تحت العجلة: ماء أبيض مخضوض يحيط بها ويبقى قربها (لا قطرات بيضاء متطايرة)
    A[0] += dt * (small ? 3 : 12 + 0.8 * v) * Math.min(1.5, p) * q;
    while (A[0] >= 1) {
      A[0]--; const big = small ? U(0.2, 0.32) : (0.55 + 0.04 * v) * (0.6 + 0.45 * pp) * U(0.8, 1.2), ko = U(0.15, 0.7), kb = U(-0.3, 0.9), f = U(0.75, 0.95);   // خارج العجلة وخلفها، لا تحت هيكل السيارة
      this._spray(pick(SPRAY_LOW), x + ox * ko + bx * kb, y, z + oz * ko + bz * kb, bx * U(0.2, 1.2) + ox * U(0.4, 1.6) + cvx * f, 0, bz * U(0.2, 1.2) + oz * U(0.4, 1.6) + cvz * f, U(0.35, 0.6), big * 0.3, big * 0.58, U(0.82, 0.97) * Math.min(1, 0.55 + 0.45 * pp), Math.random() * dt);
    }
    // 2) الرذاذ المصوَّر: مراوح وستائر ماء تندفع من حول العجلة إلى الخارج والخلف، تعلو وتكثر مع السرعة
    A[1] += dt * (small ? 1.2 : 2.6 + 0.5 * v) * Math.min(1.5, p) * q;
    while (A[1] >= 1) {
      A[1]--; const big = small ? U(0.22, 0.4) : (0.35 + 0.085 * v) * (0.55 + 0.5 * pp) * U(0.8, 1.2), low = Math.random() < 0.3, f = U(0.35, 0.7), ko = U(0.6, 2.6) * (0.4 + 0.6 * pp);
      this._spray(low ? pick(SPRAY_LOW) : pick(SPRAY_TALL), x + ox * U(0.1, 0.5), y, z + oz * U(0.1, 0.5), bx * U(0.5, 2.5) + ox * ko + cvx * f, 0, bz * U(0.5, 2.5) + oz * ko + cvz * f, U(0.5, 0.85), big * (low ? 0.3 : 0.25), big * (low ? 0.6 : 1), U(0.8, 0.95) * Math.min(1, 0.45 + 0.55 * pp), Math.random() * dt);
    }
    // 3) الماء المرتدّ من تحت العجلة: ما تقذفه العجلة الدائرة يطير قوساً — إلى الخلف والأعلى (ذيل الماء خلف السيارة) وإلى خارجها —
    // ثم يسقط بثقله على السطح؛ يعلو ويبعد ويكثر مع السرعة، ولا يظهر في السير البطيء
    if (!small && v > 4) {
      A[3] = (A[3] || 0) + dt * (1.1 + 0.24 * v) * Math.min(1.5, p) * q;
      while (A[3] >= 1) {
        A[3]--; const up = U(2.4, 4.4) + 0.12 * v, back = U(0.1, 0.28) * v, side = U(0.4, 2.0) + 0.05 * v, big = (0.32 + 0.03 * v) * U(0.8, 1.25), f = U(0.55, 0.8), n0 = this.n;
        this._spray(pick(SPRAY_DROPS), x + ox * U(0, 0.3), y + 0.1, z + oz * U(0, 0.3), bx * back + ox * side + cvx * f, up, bz * back + oz * side + cvz * f, U(0.6, 1.0), big * 0.5, big, U(0.7, 0.95) * Math.min(1, 0.5 + 0.5 * pp), Math.random() * dt);
        if (this.n > n0) { this.grav[n0] = 9.8; this.drag[n0] = 0.45; }
      }
    }
    A[2] += dt * (v - 8) * 0.12 * Math.min(1.6, p) * q * (1 - this._over);   // ضباب رقيق فوق الرذاذ عند السرعة
    while (A[2] >= 1) {
      A[2]--; const f = U(0.4, 0.8), sx = bz, sz = -bx;
      this._emit(2, x + sx * U(-0.3, 0.3), y + 0.3, z + sz * U(-0.3, 0.3), bx * U(0.3, 1.5) + ox * U(0, 1.2) + cvx * f, U(0.3, 1.2), bz * U(0.3, 1.5) + oz * U(0, 1.2) + cvz * f, U(0.9, 1.6), U(0.4, 0.7), U(1.1, 2.0) * (0.6 + 0.4 * pp), c, U(0.98, 1.06), U(0.08, 0.15) * Math.min(1, 0.4 + 0.6 * pp), 1.8, 0.8, y, Math.random() * dt);
    }
  }

  /** دفعة رذاذ عند اقتحام الماء (strength من 0.3 إلى 2): تاج من مراوح الرذاذ يرتفع حول نقطة الاقتحام، وماء أبيض حولها، وقطرات كثيرة */
  splashBurst(x, y, z, strength = 1, cvx = 0, cvz = 0) {
    const q = this._q(), c = WATER_C, st = Math.min(2, strength), n = Math.round((3 + 2.5 * st) * Math.max(0.5, q)), a0 = Math.random() * 6.283;
    for (let k = 0; k < n; k++) {                                                   // تاج: مراوح قائمة حول الاقتحام، أعلاها في جهة الحركة
      const a = a0 + (k / n) * 6.283 + U(-0.3, 0.3), cx = Math.cos(a), cz = Math.sin(a), r = U(0.8, 2.0), h = U(0.9, 1.7) * (0.6 + 0.5 * st);
      this._spray(pick(SPRAY_TALL), x + cx * r, y, z + cz * r, cx * U(1, 3) * st + cvx * 0.5, 0, cz * U(1, 3) * st + cvz * 0.5, U(0.8, 1.3), h * 0.3, h, U(0.85, 1));
    }
    for (let k = 0; k < Math.round(5 * st); k++) {                                  // ماء أبيض منخفض ينتشر حولها
      const a = Math.random() * 6.283, h = U(0.5, 0.9) * (0.6 + 0.4 * st);
      this._spray(pick(SPRAY_LOW), x + Math.cos(a) * U(1, 2.5), y, z + Math.sin(a) * U(1, 2.5), Math.cos(a) * U(2, 4) + cvx * 0.4, 0, Math.sin(a) * U(2, 4) + cvz * 0.4, U(1.1, 1.6), h * 0.4, h, U(0.8, 0.95));
    }
    for (let i = 0; i < Math.round(4 * st * q); i++) { const a = Math.random() * 6.283; this._emit(2, x + Math.cos(a), y + 0.4, z + Math.sin(a), Math.cos(a) * 1.2 + cvx * 0.4, U(0.4, 1.2), Math.sin(a) * 1.2 + cvz * 0.4, U(1, 1.6), U(0.6, 0.9), U(1.6, 2.6), c, 1, U(0.1, 0.18), 1.8, 0.8, y); }
  }

  /** زبد أبيض على سطح الماء عند (x,y,z) بنصف قطر size، يتفكك ويتلاشى خلال ثوانٍ */
  foam(x, y, z, size = 1, strength = 0.7) {
    const i = this.head % MAXT, an = Math.random() * 6.283, ax = Math.cos(an) * size, az = Math.sin(an) * size, yy = y + 0.035, t = this.clock;
    this.tPos.array.set([x - ax + az, yy, z - az - ax, x + ax + az, yy, z + az - ax, x - ax - az, yy, z - az + ax, x + ax - az, yy, z + az + ax], i * 12);
    this.tUv.array.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8); this.tSer.array.set([this.head, t, 3, this.head, t, 3, this.head, t, 3, this.head, t, 3], i * 12);
    this.tAc.array.set([strength, 0, strength, 0, strength, 0, strength, 0], i * 8); this.tCol.array.fill(1, i * 12, i * 12 + 12); this._up(i);
    this.head++; this._tDirty = true;
  }

  /** دفعة واحدة (عند هبوط السيارة من قفزة على التراب مثلاً) */
  burst(key, x, y, z, strength = 1, hex = null) {
    if (!this.loose(key)) return;
    const c = this._color(key, hex), q = this._q(), n = Math.round(36 * strength * q);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, cx = Math.cos(a), cz = Math.sin(a), k = U(1.5, 5.5) * strength;
      this._emit(1, x + cx * 0.3, y + 0.12, z + cz * 0.3, cx * k, U(1.2, 3.6) * strength, cz * k, U(0.7, 1.2), U(0.24, 0.36), U(0.8, 1.3), c, U(0.92, 1.06), 0.75, 1.5, 6, y);
      if (i % 2 === 0) this._emit(2, x + cx * 0.5, y + 0.3, z + cz * 0.5, cx * k * 0.4, U(0.5, 1.4), cz * k * 0.4, U(2.4, 3.8), U(0.6, 0.9), U(1.6, 2.8) * (0.7 + 0.3 * strength), c, U(0.94, 1.06), U(0.55, 0.85), 2.0, -0.2, y);
      for (let g = 0; g < 3; g++) this._emit(0, x + cx * 0.3, y + 0.05, z + cz * 0.3, cx * k * U(0.8, 1.6), U(1.5, 5) * strength, cz * k * U(0.8, 1.6), 1.2, U(0.01, 0.03), 0, c, U(0.6, 1.1), 0.95, 0.4, 14, y);
    }
  }

  /**
   * أثر إطار على الأرض. on=false يقطع الأثر (العجلة غادرت السطح أو طارت).
   * (fxh,fzh): اتجاه العجلة (وحدة) ليتّسع الأثر حين تنزلق جانبياً
   * kind: 0 أخدود في الرمل (السير والتفحيط) · 1 أثر مطاط أسود (تفحيط على الإسفلت) · power: قوة الأثر الأسود 0..1
   * key و hex (للأخدود): نوع الرمل ولون تلوينه الخاص، ليُرسم الأخدود بلون الرمل نفسه
   */
  track(slot, on, x, y, z, fxh, fzh, kind = 0, power = 1, key = 'sand', hex = null) {
    let L = this.last[slot];
    if (!on) { this.last[slot] = null; this._noLive(slot); return; }
    if (L && L.kind !== kind) L = null;                     // تغيّر السطح: يبدأ أثر جديد
    if (!L) { this.last[slot] = { x, y, z, l: null, r: null, v: 0, kind }; this._noLive(slot); return; }
    const dx = x - L.x, dz = z - L.z, d = hyp(dx, dz);
    if (d > 6) { this.last[slot] = { x, y, z, l: null, r: null, v: 0, kind }; this._noLive(slot); return; }
    if (d < 0.02) return;
    const mx = dx / d, mz = dz / d, co = Math.abs(mx * fxh + mz * fzh), si = Math.sqrt(Math.max(0, 1 - co * co));
    const w = kind ? 0.25 * co + 0.6 * si : 0.42 * co + 0.8 * si;      // الأخدود: مجرى بعرض الإطار وعلى جانبيه حافتا الرمل المزاح (وفي الانزلاق الجانبي أعرض)
    // فوق التلال والمنحدرات: كل طرف من الأثر يأخذ ارتفاع الأرض تحته (opts.heightAt)، فيلتصق الأثر بالسفح ولا يغوص فيه ولا يطفو
    let px = mz * w / 2, pz = -mx * w / 2; const hA = this.opts.heightAt, up = 0.03, y0 = L.y === undefined ? y : L.y;
    // العرض يُقاس على السطح لا في مسقطه: على سفحٍ جانبيّ حادّ يتمدّد العرض الأفقي على طول السفح أضعافاً، فيُقصَّر حتى يبقى الأثر بعرض الإطار
    if (hA) { const dh = hA(x + px, z + pz, y) - hA(x - px, z - pz, y), sc = w / hyp(w, dh); px *= sc; pz *= sc; }
    const l1 = [x + px, (hA ? hA(x + px, z + pz, y) : y) + up, z + pz], r1 = [x - px, (hA ? hA(x - px, z - pz, y) : y) + up, z - pz];
    const l0 = L.l || [L.x + px, (hA ? hA(L.x + px, L.z + pz, y0) : y0) + up, L.z + pz], r0 = L.r || [L.x - px, (hA ? hA(L.x - px, L.z - pz, y0) : y0) + up, L.z - pz];
    const k = kind ? Math.min(1, Math.max(0.15, power)) * Math.min(1, Math.max(0.5, 0.25 / w)) : sm(0.55, 0.95, co), ax = -2 * px, az = -2 * pz;   // اتجاه العرض مضروباً في العرض
    const c = kind ? _black : this._color(key, hex);
    if (d < (L.step || 0.3)) { this._quad(MAXT + (slot % LIVE), l0, r0, l1, r1, L.v, L.v + d, this.head, k, kind, ax, az, c); this._tDirty = true; return; }   // القطعة الحيّة حتى العجلة
    const i = this.head % MAXT;
    this._quad(i, l0, r0, l1, r1, L.v, L.v + d, this.head, k, kind, ax, az, c);
    this.head++; this._tDirty = true; this._noLive(slot);
    const slope = Math.abs(y - y0) > 0.02 * d;                                               // على المنحدر: قطع أقصر لتتبع انحناء الأرض
    L.x = x; L.y = y; L.z = z; L.l = l1; L.r = r1; L.v = L.v + d; L.step = Math.min(slope ? 0.6 : 1.3, Math.max(0.3, d * 0.9));   // القطع تطول مع السرعة فلا تُستهلك سريعاً
  }
  /** يكتب قطعة أثر في الخانة i: الطرفان (l0,r0) ثم (l1,r1)، والطول من v0 إلى v1، وعمود السطح من رؤوسها */
  _quad(i, l0, r0, l1, r1, v0, v1, ser, k, kind, ax, az, c) {
    this.tPos.array.set(l0, i * 12); this.tPos.array.set(r0, i * 12 + 3); this.tPos.array.set(l1, i * 12 + 6); this.tPos.array.set(r1, i * 12 + 9);
    this.tUv.array.set([0, v0, 1, v0, 0, v1, 1, v1], i * 8);
    this.tSer.array.set([ser, k, kind, ser, k, kind, ser, k, kind, ser, k, kind], i * 12);
    this.tAc.array.set([ax, az, ax, az, ax, az, ax, az], i * 8);
    this.tCol.array.set([c[0], c[1], c[2], c[0], c[1], c[2], c[0], c[1], c[2], c[0], c[1], c[2]], i * 12);
    const ux = r0[0] - l0[0], uy = r0[1] - l0[1], uz = r0[2] - l0[2], vx = l1[0] - l0[0], vy = l1[1] - l0[1], vz = l1[2] - l0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const n = hyp3(nx, ny, nz) || 1;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    this.tNor.array.set([nx / n, ny / n, nz / n, nx / n, ny / n, nz / n, nx / n, ny / n, nz / n, nx / n, ny / n, nz / n], i * 12);
  }
  _up(i) { this.tNor.array.set([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], i * 12); }
  /** يخفي القطعة الحيّة لهذه العجلة (رؤوس متطابقة لا تُرى) */
  _noLive(slot) { const i = MAXT + (slot % LIVE); if (this.tPos.array[i * 12] !== 0 || this.tPos.array[i * 12 + 6] !== 0) { this.tPos.array.fill(0, i * 12, i * 12 + 12); this._tDirty = true; } }

  /**
   * بقعة تراب منثور على سطح صلب (حافة الإسفلت المجاور للتراب): تتراكم مع المرور، وتبهت أقدمها حين يمتلئ المخزن.
   * key و hex: نوع التراب ولونه الخاص · size: نصف قطرها بالمتر · strength: كثافتها من 0 إلى 1
   */
  splat(x, y, z, key, hex = null, size = 0.5, strength = 0.2) {
    const c = this._color(key, hex), i = this.head % MAXT, an = Math.random() * 6.283, ax = Math.cos(an) * size, az = Math.sin(an) * size, yy = y + 0.03, sd = Math.random();
    this.tPos.array.set([x - ax + az, yy, z - az - ax, x + ax + az, yy, z + az - ax, x - ax - az, yy, z - az + ax, x + ax - az, yy, z + az + ax], i * 12);
    this.tUv.array.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8); this.tSer.array.set([this.head, sd, 2, this.head, sd, 2, this.head, sd, 2, this.head, sd, 2], i * 12);
    this.tAc.array.set([strength, 0, strength, 0, strength, 0, strength, 0], i * 8); this.tCol.array.set([c[0], c[1], c[2], c[0], c[1], c[2], c[0], c[1], c[2], c[0], c[1], c[2]], i * 12); this._up(i);
    this.head++; this._tDirty = true;
  }

  /** يُنادى كل إطار. focus (اختياري): موضع السيارة، ليُخفَّف الغبار الواقع بينها وبين الكاميرا */
  update(dt, camera, focus) {
    const { x, y, z, vx, vy, vz, age, life, s0, s1, rot, vr, kind, drag, grav, gy } = this;
    this.clock += Math.min(dt, 0.1); this.tU.uTime.value = this.clock;
    // حارس الأداء: إن بطؤ الرسم والغبار كثير نخفّف الكثافة ونعجّل تلاشي السحاب، ثم نعيدها تدريجياً
    // (التوقفات العابرة الطويلة، كتبديل النافذة، لا تُحسب بطئاً)
    const now = typeof performance !== 'undefined' ? performance.now() : 0, real = this._tp ? (now - this._tp) / 1000 : dt; this._tp = now;
    if (real < 0.12) {
      this._ft += (real - this._ft) * 0.08;
      if (this.n > 250 && this._ft > 0.027) this.auto = Math.max(0.3, this.auto - real * 1.4);
      else if (this._ft < 0.02) this.auto = Math.min(1, this.auto + real * 0.07);
    }
    if (camera) {
      const u = this.pMat.uniforms, cp = camera.position, pc = this._cam;
      if (pc && dt > 1e-4) { const jx = cp.x - pc.x, jy = cp.y - pc.y, jz = cp.z - pc.z; if (jx * jx + jy * jy + jz * jz < 25) u.uCamVel.value.set(jx / dt, jy / dt, jz / dt); else u.uCamVel.value.set(0, 0, 0); }   // القفزة (انتقال الكاميرا) ليست سرعة
      if (dt > 1e-4) (this._cam || (this._cam = new THREE.Vector3())).copy(cp);
      _q.copy(camera.quaternion).invert();
      if (focus) { u.uFocusV.value.copy(focus).sub(cp); u.uFocusV.value.y += 0.7; u.uFocusV.value.applyQuaternion(_q); } else u.uFocusV.value.set(0, 0, 0);
      u.uSunV.value.copy(this.sunDir).applyQuaternion(_q);
      u.uPx.value = (this.opts.viewHeight ? this.opts.viewHeight() : (typeof innerHeight !== 'undefined' ? innerHeight : 800)) * 0.5 * camera.projectionMatrix.elements[5];
    }
    const wx = this.wind[0], wz = this.wind[1], hurry = (1 + (1 - this.auto) * 1.6) * (1 + 4 * this._over); let nd = 0;
    for (let i = 0; i < this.n;) {
      age[i] += kind[i] === 2 ? dt * hurry : dt;
      let dead = age[i] >= life[i];
      if (!dead) {
        const k = Math.exp(-drag[i] * dt);
        vx[i] *= k; vz[i] *= k; vy[i] = vy[i] * k - grav[i] * dt;
        x[i] += vx[i] * dt; y[i] += vy[i] * dt; z[i] += vz[i] * dt; rot[i] += vr[i] * dt;
        if (kind[i] < 2) { if (y[i] < gy[i] && vy[i] < 0) dead = true; }
        else if (kind[i] === 3) { if (y[i] < gy[i]) { y[i] = gy[i]; if (vy[i] < 0) vy[i] = 0; } }   // الرذاذ المصوَّر قاعدته على سطح الماء
        else {
          nd++; x[i] += wx * dt; z[i] += wz * dt;
          const t = age[i] / life[i], s = s0[i] + (s1[i] - s0[i]) * (1 - (1 - t) * (1 - t)), fl = gy[i] + s * 0.55;
          if (y[i] < fl) { y[i] = fl; if (vy[i] < 0) vy[i] = 0; }      // السحابة تجلس على الأرض ولا تغوص فيها
        }
      }
      if (dead) { this._move(--this.n, i); continue; }
      i++;
    }
    this.nd = nd;
    // الرسم من الأبعد إلى الأقرب (فرز بالعدّ على العمق أمام الكاميرا)، حتى تتراكب النفثات تراكباً صحيحاً من أي زاوية
    const n = this.n, ord = this._ord;
    if (camera && n > 1) {
      const bk = this._bk, cnt = this._cnt, cp = camera.position, dp = this._dp; _f.set(0, 0, -1).applyQuaternion(camera.quaternion); cnt.fill(0);
      for (let i = 0; i < n; i++) { const d = (x[i] - cp.x) * _f.x + (y[i] - cp.y) * _f.y + (z[i] - cp.z) * _f.z, b = d <= 0 ? 0 : Math.min(255, (Math.sqrt(d) * 22) | 0); bk[i] = b; cnt[b]++; dp[i] = d; }
      let acc = 0; for (let b = 255; b >= 0; b--) { const c = cnt[b]; cnt[b] = acc; acc += c; }
      for (let i = 0; i < n; i++) ord[cnt[bk[i]]++] = i;
    } else for (let i = 0; i < n; i++) { ord[i] = i; this._dp[i] = 30; }
    // مساحة النفثات على الشاشة (كم مرة تُغطّى الشاشة): إن زادت على الميزانية — والكاميرا داخل السحابة مثلاً — يُعجَّل تبدد السحابة ويُخفَّف خروجها
    const pe = camera ? camera.projectionMatrix.elements : null, kc = pe ? pe[5] * pe[0] : 2; let cov = 0;
    const P = this.aPos.array, C = this.aCol.array, M = this.aMisc.array, V = this.aVel.array, D = this.aSeed.array;
    for (let k = 0; k < n; k++) {
      const i = ord[k], t = age[i] / life[i], kd = kind[i]; let s, a;
      if (kd === 0) { s = s0[i]; a = this.a0[i] * (1 - sm(0.75, 1, t)); }
      else if (kd === 1) { s = s0[i] + (s1[i] - s0[i]) * Math.pow(t, 0.7); a = this.a0[i] * sm(0, 0.05, t) * (1 - sm(0.55, 1, t)); }
      else if (kd === 3) { s = s0[i] + (s1[i] - s0[i]) * (1 - Math.pow(1 - t, 2.4)); a = this.a0[i] * sm(0, 0.05, t) * (1 - sm(0.75, 1, t)); }   // يندفع الرذاذ سريعاً ثم يتباطأ ويتفكك
      else { s = s0[i] + (s1[i] - s0[i]) * (1 - (1 - t) * (1 - t)); a = this.a0[i] * sm(0, 0.04, t) * (1 - sm(0.8, 1, t)); }   // تبدّد السحابة في الفيلم نفسه
      if (kd >= 2) { const d = this._dp[i]; if (d > s * 1.6) cov += Math.min(1, s * s * kc / (d * d)); }
      P[k * 3] = x[i]; P[k * 3 + 1] = y[i]; P[k * 3 + 2] = z[i];
      C[k * 4] = this.cr[i]; C[k * 4 + 1] = this.cg[i]; C[k * 4 + 2] = this.cb[i]; C[k * 4 + 3] = a;
      M[k * 4] = s; M[k * 4 + 1] = rot[i]; M[k * 4 + 2] = kd; M[k * 4 + 3] = t;
      V[k * 4] = vx[i]; V[k * 4 + 1] = vy[i]; V[k * 4 + 2] = vz[i]; V[k * 4 + 3] = gy[i]; D[k] = this.seed[i];
    }
    this.cover = cov; this._over += (Math.min(1, Math.max(0, (cov - COVER * 0.7) / (COVER * 0.6))) - this._over) * Math.min(1, dt * 4);
    if (n) for (const a of [this.aPos, this.aCol, this.aMisc, this.aVel, this.aSeed]) {     // نرفع إلى البطاقة ما هو حيّ فقط
      if (a.clearUpdateRanges) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); }
      a.needsUpdate = true;
    }
    this.points.geometry.instanceCount = this.n; this.points.visible = this.n > 0;
    if (this._tDirty) {
      this._tDirty = false; this.tPos.needsUpdate = true; this.tUv.needsUpdate = true; this.tSer.needsUpdate = true; this.tAc.needsUpdate = true; this.tCol.needsUpdate = true; this.tNor.needsUpdate = true;
      const g = this.tracks.geometry, h = this.head % MAXT; g.clearGroups();                 // ترتيب الرسم بالعمر: من الأقدم إلى الأحدث، ثم القطع الحيّة
      if (this.head > MAXT) { g.addGroup(h * 6, (MAXT - h) * 6, 0); g.addGroup(0, h * 6, 0); } else g.addGroup(0, this.head * 6, 0);
      g.addGroup(MAXT * 6, LIVE * 6, 0);
    }
    this.tU.uHead.value = this.head; this.tracks.visible = this.head > 0 || this.last.some(Boolean);
  }
  _move(from, to) {
    if (from === to) return;
    for (const a of [this.x, this.y, this.z, this.vx, this.vy, this.vz, this.age, this.life, this.s0, this.s1, this.rot, this.vr, this.kind, this.cr, this.cg, this.cb, this.a0, this.drag, this.grav, this.gy, this.seed]) a[to] = a[from];
  }

  /** يمسح كل شيء (عند العودة إلى نقطة البداية مثلاً) */
  clear(tracksToo = true) {
    this.n = 0; this.nd = 0; this._over = 0; this.points.geometry.instanceCount = 0; this.points.visible = false; this.acc = [];
    this._cam = null;
    if (tracksToo) { this.last = []; this.head = 0; this.tSer.array.fill(-1e9); this.tSer.needsUpdate = true; this.tPos.array.fill(0, MAXT * 12); this.tPos.needsUpdate = true; this.tracks.geometry.clearGroups(); this.tracks.visible = false; }
  }
  dispose() {
    this.scene.remove(this.points); this.scene.remove(this.tracks);
    this.points.geometry.dispose(); this.pMat.dispose(); this.tracks.geometry.dispose(); this.tMat.dispose(); this.noise.dispose(); this.atlas.dispose(); this.spray.dispose();
  }
}
const _q = new THREE.Quaternion();
const _f = new THREE.Vector3();
const _black = [0, 0, 0];
function sm(a, b, t) { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); }
