// البيئة: الأرض، ما خلف الحدود، السور، السماء، الإضاءة والضباب
import * as THREE from 'three';
import { MeshBuilder, color } from './util.js';
import { GROUNDS } from './format.js';
import { surfaceMat } from './materials.js';
import { getTexture } from './textures.js';

export const SKY = {
  day: { top: [0.07, 0.36, 0.86], mid: [0.25, 0.55, 0.93], hor: [0.80, 0.89, 0.98], fog: 0xcfe4fb, near: 450, far: 2300, hs: 0xd6ebff, hg: 0x56643f, hemi: 0.75, sun: 0xfff4e2, sunI: 2.6, dir: [-0.45, 0.75, -0.5], cloud: 0xffffff, cop: 1, exposure: 1 },
  sunset: { top: [0.13, 0.20, 0.46], mid: [0.86, 0.47, 0.36], hor: [1.0, 0.78, 0.50], fog: 0xf2b98f, near: 300, far: 2000, hs: 0xffd9bd, hg: 0x7a6558, hemi: 1.0, amb: 0.5, sun: 0xffb070, sunI: 2.6, dir: [-0.72, 0.42, -0.35], cloud: 0xffc8a8, cop: 0.95, exposure: 1.05 },
  night: { top: [0.01, 0.015, 0.04], mid: [0.04, 0.055, 0.12], hor: [0.07, 0.09, 0.17], fog: 0x0a1020, near: 200, far: 1500, hs: 0x8597cc, hg: 0x2a3040, hemi: 0.95, amb: 0.5, sun: 0xb8c8ff, sunI: 1.1, dir: [0.4, 0.7, 0.3], cloud: 0x1c2338, cop: 0.55, exposure: 1.1, stars: true },
  cloudy: { top: [0.50, 0.56, 0.63], mid: [0.66, 0.70, 0.75], hor: [0.83, 0.85, 0.87], fog: 0xcdd4da, near: 220, far: 1500, hs: 0xe8eef5, hg: 0x5f6458, hemi: 1.05, sun: 0xffffff, sunI: 1.1, dir: [-0.3, 0.85, -0.3], cloud: 0xdfe3e8, cop: 0.9, exposure: 1 },
};

function cloudTex(seed) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  let s = seed; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 22; i++) {
    const x = 40 + R() * 176, y = 56 + R() * 34, r = 14 + R() * 28, gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.6, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Env {
  constructor(scene) {
    this.scene = scene; this.group = new THREE.Group(); this.group.name = 'env'; scene.add(this.group);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uTop: { value: new THREE.Vector3() }, uMid: { value: new THREE.Vector3() }, uHor: { value: new THREE.Vector3() } },
      vertexShader: 'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'uniform vec3 uTop;uniform vec3 uMid;uniform vec3 uHor;varying vec3 vP;void main(){float h=clamp(vP.y,0.,1.);vec3 c=mix(uHor,uMid,smoothstep(0.,.18,h));c=mix(c,uTop,smoothstep(.18,.7,h));gl_FragColor=vec4(c,1.);}',
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), this.skyMat); this.sky.renderOrder = -10; this.sky.frustumCulled = false; scene.add(this.sky);
    this.clouds = new THREE.Group(); scene.add(this.clouds);
    const ct = [cloudTex(7), cloudTex(19), cloudTex(31)]; let s = 5; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 34; i++) {
      const a = R() * Math.PI * 2, d = 900 + R() * 1500, sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: ct[i % 3], transparent: true, depthWrite: false, fog: false }));
      const sz = 180 + R() * 260; sp.scale.set(sz, sz / 2, 1); sp.position.set(Math.cos(a) * d, 120 + R() * 420 + d * 0.08, Math.sin(a) * d); this.clouds.add(sp);
    }
    const n = 1200, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const u = R() * Math.PI * 2, v = Math.acos(R() * 0.95); pos[i * 3] = Math.cos(u) * Math.sin(v) * 2600; pos[i * 3 + 1] = Math.cos(v) * 2600 + 60; pos[i * 3 + 2] = Math.sin(u) * Math.sin(v) * 2600; }
    this.stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.9 }));
    this.stars.visible = false; this.stars.frustumCulled = false; scene.add(this.stars);
    this.hemi = new THREE.HemisphereLight(0xd6ebff, 0x56643f, 0.75); scene.add(this.hemi);
    this.amb = new THREE.AmbientLight(0xffffff, 0.3); scene.add(this.amb);
    this.sun = new THREE.DirectionalLight(0xfff4e2, 2.6); this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target);
    this.sunDir = new THREE.Vector3(-0.45, 0.75, -0.5).normalize();
    scene.fog = new THREE.Fog(0xcfe4fb, 450, 2300);
    this.exposure = 1; this.colliders = []; this.size = [400, 400];
  }

  /** يطبّق إعدادات world من ملف الخريطة */
  apply(world) {
    const g = this.group;
    for (const ch of [...g.children]) { g.remove(ch); if (ch.geometry) ch.geometry.dispose(); }
    const [sx, sz] = world.size, hx = sx / 2, hz = sz / 2; this.size = [sx, sz];
    const G = GROUNDS[world.ground] || GROUNDS.grass, t = G.tile;
    let mb = new MeshBuilder();
    mb.quad([-hx, 0, hz], [hx, 0, hz], [hx, 0, -hz], [-hx, 0, -hz], null, [[-hx / t, hz / t], [hx / t, hz / t], [hx / t, -hz / t], [-hx / t, -hz / t]]);
    const ground = new THREE.Mesh(mb.geometry(), surfaceMat(G.tex, world.groundColor || G.color, 0, G.bright ? { bright: G.bright } : undefined));
    ground.receiveShadow = true; ground.userData.ground = true; ground.name = 'ground'; g.add(ground); this.ground = ground;
    // ما خلف الحدود
    const outName = GROUNDS[world.outside] ? world.outside : (GROUNDS[world.ground] ? world.ground : 'grass');
    const O = GROUNDS[outName], ot = outName === world.ground ? t : O.tile * 3, B = 4500;   // الأرض نفسها: لا يظهر مربّع في الوسط
    mb = new MeshBuilder();
    mb.quad([-B, 0, B], [B, 0, B], [B, 0, -B], [-B, 0, -B], null, [[-B / ot, B / ot], [B / ot, B / ot], [B / ot, -B / ot], [-B / ot, -B / ot]]);
    const outHex = outName === world.ground && world.groundColor ? world.groundColor : O.color;
    const out = new THREE.Mesh(mb.geometry(), surfaceMat(O.tex, outHex, 0, O.bright ? { bright: O.bright } : undefined)); out.position.y = -0.06; out.receiveShadow = false; out.userData.ground = true; out.name = 'outside'; g.add(out);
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
    u.uTop.value.copy(top); u.uMid.value.copy(mid); u.uHor.value.copy(hor);
    const fogC = world.skyColor && world.sky !== 'night' ? new THREE.Color(hor.x, hor.y, hor.z) : new THREE.Color(S.fog);
    this.scene.fog.color.copy(fogC); this.scene.fog.near = S.near; this.scene.fog.far = S.far;
    this.hemi.color.set(S.hs); this.hemi.groundColor.set(S.hg); this.hemi.intensity = S.hemi * L;
    this.amb.intensity = (S.amb === undefined ? 0.3 : S.amb) * L; this.amb.color.set(S.hs);
    this.sun.color.set(S.sun); this.sun.intensity = S.sunI * L; this.sunDir.set(...S.dir).normalize();
    for (const sp of this.clouds.children) { sp.material.color.set(S.cloud); sp.material.opacity = S.cop; }
    this.stars.visible = !!S.stars; this.exposure = S.exposure; this.night = world.sky === 'night';
  }

  /** يُنادى كل إطار: السماء تتبع الكاميرا، والظل يتبع نقطة الاهتمام، والماء يتحرّك */
  update(dt, camera, focus, radius = 60) {
    this.sky.position.copy(camera.position); this.stars.position.copy(camera.position);
    this.clouds.position.set(camera.position.x, 0, camera.position.z);
    const f = focus || camera.position, sc = this.sun.shadow.camera;
    this.sun.position.copy(f).addScaledVector(this.sunDir, Math.max(120, radius * 2)); this.sun.target.position.copy(f);
    if (sc.right !== radius) { sc.left = sc.bottom = -radius; sc.right = sc.top = radius; sc.near = 1; sc.far = Math.max(400, radius * 5); sc.updateProjectionMatrix(); }
    const wt = getTexture('water'); wt.offset.x = (wt.offset.x + dt * 0.012) % 1; wt.offset.y = (wt.offset.y + dt * 0.007) % 1;
  }
}
