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
const INV_GLSL = `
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
  const o = {}; if (G.bright && !custom) o.bright = G.bright; if (G.exact) o.exact = true;
  return o.bright || o.exact ? o : undefined;
}

/** سطح بخامة مكرّرة ولون (أرض، طريق، مساحة، جدار) */
export function surfaceMat(texName, hex, offset = 0, extra) {
  const key = `s|${texName}|${hex}|${offset}|${extra ? JSON.stringify(extra) : ''}`;
  return get(key, () => {
    const { bright, exact, soft, ruts, ...rest } = extra || {};
    const m = new THREE.MeshLambertMaterial({ map: texName ? getTexture(texName) : null, color: color(hex).clone(), ...rest });
    if (bright) m.color.multiplyScalar(bright);   // الأرض البيضاء تبقى بيضاء تحت الإضاءة
    if (PHOTOS[texName]) photoLook(m, !!exact);
    if (soft) softLook(m, !!ruts);
    if (offset) { m.polygonOffset = true; m.polygonOffsetFactor = -offset; m.polygonOffsetUnits = -offset * 4; }
    return m;
  });
}
/**
 * صور الأرض الحقيقية: تُقرأ الصورة مرتين بمقياسين وزاويتين مختلفتين وتُمزجان بضوضاء ناعمة،
 * فلا يظهر تكرار البلاطة كشبكة منتظمة، وتبقى الألوان ألوان الصورة نفسها.
 */
function photoLook(m, exact) {
  m.color.multiplyScalar(1.1);
  m.customProgramCacheKey = () => 'photo-anti-tile' + (exact ? '-exact' : '');
  m.onBeforeCompile = (sh, renderer) => {
    const inv = exact && m.toneMapped && renderer && renderer.toneMapping === THREE.ACESFilmicToneMapping;   // المعكوس خاصّ بمنحنى ACES
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>${inv ? INV_GLSL : ''}
float kHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float kNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kHash(i), kHash(i + vec2(1.0, 0.0)), f.x), mix(kHash(i + vec2(0.0, 1.0)), kHash(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#ifdef USE_MAP
  vec2 kB = mat2(0.866, -0.5, 0.5, 0.866) * vMapUv * 0.618 + vec2(0.31, 0.57);
  float kW = smoothstep(0.3, 0.7, kNoise(vMapUv * 0.27));
  vec4 sampledDiffuseColor = mix(texture2D(map, vMapUv), texture2D(map, kB), kW);
  ${inv ? `sampledDiffuseColor.rgb = kInvTone(sampledDiffuseColor.rgb) * vec3(${EXACT_REF.join(', ')});` : ''}
  sampledDiffuseColor.rgb *= 0.93 + 0.14 * kNoise(vMapUv * 0.05 + 7.0);
  diffuseColor *= sampledDiffuseColor;
#endif`);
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
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aE; attribute float aSoft; varying vec4 vE; varying float vSoft;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = aE; vSoft = aSoft;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec4 vE; varying float vSoft;
float sH(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }
float sN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sH(i), sH(i + vec2(1.0, 0.0)), f.x), mix(sH(i + vec2(0.0, 1.0)), sH(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  float lat = vE.x, hw = vE.y, s = vE.z, F = clamp(hw * 0.6, 1.2, 4.5), side = lat >= 0.0 ? 1.0 : -1.0;
  // حافة متعرّجة: تموّج كبير بطيء + صغير سريع، مختلف على كل جانب
  float wob = (sN(vec2(s * 0.16, side * 7.0)) - 0.5) * F * 1.25 + (sN(vec2(s * 0.9, side * 3.0 + 11.0)) - 0.5) * F * 0.55;
  float d = abs(lat) - hw - wob;
  float a = 1.0 - smoothstep(-F * 1.05, F * 0.85, d);
  float blot = sN(vec2(s, lat) * 0.85) * 0.65 + sN(vec2(s, lat) * 2.6) * 0.35;           // بقع: رمل الأرض يزحف على الطريق والعكس
  float g = sN(vec2(s, lat) * 6.0) * 0.6 + sH(floor(vec2(s, lat) * 24.0)) * 0.4;         // حبيبات متناثرة عند الحافة
  float mid = 1.0 - abs(a * 2.0 - 1.0);
  a = smoothstep(0.08, 0.92, a + (blot - 0.5) * 1.0 * mid + (g - 0.5) * 0.4 * mid);
  float e = vE.w + (sN(vec2(lat * 0.5, 3.0)) - 0.5) * F;                                  // ذوبان نهايتي الطريق
  a *= smoothstep(0.0, F * 1.3, e);
  ${ruts ? `// مسارا العجلات: خطّان مضغوطان أغمق، يتمايلان قليلاً
  float pairs = hw > 3.2 ? 2.0 : 1.0, rr = 1.0;
  for (int k = 0; k < 2; k++) {
    if (float(k) >= pairs) break;
    float c = pairs > 1.5 ? (k == 0 ? hw * 0.48 : -hw * 0.48) : 0.0;
    c += (sN(vec2(s * 0.07, float(k) * 5.0)) - 0.5) * 0.7;
    for (int t = 0; t < 2; t++) { float o = c + (t == 0 ? 0.85 : -0.85); rr *= 1.0 - 0.2 * (1.0 - smoothstep(0.08, 0.45, abs(lat - o))) * (0.75 + 0.5 * sN(vec2(s * 0.6, o))); }
  }
  diffuseColor.rgb *= mix(1.0, rr, vSoft);` : ''}
  diffuseColor.a *= mix(1.0, a, vSoft);
}`);
  };
}
/** خامة بألوان الرؤوس (الأجسام الجاهزة ودعامات الطرق) */
export function vertexMat(side = THREE.FrontSide) {
  return get('v|' + side, () => new THREE.MeshLambertMaterial({ vertexColors: true, side }));
}
export function tintMat(hex) {
  return get('t|' + hex, () => new THREE.MeshLambertMaterial({ vertexColors: true, color: color(hex).clone() }));
}
export function glowMat() {
  return get('glow', () => new THREE.MeshBasicMaterial({ vertexColors: true }));
}
export function lineMat(yellow) {
  return get(yellow ? 'marksY' : 'marks', () => {
    const m = new THREE.MeshLambertMaterial({ color: yellow ? 0xdcb12c : 0xe4e2da });
    m.polygonOffset = true; m.polygonOffsetFactor = -4; m.polygonOffsetUnits = -16; return m;
  });
}
export function basicMat(hex, opts = {}) {
  return get('b|' + hex + JSON.stringify(opts), () => new THREE.MeshBasicMaterial({ color: color(hex).clone(), ...opts }));
}
