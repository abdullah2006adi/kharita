// النفق: جسم مستقل مفتوح من طرفيه، لا علاقة له برسم الطريق — يُرسم حرّاً في أي اتجاه (مسارٌ من نقاط [x, ارتفاع, z] ينعطف يميناً ويساراً
// ويصعد وينزل)، أرضيته بستايل يُختار (لا تتأثر بما حوله من رمل أو غيره)، جداران وسقف بإنارة، وإطار خرساني عند كل فوهة.
// يُدفن في تلّ أو يُنزل تحت الأرض وتبقى فوهتاه ظاهرتين. وحيث يلتقي نفقٌ بنفق أو يقطعه تنفتح الجدران المتقاطعة تلقائياً.
import * as THREE from 'three';
import { MeshBuilder, color, hyp } from './util.js';
import { GROUNDS, TUNNEL, tunnelFloor, ROAD_TYPES } from './format.js';
import { surfaceMat, structMat, glowMat, groundOpts, lineMat } from './materials.js';
import { RoadShape } from './road.js';

/** مقاسات مقطع النفق: نصف عرضه الكلي (ho) والداخلي (hi)، ارتفاعه الكلي (H) والداخلي (Hi) */
export function tunnelDims(t) { const ho = t.thick / 2, hi = Math.max(1, ho - TUNNEL.wall), H = t.height, Hi = Math.max(2, H - TUNNEL.roof); return { ho, hi, H, Hi }; }
/** نقاط تحكّم النفق [x, ارتفاع فوق قاعدته, z] (النفق القديم المستقيم: فوهتاه from و to) */
export function tunnelPoints(t) { return Array.isArray(t.points) && t.points.length >= 2 ? t.points : [[t.from[0], 0, t.from[1]], [t.to[0], 0, t.to[1]]]; }
/** (للتوافق) إطار الخط الواصل بين فوهتَي النفق */
export function tunnelFrame(t) {
  const dx = t.to[0] - t.from[0], dz = t.to[1] - t.from[1], len = Math.max(0.5, hyp(dx, dz)), D = tunnelDims(t);
  return { cx: (t.from[0] + t.to[0]) / 2, cz: (t.from[1] + t.to[1]) / 2, len, hl: len / 2, ang: Math.atan2(-dz, dx), ux: dx / len, uz: dz / len, ...D };
}

const _cache = new WeakMap();
const SEG_MAX = 24;                    // أقصى عدد قطع للنفق الواحد
export const CUT_TOL = 0.28;
/** عمق أساس النفق تحت قاعدته (م): جداراه الخارجيان وبطنه ينزلان بقدره، فيبدو من الخارج جسماً مصمتاً ولا تتجاوزه فتحة الأرض من أسفل */
export const SKIRT = 0.6;
/** أقصى زيغ رأسيّ لوتر فتح الأرض عن أرضيّة النفق (م) — أقلّ من عمق الأساس ومن سمك السقف، فتبقى الفتحة داخل جسم النفق من فوق ومن تحت */
export const CUT_DY = 0.2;
/**
 * ارتفاع أرضيّة النفق (المطلق) داخل قطعة من قطع مساره في العالم q، على بُعد al من بدايتها.
 * مصدره جدول المسار الرأسيّ نفسه الذي يُبنى عليه المجسّم (p.yAt) — فما يُرسم وما يُقاد عليه سطحٌ واحد، ميله متّصل.
 */
export function pathY(q, al, ac = 0) {
  const T = q.T, L = q.len || 1;
  // عند المنعطف يُشطف طرفا القطعة: النقطة التي على جانب المحور (ac، موجبه يسار المسير) محطّتُها ليست محطّة مسقطها العموديّ،
  // بل نسبتُها بين الطرفين المشطوفين — كما يُبنى المجسّم تماماً، فيتطابق الارتفاعان على جانبَي النفق في المنعطف الصاعد
  const d = L + ((q.th0 || 0) + (q.th1 || 0)) * ac, t = Math.max(0, Math.min(1, d > 1e-3 ? (al + (q.th0 || 0) * ac) / d : al / L));
  if (T && T.p && T.p.yAt) return T.y0 + T.p.yAt(q.s0 + t * L);
  return q.ya + (q.yb - q.ya) * t;
}
/**
 * مسار النفق كما يُبنى: خطّ منكسر من قطع مستقيمة تلتقي بزوايا مشطوفة (المنحنى الناعم المارّ بنقاط التحكّم، مبسَّطاً بحيث لا يبتعد عنه
 * أكثر من 10 سم تقريباً). من القطع نفسها يُبنى المجسّم وتُحسب الفيزياء وتنفتح الأرض، فتتطابق كلها.
 * يعيد { n, X, Y, Z, S, total, mx, mz, mk, th, seg: [{ i, ax, az, bx, bz, ya, yb, ux, uz, len, ang }] } — Y ارتفاع أرضية المسار فوق قاعدة النفق
 */
export function tunnelPath(t) {
  const P = tunnelPoints(t), key = JSON.stringify(P) + '|' + t.thick;
  const c = _cache.get(t); if (c && c.key === key) return c;
  let X = [], Y = [], Z = [], fine = null;
  const flat2 = P.length === 2;
  if (flat2) { X = [P[0][0], P[1][0]]; Y = [P[0][1] || 0, P[1][1] || 0]; Z = [P[0][2], P[1][2]]; }
  else {
    const sh = new RoadShape({ type: 'asphalt', width: Math.max(2, Math.min(60, t.thick || 12)), points: P.map((p) => [p[0], p[1] || 0, p[2]]), level: true });
    const N = sh.N, sx = sh.x, sy = sh.y, sz = sh.z;
    const simplify = (tol) => {
      const keep = [0]; let a = 0;
      while (a < N - 1) {
        let b = a + 1;
        for (let e = a + 2; e < N; e++) {
          const dx = sx[e] - sx[a], dz = sz[e] - sz[a], dy = sy[e] - sy[a], L2 = dx * dx + dz * dz || 1e-9; let ok = true;
          if (L2 > 90 * 90) break;
          for (let q = a + 1; q < e; q++) {
            const u = ((sx[q] - sx[a]) * dx + (sz[q] - sz[a]) * dz) / L2, ex = sx[q] - sx[a] - dx * u, ez = sz[q] - sz[a] - dz * u;
            if (ex * ex + ez * ez > tol * tol) { ok = false; break; }                       // الأفقيّ وحده: الرأسيّ له جدوله الدقيق (PS/PY) فلا يُبسَّط هنا
          }
          if (!ok) break; b = e;
        }
        keep.push(b); a = b;
      }
      return keep;
    };
    let tol = 0.1, K = simplify(tol);
    for (let it = 0; it < 6 && K.length - 1 > SEG_MAX; it++) { tol *= 1.7; K = simplify(tol); }
    for (const i of K) { X.push(sx[i]); Y.push(sy[i]); Z.push(sz[i]); }
    fine = { K, sx, sy, sz };
  }
  const n = X.length, seg = [], S = [0], mx = new Float64Array(n), mz = new Float64Array(n), mk = new Float64Array(n), th = new Float64Array(n);
  for (let i = 0; i < n - 1; i++) {
    const dx = X[i + 1] - X[i], dz = Z[i + 1] - Z[i], len = Math.max(1e-4, hyp(dx, dz)), ux = dx / len, uz = dz / len;
    seg.push({ i, ax: X[i], az: Z[i], bx: X[i + 1], bz: Z[i + 1], ya: Y[i], yb: Y[i + 1], ux, uz, len, ang: Math.atan2(-uz, ux), s0: S[i] }); S.push(S[i] + len);
  }
  // العمودي الأيسر عند كل رأس: منصّف الزاوية بين القطعتين، ممدوداً (mk) ليبقى عرض النفق ثابتاً على طول القطعتين.
  // th = ظلّ نصف زاوية الانعطاف، موجباً إن كان الانعطاف إلى اليسار: منه يُعرف أيّ الجدارين هو الخارجيّ عند الزاوية (يطول) وأيّهما الداخليّ (يقصر)
  for (let i = 0; i < n; i++) {
    const a = seg[Math.max(0, i - 1)], b = seg[Math.min(n - 2, i)];
    let tx = a.ux + b.ux, tz = a.uz + b.uz; const l = hyp(tx, tz);
    if (l < 1e-6) { tx = b.ux; tz = b.uz; } else { tx /= l; tz /= l; }
    const cs = Math.max(0.4, tx * b.ux + tz * b.uz);                // جيب تمام نصف الانعطاف
    const lf = b.ux * a.uz - b.uz * a.ux;                           // > 0: انعطاف إلى اليسار
    mx[i] = tz; mz[i] = -tx; mk[i] = 1 / cs; th[i] = i === 0 || i === n - 1 ? 0 : Math.sign(lf) * Math.sqrt(Math.max(0, 1 - cs * cs)) / cs;
  }
  // الجدول الرأسيّ: محطّات على المسار (PS) وارتفاع الأرضيّة عندها (PY)، مأخوذةً من المنحنى الأصليّ الناعم بين كل وصلتين.
  // منه يُبنى المجسّم (خطّاً بين المحطّات) ومنه تُحسب الفيزياء (منحنىً متّصل الميل يمرّ بها): سطحٌ واحد، لا ينكسر عند الوصلات ولا تغوص فيه السيارة.
  // تُحذف المحطّة التي لا تغيّر الخطّ أكثر من 4 مم، فالنفق المستوي أو ذو الميل الثابت لا يزيد مجسّمه شيئاً.
  const PS = [0], PY = [Y[0]];
  for (let i = 0; i < n - 1; i++) {
    const q = seg[i], cand = [];
    if (fine) {
      const a = fine.K[i], b = fine.K[i + 1], L2 = q.len * q.len; let last = S[i];
      for (let j = a + 1; j < b; j++) {
        const u = ((fine.sx[j] - q.ax) * (q.bx - q.ax) + (fine.sz[j] - q.az) * (q.bz - q.az)) / L2, sv = S[i] + Math.max(0, Math.min(1, u)) * q.len;
        if (sv > last + 0.3 && sv < S[i + 1] - 0.3) { cand.push([sv, fine.sy[j]]); last = sv; }
      }
    }
    let a0 = [S[i], Y[i]], k = 0; const C = cand.concat([[S[i + 1], Y[i + 1]]]);
    while (k < C.length - 1) {
      let e = k;                                               // أبعد محطّة يُوصل إليها من a0 بخطّ لا يبتعد عمّا بينهما أكثر من 4 مم
      for (let f = k + 1; f < C.length; f++) {
        const dy = (C[f][1] - a0[1]) / (C[f][0] - a0[0]); let ok = true;
        for (let g = k; g < f; g++) if (Math.abs(a0[1] + dy * (C[g][0] - a0[0]) - C[g][1]) > 0.004) { ok = false; break; }
        if (!ok) break; e = f;
      }
      if (e === C.length - 1) break;                           // تُوصل نهاية القطعة مباشرة
      PS.push(C[e][0]); PY.push(C[e][1]); a0 = C[e]; k = e + 1;
    }
    PS.push(S[i + 1]); PY.push(Y[i + 1]);
  }
  // ميل كل محطّة (PCHIP): متّصل، ولا يتجاوز المنحنى طرفَي كل فترة
  const slopes = () => {
    const N = PS.length, M = new Float64Array(N);
    for (let k = 0; k < N; k++) {
      const h0 = k > 0 ? PS[k] - PS[k - 1] : 0, h1 = k < N - 1 ? PS[k + 1] - PS[k] : 0;
      const d0 = h0 > 0 ? (PY[k] - PY[k - 1]) / h0 : 0, d1 = h1 > 0 ? (PY[k + 1] - PY[k]) / h1 : 0;
      M[k] = k === 0 ? d1 : k === N - 1 ? d0 : (d0 * d1 <= 0 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1));
    }
    return M;
  };
  const cubic = (M, k, sv) => { const h = PS[k + 1] - PS[k] || 1, t = (sv - PS[k]) / h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * PY[k] + (t3 - 2 * t2 + t) * M[k] * h + (-2 * t3 + 3 * t2) * PY[k + 1] + (t3 - t2) * M[k + 1] * h; };
  // ما يُرسم هو ما يُقاد عليه: المنحنى الذي تسير عليه السيارة يمرّ بالمحطّات بميلٍ متّصل، فيبتعد عن الخطّ المرسوم بين محطّتين متباعدتين
  // بسهم قوسه — وبين محطّتين على 60 متراً من منحدرٍ ينكسر ميله بلغ السهم 36 سم: فغاصت العجلات في أرضيّة النفق المرسومة (أو طفت فوقها)،
  // ومعها اللوحات وآثار الإطارات. فتُزاد محطّاتٌ على المنحنى نفسه حيث يزيد السهم على سنتيمتر، حتى يتبع المجسّمُ (أرضيّةً وجداراً وسقفاً) المنحنى
  // الذي تُقاد عليه السيارة. القيادة كما هي (المنحنى لا يتغيّر إلا بأجزاء من المليمتر)، والنفق المستوي أو ذو الميل الثابت لا يزيد شيئاً.
  for (let pass = 0; pass < 3; pass++) {
    const M = slopes(), RS = [PS[0]], RY = [PY[0]]; let add = 0;
    for (let k = 0; k < PS.length - 1; k++) {
      const h = PS[k + 1] - PS[k]; let dev = 0;
      for (let j = 1; j < 8; j++) dev = Math.max(dev, Math.abs(cubic(M, k, PS[k] + h * j / 8) - (PY[k] + (PY[k + 1] - PY[k]) * j / 8)));
      const m = dev > 0.008 ? Math.max(1, Math.min(24, Math.ceil(Math.sqrt(dev / 0.008)), Math.floor(h / 0.75))) : 1;
      for (let j = 1; j < m; j++) { const sv = PS[k] + h * j / m; RS.push(sv); RY.push(cubic(M, k, sv)); add++; }
      RS.push(PS[k + 1]); RY.push(PY[k + 1]);
    }
    if (!add) break; PS.length = 0; PY.length = 0; for (let k = 0; k < RS.length; k++) { PS.push(RS[k]); PY.push(RY[k]); }
  }
  { let k = 0; for (const q of seg) { while (PS[k] < q.s0 - 1e-6) k++; q.k0 = k; } }
  const NP = PS.length, PM = slopes();
  const find = (sv) => { let lo = 0, hi = NP - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (PS[m] <= sv) lo = m; else hi = m - 1; } return lo; };
  /** ارتفاع الأرضيّة كما يُرسم (خطّ بين المحطّات) */
  const yLin = (sv) => { sv = Math.max(0, Math.min(PS[NP - 1], sv)); const k = find(sv), h = PS[k + 1] - PS[k] || 1; return PY[k] + (PY[k + 1] - PY[k]) * (sv - PS[k]) / h; };
  /** ارتفاع الأرضيّة كما يُقاد عليه (منحنى متّصل الميل يمرّ بالمحطّات نفسها؛ لا يبتعد عن المرسوم أكثر من سنتيمتر) */
  const yAt = (sv) => { sv = Math.max(0, Math.min(PS[NP - 1], sv)); return cubic(PM, find(sv), sv); };
  /** موضع المحور الأفقيّ عند المحطّة sv → [x, z] */
  const xzAt = (sv) => { sv = Math.max(0, Math.min(S[n - 1], sv)); let i = 0; while (i < n - 2 && sv > S[i + 1]) i++; const q = seg[i], al = sv - S[i]; return [q.ax + q.ux * al, q.az + q.uz * al]; };
  // أوتار فتح الأرض في الظلّ: كل وتر يُكلّف في كل نقطة من الأرض تُرسم، فتُدمج المحطّات المتقاربة في وتر واحد ما دام لا يزيغ عن النفق
  // أفقيّاً أكثر من CUT_TOL (نصف سمك الجدار) ولا رأسيّاً أكثر من CUT_DY (أقلّ من عمق الأساس وسمك السقف) — فتبقى الفتحة داخل جسم النفق من كل جهة.
  // الوتر: { sa, sb (محطّتاه), dev (زيغه الأفقيّ), dv (الرأسيّ) }. والزيغ يُقاس كما يقيس الظلّ: بإسقاط النقطة على الوتر.
  const CUT = []; {
    const PX = new Float64Array(NP), PZ = new Float64Array(NP); for (let k = 0; k < NP; k++) { const q = xzAt(PS[k]); PX[k] = q[0]; PZ[k] = q[1]; }
    const dev = (a, e) => {
      const dx = PX[e] - PX[a], dz = PZ[e] - PZ[a], dy = PY[e] - PY[a], L2 = dx * dx + dz * dz || 1e-9; let mh = 0, mv = 0;
      for (let k = a + 1; k < e; k++) {
        const u = ((PX[k] - PX[a]) * dx + (PZ[k] - PZ[a]) * dz) / L2, ex = PX[k] - PX[a] - dx * u, ez = PZ[k] - PZ[a] - dz * u;
        mh = Math.max(mh, hyp(ex, ez)); mv = Math.max(mv, Math.abs(PY[a] + dy * u - PY[k]));
      }
      return [mh, mv, L2];
    };
    let a = 0;
    while (a < NP - 1) {
      let b = a + 1, bd = [0, 0];
      for (let e = a + 2; e < NP; e++) { const d = dev(a, e); if (d[2] > 200 * 200 || d[0] > CUT_TOL || d[1] > CUT_DY) break; b = e; bd = d; }
      CUT.push({ sa: PS[a], sb: PS[b], dev: bd[0], dv: bd[1] }); a = b;
    }
  }
  const out = { key, n, X, Y, Z, S, total: S[n - 1], mx, mz, mk, th, seg, flat2, cut: CUT, PS, PY, yLin, yAt, xzAt };
  _cache.set(t, out); return out;
}
/** نقطة من مقطع النفق عند الرأس i: إزاحة جانبية o (+ يسار) وارتفاع h فوق أرضية المسار → [x, y, z] */
export function ringPoint(p, i, o, h) { return [p.X[i] + p.mx[i] * o * p.mk[i], p.Y[i] + h, p.Z[i] + p.mz[i] * o * p.mk[i]]; }
/** موضع على المسار عند المسافة s: { i (القطعة), t (النسبة فيها) } */
export function pathAt(p, s) {
  const S = p.S, n = p.n; s = Math.max(0, Math.min(p.total, s));
  let i = 0; while (i < n - 2 && s > S[i + 1]) i++;
  return { i, t: Math.max(0, Math.min(1, (s - S[i]) / Math.max(1e-6, S[i + 1] - S[i]))) };
}
/** نقطة من المقطع عند المسافة s على المسار */
export function sweepPoint(p, s, o, h) {
  const { i, t } = pathAt(p, s), a = ringPoint(p, i, o, h), b = ringPoint(p, i + 1, o, h);
  return [a[0] + (b[0] - a[0]) * t, (p.yLin ? p.yLin(s) : a[1] - h + (b[1] - a[1]) * t) + h, a[2] + (b[2] - a[2]) * t];
}
/** ما يبقى من [0, total] بعد حذف الفتحات gaps = [[s0, s1], ...] */
export function keepRanges(total, gaps) {
  const G = (gaps || []).map((g) => [Math.max(0, g[0]), Math.min(total, g[1])]).filter((g) => g[1] > g[0] + 1e-4).sort((a, b) => a[0] - b[0]), out = []; let c = 0;
  for (const [a, b] of G) { if (a > c + 1e-4) out.push([c, a]); c = Math.max(c, b); }
  if (c < total - 1e-4) out.push([c, total]);
  return out;
}

/** هل سطح أرضية النفق مرصوف (تُرسم عليه خطوط الطريق)؟ */
const pavedFloor = (k) => /^(asphalt)/.test(k);

const C_KERB = color('#55564f'), C_PANEL = color('#d9d6c8'), C_BAND = color('#b7772a'), C_WALL = color('#8f8c83'), C_CEIL = color('#6d6b65');
const C_OUT = color('#a5a298'), C_TOP = color('#b4b1a6'), C_PORT = color('#bcb9ad'), C_PORT_T = color('#cfccbf'), C_LAMP = color('#fff1cf'), C_CASE = color('#34373b');

/**
 * يبني مجسّم النفق بإحداثيات العالم أفقياً، وأسفل قاعدته على y = 0 (يضعه العالم على الأرض ويرفعه أو يغرسه بمقدار y).
 * G (اختياري، يحسبه العالم من تقاطع الأنفاق): { L, R: فتحات الجدارين [[s0, s1, أعلى الفتحة]...] · roof: حيث يُرفع سقفه داخل نفق أعلى منه ·
 * joined: [بدايته، نهايته] ملتحمتان بنفق آخر فلا إطار لفوهتهما · lift: إزاحة أرضيته الظاهرة عن أرضية نفق يشاركه المكان }
 */
export function buildTunnel(t, G = null) {
  const p = tunnelPath(t), { ho, hi, H, Hi } = tunnelDims(t), FL = TUNNEL.floor, total = p.total;
  const grp = new THREE.Group(), mb = new MeshBuilder(), glow = new MeshBuilder();
  /** شريط من المقطع بين المسافتين sa و sb: من (o0, h0) إلى (o1, h1). وجهه بحسب اتجاه الحافة (يسار ← أعلى، صعود ← يمين) */
  // fine: سطحٌ تسير عليه السيارة (أرضيّة النفق وظهره). بين حلقتين مشطوفتين غير متوازيتين (منعطفان مختلفان عند طرفَي القطعة) السطحُ الذي
  // تُقاد عليه السيارة مسطّرٌ ملتوٍ (ارتفاعه بنسبة الموضع بين الحلقتين)، والرباعيّ الواحد يُرسم مثلّثين مستويين: يبتعدان عنه في وسطه بـ
  // «الميل × مجموع شطفَي الطرفين × العرض ÷ 4» — إلى 78 سم في نفقٍ عرضه 71 م ميله 13% (فغاصت العجلات في أرضيّته المرسومة نصفها، وطفت في مواضع أخرى).
  // فيُقسَّم ذلك الرباعيّ شبكةً (طولاً وعرضاً) حتى لا يبتعد المرسوم عن المقود عليه أكثر من سنتيمتر. والنفق الضيّق أو المستوي أو المستقيم لا يزيد شيئاً.
  const strip = (B, sa, sb, o0, h0, o1, h1, col, uv, fine) => {
    if (sb - sa < 1e-4) return;
    const A = pathAt(p, sa), Z = pathAt(p, sb);
    for (let i = A.i; i <= Z.i; i++) {
      const s0 = i === A.i ? sa : p.S[i], s1 = i === Z.i ? sb : p.S[i + 1]; if (s1 - s0 < 1e-5) continue;
      // القطعة تُقسَم عند محطّات الجدول الرأسيّ التي فيها: فيتبع المجسّم انحناء الأرضيّة (الطلعة والنزلة) ولا ينكسر عند الوصلة وحدها
      let u = s0, k = p.seg[i].k0; while (k < PS.length && PS[k] <= u + 1e-5) k++;
      for (;;) {
        const v = k < PS.length && PS[k] < s1 - 1e-5 ? PS[k] : s1;
        let nA = 1, nO = 1;
        if (fine) {
          const Ls = Math.max(1e-6, p.S[i + 1] - p.S[i]), err = Math.abs(p.yLin(v) - p.yLin(u)) / Ls * Math.abs((p.th[i + 1] || 0) + (p.th[i] || 0)) * Math.abs(o1 - o0) / 4;   // (شطفا الطرفين يميلان متعاكسين في إطار القطعة: فرقهما مجموعُ th)
          if (err > 0.01) { const N = err / 0.01; nO = Math.min(12, Math.ceil(Math.sqrt(N))); nA = Math.min(12, Math.ceil(N / nO)); }
        }
        if (nA === 1 && nO === 1) {
          const a0 = sweepSeg(i, u, o0, h0), b0 = sweepSeg(i, v, o0, h0), b1 = sweepSeg(i, v, o1, h1), a1 = sweepSeg(i, u, o1, h1);
          B.quad(a0, b0, b1, a1, col, uv ? uv(u, v) : undefined);
        } else {
          const Q = uv ? uv(u, v) : null, mix = (A, C, f) => [A[0] + (C[0] - A[0]) * f, A[1] + (C[1] - A[1]) * f], at = (fa, fo) => mix(mix(Q[0], Q[1], fa), mix(Q[3], Q[2], fa), fo);
          for (let ia = 0; ia < nA; ia++) for (let io = 0; io < nO; io++) {
            const fa0 = ia / nA, fa1 = (ia + 1) / nA, fo0 = io / nO, fo1 = (io + 1) / nO, ua = u + (v - u) * fa0, ub = u + (v - u) * fa1;
            const oa = o0 + (o1 - o0) * fo0, ob = o0 + (o1 - o0) * fo1, ha = h0 + (h1 - h0) * fo0, hb = h0 + (h1 - h0) * fo1;
            B.quad(sweepSeg(i, ua, oa, ha), sweepSeg(i, ub, oa, ha), sweepSeg(i, ub, ob, hb), sweepSeg(i, ua, ob, hb), col, Q ? [at(fa0, fo0), at(fa1, fo0), at(fa1, fo1), at(fa0, fo1)] : undefined);
          }
        }
        if (v >= s1) break; u = v; k++;
      }
    }
  };
  const PS = p.PS;
  const sweepSeg = (i, s, o, h) => { const tt = Math.max(0, Math.min(1, (s - p.S[i]) / Math.max(1e-6, p.S[i + 1] - p.S[i]))), a = ringPoint(p, i, o, 0), b = ringPoint(p, i + 1, o, 0); return [a[0] + (b[0] - a[0]) * tt, p.yLin(s) + h, a[2] + (b[2] - a[2]) * tt]; };
  const gL = (G && G.L) || [], gR = (G && G.R) || [], gT = (G && G.roof) || [];
  const p1 = Math.min(2.6, Hi * 0.45);
  // الجداران: من الداخل حافّة داكنة عند الأرض، ثم ألواح فاتحة تعكس الضوء (كما في أنفاق الطرق) يعلوها شريط، ثم خرسانة — ومن الخارج الغلاف.
  // وفي الفتحات (حيث يقطعه نفق آخر أو يلتحم به) لا جدار — إلا ما علا فتحةَ نفقٍ أوطأ منه
  // كل فتحة: [s0, s1, أعلاها, أسفلها, مداها على الوجه الداخليّ i0, i1، وعلى الخارجيّ o0, o1، داخل؟] — فحافّتاها مائلتان على مستوى جدارَي النفق الداخل مهما مال
  const gIn = (g) => [g[4] !== undefined ? g[4] : g[0], g[5] !== undefined ? g[5] : g[1]], gOut = (g) => [g[6] !== undefined ? g[6] : g[0], g[7] !== undefined ? g[7] : g[1]];
  const tan = (sv) => { const a = sweepPoint(p, Math.max(0, sv - 0.05), 0, 0), b = sweepPoint(p, Math.min(total, sv + 0.05), 0, 0), l = hyp(b[0] - a[0], b[2] - a[2]) || 1; return [(b[0] - a[0]) / l, 0, (b[2] - a[2]) / l]; };
  const face = (a, b, c, d, col, want) => {                          // رباعيّ وجهُه إلى want
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * want[0] + ny * want[1] + nz * want[2] >= 0) mb.quad(a, b, c, d, col); else mb.quad(d, c, b, a, col);
  };
  const cs = (v) => Math.max(0, Math.min(total, v));
  for (const [sg, gaps] of [[1, gL], [-1, gR]]) {
    const wIn = (sa, sb, yLo, yHi) => {                                  // الوجه الداخليّ بين ارتفاعين
      if (sb - sa < 1e-4) return;
      const band = (y0, y1, col) => { const a = Math.max(y0, yLo), b = Math.min(y1, yHi); if (b - a < 0.01) return; if (sg > 0) strip(mb, sa, sb, hi, a, hi, b, col); else strip(mb, sa, sb, -hi, b, -hi, a, col); };
      band(0, 0.35, C_KERB); band(0.35, p1, C_PANEL); band(p1, p1 + 0.14, C_BAND); band(p1 + 0.14, Hi, C_WALL);
    };
    const wOut = (sa, sb, yLo, yHi) => { if (sb - sa < 1e-4 || yHi - yLo < 0.01) return; if (sg > 0) strip(mb, sa, sb, ho, yHi, ho, yLo, C_OUT); else strip(mb, sa, sb, -ho, yLo, -ho, yHi, C_OUT); };
    for (const [a, b] of keepRanges(total, gaps.map(gIn))) wIn(a, b, 0, Hi);
    for (const [a, b] of keepRanges(total, gaps.map(gOut))) wOut(a, b, -SKIRT, H);   // الجدار الخارجيّ ينزل إلى أساس النفق
    for (const g of gaps) {
      const [i0, i1] = gIn(g).map(cs), [o0, o1] = gOut(g).map(cs), top = g[2] !== undefined ? g[2] : Hi, bot = g[3] || 0;
      const I = (sv, h) => sweepPoint(p, sv, sg * hi, h), O = (sv, h) => sweepPoint(p, sv, sg * ho, h);
      // وجها سماكة الجدار عند حافّتي الفتحة: من نقطة الوجه الداخليّ إلى نقطة الخارجيّ (على مستوى جدار النفق الداخل) — إلا للنفق الداخل نفسه: يسترها وجهُ المضيف
      if (!g[8]) for (const [si, so, dir] of [[i0, o0, 1], [i1, o1, -1]]) {
        if (Math.min(si, so) <= 0.01 || Math.max(si, so) >= total - 0.01) continue;
        const t = tan((si + so) / 2), want = [t[0] * dir, 0, t[2] * dir];
        face(I(si, bot), O(so, bot), O(so, top), I(si, top), C_PORT, want);
      }
      if (top < Hi - 0.15) {                                              // عتبة فوق فتحة نفقٍ أوطأ: جدارها، وبطنها المائل
        wIn(i0, i1, top, Hi); wOut(o0, o1, top, H);
        face(I(i0, top), I(i1, top), O(o1, top), O(o0, top), C_PORT, [0, -1, 0]);
      }
      if (bot > 0.01) {                                                   // عتبة تحت فوهةٍ في وسط الجدار: جدارها، وظهرها المائل
        wIn(i0, i1, 0, bot); wOut(o0, o1, -SKIRT, bot);
        face(I(i0, bot), I(i1, bot), O(o1, bot), O(o0, bot), C_PORT, [0, 1, 0]);
      }
    }
  }
  // السقف من الداخل والسطح من الخارج (لا يُبنيان حيث يمرّ النفق داخل نفق أعلى منه: يُرى هناك سقف الأعلى)
  for (const [a, b] of keepRanges(total, gT)) { strip(mb, a, b, hi, Hi, -hi, Hi, C_CEIL); strip(mb, a, b, -ho, H, ho, H, C_TOP, undefined, true); }
  // بطن النفق (أسفل أساسه): يُغلق الجسم من تحت، فالنفق المرفوع عن الأرض لا يُرى جوفه من أسفله. ووجها بلاطة الأرضيّة عند الفوهتين.
  const FR = keepRanges(total, (G && G.cut) || []);                    // مدى الأرضيّة: لا تبرز في جوف نفقٍ أوسع دخلته فوهتُه من وسط جداره
  for (const [a, b] of FR) strip(mb, a, b, ho, -SKIRT, -ho, -SKIRT, C_OUT);
  for (const end of [0, 1]) {
    if (G && G.joined && G.joined[end]) continue;                       // فوهةٌ داخل نفق آخر: لا وجهَ بلاطةٍ يبرز في أرضيّته
    const sv = end ? total : 0, q0 = sweepPoint(p, sv, -ho, -SKIRT), q1 = sweepPoint(p, sv, ho, -SKIRT), q2 = sweepPoint(p, sv, ho, FL), q3 = sweepPoint(p, sv, -ho, FL);
    if (end) mb.quad(q0, q1, q2, q3, C_OUT); else mb.quad(q1, q0, q3, q2, C_OUT);
  }
  // إطار الفوهة: قائمتان وعتبة عليا أعرض وأعلى من جسم النفق قليلاً، يحدّان الفتحة ويستران حافة التلّ حولها — إلا فوهةً التحمت بنفق آخر
  const PD = 0.9, PO = 0.55, lip = 0.12, joined = (G && G.joined) || [false, false];
  for (const end of [0, 1]) {
    if (joined[end]) continue;
    const sgm = p.seg[end ? p.seg.length - 1 : 0], vi = end ? p.n - 1 : 0, dir = end ? -1 : 1, y = p.Y[vi];
    const cx = p.X[vi] + sgm.ux * dir * (PD / 2 - 0.15), cz = p.Z[vi] + sgm.uz * dir * (PD / 2 - 0.15), nx = sgm.uz, nz = -sgm.ux;
    for (const sz of [1, -1]) { const o = sz * (hi - lip + ho + PO) / 2; mb.box(cx + nx * o, y, cz + nz * o, PD, Hi - lip, ho + PO - (hi - lip), sgm.ang, C_PORT, C_PORT_T); }
    mb.box(cx, y + Hi - lip, cz, PD, H + PO - (Hi - lip), 2 * (ho + PO), sgm.ang, C_PORT, C_PORT_T);
    const L = (lx, lz) => [cx + sgm.ux * lx + nx * lz, y + Hi - lip, cz + sgm.uz * lx + nz * lz];
    mb.quad(L(-PD / 2, -(hi - lip)), L(-PD / 2, hi - lip), L(PD / 2, hi - lip), L(PD / 2, -(hi - lip)), C_PORT);   // بطن العتبة (وجهه إلى الأسفل)
  }
  // الإنارة: صفّان من المصابيح الطولية في السقف
  if (t.lights !== false) {
    const n = Math.max(1, Math.round(total / 11)), zr = Math.max(0.6, hi - 1.3), LL = Math.min(2.6, total / n * 0.5);
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) * total / n, at = pathAt(p, s), sgm = p.seg[at.i], nx = sgm.uz, nz = -sgm.ux, c0 = sweepPoint(p, s, 0, 0), sl = (sgm.yb - sgm.ya) / sgm.len;
      for (const z of hi > 3.4 ? [zr, -zr] : [0]) {
        const x = c0[0] + nx * z, zz = c0[2] + nz * z, y = c0[1];
        mb.box(x, y + Hi - 0.16, zz, LL + 0.3, 0.16, 0.62, sgm.ang, C_CASE, C_CASE);
        const Q = (lx, lz) => [x + sgm.ux * lx + nx * lz, y + Hi - 0.17 + sl * lx, zz + sgm.uz * lx + nz * lz];
        glow.quad(Q(-LL / 2, -0.2), Q(-LL / 2, 0.2), Q(LL / 2, 0.2), Q(LL / 2, -0.2), C_LAMP);
      }
    }
  }
  const shell = new THREE.Mesh(mb.geometry(), structMat());
  shell.castShadow = true; shell.receiveShadow = true; shell.userData.part = 'structure'; grp.add(shell);
  if (!glow.empty) { const m = new THREE.Mesh(glow.geometry(), glowMat()); m.userData.part = 'lamps'; m.raycast = () => {}; grp.add(m); }
  // الأرضية: ستايل الأرض المختار، أغمق قليلاً كما تبدو في ظلّ النفق؛ وعلى الأسفلت خطوط الطريق
  // الطريق الملتصق بالفوهة (G.road): يصير وشارعُ النفق طريقاً واحداً — أرضيّة النفق بسطحه، وخطوطه هو (حافّتاه على عرضه، ووسطه، ومساراته) على امتداده
  const RD = G && G.road, RG = RD && RD.ground && GROUNDS[RD.ground], RT = RD && (ROAD_TYPES[RD.type] || ROAD_TYPES.asphalt);
  const key = tunnelFloor(t.floor), GR = RG || (RT && RT.tex && !t.floor ? { tex: RT.tex, color: RD.color || RT.color, tile: RT.tile } : GROUNDS[key]), tl = GR.tile || 4, fb = new MeshBuilder(), fy = FL + ((G && G.lift) || 0);
  for (const [fa0, fa1] of FR) strip(fb, fa0, fa1, -hi, fy, hi, fy, null, (s0, s1) => [[s0 / tl, -hi / tl], [s1 / tl, -hi / tl], [s1 / tl, hi / tl], [s0 / tl, hi / tl]], true);
  const hex = '#' + color(t.floorColor || (RD && RD.color) || GR.color).clone().multiplyScalar(0.8).getHexString();
  const floor = new THREE.Mesh(fb.geometry(), surfaceMat(GR.tex, hex, 0, GROUNDS[key] === GR || RG ? groundOpts(GR, true) : undefined));
  floor.receiveShadow = true; floor.userData.part = 'floor'; grp.add(floor);
  if (RD && hi * 2 >= 4) {
    const lm = new MeshBuilder(), ym = fy + 0.006, hw = Math.min(RD.w / 2, hi), o0 = Math.max(-(hi - hw), Math.min(hi - hw, RD.off || 0));
    const lanes = Math.max(1, Math.min(6, RD.lanes || 1)), dbl = RD.center === 'double' || RD.center === 'yellow', ch = dbl ? 0.3 : 0, edge = hw - 0.53, laneW = (edge - ch) / lanes;
    const line = (sa, sb, a, b, B = lm) => { for (const [r0, r1] of FR) { const x0 = Math.max(sa, r0), x1 = Math.min(sb, r1); if (x1 > x0 + 1e-3) strip(B, x0, x1, o0 + a, ym, o0 + b, ym, null); } };
    // حافّتا الطريق: تنقطعان حيث انفتح جدار النفق لنفقٍ آخر (إن لاصقت الحافّة الجدار)
    const nearL = o0 + edge > hi - 1.2, nearR = o0 - edge < -hi + 1.2;
    for (const [a, b] of nearL ? keepRanges(total, gL) : [[0, total]]) line(a, b, edge - 0.09, edge + 0.09);
    for (const [a, b] of nearR ? keepRanges(total, gR) : [[0, total]]) line(a, b, -edge - 0.09, -edge + 0.09);
    const yb = new MeshBuilder(), cb = RD.center === 'yellow' ? yb : lm, dash = (s) => ((s + (RD.ph || 0) + 0.8) % 9) < 3.4;
    const each = (f) => { for (let s = 0; s < total; s += 0.5) { const e = Math.min(total, s + 0.5); if (dash(s + 0.25)) f(s, e); } };
    if (RD.center === 'dash') { if (RD.w >= 7) each((s, e) => line(s, e, -0.1, 0.1)); }
    else if (dbl) { line(0, total, 0.12, 0.27, cb); line(0, total, -0.27, -0.12, cb); }
    if (lanes > 1) each((s, e) => { for (let k = 1; k < lanes; k++) { const o = ch + k * laneW; line(s, e, o - 0.08, o + 0.08); line(s, e, -o - 0.08, -o + 0.08); } });
    if (!lm.empty) { const m = new THREE.Mesh(lm.geometry(), lineMat(false, 0)); m.receiveShadow = true; m.raycast = () => {}; m.userData.part = 'marks'; grp.add(m); }
    if (!yb.empty) { const m = new THREE.Mesh(yb.geometry(), lineMat(true, 0)); m.receiveShadow = true; m.raycast = () => {}; m.userData.part = 'marks'; grp.add(m); }
  } else if (pavedFloor(key) && hi * 2 >= 6) {                          // خطوط الطريق على طول المسار: حافتان، ووسط متقطع (أو مزدوج في العريض)
    const lm = new MeshBuilder(), ym = fy + 0.006, wide = hi * 2 >= 15, edge = hi - 0.53;
    const line = (sa, sb, a, b) => { for (const [r0, r1] of FR) { const x0 = Math.max(sa, r0), x1 = Math.min(sb, r1); if (x1 > x0 + 1e-3) strip(lm, x0, x1, a, ym, b, ym, null); } };
    for (const [a, b] of keepRanges(total, gL)) line(a, b, edge - 0.09, edge + 0.09);          // خطّ الحافة ينقطع حيث انفتح الجدار لنفقٍ آخر
    for (const [a, b] of keepRanges(total, gR)) line(a, b, -edge - 0.09, -edge + 0.09);
    if (wide) { line(0, total, 0.12, 0.27); line(0, total, -0.27, -0.12); for (let s = 0.8; s < total; s += 9) for (const o of [edge / 2, -edge / 2]) line(s, Math.min(total, s + 3.4), o - 0.08, o + 0.08); }
    else for (let s = 0.8; s < total; s += 9) line(s, Math.min(total, s + 3.4), -0.1, 0.1);
    if (!lm.empty) { const m = new THREE.Mesh(lm.geometry(), lineMat(false, 0)); m.receiveShadow = true; m.raycast = () => {}; m.userData.part = 'marks'; grp.add(m); }
  }
  // طرف الأرضيّة الناعم (G.ap من World._tunAprons): تمتدّ خارج الفوهة على الأرض وتذوب فيها بحافة متعرّجة (كأطراف الطريق الناعمة)
  for (const ap of (G && G.ap) || []) {
    const end = ap.end, sg = end ? p.seg[p.seg.length - 1] : p.seg[0], vi = end ? p.n - 1 : 0, ux = end ? sg.ux : -sg.ux, uz = end ? sg.uz : -sg.uz;
    const px = end ? ux : -ux, pz = end ? uz : -uz, nx = pz, nz = -px, cx = p.X[vi], cz = p.Z[vi], fl = p.yLin(end ? total : 0) + fy, W = ap.nw + 1;
    const pos = [], E = [], SF = [], uvs = [], idx = [];
    for (let i = 0; i <= ap.nl; i++) for (let j = 0; j <= ap.nw; j++) {
      const s = i * ap.A / ap.nl, o = -ap.ow + j * 2 * ap.ow / ap.nw, x = cx + ux * s + nx * o, z = cz + uz * s + nz * o;
      const tt = Math.min(1, s / 1.2), k = tt * tt * (3 - 2 * tt), y = fl + (ap.h[i * W + j] + 0.03 - fl) * k;   // من أرضيّة الفوهة إلى الأرض
      pos.push(x, y, z); E.push(o, hi, s, ap.A - s); SF.push(1); uvs.push((end ? total + s : -s) / tl, o / tl);
    }
    for (let i = 0; i < ap.nl; i++) for (let j = 0; j < ap.nw; j++) { const a = i * W + j, b = a + 1, c = a + W, d = c + 1; if (end) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('aE', new THREE.Float32BufferAttribute(E, 4)); g.setAttribute('aSoft', new THREE.Float32BufferAttribute(SF, 1));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, surfaceMat(GR.tex, hex, 2, { ...((GROUNDS[key] === GR || RG ? groundOpts(GR, true) : null) || {}), soft: true, layer: 8 }));
    m.receiveShadow = true; m.userData.part = 'apron'; grp.add(m);
  }
  grp.position.set(0, t.y || 0, 0);
  return grp;
}
