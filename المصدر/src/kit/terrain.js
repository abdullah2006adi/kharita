// التلال: المساحة التي لها ارتفاع ("height") ترتفع أرضها قبّةً ناعمة، أعلاها في الوسط وتنزل إلى مستوى الأرض عند أطرافها.
// الدوالّ هنا هي المرجع الوحيد لشكل التلّ: منها يُبنى مجسّمه، ومنها يُجاب «ما ارتفاع الأرض هنا؟» للقيادة والمشي ووضع الأجسام.
import * as THREE from 'three';
import { DEG } from './util.js';

/** أقصى ارتفاع يسمح به مقاس المساحة: ربع ضلعها الأصغر، فيبقى أشدّ ميل في التلّ نحو 38° (تصعده السيارة) */
export function hillMax(a) { return Math.max(0, Math.floor(Math.min(a.size[0], a.size[1]) * 0.5) / 2); }
/** الارتفاع الفعلي للتلّ (0 للمساحة المسطّحة). الرقم المخزَّن قد يزيد على ما يسمح به المقاس فيُقصّ هنا */
export function hillH(a) { const h = a.height; return h > 0 ? Math.min(h, hillMax(a)) : 0; }

const prof = (t) => { const q = 1 - t * t; return q > 0 ? q * q : 0; };          // 1 في الوسط ← 0 عند الطرف، وميله صفر في الموضعين
/** ارتفاع السطح عند النقطة المحلية (lx, lz) من مركز المساحة */
export function hillLocal(a, lx, lz, H = hillH(a)) {
  if (!H) return 0;
  const u = lx / (a.size[0] / 2), v = lz / (a.size[1] / 2);
  if (a.shape === 'circle') { const q = 1 - u * u - v * v; return q > 0 ? H * q * q : 0; }
  return H * prof(u) * prof(v);
}
/** ميل السطح المحلي: [dh/dlx, dh/dlz] */
function slopeLocal(a, lx, lz, H) {
  const hw = a.size[0] / 2, hd = a.size[1] / 2, u = lx / hw, v = lz / hd;
  if (a.shape === 'circle') { const q = 1 - u * u - v * v; return q > 0 ? [-4 * H * u * q / hw, -4 * H * v * q / hd] : [0, 0]; }
  if (Math.abs(u) >= 1 || Math.abs(v) >= 1) return [0, 0];
  return [H * -4 * u * (1 - u * u) * prof(v) / hw, H * prof(u) * -4 * v * (1 - v * v) / hd];
}
/** ارتفاع سطح المساحة عند نقطة في العالم (x, z) */
export function hillAt(a, x, z) {
  const H = hillH(a); if (!H) return 0;
  const dx = x - a.pos[0], dz = z - a.pos[1], rot = (a.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot);
  return hillLocal(a, dx * c - dz * s, dx * s + dz * c, H);
}

/** مجسّم التلّ: شبكة تتبع الارتفاع، بأسطح ناعمة (اتجاهات محسوبة من الميل) وخامة مفروشة من فوق. t: مقاس بلاطة الخامة بالمتر */
export function hillGeometry(a, t) {
  const H = hillH(a), hw = a.size[0] / 2, hd = a.size[1] / 2, P = [], N = [], U = [], I = [];
  const put = (lx, lz) => {
    const s = slopeLocal(a, lx, lz, H), l = Math.hypot(s[0], 1, s[1]);
    P.push(lx, hillLocal(a, lx, lz, H), lz); N.push(-s[0] / l, 1 / l, -s[1] / l); U.push(lx / t, lz / t);
  };
  if (a.shape === 'circle') {
    const nr = Math.max(8, Math.min(40, Math.round(Math.min(hw, hd) / 1.5))), ns = 64;
    put(0, 0);
    for (let k = 1; k <= nr; k++) for (let j = 0; j < ns; j++) { const an = j / ns * Math.PI * 2, r = k / nr; put(Math.sin(an) * hw * r, Math.cos(an) * hd * r); }
    const at = (k, j) => 1 + (k - 1) * ns + (j % ns);
    for (let j = 0; j < ns; j++) I.push(at(1, j), at(1, j + 1), 0);
    for (let k = 1; k < nr; k++) for (let j = 0; j < ns; j++) I.push(at(k + 1, j), at(k + 1, j + 1), at(k, j + 1), at(k + 1, j), at(k, j + 1), at(k, j));
  } else {
    const seg = (len) => Math.max(10, Math.min(96, Math.round(len / 1.5))), nx = seg(a.size[0]), nz = seg(a.size[1]);
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) put(-hw + 2 * hw * i / nx, -hd + 2 * hd * j / nz);
    const at = (i, j) => j * (nx + 1) + i;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) I.push(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i + 1, j));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  return g;
}
