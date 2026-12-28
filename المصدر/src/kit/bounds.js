// حدود الخريطة: ما توزّعه اللعبة من عندها (لوحات الإجابات، والقطع المضيئة، والسيارات الواقفة) لا يكون خارجها أبداً.
// يرسمها صاحب الخريطة بأداة «حدود» (علامة من نوع bounds: مضلّعٌ مستقيم الأضلاع). والجدار الذي يحيط بمكان البداية حدٌّ وإن لم تُرسم حدود:
// ما وراءه لا يُبلغ. فإن لم يكن هذا ولا ذاك فحدود العالم
import { DEG, r2 } from './util.js';

/**
 * ما يحجز السيارة على الأرض: قطع مستقيمة [ax, az, bx, bz, أعلاها, أسفلها] — الجدران (لا الأنفاق ولا القصير) وأضلاع المباني.
 * frame(e): إطار العنصر في العالم (بارتفاعه الحقيقي على التلال)؛ وبدونه من ارتفاع الأرض صفر
 */
export function barriers(map, frame) {
  const S = [], tall = (e, y, h) => { const f = frame && frame(e); return f ? [f.y + f.h, f.y] : [y + h, y]; };
  for (const w of map.walls || []) { if (w.tunnel || !w.from || !w.to || !(w.height >= 0.8)) continue; S.push([w.from[0], w.from[1], w.to[0], w.to[1], ...tall(w, w.y || 0, w.height)]); }
  for (const b of map.buildings || []) {
    if (b.shape === 'ramp' || !b.size || !(b.size[1] >= 0.8)) continue;
    const x = b.pos[0], z = b.pos[b.pos.length - 1], a = (b.rot || 0) * DEG, c = Math.cos(a), s = Math.sin(a), hw = b.size[0] / 2, hd = b.size[2] / 2, y = tall(b, b.pos.length === 3 ? b.pos[1] : 0, b.size[1]);
    const P = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => [x + u * c + v * s, z - u * s + v * c]);
    for (let i = 0; i < 4; i++) S.push([...P[i], ...P[(i + 1) % 4], ...y]);
  }
  return S;
}

/** هل تقطع الخطَّ من (x0,z0) إلى (x1,z1) قطعةٌ من القطع؟ y0 و y1 ارتفاع طرفيه: ما مرّ كله فوق أعلاها أو تحت أسفلها لا يقطعه */
export function crosses(S, x0, z0, x1, z1, y0 = 0, y1 = y0) {
  const dx = x1 - x0, dz = z1 - z0, lo = Math.min(y0, y1), hi = Math.max(y0, y1) + 1.5;
  for (const s of S) {
    if (lo > s[4] || hi < s[5]) continue;
    const ex = s[2] - s[0], ez = s[3] - s[1], d = dx * ez - dz * ex; if (Math.abs(d) < 1e-9) continue;
    const ax = s[0] - x0, az = s[1] - z0, t = (ax * ez - az * ex) / d, u = (ax * dz - az * dx) / d;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
  }
  return false;
}

/** هل (x,z) داخل المضلّع، وعلى بُعد m على الأقل من أضلاعه؟ */
export function inPoly(P, x, z, m = 0) {
  let ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i], b = P[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins;
    if (m > 0) {
      const ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1))), qx = a[0] + ex * t - x, qz = a[1] + ez * t - z;
      if (qx * qx + qz * qz < m * m) return false;
    }
  }
  return ins;
}
/** مساحة المضلّع بالمتر المربع (موجبة أو سالبة بحسب اتجاهه) */
export function polyArea(P) { let s = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) s += P[j][0] * P[i][1] - P[i][0] * P[j][1]; return s / 2; }

const TOL = 1.2;        // ركنان بينهما أقل من عرض سيارة ملتقيان
const SMALL = 2500;     // أصغر من هذا (50×50 م) غرفةٌ في الخريطة لا حدودها
/**
 * الجدار الذي يحيط بالنقطة (x,z): مضلّعه [[x,z],...]، أو null إن لم يحط بها جدار مغلق.
 * تُقسم الجدران حيث تتقاطع، وتُحذف أطرافها السائبة، ثم يُسار مع كل وجه من الشكل: المطلوب أصغر وجهٍ فيه النقطة
 */
export function enclosure(map, x, z) {
  // (الجدار المرفوع عن الأرض يُمرّ تحته، والمبنى الذي يقف عليه اللاعب ليس جداراً حوله)
  const under = (b) => { const a = (b.rot || 0) * DEG, c = Math.cos(a), s = Math.sin(a), dx = x - b.pos[0], dz = z - b.pos[b.pos.length - 1]; return Math.abs(dx * c - dz * s) <= b.size[0] / 2 && Math.abs(dx * s + dz * c) <= b.size[2] / 2; };
  const S0 = barriers({ walls: map.walls, buildings: (map.buildings || []).filter((b) => b.size && !under(b)) }).filter((q) => q[5] <= 2); if (S0.length < 3 || S0.length > 1500) return null;
  const S = []; for (const [ax, az, bx, bz] of S0) { const l = Math.hypot(bx - ax, bz - az); if (l < 0.05) continue; const ux = (bx - ax) / l * TOL, uz = (bz - az) / l * TOL; S.push([ax - ux, az - uz, bx + ux, bz + uz, l + 2 * TOL]); }
  const cut = S.map(() => [0, 1]);
  for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
    const a = S[i], b = S[j], dx = a[2] - a[0], dz = a[3] - a[1], ex = b[2] - b[0], ez = b[3] - b[1], d = dx * ez - dz * ex, wx = b[0] - a[0], wz = b[1] - a[1];
    if (Math.abs(d) > 1e-6 * a[4] * b[4]) { const t = (wx * ez - wz * ex) / d, u = (wx * dz - wz * dx) / d; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) { cut[i].push(t); cut[j].push(u); } continue; }
    if (Math.abs(wx * dz - wz * dx) / a[4] > 0.3) continue;              // متوازيتان؛ وإن كانتا على خط واحد فلكلٍّ أطراف الأخرى التي عليها
    const on = (s, px, pz) => ((px - s[0]) * (s[2] - s[0]) + (pz - s[1]) * (s[3] - s[1])) / (s[4] * s[4]);
    for (const [px, pz] of [[b[0], b[1]], [b[2], b[3]]]) { const t = on(a, px, pz); if (t > 0 && t < 1) cut[i].push(t); }
    for (const [px, pz] of [[a[0], a[1]], [a[2], a[3]]]) { const t = on(b, px, pz); if (t > 0 && t < 1) cut[j].push(t); }
  }
  // الرؤوس (ما بينها أقل من ربع متر رأس واحد) والحواف
  const V = [], N = [], grid = new Map();
  const vid = (px, pz) => { const i = Math.round(px / 0.5), j = Math.round(pz / 0.5); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const k of grid.get((i + a) + ',' + (j + b)) || []) if (Math.hypot(V[k][0] - px, V[k][1] - pz) < 0.25) return k; const k = V.length, q = i + ',' + j; V.push([px, pz]); N.push(new Set()); if (!grid.has(q)) grid.set(q, []); grid.get(q).push(k); return k; };
  S.forEach((s, i) => { let p = -1; for (const t of cut[i].sort((a, b) => a - b)) { const k = vid(s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t); if (p >= 0 && p !== k) { N[p].add(k); N[k].add(p); } p = k; } });
  // الأطراف السائبة
  const loose = V.map((_, i) => i).filter((i) => N[i].size === 1);
  while (loose.length) { const i = loose.pop(); if (N[i].size !== 1) continue; const [k] = N[i]; N[i].clear(); N[k].delete(i); if (N[k].size === 1) loose.push(k); }
  // الوجوه: عند كل رأس تُؤخذ الحافة التي قبل حافة المجيء في ترتيب الزوايا، فيبقى الوجه إلى الجهة نفسها
  const ord = N.map((s, i) => [...s].sort((a, b) => Math.atan2(V[a][1] - V[i][1], V[a][0] - V[i][0]) - Math.atan2(V[b][1] - V[i][1], V[b][0] - V[i][0]))), done = new Set(); let best = null, ba = Infinity;
  for (let u0 = 0; u0 < V.length; u0++) for (const v0 of ord[u0]) {
    if (done.has(u0 * 1e6 + v0)) continue; const F = []; let u = u0, v = v0, n = 0;
    do { done.add(u * 1e6 + v); F.push(V[u]); const L = ord[v], w = L[(L.indexOf(u) - 1 + L.length) % L.length]; u = v; v = w; } while ((u !== u0 || v !== v0) && ++n < 20000);
    const A = polyArea(F); if (A >= SMALL && A < ba && inPoly(F, x, z)) { best = F; ba = A; }
  }
  return best && tidy(best);
}
/** بلا نقاط على ضلعٍ مستقيم ولا نقاط مكرّرة */
export function tidy(P) {
  let Q = P.map((p) => [r2(p[0]), r2(p[1])]);
  for (let ch = true; ch && Q.length > 3;) { ch = false; for (let i = 0; i < Q.length && Q.length > 3; i++) { const a = Q[(i - 1 + Q.length) % Q.length], b = Q[i], c = Q[(i + 1) % Q.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05 || Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / l < 0.12) { Q.splice(i, 1); ch = true; i--; } } }
  return Q;
}

/** هل يمرّ من فوق الجدار أو من تحته طريق (جسر أو نفق) إلى خارجه؟ فما وراءه من الخريطة إذن، وليس الجدار حدّاً لها */
function passed(map, P) {
  const E = P.map((p, i) => { const q = P[(i + 1) % P.length]; return [p[0], p[1], q[0], q[1], Infinity, -Infinity]; });
  for (const w of map.walls || []) { if (!w.tunnel) continue; const T = w.points || [[w.from[0], 0, w.from[1]], [w.to[0], 0, w.to[1]]]; for (let i = 1; i < T.length; i++) if (crosses(E, T[i - 1][0], T[i - 1][2], T[i][0], T[i][2])) return true; }
  const W = barriers(map);
  for (const r of map.roads || []) {
    const n = r.points.length; for (let i = 1; i < (r.closed ? n + 1 : n); i++) {
      const a = r.points[i - 1], b = r.points[i % n], dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz); if (l < 0.1 || Math.max(a[1], b[1]) < 0.8) continue;
      for (const e of E) {                                                // أين يقطع الطريقُ الجدارَ، وهل ارتفاعه هناك فوق أعلاه؟
        const ex = e[2] - e[0], ez = e[3] - e[1], d = dx * ez - dz * ex; if (Math.abs(d) < 1e-9) continue;
        const ax = e[0] - a[0], az = e[1] - a[2], t = (ax * ez - az * ex) / d, u = (ax * dz - az * dx) / d; if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const x = a[0] + dx * t, z = a[2] + dz * t, y = a[1] + (b[1] - a[1]) * t, k = 2 / l; if (!crosses(W, x - dx * k, z - dz * k, x + dx * k, z + dz * k, y)) return true;
      }
    }
  }
  return false;
}

/** مكان البداية: علامة «بداية اللاعب»، وإلا أول الطريق الأول خارج الأنفاق، وإلا وسط العالم: { x, z, h, y } (y: null = على السطح) */
export function mapStart(map, world) {
  const st = map.markers.find((m) => m.type === 'start' && m.pos);
  if (st) return { x: st.pos[0], z: st.pos[st.pos.length - 1], h: (st.dir || 0) * DEG, y: st.pos.length === 3 ? st.pos[1] : null };
  if (map.roads.length && map.roads[0].points.length > 1) {
    const sh = world.shapeOf(map.roads[0]);
    if (sh && sh.total > 1) {
      let p = sh.pointAt(0);
      for (let s = 0; s <= sh.total; s += 2) { const q = sh.pointAt(s); if (!world.tunnelAt(q.x, q.z, q.y + sh.lift + 0.3)) { p = q; break; } }
      return { x: p.x, z: p.z, h: Math.atan2(p.tx, p.tz), y: p.y + sh.lift };
    }
    const [a, b] = map.roads[0].points; return { x: a[0], z: a[2], h: Math.atan2(b[0] - a[0], b[2] - a[2]), y: null };
  }
  return { x: 0, z: 0, h: 0, y: null };
}

/** حدود الخريطة التي رسمها صاحبها (علامة bounds)، أو null */
export const boundsMark = (map) => (map.markers || []).find((m) => m.type === 'bounds' && m.points && m.points.length >= 3) || null;
/** الجدار المحيط بمكان البداية (x,z) إن كان حدّاً للخريطة لا يُعبر، أو null */
export function wallBounds(map, x, z) { const e = enclosure(map, x, z); return e && !passed(map, e) ? e : null; }
/**
 * حدود الخريطة كما تعمل بها اللعبة، و(x,z) مكان البداية: { from: 'mark' | 'wall' | 'world', polys: [المضلّع، ...] } — داخل الخريطة ما كان داخلها كلها:
 * المرسومة، ومعها الجدار المحيط (إن رُسمت أوسع منه فما وراءه ليس منها)
 */
export function mapBounds(map, x, z) {
  const m = boundsMark(map), mark = m && m.points.map((p) => [p[0], p[2]]), wall = wallBounds(map, x, z);
  if (mark) return { from: 'mark', polys: wall && inPoly(mark, x, z) ? [mark, wall] : [mark] };
  if (wall) return { from: 'wall', polys: [wall] };
  const [sx, sz] = map.world.size, a = sx / 2, b = sz / 2; return { from: 'world', polys: [[[-a, -b], [a, -b], [a, b], [-a, b]]] };
}
/** أقرب نقطة إلى (x,z) داخل الحدود على بُعد m من أضلاعها: هي نفسها إن كانت داخلها، أو null إن لم توجد */
export function nearestIn(polys, x, z, m = 0) {
  const ok = (px, pz) => polys.every((P) => inPoly(P, px, pz, m * 0.98)); if (ok(x, z)) return [x, z];
  let best = null, bd = Infinity;
  for (const P of polys) { const s = polyArea(P) > 0 ? 1 : -1;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez); if (l < 0.1) continue;
      const k = Math.min(0.5, m / l), t = Math.max(k, Math.min(1 - k, ((x - a[0]) * ex + (z - a[1]) * ez) / (l * l))), px = a[0] + ex * t - ez / l * s * m, pz = a[1] + ez * t + ex / l * s * m, d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < bd && ok(px, pz)) { bd = d; best = [px, pz]; }
    } }
  return best;
}
