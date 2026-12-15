// الطريق: منحنى ناعم يمرّ بنقاط التحكّم، مع ارتفاع منساب ودعامات تحته
import * as THREE from 'three';
import { MeshBuilder, Grid, clamp, color } from './util.js';
import { ROAD_TYPES, GROUNDS } from './format.js';
import { surfaceMat, vertexMat, lineMat, groundOpts, layerY, layerOrder } from './materials.js';
import { waterMaterial } from './water.js';
import { WATER_DEPTH, waterBank } from './terrain.js';

const STEP = 1.6;             // طول القطعة الواحدة تقريباً (متر)
export const TUN_H = 6, TUN_ROOF = 0.8, TUN_WALL = 0.5, TUN_PAR = 0.7;   // النفق: ارتفاعه من الداخل، سُمك سقفه وجداره، وحاجز الجدار فوق الأرض
export const DECK_H = 3.2;    // من هذا الارتفاع يصير الطريق جسراً على أعمدة
// عند التقاء الطرق المرصوفة: حافةٌ يقابلها طريقٌ مرصوف على GAP_SHARP م أو أقل حادّةٌ (لا يذوب أسفلتها في الرمل فيظهر الرمل غيمةً وسط التقاطع)،
// والفجوة التي لا تزيد على GAP_FILL م تُسدّ بأسفلتٍ رسماً وفيزياءً (كانت شريط رمل ضيّقاً ترتجّ عليه السيارة ويطير منه الغبار)
export const GAP_FILL = 4, GAP_SHARP = 8, GAP_OVER = 0.8, EXT_MAX = GAP_FILL + GAP_OVER;   // (GAP_OVER: يتجاوز الامتداد حافةَ الطريق المقابل فيسدّ تعرّجاتها الصغيرة)
/** هل سطح الطريق مرصوف (أسفلت/خرسانة/أبيض)، لا ترابي ولا رملي ولا ماء؟ */
export function pavedRoad(r) { const k = r.ground || ''; return k ? /^(asphalt|concrete|white)/.test(k) : r.type !== 'dirt'; }
export const DECK_T = 0.7;    // سماكة بلاطة الجسر
export const RAIL_H = 0.8;    // ارتفاع الحاجز الجانبي
export const RAIL_T = 0.3;
const RAIL_MIN = 1.0;         // يظهر الحاجز الجانبي فوق هذا الارتفاع

const knot = (a, b) => Math.max(1e-3, Math.sqrt(Math.hypot(b[0] - a[0], b[2] - a[2])));
/** Catmull-Rom مركزي (لا يصنع عُقداً ولا التواءات) على المستوى الأفقي */
function cr(p0, p1, p2, p3, u, out) {
  const t1 = knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
  const t = t1 + (t2 - t1) * u;
  for (let q = 0; q < 2; q++) {
    const k = q * 2;
    const A1 = (t1 - t) / t1 * p0[k] + t / t1 * p1[k];
    const A2 = (t2 - t) / (t2 - t1) * p1[k] + (t - t1) / (t2 - t1) * p2[k];
    const A3 = (t3 - t) / (t3 - t2) * p2[k] + (t - t2) / (t3 - t2) * p3[k];
    const B1 = (t2 - t) / t2 * A1 + t / t2 * A2;
    const B2 = (t3 - t) / (t3 - t1) * A2 + (t - t1) / (t3 - t1) * A3;
    out[q] = (t2 - t) / (t2 - t1) * B1 + (t - t1) / (t2 - t1) * B2;
  }
}
/** ميول منحنى الارتفاع (PCHIP): ناعم ولا يتجاوز النقاط، فلا تظهر مطبّات غير مقصودة */
function pchip(S, H, closed) {
  const n = S.length, m = new Array(n).fill(0), d = [], h = [];
  for (let k = 0; k < n - 1; k++) { h[k] = Math.max(1e-6, S[k + 1] - S[k]); d[k] = (H[k + 1] - H[k]) / h[k]; }
  const inner = (a, b, h0, h1) => { if (a * b <= 0) return 0; const w1 = 2 * h1 + h0, w2 = h1 + 2 * h0; return (w1 + w2) / (w1 / a + w2 / b); };
  for (let k = 1; k < n - 1; k++) m[k] = inner(d[k - 1], d[k], h[k - 1], h[k]);
  if (closed) m[0] = m[n - 1] = inner(d[n - 2], d[0], h[n - 2], h[0]);
  else { m[0] = d[0]; m[n - 1] = d[n - 2]; }
  return m;
}

/** هندسة الطريق المحسوبة: عيّنات على المحور + استعلامات الارتفاع */
/**
 * خطّ موازٍ لمحور الطريق على بُعد offs[i] من كل عينة، بلا انطواء: في المنعطف الحادّ من الطريق العريض يرتدّ الخطّ الداخلي على نفسه
 * فيصنع أنشوطة صغيرة؛ نقصّها من نقطة تقاطعها فيبقى الحدّ الحقيقي للسطح (يغطّي داخل المنعطف كله) ولا تتداخل خطوطه. يعيد [x0,z0,x1,z1,...]
 */
/** صفوف المنعطف الأضيق من البعد o (تتقاطع فيه المقاطع العرضية فينطوي الحرف على نفسه): [[أول صف، آخر صف]...] — بالبحث نفسه في offsetCurve */
export function tightRanges(shape, o) {
  const { x, z, nx, nz, N, closed } = shape, P = new Float64Array(N * 2), segs = closed ? N : N - 1, out = [];
  for (let i = 0; i < N; i++) { P[2 * i] = x[i] + nx[i] * o; P[2 * i + 1] = z[i] + nz[i] * o; }
  const W = (i) => ((i % N) + N) % N, fwd = (i) => { const a = W(i), b = W(i + 1); return (P[2 * b] - P[2 * a]) * -nz[a] + (P[2 * b + 1] - P[2 * a + 1]) * nx[a]; };
  const hit = (a, b) => {
    const a0 = W(a), a1 = W(a + 1), b0 = W(b), b1 = W(b + 1);
    const px = P[2 * a0], pz = P[2 * a0 + 1], rx = P[2 * a1] - px, rz = P[2 * a1 + 1] - pz, qx = P[2 * b0], qz = P[2 * b0 + 1], sx = P[2 * b1] - qx, sz = P[2 * b1 + 1] - qz;
    const den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) return false;
    const t = ((qx - px) * sz - (qz - pz) * sx) / den, u = ((qx - px) * rz - (qz - pz) * rx) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  };
  const M = 48;
  for (let i = 0; i < segs; i++) {
    if (fwd(i) >= 0) continue;
    let e = i; while (e + 1 < segs + (closed ? N : 0) && e - i < M && fwd(e + 1) < 0) e++;
    let best = null;
    for (let a = i - 1; a >= i - M && (closed || a >= 0) && !best; a--) for (let b = e + 1; b <= e + M && (closed || b < segs); b++) if (hit(a, b)) { best = [a, b]; break; }
    if (best) { out.push([best[0] + 1, best[1]]); i = Math.max(i, best[1]); } else { out.push([i, e + 1]); i = e; }
  }
  return out;
}

export function offsetCurve(shape, offs) {
  const { x, z, y, nx, nz, N, closed } = shape, P = new Float64Array(N * 2), segs = closed ? N : N - 1;
  for (let i = 0; i < N; i++) { const o = typeof offs === 'number' ? offs : offs[i]; P[2 * i] = x[i] + nx[i] * o; P[2 * i + 1] = z[i] + nz[i] * o; }
  const W = (i) => ((i % N) + N) % N, fwd = (i) => { const a = W(i), b = W(i + 1); return (P[2 * b] - P[2 * a]) * -nz[a] + (P[2 * b + 1] - P[2 * a + 1]) * nx[a]; };
  const hit = (a, b) => {                                   // تقاطع القطعتين a→a+1 و b→b+1
    const a0 = W(a), a1 = W(a + 1), b0 = W(b), b1 = W(b + 1);
    const px = P[2 * a0], pz = P[2 * a0 + 1], rx = P[2 * a1] - px, rz = P[2 * a1 + 1] - pz, qx = P[2 * b0], qz = P[2 * b0 + 1], sx = P[2 * b1] - qx, sz = P[2 * b1 + 1] - qz;
    const den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) return null;
    const t = ((qx - px) * sz - (qz - pz) * sx) / den, u = ((qx - px) * rz - (qz - pz) * rx) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [px + rx * t, pz + rz * t] : null;
  };
  const M = 48;
  for (let i = 0; i < segs; i++) {
    if (fwd(i) >= 0) continue;
    let e = i; while (e + 1 < segs + (closed ? N : 0) && e - i < M && fwd(e + 1) < 0) e++;   // آخر قطعة راجعة
    let best = null;
    for (let a = i - 1; a >= i - M && (closed || a >= 0) && !best; a--) for (let b = e + 1; b <= e + M && (closed || b < segs); b++) { const q = hit(a, b); if (q) { best = [a, b, q]; break; } }
    // الطريق الذي يتغيّر ارتفاعه في المنعطف (كقدم القوس النازل وهو ينعطف) لا يُقصّ: صفوفه على ارتفاعات مختلفة يمرّ بعضها فوق بعض كالمنحدر الحلزوني،
    // وجمعُها في نقطة واحدة من فوق كان يقيم بينها ستارةً قائمة من سطح الطريق من الأرض إلى سطحه لا وجود لها في الفيزياء
    const flat = (k0, k1) => { if (!y) return true; let lo = Infinity, hi = -Infinity; for (let k = k0; k <= k1; k++) { const v = y[W(k)]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo <= 0.6; };
    if (best) { const [a, b, q] = best; if (!flat(a + 1, b)) { i = Math.max(i, e); continue; } for (let k = a + 1; k <= b; k++) { const j = W(k); P[2 * j] = q[0]; P[2 * j + 1] = q[1]; } i = Math.max(i, b); }
    else { if (!flat(i, e + 1)) { i = e; continue; } const j0 = W(i); for (let k = i + 1; k <= e + 1; k++) { const j = W(k); P[2 * j] = P[2 * j0]; P[2 * j + 1] = P[2 * j0 + 1]; } i = e; }
  }
  return P;
}

export class RoadShape {
  constructor(road, terr) {
    const P = road.points, n = P.length;
    const T = ROAD_TYPES[road.type] || ROAD_TYPES.asphalt;
    this.road = road; this.type = T;
    // الطريق المدمج بالمساحة (merge): جزءٌ من سطح الأرض نفسها كأنه لونٌ من ألوانها — على مستواها تماماً بلا ارتفاع ولا نفق ولا جسر،
    // فلا تصطدم به السيارة ولا تصعد عليه كطبقة، ويبقى له نوعه وخطوطه وأثره في القيادة
    this.merged = !!road.merge;
    this.width = road.width || T.width; this.hw = this.width / 2; this.lift = this.merged ? 0 : T.lift;
    this.closed = !!road.closed && n >= 3; this.rails = road.rails !== false;
    const xs = [], zs = [], node = [0], o = [0, 0];
    const get = (i) => {
      if (this.closed) return P[((i % n) + n) % n];
      if (i < 0) return [2 * P[0][0] - P[1][0], 0, 2 * P[0][2] - P[1][2]];
      if (i >= n) return [2 * P[n - 1][0] - P[n - 2][0], 0, 2 * P[n - 1][2] - P[n - 2][2]];
      return P[i];
    };
    const spans = this.closed ? n : n - 1;
    for (let k = 0; k < spans; k++) {
      const p0 = get(k - 1), p1 = get(k), p2 = get(k + 1), p3 = get(k + 2);
      const steps = clamp(Math.ceil(Math.hypot(p2[0] - p1[0], p2[2] - p1[2]) / STEP), 2, 120);
      for (let j = 0; j < steps; j++) { cr(p0, p1, p2, p3, j / steps, o); xs.push(o[0]); zs.push(o[1]); }
      node.push(xs.length);
    }
    if (!this.closed) { xs.push(P[n - 1][0]); zs.push(P[n - 1][2]); }
    const N = this.N = xs.length;
    this.segs = this.closed ? N : N - 1;
    const x = this.x = Float32Array.from(xs), z = this.z = Float32Array.from(zs);
    const s = this.s = new Float32Array(N);
    for (let i = 1; i < N; i++) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
    this.total = this.closed ? s[N - 1] + Math.hypot(x[0] - x[N - 1], z[0] - z[N - 1]) : s[N - 1];
    this.node = node;
    // الارتفاع
    const S = [], H = [];
    const drape = this.drape = (this.merged || !road.tunnel) && terr ? terr : null;     // الشارع مطبوعٌ على الأرض: ارتفاعه فوق سطحها (التلّ والوادي)
    const yMin = this.yMin = road.tunnel || drape ? -1000 : 0;          // النفق ينزل تحت الأرض، والمطبوع ينزل مع الوادي
    for (let k = 0; k < n; k++) { S.push(s[node[k]] || 0); H.push(this.merged ? 0 : Math.max(yMin, P[k][1] || 0)); }
    if (this.closed) { S.push(this.total); H.push(H[0]); }
    this.nodeS = S;
    const m = pchip(S, H, this.closed);
    const y = this.y = new Float32Array(N);
    let k = 0;
    for (let i = 0; i < N; i++) {
      while (k < S.length - 2 && s[i] >= S[k + 1]) k++;
      const hh = Math.max(1e-6, S[k + 1] - S[k]), t = clamp((s[i] - S[k]) / hh, 0, 1), t2 = t * t, t3 = t2 * t;
      y[i] = Math.max(yMin, (2 * t3 - 3 * t2 + 1) * H[k] + (t3 - 2 * t2 + t) * hh * m[k] + (-2 * t3 + 3 * t2) * H[k + 1] + (t3 - t2) * hh * m[k + 1]);
    }
    // ارتفاع الأرض تحت المحور: الشارع المطبوع يُرفع فوقها (ونقطةٌ ارتفاعها صفر تجلس على سطحها أينما كانت)
    const tg = this.tg = new Float32Array(N);
    if (drape) for (let i = 0; i < N; i++) { tg[i] = drape(x[i], z[i]); y[i] += tg[i]; }
    // العمودي الأيسر على اتجاه السير
    const nx = this.nx = new Float32Array(N), nz = this.nz = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = this.closed ? (i - 1 + N) % N : Math.max(0, i - 1), b = this.closed ? (i + 1) % N : Math.min(N - 1, i + 1);
      let tx = x[b] - x[a], tz = z[b] - z[a]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      nx[i] = tz; nz[i] = -tx;
    }
    // المنعطف الأضيق من نصف عرض الطريق تتقاطع فيه مقاطعه العرضية المتجاورة، فإن اختلفت ارتفاعاتها لزم السطحَ بينها أن يقوم قائماً
    // (ستارة إن جُمع حرفه الداخلي، والتفافاً كالشريط إن لم يُجمع) — ولا يُبنى طريقٌ حقيقي هكذا. فيُسوّى ارتفاعه في المنعطف (كمنعطفات الجبال الراجعة)
    // على ارتفاع نقطة المستخدم التي فيه (كقدم القوس على الأرض) أو ارتفاع وسطه، ويُنقل ما كان فيه من نزول أو صعود إلى ما قبله وما بعده:
    // يُضغط منحنى الارتفاع نفسه أفقياً بين النقطة السابقة وبداية المنعطف (وبين نهايته والنقطة التالية)، فيبقى شكله الذي رسمه المستخدم
    // ويبلغ المنعطفَ مستوياً بانحناءٍ رأسي ناعم كما تُبنى الطرق، لا بزاويةٍ حادّة يرتطم بها السائق
    if (!this.closed && !this.merged) {
      const hw = this.hw;
      const R = [...tightRanges(this, hw), ...tightRanges(this, -hw)].filter(([a, b]) => a >= 0 && b < N && b > a).sort((p, q) => p[0] - q[0]), M = [];
      for (const r of R) { const L = M[M.length - 1]; if (L && r[0] <= L[1] + 1) L[1] = Math.max(L[1], r[1]); else M.push([r[0], r[1]]); }
      const yAt = (v) => {                                        // الارتفاع الحالي على المسافة v (خطّياً بين العيّنات المتقاربة)
        if (v <= s[0]) return y[0]; if (v >= s[N - 1]) return y[N - 1];
        let a = 0, b = N - 1; while (b - a > 1) { const c = (a + b) >> 1; if (s[c] <= v) a = c; else b = c; }
        return y[a] + (y[b] - y[a]) * (v - s[a]) / Math.max(1e-6, s[b] - s[a]);
      };
      const slope = (v) => (yAt(v + 0.8) - yAt(v - 0.8)) / 1.6;
      // خريطة الضغط: u∈[0,1] → v∈[0,1] بهرميت؛ m0 و m1 ميلاها عند الطرفين (1 = ضغطٌ منتظم، lam = بلا ضغط هناك).
      // يبقى انحناء القمّة والقدم كما رسمه المستخدم (لا تحلّق السيارة عن القمّة أبكر، ولا ترتطم في القدم أشدّ) ويقع الضغط في وسط النزول؛
      // وإن كان الطريق يمرّ بارتفاع المنعطف مائلاً (بلا نقطة مستوية فيه) جُعل ميله عند حافة المنعطف صفراً فيبلغه بانحناء
      const herm = (u, m0, m1) => { const u2 = u * u, u3 = u2 * u; return (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) + (u3 - u2) * m1; };
      let prev = s[0];
      for (let k = 0; k < M.length; k++) {
        const [r0, r1] = M[k], sa = s[r0], sb = s[r1], next = k + 1 < M.length ? s[M[k + 1][0]] : s[N - 1];
        let lo = Infinity, hi = -Infinity; for (let q = r0; q <= r1; q++) { lo = Math.min(lo, y[q]); hi = Math.max(hi, y[q]); }
        if (hi - lo <= 0.05) { prev = sb; continue; }
        const mid = (sa + sb) / 2; let T = mid, bd = Infinity;
        for (let q = 0; q < n; q++) if (S[q] >= sa - 0.01 && S[q] <= sb + 0.01 && Math.abs(S[q] - mid) < bd) { bd = Math.abs(S[q] - mid); T = S[q]; }
        T = clamp(T, sa, sb);
        const Y = yAt(T), flatT = Math.abs(slope(T)) < 0.02, upd = [];
        // قبل المنعطف: [A، sa] يأخذ منحنى [A، T]. A أقرب نقطة قبله لا يزيد فيها الضغط على 2.5 (أو نهاية تسوية سابقة)
        const cand = [prev]; for (let q = 0; q < n; q++) if (S[q] > prev && S[q] < sa - 0.5) cand.push(S[q]);
        let A = cand[0]; for (let q = cand.length - 1; q >= 0; q--) { A = cand[q]; if ((sa - A) / (T - A) >= 0.4) break; }
        if (sa - A > 0.5 && T - sa > 0.01) {
          const lam = (sa - A) / (T - A), m0 = lam, m1 = flatT ? lam : 0;
          for (let q = 0; q < r0; q++) if (s[q] > A) upd.push([q, yAt(A + (T - A) * herm((s[q] - A) / (sa - A), m0, m1))]);
        }
        // بعد المنعطف: [sb، B] يأخذ منحنى [T، B]
        const cand2 = []; for (let q = 0; q < n; q++) if (S[q] > sb + 0.5 && S[q] < next) cand2.push(S[q]);
        cand2.push(next);
        let B = cand2[0]; for (let q = 0; q < cand2.length; q++) { B = cand2[q]; if ((B - sb) / (B - T) >= 0.4) break; }
        if (B - sb > 0.5 && sb - T > 0.01) {
          const lam = (B - sb) / (B - T), m0 = flatT ? lam : 0, m1 = lam;
          for (let q = r1 + 1; q < N; q++) if (s[q] < B) upd.push([q, yAt(T + (B - T) * herm((s[q] - sb) / (B - sb), m0, m1))]);
        }
        for (const [q, v] of upd) y[q] = Math.max(yMin, v);
        for (let q = r0; q <= r1; q++) y[q] = Y;
        prev = sb;
      }
    }
    // شبكة استعلام
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    // (بهامش امتداد الحافة الذي يسدّ الفجوة الضيّقة بين طريقين مرصوفين: extL/extR، يحدّدهما buildRoad)
    const g = this.grid = new Grid(12), hw = this.hw, hwX = hw + EXT_MAX;
    this.extL = this.extR = null; this.extMax = 0;
    for (let i = 0; i < this.segs; i++) {
      const j = (i + 1) % N;
      const ax = Math.min(x[i], x[j]) - hwX, bx = Math.max(x[i], x[j]) + hwX, az = Math.min(z[i], z[j]) - hwX, bz = Math.max(z[i], z[j]) + hwX;
      g.insert(i, ax, az, bx, bz);
      x0 = Math.min(x0, ax); z0 = Math.min(z0, az); x1 = Math.max(x1, bx); z1 = Math.max(z1, bz);
    }
    this.box = { x0, z0, x1, z1 };
    this.pillars = [];
  }

  /** أقرب نقطة على المحور: القطعة i والنسبة t والبعد الجانبي d (+ يسار) وارتفاع المحور */
  locate(px, pz, margin = 0) {
    const b = this.box;
    if (px < b.x0 - margin || px > b.x1 + margin || pz < b.z0 - margin || pz > b.z1 + margin) return null;
    const { x, z, y, N, segs } = this;
    let best = null, bd = Infinity;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % N, dx = x[j] - x[i], dz = z[j] - z[i], L2 = dx * dx + dz * dz || 1e-9;
      const t = clamp(((px - x[i]) * dx + (pz - z[i]) * dz) / L2, 0, 1);
      const cx = x[i] + dx * t, cz = z[i] + dz * t, d2 = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
      if (d2 < bd) { bd = d2; best = { i, t, y: y[i] + (y[j] - y[i]) * t, cx, cz, d2 }; }
    }
    if (!best) return null;
    const i = best.i, j = (i + 1) % N;
    const lnx = this.nx[i] + (this.nx[j] - this.nx[i]) * best.t, lnz = this.nz[i] + (this.nz[j] - this.nz[i]) * best.t;
    best.d = (px - best.cx) * lnx + (pz - best.cz) * lnz;
    best.dist = Math.sqrt(best.d2);
    best.s = this.s[i] + Math.hypot(best.cx - x[i], best.cz - z[i]);
    best.nx = lnx; best.nz = lnz;
    return best;
  }

  /** ارتفاع سطح الطريق عند (x,z) أو null إن كانت النقطة خارجه. yMax: تجاهل ما فوقه (المرور تحت الجسور) */
  heightAt(px, pz, yMax = Infinity) {
    const b = this.box;
    if (px < b.x0 || px > b.x1 || pz < b.z0 || pz > b.z1) return null;
    const cell = this.grid.at(px, pz); if (!cell) return null;
    // كما في السطح المرئي: مقاطع عرضية مستوية عند كل عيّنة على امتداد العمودي عليها، والسطح بين مقطعين متجاورين يمزج ارتفاعيهما.
    // نجد موضع النقطة بين المقطعين (t) من حلّ: النقطة = المحور(t) + d × العمودي(t). (الإسقاط العمودي على القطعة كان يترك عند المنعطف
    // فجوات من الخارج تصير درجات مسطّحة، وتداخلاً من الداخل يصير قفزات، على الجسر الصاعد المنعطف، فترتجّ السيارة عليها)
    // المطبوع على الأرض: ما كان منه على سطحها يتبعها بعرضه أيضاً (حافة الوادي: ينخفض جانبه الذي فوقه ويبقى الآخر)
    const tg = this.tg, dr = this.drape; let tH = null;
    const cor = (i, j, t) => { if (!dr) return 0; const g = tg[i] + (tg[j] - tg[i]) * t; if (this.y[i] + (this.y[j] - this.y[i]) * t - g >= 0.08) return 0; if (tH === null) tH = dr(px, pz); return tH - g; };
    const { x, z, y, nx, nz, N, closed, segs, hw } = this, lim = hw + 1e-3, hw2 = hw * hw, eL = this.extL, eR = this.extR, hx = hw + this.extMax, hx2 = hx * hx;
    let best = null, cov = false, old = null, inn = false, joint = null, jd = Infinity;
    for (let q = 0; q < cell.length; q++) {
      const i = cell[q], j = (i + 1) % N;
      const ex = x[j] - x[i], ez = z[j] - z[i], qx = px - x[i], qz = pz - z[i], L2 = ex * ex + ez * ez || 1e-9;
      // تصفية سريعة: ما بَعُد عن القطعة أكثر من نصف العرض ليس في مقطعها (والسطح بين مقطعين لا يبعد عنها أكثر من ذلك)
      let tp = (qx * ex + qz * ez) / L2;
      if (!closed && ((i === 0 && tp < -0.01) || (i === segs - 1 && tp > 1.01))) continue;
      const inside = tp >= -1e-3 && tp <= 1 + 1e-3; tp = clamp(tp, 0, 1);
      const cx = x[i] + ex * tp, cz = z[i] + ez * tp, d2 = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
      if (d2 > hx2 + 1e-3) continue;
      // احتياط (الإسقاط العمودي القديم): لداخل المنعطف الحادّ جداً من الطريق العريض، حيث تتقاطع المقاطع العرضية
      if (d2 <= hw2 + 1e-3) {
        const yo = y[i] + (y[j] - y[i]) * tp + this.lift + cor(i, j, tp);
        if (inside) { inn = true; if (yo <= yMax && (old === null || yo > old)) old = yo; } else if (d2 < jd) { jd = d2; joint = yo; }
      }
      const fx = nx[j] - nx[i], fz = nz[j] - nz[i];
      const c0 = qx * nz[i] - qz * nx[i], c1 = qx * fz - qz * fx - (ex * nz[i] - ez * nx[i]), c2 = fx * ez - fz * ex;
      let t1, t2;
      if (Math.abs(c2) < 1e-7) { if (Math.abs(c1) < 1e-9) continue; t1 = t2 = -c0 / c1; }
      else {
        const D = c1 * c1 - 4 * c2 * c0; if (D < 0) continue;
        const sq = Math.sqrt(D), h = -0.5 * (c1 + (c1 >= 0 ? sq : -sq)); t1 = h / c2; t2 = h !== 0 ? c0 / h : t1;
      }
      for (let r = 0; r < 2; r++) {
        const t = r ? t2 : t1; if (r && t2 === t1) break;
        if (!(t >= -1e-3 && t <= 1 + 1e-3)) continue;
        const ax = nx[i] + fx * t, az = nz[i] + fz * t, d = ((qx - ex * t) * ax + (qz - ez * t) * az) / (ax * ax + az * az || 1e-9);
        if (Math.abs(d) > (eL ? hw + 1e-3 + (d >= 0 ? eL[i] + (eL[j] - eL[i]) * clamp(t, 0, 1) : eR[i] + (eR[j] - eR[i]) * clamp(t, 0, 1)) : lim)) continue;
        cov = true;
        const tc = Math.min(1, Math.max(0, t)), yy = y[i] + (y[j] - y[i]) * tc + this.lift + cor(i, j, tc);
        if (yy <= yMax && (best === null || yy > best)) best = yy;
      }
    }
    // الاحتياط لما لا يغطّيه مقطع عرضي فقط: إن غطّته المقاطع وكان سطحها كله فوق yMax (تحت الجسر) فلا سطح تحته هنا —
    // لا يُستعار ارتفاع طرف قطعة مجاورة (حتى نصف العرض بعيداً) كان يصنع تحت الجسر أرضاً وهمية تصعد عليها السيارة والكاميرا إلى سطحه
    // ولا احتياط وراء نهايتي الطريق المفتوح (خطّ المقطع العرضي عند النهاية، كما تُرسم): كان «أقرب طرف قطعة» يمدّ الطريق بعد نهايته نصف دائرة
    // بنصف عرضه — فتمشي السيارة في الهواء أمتاراً بعد نهاية الطريق المرتفع، ويُحسب الرمل وراء نهاية الطريق أسفلتاً
    if (cov) return best;
    if (!closed) { const e = N - 1; if ((px - x[e]) * -nz[e] + (pz - z[e]) * nx[e] > 0.02 || (px - x[0]) * -nz[0] + (pz - z[0]) * nx[0] < -0.02) return null; }
    return inn ? old : joint !== null && joint <= yMax ? joint : null;
  }

  /** نقطة على المحور عند المسافة s */
  pointAt(sv) {
    const { s, x, y, z, N } = this;
    sv = this.closed ? ((sv % this.total) + this.total) % this.total : clamp(sv, 0, this.total);
    let lo = 0, hi = N - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (s[mid] <= sv) lo = mid; else hi = mid - 1; }
    const i = lo, j = (i + 1) % N;
    if (!this.closed && i >= N - 1) return { x: x[N - 1], y: y[N - 1], z: z[N - 1], tx: -this.nz[N - 1], tz: this.nx[N - 1] };
    const L = Math.hypot(x[j] - x[i], z[j] - z[i]) || 1e-6, t = clamp((sv - s[i]) / L, 0, 1);
    return { x: x[i] + (x[j] - x[i]) * t, y: y[i] + (y[j] - y[i]) * t, z: z[i] + (z[j] - z[i]) * t, tx: (x[j] - x[i]) / L, tz: (z[j] - z[i]) / L };
  }
  /** رقم الفاصل (بين نقطتي تحكّم) الذي تقع فيه المسافة s */
  spanAt(sv) { const S = this.nodeS; let k = 0; while (k < S.length - 2 && sv >= S[k + 1]) k++; return k; }
}

const C_TWALL = color('#bdb9ae'), C_TCEIL = color('#8d8a83'), C_TCAP = color('#cfcbc0'), C_THEAD = color('#b1ada2');
const C_SIDE = color('#a9a79f'), C_UNDER = color('#7c7a73'), C_PILLAR = color('#9d9b93'), C_RAIL = color('#c9c6bc'), C_RAILTOP = color('#dedbd1'), C_CURB = color('#b3aea2');

/**
 * يبني مجسّم الطريق: السطح + الخطوط + الدعامات والحواجز.
 * ctx.index: ترتيب الطريق (لتفادي تداخل الأسطح) · ctx.onOtherRoad(x,z,y,shape): هل النقطة داخل طريق آخر
 */
/** خطوط طريق مستقيم في إحداثيات محلية: على طول x من -len/2 إلى len/2 وبعرض width (لمساحة بنمط طريق) */
export function straightMarks(len, width, lanes = 1, center = 'dash', y = 0.012, layer = 0) {
  const hw = width / 2, mb = new MeshBuilder(), yb = new MeshBuilder(), out = [];
  if (width < 5) return out;
  lanes = Math.max(1, Math.min(6, lanes || 1));
  const dbl = center === 'double' || center === 'yellow', ch = dbl ? 0.3 : 0, edge = hw - 0.53, laneW = (edge - ch) / lanes, cb = center === 'yellow' ? yb : mb;
  const strip = (x0, x1, a, b, B = mb) => B.quad([x0, y, a], [x0, y, b], [x1, y, b], [x1, y, a]);   // الوجه إلى الأعلى
  const L0 = -len / 2, L1 = len / 2;
  strip(L0, L1, hw - 0.62, hw - 0.44); strip(L0, L1, -(hw - 0.44), -(hw - 0.62));
  if (dbl) { strip(L0, L1, 0.12, 0.27, cb); strip(L0, L1, -0.27, -0.12, cb); }
  for (let x = L0 + 0.8; x < L1; x += 9) {
    const x1 = Math.min(L1, x + 3.4);
    if (center === 'dash' && width >= 7) strip(x, x1, -0.1, 0.1);
    for (let k = 1; k < lanes; k++) { const o = ch + k * laneW; strip(x, x1, o - 0.08, o + 0.08); strip(x, x1, -o - 0.08, -o + 0.08); }
  }
  if (!mb.empty) out.push(new THREE.Mesh(mb.geometry(), lineMat(false, layer)));
  if (!yb.empty) out.push(new THREE.Mesh(yb.geometry(), lineMat(true, layer)));
  return out;
}
export function buildRoad(shape, ctx = {}) {
  const { x, y, z, nx, nz, s, N, hw, width, closed, segs, type: T } = shape;
  const tg = shape.tg || new Float32Array(N), dr = shape.drape, rel = (i) => y[i] - tg[i];
  const onG = (i) => dr && rel(i) < 0.08, gcor = (i, px, pz) => (onG(i) ? dr(px, pz) - tg[i] : 0);   // على سطح الأرض: يتبعها بعرضه
  const grp = new THREE.Group();
  // المنعطف الحادّ في الطريق العريض: الخطوط الموازية للمحور (حوافه وأعمدة سطحه وخطوطه) تُقصّ أنشوطتها فلا ينطوي على نفسه
  const OC = new Map(), oc = (o) => { let c = OC.get(o); if (!c) OC.set(o, c = offsetCurve(shape, o)); return c; };
  const ptAt = (i, o, yy) => { const c = oc(o); return [c[2 * i], yy, c[2 * i + 1]]; };
  const em = shape.road.edge, rank = ctx.rank || 0;                  // الأطراف: 'soft' ناعمة · 'sharp' حادّة · غير محدّدة: تلقائية
  const other = ctx.onOtherRoad || (() => false);
  const G = shape.road.ground && GROUNDS[shape.road.ground], tile = G ? G.tile : T.tile;   // خامة مساحة على الطريق
  const gkey = shape.road.ground || '', wet = gkey === 'water';
  const paved = pavedRoad(shape.road);
  // الأطراف التلقائية للطريق المرصوف: تذوب ناعمةً حيث يلاقي رملاً أو تراباً (كأن الرمل زحف على حافته)، وتبقى حادّة حيث سواه
  // النفق: كل صفّ مكشوف (0)، أو في خندقٍ بين جدارين (1: تحت الأرض ولا مكان لسقف)، أو مغطّى (2: الأرض فوق سقفه)
  const tk = new Uint8Array(N), tLo = new Float32Array(N), tHi = new Float32Array(N), tSL = new Float32Array(N), tSR = new Float32Array(N);
  const TUN = !!shape.road.tunnel && !shape.merged && !!ctx.terrainAt; shape.tun = null;
  if (TUN) {
    const ow = hw + TUN_WALL;
    for (let i = 0; i < N; i++) {
      const tc = ctx.terrainAt(x[i], z[i]), tl = ctx.terrainAt(x[i] + nx[i] * ow, z[i] + nz[i] * ow), tr = ctx.terrainAt(x[i] - nx[i] * ow, z[i] - nz[i] * ow);
      tLo[i] = Math.min(tc, tl, tr); tHi[i] = Math.max(tc, tl, tr); tSL[i] = tl; tSR[i] = tr;
      tk[i] = tLo[i] >= y[i] + TUN_H + TUN_ROOF - 0.05 ? 2 : tHi[i] > y[i] + 0.05 ? 1 : 0;
    }
  }
  const rows = closed ? N + 1 : N, sideL = new Uint8Array(N), sideR = new Uint8Array(N);
  let anyLoose = false;
  if (!em && paved && !wet && T.lift <= 0.1 && ctx.groundAt) {
    const lo = (k) => { const g = GROUNDS[k]; return !!(g && g.loose); }, d = hw + 1.2;
    for (let i = 0; i < N; i++) {
      if (rel(i) >= 0.08 || tk[i]) continue;
      sideL[i] = lo(ctx.groundAt(x[i] + nx[i] * d, z[i] + nz[i] * d)) ? 1 : 0; sideR[i] = lo(ctx.groundAt(x[i] - nx[i] * d, z[i] - nz[i] * d)) ? 1 : 0;
    }
  }
  // الطريق المرصوف المجاور (غيره، أو جزء بعيد منه كساقَي المنعطف الراجع): يُقاس البعد إليه من الحافة على العمودي — دقيقاً حتى GAP_FILL
  // (بخطوة ربع متر بعد مسحٍ بخطوة متر) — فما قابله على GAP_SHARP أو أقل حادّ، وما لا تزيد فجوته على GAP_FILL يمتدّ حتى يلاقيه
  const extL = new Float32Array(N), extR = new Float32Array(N); let extMax = 0;
  shape.extL = shape.extR = null; shape.extMax = 0;                // (يُقاس من سطحه الأصلي)
  if (paved && !wet && T.lift <= 0.1 && ctx.pavedAt) {
    // من الطريق نفسه لا يُعدّ إلا جزءٌ بعيد عنه على طوله (ساقُ المنعطف الراجع الأخرى)، لا جارا المنعطف (احتياطُ ارتفاعه يغطّي ما وراء
    // حافته الخارجية قليلاً فكان يحسبها طريقاً ملاصقاً)
    const far = 2 * hw + GAP_SHARP + 2, tot = shape.total;
    const self = (px, pz, i) => {
      const cell = shape.grid.at(px, pz); if (!cell) return false;
      for (let q = 0; q < cell.length; q++) {
        const k = cell[q], j = (k + 1) % N; let ds = Math.abs(s[k] - s[i]); if (closed) ds = Math.min(ds, tot - ds); if (ds < far) continue;
        const ex = x[j] - x[k], ez = z[j] - z[k], L2 = ex * ex + ez * ez || 1e-9, t = clamp(((px - x[k]) * ex + (pz - z[k]) * ez) / L2, 0, 1);
        const dx = px - x[k] - ex * t, dz = pz - z[k] - ez * t;
        if (dx * dx + dz * dz <= hw * hw && Math.abs(y[k] + (y[j] - y[k]) * t - y[i]) < 0.35) return true;
      }
      return false;
    };
    const hit = (i, sg, dd) => { const px = x[i] + nx[i] * sg * (hw + dd), pz = z[i] + nz[i] * sg * (hw + dd); return self(px, pz, i) || ctx.pavedAt(px, pz, y[i], shape); };
    for (let i = 0; i < N; i++) {
      if (rel(i) >= 0.08 || tk[i]) continue;
      for (let sg = 1; sg >= -1; sg -= 2) {
        let g = -1;
        for (let dd = 0.15; dd <= GAP_SHARP + 1e-6; dd += 1) if (hit(i, sg, dd)) { g = dd; break; }
        if (g < 0) continue;
        for (let dd = Math.max(0.15, g - 0.75); dd < g; dd += 0.25) if (hit(i, sg, dd)) { g = dd; break; }
        const e = g <= GAP_FILL ? g + GAP_OVER : 0;
        if (sg > 0) { sideL[i] = 0; extL[i] = e; } else { sideR[i] = 0; extR[i] = e; }
        if (e > extMax) extMax = e;
      }
    }
    // امتدادٌ لا يشاركه فيه جاراه سهمٌ عند الزاوية (شعاعه وحده لاقى الطريق الآخر): يُلغى، فيبقى ما يسدّ فجوة حقيقية على امتدادها
    extMax = 0;
    for (const A of [extL, extR]) {
      const B = A.slice();
      for (let i = 0; i < N; i++) { const a = closed ? (i - 1 + N) % N : i - 1, b = closed ? (i + 1) % N : i + 1; A[i] = Math.min(B[i], a >= 0 ? B[a] : B[i], b < N ? B[b] : B[i]); if (A[i] > extMax) extMax = A[i]; }
    }
    if (extMax > 0) { shape.extL = extL; shape.extR = extR; shape.extMax = extMax; }
  }
  shape.sideL = sideL; shape.sideR = sideR;                          // (للفحوص: الجهة الناعمة لكل نقطة)
  for (let i = 0; i < N; i++) if (sideL[i] || sideR[i]) { anyLoose = true; break; }
  const allSoft = em === 'soft' || (!em && (wet || !paved)), soft = allSoft || anyLoose;
  const yo = (T.lift > 0.1 && !soft ? T.lift : 0) + layerY(rank);    // الارتفاع الظاهر بحسب رتبة الطبقة (الرصيف يبقى مرتفعاً بحافته)

  // ----- السطح -----
  // الأطراف الناعمة: أعمدة إضافية خارج الحافة يذوب فيها السطح في الأرض (انظر softLook)
  const Fe = Math.min(4.5, Math.max(1.2, hw * 0.6)), inn = Math.max(0, hw - Fe), out = hw + Fe * 1.3;
  const oX = Math.max(out, hw + extMax), base = soft ? [oX, hw, inn, 0, -inn, -hw, -oX] : extMax > 0 ? [hw + extMax, hw, -hw, -(hw + extMax)] : [hw, -hw];
  // على الطريق الصاعد العريض: أعمدة إضافية كل 3 م تقريباً عبر عرضه، فلا يصنع قطر المثلث الطويل طيّة في السطح المنعطف المائل
  // (ويطابق السطحُ المرئيُّ ارتفاعَ الطريق في الفيزياء والخطوطَ المرسومة عليه). العمود الإضافي يأخذ «جهته» ممزوجةً من جاريه
  let yLo = Infinity, yHi = -Infinity; for (let i = 0; i < N; i++) { if (y[i] < yLo) yLo = y[i]; if (y[i] > yHi) yHi = y[i]; }
  const cols = [], cW = [];
  for (let c = 0; c < base.length; c++) {
    cols.push(base[c]); cW.push([c, c, 0]);
    const gap = c < base.length - 1 ? base[c] - base[c + 1] : 0, m = shape.merged ? Math.ceil(gap / 1.5) : yHi - yLo > 0.05 ? Math.ceil(gap / 3.2) : 1;
    for (let k = 1; k < m; k++) { cols.push(base[c] - gap * k / m); cW.push([c, c + 1, k / m]); }
  }
  const nc = cols.length;
  const pos = new Float32Array(rows * nc * 3), uv = new Float32Array(rows * nc * 2), idx = [];
  const aE = soft ? new Float32Array(rows * nc * 4) : null, aS = soft ? new Float32Array(rows * nc) : null, aPw = new Float32Array(rows * nc * 3);
  // وزن إحداثيات العالم للخامة: 1 على المستوي (ومنه داخل المنعطف الحادّ حيث لا يصلح إحداثي الطريق)، و0 على المنحدر الحادّ
  const flatW = (i) => { const a = closed ? (i - 1 + N) % N : Math.max(0, i - 1), b = closed ? (i + 1) % N : Math.min(N - 1, i + 1), ds = Math.hypot(x[b] - x[a], z[b] - z[a]); const t = Math.min(1, Math.max(0, ((ds > 1e-6 ? Math.abs(y[b] - y[a]) / ds : 0) - 0.15) / 0.2)); return 1 - t * t * (3 - 2 * t); };
  // الجهة الحادّة تُقصّ عند نصف العرض وامتداده (فلا يُلتقط الطريق بالنقر خارج حافته)، والناعمة تبقى بعرضها يذيبها الظلّ في الرمل.
  // وبينهما يقصّ الظلُّ (softLook) الحادّةَ عند حافتها أيضاً، فينتقل مزجاً لا مثلثاتٍ ناتئة في الرمل
  const offOf = (i, o) => { const side = tk[i] ? 0 : allSoft ? 1 : o > 0 ? sideL[i] : o < 0 ? sideR[i] : 0; return soft && rel(i) < 0.08 && side ? o : Math.max(-(hw + extR[i]), Math.min(hw + extL[i], o)); };   // فوق الجسر، وفي الجهة التي لا رمل فيها: الحافة حادّة
  const colO = cols.map((o) => { const offs = new Float32Array(N); for (let i = 0; i < N; i++) offs[i] = offOf(i, o); return offs; });
  const colP = colO.map((offs) => offsetCurve(shape, offs));
  // عمودٌ قُصّ عند الحافة في صفٍّ ما (جهةٌ حادّة، أو صفٌّ فوق الأرض) فساوت إزاحتُه إزاحةَ جاره الأقرب إلى المحور: يأخذ في ذلك الصفّ نقطةَ جاره.
  // فمنحناه يُحسب كلّه معاً، وقد يحمل لاختلاف إزاحاته على طوله أنشوطةً لم تُجمع، فتنطوي بينه وبين جاره شظايا مقلوبة من جسم الطريق
  for (let c = nc - 2; c >= 0; c--) if (cols[c] > 0) for (let i = 0; i < N; i++) if (Math.abs(colO[c][i] - colO[c + 1][i]) < 1e-5) { colP[c][2 * i] = colP[c + 1][2 * i]; colP[c][2 * i + 1] = colP[c + 1][2 * i + 1]; }
  for (let c = 1; c < nc; c++) if (cols[c] < 0) for (let i = 0; i < N; i++) if (Math.abs(colO[c][i] - colO[c - 1][i]) < 1e-5) { colP[c][2 * i] = colP[c - 1][2 * i]; colP[c][2 * i + 1] = colP[c - 1][2 * i + 1]; }
  for (let r = 0; r < rows; r++) {
    const i = r % N, yy = y[i] + yo, sv = r === N ? shape.total : s[i], v = sv / tile, ground = rel(i) < 0.08 && !tk[i] ? 1 : 0;
    const endD = closed ? 1e4 : Math.min(sv, shape.total - sv), fw = flatW(i);
    for (let c = 0; c < nc; c++) {
      const o = cols[c], k = r * nc + c, sd = (b) => allSoft ? 1 : b > 0 ? sideL[i] : b < 0 ? sideR[i] : 0, [ca, cb, cw] = cW[c], side = sd(base[ca]) * (1 - cw) + sd(base[cb]) * cw;
      const oo = offOf(i, o);
      pos.set([colP[c][2 * i], yy + gcor(i, colP[c][2 * i], colP[c][2 * i + 1]), colP[c][2 * i + 1]], k * 3);
      uv.set([(hw - oo) / tile, v], k * 2); aPw.set([colP[c][2 * i] / tile, colP[c][2 * i + 1] / tile, fw], k * 3);
      if (soft) { aE.set([oo, hw + (o > 0 ? extL[i] : o < 0 ? extR[i] : 0), sv, endD], k * 4); aS[k] = ground * side; }
    }
    if (r < rows - 1) for (let c = 0; c < nc - 1; c++) { const a = r * nc + c, b = a + nc; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (soft) { sg.setAttribute('aE', new THREE.BufferAttribute(aE, 4)); sg.setAttribute('aSoft', new THREE.BufferAttribute(aS, 1)); }
  if (!wet) sg.setAttribute('aPw', new THREE.BufferAttribute(aPw, 3));
  sg.setIndex(idx);
  // اتجاه الإضاءة عند كل نقطة: متوسط وجوه السطح حولها بمساحاتها — بلا الوجوه المقلوبة (شظية حيث تجتمع نقاط الحرف الداخلي، أو حاشية رملٍ
  // منطوية داخل المنعطف: لا تُرسم من فوق)، فقد كانت تقلب متوسط ما حولها فيُظلم خطّاً داكناً عند قدم القوس
  const nrm = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    if (fy <= 0) continue;
    for (const k of [a, b, c]) { nrm[k] += fx; nrm[k + 1] += fy; nrm[k + 2] += fz; }
  }
  for (let k = 0; k < nrm.length; k += 3) { const L = Math.hypot(nrm[k], nrm[k + 1], nrm[k + 2]); if (L > 1e-12) { nrm[k] /= L; nrm[k + 1] /= L; nrm[k + 2] /= L; } else nrm[k + 1] = 1; }
  sg.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  const sx = { pw: true, ...(soft && !wet ? { soft: true, ruts: !paved } : null) };
  // طريق بستايل الماء (نهر أو قناة): الأطراف الناعمة ضفّة ضحلة متعرّجة، والحادّة قناة يبلغ ماؤها حافتها
  const surf = new THREE.Mesh(sg, wet ? waterMaterial({ hw, hd: 1, depth: WATER_DEPTH, beach: waterBank(hw, em !== 'sharp'), shape: 2, tile, color: shape.road.color, layer: rank, wob: em !== 'sharp' ? Fe * 0.9 : 0, flow: 1.4 })
    : G ? surfaceMat(G.tex, shape.road.color || G.color, 2, { ...(groundOpts(G, !!shape.road.color) || {}), ...sx, layer: rank }) : surfaceMat(T.tex, shape.road.color || T.color, 2, { ...(sx || {}), layer: rank }));
  surf.receiveShadow = true; surf.userData.part = 'surface'; grp.add(surf);
  if (soft || wet) surf.renderOrder = layerOrder(rank);              // الشفاف يُرسم بترتيب طبقته: لا يحجب طرفُ طريقٍ الطريقَ الذي تحته عند التقاطع

  // ----- خطوط الطريق: الحافتان والوسط وفواصل المسارات -----
  if (T.marks && width >= 5 && (!G || /^asphalt/.test(shape.road.ground))) {   // الخطوط على الأسفلت فقط
    const mb = new MeshBuilder(), ym = yo + 0.0015;
    const strip = (i, j, a, b, B = mb) => {
      const mx = (x[i] + x[j]) / 2, mz = (z[i] + z[j]) / 2, mid = (a + b) / 2;
      if (other(mx + nx[i] * mid, mz + nz[i] * mid, (y[i] + y[j]) / 2, shape)) return;
      const G = (k, o) => { const p = ptAt(k, o, y[k] + ym); p[1] += gcor(k, p[0], p[2]); return p; };
      B.quad(G(i, b), G(i, a), G(j, a), G(j, b));
    };
    const road = shape.road, lanes = Math.max(1, Math.min(6, road.lanes || 1)), center = road.center || 'dash';
    const dbl = center === 'double' || center === 'yellow', ch = dbl ? 0.3 : 0, edge = hw - 0.53, laneW = (edge - ch) / lanes;
    const yb = new MeshBuilder(), cb = center === 'yellow' ? yb : mb;
    const dash = (i) => ((s[i] + 0.8) % 9) < 3.4;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % N;
      // خطّا الحافتين: لا خطّ حيث تذوب الحافة في الرمل، ولا حيث يلاصق الطريقَ طريقٌ مرصوف (امتدادٌ يسدّ الفجوة: ليست حافةً بل وصلة)
      if (!allSoft && !sideL[i] && !sideL[j] && !extL[i] && !extL[j]) strip(i, j, hw - 0.62, hw - 0.44);
      if (!allSoft && !sideR[i] && !sideR[j] && !extR[i] && !extR[j]) strip(i, j, -(hw - 0.44), -(hw - 0.62));
      if (center === 'dash') { if (width >= 7 && dash(i)) strip(i, j, -0.1, 0.1); }
      else if (dbl) { strip(i, j, 0.12, 0.27, cb); strip(i, j, -0.27, -0.12, cb); }  // الخط المزدوج
      if (lanes > 1 && dash(i)) for (let k = 1; k < lanes; k++) { const o = ch + k * laneW; strip(i, j, o - 0.08, o + 0.08); strip(i, j, -o - 0.08, -o + 0.08); }  // فواصل المسارات
    }
    if (!mb.empty) { const m = new THREE.Mesh(mb.geometry(), lineMat(false, rank)); m.receiveShadow = true; m.userData.part = 'marks'; grp.add(m); }
    if (!yb.empty) { const m = new THREE.Mesh(yb.geometry(), lineMat(true, rank)); m.receiveShadow = true; m.userData.part = 'marks'; grp.add(m); }
  }

  // ----- الجوانب والدعامات -----
  const mb = new MeshBuilder();
  const L = (i, yy) => ptAt(i, hw, yy), R = (i, yy) => ptAt(i, -hw, yy);
  const O = (i, off, yy) => ptAt(i, off, yy);
  const deck = (i) => rel(i) >= DECK_H, bot = (i) => (deck(i) ? y[i] - DECK_T : tg[i] - (dr ? 1 : 0));
  const curb = T.lift > 0.1 && !soft;
  // نقطة على القطعة i→j بنسبة t عند البعد الجانبي o والارتفاع yy
  const mid = (i, j, t, o, yy) => { const c = oc(o); return [c[2 * i] + (c[2 * j] - c[2 * i]) * t, yy, c[2 * i + 1] + (c[2 * j + 1] - c[2 * i + 1]) * t]; };
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % N, ti = y[i] + yo, tj = y[j] + yo;
    const up = rel(i) > 0.08 || rel(j) > 0.08;
    if (deck(i) !== deck(j)) {
      // بداية الجسر: الردم ينتهي بوجهٍ قائم حيث يبلغ الارتفاعُ DECK_H تماماً — حيث تصدّ الفيزياءُ السيارةَ — لا عند أول نقطة بعده
      // (على الجسر الحادّ كانت تلك النقطة أعلى بأمتار، فيظهر الجدار أبعد مما تقف عنده السيارة فتغوص مقدّمتها فيه)
      const t = clamp((DECK_H - rel(i)) / (rel(j) - rel(i)), 0, 1), gm = tg[i] + (tg[j] - tg[i]) * t, tm = gm + DECK_H + yo, bm = gm + DECK_H - DECK_T;
      const Lm = (yy) => mid(i, j, t, hw, yy), Rm = (yy) => mid(i, j, t, -hw, yy);
      const bi = deck(i) ? bm : gm, bj = deck(j) ? bm : gm;                 // أسفل الجانب عند نقطة البداية: من جهة الجسر بطنُه، ومن جهة الردم الأرض
      mb.quad(L(i, bot(i)), L(i, ti), Lm(tm), Lm(bi), C_SIDE); mb.quad(Rm(bi), Rm(tm), R(i, ti), R(i, bot(i)), C_SIDE);
      mb.quad(Lm(bj), Lm(tm), L(j, tj), L(j, bot(j)), C_SIDE); mb.quad(R(j, bot(j)), R(j, tj), Rm(tm), Rm(bj), C_SIDE);
      if (deck(i)) mb.quad(L(i, bot(i)), Lm(bm), Rm(bm), R(i, bot(i)), C_UNDER); else mb.quad(Lm(bm), L(j, bot(j)), R(j, bot(j)), Rm(bm), C_UNDER);
      mb.quad(Lm(gm), Lm(bm), Rm(bm), Rm(gm), C_SIDE);
    } else {
      if (up || curb) {
        const c = up ? C_SIDE : C_CURB;
        mb.quad(L(i, bot(i)), L(i, ti), L(j, tj), L(j, bot(j)), c);
        mb.quad(R(j, bot(j)), R(j, tj), R(i, ti), R(i, bot(i)), c);
      }
      if (deck(i) && deck(j)) mb.quad(L(i, bot(i)), L(j, bot(j)), R(j, bot(j)), R(i, bot(i)), C_UNDER);
    }
    if (shape.rails && rel(i) >= RAIL_MIN && rel(j) >= RAIL_MIN) {
      for (const sgn of [1, -1]) {
        const o1 = sgn * hw, o2 = sgn * (hw - RAIL_T), hi = ti + RAIL_H, hj = tj + RAIL_H;
        mb.quad(O(i, o1, ti), O(i, o1, hi), O(j, o1, hj), O(j, o1, tj), C_RAIL);
        mb.quad(O(j, o2, tj), O(j, o2, hj), O(i, o2, hi), O(i, o2, ti), C_RAIL);
        const a = sgn > 0 ? o1 : o2, b = sgn > 0 ? o2 : o1;
        mb.quad(O(i, a, hi), O(i, b, hi), O(j, b, hj), O(j, a, hj), C_RAILTOP);
      }
    }
  }
  if (!closed) for (const i of [0, N - 1]) if (rel(i) > 0.08) mb.quad(L(i, bot(i)), L(i, y[i] + yo), R(i, y[i] + yo), R(i, bot(i)), C_SIDE);
  // ----- النفق: جداران من الطريق إلى سقفه (أو إلى ما فوق الأرض بحاجزٍ في الخندق)، وسقف، ووجه مدخلٍ خرساني، ومصابيح في السقف -----
  if (TUN) {
    const ow = hw + TUN_WALL, lamps = new MeshBuilder(), walls = [], cut = [];
    const topW = (i, sg) => (tk[i] === 2 ? y[i] + TUN_H : Math.max(y[i] + 0.3, (sg > 0 ? tSL[i] : tSR[i]) + TUN_PAR));
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % N; if (!tk[i] && !tk[j]) continue;
      const yi = y[i] + yo, yj = y[j] + yo, cov = tk[i] === 2 && tk[j] === 2;
      for (const sg of [1, -1]) {
        const a = sg * hw, b = sg * ow, ti = topW(i, sg), tj = topW(j, sg);
        mb.quad(O(i, a, yi), O(i, a, ti), O(j, a, tj), O(j, a, yj), C_TWALL);
        if (!cov) {                                                   // الخندق: ظهر الجدار فوق الأرض وغطاؤه
          const gi = Math.min(ti, (sg > 0 ? tSL[i] : tSR[i]) - 0.4), gj = Math.min(tj, (sg > 0 ? tSL[j] : tSR[j]) - 0.4);
          mb.quad(O(j, b, gj), O(j, b, tj), O(i, b, ti), O(i, b, gi), C_TWALL);
          mb.quad(O(i, a, ti), O(i, b, ti), O(j, b, tj), O(j, a, tj), C_TCAP);
        }
        const ax = (x[i] + x[j]) / 2 + (nx[i] + nx[j]) / 2 * sg * (hw + 2), az = (z[i] + z[j]) / 2 + (nz[i] + nz[j]) / 2 * sg * (hw + 2);
        walls.push({ cx: ax, cz: az, hd: 2, len: Math.hypot(x[j] - x[i], z[j] - z[i]) / 2 + 0.05, ang: Math.atan2(-(z[j] - z[i]), x[j] - x[i]), y0: Math.min(y[i], y[j]) - 1, y1: cov ? Math.max(y[i], y[j]) + TUN_H + TUN_ROOF : Math.max(ti, tj) });
      }
      if (cov) mb.quad(O(i, hw, y[i] + TUN_H), O(i, -hw, y[i] + TUN_H), O(j, -hw, y[j] + TUN_H), O(j, hw, y[j] + TUN_H), C_TCEIL);
      if ((tk[i] === 2) !== (tk[j] === 2)) {                        // وجه المدخل: فوق فتحة النفق إلى ما فوق الأرض
        const k = tk[i] === 2 ? i : j, kn = k === i ? (i - 1 + N) % N : (j + 1) % N, b0 = y[k] + TUN_H, b1 = Math.max(tHi[k], y[k] + TUN_H + TUN_ROOF) + TUN_PAR;
        mb.quad(O(k, ow, b0), O(k, -ow, b0), O(k, -ow, b1), O(k, ow, b1), C_THEAD);
        // ووجه المدخل صلبٌ أيضاً: صندوق بعرض الفتحة من سقفها إلى ما فوق الأرض، وعمقه 3 م داخل الصخر
        { const tx = -nz[k], tz = nx[k], dir = k === i ? -1 : 1; walls.push({ cx: x[k] + tx * dir * 1.5, cz: z[k] + tz * dir * 1.5, hd: 1.5, len: ow + 2, ang: Math.atan2(-(nz[k]), nx[k]), y0: b0, y1: b1 }); }
        if (closed || (kn >= 0 && kn < N && tk[kn] === 2)) mb.quad(O(k, ow, b1), O(k, -ow, b1), O(kn, -ow, b1), O(kn, ow, b1), C_TCAP);
      }
    }
    // مصابيح السقف كل 10 م
    const lo = width >= 14 ? [-hw * 0.45, hw * 0.45] : [0];
    let lastL = -1e9;
    for (let i = 1; i < N - 1; i++) {
      if (tk[i] !== 2 || tk[i - 1] !== 2 || tk[i + 1] !== 2 || s[i] - lastL < 10) continue;
      lastL = s[i]; const tx = -nz[i], tz = nx[i], yy = y[i] + TUN_H - 0.05;
      for (const o of lo) { const c = oc(o), cx = c[2 * i], cz = c[2 * i + 1], P = (l, a) => [cx + nx[i] * l + tx * a, yy, cz + nz[i] * l + tz * a]; lamps.quad(P(0.35, -1.1), P(0.35, 1.1), P(-0.35, 1.1), P(-0.35, -1.1)); }
    }
    if (!lamps.empty) { const m = new THREE.Mesh(lamps.geometry(), new THREE.MeshBasicMaterial({ color: 0xfff1cc, side: THREE.DoubleSide })); m.userData.part = 'lamps'; grp.add(m); }
    // فتحة الأرض: صناديق على طول الخندق (ومعه صفّا طرفيه) تُفتح فيها الأرض والتلال — والمغطّى تبقى الأرض فوقه
    const inRun = (i) => tk[i] === 1 || (i > 0 && tk[i - 1] === 1 && tk[i] !== 1) || (i < N - 1 && tk[i + 1] === 1 && tk[i] !== 1);
    for (let i = 0; i < N - 1;) {
      if (!inRun(i) || !inRun(i + 1)) { i++; continue; }
      let b = i + 1;
      while (b + 1 < N && inRun(b + 1) && s[b + 1] - s[i] < 40) {
        const e = b + 1, L = Math.hypot(x[e] - x[i], z[e] - z[i]) || 1; let ok = true;
        for (let q = i + 1; q < e && ok; q++) { const t = clamp(((x[q] - x[i]) * (x[e] - x[i]) + (z[q] - z[i]) * (z[e] - z[i])) / (L * L), 0, 1), dx = x[i] + (x[e] - x[i]) * t - x[q], dz = z[i] + (z[e] - z[i]) * t - z[q]; if (Math.hypot(dx, dz) > 0.08 || Math.abs(y[i] + (y[e] - y[i]) * t - y[q]) > 0.05) ok = false; }
        if (!ok) break; b = e;
      }
      let top = 0; for (let q = i; q <= b; q++) top = Math.max(top, tHi[q] - y[q]);
      cut.push([x[i], y[i], z[i], x[b], y[b], z[b], hw + TUN_WALL * 0.5, top + 0.3]);
      i = b;
    }
    // في المحرّر فقط: شريطٌ أزرق شفيف فوق الجزء المغطّى يُظهر مسار النفق تحت الأرض (يُخفى في اللعب)
    const gh = new MeshBuilder();
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % N; if (tk[i] !== 2 || tk[j] !== 2) continue;
      const gi = tHi[i] + 0.15, gj = tHi[j] + 0.15;
      gh.quad(O(i, hw, gi), O(i, -hw, gi), O(j, -hw, gj), O(j, hw, gj));
    }
    if (!gh.empty) { const m = new THREE.Mesh(gh.geometry(), new THREE.MeshBasicMaterial({ color: 0x2f7df6, transparent: true, opacity: 0.32, depthTest: false, depthWrite: false, side: THREE.DoubleSide })); m.renderOrder = 50; m.userData.part = 'tunnelGhost'; m.userData.editOnly = true; m.raycast = () => {}; grp.add(m); }
    shape.tun = { walls, cut, kind: tk };
  }
  // أعمدة الجسر: رأس العمود (العارضة) تحت سطح الجسر مباشرةً ويميل بميله (فلا يتدلّى تحته ولا يبرز منه)، والعمود يصعد من الأرض إلى العارضة
  shape.pillars.length = 0; shape.caps = [];
  const prism = (b, t, col) => {                                         // جسم بثمانية رؤوس: b أسفل وt أعلى، كلٌّ أربع نقاط بالترتيب حول الجسم
    mb.quad(t[0], t[1], t[2], t[3], col); mb.quad(b[3], b[2], b[1], b[0], col);
    for (let k = 0; k < 4; k++) { const k2 = (k + 1) % 4; mb.quad(b[k], b[k2], t[k2], t[k], col); }
  };
  let last = -Infinity;
  for (let i = 0; i < N; i++) {
    if (!deck(i)) { if (i && deck(i - 1)) last = -Infinity; continue; }
    if (last === -Infinity) { last = s[i] - 8; }
    if (s[i] - last < 16) continue;
    last = s[i];
    const ia = closed ? (i - 1 + N) % N : Math.max(0, i - 1), ib = closed ? (i + 1) % N : Math.min(N - 1, i + 1);
    const dA = Math.hypot(x[i] - x[ia], z[i] - z[ia]), dB = Math.hypot(x[ib] - x[i], z[ib] - z[i]);
    const kA = dA > 1e-6 ? (y[i] - y[ia]) / dA : 0, kB = dB > 1e-6 ? (y[ib] - y[i]) / dB : kA;   // ميل السطح قبل النقطة وبعدها
    const under = (a) => y[i] - DECK_T - 0.02 + (a < 0 ? kA : kB) * a;                          // بطن السطح على بعد a على طول الطريق
    const tx = -nz[i], tz = nx[i], CD = 0.75, CH = 0.5, PD = 0.6;
    if (under(-CD) - CH < tg[i] + 1.0 || under(CD) - CH < tg[i] + 1.0) continue;                                  // لا مكان لعمود هنا
    const offs = width >= 16 ? [-hw * 0.55, hw * 0.55] : [0];
    let any = false;
    for (const off of offs) {
      const pc = oc(off), px = pc[2 * i], pz = pc[2 * i + 1];      // داخل سطح الجسر حتى في المنعطف الحادّ
      if (other(px, pz, 0, shape)) continue;
      const P = (l, a, yy) => [px + nx[i] * l + tx * a, yy, pz + nz[i] * l + tz * a], h = 0.6;
      const g0 = tg[i] - (dr ? 1 : 0);
      prism([P(-h, -PD, g0), P(h, -PD, g0), P(h, PD, g0), P(-h, PD, g0)], [P(-h, -PD, under(-PD) - CH), P(h, -PD, under(-PD) - CH), P(h, PD, under(PD) - CH), P(-h, PD, under(PD) - CH)], C_PILLAR);
      shape.pillars.push({ x: px, z: pz, r: 0.8, y0: g0, y1: Math.min(under(-PD), under(PD)) - CH });
      any = true;
    }
    if (any) {
      const half = width * 0.39, A = oc(half), B = oc(-half), ax = A[2 * i], az = A[2 * i + 1], bx = B[2 * i], bz = B[2 * i + 1];
      const C = (qx, qz, a, yy) => [qx + tx * a, yy, qz + tz * a];
      prism([C(ax, az, -CD, under(-CD) - CH), C(bx, bz, -CD, under(-CD) - CH), C(bx, bz, CD, under(CD) - CH), C(ax, az, CD, under(CD) - CH)],
        [C(ax, az, -CD, under(-CD)), C(bx, bz, -CD, under(-CD)), C(bx, bz, CD, under(CD)), C(ax, az, CD, under(CD))], C_PILLAR);
      shape.caps.push({ cx: (ax + bx) / 2, cz: (az + bz) / 2, hw: Math.hypot(ax - bx, az - bz) / 2, hd: CD, rot: Math.atan2(-nz[i], nx[i]), y0: Math.min(under(-CD), under(CD)) - CH, y1: Math.max(under(-CD), under(CD)) });
    }
  }
  if (!mb.empty) {
    const m = new THREE.Mesh(mb.geometry(), vertexMat(THREE.DoubleSide));
    m.castShadow = true; m.receiveShadow = true; m.userData.part = 'structure'; grp.add(m);
  }
  return grp;
}
