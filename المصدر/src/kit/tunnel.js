// النفق: جسم مستقل مفتوح من طرفيه، لا علاقة له برسم الطريق — يُرسم حرّاً في أي اتجاه (مسارٌ من نقاط [x, ارتفاع, z] ينعطف يميناً ويساراً
// ويصعد وينزل)، أرضيته بستايل يُختار (لا تتأثر بما حوله من رمل أو غيره)، جداران وسقف بإنارة، وإطار خرساني عند كل فوهة.
// يُدفن في تلّ أو يُنزل تحت الأرض وتبقى فوهتاه ظاهرتين. وحيث يلتقي نفقٌ بنفق أو يقطعه تنفتح الجدران المتقاطعة تلقائياً.
import * as THREE from 'three';
import { MeshBuilder, color } from './util.js';
import { GROUNDS, TUNNEL, tunnelFloor } from './format.js';
import { surfaceMat, structMat, glowMat, groundOpts, lineMat } from './materials.js';
import { RoadShape } from './road.js';

/** مقاسات مقطع النفق: نصف عرضه الكلي (ho) والداخلي (hi)، ارتفاعه الكلي (H) والداخلي (Hi) */
export function tunnelDims(t) { const ho = t.thick / 2, hi = Math.max(1, ho - TUNNEL.wall), H = t.height, Hi = Math.max(2, H - TUNNEL.roof); return { ho, hi, H, Hi }; }
/** نقاط تحكّم النفق [x, ارتفاع فوق قاعدته, z] (النفق القديم المستقيم: فوهتاه from و to) */
export function tunnelPoints(t) { return Array.isArray(t.points) && t.points.length >= 2 ? t.points : [[t.from[0], 0, t.from[1]], [t.to[0], 0, t.to[1]]]; }
/** (للتوافق) إطار الخط الواصل بين فوهتَي النفق */
export function tunnelFrame(t) {
  const dx = t.to[0] - t.from[0], dz = t.to[1] - t.from[1], len = Math.max(0.5, Math.hypot(dx, dz)), D = tunnelDims(t);
  return { cx: (t.from[0] + t.to[0]) / 2, cz: (t.from[1] + t.to[1]) / 2, len, hl: len / 2, ang: Math.atan2(-dz, dx), ux: dx / len, uz: dz / len, ...D };
}

const _cache = new WeakMap();
const SEG_MAX = 24;                    // أقصى عدد قطع للنفق الواحد
export const CUT_TOL = 0.28;
/**
 * ارتفاع أرضيّة النفق داخل قطعة من قطع مساره: منحنى إرميت بين طرفيها بميلين متّصلين مع جارتيها (q.m0 و q.m1).
 * المسار قطعٌ مستقيمة؛ فلو أُخذ الارتفاع خطّياً لانكسر ميل الأرضيّة عند كل وصلة وارتجّت السيارة على الطلعة.
 */
export function pathY(q, al) {
  const L = q.len || 1, t = Math.max(0, Math.min(1, al / L)), t2 = t * t, t3 = t2 * t;
  const m0 = q.m0 === undefined ? (q.yb - q.ya) / L : q.m0, m1 = q.m1 === undefined ? (q.yb - q.ya) / L : q.m1;
  return (2 * t3 - 3 * t2 + 1) * q.ya + (t3 - 2 * t2 + t) * m0 * L + (-2 * t3 + 3 * t2) * q.yb + (t3 - t2) * m1 * L;
}            // زيغ المسار الأخشن الذي تنفتح به الأرض (م): يُعوَّض بزيادة عرض الفتح، وهي لا تُرى لأن الفتح لا يبدأ إلا فوق أرضية النفق
/**
 * مسار النفق كما يُبنى: خطّ منكسر من قطع مستقيمة تلتقي بزوايا مشطوفة (المنحنى الناعم المارّ بنقاط التحكّم، مبسَّطاً بحيث لا يبتعد عنه
 * أكثر من 10 سم تقريباً). من القطع نفسها يُبنى المجسّم وتُحسب الفيزياء وتنفتح الأرض، فتتطابق كلها.
 * يعيد { n, X, Y, Z, S, total, mx, mz, mk, th, seg: [{ i, ax, az, bx, bz, ya, yb, ux, uz, len, ang }] } — Y ارتفاع أرضية المسار فوق قاعدة النفق
 */
export function tunnelPath(t) {
  const P = tunnelPoints(t), key = JSON.stringify(P) + '|' + t.thick;
  const c = _cache.get(t); if (c && c.key === key) return c;
  let X = [], Y = [], Z = [];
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
            if (ex * ex + ez * ez > tol * tol || Math.abs(sy[q] - sy[a] - dy * u) > tol * 0.5) { ok = false; break; }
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
  }
  const n = X.length, seg = [], S = [0], mx = new Float64Array(n), mz = new Float64Array(n), mk = new Float64Array(n), th = new Float64Array(n);
  for (let i = 0; i < n - 1; i++) {
    const dx = X[i + 1] - X[i], dz = Z[i + 1] - Z[i], len = Math.max(1e-4, Math.hypot(dx, dz)), ux = dx / len, uz = dz / len;
    seg.push({ i, ax: X[i], az: Z[i], bx: X[i + 1], bz: Z[i + 1], ya: Y[i], yb: Y[i + 1], ux, uz, len, ang: Math.atan2(-uz, ux), s0: S[i] }); S.push(S[i] + len);
  }
  // العمودي الأيسر عند كل رأس: منصّف الزاوية بين القطعتين، ممدوداً (mk) ليبقى عرض النفق ثابتاً على طول القطعتين.
  // th = ظلّ نصف زاوية الانعطاف، موجباً إن كان الانعطاف إلى اليسار: منه يُعرف أيّ الجدارين هو الخارجيّ عند الزاوية (يطول) وأيّهما الداخليّ (يقصر)
  for (let i = 0; i < n; i++) {
    const a = seg[Math.max(0, i - 1)], b = seg[Math.min(n - 2, i)];
    let tx = a.ux + b.ux, tz = a.uz + b.uz; const l = Math.hypot(tx, tz);
    if (l < 1e-6) { tx = b.ux; tz = b.uz; } else { tx /= l; tz /= l; }
    const cs = Math.max(0.4, tx * b.ux + tz * b.uz);                // جيب تمام نصف الانعطاف
    const lf = b.ux * a.uz - b.uz * a.ux;                           // > 0: انعطاف إلى اليسار
    mx[i] = tz; mz[i] = -tx; mk[i] = 1 / cs; th[i] = i === 0 || i === n - 1 ? 0 : Math.sign(lf) * Math.sqrt(Math.max(0, 1 - cs * cs)) / cs;
  }
  // مسار أخشن لفتح الأرض في الظلّ: كل فتحة تُكلّف في كل نقطة من الأرض تُرسم، فتُدمج القطع المتقاربة.
  // زيغ كل وتر عن المسار محفوظ معه (CD): منه يُحسب عرض فتحه، فلا يضيق عن جوف النفق ولا يتجاوز جداره الخارجيّ (وإلا بان شريط شفاف حول النفق)
  const CK = [0], CD = []; { let a = 0;
    const devOf = (a0, e) => {
      const dx = X[e] - X[a0], dz = Z[e] - Z[a0], L2 = dx * dx + dz * dz || 1e-9; let m = 0;
      for (let q = a0 + 1; q < e; q++) { const u = ((X[q] - X[a0]) * dx + (Z[q] - Z[a0]) * dz) / L2, ex = X[q] - X[a0] - dx * u, ez = Z[q] - Z[a0] - dz * u; m = Math.max(m, Math.hypot(ex, ez)); }
      return m;
    };
    while (a < n - 1) {
      let b = a + 1, bd = 0;
      for (let e = a + 2; e < n; e++) {
        const dx = X[e] - X[a], dz = Z[e] - Z[a], dy = Y[e] - Y[a], L2 = dx * dx + dz * dz || 1e-9; let ok = true;
        if (L2 > 200 * 200) break;
        for (let q = a + 1; q < e; q++) { const u = ((X[q] - X[a]) * dx + (Z[q] - Z[a]) * dz) / L2, ex = X[q] - X[a] - dx * u, ez = Z[q] - Z[a] - dz * u; if (ex * ex + ez * ez > CUT_TOL * CUT_TOL || Math.abs(Y[q] - Y[a] - dy * u) > CUT_TOL * 0.6) { ok = false; break; } }
        if (!ok) break; b = e;
      }
      bd = b > a + 1 ? devOf(a, b) : 0;
      CK.push(b); CD.push(bd); a = b;
    }
  }
  const out = { key, n, X, Y, Z, S, total: S[n - 1], mx, mz, mk, th, seg, flat2, cut: CK, cutDev: CD };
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
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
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
  const strip = (B, sa, sb, o0, h0, o1, h1, col, uv) => {
    if (sb - sa < 1e-4) return;
    const A = pathAt(p, sa), Z = pathAt(p, sb);
    for (let i = A.i; i <= Z.i; i++) {
      const s0 = i === A.i ? sa : p.S[i], s1 = i === Z.i ? sb : p.S[i + 1]; if (s1 - s0 < 1e-5) continue;
      const a0 = sweepSeg(i, s0, o0, h0), b0 = sweepSeg(i, s1, o0, h0), b1 = sweepSeg(i, s1, o1, h1), a1 = sweepSeg(i, s0, o1, h1);
      B.quad(a0, b0, b1, a1, col, uv ? uv(s0, s1) : undefined);
    }
  };
  const sweepSeg = (i, s, o, h) => { const tt = Math.max(0, Math.min(1, (s - p.S[i]) / Math.max(1e-6, p.S[i + 1] - p.S[i]))), a = ringPoint(p, i, o, h), b = ringPoint(p, i + 1, o, h); return [a[0] + (b[0] - a[0]) * tt, a[1] + (b[1] - a[1]) * tt, a[2] + (b[2] - a[2]) * tt]; };
  const gL = (G && G.L) || [], gR = (G && G.R) || [], gT = (G && G.roof) || [];
  const p1 = Math.min(2.6, Hi * 0.45);
  // الجداران: من الداخل حافّة داكنة عند الأرض، ثم ألواح فاتحة تعكس الضوء (كما في أنفاق الطرق) يعلوها شريط، ثم خرسانة — ومن الخارج الغلاف.
  // وفي الفتحات (حيث يقطعه نفق آخر أو يلتحم به) لا جدار — إلا ما علا فتحةَ نفقٍ أوطأ منه
  for (const [sg, gaps] of [[1, gL], [-1, gR]]) {
    const wall = (sa, sb, yLo) => {
      const band = (y0, y1, col) => { const a = Math.max(y0, yLo), b = y1; if (b - a < 0.01) return; if (sg > 0) strip(mb, sa, sb, hi, a, hi, b, col); else strip(mb, sa, sb, -hi, b, -hi, a, col); };
      band(0, 0.35, C_KERB); band(0.35, p1, C_PANEL); band(p1, p1 + 0.14, C_BAND); band(p1 + 0.14, Hi, C_WALL);
      const oLo = Math.max(0, yLo); if (H - oLo > 0.01) { if (sg > 0) strip(mb, sa, sb, ho, H, ho, oLo, C_OUT); else strip(mb, sa, sb, -ho, oLo, -ho, H, C_OUT); }
      if (yLo > 0.01) { if (sg > 0) strip(mb, sa, sb, ho, yLo, hi, yLo, C_PORT); else strip(mb, sa, sb, -hi, yLo, -ho, yLo, C_PORT); }   // بطن العتبة فوق الفتحة
    };
    for (const [a, b] of keepRanges(total, gaps)) {
      wall(a, b, 0);
      for (const s of [a, b]) if (s > 0.01 && s < total - 0.01) {       // وجه سماكة الجدار عند حافة الفتحة
        const q0 = sweepPoint(p, s, sg * hi, 0), q1 = sweepPoint(p, s, sg * ho, 0), q2 = sweepPoint(p, s, sg * ho, Hi), q3 = sweepPoint(p, s, sg * hi, Hi);
        if ((s === b) === (sg > 0)) mb.quad(q0, q1, q2, q3, C_PORT); else mb.quad(q1, q0, q3, q2, C_PORT);
      }
    }
    for (const g of gaps) if (g[2] !== undefined && g[2] < Hi - 0.15) wall(Math.max(0, g[0]), Math.min(total, g[1]), g[2]);
  }
  // السقف من الداخل والسطح من الخارج (لا يُبنيان حيث يمرّ النفق داخل نفق أعلى منه: يُرى هناك سقف الأعلى)
  for (const [a, b] of keepRanges(total, gT)) { strip(mb, a, b, hi, Hi, -hi, Hi, C_CEIL); strip(mb, a, b, -ho, H, ho, H, C_TOP); }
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
  const key = tunnelFloor(t.floor), GR = GROUNDS[key], tl = GR.tile || 4, fb = new MeshBuilder(), fy = FL + ((G && G.lift) || 0);
  strip(fb, 0, total, -hi, fy, hi, fy, null, (s0, s1) => [[s0 / tl, -hi / tl], [s1 / tl, -hi / tl], [s1 / tl, hi / tl], [s0 / tl, hi / tl]]);
  const hex = '#' + color(t.floorColor || GR.color).clone().multiplyScalar(0.8).getHexString();
  const floor = new THREE.Mesh(fb.geometry(), surfaceMat(GR.tex, hex, 0, groundOpts(GR, true)));
  floor.receiveShadow = true; floor.userData.part = 'floor'; grp.add(floor);
  if (pavedFloor(key) && hi * 2 >= 6) {                          // خطوط الطريق على طول المسار: حافتان، ووسط متقطع (أو مزدوج في العريض)
    const lm = new MeshBuilder(), ym = fy + 0.006, wide = hi * 2 >= 15, edge = hi - 0.53;
    const line = (sa, sb, a, b) => strip(lm, sa, sb, a, ym, b, ym, null);
    for (const [a, b] of keepRanges(total, gL)) line(a, b, edge - 0.09, edge + 0.09);          // خطّ الحافة ينقطع حيث انفتح الجدار لنفقٍ آخر
    for (const [a, b] of keepRanges(total, gR)) line(a, b, -edge - 0.09, -edge + 0.09);
    if (wide) { line(0, total, 0.12, 0.27); line(0, total, -0.27, -0.12); for (let s = 0.8; s < total; s += 9) for (const o of [edge / 2, -edge / 2]) line(s, Math.min(total, s + 3.4), o - 0.08, o + 0.08); }
    else for (let s = 0.8; s < total; s += 9) line(s, Math.min(total, s + 3.4), -0.1, 0.1);
    if (!lm.empty) { const m = new THREE.Mesh(lm.geometry(), lineMat(false, 0)); m.receiveShadow = true; m.raycast = () => {}; m.userData.part = 'marks'; grp.add(m); }
  }
  grp.position.set(0, t.y || 0, 0);
  return grp;
}
