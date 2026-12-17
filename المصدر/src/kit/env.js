// البيئة: الأرض، ما خلف الحدود، السور، السماء، الإضاءة والضباب
import * as THREE from 'three';
import { MeshBuilder, color } from './util.js';
import { GROUNDS } from './format.js';
import { surfaceMat, groundOpts } from './materials.js';
import { getTexture, photoReady } from './textures.js';
import { SKY_PANO, SKY_CLOUD, SKY_INFO } from './sky.gen.js';
import { SKY_GLSL } from './skyglsl.js';
import { WATER_U } from './water.js';

// السماء صورة حقيقية: بانوراما 360° مركّبة من صور المستخدم الأربع (تغطي القبّة كلها)، تُعرض في «نهار» كما هي تماماً.
// وفي الغروب والليل والغائم، وعند اختيار لون للسماء: تُلوَّن السماء بتدرّج النمط، وتبقى الغيوم نفسها (من قناة الغيم) بألوان تناسبه.
export const SKY = {
  day: { photo: true, top: [0.07, 0.36, 0.86], mid: [0.25, 0.55, 0.93], hor: [0.80, 0.89, 0.98], fog: 0xcfe4fb, vis: 7000, hs: 0xd6ebff, hg: 0x56643f, hemi: 0.75, sun: 0xfff4e2, sunI: 2.6, dir: [-0.45, 0.75, -0.5], cl: [[1, 1, 1], [0.60, 0.65, 0.73]], cop: 1, exposure: 1 },
  sunset: { top: [0.13, 0.20, 0.46], mid: [0.86, 0.47, 0.36], hor: [1.0, 0.78, 0.50], fog: 0xf2b98f, vis: 5500, hs: 0xffd9bd, hg: 0x7a6558, hemi: 1.0, amb: 0.5, sun: 0xffb070, sunI: 2.6, dir: [-0.72, 0.42, -0.35], cl: [[1.0, 0.80, 0.60], [0.46, 0.33, 0.42]], cop: 0.97, exposure: 1.05 },
  night: { top: [0.01, 0.015, 0.04], mid: [0.04, 0.055, 0.12], hor: [0.07, 0.09, 0.17], fog: 0x0a1020, vis: 3200, hs: 0x8597cc, hg: 0x2a3040, hemi: 0.95, amb: 0.5, sun: 0xb8c8ff, sunI: 1.1, dir: [0.4, 0.7, 0.3], cl: [[0.17, 0.20, 0.30], [0.035, 0.045, 0.085]], cop: 0.92, exposure: 1.1, stars: true },
  cloudy: { top: [0.50, 0.56, 0.63], mid: [0.66, 0.70, 0.75], hor: [0.83, 0.85, 0.87], fog: 0xcdd4da, vis: 3800, hs: 0xe8eef5, hg: 0x5f6458, hemi: 1.05, sun: 0xffffff, sunI: 1.1, dir: [-0.3, 0.85, -0.3], cl: [[0.90, 0.92, 0.94], [0.52, 0.55, 0.60]], cop: 1, veil: 0.4, exposure: 1 },
};

// صورتا السماء تُحمَّلان مرة واحدة ويتشاركهما كل عالم
let _sky = null;
function skyTextures() {
  if (_sky) return _sky;
  const low = typeof navigator !== 'undefined' && ((navigator.deviceMemory && navigator.deviceMemory <= 2) || /Android/i.test(navigator.userAgent || ''));   // الأجهزة الضعيفة: نسخة أصغر
  const mk = (src, max, on) => {
    const t = new THREE.Texture(); t.colorSpace = THREE.NoColorSpace; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
    if (typeof Image !== 'undefined') {
      const img = new Image();
      img.onload = () => {
        let im = img;
        if (img.width > max) { im = document.createElement('canvas'); im.width = max; im.height = Math.round(max * img.height / img.width); im.getContext('2d').drawImage(img, 0, 0, im.width, im.height); }
        t.image = im; t.needsUpdate = true; t.userData.ready = true; if (on) on(img); photoReady('sky');
      };
      img.src = src;
    }
    return t;
  };
  _sky = { cloudData: null };
  _sky.pano = mk(SKY_PANO, low ? 4096 : 8192);
  _sky.cloud = mk(SKY_CLOUD, 2048, (img) => {   // نسخة صغيرة من قناة الغيم على المعالج: لإخفاء النجوم التي خلف الغيوم
    const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 512, 128); _sky.cloudData = g.getImageData(0, 0, 512, 128).data;
  });
  return _sky;
}
const SKY_FRAG = SKY_GLSL + '\nvarying vec3 vP;\nvoid main() { gl_FragColor = vec4(kSky(normalize(vP)), 1.0); }';

/** مربّعات أرض لا يزيد ضلعها على cell تغطّي [x0,x1]×[z0,z1]، وإحداثيات خامتها من موضعها في العالم (المثلثات الصغيرة أدقّ عمقاً) */
function tiles(mb, x0, z0, x1, z1, t, cell) {
  if (x1 - x0 < 0.01 || z1 - z0 < 0.01) return;
  const nx = Math.max(1, Math.ceil((x1 - x0) / cell)), nz = Math.max(1, Math.ceil((z1 - z0) / cell));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const a = x0 + (x1 - x0) * i / nx, b = x0 + (x1 - x0) * (i + 1) / nx, c = z0 + (z1 - z0) * j / nz, d = z0 + (z1 - z0) * (j + 1) / nz;
    mb.quad([a, 0, d], [b, 0, d], [b, 0, c], [a, 0, c], null, [[a / t, d / t], [b / t, d / t], [b / t, c / t], [a / t, c / t]]);
  }
}

export class Env {
  constructor(scene) {
    this.scene = scene; this.group = new THREE.Group(); this.group.name = 'env'; scene.add(this.group);
    const st = skyTextures(), V3 = () => ({ value: new THREE.Vector3() });
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uTop: V3(), uMid: V3(), uHor: V3(), uLit: V3(), uShade: V3(), uPano: { value: st.pano }, uCloud: { value: st.cloud }, uRot: { value: 0 }, uPhoto: { value: 1 }, uReady: { value: 0 }, uCop: { value: 1 }, uVeil: { value: 0 } },
      vertexShader: 'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: SKY_FRAG,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), this.skyMat); this.sky.renderOrder = -10; this.sky.frustumCulled = false; scene.add(this.sky);
    for (const k of ['uTop', 'uMid', 'uHor', 'uLit', 'uShade', 'uPano', 'uCloud', 'uRot', 'uPhoto', 'uReady', 'uCop', 'uVeil']) WATER_U[k] = this.skyMat.uniforms[k];   // الماء يعكس السماء نفسها
    let s = 5; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const n = 1200, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const u = R() * Math.PI * 2, v = Math.acos(R() * 0.95); pos[i * 3] = Math.cos(u) * Math.sin(v) * 2600; pos[i * 3 + 1] = Math.cos(v) * 2600 + 60; pos[i * 3 + 2] = Math.sin(u) * Math.sin(v) * 2600; }
    this.starPos = pos.slice(); this._starKey = '';
    this.stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.9 }));
    this.stars.visible = false; this.stars.frustumCulled = false; scene.add(this.stars);
    this.hemi = new THREE.HemisphereLight(0xd6ebff, 0x56643f, 0.75); scene.add(this.hemi);
    this.amb = new THREE.AmbientLight(0xffffff, 0.3); scene.add(this.amb);
    this.sun = new THREE.DirectionalLight(0xfff4e2, 2.6); this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target);
    this.sunDir = new THREE.Vector3(-0.45, 0.75, -0.5).normalize();
    // ضباب المسافة الطبيعي: يزداد أُسّياً مع البعد (خفيف قريباً، يكثف نحو الأفق) — vis: البعد الذي يبلغ فيه نحو الثلثين
    scene.fog = new THREE.FogExp2(0xcfe4fb, 1 / 7000);
    this.exposure = 1; this.colliders = []; this.size = [400, 400];
  }

  /** يطبّق إعدادات world من ملف الخريطة */
  apply(world) {
    const g = this.group;
    for (const ch of [...g.children]) { g.remove(ch); if (ch.geometry) ch.geometry.dispose(); }
    const [sx, sz] = world.size, hx = sx / 2, hz = sz / 2; this.size = [sx, sz];
    const G = GROUNDS[world.ground] || GROUNDS.grass, t = G.tile;
    let mb = new MeshBuilder();
    tiles(mb, -hx, -hz, hx, hz, t, 1000);
    const ground = new THREE.Mesh(mb.geometry(), surfaceMat(G.tex, world.groundColor || G.color, 0, { ...(groundOpts(G) || {}), cut: true }));
    ground.receiveShadow = true; ground.userData.ground = true; ground.name = 'ground'; g.add(ground); this.ground = ground;
    // ما خلف الحدود
    const outName = GROUNDS[world.outside] ? world.outside : (GROUNDS[world.ground] ? world.ground : 'grass');
    const O = GROUNDS[outName], ot = outName === world.ground ? t : O.tile * 3;   // الأرض نفسها: لا يظهر مربّع في الوسط
    const outHex = outName === world.ground && world.groundColor ? world.groundColor : O.color;
    // الفراغ مفتوح: أرض واسعة تتبع الكاميرا أينما ذهبت (إحداثيات خامتها من موضعها في العالم فلا تقفز)
    // إطار حول أرض العالم لا يغطّيها (فلا تتنازعان على العمق فتظهر خطوط)، ويستقبل الظلال كأي أرض
    const out = new THREE.Mesh(this._outGeo(0, 0, ot), surfaceMat(O.tex, outHex, 0, { ...(groundOpts(O) || {}), back: true, cut: true })); out.position.y = -0.06; out.receiveShadow = true; out.userData.ground = true; out.name = 'outside'; g.add(out);
    this.outside = out; this._ot = ot; this._oc = [0, 0];
    // السور
    this.colliders = [];
    if (world.border === 'wall') {
      const per = (len) => Math.max(1, Math.round(len / 4));
      const nX = per(sx), nZ = per(sz), n = (nX + nZ) * 2, segX = sx / nX, segZ = sz / nZ;
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1.15, 0.9), new THREE.MeshLambertMaterial(), n);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0); let k = 0;
      const put = (x, z, r, len, j) => { q.setFromAxisAngle(UP, r); m.compose(new THREE.Vector3(x, 0.575, z), q, new THREE.Vector3(len - 0.06, 1, 1)); im.setMatrixAt(k, m); im.setColorAt(k, c.set(j % 2 ? 0xf4f4f2 : 0xd6262b)); k++; };
      for (let j = 0; j < nX; j++) { const x = -hx + segX / 2 + j * segX; put(x, hz + 0.45, 0, segX, j); put(x, -hz - 0.45, 0, segX, j); }
      for (let j = 0; j < nZ; j++) { const z = -hz + segZ / 2 + j * segZ; put(hx + 0.45, z, Math.PI / 2, segZ, j); put(-hx - 0.45, z, Math.PI / 2, segZ, j); }
      im.castShadow = im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.name = 'border'; g.add(im);
      const cap = new MeshBuilder(), cc = color('#2b2e33');
      cap.box(0, 1.15, hz + 0.45, sx + 1.8, 0.12, 1, 0, cc); cap.box(0, 1.15, -hz - 0.45, sx + 1.8, 0.12, 1, 0, cc);
      cap.box(hx + 0.45, 1.15, 0, 1, 0.12, sz + 1.8, 0, cc); cap.box(-hx - 0.45, 1.15, 0, 1, 0.12, sz + 1.8, 0, cc);
      const cm = new THREE.Mesh(cap.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true })); cm.name = 'border'; g.add(cm);
    } else if (world.border === 'fence') {
      const fb = new MeshBuilder(), pc = color('#6f747c'), rc = color('#9aa0a8');
      const post = (x, z) => fb.box(x, 0, z, 0.14, 1.9, 0.14, 0, pc);
      const nX = Math.max(1, Math.round(sx / 5)), nZ = Math.max(1, Math.round(sz / 5));
      for (let j = 0; j <= nX; j++) { const x = -hx + j * sx / nX; post(x, hz + 0.1); post(x, -hz - 0.1); }
      for (let j = 1; j < nZ; j++) { const z = -hz + j * sz / nZ; post(hx + 0.1, z); post(-hx - 0.1, z); }
      for (const y of [0.5, 1.1, 1.7]) {
        fb.box(0, y, hz + 0.1, sx + 0.3, 0.07, 0.05, 0, rc); fb.box(0, y, -hz - 0.1, sx + 0.3, 0.07, 0.05, 0, rc);
        fb.box(hx + 0.1, y, 0, 0.05, 0.07, sz + 0.3, 0, rc); fb.box(-hx - 0.1, y, 0, 0.05, 0.07, sz + 0.3, 0, rc);
      }
      const fm = new THREE.Mesh(fb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true })); fm.castShadow = true; fm.name = 'border'; g.add(fm);
    }
    this.hasBorder = world.border !== 'none';
    // السماء والضوء
    const S = SKY[world.sky] || SKY.day, u = this.skyMat.uniforms, L = world.light ?? 1;
    let top = new THREE.Vector3(...S.top), mid = new THREE.Vector3(...S.mid), hor = new THREE.Vector3(...S.hor);
    if (world.skyColor) {
      const c = color(world.skyColor); // اللون يصبغ أعلى السماء ويفتح نحو الأفق
      top.set(c.r, c.g, c.b); const w = new THREE.Vector3(1, 1, 1);
      if (world.sky === 'night') { mid.copy(top).multiplyScalar(0.8); hor.copy(top).multiplyScalar(1.3); } else { mid.copy(top).lerp(w, 0.38); hor.copy(top).lerp(w, 0.78); }
    }
    const photo = !!S.photo && !world.skyColor;                 // الصورة كما هي (نهار بلا لون مختار)
    if (photo) { top.set(...SKY_INFO.zenith); hor.set(...SKY_INFO.haze); mid.copy(top).lerp(hor, 0.35); }   // ريثما تُحمَّل الصورة: تدرّج بألوانها
    u.uTop.value.copy(top); u.uMid.value.copy(mid); u.uHor.value.copy(hor); u.uPhoto.value = photo ? 1 : 0;
    u.uLit.value.set(...S.cl[0]); u.uShade.value.set(...S.cl[1]); u.uCop.value = S.cop; u.uVeil.value = S.veil || 0;
    this.sunDir.set(...S.dir).normalize();
    u.uRot.value = (SKY_INFO.sunAz + 180) / 360 - Math.atan2(this.sunDir.z, this.sunDir.x) / (2 * Math.PI);   // شمس الصورة في جهة ضوء المشهد
    let fogC;
    if (photo) fogC = new THREE.Color().setRGB(...SKY_INFO.haze, THREE.SRGBColorSpace);   // ضباب المسافة = لون أفق الصورة تماماً (الضباب يُمزج بعد منحنى الألوان فيظهر بلونه كما هو)
    else fogC = world.skyColor && world.sky !== 'night' ? new THREE.Color(hor.x, hor.y, hor.z) : new THREE.Color(S.fog);
    this.scene.fog.color.copy(fogC); this.scene.fog.density = 1 / S.vis; this._fog = { vis: S.vis };
    this.hemi.color.set(S.hs); this.hemi.groundColor.set(S.hg); this.hemi.intensity = S.hemi * L;
    this.amb.intensity = (S.amb === undefined ? 0.3 : S.amb) * L; this.amb.color.set(S.hs);
    this.sun.color.set(S.sun); this.sun.intensity = S.sunI * L;
    this.shadows = world.shadows !== false; this.sun.castShadow = this.shadows;    // خيار الخريطة «بلا ظلال»: لا ظلّ فيها لأحد (واللعبة قد تُطفئها أيضاً لضعف الجهاز)
    this.stars.visible = !!S.stars; this.exposure = S.exposure; this.night = world.sky === 'night'; this._starKey = '';
    // إضاءة الماء: ضوء الأرض المستوية (شمس × ارتفاعها + سماء)، ولون الشمس وجهتها، والضباب
    const sc = new THREE.Color().copy(this.sun.color).multiplyScalar(this.sun.intensity / Math.PI), ac = new THREE.Color().copy(this.hemi.color).multiplyScalar(this.hemi.intensity / Math.PI).add(new THREE.Color().copy(this.amb.color).multiplyScalar(this.amb.intensity / Math.PI)), up = Math.max(0, this.sunDir.y);   // ÷π: الإضاءة الفيزيائية كما تُضاء الأرض
    WATER_U.uSun.value.copy(this.sunDir); WATER_U.uSunCol.value.set(sc.r, sc.g, sc.b); WATER_U.uAmb.value.set(ac.r, ac.g, ac.b); WATER_U.uLight.value.set(sc.r * up + ac.r, sc.g * up + ac.g, sc.b * up + ac.b);
    const fo = new THREE.Color(); this.scene.fog.color.getRGB(fo, THREE.SRGBColorSpace); WATER_U.uFogC.value.set(fo.r, fo.g, fo.b); WATER_U.uFog.value.set(1 / S.vis, 0); WATER_U.uExpo.value = S.exposure;
  }

  /** النجوم التي خلف الغيوم تُخفى (بحسب قناة الغيم ودوران الصورة الحالي) */
  _stars() {
    const st = skyTextures(), u = this.skyMat.uniforms, key = (st.cloudData ? 1 : 0) + ':' + u.uRot.value.toFixed(4) + ':' + u.uCop.value;
    if (key === this._starKey) return; this._starKey = key;
    const src = this.starPos, dst = this.stars.geometry.attributes.position.array, D = st.cloudData; let k = 0;
    for (let i = 0; i < src.length; i += 3) {
      const x = src[i], y = src[i + 1], z = src[i + 2];
      if (D) { const r = Math.hypot(x, y, z), uu = (((Math.atan2(z, x) / (2 * Math.PI) + u.uRot.value) % 1) + 1) % 1, vv = Math.asin(Math.max(0, y / r)) / (Math.PI / 2); if (D[((Math.min(127, Math.floor((1 - vv) * 128)) * 512) + Math.min(511, Math.floor(uu * 512))) * 4] / 255 * u.uCop.value > 0.22) continue; }
      dst[k++] = x; dst[k++] = y; dst[k++] = z;
    }
    this.stars.geometry.setDrawRange(0, k / 3); this.stars.geometry.attributes.position.needsUpdate = true;
  }

  /** مربّع الأرض الواسعة حول (cx,cz): نصف ضلعه 20 كم (أبعد مما تراه الكاميرا حتى في أبعد تصغير فلا تظهر حافته)، وإحداثيات خامته من موضعه في العالم */
  _outGeo(cx, cz, ot) {
    const B = 20000, C = 2500, mb = new MeshBuilder(), X0 = cx - B, X1 = cx + B, Z0 = cz - B, Z1 = cz + B;
    const hx = this.size[0] / 2 - 1, hz = this.size[1] / 2 - 1;     // الثقب: أرض العالم (يتداخل معها متراً واحداً تحت حافتها فلا يظهر شقّ)
    const ix0 = Math.max(X0, -hx), ix1 = Math.min(X1, hx), iz0 = Math.max(Z0, -hz), iz1 = Math.min(Z1, hz);
    if (ix0 >= ix1 || iz0 >= iz1) tiles(mb, X0, Z0, X1, Z1, ot, C);
    else { tiles(mb, X0, Z0, X1, iz0, ot, C); tiles(mb, X0, iz1, X1, Z1, ot, C); tiles(mb, X0, iz0, ix0, iz1, ot, C); tiles(mb, ix1, iz0, X1, iz1, ot, C); }
    return mb.geometry();
  }
  /** يُنادى كل إطار: السماء تتبع الكاميرا، والظل يتبع نقطة الاهتمام، والماء يتحرّك */
  update(dt, camera, focus, radius = 60) {
    this.sky.position.copy(camera.position); this.stars.position.copy(camera.position);
    const of = focus || camera.position;
    // ضباب المسافة يبتعد مع الكاميرا: في التصغير البعيد تبقى الخريطة واضحة، ويبقى الأفق ذائباً في السماء
    const F = this._fog, D = focus ? camera.position.distanceTo(focus) : 0;
    if (F) {
      const d = 1 / Math.max(F.vis, D * 2.2), fog = this.scene.fog;
      if (Math.abs(fog.density - d) > d * 0.005) { fog.density = d; WATER_U.uFog.value.set(d, 0); }
    }
    if (this.outside && (Math.abs(of.x - this._oc[0]) > 1500 || Math.abs(of.z - this._oc[1]) > 1500)) {   // ابتعدت الكاميرا: تنتقل الأرض الواسعة معها
      const cx = Math.round(of.x / 500) * 500, cz = Math.round(of.z / 500) * 500;
      this.outside.geometry.dispose(); this.outside.geometry = this._outGeo(cx, cz, this._ot); this._oc = [cx, cz];
    }
    const st = skyTextures(), u = this.skyMat.uniforms; u.uReady.value = st.pano.userData.ready && (u.uPhoto.value > 0.5 || st.cloud.userData.ready) ? 1 : 0;
    if (this.stars.visible) this._stars();
    const f = focus || camera.position, sc = this.sun.shadow.camera;
    this.sun.position.copy(f).addScaledVector(this.sunDir, Math.max(120, radius * 2)); this.sun.target.position.copy(f);
    if (sc.right !== radius) { sc.left = sc.bottom = -radius; sc.right = sc.top = radius; sc.near = 1; sc.far = Math.max(400, radius * 5); sc.updateProjectionMatrix(); }
    WATER_U.uTime.value = (WATER_U.uTime.value + Math.min(dt, 0.1)) % 3600;
    const wt = getTexture('water'); wt.offset.x = (wt.offset.x + dt * 0.012) % 1; wt.offset.y = (wt.offset.y + dt * 0.007) % 1;   // أرض العالم إن كانت «ماء»
  }
}
