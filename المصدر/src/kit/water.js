// الماء: سطح شفاف واقعي على هيئة ماء البحر الصافي في صور المستخدم — يعكس السماء بحسب زاوية النظر، ويُرى قاعه الرملي من خلاله
// (فيروزياً في الضحل ثم أزرق كلما عمق)، وعلى القاع شبكة ضوء متحركة، وعلى السطح تموّجات وبريق شمس، وعند الشاطئ يرقّ حتى تُرى
// الأرض المجاورة من تحته (تداخل طبيعي) وزبد خفيف. ومع «أمواج الشاطئ» يتقدّم الماء على اليابسة ثم ينحسر ويترك الرمل مبتلّاً.
import * as THREE from 'three';
import { SKY_GLSL } from './skyglsl.js';
import { INV_GLSL, layerUnits } from './materials.js';
import { WATER_OUT, WAVE_AMP } from './terrain.js';

const V3 = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) });
/** قيم مشتركة بين كل مساحات الماء؛ البيئة (Env) تملؤها: الوقت والإضاءة والضباب، وقيم السماء نفسها لينعكس عليه ما في السماء */
export const WATER_U = {
  uTime: { value: 0 }, uExpo: { value: 1 }, uSun: V3(0.4, 0.8, 0.45), uSunCol: V3(2.6, 2.5, 2.3), uAmb: V3(1, 1, 1), uLight: V3(2.9, 2.9, 2.9), uFogC: V3(0.62, 0.67, 0.74), uFog: { value: new THREE.Vector2(450, 2300) }, uWaterTex: { value: null },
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

const W_VERT = `
varying vec3 vW; varying vec2 vL; varying vec2 vUv2;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vL = position.xz; vUv2 = uv; gl_Position = projectionMatrix * viewMatrix * w; }`;
const CS = THREE.ShaderChunk.colorspace_fragment ? 'colorspace' : 'encodings';
const W_FRAG = `
${SKY_GLSL}
${INV_GLSL}
uniform sampler2D uWaterTex; uniform float uTime; uniform float uExpo; uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uAmb; uniform vec3 uLight; uniform vec3 uFogC; uniform vec2 uFog;
uniform vec4 uArea;   // نصف العرض، نصف العمق (الطول)، العمق الأقصى، عرض الشاطئ
uniform vec3 uMode;   // الشكل (0 مستطيل · 1 دائرة · 2 شريط طريق) · ارتفاع موجة الشاطئ (0 = بلا أمواج) · مقاس بلاطة الطريق
uniform vec3 uTint;   // لون الماء العميق
uniform float uWob;   // تعرّج الشاطئ (طريق الماء الناعم الأطراف)
varying vec3 vW; varying vec2 vL; varying vec2 vUv2;
vec3 kLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
void main() {
  float e;
  if (uMode.x > 1.5) { float ac = vUv2.x * uMode.z, sv = vUv2.y * uMode.z; e = min(ac, 2.0 * uArea.x - ac);
    if (uWob > 0.0) e += ((texture2D(uWaterTex, vec2(sv * 0.011, ac > uArea.x ? 0.31 : 0.77)).b - 0.5) * 1.6 + (texture2D(uWaterTex, vec2(sv * 0.05, ac > uArea.x ? 0.53 : 0.19)).b - 0.5) * 0.7) * uWob; }
  else if (uMode.x > 0.5) e = (1.0 - length(vL / uArea.xy)) * min(uArea.x, uArea.y);
  else e = min(uArea.x - abs(vL.x), uArea.y - abs(vL.y));
  float tt = clamp(e / uArea.w, 0.0, 1.0), bed = e > 0.0 ? uArea.z * tt * tt * (3.0 - 2.0 * tt) : e * ${WATER_OUT.toFixed(5)};
  vec2 p = vW.xz;
  // أمواج الشاطئ: منسوب الماء يرتفع سريعاً ثم ينحسر على مهل، وتوقيته يختلف من موضع لآخر على طول الشاطئ
  float surge = 0.0, rise = 0.0, sph = 0.0, crest = 0.0, ph0 = 0.0;
  if (uMode.y > 0.0) {
    ph0 = texture2D(uWaterTex, p * 0.0033).b * 1.6 + (p.x - p.y) * 0.0017;          // توقيت الموجة يختلف قليلاً على طول الشاطئ
    sph = fract(uTime / 8.0 + ph0);                                                   // دورة موجة كل 8 ثوانٍ عند خط الشاطئ
    surge = uMode.y * (sph < 0.25 ? smoothstep(0.0, 0.25, sph) : 1.0 - smoothstep(0.25, 1.0, sph)); rise = sph < 0.25 ? 1.0 : 0.0;
    // الموجات القادمة: خطوط تتقدّم نحو الشاطئ (طولها 13 م) وتصل إليه في لحظة بدء المدّ نفسها
    float f = fract(uTime / 8.0 + ph0 + max(e, 0.0) / 13.0), dc = min(f, 1.0 - f);
    crest = smoothstep(0.07, 0.0, dc) + 0.45 * smoothstep(0.0, 0.02, f) * smoothstep(0.2, 0.03, f);   // القمّة، وزبد يتخلّف وراءها
  }
  float h = bed + surge;
  if (h <= 0.0) {                                   // يابسة: إن كانت الموجة تبلغها فرملها مبتلّ داكن (أدكن قرب الماء وبُعيد انحسار الموجة)
    float wet = bed + uMode.y; if (wet <= 0.0) discard;
    float dk = smoothstep(0.0, 0.3 * uMode.y, wet) * (0.2 + 0.12 * (1.0 - sph)) * smoothstep(0.0, 0.03, -h + 0.03);
    gl_FragColor = vec4(0.0, 0.0, 0.0, dk); return;
  }
  vec3 V = normalize(cameraPosition - vW); float dist = length(cameraPosition - vW);
  float calm = smoothstep(0.0, 0.3, h), amp = mix(1.0, 0.3, smoothstep(40.0, 320.0, dist)) * (0.3 + 0.7 * calm);
  vec4 a = texture2D(uWaterTex, p * 0.105 + uTime * vec2(0.021, 0.013));
  vec4 b = texture2D(uWaterTex, p * 0.041 - uTime * vec2(0.009, 0.014) + 0.37);
  vec4 c = texture2D(uWaterTex, p * 0.29 + uTime * vec2(-0.03, 0.041) + 0.71);
  vec4 f4 = texture2D(uWaterTex, p * 0.83 + uTime * vec2(0.06, -0.047) + 0.13);              // تموّجات دقيقة تظهر قرب الناظر فتتكسّر عليها أشعة الشمس بريقاً صغيراً
  float near = 1.0 - smoothstep(6.0, 40.0, dist);
  vec2 sl = ((a.rg - 0.5) * (1.0 - 0.45 * near) + (b.rg - 0.5) * 1.5 * (1.0 - 0.35 * near) + (c.rg - 0.5) * (0.55 + 0.5 * near) + (f4.rg - 0.5) * 0.9 * near) * amp;
  vec3 n = normalize(vec3(-sl.x * 0.5, 1.0, -sl.y * 0.5));
  float cosV = clamp(dot(n, V), 0.0, 1.0), F = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
  vec3 R = reflect(-V, n); R.y = abs(R.y);
  vec3 refl = kInvTone(min(kLin(kSky(normalize(R))), vec3(0.72))) * 0.6 / uExpo;   // (قرص الشمس في الصورة لا ينعكس وهجاً أبيض؛ بريقها من ضوء الشمس نفسه)      // السماء المنعكسة بلونها في الصورة تماماً
  vec3 Hh = normalize(uSun + V); float nh = max(dot(n, Hh), 0.0);
  vec3 spec = uSunCol * (pow(nh, 900.0) * 16.0 + pow(nh, 140.0) * 0.35 * (1.0 - 0.75 * near)) * step(0.02, uSun.y) * mix(1.0, 0.02, smoothstep(30.0, 200.0, dist));      // بريق الشمس يخفت مع البعد فلا يبيضّ الماء البعيد كله
  // ما تحت السطح: القاع (رمل وصخور داكنة) مضاءً بشبكة الضوء، يبهت ويزرقّ مع طول مسار الضوء في الماء
  float cosT = sqrt(1.0 - (1.0 - cosV * cosV) / 1.77), path = h / max(cosT, 0.35);
  vec2 q = p - V.xz / max(V.y, 0.3) * h * 0.55 + n.xz * h * 0.6;
  float nb = texture2D(uWaterTex, q * 0.017 + 0.2).b, nb2 = texture2D(uWaterTex, q * 0.083 + 0.6).b;
  vec3 sand = mix(vec3(0.44, 0.40, 0.29), vec3(0.17, 0.19, 0.13), smoothstep(0.52, 0.70, nb) * 0.55 * (1.0 - smoothstep(50.0, 220.0, dist) * 0.6)) * (0.85 + 0.3 * nb2);   // رمل القاع وبقع صخرية تخفت مع البعد
  float ca = min(texture2D(uWaterTex, q * 0.17 + uTime * vec2(0.021, 0.012)).a, texture2D(uWaterTex, q * 0.135 - uTime * vec2(0.014, 0.02) + 0.43).a);
  ca *= 1.0 - smoothstep(60.0, 220.0, dist);                                                   // شبكة الضوء تخفت مع البعد (لا تتحوّل إلى ضجيج)
  vec3 bedLit = sand * (uAmb + uSunCol * max(uSun.y, 0.0) * (0.5 + 2.4 * ca * exp(-h * 0.4)));
  vec3 T = exp(-vec3(0.58, 0.12, 0.072) * path), deep = uTint * uLight;
  float Abed = smoothstep(0.10, 0.75, h);
  vec3 under = Abed * bedLit * T + deep * (1.0 - T);
  vec3 Cpm = F * refl + (1.0 - F) * under + spec;
  float alpha = 1.0 - (1.0 - F) * (1.0 - Abed) * dot(T, vec3(0.3333));
  alpha += (1.0 - alpha) * 0.16;                     // الأرض المرئية تحت الماء الرقيق مبتلّة أدكن قليلاً
  // الزبد: خيط متقطع عند حدّ الماء، وأكثف على جبهة الموجة المتقدمة
  float fn = texture2D(uWaterTex, p * 0.21 + uTime * vec2(0.03, -0.02)).b * 0.6 + texture2D(uWaterTex, p * 0.57 - uTime * vec2(0.02, 0.05)).b * 0.4;
  float foam = smoothstep(0.12, 0.0, h) * smoothstep(0.40, 0.62, fn) * 0.85;
  foam = max(foam, rise * smoothstep(0.24, 0.02, h) * smoothstep(0.30, 0.55, fn));
  foam = max(foam, crest * smoothstep(1.3, 0.3, h) * smoothstep(0.02, 0.15, h) * smoothstep(0.25, 0.6, fn) * 0.95);   // الموجة تنكسر زبداً أبيض في الماء الضحل
  foam = max(foam, (1.0 - rise) * uMode.y * 2.0 * smoothstep(0.10, 0.0, h) * smoothstep(0.52, 0.7, fn));
  Cpm = mix(Cpm, vec3(0.80) * uLight, foam); alpha = mix(alpha, 1.0, foam);
  float edge = smoothstep(0.0, 0.03, h); Cpm *= edge; alpha *= edge;
  gl_FragColor = vec4(Cpm / max(alpha, 0.02), 1.0);
  #include <tonemapping_fragment>
  #include <${CS}_fragment>
  vec3 o = mix(gl_FragColor.rgb, uFogC, smoothstep(uFog.x, uFog.y, dist));
  gl_FragColor = vec4(o * alpha, alpha);
}`;

/** مادة سطح الماء. o: { hw, hd, depth, beach, shape: 0 مستطيل | 1 دائرة | 2 شريط طريق, waves, tile, color, layer (ترتيب المساحة) } */
export function waterMaterial(o) {
  if (!WATER_U.uWaterTex.value) WATER_U.uWaterTex.value = makeWaterTex();
  const tint = new THREE.Vector3(0.01, 0.085, 0.17);
  if (o.color) { const k = new THREE.Color(o.color); tint.set(k.r * 0.3, k.g * 0.3, k.b * 0.3); }      // لون خاص: يصبغ الماء العميق
  return new THREE.ShaderMaterial({
    uniforms: { ...WATER_U, uWob: { value: o.wob || 0 }, uArea: { value: new THREE.Vector4(o.hw, o.hd || 1, o.depth, o.beach) }, uMode: { value: new THREE.Vector3(o.shape || 0, o.waves ? WAVE_AMP : 0, o.tile || 1) }, uTint: { value: tint } },
    vertexShader: W_VERT, fragmentShader: W_FRAG, transparent: true, depthWrite: false, fog: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: layerUnits(o.layer),   // في طبقته كأي مساحة أو طريق
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
}
