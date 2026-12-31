import { pathY, pathAt, ringPoint, keepRanges, SKIRT } from './tunnel.js';
// الاصطدام والأرضية: يُبنى من الخريطة مرة واحدة ثم تسأله اللعبة كل إطار
import { Grid, clamp, DEG, hyp, hyp3 } from './util.js';
import { getPrefab, prefabInfo } from './prefabs.js';
import { isBody } from './materials-obj.js';
import { getModel, modelSurface } from './models.js';
import { wallFrame } from './solids.js';
import { DECK_H, DECK_T, RAIL_H, RAIL_T } from './road.js';
import { TUNNEL } from './format.js';
/** عمق ردم الطريق الواطئ تحت الأرض (م): ما تحته أرضٌ تحملها التضاريس، أو جوف نفق */
const FILL_DEEP = 2;

const RAIL_MIN = 1.0;

/** يقصّ مضلّعاً (رؤوسه في P: x,y,z) بدالة خطّية f: يبقي ما كانت f فيه ≥ 0، في out، ويعيد عدد الرؤوس */
function clipF(P, n, f, out) {
  let m = 0, fa = f(P[0], P[1], P[2]);
  for (let k = 0; k < n; k++) {
    const u = (k + 1) % n, fb = f(P[u * 3], P[u * 3 + 1], P[u * 3 + 2]);
    if (fa >= 0) { out[m * 3] = P[k * 3]; out[m * 3 + 1] = P[k * 3 + 1]; out[m * 3 + 2] = P[k * 3 + 2]; m++; }
    if ((fa >= 0) !== (fb >= 0)) { const r = fa / (fa - fb); for (let d = 0; d < 3; d++) out[m * 3 + d] = P[k * 3 + d] + (P[u * 3 + d] - P[k * 3 + d]) * r; m++; }
    fa = fb;
  }
  return m;
}

/**
 * قطعة جدار نفق: مضلّع رباعي (X, Z بالترتيب Ia, Ib, Ob, Oa) بأضلاعه واتجاهاتها وعموديّاتها الخارجة. r0/r1: طرفاها a/b وجهان حقيقيان
 * (حافّة فتحة أو فوهة) لا وصلة مع جارة. يعيد null إن كان ملتوياً (غير محدّب) — ركنٌ داخليّ انطوى في منعطف أضيق من عرض النفق
 */
function tunnelQuad(ref, T, sa, sb, yLo, X, Z, r0, r1) {
  let sgn = 0;
  for (let k = 0; k < 4; k++) {
    const a = k, b = (k + 1) & 3, c = (k + 2) & 3, cr = (X[b] - X[a]) * (Z[c] - Z[b]) - (Z[b] - Z[a]) * (X[c] - X[b]);
    if (Math.abs(cr) < 1e-9) continue; const sg = cr > 0 ? 1 : -1; if (!sgn) sgn = sg; else if (sg !== sgn) return null;
  }
  if (!sgn) return null;
  const gx = (X[0] + X[1] + X[2] + X[3]) / 4, gz = (Z[0] + Z[1] + Z[2] + Z[3]) / 4, E = [], N = [], L = [];
  for (let e = 0; e < 4; e++) {
    const b = (e + 1) & 3; let ex = X[b] - X[e], ez = Z[b] - Z[e]; const l = hyp(ex, ez);
    if (l < 1e-6 && (e === 0 || e === 2)) return null;
    ex /= l || 1; ez /= l || 1; let nx = ez, nz = -ex; if ((gx - X[e]) * nx + (gz - Z[e]) * nz > 0) { nx = -nx; nz = -nz; }
    E.push(ex, ez); N.push(nx, nz); L.push(l);
  }
  return { t: 'tq', ref, tun: true, T, sa, sb, yLo, X, Z, E, N, L, r0, r1, pv: null, nx: null };
}

// ما تصدمه الدائرة من جانب طريق أو حاجزه: كائنان ثابتان (لا يُحجز واحد لكل صدمة)
const RAIL_HIT = Object.freeze({ rail: true }), ROAD_HIT = Object.freeze({ road: true });
/** أهذه القطعة (جدار نفق، أو إطار فوهته) من نفقٍ السيارةُ فوقه؟ A: حالتها (world.follow) — وبموضعها على طوله: نفقٌ يلتفّ فوق نفسه له جدرانٌ لا تزال تصدّها */
function isOver(A, it) { const id = it.ref._id, r = 2 * it.T.D.ho + 6; for (let i = 0; i < A.n; i++) if (A.id[i] === id && A.s[i] > it.sa - r && A.s[i] < it.sb + r) return true; return false; }
/** أقوى صدمة حتى الآن: كائن واحد للنداء كله يُحدَّث إن جاء أقوى منه */
function strike(hit, nx, nz, depth, item) {
  if (!hit) return { nx, nz, depth, item };
  if (depth > hit.depth) { hit.nx = nx; hit.nz = nz; hit.depth = depth; hit.item = item; }
  return hit;
}

export class Physics {
  constructor(world) { this.world = world; this._stamp = 1; this.rebuild(); }

  rebuild() {
    const w = this.world, map = w.map, items = this.items = [], grid = this.grid = new Grid(16);
    const addBox = (cx, cz, hw, hd, rot, y0, y1, extra) => {
      const s = Math.sin(rot), c = Math.cos(rot), ex = Math.abs(hw * c) + Math.abs(hd * s), ez = Math.abs(hw * s) + Math.abs(hd * c);
      const it = { t: 'box', cx, cz, hw, hd, s, c, y0, y1, top: 'flat', ...extra };
      items.push(it); grid.insert(it, cx - ex, cz - ez, cx + ex, cz + ez); return it;
    };
    // المجسّم المستورد: سطحه الحقيقي (لا صندوقه) — يُسار فوقه ويُصعد منحدره، ولا تصدّ إلا حوافّه المرتفعة وأرجله
    const addSurf = (o, ob, H) => {
      const rot = ob.rotation.y, s = Math.sin(rot), c = Math.cos(rot), sx = ob.scale.x, sy = ob.scale.y, sz = ob.scale.z, px = ob.position.x, py = ob.position.y, pz = ob.position.z;
      const it = { t: 'surf', cx: px, cz: pz, s, c, sx, sy, sz, py, H, y0: py + H.ymin * sy, y1: py + H.ymax * sy, top: 'surf', ref: o };
      let X0 = Infinity, Z0 = Infinity, X1 = -Infinity, Z1 = -Infinity;
      for (const lx of [H.x0, H.x1]) for (const lz of [H.z0, H.z1]) {
        const LX = lx * sx, LZ = lz * sz, wx = px + LX * c + LZ * s, wz = pz - LX * s + LZ * c;
        X0 = Math.min(X0, wx); X1 = Math.max(X1, wx); Z0 = Math.min(Z0, wz); Z1 = Math.max(Z1, wz);
      }
      items.push(it); grid.insert(it, X0, Z0, X1, Z1); return it;
    };
    const addCircle = (cx, cz, r, y0, y1, extra) => { const it = { t: 'circle', cx, cz, r, y0, y1, top: 'flat', ...extra }; items.push(it); grid.insert(it, cx - r, cz - r, cx + r, cz + r); return it; };
    for (const b of map.buildings) {
      const y0 = b.pos.length === 3 ? b.pos[1] : w.footY('buildings', b), x = b.pos[0], z = b.pos[b.pos.length - 1], [bw, bh, bd] = b.size;
      if (b.shape === 'cylinder' && Math.abs(bw - bd) < 0.15 * Math.max(bw, bd)) addCircle(x, z, (bw + bd) / 4, y0, y0 + bh, { ref: b });
      else addBox(x, z, bw / 2, bd / 2, (b.rot || 0) * DEG, y0, y0 + bh, { ref: b, top: b.shape === 'ramp' ? 'wedge' : 'flat' });
    }
    for (const wl of map.walls) {
      const f = wallFrame(wl), y0 = (wl.y || 0) + w.footY('walls', wl);
      const pv = w.viewOf(wl), prof = !wl.tunnel && pv && pv.prof;
      if (prof) {                                                         // جدار يتبع أرضاً مائلة: قطعٌ قصيرة، كلٌّ بارتفاع أرضها
        const n = prof.n, step = Math.max(1, Math.round(n / Math.max(1, Math.ceil(f.len / 6)))), ux = (wl.to[0] - wl.from[0]) / f.len, uz = (wl.to[1] - wl.from[1]) / f.len, yb = prof.y0 + (wl.y || 0);
        for (let i = 0; i < n; i += step) {
          const j = Math.min(n, i + step); let lo = Infinity, hi = -Infinity; for (let k = i; k <= j; k++) { lo = Math.min(lo, prof.rel[k]); hi = Math.max(hi, prof.rel[k]); }
          const m = (i + j) / 2 / n * f.len, hl = (j - i) / n * f.len / 2;
          addBox(wl.from[0] + ux * m, wl.from[1] + uz * m, hl, wl.thick / 2, f.ang, yb + lo, yb + hi + wl.height, { ref: wl });
        }
        continue;
      }
      if (!wl.tunnel) { addBox(f.cx, f.cz, f.len / 2, wl.thick / 2, f.ang, y0, y0 + wl.height, { ref: wl }); continue; }
    }
    // الأنفاق: يُصدَم بها بما يُرسم منها فقط — جداراها مضلّعاتٍ بالرؤوس نفسها، وإطار الفوهة، وطرف بلاطة الأرضيّة عند الفوهة (حيث ترتفع عن الأرض).
    // أمّا الأرضيّة والسقف والظهر فسطوحٌ ناعمة من المسار نفسه (world.groundY و ceilY): لا صناديق مدرّجة تصير عتبةً في الهواء على الطلعة أو في الملتقى
    for (const T of w.tunList || []) {
      const wl = T.e, p = T.p, { ho, H } = T.D, G = T.G || {};
      // الجداران: «ما يُرسم هو ما يُصدَم» — كل قطعة جدار مضلّعٌ رباعيٌّ بالرؤوس نفسها التي يُرسم بها (ringPoint بين رأسَي القطعة، وفتحات الملتقى نفسها G،
      // والعتبة فوق فتحة نفقٍ أوطأ)، وعلوّها يتبع الأرضيّة الناعمة عند موضع السيارة. فلا جدارَ في الهواء حيث لا جدار مرسوماً — عند منعطفٍ أو ملتقى
      // أو طلعة، من داخل النفق ومن خارجه — ولا جدارَ مرسوماً يُعبَر. وما كان قبلها: صناديق مدرّجة خارج الجوف، وبُعدٌ عن محور نفقٍ واحد داخله
      const { hi: hI, Hi: HI } = T.D;
      for (const [sg, gaps] of [[1, G.L || []], [-1, G.R || []]]) {
        // قطع الجدار كما تُرسم: بين الفتحات (مدى الوجه الداخليّ ومدى الخارجيّ لكلٍّ — حافّتها مائلة على جدار النفق الداخل)، وما فوق فتحة نفقٍ أوطأ،
        // وما تحت فوهةٍ في وسط الجدار (عتبةٌ يُصطدم بها: لا يُصعد إلى فوهةٍ عالية من جوف النفق)
        const gi = (g) => [g[4] !== undefined ? g[4] : g[0], g[5] !== undefined ? g[5] : g[1]], go = (g) => [g[6] !== undefined ? g[6] : g[0], g[7] !== undefined ? g[7] : g[1]];
        const KI = keepRanges(p.total, gaps.map(gi)), KO = keepRanges(p.total, gaps.map(go)), runs = [];
        for (let k = 0; k < KI.length && k < KO.length; k++) runs.push([KI[k], KO[k], 0, Infinity]);
        for (const g of gaps) {
          const I = gi(g).map((v) => clamp(v, 0, p.total)), O = go(g).map((v) => clamp(v, 0, p.total));
          if (g[2] !== undefined && g[2] < HI - 0.15) runs.push([I, O, g[2], Infinity]);   // عتبة فوق فتحة نفقٍ أوطأ
          if (g[3] > 0.01) runs.push([I, O, 0, g[3]]);                                     // عتبة تحت فوهةٍ عالية
        }
        for (const [RI, RO, yLo, yHi] of runs) {
          const a = Math.min(RI[0], RO[0]), b = Math.max(RI[1], RO[1]);
          if (b - a < 1e-4) continue;
          const A = pathAt(p, a), Z = pathAt(p, b); let prev = null;
          for (let i = A.i; i <= Z.i; i++) {
            const S0 = Math.max(a, p.S[i]), S1 = Math.min(b, p.S[i + 1]); if (S1 - S0 < 1e-5) continue;
            const P = (s, o) => { const tt = clamp((s - p.S[i]) / Math.max(1e-6, p.S[i + 1] - p.S[i]), 0, 1), u = ringPoint(p, i, o, 0), v = ringPoint(p, i + 1, o, 0); return [u[0] + (v[0] - u[0]) * tt, u[2] + (v[2] - u[2]) * tt]; };
            let ia = clamp(RI[0], S0, S1), ib = clamp(RI[1], S0, S1), oa = clamp(RO[0], S0, S1), ob = clamp(RO[1], S0, S1);
            if (ib - ia < 0.01) { const m = Math.min(S1 - 0.01, Math.max(S0, ia)); ia = m; ib = m + 0.01; }
            if (ob - oa < 0.01) { const m = Math.min(S1 - 0.01, Math.max(S0, oa)); oa = m; ob = m + 0.01; }
            const Ia = P(ia, sg * hI), Ib = P(ib, sg * hI), Ob = P(ob, sg * ho), Oa = P(oa, sg * ho);
            const it = tunnelQuad(wl, T, S0, S1, yLo, [Ia[0], Ib[0], Ob[0], Oa[0]], [Ia[1], Ib[1], Ob[1], Oa[1]], S0 === a, S1 === b);
            if (!it) { prev = null; continue; }                 // ركنٌ ملتوٍ (نفقٌ أعرض من قطر منعطفه): لا يُرسم سليماً ولا يُصدم به
            it.yHi = yHi;
            if (prev && !prev.r1) { prev.nx = it; it.pv = prev; }
            prev = it; items.push(it); grid.insert(it, Math.min(...it.X), Math.min(...it.Z), Math.max(...it.X), Math.max(...it.Z));
          }
        }
      }
      // إطار الفوهة (قائمتاه وعتبته العليا) كما يُرسم: صناديق بمقاساته — إلا فوهةً التحمت بنفق آخر
      const PD = 0.9, PO = 0.55, lip = 0.12, joined = G.joined || [false, false];
      for (const end of [0, 1]) {
        if (joined[end]) continue;
        const sgm = p.seg[end ? p.seg.length - 1 : 0], vi = end ? p.n - 1 : 0, dir = end ? -1 : 1, yb = T.y0 + p.Y[vi];
        const cx = p.X[vi] + sgm.ux * dir * (PD / 2 - 0.15), cz = p.Z[vi] + sgm.uz * dir * (PD / 2 - 0.15), nx = sgm.uz, nz = -sgm.ux;
        for (const sz of [1, -1]) { const o = sz * (hI - lip + ho + PO) / 2; addBox(cx + nx * o, cz + nz * o, PD / 2, (ho + PO - (hI - lip)) / 2, sgm.ang, yb - SKIRT, yb + HI - lip, { ref: wl, tun: true, portal: true, T, sa: p.S[vi], sb: p.S[vi] }); }
        addBox(cx, cz, PD / 2, ho + PO, sgm.ang, yb + HI - lip, yb + H, { ref: wl, tun: true, roof: true, portal: true, T, sa: p.S[vi], sb: p.S[vi] });   // (إفريزها فوق الظهر لا يعثر به من يسير على ظهر النفق)
        // وجه بلاطة الأرضيّة عند الفوهة (رقيقٌ خارجها، كما يُرسم): يصدّ من يأتي من خارج النفق وأرضيّته أعلى منه بأكثر من درجة؛ ومن في جوف النفق لا يصدّه (skipTun)
        addBox(p.X[vi] - sgm.ux * dir * 0.15, p.Z[vi] - sgm.uz * dir * 0.15, 0.15, hI - lip, sgm.ang, yb - SKIRT, yb + TUNNEL.floor, { ref: wl, tun: true, T, sa: p.S[vi], sb: p.S[vi] });
      }
    }
    for (const o of map.objects) {
      if (isBody(o)) continue;                                      // يتزحزح مع قوة الاصطدام (وأجسام المكتبة الخفيفة): جسم حيّ يُحسب في Bodies، لا عائق ثابت
      const v = w.views.get(o._id); if (!v || !v.obj) continue;
      const ob = v.obj, rot = ob.rotation.y, sx = ob.scale.x, sy = ob.scale.y, sz = ob.scale.z, px = ob.position.x, py = ob.position.y, pz = ob.position.z;
      const s = Math.sin(rot), c = Math.cos(rot);
      const boxAt = (b, extra) => { const lx = (b.min.x + b.max.x) / 2 * sx, lz = (b.min.z + b.max.z) / 2 * sz; return addBox(px + lx * c + lz * s, pz - lx * s + lz * c, (b.max.x - b.min.x) / 2 * sx, (b.max.z - b.min.z) / 2 * sz, rot, py + b.min.y * sy, py + b.max.y * sy, extra); };
      if (o.type.startsWith('model:')) { const nm = o.type.slice(6), m = getModel(nm), H = m && !ob.userData.missing ? modelSurface(nm) : null; if (H) addSurf(o, ob, H); else boxAt(m ? m.box : ob.userData.box, { ref: o }); continue; }
      const def = getPrefab(o.type), info = prefabInfo(o.type); if (!def || !info) continue;
      const hit = def.hit || 'solid'; if (hit === 'none') continue;
      const extra = { ref: o, push: hit === 'push', top: def.surface === 'wedge' ? 'wedge' : 'flat', floor: !!def.surface };
      if (info.solids.length) for (const b of info.solids) boxAt(b, extra);
      else if (def.hitRadius) addCircle(px, pz, def.hitRadius * Math.max(sx, sz), py, py + info.box.max.y * sy, extra);
      else boxAt(info.box, extra);
    }
    for (const r of w.R || map.roads) {                                   // أعمدة الجسر وعوارضها: تحت سطح الطريق نفسه (تصدّ من يمرّ تحته لا من يسير فوقه)
      const sh = w.shapeOf(r); if (!sh) continue;
      // (جوف النفق فراغ: لا يقوم فيه عمود ولا عارضة — كما يُقصّ رسمها هناك)
      for (const p of sh.pillars) if (!w.tunnelAt(p.x, p.z, p.y0 + 0.3) && !w.tunnelAt(p.x, p.z, (p.y0 + p.y1) / 2)) addCircle(p.x, p.z, p.r, p.y0, p.y1, { under: sh });
      for (const c of sh.caps || []) if (!w.tunnelAt(c.cx, c.cz, (c.y0 + c.y1) / 2)) addBox(c.cx, c.cz, c.hw, c.hd, c.rot, c.y0, c.y1, { under: sh });
    }
    if (w.env.hasBorder) {
      const [sx, sz] = map.world.size, hx = sx / 2, hz = sz / 2, T = 3;
      addBox(0, hz + T, hx + 2 * T, T, 0, -5, 60, { border: true }); addBox(0, -hz - T, hx + 2 * T, T, 0, -5, 60, { border: true });
      addBox(hx + T, 0, T, hz + 2 * T, 0, -5, 60, { border: true }); addBox(-hx - T, 0, T, hz + 2 * T, 0, -5, 60, { border: true });
    }
    this.shapes = (w.R || map.roads).map((r) => w.shapeOf(r)).filter((sh) => sh && !sh.merged);   // المدمج بالمساحة ليس حافةً ولا ردماً: لا يُصطدم به
  }

  /** ارتفاع سطح المجسّم المستورد عند (x,z) في العالم، أو null خارجه (تداخل خطّي بين عقد الشبكة الموجودة) */
  /** أعلى سطح من المجسّم عند (x,z) لا يتجاوز yMax (من مثلّثاته الحقيقية)، أو null. this._surfTri: المثلّث الذي وُجد */
  _surfTop(it, x, z, yMax = Infinity) {
    const H = it.H, dx = x - it.cx, dz = z - it.cz, lx = (dx * it.c - dz * it.s) / it.sx, lz = (dx * it.s + dz * it.c) / it.sz;
    this._surfTri = -1;
    const i = Math.floor((lx - H.x0) / H.bs), j = Math.floor((lz - H.z0) / H.bs);
    if (i < 0 || j < 0 || i >= H.bnx || j >= H.bnz) return null;
    const k = j * H.bnx + i, F = H.F, L = H.list, yM = yMax === Infinity ? Infinity : (yMax - it.py) / it.sy + 1e-5;
    let best = -Infinity, bt = -1;
    for (let q = H.start[k], e = H.start[k + 1]; q < e; q++) {
      const t = L[q], o = t * 9, A1 = F[o]; if (A1 !== A1) continue;          // مثلّث قائم: لا أرض فيه
      const ex = lx - F[o + 4], ez = lz - F[o + 5], l1 = A1 * ex + F[o + 1] * ez, l2 = F[o + 2] * ex + F[o + 3] * ez, l3 = 1 - l1 - l2;
      if (l1 < -1e-5 || l2 < -1e-5 || l3 < -1e-5) continue;
      const y = l1 * F[o + 6] + l2 * F[o + 7] + l3 * F[o + 8];
      if (y <= yM && y > best) { best = y; bt = t; }
    }
    this._surfTri = bt;
    return bt < 0 ? null : it.py + best * it.sy;
  }
  /** عمودي المثلّث t في العالم (بدوران المجسّم ومقياسه) */
  _wn(it, t, out) {
    const N = it.H.N, nx = N[t * 3] / it.sx, ny = N[t * 3 + 1] / it.sy, nz = N[t * 3 + 2] / it.sz;
    const wx = nx * it.c + nz * it.s, wz = -nx * it.s + nz * it.c, l = hyp3(wx, ny, wz) || 1;
    out[0] = wx / l; out[1] = ny / l; out[2] = wz / l; return out;
  }
  /**
   * صدّ المجسّم: ما يرتفع من مثلّثاته داخل دائرة الجسم فوق «مستوى ما يقف عليه» بأكثر من درجته، ودون رأسه.
   * مستوى ما يقف عليه: سطح المجسّم تحته ممدوداً بميله (أو الأرض المستوية إن لم يكن عليه)، فلا يصدّه ما هو مدفون تحت السطح
   * (وجوه داخلية)، ولا المنحنى الذي يشتدّ بالتدريج (يصعده)، ويصدّه الجدار والعمود والحافّة المرتفعة
   */
  _surfPush(it, a) {
    const H = it.H, sx = it.sx, sy = it.sy, sz = it.sz, c = it.c, s = it.s, py = it.py, V = H.V, Y = H.Y, w = this._w3 || (this._w3 = [0, 0, 0]);
    const fl = this._surfTop(it, a.x, a.z, a.y + a.step + 0.1), ft = this._surfTri;
    const base = fl != null ? Math.max(a.y, fl) : a.y;
    let gx = 0, gz = 0;                                                   // ميل ما يقف عليه: y = base + gx·Δx + gz·Δz
    if (fl != null && ft >= 0) {
      this._wn(it, ft, w); const f = w[1] < 0 ? -1 : 1, ny = w[1] * f;
      if (ny > 0.05) { gx = clamp(-w[0] * f / ny, -4, 4); gz = clamp(-w[2] * f / ny, -4, 4); }
    }
    const G = hyp(gx, gz) * a.r, lo = base - G + a.step, hi = base + G + a.h;
    const dx = a.x - it.cx, dz = a.z - it.cz, lx = (dx * c - dz * s) / sx, lz = (dx * s + dz * c) / sz, rl = a.r / Math.min(sx, sz);
    const i0 = Math.max(0, Math.floor((lx - rl - H.x0) / H.bs)), i1 = Math.min(H.bnx - 1, Math.floor((lx + rl - H.x0) / H.bs));
    const j0 = Math.max(0, Math.floor((lz - rl - H.z0) / H.bs)), j1 = Math.min(H.bnz - 1, Math.floor((lz + rl - H.z0) / H.bs));
    if (i0 > i1 || j0 > j1) return null;
    if (++H.stamp > 4e9) { H.stamp = 1; H.mark.fill(0); }
    const st = H.stamp, P = this._cp || (this._cp = new Float64Array(30)), Q = this._cq || (this._cq = new Float64Array(30));
    const fUp = (X, Yv, Z) => Yv - (base + gx * (X - a.x) + gz * (Z - a.z)) - a.step;     // ارتفاعها فوق المستوى بعد الدرجة
    const fHd = (X, Yv, Z) => base + gx * (X - a.x) + gz * (Z - a.z) + a.h - Yv;          // ودون الرأس
    let best = null;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * H.bnx + i;
      for (let q = H.start[k], e = H.start[k + 1]; q < e; q++) {
        const t = H.list[q]; if (H.mark[t] === st) continue; H.mark[t] = st;
        if (py + Y[t * 2 + 1] * sy <= lo || py + Y[t * 2] * sy >= hi) continue;          // كلّه تحت الدرجة أو فوق الرأس
        this._wn(it, t, w); if (Math.abs(w[1]) > 0.5) continue;                          // الصادّ وجهٌ قائم (60° فأكثر): جدار، عمود، حافّة. والمائل أرضٌ تُصعد
        let up = false, dn = false;
        for (let v = 0; v < 3; v++) {
          const o = t * 9 + v * 3, X = V[o] * sx, Z = V[o + 2] * sz, wx = it.cx + X * c + Z * s, wy = py + V[o + 1] * sy, wz = it.cz - X * s + Z * c;
          P[v * 3] = wx; P[v * 3 + 1] = wy; P[v * 3 + 2] = wz;
          if (fUp(wx, wy, wz) > 0) up = true; if (fHd(wx, wy, wz) > 0) dn = true;
        }
        if (!up || !dn) continue;
        let m = clipF(P, 3, fUp, Q); if (m < 1) continue;
        m = clipF(Q, m, fHd, P); if (m < 1) continue;
        // أقرب نقطة من الجزء البارز (مسقطاً على الأرض) إلى مركز الدائرة
        let bd = Infinity, qx = 0, qz = 0, inside = m >= 3, sg = 0, area = 0;
        for (let v = 0; v < m; v++) {
          const ax = P[v * 3], az = P[v * 3 + 2], u = (v + 1) % m, bx = P[u * 3], bz = P[u * 3 + 2], ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez;
          const tt = L2 > 1e-12 ? clamp(((a.x - ax) * ex + (a.z - az) * ez) / L2, 0, 1) : 0, cx2 = ax + ex * tt, cz2 = az + ez * tt, d2 = (a.x - cx2) ** 2 + (a.z - cz2) ** 2;
          if (d2 < bd) { bd = d2; qx = cx2; qz = cz2; }
          area += ax * bz - bx * az;
          const cr = ex * (a.z - az) - ez * (a.x - ax); if (Math.abs(cr) > 1e-9) { if (sg === 0) sg = Math.sign(cr); else if (Math.sign(cr) !== sg) inside = false; }
        }
        if (sg === 0 || Math.abs(area) < 1e-6) inside = false;                          // مسقط بلا مساحة (جدار قائم تماماً): المسافة إليه وحدها
        const d = Math.sqrt(bd); if (!inside && d >= a.r) continue;
        let nx, nz, pen;
        if (inside) { pen = Math.min(a.r + d, a.r + 0.6); if (d > 1e-6) { nx = (qx - a.x) / d; nz = (qz - a.z) / d; } else { const h = hyp(w[0], w[2]) || 1; nx = w[0] / h; nz = w[2] / h; } }
        else { pen = a.r - d; if (d > 1e-6) { nx = (a.x - qx) / d; nz = (a.z - qz) / d; } else { const h = hyp(w[0], w[2]) || 1; nx = w[0] / h; nz = w[2] / h; } }
        if (!best || pen > best.push) best = { nx, nz, push: pen };
        if (this.dbg) this.dbg.push({ t, pen: +pen.toFixed(3), base: +base.toFixed(2), g: [+gx.toFixed(2), +gz.toFixed(2)], at: [+a.x.toFixed(2), +a.z.toFixed(2), +a.y.toFixed(2)] });
      }
    }
    return best;
  }
  _top(it, x, z) {
    if (it.t === 'surf') { const t = this._surfTop(it, x, z); return t == null ? -Infinity : t; }
    if (it.top !== 'wedge') return it.y1;
    const dx = x - it.cx, dz = z - it.cz, lz = dx * it.s + dz * it.c; // المحور المحلي z
    return it.y0 + clamp((lz + it.hd) / (2 * it.hd), 0, 1) * (it.y1 - it.y0);
  }
  _inside(it, x, z) {
    if (it.t === 'surf') return this._surfTop(it, x, z) != null;
    const dx = x - it.cx, dz = z - it.cz;
    if (it.t === 'circle') return dx * dx + dz * dz <= it.r * it.r;
    const lx = dx * it.c - dz * it.s, lz = dx * it.s + dz * it.c;
    return Math.abs(lx) <= it.hw && Math.abs(lz) <= it.hd;
  }

  /** أعلى سطح يمكن الوقوف عليه عند (x,z) دون تجاوز yMax: أرض، طريق، سطح مبنى أو منحدر. car: للسيارة (الأجسام الخفيفة ليست أرضاً لها) */
  floorY(x, z, yMax = Infinity, car = false, yBase) {
    let best = this.world.groundY(x, z, yMax, yBase);
    const cell = this.grid.at(x, z);
    if (cell) for (let i = 0; i < cell.length; i++) {
      const it = cell[i]; if (it.gone || it.border || it.under || (car && it.push)) continue;   // أعمدة الجسر وعوارضها تحت سطحه: ليست أرضاً يُوقف عليها
      if (it.tun) continue;                                            // أرضيّة النفق وسطحه من مساره نفسه (world.groundY) لا من صناديقه: سطحٌ واحد ناعم، لا عتبة عند منعطفٍ صاعد
      if (it.t === 'surf') { const t = this._surfTop(it, x, z, yMax); if (t != null && t > best) best = t; continue; }
      if (!this._inside(it, x, z)) continue;
      const top = this._top(it, x, z); if (top <= yMax && top > best) best = top;
    }
    return best;
  }

  /**
   * يدفع الجسم خارج العوائق. a = { x, z, y (القدمان), r, h (الطول), step (أعلى درجة يصعدها), car, on (شكل الطريق الذي يسير عليه الجسم الآن، اختياري) }
   * يعيد أقوى صدمة: { nx, nz, depth, item } أو null. onPush(item) يُنادى عند صدم جسم خفيف بسيارة.
   */
  collide(a, onPush) {
    // تُنادى مراتٍ في كل صورة: لا تحجز من الذاكرة شيئاً إلا كائن الصدمة نفسه إن وقعت (لا دوالّ مؤقتة، ولا كائن لكل قطعة مرشّحة)
    let hit = null;
    const G = this.grid, gc = G.cell, gm = G.m;
    // خصائص الجسم في متغيّرات (انظر _roads): يُكتب الموضع في الكائن عند كل دفعة، فمن يقرؤه منه (_tqPush و_surfPush و_roads) يجده محدَّثاً
    let ax = a.x, az = a.z; const ay = a.y, ar = a.r, ah = a.h, astep = a.step, acar = a.car, askip = a.skipTun, aov = a.ov && a.ov.n > 0 ? a.ov : null;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false, tops = null;
      const gi0 = Math.floor((ax - ar) / gc), gi1 = Math.floor((ax + ar) / gc), gj0 = Math.floor((az - ar) / gc), gj1 = Math.floor((az + ar) / gc);
      for (let gi = gi0; gi <= gi1; gi++) for (let gj = gj0; gj <= gj1; gj++) {
        const gcell = gm.get(G._k(gi, gj)); if (!gcell) continue;
        items: for (let gq = 0; gq < gcell.length; gq++) {
        const it = gcell[gq];
        if (it.gone || it._p === this._stamp) continue; it._p = this._stamp;
        if (aov !== null && it.tun && isOver(aov, it)) continue items;           // من كان فوق النفق فجدرانه وإطار فوهته كلها تحته: ظهرُه أرضٌ له لا جدار (world.follow)
        if (it.t === 'tq') { const r = this._tqPush(it, a); if (r) { ax += r.nx * r.push; az += r.nz * r.push; a.x = ax; a.z = az; moved = true; hit = strike(hit, r.nx, r.nz, r.push, it); } continue items; }
        if (it.tun && it.ref && !it.portal) {
          // أرضيّة النفق وسقفه (بلاطتان مدرّجتان على المنحدر) لا تصدّان من في جوفه — وفي الملتقى قد يكون في جوف نفقين معاً
          const sk = askip; if (sk && (typeof sk === 'string' ? it.ref._id === sk : sk.has(it.ref._id))) continue items;   // في جوف هذا النفق: حدُّه مسارُه نفسه (tunnelPush) لا صناديقه — فلا ركنٌ ولا منحدرٌ يصنع جداراً في الهواء
          // ومن يقف على ظهر النفق: سطحُه الناعم (من مساره) أرضُه، وصناديقه — وهي مدرّجةٌ على المنحدر، يعلو كلٌّ منها عن السطح عند طرفه الأدنى — لا تصدّه
          if (!tops) tops = this.world.tunnelTops(ax, az, this._tops || (this._tops = []));
          for (let k = 0; k < tops.length; k++) if (tops[k].id === it.ref._id && ay >= tops[k].top - astep - 0.1) continue items;
        }
        if (ay + ah <= it.y0 || ay >= it.y1) continue items;
        if (it.roof && ay < it.y0) continue items;                             // من تحت سقف النفق لا يدفعه السقف جانباً (يحدّه ceilY من فوق)
        // من يقف على سطح الجسر لا تصدمه أعمدته ولا عوارضها التي تحته: على المنحدر الحادّ تعلو العارضةُ (صندوقها أفقي) سطحَ الطريق من جهتها المنخفضة،
        // وكان الشرط «ارتفاعه فوق 1 م» يُسقط الاستثناء عن الجسر القائم في وادٍ (ارتفاعاته سالبة) فتصطدم السيارة بعارضةٍ لا تراها وهي على الطريق
        if (it.under) { const hr = it.under.heightAt(ax, az, ay + 2.2); if (hr !== null && ay >= hr - 1.3) continue items; }
        const dx = ax - it.cx, dz = az - it.cz;
        let nx, nz, push;
        if (it.t === 'surf') { const r = this._surfPush(it, a); if (!r) continue items; nx = r.nx; nz = r.nz; push = r.push; }
        else if (it.t === 'circle') {
          const d = hyp(dx, dz), R = ar + it.r; if (d >= R) continue items;
          if (it.y1 <= ay + astep) continue items;
          if (d > 1e-6) { nx = dx / d; nz = dz / d; } else { nx = 1; nz = 0; } push = R - d;
        } else {
          const lx = dx * it.c - dz * it.s, lz = dx * it.s + dz * it.c;
          const qx = clamp(lx, -it.hw, it.hw), qz = clamp(lz, -it.hd, it.hd), ex = lx - qx, ez = lz - qz, d2 = ex * ex + ez * ez;
          if (d2 >= ar * ar) continue items;
          const top = it.top === 'wedge' ? it.y0 + clamp((qz + it.hd) / (2 * it.hd), 0, 1) * (it.y1 - it.y0) : it.y1;
          if (top <= ay + astep) continue items;
          let lnx, lnz;
          if (d2 > 1e-9) { const d = Math.sqrt(d2); lnx = ex / d; lnz = ez / d; push = ar - d; }
          else { const px = it.hw - Math.abs(lx), pz = it.hd - Math.abs(lz); if (px < pz) { lnx = lx < 0 ? -1 : 1; lnz = 0; push = px + ar; } else { lnx = 0; lnz = lz < 0 ? -1 : 1; push = pz + ar; } }
          nx = lnx * it.c + lnz * it.s; nz = -lnx * it.s + lnz * it.c;
        }
        if (it.push && acar) { it.gone = true; if (onPush) onPush(it); hit = strike(hit, nx, nz, 0.01, it); continue items; }
        ax += nx * push; az += nz * push; a.x = ax; a.z = az; moved = true; hit = strike(hit, nx, nz, push, it);
        }
      }
      this._stamp++;
      this._h = hit; if (this._roads(a)) { moved = true; ax = a.x; az = a.z; } hit = this._h;
      if (!moved) break;
    }
    return hit;
  }

  /**
   * الطرق المرتفعة: الردم يصدّ من الجانب، والحاجز يمنع السقوط. يعيد هل دُفع الجسم، وأقوى صدمة في this._h.
   * (دالة مستقلة عن collide عمداً: في الدالة الواحدة الكبيرة كان المتصفح يحجز ذاكرة لأرقام هذه الحلقة في كل نداء — نحو 3 كيلوبايت — وهي هنا بلا حجز)
   */
  _roads(a) {
    let moved = false, hit = this._h; const shapes = this.shapes;
    // خصائص الجسم تُقرأ هنا مرة واحدة: المنادون يعطون كائنات مختلفة الأشكال، فكل قراءةٍ لرقمٍ منها في الحلقة كانت تحجز ذاكرة
    let ax = a.x, az = a.z; const ay = a.y, ar = a.r, ah = a.h, astep = a.step, aon = a.on;
    for (let si = 0; si < shapes.length; si++) {
      const sh = shapes[si];
      const b = sh.box; if (ax < b.x0 - ar || ax > b.x1 + ar || az < b.z0 - ar || az > b.z1 + ar) continue;
      const cell = sh.grid.at(ax, az); if (!cell) continue;
      const { x, z, y, N, closed, segs, hw } = sh;
      let dH = null;                                               // ارتفاع الأرض تحت الجسم: يُحسب مرة واحدة للطريق إن لزم (كان يُعاد لكل قطعة في الخلية)
      let has = false, bd = Infinity, bTx = 0, bTz = 0, bLat = 0, bRy = 0, bG = 0, bBeyond = 0, bEnd = 0, bSl = 0, bI = 0, bJ = 0, bCx = 0, bCz = 0;
      for (let q = 0; q < cell.length; q++) {
        const i = cell[q], j = (i + 1) % N, ex = x[j] - x[i], ez = z[j] - z[i], L = hyp(ex, ez) || 1e-6;
        const tx = ex / L, tz = ez / L, along = (ax - x[i]) * tx + (az - z[i]) * tz, lat = (ax - x[i]) * tz - (az - z[i]) * tx;
        const t = clamp(along / L, 0, 1), g = sh.tg ? sh.tg[i] + (sh.tg[j] - sh.tg[i]) * t : 0;
        const gd = sh.td ? sh.td[i] + (sh.td[j] - sh.td[i]) * t : g;
        let ry = y[i] + (y[j] - y[i]) * t; if (sh.drape && ry - gd < 0.08) { if (dH === null) dH = sh.drape(ax, az); ry += dH - gd; }   // المطبوع على الأرض يتبعها بعرضه
        let beyond = 0, end = 0;
        if (!closed && i === 0 && along < 0) { beyond = -along; end = -1; } else if (!closed && i === segs - 1 && along > L) { beyond = along - L; end = 1; }
        const cxp = x[i] + ex * t, czp = z[i] + ez * t, d = end ? Math.max(Math.abs(lat), beyond) : hyp(ax - cxp, az - czp);
        // مع الطرق متعدّدة الطوابق نختار القطعة الأقرب عمودياً إلى مستوى الجسم
        const score = d + Math.abs(ry - ay) * 0.02;
        if (score < bd) { bd = score; has = true; bTx = tx; bTz = tz; bLat = lat; bRy = ry; bG = g; bBeyond = beyond; bEnd = end; bSl = (y[j] - y[i]) / L; bI = i; bJ = j; bCx = cxp; bCz = czp; }
      }
      if (!has) continue;
      // جوف النفق فراغ: ما مرّ فيه من طريقٍ (عند فوهته أو في جوفه) لا يُرسم ولا يُصطدم به — كالأرض التي يشقّها النفق. وإلا صدّ السيارةَ
      // في النفق ردمُ طريقٍ يمرّ فوق أرضيّته أو بطنُه، ولا يُرى من تحته («اصطدام بالهواء»)
      // (والسؤال عن موضع الجسم نفسه من الطريق، لا عن محور الطريق: طريقٌ عرضه 60 متراً محورُه خارج النفق وحافّته فوق فوهته كان يصدّ الداخلَ إليها)
      const sgn = bLat >= 0 ? 1 : -1, nx = bTz * sgn, nz = -bTx * sgn, al = Math.abs(bLat), qw = Math.min(al, hw - 0.05);
      if (this.world.tunnelAt(bCx + nx * qw, bCz + nz * qw, bRy + 0.05)) continue;
      const top = bRy + sh.lift;
      const along = aon === sh && al < hw + 0.05;     // الجسم يسير على هذا الطريق نفسه: منحدره الصاعد أمامه طريقٌ لا جدار (والحاجز وحده يمنع السقوط)
      if (top <= ay + astep || along) {
        const rl = bLat >= 0 ? sh.railL : sh.railR;               // الحاجز مقطوعٌ حيث يلاصق الطريقَ طريقٌ آخر على مستواه (وصلة لا حافّة)
        if (sh.rails && bRy - bG >= RAIL_MIN && ay < top + RAIL_H - 0.05 && ay > top - 1.5 && !bEnd && (!rl || (rl[bI] && rl[bJ]))) {
          const lim = hw - RAIL_T - ar;
          if (al < hw && al > lim && lim > 0) { const p = al - lim; ax -= nx * p; az -= nz * p; a.x = ax; a.z = az; moved = true; hit = strike(hit, -nx, -nz, p, RAIL_HIT); }
          else if (al >= hw && al < hw + ar) { const p = hw + ar - al; ax += nx * p; az += nz * p; a.x = ax; a.z = az; moved = true; hit = strike(hit, nx, nz, p, RAIL_HIT); }
        }
        continue;
      }
      // الطريق الواطئ: ردمٌ من الأرض إلى سطحه — لا يمتدّ تحت الأرض. كان «كل ما تحت سطحه» صلباً بلا قاع، فإن مرّ نفقٌ تحت الطريق
      // (أو عبر جوفَه طريقٌ) صدّت السيارةَ في جوف النفق كتلةٌ لا تُرى بعرض الطريق كله («اصطدام بالهواء»)
      const fillLo = Math.min(bG, bRy) - FILL_DEEP;
      const solid = bRy - bG < DECK_H ? (ay < top && ay + ah > fillLo) : (ay + ah > bRy - DECK_T && ay < top);
      // تحت الجسر (الجسم في عرض الطريق): الدائرة كلها لا مركزها — طرفها الأدنى على طول الطريق يلقى وجهَ الردم أو بطنَ البلاطة قبل المركز
      // بنصف قطرها، فيقف الجسم ومقدّمته عند الجدار لا غائصةً فيه
      const asl = Math.abs(bSl), ryE = al < hw && asl > 0.02 && !bEnd ? bRy - asl * ar : bRy;
      const solidE = ryE - bG < DECK_H ? (ay < ryE + sh.lift && ay + ah > fillLo) : (ay + ah > ryE - DECK_T && ay < ryE + sh.lift);
      if (!solid && !solidE) continue;
      if (bEnd) {
        if (solid && al < hw + ar * 0.5 && bBeyond < ar) { const p = ar - bBeyond; ax += bTx * bEnd * p; az += bTz * bEnd * p; a.x = ax; a.z = az; moved = true; hit = strike(hit, bTx * bEnd, bTz * bEnd, p, ROAD_HIT); }
      } else if (al < hw + ar) {
        let p = hw + ar - al, ux = nx, uz = nz;
        // يصدّه بطن البلاطة أو وجه الردم الذي تحت طرفه المنخفض كما يصدّ الجدارُ: يرجع على طول الطريق حتى يبلغ طرفُه الأدنى
        // حيث يعلو البطنُ رأسَه (ولا ردم: الجسر على أعمدة من DECK_H كما في رسم الطريق)، إن كان ذلك أقرب من الخروج إلى جانب الطريق
        if (al < hw && asl > 0.02) {
          const need = Math.max(bG + DECK_H, ay + ah + DECK_T - sh.lift) + 0.02 - ryE;
          if (need > 0) { const q = need / asl; if (q < p) { p = q; const sgl = bSl > 0 ? 1 : -1; ux = bTx * sgl; uz = bTz * sgl; } }
        }
        ax += ux * p; az += uz * p; a.x = ax; a.z = az; moved = true; hit = strike(hit, ux, uz, p, ROAD_HIT);
      }
    }
    this._h = hit; return moved;
  }

  /** يعيد الأجسام الخفيفة المصدومة إلى أماكنها */
  reset() { for (const it of this.items) it.gone = false; }

  /**
   * دائرة الجسم مع قطعة جدار نفق (مضلّع رباعي: داخلي Ia→Ib، طرف b، خارجي Ob→Oa، طرف a). يعيد { nx, nz, push } أو null.
   * · علوّ الجدار عند موضع الجسم من أرضيّة النفق هناك: يُصعد فوقه من على ظهر النفق، ويُمرّ تحت العتبة من النفق الأوطأ.
   * · طرفا القطعة اللذان تشاركهما جارتها ليسا وجهين، ورأساهما يصدّان فقط في الزاوية البارزة (لا «ركن خفيّ» يعثر فيه من ينزلق على الجدار).
   * · الجسم الذي دخل في سماكة الجدار يُردّ من الجهة التي دخل منها (من سرعته a.vx, a.vz): فالسريع لا يعبر الجدار ولا يُقذف إلى خلفه.
   */
  _tqPush(it, a) {
    const X = it.X, Z = it.Z, N = it.N, E = it.E, L = it.L, r = a.r;
    let inside = true; const D = this._tqD || (this._tqD = [0, 0, 0, 0]);
    for (let e = 0; e < 4; e++) { D[e] = (a.x - X[e]) * N[2 * e] + (a.z - Z[e]) * N[2 * e + 1]; if (D[e] > r) return null; if (D[e] > 0) inside = false; }
    // علوّ الجدار عند موضع الجسم
    const u = clamp(((a.x - X[0]) * E[0] + (a.z - Z[0]) * E[1]) / Math.max(1e-6, L[0]), 0, 1), s = it.sa + (it.sb - it.sa) * u, fl = it.T.y0 + it.T.p.yLin(s);
    const yBot = it.yLo > 0.01 ? fl + it.yLo : fl - SKIRT, yTop = fl + (it.yHi !== undefined && it.yHi < Infinity ? it.yHi : it.T.D.H);
    if (a.y + a.h <= yBot || yTop <= a.y + a.step) return null;
    let nx, nz, push;
    if (!inside) {
      let best = Infinity, be = -1, bt = 0, cx = 0, cz = 0;
      for (let e = 0; e < 4; e++) {
        const t = clamp((a.x - X[e]) * E[2 * e] + (a.z - Z[e]) * E[2 * e + 1], 0, L[e]), px = X[e] + E[2 * e] * t, pz = Z[e] + E[2 * e + 1] * t, d2 = (a.x - px) * (a.x - px) + (a.z - pz) * (a.z - pz);
        if (d2 < best) { best = d2; be = e; bt = t; cx = px; cz = pz; }
      }
      if (best >= r * r) return null;
      const at0 = bt <= 1e-6, at1 = bt >= L[be] - 1e-6, vtx = at0 ? be : at1 ? (be + 1) & 3 : -1;
      if ((be === 1 && !it.r1 || be === 3 && !it.r0) && vtx < 0) return null;   // داخل الطرف المشترك: جارتها هي الجدار هناك
      if (vtx >= 0) {
        // رأسٌ في وصلةٍ مع الجارة: يصدّ فقط إن لم يكن الجسم أمام وجه الجارة (الزاوية بارزة نحوه)
        const nb = vtx === 1 || vtx === 2 ? (it.r1 ? null : it.nx) : (it.r0 ? null : it.pv);
        if (nb) {
          let dx, dz;
          if (vtx === 1) { dx = nb.E[0]; dz = nb.E[1]; } else if (vtx === 2) { dx = -nb.E[4]; dz = -nb.E[5]; } else if (vtx === 0) { dx = -nb.E[0]; dz = -nb.E[1]; } else { dx = nb.E[4]; dz = nb.E[5]; }
          if ((a.x - X[vtx]) * dx + (a.z - Z[vtx]) * dz > 0) return null;
        }
      }
      const d = Math.sqrt(best);
      if (d > 1e-9) { nx = (a.x - cx) / d; nz = (a.z - cz) / d; } else { nx = N[2 * be]; nz = N[2 * be + 1]; }
      push = r - d;
    } else {
      // في سماكة الجدار: جزءٌ من السيارة (cx، cz وسطها) يُردّ إلى الجهة التي فيها وسطها — فالنازلة عن حافة ظهر النفق وذيلها لا يزال فوق جداره تُدفع إلى الخارج لا إلى جوفه —
      // وإلا فمن الوجه الذي دخل منه (أوّل ما يقطعه المسار رجوعاً)، وإن لم تُعرف سرعته فمن أقرب وجه
      const vx = a.vx || 0, vz = a.vz || 0, fast = vx * vx + vz * vz > 0.25; let pick = -1, bt = Infinity;
      if (a.cx !== undefined) for (let e = 0; e < 4; e += 2) if ((a.cx - X[e]) * N[2 * e] + (a.cz - Z[e]) * N[2 * e + 1] > 0) pick = e;
      if (pick >= 0) return { nx: N[2 * pick], nz: N[2 * pick + 1], push: r - D[pick] };
      for (let e = 0; e < 4; e++) {
        if ((e === 1 && !it.r1) || (e === 3 && !it.r0)) continue;
        const vn = vx * N[2 * e] + vz * N[2 * e + 1];
        if (fast) { if (vn < -1e-3) { const t = D[e] / vn; if (t < bt) { bt = t; pick = e; } } }
        else if (pick < 0 || D[e] > D[pick]) pick = e;
      }
      if (pick < 0) for (let e = 0; e < 4; e++) if (!((e === 1 && !it.r1) || (e === 3 && !it.r0)) && (pick < 0 || D[e] > D[pick])) pick = e;
      nx = N[2 * pick]; nz = N[2 * pick + 1]; push = r - D[pick];
    }
    return push > 1e-5 ? { nx, nz, push } : null;
  }
}
