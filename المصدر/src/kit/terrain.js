// التلال والأودية: المساحة التي لها ارتفاع ("height") ترتفع أرضها قبّةً ناعمة أعلاها في الوسط (أو تنخفض حوضاً ناعماً أعمقه في الوسط
// إن كان سالباً)، وتعود إلى مستوى الأرض عند أطرافها بميلٍ صفر فلا حافة ظاهرة.
// الدوالّ هنا هي المرجع الوحيد لشكل التلّ: منها يُبنى مجسّمه، ومنها يُجاب «ما ارتفاع الأرض هنا؟» للقيادة والمشي ووضع الأجسام.
import * as THREE from 'three';
import { DEG } from './util.js';

/** حدّ الارتفاع والعمق: لا حدّ عملياً (يختار المستخدم ما يشاء صعوداً ونزولاً) — الرقم حارسٌ من القيم الفاسدة فقط */
export const HILL_LIMIT = 100000;
export function hillMax() { return HILL_LIMIT; }
/** الارتفاع الفعلي: موجب = تلّ (قبّة)، سالب = وادٍ (حوضٌ بالشكل نفسه مقلوباً)، 0 = سهل. الماء لا يكون تلّاً ولا وادياً */
export function hillH(a) { const h = +a.height; return h && isFinite(h) && a.type !== 'water' ? Math.max(-HILL_LIMIT, Math.min(HILL_LIMIT, h)) : 0; }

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

/** دقّة شبكة المجسّم: الدائرة [حلقات، قطاعات]، والمستطيل [أعمدة، صفوف] — يقرؤها المجسّم ودالّة ارتفاعه معاً */
export function hillRes(a) {
  const hw = a.size[0] / 2, hd = a.size[1] / 2;
  if (a.shape === 'circle') return [Math.max(8, Math.min(90, Math.round(Math.min(hw, hd) / 1.5))), Math.max(64, Math.min(192, Math.round(Math.PI * 2 * Math.max(hw, hd) / 6)))];
  const seg = (len) => Math.max(10, Math.min(160, Math.round(len / 1.5)));
  return [seg(a.size[0]), seg(a.size[1])];
}
/**
 * ارتفاع السطح المرسوم نفسه عند (x, z): من مثلثات المجسّم لا من المنحنى — فلا يختلف ما يُرى عمّا تقف عليه السيارة والشارع
 * (في التلّ أو المنخفض الواسع يبعد المثلث المستقيم عن المنحنى عشرات السنتيمترات: كان يدفن الشارع ويُغرق السيارة)
 */
export function hillMeshAt(a, x, z) {
  const H = hillH(a); if (!H) return 0;
  const hw = a.size[0] / 2, hd = a.size[1] / 2, dx = x - a.pos[0], dz = z - a.pos[1], rot = (a.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot);
  const lx = dx * c - dz * s, lz = dx * s + dz * c, f = (px, pz) => hillLocal(a, px, pz, H);
  const tri = (ax, az, bx, bz, cx, cz) => {                     // ارتفاع النقطة في مستوى المثلث
    const ha = f(ax, az), hb = f(bx, bz), hc = f(cx, cz), d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-12) return ha;
    const l1 = ((bz - cz) * (lx - cx) + (cx - bx) * (lz - cz)) / d, l2 = ((cz - az) * (lx - cx) + (ax - cx) * (lz - cz)) / d;
    return l1 * ha + l2 * hb + (1 - l1 - l2) * hc;
  };
  if (a.shape === 'circle') {
    const u = lx / hw, v = lz / hd, rho = Math.hypot(u, v); if (rho >= 1) return 0;
    const [nr, ns] = hillRes(a), th = ((Math.atan2(u, v) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2), j = Math.min(ns - 1, Math.floor(th / (Math.PI * 2) * ns)), k = Math.min(nr - 1, Math.floor(rho * nr));
    const V = (kk, jj) => { const an = (jj % ns) / ns * Math.PI * 2, r = kk / nr; return [Math.sin(an) * hw * r, Math.cos(an) * hd * r]; };
    if (k === 0) { const A = V(1, j), B = V(1, j + 1); return tri(A[0], A[1], B[0], B[1], 0, 0); }
    const A = V(k + 1, j), B = V(k + 1, j + 1), C = V(k, j + 1), D = V(k, j);
    // القطعة بين القطر (k+1,j)–(k,j+1): المثلثان كما في المجسّم
    const side = (C[0] - A[0]) * (lz - A[1]) - (C[1] - A[1]) * (lx - A[0]), sB = (C[0] - A[0]) * (B[1] - A[1]) - (C[1] - A[1]) * (B[0] - A[0]);
    return side * sB >= 0 ? tri(A[0], A[1], B[0], B[1], C[0], C[1]) : tri(A[0], A[1], C[0], C[1], D[0], D[1]);
  }
  if (Math.abs(lx) >= hw || Math.abs(lz) >= hd) return 0;
  const [nx, nz] = hillRes(a), fu = (lx + hw) / (2 * hw) * nx, fv = (lz + hd) / (2 * hd) * nz, i = Math.min(nx - 1, Math.floor(fu)), j = Math.min(nz - 1, Math.floor(fv));
  const X = (ii) => -hw + 2 * hw * ii / nx, Z = (jj) => -hd + 2 * hd * jj / nz;
  return fv - j >= fu - i ? tri(X(i), Z(j), X(i), Z(j + 1), X(i + 1), Z(j + 1)) : tri(X(i), Z(j), X(i + 1), Z(j + 1), X(i + 1), Z(j));
}
/** مجسّم التلّ: شبكة تتبع الارتفاع، بأسطح ناعمة (اتجاهات محسوبة من الميل) وخامة مفروشة من فوق. t: مقاس بلاطة الخامة بالمتر */
export function hillGeometry(a, t) {
  const H = hillH(a), hw = a.size[0] / 2, hd = a.size[1] / 2, P = [], N = [], U = [], I = [];
  const put = (lx, lz) => {
    const s = slopeLocal(a, lx, lz, H), l = Math.hypot(s[0], 1, s[1]);
    P.push(lx, hillLocal(a, lx, lz, H), lz); N.push(-s[0] / l, 1 / l, -s[1] / l); U.push(lx / t, lz / t);
  };
  if (a.shape === 'circle') {
    const [nr, ns] = hillRes(a);
    put(0, 0);
    for (let k = 1; k <= nr; k++) for (let j = 0; j < ns; j++) { const an = j / ns * Math.PI * 2, r = k / nr; put(Math.sin(an) * hw * r, Math.cos(an) * hd * r); }
    const at = (k, j) => 1 + (k - 1) * ns + (j % ns);
    for (let j = 0; j < ns; j++) I.push(at(1, j), at(1, j + 1), 0);
    for (let k = 1; k < nr; k++) for (let j = 0; j < ns; j++) I.push(at(k + 1, j), at(k + 1, j + 1), at(k, j + 1), at(k + 1, j), at(k, j + 1), at(k, j));
  } else {
    const [nx, nz] = hillRes(a);
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) put(-hw + 2 * hw * i / nx, -hd + 2 * hd * j / nz);
    const at = (i, j) => j * (nx + 1) + i;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) I.push(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i + 1, j));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  return g;
}

// ---------------- الماء: قاع يميل من الشاطئ إلى العمق ----------------
export const WATER_DEPTH = 1.5;           // العمق الافتراضي (م)
export const WATER_OUT = 1 / 14;          // ميل اليابسة خارج حدّ الماء (تصعد عليه أمواج الشاطئ)
export const WAVE_AMP = 0.38;             // ارتفاع مدّ موجة الشاطئ (م) ⇒ تتقدّم على اليابسة نحو 5 أمتار
/** أقصى عمق لمساحة الماء */
export function waterMax(a) { return a.depth > 0 ? a.depth : WATER_DEPTH; }
/** عرض «الشاطئ»: المسافة من الحافة حتى يبلغ القاع عمقه الأقصى */
export function waterBeach(a) { const m = Math.min(a.size[0], a.size[1]) / 2; return Math.max(0.5, Math.min(Math.max(1.5, waterMax(a) * 4.5), m * 0.9)); }
/** عرض ضفّة طريق الماء: ناعمة (ضفّة ضحلة تنحدر إلى العمق) أو حادّة (قناة يبلغ ماؤها حافتها) */
export function waterBank(hw, soft) { return soft ? Math.min(hw * 0.9, Math.max(1.5, WATER_DEPTH * 4.5)) : Math.min(hw * 0.5, 0.35); }
/** عمق القاع عند نقطة: صفر عند الحافة، ويزداد بنعومة نحو الداخل حتى العمق الأقصى؛ خارج المساحة سالب (يابسة ترتفع بميل لطيف) */
export function waterDepthAt(a, x, z) {
  const dx = x - a.pos[0], dz = z - a.pos[1], rot = (a.rot || 0) * Math.PI / 180, c = Math.cos(rot), s = Math.sin(rot);
  const lx = dx * c - dz * s, lz = dx * s + dz * c, hw = a.size[0] / 2, hd = a.size[1] / 2;
  const e = a.shape === 'circle' ? (1 - Math.hypot(lx / (hw || 1), lz / (hd || 1))) * Math.min(hw, hd) : Math.min(hw - Math.abs(lx), hd - Math.abs(lz));
  if (e <= 0) return e * WATER_OUT;
  const t = Math.min(1, e / waterBeach(a)); return waterMax(a) * t * t * (3 - 2 * t);
}
