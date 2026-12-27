// خامات مشتركة مخزّنة مؤقتاً (Lambert خفيفة تناسب الجوال)
import * as THREE from 'three';
import { PHOTOS } from './photos.gen.js';
import { getTexture } from './textures.js';
import { color } from './util.js';

const cache = new Map();
function get(key, make) { let m = cache.get(key); if (!m) { m = make(); cache.set(key, m); } return m; }

// ---- المطابقة التامّة للصورة (exact) ----
// الرسم يمرّر الألوان بمنحنى ACES فيضغط الفاتح منها ويغيّر التباين. لأنواع الأرض الموسومة exact نطبّق على الصورة
// معكوس ذلك المنحنى قبل الإضاءة، فيخرج كل بكسل على الشاشة بلون الصورة الأصلية نفسه تحت إضاءة النهار الافتراضية
// (لا متوسط اللون فقط)، ويتغيّر مع الغروب والليل والظل كأي سطح آخر.
const INV_IN = [[1.764741, -0.675778, -0.088963], [-0.147028, 1.160252, -0.013224], [-0.036337, -0.162436, 1.198773]];
const INV_OUT = [[0.643038, 0.311187, 0.045775], [0.059269, 0.931436, 0.009295], [0.005962, 0.063929, 0.930118]];
/** معايرة: (0.6 ÷ تعريض النهار) ÷ (إضاءة النهار على أرض مستوية × 1.1) لكل قناة */
export const EXACT_REF = [0.623, 0.618, 0.627];
const col3 = (M) => [0, 1, 2].map((j) => `vec3(${M[0][j]}, ${M[1][j]}, ${M[2][j]})`).join(', ');
export const INV_GLSL = `
vec3 kInvFit(vec3 y) { y = clamp(y, 0.0, 0.999); vec3 A = 0.983729 * y - 1.0, B = 0.4329510 * y - 0.0245786, C = 0.238081 * y + 0.000090537;
  return (-B - sqrt(max(B * B - 4.0 * A * C, vec3(0.0)))) / (2.0 * A); }
vec3 kInvTone(vec3 c) { return max(mat3(${col3(INV_IN)}) * kInvFit(mat3(${col3(INV_OUT)}) * c), vec3(0.0)); }`;
/** النسخة الحسابية من المعكوس نفسه (للّون الخطّي [r,g,b])، مضروبةً في المعايرة: يستعملها أثر الرمل ليطابق لون الأرض */
export function invTone(c) {
  const mul = (M, v) => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const y = mul(INV_OUT, c).map((v) => { v = Math.min(0.999, Math.max(0, v)); const A = 0.983729 * v - 1, B = 0.432951 * v - 0.0245786, C = 0.238081 * v + 0.000090537; return (-B - Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A); });
  return mul(INV_IN, y).map((v, i) => Math.max(0, v) * EXACT_REF[i]);
}
/** خيارات خامة نوع أرض من GROUNDS (custom: المستخدم لوّنها بلون خاص) */
export function groundOpts(G, custom) {
  const o = {}; if (G.bright && !custom) o.bright = G.bright; if (G.exact) o.exact = true; if (G.st) o.st = G.st;
  return o.bright || o.exact || o.st ? o : undefined;
}

// ترتيب الطبقات المسطّحة على الأرض — الطرق والمساحات معاً، كلٌّ برتبته (الأعلى فوق): ارتفاع ضئيل لكل رتبة، وإزاحة عمق.
// الإزاحة بشقّين: (١) وحدات من دقّة مخزن العمق نفسه، و(٢) مضاعِفٌ لميل السطح على الشاشة. الأول وحده (3 وحدات لكل رتبة) لم يكفِ:
// حين يُنظر إلى السطح مائلاً (الأفق، أو من سقف نفق أو جسر) تتغيّر قيمة العمق عبر البكسل الواحد مئات الوحدات، فيتناوب السطحان
// المتراكبان على البكسلات خطوطاً (ما يُرى «تغبيشاً» في أفق الشارع وأشرطةً في الأرضية). لذا تزيد كل رتبةٍ ربعَ ميلٍ و16 وحدة.
// والرتبة هنا «عمق التراكب» (يضعه العالم): كم طبقةً تحت العنصر مما يتراكب معه فعلاً — لا ترتيبه بين كل عناصر الخريطة — فتبقى الإزاحة صغيرة
// مهما كثرت العناصر (كل ربع ميلٍ يُخفي ربع بكسلٍ من قاعدة ما يقف على السطح: سيارة، جدار)، وأقصاها DEPTH_MAX.
// خطوط الطريق فوق طريقها مباشرة (نصف رتبة)، ثم علامات اللعب، ثم آثار الإطارات فوق الكل
export const LAYERS = 60;
const rk = (r) => Math.min(Math.max(0, r | 0), LAYERS);
const DEPTH_MAX = 8;
let DEPTH = null;                                                  // رتبة → عمق التراكب (من العالم)، وإلا فالرتبة نفسها
const dk = (r) => { const k = rk(r); return Math.min(DEPTH_MAX, DEPTH && DEPTH.has(k) ? DEPTH.get(k) : k); };
export const layerUnits = (r, sub = 0) => -(4 + 16 * dk(r) + sub);
export const layerFactor = (r, sub = 0) => -(1 + 0.25 * dk(r) + sub);
const SUB = [[0, 0], [8, 0.125], [12, 0.1875]];                    // 0 سطح الطبقة · 1 خطوطها · 2 فواصل الجسر
/** إزاحة العمق لطبقة برتبتها (part: 0 السطح، 1 الخطوط، 2 فواصل الجسر) — تُحفظ في المادة لتُحدَّث إن تغيّر عمق التراكب */
export function layerOffset(m, r, part = 0) {
  m.polygonOffset = true; m.userData.lay = [r, part];
  m.polygonOffsetUnits = layerUnits(r, SUB[part][0]); m.polygonOffsetFactor = layerFactor(r, SUB[part][1]);
  return m;
}
/** يضعه العالم بعد ترتيب الطبقات: عمق التراكب لكل رتبة (Map)، ويُحدَّث به كل ما في root من طبقات (الإزاحة حالةُ رسمٍ لا تعيد بناء البرنامج) */
export function setLayerDepths(depths, root) {
  DEPTH = depths;
  if (root) root.traverse((o) => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of ms) if (m && m.userData && m.userData.lay) layerOffset(m, m.userData.lay[0], m.userData.lay[1]); });
}
export const layerY = (r) => 0.012 + rk(r) * 0.002;
/** ترتيب رسم الطبقة الشفافة (طريق بأطراف ناعمة، ماء): الأدنى أولاً، فلا يحجب طرفُ طبقةٍ عليا ما تحتها ولا العكس */
export const layerOrder = (r) => -1000 + rk(r);
export const areaUnits = layerUnits;
export const MARKER_UNITS = -190, DECAL_UNITS = -196;           // فوق كل الطبقات: أقصاها 4 + 16×8 + 12 = 144 وحدة، وميلها 3.19
/** سطح بخامة مكرّرة ولون (أرض، طريق، مساحة، جدار). offset: 1 مساحة (extra.layer ترتيبها) · 2 طريق */
export function surfaceMat(texName, hex, offset = 0, extra) {
  const key = `s|${texName}|${hex}|${offset}|${extra ? JSON.stringify(extra) : ''}`;
  const mat = get(key, () => {
    const { bright, exact, soft, ruts, st, layer, pw, back, cut, asoft, erase, ...rest } = extra || {};
    const m = new THREE.MeshLambertMaterial({ map: texName ? getTexture(texName) : null, color: color(hex).clone(), ...rest });
    if (bright) m.color.multiplyScalar(bright);   // الأرض البيضاء تبقى بيضاء تحت الإضاءة
    if (PHOTOS[texName]) { m.extensions = { shaderTextureLOD: true }; photoLook(m, !!exact, st, !!pw, FINE_GRAIN.test(texName)); } else if (pw && m.map) planarLook(m);
    if (soft) softLook(m, !!ruts);
    if (asoft) areaSoftLook(m, asoft);
    if (offset) layerOffset(m, layer, 0);
    if (back) { m.polygonOffset = true; m.polygonOffsetFactor = 2; m.polygonOffsetUnits = 8; }   // أرض ما خلف الحدود: تحت أرض العالم دائماً
    if (cut) cutLook(m, cut !== 'tun', Number.isFinite(layer) ? layer : -1);
    if (erase) eraseLook(m, erase);
    return m;
  });
  if (offset) layerOffset(mat, (extra && extra.layer) || 0, 0);      // المادة محفوظة: يُعاد حسابها بعمق التراكب الحالي
  return mat;
}
/**
 * الممحاة الجزئية: لكل عنصر مُسح منه شيء قناعٌ (صورة بإحداثيات العالم تغطّي ما مُسح) — uEr الصورة و uErO [x0, z0, 1/العرض, 1/الطول].
 * القيم تُحفظ هنا برقم العنصر (erase في خيارات الخامة)، فيحدّثها العالم كلما مُسح المزيد بلا إعادة بناء الخامة
 */
const ERASE_U = new Map();
export function eraseUniforms(id) { let u = ERASE_U.get(id); if (!u) ERASE_U.set(id, u = { uEr: { value: null }, uErO: { value: new THREE.Vector4(0, 0, 0, 0) } }); return u; }
export const ERASE_GLSL = `{ vec2 eu = (vErW - uErO.xy) * uErO.zw; if (uErO.z > 0.0 && eu.x > 0.0 && eu.y > 0.0 && eu.x < 1.0 && eu.y < 1.0 && texture2D(uEr, eu).r > 0.5) discard; }`;
function eraseLook(m, id) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey, U = eraseUniforms(id);
  m.customProgramCacheKey = () => (key ? key.call(m) : '') + '-er';
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uEr = U.uEr; sh.uniforms.uErO = U.uErO;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vErW;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvErW = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vErW; uniform sampler2D uEr; uniform vec4 uErO;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + ERASE_GLSL);
  };
}
/**
 * صور الأرض الحقيقية بلا تكرار ظاهر (ترقيع عشوائي على شبكة مثلثات، طريقة Heitz–Deliot / Mikkelsen):
 * الأرض مقسّمة إلى رقع سداسية متداخلة، وكل رقعة تأخذ من الصورة موضعاً ودوراناً ومقياساً عشوائياً خاصاً بها،
 * ثم تُمزج الرقع الثلاث المحيطة بكل نقطة مزجاً يحفظ تباين الصورة (فلا تبهت مناطق الالتقاء).
 * حدود الرقع متعرّجة بضوضاء حتى لا تُرى الشبكة. النتيجة: لا يتكرر جزء بجانب نفسه، والألوان ألوان الصورة نفسها.
 * st = [مدى الدوران بالراديان، ضلع الرقعة بوحدة البلاطة، حدّة المزج، تعرّج الحدود، تفاوت المقياس]
 */
const ST_DEFAULT = [6.2832, 0.55, 2.5, 0.3, 0.14, 0.38];
/** صور كلُّ ما فيها حبيبات دقيقة (الأسفلت): تذوب حبيباتها على بُعد أمتار فيبدو الطريق أمام السيارة مغبَّشاً، فتأخذ طبقةً بعيدة (kPhotoFar).
 *  الرمل والعشب فيهما نقشٌ أوسع (تموّجات، خُصَل) يبقى ظاهراً من بعيد، فيبقيان كما هما */
const FINE_GRAIN = /^asphalt/;
function photoLook(m, exact, st, pw, far) {
  const plain = st === 'plain'; if (plain) st = null;           // نقشٌ منتظم: الصورة كما هي (بلا رقعٍ عشوائية) مع التفاوت الواسع الهادئ
  const [ROT, EDGE, GAM, WARP, SCV, MAC] = ST_DEFAULT.map((d, i) => Number(st && st[i] != null ? st[i] : d).toFixed(4));
  m.color.multiplyScalar(1.1);
  m.customProgramCacheKey = () => 'photo-stoch3' + (plain ? '-plain' : '') + (exact ? '-exact' : '') + (pw ? '-pw' : '') + (far ? '-far2' : '') + [ROT, EDGE, GAM, WARP, SCV, MAC].join(',');
  m.onBeforeCompile = (sh, renderer) => {
    const inv = exact && m.toneMapped && renderer && renderer.toneMapping === THREE.ACESFilmicToneMapping;   // المعكوس خاصّ بمنحنى ACES
    const grad = !renderer || renderer.capabilities.isWebGL2 || renderer.extensions.has('EXT_shader_texture_lod');
    const TEXN = renderer && renderer.capabilities.isWebGL2 ? 'float(textureSize(t, 0).x)' : '768.0', FARK = '0.5', FAR0 = '1.5', FAR1 = '2.6', FARC = '0.7', FBIAS = '0.5', PH = plain ? 'kPlain' : far ? 'kPhotoFar' : 'kPhoto';   // الطبقة البعيدة: الصورة مكبَّرة 4 مرات، تدخل حين يبلغ تصغير القريبة 1.2 مستوى وتكتمل عند 2.2
    if (pw) pwVertex(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>${inv ? INV_GLSL : ''}
vec3 kH3(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
vec3 kN3(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);     // ضجيج ناعم بثلاث قنوات مستقلة (رخيص: بلا دوال مثلثية)
  return mix(mix(kH3(i), kH3(i + vec2(1.0, 0.0)), f.x), mix(kH3(i + vec2(0.0, 1.0)), kH3(i + vec2(1.0, 1.0)), f.x), f.y); }
vec3 kPatch(sampler2D t, vec2 v, vec2 uv, vec2 dx, vec2 dy) {      // رقعة: موضع ودوران ومقياس عشوائي من رقم رأسها
  vec3 h = kH3(v), g = kH3(v + 57.31);
  float a = (h.z - 0.5) * ${ROT}, c = cos(a), s = sin(a), k = 1.0 + (g.x - 0.5) * ${SCV};
  mat2 R = mat2(c, s, -s, c) * k;
  return ${grad ? 'texture2DGradEXT(t, R * uv + h.xy, R * dx, R * dy)' : 'texture2D(t, R * uv + h.xy)'}.rgb;
}
vec3 kPhoto(sampler2D t, vec2 kUv, vec2 kDx, vec2 kDy, vec3 kMean) {     // لون الصورة عند kUv: مزج ثلاث رقع يحفظ التباين
  vec2 kQ = (kUv + (kN3(kUv * 1.3 + 3.1).xy - 0.5) * ${WARP}) / ${EDGE};
  vec2 kSk = vec2(kQ.x - 0.57735027 * kQ.y, 1.15470054 * kQ.y), kB = floor(kSk);
  vec3 kT = vec3(fract(kSk), 0.0); kT.z = 1.0 - kT.x - kT.y;
  vec3 kWt; vec2 kV1, kV2, kV3;
  if (kT.z > 0.0) { kWt = vec3(kT.z, kT.y, kT.x); kV1 = kB; kV2 = kB + vec2(0.0, 1.0); kV3 = kB + vec2(1.0, 0.0); }
  else { kWt = vec3(-kT.z, 1.0 - kT.y, 1.0 - kT.x); kV1 = kB + vec2(1.0, 1.0); kV2 = kB + vec2(1.0, 0.0); kV3 = kB + vec2(0.0, 1.0); }
  kWt = pow(kWt, vec3(${GAM})); kWt /= kWt.x + kWt.y + kWt.z;
  vec3 kC = kWt.x * kPatch(t, kV1, kUv, kDx, kDy) + kWt.y * kPatch(t, kV2, kUv, kDx, kDy) + kWt.z * kPatch(t, kV3, kUv, kDx, kDy);
  return max(kMean + (kC - kMean) * inversesqrt(dot(kWt, kWt)), 0.0);
}
// بعيداً عن العين تصغر حبيبات الصورة عن البكسل فتذوب في لونها المتوسط: يبدو الطريق أمام السيارة وفي الأفق أملس مغبَّشاً وما تحت الكاميرا خشناً واضحاً.
// فحيث تبدأ الحبيبات بالذوبان: (١) تؤخذ الصورة أحدّ بنصف مستوى (كما تفعل الألعاب عامة مع الفلترة المتباينة)، (٢) وتُمزج بها الصورة نفسها مكبَّرةً مرّتين
// بتباينٍ أقلّ قليلاً (بترقيعها العشوائي نفسه)، فيبقى للسطح ملمسٌ ظاهر حتى الأفق — بلا وميض، لأن الطبقة المكبَّرة تؤخذ بمستوى تصغيرها الصحيح.
// kL: مستوى التصغير على المحور الأدقّ من أثر البكسل (القيمة الذاتية الصغرى بصيغتها المستقرّة عددياً)
vec3 kPhotoFar(sampler2D t, vec2 kUv, vec2 kDx, vec2 kDy, vec3 kMean) {
  float kA = dot(kDx, kDx) + dot(kDy, kDy), kD = kDx.x * kDy.y - kDx.y * kDy.x;
  float kL = 0.5 * log2(max(2.0 * kD * kD / (kA + sqrt(max(kA * kA - 4.0 * kD * kD, 0.0)) + 1e-20), 1e-14)) + log2(${TEXN});
  float kS = exp2(-${FBIAS} * smoothstep(0.0, 2.0, kL)); vec2 dx = kDx * kS, dy = kDy * kS;
  float kF = smoothstep(${FAR0}, ${FAR1}, kL);
  if (kF <= 0.002) return kPhoto(t, kUv, dx, dy, kMean);
  vec3 kB = kMean + (kPhoto(t, kUv * ${FARK} + vec2(13.7, 4.1), dx * ${FARK}, dy * ${FARK}, kMean) - kMean) * ${FARC};
  if (kF >= 0.998) return kB;
  return max(kMean + (mix(kPhoto(t, kUv, dx, dy, kMean), kB, kF) - kMean) * inversesqrt(kF * kF + (1.0 - kF) * (1.0 - kF)), 0.0);
}
vec3 kPlain(sampler2D t, vec2 kUv, vec2 kDx, vec2 kDy, vec3 kMean) { return texture2D(t, kUv).rgb; }
float kMacro(vec2 u) { return kN3(u * 0.05 + 7.0).x * 0.58 + kN3(mat2(0.8, 0.6, -0.6, 0.8) * u * 0.19 + 19.0).y * 0.42; }`)
      .replace('#include <map_fragment>', `#ifdef USE_MAP
  vec2 kUv = vMapUv, kDx = dFdx(kUv), kDy = dFdy(kUv);
  vec3 kMean = texture2D(map, kUv, 12.0).rgb;                       // متوسط الصورة (أصغر مستوياتها)
${pw ? `  // السطح المستوي يأخذ الخامة بإحداثيات العالم (فلا تتمطّط داخل المنعطف الحادّ)، والمنحدر بإحداثيات الطريق (فلا تتمطّط على ميله)، وبينهما مزج
  vec2 kUv2 = vPw.xy, kDx2 = dFdx(kUv2), kDy2 = dFdy(kUv2); float kW = clamp(vPw.z, 0.0, 1.0);
  vec3 kC = kW > 0.995 ? ${PH}(map, kUv2, kDx2, kDy2, kMean) : (kW < 0.005 ? ${PH}(map, kUv, kDx, kDy, kMean) : mix(${PH}(map, kUv, kDx, kDy, kMean), ${PH}(map, kUv2, kDx2, kDy2, kMean), kW));
  float kV = mix(kMacro(kUv), kMacro(kUv2), kW);` : `  vec3 kC = ${PH}(map, kUv, kDx, kDy, kMean);
  float kV = kMacro(kUv);`}
  vec4 sampledDiffuseColor = vec4(kC, 1.0);
  ${inv ? `sampledDiffuseColor.rgb = kInvTone(min(sampledDiffuseColor.rgb, 1.0)) * vec3(${EXACT_REF.join(', ')});` : ''}
  // تفاوت واسع هادئ لا يتكرر (كما في الأرض الحقيقية: بقاع أغمق قليلاً وأخرى أفتح)، ومتوسطه 1 فلا يتغير اللون العام
  sampledDiffuseColor.rgb *= 1.0 + ${MAC} * (kV - 0.5);
  diffuseColor *= sampledDiffuseColor;
#endif
/*KSOFT*/`);
  };
}
/** سمة aPw = (u, v بإحداثيات العالم، وزنها): تُمرَّر إلى الشيدر كـ vPw (بتحويل الخامة نفسه) */
function pwVertex(sh) {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aPw; varying vec3 vPw;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_MAP\nvPw = vec3((mapTransform * vec3(aPw.xy, 1.0)).xy, aPw.z);\n#else\nvPw = aPw;\n#endif');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPw;');
}
/** خامة عادية (غير الصور) على سطح طريق: إحداثيات العالم على المستوي وإحداثيات الطريق على المنحدر */
function planarLook(m) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.customProgramCacheKey = () => (key ? key.call(m) : '') + '-pwp';
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    pwVertex(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#ifdef USE_MAP
  vec4 sampledDiffuseColor = mix(texture2D(map, vMapUv), texture2D(map, vPw.xy), clamp(vPw.z, 0.0, 1.0));
  diffuseColor *= sampledDiffuseColor;
#endif
/*KSOFT*/`);
  };
}
/**
 * أطراف ناعمة للطريق (الطريق الرملي/الترابي): يذوب السطح في الأرض حوله بحافة متعرّجة غير منتظمة
 * تتناثر حبيباتها، وتذوب نهايتا الطريق كذلك. ruts: مسارا عجلات مضغوطان أغمق قليلاً كالطرق الترابية الحقيقية.
 * يحتاج الشكل سمة aE = (البعد الجانبي، نصف العرض، المسافة على طوله، البعد عن أقرب نهاية) وسمة aSoft (0 فوق الجسور).
 */
function softLook(m, ruts) {
  m.transparent = true;
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.customProgramCacheKey = () => (key ? key.call(m) : '') + '-soft' + (ruts ? 'R' : '');
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aE; attribute float aSoft; varying vec4 vE; varying float vSoft; varying vec2 vSW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = aE; vSoft = aSoft; vSW = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec4 vE; varying float vSoft; varying vec2 vSW;
float sH(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }
float sN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sH(i), sH(i + vec2(1.0, 0.0)), f.x), mix(sH(i + vec2(0.0, 1.0)), sH(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace(sh.fragmentShader.includes('/*KSOFT*/') ? '/*KSOFT*/' : '#include <map_fragment>', `${sh.fragmentShader.includes('/*KSOFT*/') ? '' : '#include <map_fragment>'}
{
  float lat = vE.x, hw = vE.y, F = clamp(hw * 0.6, 1.2, 4.5), side = lat >= 0.0 ? 1.0 : -1.0;
  // الضجيج بإحداثيات العالم (لا بالمسافة على الطريق): لا يتمطّط خطوطاً داخل المنعطف الحادّ
  vec2 W = vSW;
  // حجم البكسل بالمتر: التفاصيل الأدقّ منه تُطفأ تدريجياً فلا ترتجف الحافة من بعيد
  float px = max(length(fwidth(W)), 1e-4), k1 = 1.0 - smoothstep(0.12, 0.5, px), k2 = 1.0 - smoothstep(0.03, 0.12, px), k3 = 1.0 - smoothstep(0.012, 0.045, px);
  // حافة متعرّجة: تموّج كبير بطيء + صغير سريع، مختلف على كل جانب
  float wob = (sN(W * 0.16 + side * 7.0) - 0.5) * F * 1.25 + (sN(W * 0.9 + side * 3.0 + 11.0) - 0.5) * F * 0.55 * k1;
  float d = abs(lat) - hw - wob;
  float a = 1.0 - smoothstep(-F * 1.05, F * 0.85, d);
  float blot = sN(W * 0.85) * 0.65 + mix(0.5, sN(W * 2.6), k1) * 0.35;                   // بقع: رمل الأرض يزحف على الطريق والعكس
  float g = mix(0.5, sN(W * 6.0), k2) * 0.6 + mix(0.5, sH(floor(W * 24.0)), k3) * 0.4;   // حبيبات متناثرة عند الحافة
  float mid = 1.0 - abs(a * 2.0 - 1.0);
  a = smoothstep(0.08, 0.92, a + (blot - 0.5) * 1.0 * mid + (g - 0.5) * 0.4 * mid);
  float e = vE.w + (sN(vec2(lat * 0.5, 3.0)) - 0.5) * F;                                  // ذوبان نهايتي الطريق
  a *= smoothstep(0.0, F * 1.3, e);
  ${ruts ? `// مسارا العجلات: خطّان مضغوطان أغمق، يتمايلان قليلاً
  float pairs = hw > 3.2 ? 2.0 : 1.0, rr = 1.0;
  for (int k = 0; k < 2; k++) {
    if (float(k) >= pairs) break;
    float c = pairs > 1.5 ? (k == 0 ? hw * 0.48 : -hw * 0.48) : 0.0;
    c += (sN(W * 0.07 + float(k) * 5.0) - 0.5) * 0.7;
    for (int t = 0; t < 2; t++) { float o = c + (t == 0 ? 0.85 : -0.85); rr *= 1.0 - 0.2 * (1.0 - smoothstep(0.08, 0.45, abs(lat - o))) * (0.75 + 0.5 * sN(W * 0.6 + o)); }
  }
  rr = mix(1.0, rr, 1.0 - smoothstep(0.15, 0.6, px));
  diffuseColor.rgb *= mix(1.0, rr, vSoft);` : ''}
  // الجهة الحادّة (vSoft = 0): قصٌّ مستقيم عند نصف العرض وامتداده (vE.y)، بحافة بعرض بكسل — والانتقال بينها وبين الناعمة مزجٌ
  float cw = max(fwidth(lat), 1e-3), cut = 1.0 - smoothstep(hw, hw + 2.0 * cw, abs(lat));   // (معتم تماماً حتى الحافة: نقاط الحافة نفسها لا تصير نصف شفافة)
  diffuseColor.a *= mix(cut, a, vSoft);
}`);
  };
}
/** عرض شريط الاختلاط عند حدود المساحة (م): بحسب صغر المساحة، كأطراف الطريق */
export const areaFeather = (hw, hd) => Math.min(4.5, Math.max(1.2, Math.min(hw, hd) * 0.3));
/**
 * حدود مختلطة للمساحة: تذوب حافتها فيما تحتها بحافة متعرّجة وبقع وحبيبات متناثرة، كما تذوب أطراف الطريق في الرمل.
 * p = [نصف العرض، نصف العمق، دائرة؟، تلّ؟]: المسطّحة يمتدّ مجسّمها خارج حدّها فيكون الاختلاط على جانبي الحدّ،
 * والتلّ (لا يمتدّ مجسّمه) يختلط داخل حدّه فقط
 */
function areaSoftLook(m, p) {
  const [hw, hd, circ, hill] = p, F = areaFeather(hw, hd);   // hill: 1 تلّ (يختلط داخل حدّه)، 2 وادٍ (يختلط خارج حدّه: فما تحته مفتوحٌ لقاعه لا يبقى منه شيء شفاف)
  m.transparent = true;
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  // المقاسات قيمٌ تُعطى للوصفة عند الرسم (uAS) لا نصٌّ فيها: فكل المساحات المختلطة من شكلٍ واحد (مستطيلة أو دائرة؛ مسطّحة أو تلّ أو وادٍ) وصفةٌ واحدة
  // مهما اختلفت مقاساتها (كان لكل مقاسٍ وصفته: تُجهَّز كلٌّ منها عند فتح الخريطة)
  m.customProgramCacheKey = () => (key ? key.call(m) : '') + '-asoft' + (circ ? 'c' : 'r') + (hill || 0);
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uAS = { value: new THREE.Vector4(hw, hd, F, Math.min(hw, hd)) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAL; varying vec2 vAW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAL = position.xz; vAW = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vAL; varying vec2 vAW; uniform vec4 uAS;
float aH(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }
float aN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(aH(i), aH(i + vec2(1.0, 0.0)), f.x), mix(aH(i + vec2(0.0, 1.0)), aH(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace(sh.fragmentShader.includes('/*KSOFT*/') ? '/*KSOFT*/' : '#include <map_fragment>', `${sh.fragmentShader.includes('/*KSOFT*/') ? '' : '#include <map_fragment>'}
{
  float F = uAS.z;
  vec2 W = vAW, L = vAL;
  // البعد عن الحدّ إلى الداخل (سالب خارجه)
  float d = ${circ ? `(1.0 - length(L / uAS.xy)) * uAS.w` : `min(uAS.x - abs(L.x), uAS.y - abs(L.y))`};
  float px = max(length(fwidth(W)), 1e-4), k1 = 1.0 - smoothstep(0.12, 0.5, px), k2 = 1.0 - smoothstep(0.03, 0.12, px), k3 = 1.0 - smoothstep(0.012, 0.045, px);
  float wob = (aN(W * 0.16 + 7.0) - 0.5) * F * 1.25 + (aN(W * 0.9 + 11.0) - 0.5) * F * 0.55 * k1;
  float e = d ${hill === 2 ? `+ F * 1.1` : hill ? `- F * 1.1` : ''} + wob;
  float a = smoothstep(-F * 0.85, F * 1.05, e);
  float blot = aN(W * 0.85) * 0.65 + mix(0.5, aN(W * 2.6), k1) * 0.35;
  float g = mix(0.5, aN(W * 6.0), k2) * 0.6 + mix(0.5, aH(floor(W * 24.0)), k3) * 0.4;
  float mid = 1.0 - abs(a * 2.0 - 1.0);
  a = smoothstep(0.08, 0.92, a + (blot - 0.5) * mid + (g - 0.5) * 0.4 * mid);
  diffuseColor.a *= a;
}`);
  };
}
/** خامة بألوان الرؤوس (الأجسام الجاهزة ودعامات الطرق) */
export function vertexMat(side = THREE.FrontSide) {
  return get('v|' + side, () => new THREE.MeshLambertMaterial({ vertexColors: true, side }));
}
/**
 * خرسانة المنشآت (الجسور وأعمدتها وحواجزها والأنفاق): ألوان الرؤوس مع تفاوت الخرسانة الحقيقية — بقع واسعة أغمق وأفتح، وحبيبات،
 * وسيلان ماء المطر خطوطاً قائمة على الوجوه الجانبية، وفواصل صبّ أفقية خافتة. يُحسب من موضع النقطة في العالم فلا يتكرّر ولا يحتاج صورة
 */
export function structMat(side = THREE.FrontSide, tcut = false) {
  return get('struct|' + side + (tcut ? '|t' : ''), () => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side });
    m.customProgramCacheKey = () => 'struct';
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSW; varying vec3 vSN;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvSW = (modelMatrix * vec4(transformed, 1.0)).xyz; vSN = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vSW; varying vec3 vSN;
float sH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float sN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sH(i), sH(i + vec2(1.0, 0.0)), f.x), mix(sH(i + vec2(0.0, 1.0)), sH(i + vec2(1.0, 1.0)), f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  float up = abs(vSN.y);
  vec2 h = up > 0.7 ? vSW.xz : (abs(vSN.x) > abs(vSN.z) ? vSW.zy : vSW.xy);
  float big = sN(h * 0.11) * 0.6 + sN(h * 0.37) * 0.4, fine = sN(h * 3.1);
  float streak = up > 0.7 ? 0.0 : sN(vec2(h.x * 1.7, h.y * 0.07)) * smoothstep(0.35, 0.9, sN(vec2(h.x * 0.45, 3.0)));
  float seam = up > 0.7 ? 0.0 : smoothstep(0.482, 0.5, abs(fract(h.y / 1.25) - 0.5)) * 0.05;
  diffuseColor.rgb *= 0.9 + big * 0.17 + (fine - 0.5) * 0.05 - streak * 0.13 - seam;
}`)
        // الخرسانة في الظلّ رماديةٌ محايدة، لا تأخذ زرقة ضوء السماء كلها، وينيرها ما تعكسه الأرض حولها
        .replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, vec3(dot(outgoingLight, vec3(0.3, 0.59, 0.11))) * vec3(1.03, 1.0, 0.95), 0.5);
#if ( NUM_HEMI_LIGHTS > 0 )
outgoingLight += diffuseColor.rgb * hemisphereLights[ 0 ].skyColor * vec3(0.26, 0.24, 0.2);   // ضوء الأرض المنعكس على الخرسانة: وجوهها في الظلّ ليست سوداء
#endif
#include <opaque_fragment>`);
    };
    if (tcut) cutLook(m, false);                                      // حواجز الطريق وأعمدته: ما وقع منها في جوف نفق لا يُرسم
    return m;
  });
}
export function tintMat(hex) {
  return get('t|' + hex, () => new THREE.MeshLambertMaterial({ vertexColors: true, color: color(hex).clone() }));
}
export function glowMat() {
  return get('glow', () => new THREE.MeshBasicMaterial({ vertexColors: true }));
}
export function lineMat(yellow, layer = 0, erase = '', tcut = false) {
  const mat = get((yellow ? 'marksY' : 'marks') + '|' + layer + '|' + erase + (tcut ? '|t' : ''), () => {
    const m = new THREE.MeshLambertMaterial({ color: yellow ? 0xdcb12c : 0xe4e2da });
    if (erase) eraseLook(m, erase);                                   // خطوط الطريق تُمسح مع ما مُسح منه
    if (tcut) cutLook(m, false);                                      // وما وقع منها في جوف نفق لا يُرسم
    return m;
  });
  return layerOffset(mat, layer, 1);                                  // فوق طريقها مباشرة (نصف رتبة) وتحت الطبقة التي فوقه
}
/** ما وقع في جوف نفق من هذا السطح لا يُرسم (خامة خاصة بالطريق: حواجزه وأعمدته ووصلاته) */
export function tunCut(m) { cutLook(m, false); return m; }
export function basicMat(hex, opts = {}) {
  return get('b|' + hex + JSON.stringify(opts), () => new THREE.MeshBasicMaterial({ color: color(hex).clone(), ...opts }));
}

/**
 * الأودية والأنفاق: الأرض المسطّحة (أرض العالم وما خلف حدوده والمساحات المسطّحة) تنفتح فوق كل وادٍ فيُرى حوضه تحتها،
 * وكلّ أرضٍ (ومعها التلال والأودية) تنفتح داخل جوف كل نفق فلا يُرى فيه رمل التلّ الذي يخترقه ولا أرضُ ما حوله، وتبقى فوهتاه مفتوحتين.
 * القوائم مشتركة بين كل الخامات (يملؤها العالم كلما تغيّرت المساحات والأنفاق):
 * الوادي [x، z، جيب تمام الدوران، جيبه] و[نصف العرض، نصف العمق، دائرة؟] · جوف النفق [x0، y أرضيته، z0، نصف عرضه من الداخل] و[x1، y، z1، ارتفاعه من الداخل]
 */
export const CUT_MAX = 12, TUN_MAX = 2048, TUNS_MAX = 96, MOU_MAX = 32;
// أجواف الأنفاق في صورة بيانات (لا مصفوفة ثوابت محدودة — كانت 112 قطعة، فالخريطة ذات الأنفاق الكثيرة يبقى آخرُ أنفاقها بلا فتحٍ في الأرض فتظهر فيه أرضٌ وهمية):
// أولاً لكل نفق [صندوقه x0 z0 x1 z1] و[أول قطعه، عددها]، ثم لكل قطعة [x0 y z0 نصف العرض] و[x1 y z1 الارتفاع]
// ثم الفوهات المفتوحة (من MOU_AT): لكل فوهة [x، y أرضيتها، z، نصف عرضها من الداخل] و[اتجاهها إلى داخل النفق x، z، ارتفاعها من الداخل، 0]
export const MOU_AT = TUNS_MAX * 2 + TUN_MAX * 2;
export const TUN_TW = MOU_AT + MOU_MAX * 2;
export const TUN_DATA = new Float32Array(TUN_TW * 4);
const TUN_TEX = new THREE.DataTexture(TUN_DATA, TUN_TW, 1, THREE.RGBAFormat, THREE.FloatType);
TUN_TEX.magFilter = TUN_TEX.minFilter = THREE.NearestFilter; TUN_TEX.generateMipmaps = false; TUN_TEX.needsUpdate = true;
const V4 = (n) => ({ value: Array.from({ length: n }, () => new THREE.Vector4()) });
// ومجاري الأنهار: صورةٌ واحدة بإحداثيات العالم (uChan) تغطّي مجرى كل نهر؛ تنفتح لها كل أرضٍ رتبتها دون أدنى الأنهار رتبةً (uChanRank)
export const CUT_U = { uCutN: { value: 0 }, uCutA: V4(CUT_MAX), uCutB: V4(CUT_MAX), uTunN: { value: 0 }, uTunTex: { value: TUN_TEX }, uTunBox: { value: new THREE.Vector4(1, 1, -1, -1) }, uChan: { value: null }, uChanO: { value: new THREE.Vector4(0, 0, 0, 0) }, uChanRank: { value: 1e9 },
  // العين في جوف نفق (uEye.w = 1)، وعدد الفوهات المفتوحة (بياناتها في صورة الأنفاق نفسها)
  uEye: { value: new THREE.Vector4(0, 0, 0, 0) }, uMouN: { value: 0 } };
function cutLook(m, valleys, rank = -1) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.customProgramCacheKey = () => (key ? key.call(m) : '') + (valleys ? '-cut' : '-tcut');
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, CUT_U); sh.uniforms.uCutRank = { value: rank };     // تنفتح الطبقة للأودية التي فوقها في الترتيب فقط
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCutW;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vCutW; uniform float uCutRank; uniform int uCutN; uniform vec4 uCutA[${CUT_MAX}]; uniform vec4 uCutB[${CUT_MAX}]; uniform int uTunN; uniform highp sampler2D uTunTex; uniform vec4 uTunBox; uniform sampler2D uChan; uniform vec4 uChanO; uniform float uChanRank; uniform vec4 uEye; uniform int uMouN;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
${valleys ? `for (int i = 0; i < ${CUT_MAX}; i++) {
  if (i >= uCutN) break;
  if (uCutB[i].w <= uCutRank) continue;
  vec2 d = vCutW.xz - uCutA[i].xy; vec2 l = vec2(d.x * uCutA[i].z - d.y * uCutA[i].w, d.x * uCutA[i].w + d.y * uCutA[i].z) / uCutB[i].xy;
  if (uCutB[i].z > 0.5 ? dot(l, l) < 1.0 : max(abs(l.x), abs(l.y)) < 1.0) discard;
}
if (uChanO.z > 0.0 && uCutRank < uChanRank) { vec2 cu = (vCutW.xz - uChanO.xy) * uChanO.zw; if (cu.x > 0.0 && cu.y > 0.0 && cu.x < 1.0 && cu.y < 1.0 && texture2D(uChan, cu).r > 0.5) discard; }` : ''}
// من في جوف نفق لا يرى من أرض الخارج إلا ما يمرّ خطّ نظره إليه بفوهةٍ مفتوحة؛ وما سواها خلف جدار أو سقف. والطبقات تُرسم بإزاحة عمقٍ تكبر
// كلما مال السطح عن النظر: فأرضُ الخارج التي في مستوى العين كانت تُسحب إلى أمام الجدار فتُرسم فوقه خطّاً (على الأرضيّة والجدار والسقف عند المدخل).
// فلا يُرسم منها لمن في الجوف إلا ما يُرى من فوهة.
if (uEye.w > 0.5) {
  bool seen = false; vec3 ed = vCutW - uEye.xyz;
  for (int k = 0; k < ${MOU_MAX}; k++) {
    if (k >= uMouN) break;
    vec4 MA = texelFetch(uTunTex, ivec2(${MOU_AT} + k * 2, 0), 0), MB = texelFetch(uTunTex, ivec2(${MOU_AT} + k * 2 + 1, 0), 0); float den = ed.x * MB.x + ed.z * MB.y; if (den > -1e-5) continue;
    float sv = ((MA.x - uEye.x) * MB.x + (MA.z - uEye.z) * MB.y) / den; if (sv <= 0.0 || sv >= 1.0) continue;
    vec3 q = uEye.xyz + ed * sv; if (abs((q.x - MA.x) * MB.y - (q.z - MA.z) * MB.x) > MA.w + 0.35) continue;
    if (q.y < MA.y - 0.6 || q.y > MA.y + MB.z + 0.6) continue;
    seen = true; break;
  }
  if (!seen) discard;
}
// أكثر الأرض بعيدٌ عن كل نفق: صندوقٌ واحد يحيط بها جميعاً يُعفي تلك النقاط من الدوران على الأنفاق
if (vCutW.x > uTunBox.x && vCutW.x < uTunBox.z && vCutW.z > uTunBox.y && vCutW.z < uTunBox.w) for (int k = 0; k < ${TUNS_MAX}; k++) {
  if (k >= uTunN) break;
  vec4 bb = texelFetch(uTunTex, ivec2(k * 2, 0), 0);
  if (vCutW.x < bb.x || vCutW.x > bb.z || vCutW.z < bb.y || vCutW.z > bb.w) continue;
  vec4 se = texelFetch(uTunTex, ivec2(k * 2 + 1, 0), 0); int s0 = int(se.x + 0.5), cn = int(se.y + 0.5);
  for (int j = 0; j < ${TUN_MAX}; j++) {
    if (j >= cn) break;
    int c = ${TUNS_MAX * 2} + (s0 + j) * 2; vec4 A = texelFetch(uTunTex, ivec2(c, 0), 0), B = texelFetch(uTunTex, ivec2(c + 1, 0), 0);
    vec2 a = A.xz, ab = B.xz - a; float L2 = max(dot(ab, ab), 1e-6), t = dot(vCutW.xz - a, ab) / L2;
    if (t < 0.0 || t > 1.0) continue;
    vec2 q = a + ab * t; if (length(vCutW.xz - q) > A.w) continue;
    float ry = mix(A.y, B.y, t);
    if (vCutW.y > ry && vCutW.y < ry + B.w) discard;
  }
}`);
  };
}
