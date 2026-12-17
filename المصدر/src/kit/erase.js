// الممحاة الجزئية: ما مُسح من مساحة أو طريق يُحفظ ضرباتِ فرشاة erase = [[نصف القطر, x0, z0, x1, z1, ...], ...] — للمساحة بإحداثياتها
// المحلية (فتتحرّك وتدور معها)، وللطريق بإحداثيات العالم. منها يُرسم قناعٌ (صورة صغيرة تغطّي ما مُسح فقط) يُسقط به الظلّ ما مُسح من السطح،
// ومن القناع نفسه يُسأل «هل هذه النقطة ممسوحة؟» فتظهر تحتها الطبقة التي دونها رسماً وقيادةً
import * as THREE from 'three';
import { DEG } from './util.js';
import { eraseUniforms } from './materials.js';

const MAXPX = 1024;
/** ضربات الممحاة بإحداثيات العالم: [{ r, pts: [x, z, x, z, ...] }] */
export function strokesWorld(e, kind) {
  const E = e.erase; if (!Array.isArray(E) || !E.length) return [];
  const local = kind === 'areas', rot = local ? (e.rot || 0) * DEG : 0, c = Math.cos(rot), s = Math.sin(rot), out = [];
  for (const st of E) {
    if (!Array.isArray(st) || st.length < 3) continue; const pts = [];
    for (let i = 1; i + 1 < st.length; i += 2) { const lx = st[i], lz = st[i + 1]; if (local) pts.push(e.pos[0] + lx * c + lz * s, e.pos[1] - lx * s + lz * c); else pts.push(lx, lz); }
    if (pts.length >= 2) out.push({ r: Math.max(0.05, +st[0] || 0.5), pts });
  }
  return out;
}
/** نقطة من العالم → إحداثيات المساحة المحلية */
export function toLocal(a, x, z) { const rot = (a.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot), dx = x - a.pos[0], dz = z - a.pos[1]; return [dx * c - dz * s, dx * s + dz * c]; }

export class EraseMask {
  constructor(id) { this.id = id; this.uni = eraseUniforms(id); this.sig = ''; this.data = null; this.dist = null; this.w = this.h = 0; this.x0 = this.z0 = 0; this.res = 1; this.empty = true; }
  /** يرسم القناع من الضربات. fall > 0: يُحسب معه بُعد كل نقطة عن أقرب ممسوح حتى fall متراً (لتنخفض التضاريس نحو ما مُسح منها) */
  update(S, fall = 0, maxpx = MAXPX) {
    const sig = JSON.stringify(S) + '|' + fall; if (sig === this.sig) return this; this.sig = sig;
    this.empty = !S.length; this.dist = null;
    if (this.empty) { this.data = null; this.uni.uErO.value.set(0, 0, 0, 0); return this; }
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, rmin = Infinity;
    for (const st of S) { rmin = Math.min(rmin, st.r); for (let i = 0; i < st.pts.length; i += 2) { x0 = Math.min(x0, st.pts[i] - st.r); x1 = Math.max(x1, st.pts[i] + st.r); z0 = Math.min(z0, st.pts[i + 1] - st.r); z1 = Math.max(z1, st.pts[i + 1] + st.r); } }
    const m = fall + 1; x0 -= m; z0 -= m; x1 += m; z1 += m;
    const res = Math.max(Math.min(0.25, rmin / 6), 0.04, (x1 - x0) / maxpx, (z1 - z0) / maxpx), w = Math.max(4, Math.ceil((x1 - x0) / res)), h = Math.max(4, Math.ceil((z1 - z0) / res));
    const cv = this.cv && this.cv.width === w && this.cv.height === h ? this.cv : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const st of S) {
      const P = st.pts, X = (i) => (P[i] - x0) / res, Z = (i) => (P[i + 1] - z0) / res;
      if (st.butt) { g.lineCap = 'butt'; } else { g.lineCap = 'round'; g.beginPath(); g.arc(X(0), Z(0), st.r / res, 0, Math.PI * 2); g.fill(); if (P.length === 2) continue; }       // (بقعة عند أول الضربة: والنقرة بلا سحب بقعةٌ وحدها)
      g.lineWidth = 2 * st.r / res; g.beginPath(); g.moveTo(X(0), Z(0)); for (let i = 2; i < P.length; i += 2) g.lineTo(X(i), Z(i)); g.stroke();
    }
    const img = g.getImageData(0, 0, w, h).data, D = this.data = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) D[i] = img[i * 4];
    this.w = w; this.h = h; this.x0 = x0; this.z0 = z0; this.res = res;
    if (fall > 0) {                                                   // بُعد كل خانة عن أقرب ممسوح (تقريب بمسحتين)، بالمتر، حتى fall
      const F = this.dist = new Float32Array(w * h), cap = fall / res, d1 = 1, d2 = Math.SQRT2;
      for (let i = 0; i < w * h; i++) F[i] = D[i] > 127 ? 0 : cap;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; let v = F[i]; if (v === 0) continue; if (x > 0) v = Math.min(v, F[i - 1] + d1); if (y > 0) { v = Math.min(v, F[i - w] + d1); if (x > 0) v = Math.min(v, F[i - w - 1] + d2); if (x < w - 1) v = Math.min(v, F[i - w + 1] + d2); } F[i] = v; }
      for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; let v = F[i]; if (v === 0) continue; if (x < w - 1) v = Math.min(v, F[i + 1] + d1); if (y < h - 1) { v = Math.min(v, F[i + w] + d1); if (x < w - 1) v = Math.min(v, F[i + w + 1] + d2); if (x > 0) v = Math.min(v, F[i + w - 1] + d2); } F[i] = v; }
      this.fall = fall;
    }
    if (this.cv !== cv || !this.tex) {
      if (this.tex) this.tex.dispose();
      this.cv = cv; const t = this.tex = new THREE.CanvasTexture(cv); t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.flipY = false; t.colorSpace = THREE.NoColorSpace;
    }
    this.tex.needsUpdate = true; this.uni.uEr.value = this.tex; this.uni.uErO.value.set(x0, z0, 1 / (w * res), 1 / (h * res));
    return this;
  }
  /** هل النقطة (x, z) ممسوحة؟ */
  at(x, z) {
    if (this.empty || !this.data) return false;
    const i = Math.floor((x - this.x0) / this.res), j = Math.floor((z - this.z0) / this.res);
    return i >= 0 && j >= 0 && i < this.w && j < this.h && this.data[j * this.w + i] > 127;
  }
  /** معامل التضاريس عند (x, z): 0 فوق ما مُسح، ويصعد ناعماً إلى 1 على بُعد fall منه */
  fade(x, z) {
    if (this.empty || !this.dist) return 1;
    const fx = (x - this.x0) / this.res - 0.5, fz = (z - this.z0) / this.res - 0.5, i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= this.w - 1 || j >= this.h - 1) return 1;
    const u = fx - i, v = fz - j, F = this.dist, k = j * this.w + i, d = (F[k] * (1 - u) + F[k + 1] * u) * (1 - v) + (F[k + this.w] * (1 - u) + F[k + this.w + 1] * u) * v;
    const t = Math.max(0, Math.min(1, d * this.res / this.fall)); return t * t * (3 - 2 * t);
  }
  dispose() { if (this.tex) this.tex.dispose(); this.tex = null; this.data = null; this.dist = null; this.uni.uEr.value = null; this.uni.uErO.value.set(0, 0, 0, 0); }
}
