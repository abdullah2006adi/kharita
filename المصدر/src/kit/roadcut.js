// قصّ الطريق: الممحاة تمحو الطريق من أصله — حيث تلمسه الفرشاة يُحذف بعرضه كله (سطحه وخطوطه وحواجزه وأعمدته واصطدامه) وتُحذف نقاطه هناك،
// ويبقى ما قبله وما بعده طريقين مستقلّين بنقاطٍ على منحناه نفسه. وما مُسح من الطرق قديماً «مسحَ لونٍ» (قناع erase يخفي السطح وحده ويبقى
// اصطدامه وحواجزه وأعمدته — فكانت السيارة تصطدم بطريقٍ لا تراه) يُحوَّل عند فتح الخريطة إلى قصٍّ حقيقي بالقاعدة نفسها (bakeRoadErase)
import { RoadShape } from './road.js';
import { r2 } from './util.js';
import { newId } from './format.js';

/** يدمج المدى المتداخلة [[a,b]…] */
export function mergeIv(L) {
  const s = L.filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]), out = [];
  for (const [a, b] of s) { const l = out[out.length - 1]; if (l && a <= l[1] + 1e-6) l[1] = Math.max(l[1], b); else out.push([a, b]); }
  return out;
}

/** ما يبقى من [0,T] (أو من الدائرة إن كان مغلقاً) بعد مسح المدى er */
export function keepOf(er, T, closed) {
  if (!closed) {
    const keep = []; let c = 0;
    for (const [a, b] of er) { if (a > c) keep.push([c, Math.min(a, T)]); c = Math.max(c, b); }
    if (c < T) keep.push([c, T]);
    return keep;
  }
  // الحلقة المغلقة: نردّ المدى إلى [0,T) ثم نأخذ المكمّل على الدائرة (القطعة التي تعبر الصفر تُضمّ قطعةً واحدة)
  const norm = [], L = [];
  for (const [a0, b0] of er) {
    const len = b0 - a0; if (len >= T) return [];
    const a = ((a0 % T) + T) % T, b = a + len;
    if (b <= T) norm.push([a, b]); else { norm.push([a, T]); norm.push([0, b - T]); }
  }
  const m = mergeIv(norm); if (!m.length) return [[0, T]];
  for (let k = 0; k < m.length; k++) {
    const a = m[k][1], b = k + 1 < m.length ? m[k + 1][0] : m[0][0] + T;
    if (b > a) L.push([a, b]);
  }
  return L;
}

/** نقطة تحكّم من محور الطريق عند المسافة sv: [x, ارتفاع الطريق عن الأرض التي فُرش عليها, z]
 *  (ارتفاع النقطة المحفوظ نسبيٌّ فوق ما تحته، إلا الطريق المستقيم level فارتفاعه مطلق — وكان يُحفظ المطلق فيرتفع الطريق المقصوص على التلّ بقدر التلّ مرتين) */
const ptAt = (road, sh, sv) => { const p = sh.pointAt(sv), y = road.level ? p.y : Math.max(0, p.y - (p.d || 0)); return [r2(p.x), r2(y), r2(p.z)]; };

/** نقاط بين s0 وs1 تأخذ المنحنى نفسه: متقاربة حيث ينعطف أو يصعد ومتباعدة حيث يستقيم (انحراف أقلّ من 15 سم تقريباً). يعيد المسافات بينهما */
function dense(sh, s0, s1) {
  const P = (sv) => sh.pointAt(sv), out = [];
  const dev = (u0, u1) => {                                   // أبعد ما يبتعد المنحنى بين u0 وu1 عن الوتر الواصل بينهما (بالارتفاع أيضاً)
    const A = P(u0), B = P(u1), dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, L2 = dx * dx + dy * dy + dz * dz || 1e-9; let m = 0;
    for (let u = u0 + 1; u < u1; u += 1) {
      const Q = P(u), t = Math.max(0, Math.min(1, ((Q.x - A.x) * dx + (Q.y - A.y) * dy + (Q.z - A.z) * dz) / L2));
      m = Math.max(m, Math.hypot(Q.x - A.x - dx * t, Q.y - A.y - dy * t, Q.z - A.z - dz * t)); if (m > 0.15) return m;
    }
    return m;
  };
  let c = s0;
  while (s1 - c > 2) {
    let best = Math.min(s1, c + 3);
    for (let t = c + 4; t <= Math.min(s1, c + 150) + 1e-6; t += 2) { if (dev(c, Math.min(t, s1)) > 0.15) break; best = Math.min(t, s1); }   // (المستقيم: نقطةٌ كل 150 م على الأكثر)
    if (s1 - best < 2) break;
    out.push(best); c = best;
  }
  return out;
}
/** قطعة من الطريق بين a وb على محوره: نقاط المستخدم التي فيها كما هي، وطرفان جديدان على منحناه، وبينهما وبين أقرب نقطةٍ له نقاطٌ
 *  من منحناه نفسه حيث ينعطف — فيمرّ الطريق الجديد على الأصلي (والحلقة المغلقة: نقاطٌ من منحناها كلها) */
function piece(road, sh, a, b) {
  const { _id, points, closed, erase, ...rest } = road;
  const S = sh.nodeS || [], P = road.points, inner = [];
  if (!(road.closed && sh.closed) && b <= sh.total + 1e-6) for (let k = 0; k < P.length; k++) if (S[k] > a + 2 && S[k] < b - 2) inner.push(k);
  let out;
  if (inner.length) {
    const f = S[inner[0]], l = S[inner[inner.length - 1]];
    out = [ptAt(road, sh, a), ...dense(sh, a, f).map((v) => ptAt(road, sh, v)), ...inner.map((k) => [P[k][0], P[k][1] || 0, P[k][2]])];
    out.push(...dense(sh, l, b).map((v) => ptAt(road, sh, v)), ptAt(road, sh, b));
  } else out = [ptAt(road, sh, a), ...dense(sh, a, b).map((v) => ptAt(road, sh, v)), ptAt(road, sh, b)];
  return { ...rest, closed: false, points: out };
}

/** أجزاء الطريق الباقية بعد مسح المدى iv (مسافات على محوره). ما يقصر عن ربع عرضه (أو مترين) لا يبقى */
export function cutRoad(road, sh, iv) {
  const keep = keepOf(mergeIv(iv.map(([a, b]) => [a, b])), sh.total, !!(road.closed && sh.closed));
  const min = Math.max(2, (road.width || 10) * 0.25);
  return keep.filter(([a, b]) => b - a > min).map(([a, b]) => piece(road, sh, a, b));
}

/** المدى الممسوح من محور الطريق تحت فرشاةٍ مركزها (x, z) ونصف قطرها R: كل مقطعٍ عرضيّ تلمسه الفرشاة يُمسح بعرضه كله. يعيد [a, b] أو null */
export function brushSpan(sh, x, z, R) {
  const loc = sh.locate(x, z, sh.hw + R); if (!loc || Math.abs(loc.d) > sh.hw + R) return null;
  const half = Math.sqrt(Math.max(0, R * R - Math.max(0, Math.abs(loc.d) - sh.hw) ** 2));
  return { a: loc.s - half, b: loc.s + half, loc };
}

/** ضربات الممحاة القديمة على الطرق (قناع erase بإحداثيات العالم) → قصٌّ حقيقي في مكانه. يعيد عدد الطرق التي تغيّرت.
 *  (طرق المساحات المدمجة — parts.roads — جزءٌ من سطح المساحة تُمسح بقناعها، فتبقى كما هي) */
export function bakeRoadErase(map) {
  const R = map && map.roads; if (!Array.isArray(R)) return 0;
  let n = 0;
  for (let i = R.length - 1; i >= 0; i--) {
    const road = R[i]; if (!road || !Array.isArray(road.erase)) continue;
    const E = road.erase; delete road.erase;
    if (!E.length || !Array.isArray(road.points) || road.points.length < 2) continue;
    let sh; try { sh = new RoadShape(road, () => 0); } catch (e) { continue; }
    const iv = [];
    for (const st of E) {
      if (!Array.isArray(st) || st.length < 3) continue; const r = Math.max(0.05, +st[0] || 0.5);
      for (let k = 1; k + 1 < st.length; k += 2) { const sp = brushSpan(sh, +st[k], +st[k + 1], r); if (sp) iv.push([sp.a, sp.b]); }
    }
    if (!iv.length) continue;
    const parts = cutRoad(road, sh, iv); for (const p of parts) p._id = newId();
    R.splice(i, 1, ...parts); n++;
  }
  return n;
}
