// الماء: سطح شفاف واقعي على هيئة ماء البحر الصافي في صور المستخدم — يعكس السماء بحسب زاوية النظر، ويُرى قاعه الرملي من خلاله
// (فيروزياً في الضحل ثم أزرق كلما عمق)، وعلى القاع شبكة ضوء متحركة، وعلى السطح تموّجات وبريق شمس، وعند الشاطئ يرقّ حتى تُرى
// الأرض المجاورة من تحته (تداخل طبيعي) وزبد خفيف. ومع «أمواج الشاطئ» يتقدّم الماء على اليابسة ثم ينحسر ويترك الرمل مبتلّاً.
import * as THREE from 'three';
import { SKY_GLSL } from './skyglsl.js';
import { INV_GLSL, layerUnits, eraseUniforms, ERASE_GLSL } from './materials.js';
import { WATER_OUT, WAVE_AMP } from './terrain.js';

const V3 = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) });
/** قيم مشتركة بين كل مساحات الماء؛ البيئة (Env) تملؤها: الوقت والإضاءة والضباب، وقيم السماء نفسها لينعكس عليه ما في السماء */
export const WATER_U = {
  uTime: { value: 0 }, uExpo: { value: 1 }, uSun: V3(0.4, 0.8, 0.45), uSunCol: V3(2.6, 2.5, 2.3), uAmb: V3(1, 1, 1), uLight: V3(2.9, 2.9, 2.9), uFogC: V3(0.62, 0.67, 0.74), uFog: { value: new THREE.Vector2(1 / 7000, 0) }, uWaterTex: { value: null },
  uTop: V3(0.1, 0.3, 0.6), uMid: V3(0.3, 0.5, 0.8), uHor: V3(0.7, 0.8, 0.9), uLit: V3(1, 1, 1), uShade: V3(0.6, 0.65, 0.73), uPano: { value: null }, uCloud: { value: null }, uRot: { value: 0 }, uPhoto: { value: 0 }, uReady: { value: 0 }, uCop: { value: 1 }, uVeil: { value: 0 },
};

// خامة الماء (256×256 تتكرر بلا فواصل): R،G ميل السطح · B الارتفاع (ضجيج ناعم) · A شبكة الضوء على القاع
function makeWaterTex() {
  const N = 256, H = new Float32Array(N * N); let s = 20261; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, comps = [];
  for (let i = 0; i < 30; i++) { let kx, ky, k; do { kx = Math.round((R() * 2 - 1) * 13); ky = Math.round((R() * 2 - 1) * 13); k = Math.hypot(kx, ky); } while (k < 2.5 || k > 13.5); comps.push([kx, ky, R() * 6.2832, 1 / Math.pow(k, 1.1)]); }
  let mx = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let h = 0; for (const c of comps) h += c[3] * Math.sin((c[0] * x + c[1] * y) * 6.2832 / N + c[2]); H[y * N + x] = h; mx = Math.max(mx, Math.abs(h)); }
  const at = (x, y) => H[((y + N) % N) * N + ((x + N) % N)], SX = new Float32Array(N * N), SY = new Float32Array(N * N); let ms = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x; SX[i] = at(x + 1, y) - at(x - 1, y); SY[i] = at(x, y + 1) - at(x, y - 1); ms = Math.max(ms, Math.abs(SX[i]), Math.abs(SY[i])); }
  // شبكة الضوء: كل نقطة من السطح تكسر الضوء فيقع على القاع مزاحاً بقدر ميلها؛ حيث تتجمع الأشعة تظهر الخيوط المضيئة
  const C = new Float32Array(N * N), Dk = 11 / ms;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, tx = x + SX[i] * Dk, ty = y + SY[i] * Dk, x0 = Math.floor(tx), y0 = Math.floor(ty), fx = tx - x0, fy = ty - y0;
    const put = (X, Y, w) => { C[((Y % N + N) % N) * N + ((X % N + N) % N)] += w; };
    put(x0, y0, (1 - fx) * (1 - fy)); put(x0 + 1, y0, fx * (1 - fy)); put(x0, y0 + 1, (1 - fx) * fy); put(x0 + 1, y0 + 1, fx * fy);
  }
  const C2 = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let a = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) a += C[((y + j + N) % N) * N + ((x + i + N) % N)] * (i === 0 && j === 0 ? 4 : (i === 0 || j === 0 ? 2 : 1)); C2[y * N + x] = a / 16; }
  const d = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) { d[i * 4] = 127.5 + 127.5 * SX[i] / ms; d[i * 4 + 1] = 127.5 + 127.5 * SY[i] / ms; d[i * 4 + 2] = 127.5 + 127.5 * H[i] / mx; d[i * 4 + 3] = Math.min(255, Math.pow(Math.max(0, C2[i] - 0.55) / 2.6, 0.85) * 255); }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// خامة الزبد (256×256 تتكرر بلا فواصل): شبكات خلايا كزبد البحر الحقيقي — R،G،B بُعد كل نقطة عن أقرب حدّ خلية في ثلاث شبكات
// (خشنة ومتوسطة ودقيقة)، فالخيوط البيضاء حيث يقلّ البُعد، ويُتحكّم في سُمكها لتتفكك الرغوة وتتخرّق مع الوقت · A فقاعات صغيرة متفرقة
function makeFoamTex() {
  const N = 256, d = new Uint8Array(N * N * 4); let s = 77123; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const layer = (cells, ch) => {
    const P = []; for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) P.push([(i + 0.1 + 0.8 * R()) / cells, (j + 0.1 + 0.8 * R()) / cells]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N, v = (y + 0.5) / N, ci = Math.floor(u * cells), cj = Math.floor(v * cells); let f1 = 9, f2 = 9;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        let ii = ci + di, jj = cj + dj, ox = 0, oy = 0;
        if (ii < 0) { ii += cells; ox = -1; } else if (ii >= cells) { ii -= cells; ox = 1; }
        if (jj < 0) { jj += cells; oy = -1; } else if (jj >= cells) { jj -= cells; oy = 1; }
        const p = P[jj * cells + ii], dx = p[0] + ox - u, dy = p[1] + oy - v, dd = dx * dx + dy * dy;
        if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) f2 = dd;
      }
      d[(y * N + x) * 4 + ch] = Math.min(255, (Math.sqrt(f2) - Math.sqrt(f1)) * cells * 255);
    }
  };
  layer(7, 0); layer(13, 1); layer(26, 2);
  for (let i = 0; i < 900; i++) {                                   // فقاعات: دوائر صغيرة بحافة بيضاء
    const cx = R() * N, cy = R() * N, r = 0.8 + R() * R() * 3.2;
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const k = Math.abs(Math.hypot(x - cx, y - cy) - r * 0.75), a = Math.max(0, 1 - k / Math.max(0.7, r * 0.35)), j = ((((y % N) + N) % N) * N + (((x % N) + N) % N)) * 4 + 3;
      d[j] = Math.min(255, d[j] + a * 230);
    }
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
let _foam = null;
/** خامة الزبد المشتركة (للأمواج والنهر وزبد العجلات) */
export function foamTexture() { return _foam || (_foam = makeFoamTex()); }

const W_VERT = `
varying vec3 vW; varying vec2 vL; varying vec2 vUv2;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vL = position.xz; vUv2 = uv; gl_Position = projectionMatrix * viewMatrix * w; }`;
const CS = THREE.ShaderChunk.colorspace_fragment ? 'colorspace' : 'encodings';
const W_FRAG = `
${SKY_GLSL}
${INV_GLSL}
uniform sampler2D uWaterTex; uniform sampler2D uFoam; uniform float uTime; uniform float uExpo; uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uAmb; uniform vec3 uLight; uniform vec3 uFogC; uniform vec2 uFog;
uniform vec4 uArea;   // نصف العرض، نصف العمق (الطول)، العمق الأقصى، عرض الشاطئ
uniform vec3 uMode;   // الشكل (0 مستطيل · 1 دائرة · 2 شريط طريق) · ارتفاع موجة الشاطئ (0 = بلا أمواج) · مقاس بلاطة الطريق
uniform vec3 uTint;   // لون الماء العميق
uniform float uWob;   // تعرّج الشاطئ (طريق الماء الناعم الأطراف)
uniform float uFlow;  // سرعة جريان النهر (طريق الماء) بالمتر في الثانية، من أول نقطة إلى آخرها
varying vec3 vW; varying vec2 vL; varying vec2 vUv2;
#ifdef K_ERASE
uniform sampler2D uEr; uniform vec4 uErO;
#endif
vec3 kLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
// خيوط الزبد من شبكتين: w سُمكها (يقلّ فتتخرّق الرغوة وتتفكك)
float lace(vec2 uv, float w) { vec4 t = texture2D(uFoam, uv); return max(smoothstep(w, w * 0.3, t.r), 0.7 * smoothstep(w * 0.75, w * 0.22, t.g)); }
// منسوب موجة الشاطئ خلال دورتها: يعلو سريعاً ثم ينحسر على مهل
float swash(float ph) { return ph < 0.22 ? smoothstep(0.0, 0.22, ph) : 1.0 - smoothstep(0.22, 1.0, ph); }
// تموّجات السطح: ميله من أربع طبقات (q بالمتر)
vec2 ripple(vec2 q, float near, float amp, float tk) {
  vec4 a = texture2D(uWaterTex, q * 0.105 + uTime * tk * vec2(0.021, 0.013));
  vec4 b = texture2D(uWaterTex, q * 0.041 - uTime * tk * vec2(0.009, 0.014) + 0.37);
  vec4 c = texture2D(uWaterTex, q * 0.29 + uTime * tk * vec2(-0.03, 0.041) + 0.71);
  vec4 f4 = texture2D(uWaterTex, q * 0.83 + uTime * tk * vec2(0.06, -0.047) + 0.13);              // تموّجات دقيقة قرب الناظر يتكسّر عليها بريق الشمس
  return ((a.rg - 0.5) * (1.0 - 0.45 * near) + (b.rg - 0.5) * 1.5 * (1.0 - 0.35 * near) + (c.rg - 0.5) * (0.55 + 0.5 * near) + (f4.rg - 0.5) * 0.9 * near) * amp;
}
void main() {
#ifdef K_ERASE
  { vec2 vErW = vW.xz; ERASE_BLOCK }
#endif
  float e; vec2 sp, sd;              // e: البعد إلى داخل الماء من خطّ الشاطئ · sp: موضع محلي بالمتر (للزبد والجريان) · sd: اتجاه اليابسة فيه
  if (uMode.x > 1.5) { float ac = vUv2.x * uMode.z, sv = vUv2.y * uMode.z; e = min(ac, 2.0 * uArea.x - ac);
    if (uWob > 0.0) e += ((texture2D(uWaterTex, vec2(sv * 0.011, ac > uArea.x ? 0.31 : 0.77)).b - 0.5) * 1.6 + (texture2D(uWaterTex, vec2(sv * 0.05, ac > uArea.x ? 0.53 : 0.19)).b - 0.5) * 0.7) * uWob;
    sp = vec2(ac, sv); sd = vec2(ac > uArea.x ? 1.0 : -1.0, 0.0); }
  else if (uMode.x > 0.5) { e = (1.0 - length(vL / uArea.xy)) * min(uArea.x, uArea.y); sp = vL; sd = normalize(vL / (uArea.xy * uArea.xy) + 1e-6); }
  else { float ex = uArea.x - abs(vL.x), ez = uArea.y - abs(vL.y); e = min(ex, ez); sp = vL; sd = ex < ez ? vec2(sign(vL.x), 0.0) : vec2(0.0, sign(vL.y)); }
  float tt = clamp(e / uArea.w, 0.0, 1.0), bed = e > 0.0 ? uArea.z * tt * tt * (3.0 - 2.0 * tt) : e * ${WATER_OUT.toFixed(5)};
  vec2 p = vW.xz;
  vec3 V = normalize(cameraPosition - vW); float dist = length(cameraPosition - vW);
  // أمواج الشاطئ كالبحر الحقيقي: دورتان (8 ث و11.3 ث) تتفاوتان على طول الشاطئ فتأتي الموجات مجموعاتٍ متفاوتة، تندفع الطبقة الرقيقة على الرمل
  // بحافة بيضاء فقاعية متعرّجة وخلفها شبكة زبد، ثم تنحسر والزبد يتخرّق ويرجع معها، ويبقى الرمل مبلولاً لامعاً عليه بقايا فقاعات
  float surge = 0.0, rise = 0.0, age = 1.0, crest = 0.0, ph0 = 0.0;
  if (uMode.y > 0.0) {
    ph0 = texture2D(uWaterTex, p * 0.0033).b * 1.6 + (p.x - p.y) * 0.0017;
    float ph1 = texture2D(uWaterTex, p * 0.0021 + 0.5).b * 2.3 + (p.x + p.y) * 0.0011;
    float a1 = fract(uTime / 8.0 + ph0), a2 = fract(uTime / 11.3 + ph1), s1 = swash(a1), s2 = 0.62 * swash(a2);
    if (s1 >= s2) { surge = s1; rise = step(a1, 0.22); age = a1; } else { surge = s2; rise = step(a2, 0.22); age = a2; }
    surge *= uMode.y;
    float f = fract(uTime / 8.0 + ph0 + max(e, 0.0) / 13.0), dc = min(f, 1.0 - f);              // القمم القادمة تصل إلى الشاطئ مع بدء المدّ
    crest = smoothstep(0.06, 0.0, dc) + 0.5 * smoothstep(0.0, 0.02, f) * smoothstep(0.22, 0.03, f);
  }
  float h = bed + surge;
  vec2 fuv = sp * 0.3 - sd * (surge / ${WATER_OUT.toFixed(5)}) * 0.3;          // الزبد يتحرك مع الماء: يتقدّم مع الموجة على الرمل ثم يرجع معها
  vec2 td = vec2(-sd.y, sd.x);                                                      // على طول الشاطئ
  vec2 fsw = vec2(dot(sp, td) * 0.3, (dot(sp, sd) - surge / ${WATER_OUT.toFixed(5)}) * 0.11);   // زبد الموجة: خيوطه ممدودة باتجاه اندفاع الماء وانحساره
  float fn = texture2D(uWaterTex, p * 0.21 + uTime * vec2(0.03, -0.02)).b * 0.6 + texture2D(uWaterTex, p * 0.57 - uTime * vec2(0.02, 0.05)).b * 0.4;
  vec3 Cpm; float alpha;
  if (h <= 0.0) {                                   // يابسة: إن بلغتها الموجة فرملها مبتلّ داكن لامع، وعليه بقايا فقاعات بُعيد الانحسار
    float wet = bed + uMode.y; if (wet <= 0.0) discard;
    float wk = smoothstep(0.0, 0.3 * uMode.y, wet), fresh = 1.0 - smoothstep(0.2, 0.95, age);
    float dk = wk * (0.2 + 0.12 * fresh) * smoothstep(0.0, 0.03, -h + 0.03);
    vec3 R = reflect(-V, vec3(0.0, 1.0, 0.0)); float Fw = 0.02 + 0.98 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
    vec3 refl = kInvTone(min(kLin(kSky(normalize(R))), vec3(0.72))) * 0.6 / uExpo;
    float bub = smoothstep(0.45, 0.85, texture2D(uFoam, fsw * 1.6).a) * wk * fresh * 0.5 * (1.0 - smoothstep(30.0, 90.0, dist));
    Cpm = refl * Fw * wk * fresh * 0.55 + vec3(0.8) * uLight * bub; alpha = clamp(dk + bub, 0.0, 1.0);
  } else {
    float calm = smoothstep(0.0, 0.3, h), amp = mix(1.0, 0.3, smoothstep(40.0, 320.0, dist)) * (0.3 + 0.7 * calm), near = 1.0 - smoothstep(6.0, 40.0, dist);
    // النهر: التموّجات تجري على طوله (أسرع في وسطه وأبطأ عند ضفّتيه)، بطوري جريان يتعاقبان فلا تتمدد الخامة
    float flow = 0.0, fa = 0.0;
    if (uMode.x > 1.5 && uFlow > 0.0) flow = uFlow * (0.35 + 0.65 * max(0.0, 1.0 - pow(sp.x / uArea.x - 1.0, 2.0)));
    vec2 sl;
    if (flow > 0.0) {
      fa = fract(uTime * 0.2); float fb = fract(uTime * 0.2 + 0.5), wa = 1.0 - abs(1.0 - 2.0 * fa);
      sl = mix(ripple(sp - vec2(0.0, flow * fb * 5.0), near, amp, 0.3), ripple(sp - vec2(0.0, flow * fa * 5.0) + 0.5, near, amp, 0.3), wa);
    } else sl = ripple(p, near, amp, 1.0);
    vec3 n = normalize(vec3(-sl.x * 0.5, 1.0, -sl.y * 0.5));
    float cosV = clamp(dot(n, V), 0.0, 1.0), F = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
    vec3 R = reflect(-V, n); R.y = abs(R.y);
    vec3 refl = kInvTone(min(kLin(kSky(normalize(R))), vec3(0.72))) * 0.6 / uExpo;   // السماء المنعكسة بلونها في الصورة (قرص الشمس لا ينعكس وهجاً؛ بريقها من ضوئها)
    vec3 Hh = normalize(uSun + V); float nh = max(dot(n, Hh), 0.0);
    vec3 spec = uSunCol * (pow(nh, 900.0) * 16.0 + pow(nh, 140.0) * 0.35 * (1.0 - 0.75 * near)) * step(0.02, uSun.y) * mix(1.0, 0.02, smoothstep(30.0, 200.0, dist));
    // ما تحت السطح: القاع (رمل وصخور داكنة) مضاءً بشبكة الضوء، يبهت ويزرقّ مع طول مسار الضوء في الماء
    float cosT = sqrt(1.0 - (1.0 - cosV * cosV) / 1.77), path = h / max(cosT, 0.35);
    vec2 q = p - V.xz / max(V.y, 0.3) * h * 0.55 + n.xz * h * 0.6;
    float nb = texture2D(uWaterTex, q * 0.017 + 0.2).b, nb2 = texture2D(uWaterTex, q * 0.083 + 0.6).b;
    vec3 sand = mix(vec3(0.44, 0.40, 0.29), vec3(0.17, 0.19, 0.13), smoothstep(0.52, 0.70, nb) * 0.55 * (1.0 - smoothstep(50.0, 220.0, dist) * 0.6)) * (0.85 + 0.3 * nb2);
    float ca = min(texture2D(uWaterTex, q * 0.17 + uTime * vec2(0.021, 0.012)).a, texture2D(uWaterTex, q * 0.135 - uTime * vec2(0.014, 0.02) + 0.43).a);
    ca *= 1.0 - smoothstep(60.0, 220.0, dist);
    vec3 bedLit = sand * (uAmb + uSunCol * max(uSun.y, 0.0) * (0.5 + 2.4 * ca * exp(-h * 0.4)));
    vec3 T = exp(-vec3(0.58, 0.12, 0.072) * path), deep = uTint * uLight;
    float Abed = smoothstep(0.10, 0.75, h);
    vec3 under = Abed * bedLit * T + deep * (1.0 - T);
    Cpm = F * refl + (1.0 - F) * under + spec;
    alpha = 1.0 - (1.0 - F) * (1.0 - Abed) * dot(T, vec3(0.3333));
    alpha += (1.0 - alpha) * 0.16;                     // الأرض المرئية تحت الماء الرقيق مبتلّة أدكن قليلاً
    // الزبد: خيوط متشابكة عند حدّ الماء
    float foam = smoothstep(0.1, 0.0, h) * lace(fuv, 0.08 + 0.06 * fn) * 0.9;
    if (uMode.y > 0.0) {
      float sheet = smoothstep(0.28, 0.0, h) * smoothstep(0.1, -0.06, bed), wn = texture2D(uWaterTex, p * 0.9).b - 0.5;      // الطبقة الرقيقة فوق ما كان رملاً
      float pm = smoothstep(0.3, 0.72, texture2D(uWaterTex, p * 0.045 + vec2(0.0, uTime * 0.008)).b);                                // الزبد بقعٌ متفاوتة لا غطاء واحد
      float lead = rise + (1.0 - rise) * 0.6 * (1.0 - smoothstep(0.22, 0.45, age));
      float lip = lead * smoothstep(0.0, 0.004, h) * smoothstep(0.075 + 0.04 * wn, 0.0, h) * (0.8 + 0.2 * lace(fsw * 2.6, 0.45));   // حافة الماء المندفع: خيط أبيض فقاعي متعرّج
      lip = max(lip, lead * smoothstep(0.17, 0.04, h) * smoothstep(0.0, 0.01, h) * (0.55 * smoothstep(0.35, 0.8, texture2D(uFoam, fsw * 2.2).a) + 0.45 * lace(fsw * 1.6, 0.28)));   // وخلفها فقاعات كثيفة
      float net = lace(fsw, mix(0.13, 0.035, smoothstep(0.15, 0.95, age))) * sheet * (0.3 + 0.7 * pm) * mix(0.85, 0.4, smoothstep(0.25, 1.0, age));
      float br = crest * smoothstep(1.4, 0.35, h) * smoothstep(0.02, 0.2, h);                                                          // الموجة تنكسر في الضحل
      foam = max(foam, max(lip, max(net * 0.85, br * (0.5 + 0.5 * lace(p * 0.2 + uTime * 0.02, 0.22)))));
    }
    if (flow > 0.0) {                                   // النهر: خطوط زبد ممدودة تجري مع الماء، أكثر قرب الضفتين حيث يضطرب
      float st = lace(vec2(sp.x * 0.2, (sp.y - flow * uTime) * 0.05), 0.085) * 0.65 + lace(vec2(sp.x * 0.45 + 0.3, (sp.y - flow * uTime * 1.15) * 0.11), 0.07) * 0.45;
      float pr = smoothstep(0.25, 0.7, texture2D(uWaterTex, vec2(sp.x * 0.05, (sp.y - flow * uTime) * 0.02)).b);   // الزبد يجري بقعاً متقطعة
      foam = max(foam, st * (0.3 + 0.55 * smoothstep(2.5, 0.3, e)) * (0.35 + 0.65 * pr) * (1.0 - smoothstep(60.0, 220.0, dist)));
    }
    Cpm = mix(Cpm, vec3(0.82) * uLight, foam); alpha = mix(alpha, 1.0, foam);
    float edge = smoothstep(0.0, 0.03, h); Cpm *= edge; alpha *= edge;
  }
  gl_FragColor = vec4(Cpm / max(alpha, 0.02), 1.0);
  #include <tonemapping_fragment>
  #include <${CS}_fragment>
  vec3 o = mix(gl_FragColor.rgb, uFogC, 1.0 - exp(-uFog.x * uFog.x * dist * dist));   // الضباب الأُسّي نفسه
  gl_FragColor = vec4(o * alpha, alpha);
}`;

/** مادة سطح الماء. o: { hw, hd, depth, beach, shape: 0 مستطيل | 1 دائرة | 2 شريط طريق, waves, tile, color, layer (ترتيب المساحة), flow (جريان النهر م/ث) } */
export function waterMaterial(o) {
  if (!WATER_U.uWaterTex.value) WATER_U.uWaterTex.value = makeWaterTex();
  const tint = new THREE.Vector3(0.01, 0.085, 0.17);
  if (o.color) { const k = new THREE.Color(o.color); tint.set(k.r * 0.3, k.g * 0.3, k.b * 0.3); }      // لون خاص: يصبغ الماء العميق
  const er = o.erase ? eraseUniforms(o.erase) : null;
  return new THREE.ShaderMaterial({
    ...(er ? { defines: { K_ERASE: 1 } } : null),
    uniforms: { ...WATER_U, ...(er || {}), uFoam: { value: foamTexture() }, uFlow: { value: o.flow || 0 }, uWob: { value: o.wob || 0 }, uArea: { value: new THREE.Vector4(o.hw, o.hd || 1, o.depth, o.beach) }, uMode: { value: new THREE.Vector3(o.shape || 0, o.waves ? WAVE_AMP : 0, o.tile || 1) }, uTint: { value: tint } },
    vertexShader: W_VERT, fragmentShader: W_FRAG.replace('ERASE_BLOCK', ERASE_GLSL), transparent: true, depthWrite: false, fog: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: layerUnits(o.layer),   // في طبقته كأي مساحة أو طريق
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
}
