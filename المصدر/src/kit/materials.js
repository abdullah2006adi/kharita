// خامات مشتركة مخزّنة مؤقتاً (Lambert خفيفة تناسب الجوال)
import * as THREE from 'three';
import { PHOTOS } from './photos.gen.js';
import { getTexture } from './textures.js';
import { color } from './util.js';

const cache = new Map();
function get(key, make) { let m = cache.get(key); if (!m) { m = make(); cache.set(key, m); } return m; }

/** سطح بخامة مكرّرة ولون (أرض، طريق، مساحة، جدار) */
export function surfaceMat(texName, hex, offset = 0, extra) {
  const key = `s|${texName}|${hex}|${offset}|${extra ? JSON.stringify(extra) : ''}`;
  return get(key, () => {
    const { bright, ...rest } = extra || {};
    const m = new THREE.MeshLambertMaterial({ map: texName ? getTexture(texName) : null, color: color(hex).clone(), ...rest });
    if (bright) m.color.multiplyScalar(bright);   // الأرض البيضاء تبقى بيضاء تحت الإضاءة
    if (PHOTOS[texName]) photoLook(m);
    if (offset) { m.polygonOffset = true; m.polygonOffsetFactor = -offset; m.polygonOffsetUnits = -offset * 4; }
    return m;
  });
}
/**
 * صور الأرض الحقيقية: تُقرأ الصورة مرتين بمقياسين وزاويتين مختلفتين وتُمزجان بضوضاء ناعمة،
 * فلا يظهر تكرار البلاطة كشبكة منتظمة، وتبقى الألوان ألوان الصورة نفسها.
 */
function photoLook(m) {
  m.color.multiplyScalar(1.1);
  m.customProgramCacheKey = () => 'photo-anti-tile';
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
float kHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float kNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kHash(i), kHash(i + vec2(1.0, 0.0)), f.x), mix(kHash(i + vec2(0.0, 1.0)), kHash(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#ifdef USE_MAP
  vec2 kB = mat2(0.866, -0.5, 0.5, 0.866) * vMapUv * 0.618 + vec2(0.31, 0.57);
  float kW = smoothstep(0.3, 0.7, kNoise(vMapUv * 0.27));
  vec4 sampledDiffuseColor = mix(texture2D(map, vMapUv), texture2D(map, kB), kW);
  sampledDiffuseColor.rgb *= 0.93 + 0.14 * kNoise(vMapUv * 0.05 + 7.0);
  diffuseColor *= sampledDiffuseColor;
#endif`);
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
