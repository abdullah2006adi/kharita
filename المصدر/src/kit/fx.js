// أثر الأرض الرخوة (الرمل): حين تسير عليها السيارة يندفع الرمل من خلف عجلاتها كذيل الديك،
// وتتطاير حبيباته، وتتمدد وراءها سحابة غبار ثم تتلاشى، وتبقى آثار الإطارات على الأرض.
// لون كل ذلك مأخوذ من لون الرمل نفسه ومن إضاءة المشهد، فيطابق الأرض التي خرج منها.
// يستعمله المحرّر في «جرّب الخريطة»، واللعبتان حين تُربطان بالخرائط.
import * as THREE from 'three';
import { GROUNDS } from './format.js';
import { invTone } from './materials.js';

const MAXP = 3600;                                       // أقصى عدد للجسيمات الحيّة
const MAXT = 2600;                                       // أقصى عدد لقطع آثار الإطارات
const CS = THREE.ShaderChunk.colorspace_fragment ? 'colorspace_fragment' : 'encodings_fragment';

// الأنواع: 0 حبيبات تُقذف وتسقط · 1 رذاذ رمل كثيف (ذيل الديك خلف العجلة) · 2 سحابة غبار تتمدد وتتلاشى
// iMisc = (نصف القطر بالمتر، الدوران أو البذرة، النوع، العمر من 0 إلى 1)
const P_VERT = `
attribute vec3 iPos; attribute vec4 iCol; attribute vec4 iMisc; attribute vec4 iVel;
uniform float uShutter; uniform float uPx; uniform vec3 uFocusV; uniform vec3 uCamVel;
varying vec2 vUv; varying vec4 vCol; varying vec4 vK; varying vec2 vDir; varying float vH; varying vec3 vWin;
void main(){
  vUv = position.xy; vCol = iCol; vK = vec4(iMisc.z, iMisc.y, iMisc.x, iMisc.w);
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  float size = iMisc.x, dist = max(-mv.z, 0.05);
  vec2 off;
  if (iMisc.z < 1.5) {                                   // الحبيبات والرذاذ تستطيل مع سرعتها أمام الكاميرا كما تلتقطها العين
    if (iMisc.z < 0.5) {                                 // الحبيبة البعيدة لا تصغر عن بكسل (حتى لا تومض) بل تبهت
      float k = max(1.0, 1.15 * dist / (size * uPx)); size *= k; vCol.a /= k;
    }
    vec3 vv = (viewMatrix * vec4(iVel.xyz - uCamVel, 0.0)).xyz; float sp = length(vv.xy);
    vec2 d = sp > 1e-4 ? vv.xy / sp : vec2(1.0, 0.0);
    float cap = iMisc.z < 0.5 ? 5.0 : 0.9, ex = min(sp * uShutter, size * cap), len = size + ex;
    off = d * position.x * len + vec2(-d.y, d.x) * position.y * size;
    vCol.a *= smoothstep(0.8, 3.6, dist) * (iMisc.z < 0.5 ? size / (size + ex * 0.5) : 1.0);
  } else {
    float c = cos(iMisc.y), s = sin(iMisc.y);
    off = mat2(c, -s, s, c) * position.xy * size;
    vCol.a *= smoothstep(1.0, 5.0, dist);   // السحابة تشفّ قرب الكاميرا حتى لا تحجب الرؤية
  }
  vDir = off / max(size, 1e-4); vH = iPos.y - iVel.w + off.y;
  // موضع هذا الرأس منسوباً إلى السيارة على الشاشة (بالمتر عند عمقها)، ليخفّ في المقطع ما يغطيها من جهة الكاميرا فتبقى ظاهرة
  bool cover = uFocusV.z < -0.5 && dist < 0.8 - uFocusV.z && iMisc.z > 0.5;
  vWin = vec3(cover ? ((mv.xy + off) * (-uFocusV.z / dist) - uFocusV.xy) / vec2(2.9, 1.5) : vec2(9.0), 0.0);
  mv.xy += off;
  gl_Position = projectionMatrix * mv;
}`;
const P_FRAG = `
uniform vec3 uLight; uniform vec3 uSunV; uniform sampler2D uNoise;
varying vec2 vUv; varying vec4 vCol; varying vec4 vK; varying vec2 vDir; varying float vH; varying vec3 vWin;
void main(){
  float r = length(vUv); if (r >= 1.0) discard;
  float a; vec3 col = vCol.rgb;
  if (vK.x < 0.5) { a = smoothstep(1.0, 0.45, r); }
  else if (vK.x < 1.5) {                                 // رذاذ محبَّب بحجم حبيبات ثابت في العالم، يتفرّق كلما ابتعد عن العجلة
    vec2 w = vUv * vK.z;
    float g = texture2D(uNoise, w * 0.95 + vec2(vK.y, vK.y * 1.7)).g * 0.62 + texture2D(uNoise, w * 0.42 + vec2(vK.y * 2.3, -vK.y)).r * 0.38;
    float th = mix(0.24, 0.58, vK.w);
    a = pow(smoothstep(1.0, 0.0, r), 1.1) * (0.25 * (1.0 - vK.w) + smoothstep(th, th + 0.22, g));
    col *= mix(vec3(0.77, 0.725, 0.66), vec3(1.07), smoothstep(0.0, 0.75, vK.w)) * (mix(0.86, 1.08, smoothstep(0.0, 1.5, vH)) + 0.4 * (g - 0.5));
    a *= smoothstep(-0.04, 0.12, vH);
  } else {                                               // سحابة ناعمة غير منتظمة الأطراف، أعلاها أفتح من أسفلها
    vec4 n = texture2D(uNoise, vUv * 0.19 + vec2(vK.y * 0.37, vK.y * 0.11));
    a = smoothstep(1.0, 0.25, r + (n.r - 0.5) * 0.85); a *= mix(a, 1.0, 0.45) * smoothstep(-0.05, 0.35, vH);
    // كل نفثة تُضاء ككرة: جانبها المقابل للشمس أفتح والآخر أغمق، فتظهر السحابة مجسّمة من أي زاوية
    float lit = dot(normalize(vec3(vDir + (n.gb - 0.5) * 0.6, 0.8)), uSunV);
    col *= (0.78 + 0.46 * smoothstep(-0.55, 0.9, lit) + 0.12 * (n.b - 0.5)) * mix(0.8, 1.06, smoothstep(0.0, 2.2, vH)) * mix(0.86, 1.04, smoothstep(0.0, 0.3, vK.w));
  }
  a = min(1.0, a * vCol.a) * mix(0.1, 1.0, smoothstep(0.6, 1.2, length(vWin.xy))); if (a < 0.004) discard;
  gl_FragColor = vec4(col * uLight, a);
  #include <tonemapping_fragment>
  #include <${CS}>
}`;
// آثار الإطارات: تُغمّق الأرض التي تحتها (ضرب لوني)، فيبقى ملمس الرمل ظاهراً تحت الأثر
// aSer = (الرقم التسلسلي، القوة، النوع: 0 أخدود في الرمل · 1 أثر أسود على الإسفلت) · aAc = اتجاه العرض (من اليسار إلى اليمين) في الأرض
const T_VERT = `
attribute vec2 aUv; attribute vec3 aSer; attribute vec2 aAc;
uniform float uHead; uniform float uMax;
varying vec2 vUv; varying float vFade; varying float vKind; varying vec2 vAc;
void main(){
  vUv = aUv; vKind = aSer.z; vAc = aAc;
  vFade = aSer.y * (1.0 - smoothstep(uMax * 0.8, uMax * 0.97, uHead - aSer.x));
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
// المزج «ضعف الضرب»: الناتج = 2 × لون الأثر × لون الأرض، فالقيمة 0.5 لا تغيّر شيئاً، وأقلّ منها تُغمّق وأكثر تُفتّح
// الأخدود: مقطع عرضي فيه حافتان مرتفعتان من الرمل المزاح وقاع غائر، يُضاء كسطح حقيقي بحسب اتجاه الشمس
const T_FRAG = `
uniform sampler2D uNoise; uniform vec3 uSun;
varying vec2 vUv; varying float vFade; varying float vKind; varying vec2 vAc;
float prof(float u, float v) {                                  // الارتفاع عبر الأثر (0 حافة الأثر · 1 الحافة الأخرى)
  float n = texture2D(uNoise, vec2(u * 0.35, v * 0.5)).g - 0.5;
  float groove = -0.55 * smoothstep(0.16, 0.36, u) * smoothstep(0.84, 0.64, u);
  float berm = 0.35 * (exp(-pow((u - 0.1) / 0.09, 2.0)) + exp(-pow((u - 0.9) / 0.09, 2.0)));
  float tread = 0.1 * smoothstep(0.35, 0.65, 0.5 + 0.5 * sin((v * 6.0 + abs(u - 0.5) * 1.6) * 6.2832)) * smoothstep(0.2, 0.4, u) * smoothstep(0.8, 0.6, u);
  return groove + berm + tread + n * 0.16;
}
void main(){
  float u = vUv.x, v = vUv.y, k;
  if (vKind > 0.5) {                                            // إسفلت: أثر مطاط أسود
    float e = smoothstep(0.0, 0.22, u) * smoothstep(1.0, 0.78, u);
    float tread = smoothstep(0.3, 0.7, 0.5 + 0.5 * sin((v * 5.5 + abs(u - 0.5) * 1.5) * 6.2832));
    k = 1.0 - e * (0.32 + 0.1 * tread + 0.12 * texture2D(uNoise, vec2(u * 0.3, v * 0.45)).g) * vFade;
  } else {                                                      // رمل: أخدود مضاء ومظلَّل
    float du = 0.04, slope = (prof(u + du, v) - prof(u - du, v)) / (2.0 * du) * 0.55;
    float sa = dot(uSun.xz, vAc), sy = max(uSun.y, 0.25);
    float lit = clamp(1.0 - slope * sa / sy * 0.9, 0.55, 1.35);  // الجدار المقابل للشمس يفتح، والآخر يظلم
    float ao = 1.0 - 0.07 * smoothstep(0.25, 0.5, 1.0 - abs(u - 0.5) * 2.0);
    float edge = smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.95, u);
    k = mix(1.0, lit * ao, vFade * edge);
  }
  gl_FragColor = vec4(vec3(0.5 * k), 1.0);
}`;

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

export class GroundFx {
  /**
   * scene: المشهد · opts.lightScale: 1/π للإضاءة الفيزيائية (الافتراضي في three الحديثة) أو 1 للقديمة
   * opts.quality: دالة تعيد معامل الكثافة (1 كامل، أقل للأجهزة الضعيفة). وفوق ذلك يخفّف الأثر نفسه تلقائياً إن بطؤ الرسم.
   * opts.aces: اجعله false إن كان الرسّام لا يستعمل منحنى ACES (فلا يُطبَّق معكوسه على لون الرمل المتطاير)
   */
  constructor(scene, opts = {}) {
    this.scene = scene; this.opts = opts; this.n = 0; this.auto = 1; this._ft = 0.016; this._tp = 0;
    this.lightScale = opts.lightScale === undefined ? 1 / Math.PI : opts.lightScale;
    this.noise = noiseTexture();
    // بيانات الجسيمات
    this.x = F(MAXP); this.y = F(MAXP); this.z = F(MAXP); this.vx = F(MAXP); this.vy = F(MAXP); this.vz = F(MAXP);
    this.age = F(MAXP); this.life = F(MAXP); this.s0 = F(MAXP); this.s1 = F(MAXP); this.rot = F(MAXP); this.vr = F(MAXP);
    this.kind = new Uint8Array(MAXP); this.cr = F(MAXP); this.cg = F(MAXP); this.cb = F(MAXP); this.a0 = F(MAXP);
    this.drag = F(MAXP); this.grav = F(MAXP); this.gy = F(MAXP);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const ia = (name, size) => { const a = new THREE.InstancedBufferAttribute(F(MAXP * size), size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.aPos = ia('iPos', 3); this.aCol = ia('iCol', 4); this.aMisc = ia('iMisc', 4); this.aVel = ia('iVel', 4);
    g.instanceCount = 0;
    this.pMat = new THREE.ShaderMaterial({ uniforms: { uLight: { value: new THREE.Vector3(1, 1, 1) }, uSunV: { value: new THREE.Vector3(0, 1, 0) }, uCamVel: { value: new THREE.Vector3() }, uFocusV: { value: new THREE.Vector3() }, uShutter: { value: 0.011 }, uPx: { value: 700 }, uNoise: { value: this.noise } }, vertexShader: P_VERT, fragmentShader: P_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.points = new THREE.Mesh(g, this.pMat); this.points.frustumCulled = false; this.points.renderOrder = 6; this.points.name = 'ground-fx';
    scene.add(this.points);
    // آثار الإطارات
    const tg = new THREE.BufferGeometry();
    this.tPos = new THREE.BufferAttribute(F(MAXT * 12), 3); this.tUv = new THREE.BufferAttribute(F(MAXT * 8), 2); this.tSer = new THREE.BufferAttribute(F(MAXT * 12), 3); this.tAc = new THREE.BufferAttribute(F(MAXT * 8), 2);
    for (const a of [this.tPos, this.tUv, this.tSer, this.tAc]) a.setUsage(THREE.DynamicDrawUsage);
    this.tSer.array.fill(-1e9);                          // (الرقم التسلسلي، القوة) لكل رأس
    tg.setAttribute('position', this.tPos); tg.setAttribute('aUv', this.tUv); tg.setAttribute('aSer', this.tSer); tg.setAttribute('aAc', this.tAc);
    const idx = new Uint16Array(MAXT * 6); for (let i = 0; i < MAXT; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    tg.setIndex(new THREE.BufferAttribute(idx, 1));
    this.tMat = new THREE.ShaderMaterial({ uniforms: { uHead: { value: 0 }, uMax: { value: MAXT }, uNoise: { value: this.noise }, uSun: { value: new THREE.Vector3(0.4, 0.8, 0.45) } }, vertexShader: T_VERT, fragmentShader: T_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 });
    this.tracks = new THREE.Mesh(tg, this.tMat); this.tracks.frustumCulled = false; this.tracks.renderOrder = 3; this.tracks.name = 'tyre-tracks';
    scene.add(this.tracks);
    this.head = 0; this.last = []; this.acc = []; this._cols = {}; this.wind = [0.35, 0.12]; this._cx = 0; this._cz = 0;
    this.sunDir = new THREE.Vector3(0.4, 0.8, 0.45).normalize(); this._cam = null;
  }

  /** يأخذ إضاءة المشهد (الشمس والسماء) ليكون لون الرمل المتطاير كلون الأرض المضاءة */
  setLight(env) {
    const c = new THREE.Color(0, 0, 0), t = new THREE.Color();
    if (env && env.sun) c.add(t.copy(env.sun.color).multiplyScalar(env.sun.intensity * Math.max(0, env.sunDir ? env.sunDir.y : 0.7)));
    if (env && env.hemi) c.add(t.copy(env.hemi.color).multiplyScalar(env.hemi.intensity));
    if (env && env.amb) c.add(t.copy(env.amb.color).multiplyScalar(env.amb.intensity));
    if (!env) c.setRGB(3, 3, 3);
    if (env && env.sunDir) this.sunDir.copy(env.sunDir).normalize();
    this.tMat.uniforms.uSun.value.copy(this.sunDir);
    this.pMat.uniforms.uLight.value.set(c.r, c.g, c.b).multiplyScalar(this.lightScale);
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
    this.cr[i] = c[0] * shade; this.cg[i] = c[1] * shade; this.cb[i] = c[2] * shade; this.a0[i] = a0; this.drag[i] = drag; this.grav[i] = grav; this.gy[i] = gy;
  }

  /**
   * عجلة تدور على سطح رخو. slot: رقم العجلة · (x,y,z): نقطة تماسّها بالأرض · (bx,bz): اتجاه قذف الرمل (وحدة، عادةً عكس اتجاه السيارة)
   * power: شدة الانزلاق والدفع من 0 إلى 1.6 · (cvx,cvz): سرعة السيارة · dt: زمن الإطار
   * (ox,oz) اختياري: اتجاه خارج السيارة عند هذه العجلة (وحدة)، فينفرج الرذاذ على الجانبين كأثر القارب · hex اختياري: لون التلوين الخاص للسطح
   * الرمل الذي ترفعه العجلة يخرج محمولاً بجزء من سرعة السيارة (يلتصق بالإطار ويسحبه الهواء خلفها)،
   * فيبقى الذيل ملتصقاً بالعجلة ثم يتخلّف عنها ويتمدد.
   */
  wheel(slot, key, x, y, z, bx, bz, power, cvx, cvz, dt, ox = 0, oz = 0, hex = null) {
    if (!this.loose(key) || power <= 0.02) return;
    const q = this._q(), p = Math.min(1.6, power), c = this._color(key, hex), v = Math.min(45, Math.hypot(cvx, cvz));
    const A = this.acc[slot] || (this.acc[slot] = [0, 0, 0]), sx = bz, sz = -bx, slip = 1 - 0.5 * Math.min(1, v / 25);
    this._cx = cvx; this._cz = cvz;
    // 1) ذيل الديك: رذاذ رمل كثيف يندفع للخلف وللأعلى ثم يسقط كالستارة
    A[1] += dt * (180 + 2.5 * v) * p * q;
    while (A[1] >= 1) {
      A[1]--; const f = U(0.2, 0.55), kb = U(1.5, 7.5) * (0.35 + 0.65 * p) * slip, ku = U(1.3, 6.2) * (0.5 + 0.6 * p) + v * U(0.02, 0.09), ks = U(-1.4, 1.4) * (1 + v * 0.02), j = U(-0.14, 0.14), ko = U(0.2, 2.6) * (0.4 + 0.6 * p) + v * U(0, 0.05);
      this._emit(1, x + bx * 0.2 + sx * j, y + 0.06, z + bz * 0.2 + sz * j, bx * kb + sx * ks + ox * ko + cvx * f, ku, bz * kb + sz * ks + oz * ko + cvz * f, U(0.9, 1.6), U(0.16, 0.26), U(0.65, 1.1), c, U(0.88, 1.14), 0.85, 1.3, 9.8, y, Math.random() * dt);
    }
    // 2) الحبيبات: دقيقة وسريعة، تُرى خطوطاً قصيرة
    A[0] += dt * (260 + 3 * v) * p * q;
    while (A[0] >= 1) {
      A[0]--; const f = U(0.15, 0.6), kb = U(2.5, 10) * (0.4 + 0.7 * p) * slip, ku = U(1.5, 6) * (0.5 + 0.55 * p) + v * U(0.01, 0.07), ks = U(-2.2, 2.2) * (1 + v * 0.02), j = U(-0.15, 0.15), ko = U(0, 3.2) * (0.4 + 0.6 * p) + v * U(0, 0.06);
      this._emit(0, x + bx * 0.15 + sx * j, y + 0.05, z + bz * 0.15 + sz * j, bx * kb + sx * ks + ox * ko + cvx * f, ku, bz * kb + sz * ks + oz * ko + cvz * f, 1.4, U(0.01, 0.024), 0, c, U(0.6, 1.12), 0.95, 0.45, 14, y, Math.random() * dt);
    }
    // 3) سحابة الغبار: تتمدد وتبقى معلّقة ثم تتلاشى
    A[2] += dt * (7 + 2 * v) * Math.min(1, 0.3 + 0.6 * p) * q;
    while (A[2] >= 1) {
      A[2]--; const g = (c[0] + c[1] + c[2]) / 3, dc = [c[0] * 0.94 + g * 0.3, c[1] * 0.94 + g * 0.3, c[2] * 0.94 + g * 0.3], f = U(0.28, 0.5), ko = U(0, 2.2) * (0.4 + 0.6 * p) + v * U(0, 0.04);   // الغبار المعلّق أفتح من الأرض
      this._emit(2, x + bx * 0.35 + sx * U(-0.25, 0.25), y + 0.3, z + bz * 0.35 + sz * U(-0.25, 0.25), bx * U(0.3, 2) * slip + sx * U(-0.9, 0.9) + ox * ko + cvx * f, U(0.6, 1.7) * (0.6 + 0.5 * p) + v * 0.02, bz * U(0.3, 2) * slip + sz * U(-0.9, 0.9) + oz * ko + cvz * f,
        U(2.2, 3.6), U(0.4, 0.6), (U(1.3, 2.2) + v * 0.012) * (0.75 + 0.35 * p), dc, U(0.82, 1.12), (0.2 + 0.5 * Math.random() ** 1.6) * Math.min(1, 0.45 + 0.6 * p), 2.0, -0.22, y, Math.random() * dt);
    }
  }

  /** دفعة واحدة (عند هبوط السيارة من قفزة على الرمل مثلاً) */
  burst(key, x, y, z, strength = 1, hex = null) {
    if (!this.loose(key)) return;
    const c = this._color(key, hex), q = this._q(), n = Math.round(60 * strength * q);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, cx = Math.cos(a), cz = Math.sin(a), k = U(1.5, 5.5) * strength;
      this._emit(1, x + cx * 0.3, y + 0.06, z + cz * 0.3, cx * k, U(1.5, 4.5) * strength, cz * k, U(0.8, 1.2), U(0.16, 0.26), U(0.65, 1.0), c, U(0.88, 1.14), 0.85, 1.3, 9.8, y);
      if (i % 3 === 0) this._emit(2, x + cx * 0.5, y + 0.3, z + cz * 0.5, cx * k * 0.35, U(0.5, 1.3), cz * k * 0.35, U(1.8, 3.0), U(0.4, 0.6), U(1.3, 2.2), c, 1.3, U(0.36, 0.54), 2.0, -0.2, y);
    }
  }

  /**
   * أثر إطار على الأرض. on=false يقطع الأثر (العجلة غادرت الرمل أو طارت).
   * (fxh,fzh): اتجاه العجلة (وحدة) ليتّسع الأثر حين تنزلق جانبياً
   * kind: 0 أخدود في الرمل (السير والتفحيط) · 1 أثر مطاط أسود (تفحيط على الإسفلت) · power: قوة الأثر الأسود 0..1
   */
  track(slot, on, x, y, z, fxh, fzh, kind = 0, power = 1) {
    let L = this.last[slot];
    if (!on) { this.last[slot] = null; return; }
    if (L && L.kind !== kind) L = null;                     // تغيّر السطح: يبدأ أثر جديد
    if (!L) { this.last[slot] = { x, z, l: null, r: null, v: 0, kind }; return; }
    const dx = x - L.x, dz = z - L.z, d = Math.hypot(dx, dz);
    if (d < (L.step || 0.3)) return;
    if (d > 6) { this.last[slot] = { x, z, l: null, r: null, v: 0 }; return; }
    const mx = dx / d, mz = dz / d, co = Math.abs(mx * fxh + mz * fzh), w = 0.25 * co + 0.6 * Math.sqrt(Math.max(0, 1 - co * co));
    const px = mz * w / 2, pz = -mx * w / 2, yy = y + 0.035;
    const l1 = [x + px, yy, z + pz], r1 = [x - px, yy, z - pz];
    const l0 = L.l || [L.x + px, yy, L.z + pz], r0 = L.r || [L.x - px, yy, L.z - pz];
    const i = this.head % MAXT, P = this.tPos.array, T = this.tUv.array, S = this.tSer.array, v0 = L.v, v1 = L.v + d;
    P.set(l0, i * 12); P.set(r0, i * 12 + 3); P.set(l1, i * 12 + 6); P.set(r1, i * 12 + 9);
    const k = (kind ? Math.min(1, Math.max(0.15, power)) : 1) * Math.min(1, Math.max(0.5, 0.25 / w)), ax = -2 * px / w, az = -2 * pz / w;   // اتجاه العرض: من اليسار إلى اليمين
    T.set([0, v0, 1, v0, 0, v1, 1, v1], i * 8); S.set([this.head, k, kind, this.head, k, kind, this.head, k, kind, this.head, k, kind], i * 12); this.tAc.array.set([ax, az, ax, az, ax, az, ax, az], i * 8);
    this.head++; this._tDirty = true;
    L.x = x; L.z = z; L.l = l1; L.r = r1; L.v = v1; L.step = Math.min(1.3, Math.max(0.3, d * 0.9));   // القطع تطول مع السرعة فلا تُستهلك سريعاً
  }

  /** يُنادى كل إطار. focus (اختياري): موضع السيارة، ليُخفَّف الغبار الواقع بينها وبين الكاميرا */
  update(dt, camera, focus) {
    const { x, y, z, vx, vy, vz, age, life, s0, s1, rot, vr, kind, drag, grav, gy } = this;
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
    const wx = this.wind[0], wz = this.wind[1], hurry = 1 + (1 - this.auto) * 1.6;
    for (let i = 0; i < this.n;) {
      age[i] += kind[i] === 2 ? dt * hurry : dt;
      let dead = age[i] >= life[i];
      if (!dead) {
        const k = Math.exp(-drag[i] * dt);
        vx[i] *= k; vz[i] *= k; vy[i] = vy[i] * k - grav[i] * dt;
        x[i] += vx[i] * dt; y[i] += vy[i] * dt; z[i] += vz[i] * dt; rot[i] += vr[i] * dt;
        if (kind[i] < 2) { if (y[i] < gy[i] && vy[i] < 0) dead = true; }
        else {
          x[i] += wx * dt; z[i] += wz * dt;
          const t = age[i] / life[i], s = s0[i] + (s1[i] - s0[i]) * (1 - (1 - t) * (1 - t)), fl = gy[i] + s * 0.55;
          if (y[i] < fl) { y[i] = fl; if (vy[i] < 0) vy[i] = 0; }      // السحابة تجلس على الأرض ولا تغوص فيها
        }
      }
      if (dead) { this._move(--this.n, i); continue; }
      i++;
    }
    const P = this.aPos.array, C = this.aCol.array, M = this.aMisc.array, V = this.aVel.array;
    for (let i = 0; i < this.n; i++) {
      const t = age[i] / life[i], kd = kind[i]; let s, a;
      if (kd === 0) { s = s0[i]; a = this.a0[i] * (1 - sm(0.75, 1, t)); }
      else if (kd === 1) { s = s0[i] + (s1[i] - s0[i]) * Math.pow(t, 0.7); a = this.a0[i] * (1 - sm(0.5, 1, t)); }
      else { s = s0[i] + (s1[i] - s0[i]) * (1 - (1 - t) * (1 - t)); a = this.a0[i] * sm(0, 0.025, t) * Math.pow(1 - t, 1.35); }
      P[i * 3] = x[i]; P[i * 3 + 1] = y[i]; P[i * 3 + 2] = z[i];
      C[i * 4] = this.cr[i]; C[i * 4 + 1] = this.cg[i]; C[i * 4 + 2] = this.cb[i]; C[i * 4 + 3] = a;
      M[i * 4] = s; M[i * 4 + 1] = rot[i]; M[i * 4 + 2] = kd; M[i * 4 + 3] = t;
      V[i * 4] = vx[i]; V[i * 4 + 1] = vy[i]; V[i * 4 + 2] = vz[i]; V[i * 4 + 3] = gy[i];
    }
    if (this.n) for (const a of [this.aPos, this.aCol, this.aMisc, this.aVel]) {     // نرفع إلى البطاقة ما هو حيّ فقط
      if (a.clearUpdateRanges) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); }
      a.needsUpdate = true;
    }
    this.points.geometry.instanceCount = this.n; this.points.visible = this.n > 0;
    if (this._tDirty) { this._tDirty = false; this.tPos.needsUpdate = true; this.tUv.needsUpdate = true; this.tSer.needsUpdate = true; this.tAc.needsUpdate = true; }
    this.tMat.uniforms.uHead.value = this.head; this.tracks.visible = this.head > 0;
  }
  _move(from, to) {
    if (from === to) return;
    for (const a of [this.x, this.y, this.z, this.vx, this.vy, this.vz, this.age, this.life, this.s0, this.s1, this.rot, this.vr, this.kind, this.cr, this.cg, this.cb, this.a0, this.drag, this.grav, this.gy]) a[to] = a[from];
  }

  /** يمسح كل شيء (عند العودة إلى نقطة البداية مثلاً) */
  clear(tracksToo = true) {
    this.n = 0; this.points.geometry.instanceCount = 0; this.points.visible = false; this.acc = [];
    this._cam = null;
    if (tracksToo) { this.last = []; this.head = 0; this.tSer.array.fill(-1e9); this.tSer.needsUpdate = true; this.tracks.visible = false; }
  }
  dispose() {
    this.scene.remove(this.points); this.scene.remove(this.tracks);
    this.points.geometry.dispose(); this.pMat.dispose(); this.tracks.geometry.dispose(); this.tMat.dispose(); this.noise.dispose();
  }
}
const _q = new THREE.Quaternion();
function sm(a, b, t) { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); }
