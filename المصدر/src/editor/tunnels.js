// الأنفاق في المحرّر: التقاط فوهة نفق آخر أو جنبه أثناء الرسم والسحب (فتلتحم الفوهتان، أو تلتصق الفوهة بجنب النفق وينفتح لها جداره)،
// ودمج نفقين التحمت فوهتاهما في نفق واحد، وحفظ ارتفاعات النقاط حين تتغيّر قاعدة النفق
import { ed } from './core.js';
import { rig } from './view.js';
import { r2, tunnelPoints } from '../kit/index.js';

const mPerPx = () => rig.dist * 0.93 / Math.max(300, innerHeight);
/** قاعدة النفق (ارتفاع أسفله عند النقطة التي ارتفاعها صفر) */
export const tunnelBase = (t) => (t.y || 0) + ed.world.footY('walls', t);
/** فوهتا النفق من نقاطه */
export function syncMouths(t) { const P = t.points; if (P && P.length >= 2) { t.from = [P[0][0], P[0][2]]; t.to = [P[P.length - 1][0], P[P.length - 1][2]]; } return t; }
/** الارتفاعات المطلقة لنقاط النفق (قبل تعديلٍ يغيّر قاعدته) */
export const absHeights = (t) => { const b = tunnelBase(t); return tunnelPoints(t).map((p) => b + (p[1] || 0)); };
/** بعد تعديل النقاط: تُعاد ارتفاعاتها بحيث تبقى في مواضعها المطلقة abs (القاعدة تتبع أرض الفوهتين، فتتغيّر بتحريكهما) */
export function rebase(t, abs) { syncMouths(t); const b = tunnelBase(t); t.points.forEach((p, i) => { if (abs[i] !== undefined) p[1] = r2(abs[i] - b); }); }

/**
 * ما يلتقطه طرف نفق عند (x, z): فوهة نفق آخر { type: 'end', e, atStart, p: [x, z], y: ارتفاع أرضيته المطلق هناك }
 * أو جنب نفق آخر { type: 'side', e, p: نقطة على محوره, y } — أو null. skip: النفق نفسه
 */
export function tunnelSnap(x, z, skip) {
  const W = ed.world, lim = Math.max(3, mPerPx() * 16); let best = null, bd = Infinity;
  for (const T of W.tunList || []) {
    if (T.e === skip) continue; const p = T.p, n = p.n;
    for (const [vi, atStart] of [[0, true], [n - 1, false]]) {
      const d = Math.hypot(p.X[vi] - x, p.Z[vi] - z);
      if (d < Math.max(lim, T.D.ho) && d < bd) { bd = d; best = { type: 'end', e: T.e, atStart, p: [p.X[vi], p.Z[vi]], y: T.y0 + p.Y[vi] }; }
    }
  }
  if (best) return best;
  for (const T of W.tunList || []) {
    if (T.e === skip) continue;
    for (const q of T.segs) {
      const rx = x - q.ax, rz = z - q.az, al = rx * q.ux + rz * q.uz, ac = rz * q.ux - rx * q.uz;
      if (al < 0 || al > q.len || Math.abs(ac) > q.ho + lim * 0.5) continue;
      if (Math.abs(ac) < bd) { bd = Math.abs(ac); best = { type: 'side', e: T.e, p: [r2(q.ax + q.ux * al), r2(q.az + q.uz * al)], y: q.ya + (q.yb - q.ya) * al / q.len }; }
    }
  }
  return best;
}
/**
 * فوهة نفقٍ قريبة من طرف طريق عند (x, z): { p: نقطة الفوهة (خارجها بقليل), h: ارتفاع الطريق فوق الأرض هناك ليلاقي أرضيّة النفق, u: اتجاه الدخول }
 * أو null. الطريق الملتصق بالفوهة يصير وشارعَ النفق طريقاً واحداً (يأخذ النفق خطوطه وعرضه وسطحه)
 */
export function mouthSnap(x, z) {
  const W = ed.world, lim = Math.max(4, mPerPx() * 16); let best = null, bd = Infinity;
  for (const T of W.tunList || []) {
    const p = T.p, n = p.n;
    for (const [vi, end] of [[0, 0], [n - 1, 1]]) {
      if (T.G && T.G.joined && T.G.joined[end]) continue;
      const sg = end ? p.seg[p.seg.length - 1] : p.seg[0], ux = end ? -sg.ux : sg.ux, uz = end ? -sg.uz : sg.uz;
      const dx = x - p.X[vi], dz = z - p.Z[vi], al = dx * ux + dz * uz, ac = dz * ux - dx * uz;
      if (al > 3 || al < -lim * 1.5 || Math.abs(ac) > Math.max(T.D.hi, lim)) continue;
      const d = Math.hypot(dx, dz); if (d >= bd) continue; bd = d;
      const px = r2(p.X[vi] - ux * 0.05), pz = r2(p.Z[vi] - uz * 0.05), fl = T.y0 + p.Y[vi] + 0.1;
      best = { T, end, p: [px, pz], h: Math.max(0, Math.round((fl - W.terrainY(px, pz)) * 2) / 2), u: [ux, uz] };
    }
  }
  return best;
}
/**
 * يدمج النفق b في النفق a عند فوهةٍ التحمتا فيها (aEnd: نهاية a أم بدايته · bStart: بداية b أم نهايته) فيصيران نفقاً واحداً بمسار واحد.
 * يعيد a (وقد حُذف b من الخريطة)
 */
export function mergeTunnels(a, aEnd, b, bStart) {
  const A = tunnelPoints(a).map((p) => p.slice()), B = tunnelPoints(b).map((p) => p.slice()), ya = absHeights(a), yb = absHeights(b);
  const Bo = bStart ? B : B.slice().reverse(), ybo = bStart ? yb : yb.slice().reverse();
  let P, Y;
  if (aEnd) { P = [...A, ...Bo.slice(1)]; Y = [...ya, ...ybo.slice(1)]; } else { P = [...Bo.slice().reverse().slice(0, -1), ...A]; Y = [...ybo.slice().reverse().slice(0, -1), ...ya]; }
  const i = ed.map.walls.indexOf(b); if (i >= 0) ed.map.walls.splice(i, 1); ed.world.remove(b);
  a.points = P; rebase(a, Y);
  return a;
}
