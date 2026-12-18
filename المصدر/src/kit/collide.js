import { pathY } from './tunnel.js';
// الاصطدام والأرضية: يُبنى من الخريطة مرة واحدة ثم تسأله اللعبة كل إطار
import { Grid, clamp, DEG } from './util.js';
import { getPrefab, prefabInfo } from './prefabs.js';
import { getModel, modelSurface } from './models.js';
import { wallFrame } from './solids.js';
import { DECK_H, DECK_T, RAIL_H, RAIL_T } from './road.js';
import { TUNNEL } from './format.js';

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
    // الأنفاق: لكل قطعة مستقيمة من مسار النفق جداران يصدّان من الداخل والخارج (إلا حيث انفتحا لنفقٍ يقطعه)، وأرضيته وسقفه بلاطتان
    // (يُوقف على سطحه إن برز عن الأرض، ويُصدم بحافّة أرضيته إن علت). القطعة المائلة تُقسم قطعاً قصيرة، كلٌّ على ارتفاعها
    for (const T of w.tunList || []) {
      const wl = T.e, p = T.p, TW = TUNNEL.wall, { ho, H } = T.D, off = ho - TW / 2, G = T.G || {};
      const inGap = (list, sa, sb) => { for (const g of list || []) if (sa >= g[0] - 0.01 && sb <= g[1] + 0.01 && !(g[2] < T.D.Hi - 0.15)) return true; return false; };
      const cutsOf = (list, s0, s1) => { const c = [s0, s1]; for (const g of list || []) for (const v of [g[0], g[1]]) if (v > s0 + 0.05 && v < s1 - 0.05) c.push(v); return c.sort((x, y) => x - y); };
      for (const q of T.segs) {
        const dy = Math.abs(q.yb - q.ya), parts = Math.max(1, Math.ceil(dy / 0.8)), s = Math.sin(q.ang), c = Math.cos(q.ang);
        const yAt = (sv) => pathY(q, sv - q.s0);   // أرضيّة النفق منحنىً ناعماً: صناديق الاصطدام على ارتفاعها نفسه، وإلا صارت عتبةً في الهواء
        // عند كل زاوية يطول الجدار الخارجيّ ويقصر الداخليّ بقدرٍ واحد (كما يلتقيان في المجسّم)، وإلا امتدّ الجدار الداخليّ عبر جوف النفق فصدم السيارة في الهواء
        const shCap = q.len * 0.45, exCap = Math.max(shCap, off * 0.5), lim = (v) => (v > 0 ? Math.min(v, shCap) : Math.max(v, -exCap));          // (th موجبٌ للانعطاف يساراً، ولا يتجاوز الامتداد نصف القطعة: المنعطف الحادّ يلتوي على نفسه)
        const S0 = q.s0, S1 = q.s0 + q.len, r0 = off * q.th0, r1 = off * q.th1;
        const piece = (sa, sb, lat, hw, y0, y1, extra) => { const m = (sa + sb) / 2 - q.s0, hl = (sb - sa) / 2; if (hl < 0.02) return; addBox(q.ax + q.ux * m + lat * s, q.az + q.uz * m + lat * c, hl, hw, q.ang, y0, y1, { ref: wl, tun: true, ...extra }); };
        for (let k = 0; k < parts; k++) {
          const a = S0 + (S1 - S0) * k / parts, b = S0 + (S1 - S0) * (k + 1) / parts, lo = Math.min(yAt(a), yAt(b)), hi = Math.max(yAt(a), yAt(b));
          for (const [sg, list] of [[1, G.L], [-1, G.R]]) {
            const a2 = k === 0 ? a + lim(sg * r0) : a, b2 = k === parts - 1 ? b - lim(sg * r1) : b;
            const C = cutsOf(list, a2, b2); for (let j = 0; j < C.length - 1; j++) if (!inGap(list, C[j], C[j + 1])) piece(C[j], C[j + 1], -sg * off, TW / 2, lo, hi + H);
          }
          const w0 = k === 0 ? a - Math.min(Math.abs(r0), exCap) : a, w1 = k === parts - 1 ? b + Math.min(Math.abs(r1), exCap) : b;    // السقف والأرضية بلاطتان تملآن الركن من الجهتين
          const CR = cutsOf(G.roof, w0, w1); for (let j = 0; j < CR.length - 1; j++) if (!inGap(G.roof, CR[j], CR[j + 1])) piece(CR[j], CR[j + 1], 0, ho, hi + H - TUNNEL.roof, hi + H, { roof: true });
          piece(w0, w1, 0, ho, lo - 0.6, lo + TUNNEL.floor);
        }
      }
    }
    for (const o of map.objects) {
      if (o.move) continue;                                         // يتزحزح مع قوة الاصطدام: جسم حيّ تحسبه اللعبة، لا عائق ثابت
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
      for (const p of sh.pillars) addCircle(p.x, p.z, p.r, p.y0, p.y1, { under: sh });
      for (const c of sh.caps || []) addBox(c.cx, c.cz, c.hw, c.hd, c.rot, c.y0, c.y1, { under: sh });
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
    const wx = nx * it.c + nz * it.s, wz = -nx * it.s + nz * it.c, l = Math.hypot(wx, ny, wz) || 1;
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
    const G = Math.hypot(gx, gz) * a.r, lo = base - G + a.step, hi = base + G + a.h;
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
        if (inside) { pen = Math.min(a.r + d, a.r + 0.6); if (d > 1e-6) { nx = (qx - a.x) / d; nz = (qz - a.z) / d; } else { const h = Math.hypot(w[0], w[2]) || 1; nx = w[0] / h; nz = w[2] / h; } }
        else { pen = a.r - d; if (d > 1e-6) { nx = (a.x - qx) / d; nz = (a.z - qz) / d; } else { const h = Math.hypot(w[0], w[2]) || 1; nx = w[0] / h; nz = w[2] / h; } }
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
    let hit = null;
    const note = (nx, nz, depth, item) => { if (!hit || depth > hit.depth) hit = { nx, nz, depth, item }; };
    for (let pass = 0; pass < 3; pass++) {
      let moved = false, tops = null;
      this.grid.each(a.x - a.r, a.z - a.r, a.x + a.r, a.z + a.r, (it) => {
        if (it.gone || it._p === this._stamp) return; it._p = this._stamp;
        if (it.tun && it.ref) {
          if (a.skipTun && it.ref._id === a.skipTun) return;   // في جوف هذا النفق: حدُّه مسارُه نفسه (tunnelPush) لا صناديقه — فلا ركنٌ ولا منحدرٌ يصنع جداراً في الهواء
          // ومن يقف على ظهر النفق: سطحُه الناعم (من مساره) أرضُه، وصناديقه — وهي مدرّجةٌ على المنحدر، يعلو كلٌّ منها عن السطح عند طرفه الأدنى — لا تصدّه
          if (!tops) tops = this.world.tunnelTops(a.x, a.z, this._tops || (this._tops = []));
          for (let k = 0; k < tops.length; k++) if (tops[k].id === it.ref._id && a.y >= tops[k].top - a.step - 0.1) return;
        }
        if (a.y + a.h <= it.y0 || a.y >= it.y1) return;
        if (it.roof && a.y < it.y0) return;                             // من تحت سقف النفق لا يدفعه السقف جانباً (يحدّه ceilY من فوق)
        // من يقف على سطح الجسر لا تصدمه أعمدته ولا عوارضها التي تحته: على المنحدر الحادّ تعلو العارضةُ (صندوقها أفقي) سطحَ الطريق من جهتها المنخفضة،
        // وكان الشرط «ارتفاعه فوق 1 م» يُسقط الاستثناء عن الجسر القائم في وادٍ (ارتفاعاته سالبة) فتصطدم السيارة بعارضةٍ لا تراها وهي على الطريق
        if (it.under) { const hr = it.under.heightAt(a.x, a.z, a.y + 2.2); if (hr !== null && a.y >= hr - 1.3) return; }
        const dx = a.x - it.cx, dz = a.z - it.cz;
        let nx, nz, push;
        if (it.t === 'surf') { const r = this._surfPush(it, a); if (!r) return; nx = r.nx; nz = r.nz; push = r.push; }
        else if (it.t === 'circle') {
          const d = Math.hypot(dx, dz), R = a.r + it.r; if (d >= R) return;
          if (it.y1 <= a.y + a.step) return;
          if (d > 1e-6) { nx = dx / d; nz = dz / d; } else { nx = 1; nz = 0; } push = R - d;
        } else {
          const lx = dx * it.c - dz * it.s, lz = dx * it.s + dz * it.c;
          const qx = clamp(lx, -it.hw, it.hw), qz = clamp(lz, -it.hd, it.hd), ex = lx - qx, ez = lz - qz, d2 = ex * ex + ez * ez;
          if (d2 >= a.r * a.r) return;
          const top = it.top === 'wedge' ? it.y0 + clamp((qz + it.hd) / (2 * it.hd), 0, 1) * (it.y1 - it.y0) : it.y1;
          if (top <= a.y + a.step) return;
          let lnx, lnz;
          if (d2 > 1e-9) { const d = Math.sqrt(d2); lnx = ex / d; lnz = ez / d; push = a.r - d; }
          else { const px = it.hw - Math.abs(lx), pz = it.hd - Math.abs(lz); if (px < pz) { lnx = lx < 0 ? -1 : 1; lnz = 0; push = px + a.r; } else { lnx = 0; lnz = lz < 0 ? -1 : 1; push = pz + a.r; } }
          nx = lnx * it.c + lnz * it.s; nz = -lnx * it.s + lnz * it.c;
        }
        if (it.push && a.car) { it.gone = true; if (onPush) onPush(it); note(nx, nz, 0.01, it); return; }
        a.x += nx * push; a.z += nz * push; moved = true; note(nx, nz, push, it);
      });
      this._stamp++;
      // الطرق المرتفعة: الردم يصدّ من الجانب، والحاجز يمنع السقوط
      for (const sh of this.shapes) {
        const b = sh.box; if (a.x < b.x0 - a.r || a.x > b.x1 + a.r || a.z < b.z0 - a.r || a.z > b.z1 + a.r) continue;
        const cell = sh.grid.at(a.x, a.z); if (!cell) continue;
        const { x, z, y, N, closed, segs, hw } = sh;
        let best = null, bd = Infinity;
        for (let q = 0; q < cell.length; q++) {
          const i = cell[q], j = (i + 1) % N, ex = x[j] - x[i], ez = z[j] - z[i], L = Math.hypot(ex, ez) || 1e-6;
          const tx = ex / L, tz = ez / L, along = (a.x - x[i]) * tx + (a.z - z[i]) * tz, lat = (a.x - x[i]) * tz - (a.z - z[i]) * tx;
          const t = clamp(along / L, 0, 1), g = sh.tg ? sh.tg[i] + (sh.tg[j] - sh.tg[i]) * t : 0;
          const gd = sh.td ? sh.td[i] + (sh.td[j] - sh.td[i]) * t : g;
          let ry = y[i] + (y[j] - y[i]) * t; if (sh.drape && ry - gd < 0.08) ry += sh.drape(a.x, a.z) - gd;   // المطبوع على الأرض يتبعها بعرضه
          let beyond = 0, end = 0;
          if (!closed && i === 0 && along < 0) { beyond = -along; end = -1; } else if (!closed && i === segs - 1 && along > L) { beyond = along - L; end = 1; }
          const cxp = x[i] + ex * t, czp = z[i] + ez * t, d = end ? Math.max(Math.abs(lat), beyond) : Math.hypot(a.x - cxp, a.z - czp);
          // مع الطرق متعدّدة الطوابق نختار القطعة الأقرب عمودياً إلى مستوى الجسم
          const score = d + Math.abs(ry - a.y) * 0.02;
          if (score < bd) { bd = score; best = { tx, tz, lat, ry, g, beyond, end, d, sl: (y[j] - y[i]) / L, i, j }; }
        }
        if (!best) continue;
        const top = best.ry + sh.lift, sgn = best.lat >= 0 ? 1 : -1, nx = best.tz * sgn, nz = -best.tx * sgn, al = Math.abs(best.lat);
        const along = a.on === sh && al < hw + 0.05;     // الجسم يسير على هذا الطريق نفسه: منحدره الصاعد أمامه طريقٌ لا جدار (والحاجز وحده يمنع السقوط)
        if (top <= a.y + a.step || along) {
          const rl = best.lat >= 0 ? sh.railL : sh.railR;               // الحاجز مقطوعٌ حيث يلاصق الطريقَ طريقٌ آخر على مستواه (وصلة لا حافّة)
          if (sh.rails && best.ry - best.g >= RAIL_MIN && a.y < top + RAIL_H - 0.05 && a.y > top - 1.5 && !best.end && (!rl || (rl[best.i] && rl[best.j]))) {
            const lim = hw - RAIL_T - a.r;
            if (al < hw && al > lim && lim > 0) { const p = al - lim; a.x -= nx * p; a.z -= nz * p; moved = true; note(-nx, -nz, p, { rail: true }); }
            else if (al >= hw && al < hw + a.r) { const p = hw + a.r - al; a.x += nx * p; a.z += nz * p; moved = true; note(nx, nz, p, { rail: true }); }
          }
          continue;
        }
        const solid = best.ry - best.g < DECK_H ? a.y < top : (a.y + a.h > best.ry - DECK_T && a.y < top);
        // تحت الجسر (الجسم في عرض الطريق): الدائرة كلها لا مركزها — طرفها الأدنى على طول الطريق يلقى وجهَ الردم أو بطنَ البلاطة قبل المركز
        // بنصف قطرها، فيقف الجسم ومقدّمته عند الجدار لا غائصةً فيه
        const asl = Math.abs(best.sl), ryE = al < hw && asl > 0.02 && !best.end ? best.ry - asl * a.r : best.ry;
        const solidE = ryE - best.g < DECK_H ? a.y < ryE + sh.lift : (a.y + a.h > ryE - DECK_T && a.y < ryE + sh.lift);
        if (!solid && !solidE) continue;
        if (best.end) {
          if (solid && al < hw + a.r * 0.5 && best.beyond < a.r) { const p = a.r - best.beyond; a.x += best.tx * best.end * p; a.z += best.tz * best.end * p; moved = true; note(best.tx * best.end, best.tz * best.end, p, { road: true }); }
        } else if (al < hw + a.r) {
          let p = hw + a.r - al, ux = nx, uz = nz;
          // يصدّه بطن البلاطة أو وجه الردم الذي تحت طرفه المنخفض كما يصدّ الجدارُ: يرجع على طول الطريق حتى يبلغ طرفُه الأدنى
          // حيث يعلو البطنُ رأسَه (ولا ردم: الجسر على أعمدة من DECK_H كما في رسم الطريق)، إن كان ذلك أقرب من الخروج إلى جانب الطريق
          if (al < hw && asl > 0.02) {
            const need = Math.max(best.g + DECK_H, a.y + a.h + DECK_T - sh.lift) + 0.02 - ryE;
            if (need > 0) { const q = need / asl; if (q < p) { p = q; const sgl = best.sl > 0 ? 1 : -1; ux = best.tx * sgl; uz = best.tz * sgl; } }
          }
          a.x += ux * p; a.z += uz * p; moved = true; note(ux, uz, p, { road: true });
        }
      }
      if (!moved) break;
    }
    return hit;
  }

  /** يعيد الأجسام الخفيفة المصدومة إلى أماكنها */
  reset() { for (const it of this.items) it.gone = false; }
}
