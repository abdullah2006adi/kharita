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
  if (a.shape === 'circle') return [Math.max(8, Math.min(110, Math.round(Math.min(hw, hd) / 1.5))), Math.max(64, Math.min(352, Math.round(Math.PI * 2 * Math.max(hw, hd) / 4.5)))];
  const seg = (len) => Math.max(10, Math.min(240, Math.round(len / 1.5)));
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
    const [nr, ns] = hillRes(a), th = ((Math.atan2(u, v) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2), j = Math.min(ns - 1, Math.floor(th / (Math.PI * 2) * ns)), k = Math.min(nr - 1, Math.floor(ringT(rho) * nr));
    const V = (kk, jj) => { const an = (jj % ns) / ns * Math.PI * 2, r = ringR(kk / nr); return [Math.sin(an) * hw * r, Math.cos(an) * hd * r]; };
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

// ---------------- الطبقات: كل مساحة تجلس على ما تحتها ----------------
// شبكة مجسّم المساحة في إطارها المحلي — منها يُبنى المجسّم، ومنها يُسأل «ما ارتفاع سطحها هنا؟» فلا يختلف ما يُرى عمّا يُقاد عليه.
// ارتفاع كل رأس = شكل المساحة نفسها (تلّ أو وادٍ أو صفر للمسطّحة) + ارتفاع ما تحتها من طبقات عند ذلك الرأس.
/**
 * res: دقّة الشبكة (كما في hillRes)، ext: امتداد خارج حدّ المساحة (للمسطّحة ذات الحدود المختلطة والماء).
 * الدائرة: رأس الوسط ثم حلقات × قطاعات. المستطيل: (nx+1) × (nz+1)
 */
export function areaGrid(a, res, ext = 0) {
  const circ = a.shape === 'circle', hw = a.size[0] / 2, hd = a.size[1] / 2, ew = hw + ext, ed = hd + ext, [n0, n1] = res || hillRes(a);
  return { circ, hw, hd, ew, ed, n0, n1, count: circ ? 1 + n0 * n1 : (n0 + 1) * (n1 + 1) };
}
/** دقّة شبكة المساحة المسطّحة التي تُفرش على تضاريس: خلايا صغيرة تتبع مثلثات ما تحتها */
export function drapeRes(a, ext = 0, cell = 2.2) {
  const hw = a.size[0] / 2 + ext, hd = a.size[1] / 2 + ext;
  if (a.shape === 'circle') return [Math.max(6, Math.min(110, Math.round(Math.min(hw, hd) / cell))), Math.max(48, Math.min(200, Math.round(Math.PI * 2 * Math.max(hw, hd) / (cell * 1.6))))];
  const seg = (len) => Math.max(2, Math.min(200, Math.round(len / cell)));
  return [seg(hw * 2), seg(hd * 2)];
}
/**
 * توزيع الحلقات في الدائرة: متقاربة عند الحافّة وعند المركز، متباعدة في الوسط.
 * (بتوزيعٍ متساوٍ تبقى آخر حلقة مرتفعةً عن الحافّة، فينكسر الميل عند أسفل التلّ وتُحَسّ «تعرّجات» — وهذا يُذيبها)
 */
export const ringR = (t) => (1 - Math.cos(Math.PI * t)) / 2;
export const ringT = (r) => Math.acos(Math.max(-1, Math.min(1, 1 - 2 * r))) / Math.PI;
/** موضع الرأس i المحلي → out [lx, lz] */
export function gridVertex(g, i, out) {
  if (g.circ) {
    if (i === 0) { out[0] = 0; out[1] = 0; return out; }
    const k = ((i - 1) / g.n1 | 0) + 1, j = (i - 1) % g.n1, an = j / g.n1 * Math.PI * 2, r = ringR(k / g.n0);
    out[0] = Math.sin(an) * g.ew * r; out[1] = Math.cos(an) * g.ed * r; return out;
  }
  const ii = i % (g.n0 + 1), jj = (i / (g.n0 + 1)) | 0;
  out[0] = -g.ew + 2 * g.ew * ii / g.n0; out[1] = -g.ed + 2 * g.ed * jj / g.n1; return out;
}
/** مثلثات الشبكة (بترتيبٍ وجهه إلى الأعلى) */
export function gridIndex(g) {
  const I = [];
  if (g.circ) {
    const nr = g.n0, ns = g.n1, at = (k, j) => 1 + (k - 1) * ns + (j % ns);
    for (let j = 0; j < ns; j++) I.push(at(1, j), at(1, j + 1), 0);
    for (let k = 1; k < nr; k++) for (let j = 0; j < ns; j++) I.push(at(k + 1, j), at(k + 1, j + 1), at(k, j + 1), at(k + 1, j), at(k, j + 1), at(k, j));
  } else {
    const nx = g.n0, nz = g.n1, at = (i, j) => j * (nx + 1) + i;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) I.push(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i + 1, j));
  }
  return I;
}
const _va = [0, 0], _vb = [0, 0], _vc = [0, 0];
/**
 * المثلث الذي تقع فيه النقطة المحلية (lx, lz): يملأ out بأرقام رؤوسه الثلاثة وأوزانها (i0,i1,i2,w0,w1,w2) ويعيد true،
 * أو false إن كانت خارج الشبكة. (المثلثات هي مثلثات gridIndex نفسها)
 */
export function gridLocate(g, lx, lz, out) {
  let i0, i1, i2;
  if (g.circ) {
    const u = lx / g.ew, v = lz / g.ed, rho = Math.hypot(u, v); if (rho >= 1) return false;
    const nr = g.n0, ns = g.n1, th = ((Math.atan2(u, v) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2), j = Math.min(ns - 1, Math.floor(th / (Math.PI * 2) * ns)), at = (k, jj) => 1 + (k - 1) * ns + (jj % ns);
    // الحلقة: بين مضلّعَي الحلقتين k و k+1 (المضلّع داخل الدائرة: الحلقة تُحسب من الوتر لا من القوس)
    const a0 = j / ns * Math.PI * 2, a1 = (j + 1) / ns * Math.PI * 2, ex = Math.sin(a1) - Math.sin(a0), ez = Math.cos(a1) - Math.cos(a0);
    const den = Math.sin(a0) * ez - Math.cos(a0) * ex, t = den ? (u * ez - v * ex) / den : rho;        // نسبة بُعد النقطة إلى وتر الحلقة الخارجية
    if (t >= 1) return false;
    const k = Math.min(nr - 1, Math.floor(ringT(t) * nr));
    if (k === 0) { i0 = at(1, j); i1 = at(1, j + 1); i2 = 0; }
    else {
      const A = at(k + 1, j), B = at(k + 1, j + 1), C = at(k, j + 1), D = at(k, j);
      gridVertex(g, A, _va); gridVertex(g, C, _vc); gridVertex(g, B, _vb);
      const side = (_vc[0] - _va[0]) * (lz - _va[1]) - (_vc[1] - _va[1]) * (lx - _va[0]), sB = (_vc[0] - _va[0]) * (_vb[1] - _va[1]) - (_vc[1] - _va[1]) * (_vb[0] - _va[0]);
      if (side * sB >= 0) { i0 = A; i1 = B; i2 = C; } else { i0 = A; i1 = C; i2 = D; }
    }
  } else {
    if (Math.abs(lx) >= g.ew || Math.abs(lz) >= g.ed) return false;
    const nx = g.n0, nz = g.n1, fu = (lx + g.ew) / (2 * g.ew) * nx, fv = (lz + g.ed) / (2 * g.ed) * nz, i = Math.min(nx - 1, Math.floor(fu)), j = Math.min(nz - 1, Math.floor(fv)), at = (ii, jj) => jj * (nx + 1) + ii;
    if (fv - j >= fu - i) { i0 = at(i, j); i1 = at(i, j + 1); i2 = at(i + 1, j + 1); } else { i0 = at(i, j); i1 = at(i + 1, j + 1); i2 = at(i + 1, j); }
  }
  gridVertex(g, i0, _va); gridVertex(g, i1, _vb); gridVertex(g, i2, _vc);
  const d = (_vb[1] - _vc[1]) * (_va[0] - _vc[0]) + (_vc[0] - _vb[0]) * (_va[1] - _vc[1]);
  let w0 = 1, w1 = 0;
  if (Math.abs(d) > 1e-12) { w0 = ((_vb[1] - _vc[1]) * (lx - _vc[0]) + (_vc[0] - _vb[0]) * (lz - _vc[1])) / d; w1 = ((_vc[1] - _va[1]) * (lx - _vc[0]) + (_va[0] - _vc[0]) * (lz - _vc[1])) / d; }
  out.i0 = i0; out.i1 = i1; out.i2 = i2; out.w0 = w0; out.w1 = w1; out.w2 = 1 - w0 - w1;
  return true;
}
const TAU = Math.PI * 2;
/** كاتمَل-روم: منحنى يمرّ بالنقاط الأربع وميله متّصل، فلا ينكسر الميل عند حدود الخلايا */
const crom = (p0, p1, p2, p3, t) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - 3 * p2 + p3 - p0) * t3);
};
/**
 * الارتفاع الناعم بإحداثيات الشبكة نفسها: المستطيل (عمود، صف) من 0 إلى (n0، n1) — والدائرة (قطاع، حلقة): الحلقة من 0 (المركز) إلى n0.
 * هو «سطح الأرض» الواحد: منه تُقاد السيارة، وعليه تقع رؤوس المجسّم المرسوم كلها (رؤوس الشبكة وما يُضاف بينها حيث ينحني السطح)
 */
function smoothP(g, hy, a, b) {
  // خارج الشبكة تُمدّ الارتفاعات على استقامتها (لا تُكرَّر): فالسطح المستوي المائل يبقى مستوياً حتى حافّة الطبقة، ولا ينكسر ميله عندها
  if (g.circ) {
    const nr = g.n0, ns = g.n1, hf = Math.round(ns / 2), j = Math.floor(a), ta = a - j, k = Math.min(nr, Math.floor(b)), tr = b - k;
    const R = (kk, jj) => hy[1 + (kk - 1) * ns + (((jj % ns) + ns) % ns)];
    const H = (kk, jj) => (kk === 0 ? hy[0] : kk < 0 ? R(Math.min(nr, -kk), jj + hf) : kk > nr ? 2 * R(nr, jj) - R(nr - 1, jj) : R(kk, jj));   // (ما وراء المركز: الحلقة نفسها من الجهة المقابلة)
    const ring = (kk) => crom(H(kk, j - 1), H(kk, j), H(kk, j + 1), H(kk, j + 2), ta);
    return crom(ring(k - 1), ring(k), ring(k + 1), ring(k + 2), tr);
  }
  const nx = g.n0, nz = g.n1, i = Math.max(0, Math.min(nx - 1, Math.floor(a))), tu = a - i, j = Math.max(0, Math.min(nz - 1, Math.floor(b))), tv = b - j;
  const R = (p, q) => hy[q * (nx + 1) + p];
  const Cq = (p, q) => (p < 0 ? 2 * R(0, q) - R(1, q) : p > nx ? 2 * R(nx, q) - R(nx - 1, q) : R(p, q));
  const C = (p, q) => (q < 0 ? 2 * Cq(p, 0) - Cq(p, 1) : q > nz ? 2 * Cq(p, nz) - Cq(p, nz - 1) : Cq(p, q));
  const row = (jj) => crom(C(i - 1, jj), C(i, jj), C(i + 1, jj), C(i + 2, jj), tu);
  return crom(row(j - 1), row(j), row(j + 1), row(j + 2), tv);
}
/**
 * ارتفاع ناعم من ارتفاعات رؤوس الشبكة نفسها (يمرّ بالرؤوس كما يمرّ المجسّم، لكن ميله متّصل بين الخلايا).
 * مستوى المثلّث ينكسر ميله عند كل حدّ مثلّث، فترتجّ السيارة وتُحَسّ «تعرّجات» في المنحدرات — وهذا يزيلها من أصلها.
 * يعيد العدد، أو null إن كانت النقطة خارج الشبكة.
 */
export function gridSmoothY(g, hy, lx, lz) {
  if (g.circ) {
    const u = lx / g.ew, v = lz / g.ed, rho = Math.hypot(u, v); if (rho >= 1) return null;
    const th = ((Math.atan2(u, v) % TAU) + TAU) % TAU;
    return smoothP(g, hy, th / TAU * g.n1, ringT(rho) * g.n0);
  }
  if (Math.abs(lx) >= g.ew || Math.abs(lz) >= g.ed) return null;
  return smoothP(g, hy, (lx + g.ew) / (2 * g.ew) * g.n0, (lz + g.ed) / (2 * g.ed) * g.n1);
}
/**
 * ارتفاعات رؤوس الشبكة: شكل المساحة نفسها + base(x, z) ارتفاع ما تحتها عند الرأس في العالم (أو بلا base: على أرضٍ مستوية).
 * تعيد Float32Array بعدد الرؤوس
 */
export function gridHeights(a, g, base, fade) {
  const H = hillH(a), hy = new Float32Array(g.count), rot = (a.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot), v = [0, 0];
  for (let i = 0; i < g.count; i++) {
    gridVertex(g, i, v);
    const wx = a.pos[0] + v[0] * c + v[1] * s, wz = a.pos[1] - v[0] * s + v[1] * c;
    let y = H ? hillLocal(a, v[0], v[1], H) : 0;
    if (y && fade) y *= fade(wx, wz);                                 // قرب ما مُسح منها بالممحاة تنخفض التضاريس ناعمةً إلى ما تحتها
    if (base) y += base(wx, wz);
    hy[i] = y;
  }
  return hy;
}
/**
 * المسطّحة المفروشة على تضاريس: مثلثاتها غير مثلثات ما تحتها، فبين رؤوسها قد يعلو ما تحتها عليها شيئاً يسيراً (على القمم المحدّبة).
 * نقيس ذلك في وسط كل مثلث ونرفع رؤوسه بقدره، ثم نرفعها كلها eps: فلا ينتأ ما تحتها من خلالها (ومن ارتفاعاتها نفسها تُقاد السيارة عليها)
 */
export function drapeLift(a, g, hy, base, eps = 0.03) {
  const I = gridIndex(g), rot = (a.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot), A = [0, 0], B = [0, 0], C = [0, 0], up = new Float32Array(g.count);
  for (let t = 0; t < I.length; t += 3) {
    const i0 = I[t], i1 = I[t + 1], i2 = I[t + 2]; gridVertex(g, i0, A); gridVertex(g, i1, B); gridVertex(g, i2, C);
    const lx = (A[0] + B[0] + C[0]) / 3, lz = (A[1] + B[1] + C[1]) / 3;
    const v = base(a.pos[0] + lx * c + lz * s, a.pos[1] - lx * s + lz * c) - (hy[i0] + hy[i1] + hy[i2]) / 3;
    if (v > 0) { if (v > up[i0]) up[i0] = v; if (v > up[i1]) up[i1] = v; if (v > up[i2]) up[i2] = v; }
  }
  for (let i = 0; i < g.count; i++) hy[i] += Math.min(0.6, up[i]) + eps;
  return hy;
}
/** أقصى ما يبعد المجسّم المرسوم عن سطح الأرض الناعم (م، عمودياً على السطح)، وأقصى تقسيمٍ للخلية الواحدة */
export const MESH_TOL = 0.035, MESH_NMAX = 10;
/**
 * مجسّم المساحة من شبكتها وارتفاعات رؤوسها. t: مقاس بلاطة الخامة بالمتر.
 * القاعدة: «ما يُرسم هو ما يُقاد عليه». السيارة تسير على السطح الناعم المارّ برؤوس الشبكة (gridSmoothY)، والمثلّث المستقيم بين
 * رؤوسٍ متباعدة يبعد عن ذلك السطح حيث ينحني (قمّة الكثيب وسفحه وقدمه): فتُرى السيارة غائصةً في الرمل أو معلّقةً فوقه.
 * فتُقسَّم كل خليةٍ يبعد مثلّثاها عن السطح أكثر من tol إلى n×n، ورؤوسها الجديدة على السطح نفسه — وحيث الأرض مستوية تبقى الخلية كما هي.
 * الحدّ بين خليتين يُقسَّم بأدقّ الاثنتين فتشتركان في رؤوسه: لا شقّ بينهما. (tol = 0: الشبكة كما هي)
 */
export function gridGeometry(g, hy, t, tol = MESH_TOL) {
  const circ = g.circ, NA = circ ? g.n1 : g.n0, NB = g.circ ? g.n0 : g.n1, B0 = circ ? 1 : 0, nbc = NB - B0;
  const V = circ ? (a, b) => 1 + (b - 1) * NA + (((a % NA) + NA) % NA) : (a, b) => b * (NA + 1) + a;
  const pos = circ
    ? (a, b, o) => { const an = a / NA * TAU, r = ringR(b / NB); o[0] = Math.sin(an) * g.ew * r; o[1] = Math.cos(an) * g.ed * r; return o; }
    : (a, b, o) => { o[0] = -g.ew + 2 * g.ew * a / NA; o[1] = -g.ed + 2 * g.ed * b / NB; return o; };
  const P = new Array(g.count * 3), U = new Array(g.count * 2), v = [0, 0];
  for (let i = 0; i < g.count; i++) { gridVertex(g, i, v); P[i * 3] = v[0]; P[i * 3 + 1] = hy[i]; P[i * 3 + 2] = v[1]; U[i * 2] = v[0] / t; U[i * 2 + 1] = v[1] / t; }
  // ---- كم تبعد كل خليةٍ عن السطح؟ ----
  let L = null;
  if (tol > 0 && NA > 0 && nbc > 0) {
    const dev = new Float32Array(NA * nbc), SP = [[0.5, 0.5], [0.25, 0.75], [0.75, 0.25], [0.5, 0], [0, 0.5], [0.5, 1], [1, 0.5], [0.25, 0.25], [0.75, 0.75]], q = [0, 0];
    const plane = (i0, i1, i2, x, z) => {                 // ارتفاع مستوى المثلّث عند (x, z)، ومركّبة عموديّه الرأسية
      const ax = P[i0 * 3], ay = P[i0 * 3 + 1], az = P[i0 * 3 + 2], ux = P[i1 * 3] - ax, uy = P[i1 * 3 + 1] - ay, uz = P[i1 * 3 + 2] - az, wx = P[i2 * 3] - ax, wy = P[i2 * 3 + 1] - ay, wz = P[i2 * 3 + 2] - az;
      const ny = uz * wx - ux * wz; if (Math.abs(ny) < 1e-12) return null;
      const nx = uy * wz - uz * wy, nz = ux * wy - uy * wx;
      q[0] = ay - (nx * (x - ax) + nz * (z - az)) / ny; q[1] = Math.abs(ny) / Math.hypot(nx, ny, nz); return q;
    };
    // فرزٌ سريع: الخلية التي ارتفاعات جوارها على استقامة واحدة (فروقها الثانية والتواؤها دون الحدّ بكثير) مستويةٌ لا تُقاس
    const Hc = circ ? (a, b) => (b <= 0 ? hy[0] : hy[V(a, Math.min(NB, b))]) : (a, b) => hy[V(Math.max(0, Math.min(NA, a)), Math.max(0, Math.min(NB, b)))];
    const bend = (ci, b) => {
      let m = 0;
      for (let da = 0; da <= 1; da++) for (let db = 0; db <= 1; db++) {
        const h = Hc(ci + da, b + db), ea = Math.abs(Hc(ci + da - 1, b + db) - 2 * h + Hc(ci + da + 1, b + db)), eb = Math.abs(Hc(ci + da, b + db - 1) - 2 * h + Hc(ci + da, b + db + 1));
        if (ea > m) m = ea; if (eb > m) m = eb;
      }
      return m * 0.25 + Math.abs(Hc(ci, b) - Hc(ci + 1, b) - Hc(ci, b + 1) + Hc(ci + 1, b + 1)) * 0.25;
    };
    let any = false;
    for (let cj = 0; cj < nbc; cj++) for (let ci = 0; ci < NA; ci++) {
      const b = cj + B0; if (bend(ci, b) < tol * 0.6) continue;
      const v00 = V(ci, b), v10 = V(ci + 1, b), v01 = V(ci, b + 1), v11 = V(ci + 1, b + 1);
      let e = 0;
      for (const [su, sv] of SP) {
        pos(ci + su, b + sv, v);
        const pl = circ ? (su + sv >= 1 ? plane(v01, v11, v10, v[0], v[1]) : plane(v01, v10, v00, v[0], v[1])) : (sv >= su ? plane(v00, v01, v11, v[0], v[1]) : plane(v00, v11, v10, v[0], v[1]));
        if (!pl) continue;
        const d = Math.abs(smoothP(g, hy, ci + su, b + sv) - pl[0]) * pl[1]; if (d > e) e = d;
      }
      dev[cj * NA + ci] = e; if (e > tol) any = true;
    }
    if (any) {
      // ما يُضاف من مثلثات له سقف (ضعف الأصل، ولا أقلّ من 60 ألفاً): فإن زاد عليه ارتُخي الحدّ قليلاً حتى يسعه
      L = new Uint8Array(NA * nbc); const cap = Math.max(60000, NA * nbc * 2), W = new Float64Array((MESH_NMAX + 1) * (MESH_NMAX + 1));
      // أبعدُ ما في خليةٍ قُسّمت n×n عن السطح: في وسط كل جزءٍ منها (بأيّ قطريه قُسم) وفي منتصف ضلعيه
      const left = (ci, b, n, ny) => {
        const m = n + 1; for (let jb = 0; jb <= n; jb++) for (let ia = 0; ia <= n; ia++) W[jb * m + ia] = smoothP(g, hy, ci + ia / n, b + jb / n);
        let e = 0;
        for (let jb = 0; jb < n; jb++) for (let ia = 0; ia < n; ia++) {
          const s00 = W[jb * m + ia], s10 = W[jb * m + ia + 1], s01 = W[(jb + 1) * m + ia], s11 = W[(jb + 1) * m + ia + 1], a0 = ci + ia / n, b0 = b + jb / n, h = 0.5 / n;
          const sc = smoothP(g, hy, a0 + h, b0 + h), dc = Math.max(Math.abs(sc - (s01 + s10) / 2), Math.abs(sc - (s00 + s11) / 2)), da = Math.abs(smoothP(g, hy, a0 + h, b0) - (s00 + s10) / 2), db = Math.abs(smoothP(g, hy, a0, b0 + h) - (s00 + s01) / 2);
          if (dc > e) e = dc; if (da > e) e = da; if (db > e) e = db;
        }
        return e * ny;
      };
      // التقسيم يُقدَّر أولاً (البعد يصغر بمربّع التقسيم) ثم يُتحقَّق منه بالقياس نفسه ويُزاد إن بقي بُعد.
      // ولما يُضاف من مثلثات سقف (ضعف الأصل، ولا أقلّ من 60 ألفاً): فإن زاد عليه — في أرضٍ وعرة جداً — ارتُخي الحدّ قليلاً حتى يسعه
      for (let tl = tol, it = 0; it < 10; it++, tl *= 1.4) {
        let extra = 0;
        for (let cj = 0; cj < nbc && extra <= cap * 1.5; cj++) for (let ci = 0; ci < NA; ci++) {
          const k = cj * NA + ci; let n = dev[k] > tl ? Math.min(MESH_NMAX, Math.ceil(Math.sqrt(dev[k] / tl))) : 1;
          if (n > 1) {
            const b = cj + B0, v00 = V(ci, b), v10 = V(ci + 1, b), v01 = V(ci, b + 1); pos(ci + 0.5, b + 0.5, v);
            const pl = circ ? plane(v01, v10, v00, v[0], v[1]) : plane(v00, v01, V(ci + 1, b + 1), v[0], v[1]), ny = pl ? pl[1] : 1;
            while (n < MESH_NMAX && left(ci, b, n, ny) > tl) n++;
          }
          L[k] = n; extra += 2 * n * n - 2;
        }
        if (extra <= cap * 1.5) break;
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  if (!L) {
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(U), 2));
    geo.setIndex(gridIndex(g)); geo.computeVertexNormals();
    return geo;
  }
  // ---- المجسّم المقسَّم ----
  const I = []; let nv = g.count;
  const add = (a, b) => { pos(a, b, v); P.push(v[0], smoothP(g, hy, a, b), v[1]); U.push(v[0] / t, v[1] / t); return nv++; };
  const tri = (i0, i1, i2) => {                            // وجهه إلى الأعلى دائماً
    const ax = P[i0 * 3], az = P[i0 * 3 + 2], c = (P[i1 * 3 + 2] - az) * (P[i2 * 3] - ax) - (P[i1 * 3] - ax) * (P[i2 * 3 + 2] - az);
    if (c > 1e-10) I.push(i0, i1, i2); else if (c < -1e-10) I.push(i0, i2, i1);
  };
  const lv = (ci, cj) => (cj < 0 || cj >= nbc ? 0 : circ ? L[cj * NA + (((ci % NA) + NA) % NA)] : (ci < 0 || ci >= NA ? 0 : L[cj * NA + ci]));
  // رؤوس الحدود: حدٌّ على طول a عند الصف b (بين الخليتين فوقه وتحته)، وحدٌّ على طول b عند العمود a (بين الخليتين عن جانبيه)
  const EA = new Map(), EB = new Map();
  const edgeA = (ci, b) => {
    const key = (b - B0) * (NA + 1) + (circ ? ((ci % NA) + NA) % NA : ci); let r = EA.get(key); if (r) return r;
    const m = circ && b === 1 ? 1 : Math.max(lv(ci, b - B0 - 1), lv(ci, b - B0), 1);     // (حلقة الدائرة الأولى تلاصق مروحة المركز: تبقى بلا تقسيم)
    r = [V(ci, b)]; for (let k = 1; k < m; k++) r.push(add(ci + k / m, b)); r.push(V(ci + 1, b)); EA.set(key, r); return r;
  };
  const edgeB = (a, cj) => {
    const key = cj * (NA + 1) + (circ ? ((a % NA) + NA) % NA : a); let r = EB.get(key); if (r) return r;
    const m = Math.max(lv(a - 1, cj), lv(a, cj), 1), b = cj + B0;
    r = [V(a, b)]; for (let k = 1; k < m; k++) r.push(add(a, b + k / m)); r.push(V(a, b + 1)); EB.set(key, r); return r;
  };
  // شريطٌ بين خطّين من الرؤوس (حدّ الخلية الخارجي، وحدّ شبكتها الداخلية): يتقدّم على أقرب الطرفين فلا يطول مثلّث
  const zip = (O, I2) => {
    const M = O.length - 1, K = I2.length - 1, po = (k) => k / M, pi = (k) => (K ? (k + 1) / (K + 2) : 0.5);
    let p = 0, k = 0;
    while (p < M || k < K) {
      const stepO = k >= K || (p < M && Math.abs(po(p + 1) - pi(k)) <= Math.abs(pi(k + 1) - po(p)));
      if (stepO) { tri(O[p], O[p + 1], I2[k]); p++; } else { tri(I2[k], I2[k + 1], O[p]); k++; }
    }
  };
  if (circ) for (let j = 0; j < NA; j++) I.push(V(j, 1), V(j + 1, 1), 0);       // مروحة المركز كما هي
  for (let cj = 0; cj < nbc; cj++) for (let ci = 0; ci < NA; ci++) {
    const b = cj + B0, n = L[cj * NA + ci], eb = edgeA(ci, b), et = edgeA(ci, b + 1), el = edgeB(ci, cj), er = edgeB(ci + 1, cj);
    if (n === 1 && eb.length === 2 && et.length === 2 && el.length === 2 && er.length === 2) {
      const v00 = eb[0], v10 = eb[1], v01 = et[0], v11 = et[1];
      if (circ) I.push(v01, v11, v10, v01, v10, v00); else I.push(v00, v01, v11, v00, v11, v10);
      continue;
    }
    if (n === 1) {                                         // خليةٌ مستوية تجاور أدقّ منها: مروحة من وسطها إلى رؤوس حدودها
      const c = add(ci + 0.5, b + 0.5), loop = eb.concat(er.slice(1), et.slice(0, -1).reverse(), el.slice(1, -1).reverse());
      for (let k = 0; k < loop.length; k++) tri(c, loop[k], loop[(k + 1) % loop.length]);
      continue;
    }
    const G = []; for (let jb = 1; jb < n; jb++) { const row = []; for (let ia = 1; ia < n; ia++) row.push(add(ci + ia / n, b + jb / n)); G.push(row); }   // G[jb-1][ia-1]
    for (let jb = 0; jb < n - 2; jb++) for (let ia = 0; ia < n - 2; ia++) { tri(G[jb][ia], G[jb + 1][ia], G[jb + 1][ia + 1]); tri(G[jb][ia], G[jb + 1][ia + 1], G[jb][ia + 1]); }
    zip(eb, G[0]); zip(et, G[n - 2]); zip(el, G.map((r) => r[0])); zip(er, G.map((r) => r[n - 2]));
  }
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(U), 2));
  geo.setIndex(I); geo.computeVertexNormals();
  geo.userData.fine = { base: gridIndexCount(g), tris: I.length / 3, L };
  return geo;
}
/** عدد مثلثات الشبكة قبل التقسيم */
function gridIndexCount(g) { return g.circ ? g.n1 + (g.n0 - 1) * g.n1 * 2 : g.n0 * g.n1 * 2; }

// ---------------- الماء: قاع يميل من الشاطئ إلى العمق ----------------
export const WATER_DEPTH = 1.5;           // العمق الافتراضي (م)
// النهر (طريق بستايل الماء) يجري في مجرى: ضفّتاه تميلان قليلاً إلى الداخل حتى سطح الماء المنخفض عن الأرض RIVER_DROP، كالنهر الحقيقي.
// lip: شريط مستوٍ عند حافة الضفّة (تحته تنفتح الأرض للمجرى) · riverBank: عرض الضفّة المائلة (مع الشريط)
export const RIVER_DROP = 0.45, RIVER_LIP = 1.2;
export const riverBank = (hw, lip = RIVER_LIP) => Math.max(lip + 0.8, Math.min(hw - 0.6, Math.max(lip + 1.4, Math.min(5.5, hw * 0.45))));
const RK = [0, 0.259, 0.741, 1];          // نزول الضفّة عند أثلاثها (والمجسّم مثلثاتُه بين هذه النقاط نفسها: ما يُرى هو ما يُقاد عليه)
/** نسبة نزول الضفّة (0 عند حافتها ← 1 عند الماء) على بُعد e إلى الداخل من حافة النهر */
export function riverRamp(e, bank, lip = RIVER_LIP) { const t = (e - lip) / Math.max(0.1, bank - lip); if (t <= 0) return 0; if (t >= 1) return 1; const k = Math.min(2, Math.floor(t * 3)), u = t * 3 - k; return RK[k] + (RK[k + 1] - RK[k]) * u; }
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
