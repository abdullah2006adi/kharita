// أجسام «تتزحزح مع قوة الاصطدام»: كل جسم صندوقٌ صلب بكتلته الحقيقية وعزم قصوره الذاتي.
// تدفعه السيارة (أو الماشي) بدفعة تحفظ الزخم بين الكتلتين: الخفيف يطير ويدور، والثقيل يتزحزح قليلاً وتخسر السيارة من سرعتها بقدره.
// ثم يسقط بالجاذبية ويرتدّ وينزلق ويتدحرج على الأرض بزواياه الثماني حتى يستقرّ على أحد وجوهه، وتصدّه الجدران والمباني
import * as THREE from 'three';
import { clamp, objMass } from '../kit/index.js';

const GR = 9.81;            // الجاذبية الأرضية
const SUB = 4;              // خطوات فرعية في كل إطار (دقّة الارتطام والتدحرج)
const MU = 0.55;            // احتكاك الجسم بالأرض
const E_GROUND = 0.22;      // ارتداد الجسم عن الأرض
const E_HIT = 0.2;          // ارتداد الصدمة بين السيارة والجسم
const MU_HIT = 0.35;        // احتكاك السيارة بالجسم في الصدمة المائلة
const RHO = 110;            // كثافة تقديرية (كغ لكل م³ من صندوق المجسّم): للوزن المقترح أول مرة

/** وزن مقترح بالكيلوغرام لجسم صندوقه box ومقياسه scale (رقم أو [x,y,z]) */
export function guessMass(box, scale) {
  if (!box) return 50;
  const s = Array.isArray(scale) ? scale : [scale || 1, scale || 1, scale || 1];
  const V = (box.max.x - box.min.x) * s[0] * (box.max.y - box.min.y) * s[1] * (box.max.z - box.min.z) * s[2];
  const m = RHO * V;
  return m < 10 ? Math.max(1, Math.round(m)) : m < 200 ? Math.round(m / 5) * 5 : Math.min(30000, Math.round(m / 50) * 50);
}

const _dq = new THREE.Quaternion(), _ax = new THREE.Vector3();

export class Bodies {
  constructor(world, phys) { this.world = world; this.phys = phys; this.list = []; this.moved = new Set(); }

  /** يضيف الجسم e المرسوم obj (أصله في وسط قاعدته) */
  add(e, obj) {
    const b0 = obj.userData.box; if (!b0) return null;
    const s = obj.scale;
    const hx = Math.max(0.03, (b0.max.x - b0.min.x) / 2 * s.x), hy = Math.max(0.03, (b0.max.y - b0.min.y) / 2 * s.y), hz = Math.max(0.03, (b0.max.z - b0.min.z) / 2 * s.z);
    const m = clamp(objMass(e), 0.1, 100000);
    const b = {
      e, obj, m, im: 1 / m, hx, hy, hz,
      cx: (b0.min.x + b0.max.x) / 2 * s.x, cy: (b0.min.y + b0.max.y) / 2 * s.y, cz: (b0.min.z + b0.max.z) / 2 * s.z,   // مركز الكتلة من أصل الجسم
      q: obj.quaternion.clone(), R: new Float64Array(9), p: [0, 0, 0], v: [0, 0, 0], w: [0, 0, 0],
      iI: [3 / (m * (hy * hy + hz * hz)), 3 / (m * (hx * hx + hz * hz)), 3 / (m * (hx * hx + hy * hy))],   // صندوق مصمت: I = m(b²+c²)/12
      r: Math.hypot(hx, hy, hz), A: 4 * Math.max(hx * hy, hx * hz, hy * hz), awake: false, still: 0,
      C: new Float64Array(24), hull: [], y0: 0, y1: 0,
    };
    this._mat(b);
    const R = b.R; b.p[0] = obj.position.x + R[0] * b.cx + R[1] * b.cy + R[2] * b.cz; b.p[1] = obj.position.y + R[3] * b.cx + R[4] * b.cy + R[5] * b.cz; b.p[2] = obj.position.z + R[6] * b.cx + R[7] * b.cy + R[8] * b.cz;
    this.list.push(b); return b;
  }

  _mat(b) {
    const { x, y, z, w } = b.q, R = b.R;
    R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - z * w); R[2] = 2 * (x * z + y * w);
    R[3] = 2 * (x * y + z * w); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - x * w);
    R[6] = 2 * (x * z - y * w); R[7] = 2 * (y * z + x * w); R[8] = 1 - 2 * (x * x + y * y);
  }
  /** الزوايا الثماني في العالم (في b.C) وأدنى وأعلى ارتفاع */
  _corners(b) {
    const R = b.R, C = b.C, p = b.p; let k = 0, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      const lx = i & 1 ? b.hx : -b.hx, ly = i & 2 ? b.hy : -b.hy, lz = i & 4 ? b.hz : -b.hz;
      const X = p[0] + R[0] * lx + R[1] * ly + R[2] * lz, Y = p[1] + R[3] * lx + R[4] * ly + R[5] * lz, Z = p[2] + R[6] * lx + R[7] * ly + R[8] * lz;
      C[k++] = X; C[k++] = Y; C[k++] = Z; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
    }
    b.y0 = y0; b.y1 = y1;
  }
  /** العزم العكسي في العالم مضروباً في المتّجه (ax,ay,az) → out */
  _iw(b, ax, ay, az, out) {
    const R = b.R, I = b.iI;
    const lx = (R[0] * ax + R[3] * ay + R[6] * az) * I[0], ly = (R[1] * ax + R[4] * ay + R[7] * az) * I[1], lz = (R[2] * ax + R[5] * ay + R[8] * az) * I[2];
    out[0] = R[0] * lx + R[1] * ly + R[2] * lz; out[1] = R[3] * lx + R[4] * ly + R[5] * lz; out[2] = R[6] * lx + R[7] * ly + R[8] * lz;
  }
  /** الكتلة العكسية الفعّالة على الاتجاه n عند الذراع r (ang: نصيب الدوران، أقل من 1 لصدمة موزّعة على وجه عريض) */
  _k(b, rx, ry, rz, nx, ny, nz, ang = 1) {
    const ax = ry * nz - rz * ny, ay = rz * nx - rx * nz, az = rx * ny - ry * nx, o = this._o; this._iw(b, ax, ay, az, o);
    const cx = o[1] * rz - o[2] * ry, cy = o[2] * rx - o[0] * rz, cz = o[0] * ry - o[1] * rx;
    return b.im + ang * (cx * nx + cy * ny + cz * nz);
  }
  /** دفعة (jx,jy,jz) عند الذراع r من مركز الكتلة */
  _imp(b, rx, ry, rz, jx, jy, jz, ang = 1) {
    b.v[0] += jx * b.im; b.v[1] += jy * b.im; b.v[2] += jz * b.im;
    const o = this._o; this._iw(b, ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx, o);
    b.w[0] += ang * o[0]; b.w[1] += ang * o[1]; b.w[2] += ang * o[2];
  }
  _floor(x, z, y) { return this.phys.floorY(x, z, y + 0.6, false, y); }

  /** يحرّك الأجسام المستيقظة خطوة زمنية */
  step(dt) {
    if (!this._o) this._o = [0, 0, 0];
    for (const b of this.list) if (b.awake) this._sim(b, Math.min(dt, 1 / 20));
  }

  _sim(b, dt) {
    const h = dt / SUB, G = this._G || (this._G = new Float64Array(8)), aN = this._aN || (this._aN = new Float64Array(8)), aT = this._aT || (this._aT = new Float64Array(8)), tg = this._tg || (this._tg = new Float64Array(8));
    let touching = false;
    for (let s = 0; s < SUB; s++) {
      this._mat(b); this._corners(b);
      const C = b.C, p = b.p, v = b.v, w = b.w;
      // الأرض تحت كل زاوية: ما غاص منها يُرفع (والجسم كله معه)
      let pen = 0;
      for (let i = 0; i < 8; i++) { G[i] = this._floor(C[3 * i], C[3 * i + 2], C[3 * i + 1]); const d = G[i] - C[3 * i + 1]; if (d > pen) pen = d; }
      if (pen > 0) { p[1] += pen; for (let i = 0; i < 8; i++) C[3 * i + 1] += pen; }
      v[1] -= GR * h;
      // التلامس: دفعات عمودية (مع ارتداد) واحتكاك عند كل زاوية تلمس الأرض
      let n = 0; const idx = this._ix || (this._ix = new Int8Array(8));
      for (let i = 0; i < 8; i++) if (C[3 * i + 1] - G[i] < 0.012) idx[n++] = i;
      touching = touching || n > 0;
      for (let c = 0; c < n; c++) {
        const i = idx[c], rx = C[3 * i] - p[0], ry = C[3 * i + 1] - p[1], rz = C[3 * i + 2] - p[2];
        const vn = v[1] + (w[2] * rx - w[0] * rz);
        aN[c] = 0; aT[c] = 0; tg[c] = vn < -1.5 ? -E_GROUND * vn : 0;
      }
      for (let it = 0; it < 4; it++) for (let c = 0; c < n; c++) {
        const i = idx[c], rx = C[3 * i] - p[0], ry = C[3 * i + 1] - p[1], rz = C[3 * i + 2] - p[2];
        let vx = v[0] + (w[1] * rz - w[2] * ry), vy = v[1] + (w[2] * rx - w[0] * rz), vz = v[2] + (w[0] * ry - w[1] * rx);
        const kn = this._k(b, rx, ry, rz, 0, 1, 0), acc = Math.max(0, aN[c] + (tg[c] - vy) / kn), dj = acc - aN[c]; aN[c] = acc;
        if (dj) { this._imp(b, rx, ry, rz, 0, dj, 0); vx = v[0] + (w[1] * rz - w[2] * ry); vz = v[2] + (w[0] * ry - w[1] * rx); }
        const vt = Math.hypot(vx, vz);
        if (vt > 1e-5) {
          const tx = -vx / vt, tz = -vz / vt, kt = this._k(b, rx, ry, rz, tx, 0, tz), jt = Math.min(vt / kt, Math.max(0, MU * aN[c] - aT[c]));
          if (jt > 0) { aT[c] += jt; this._imp(b, rx, ry, rz, tx * jt, 0, tz * jt); }
        }
      }
      // مقاومة الهواء (تبطئ الخفيف الطائر)، ومقاومة التدحرج على الأرض
      const sp = Math.hypot(v[0], v[1], v[2]), kd = 0.6 * b.A / b.m * sp * h;
      if (kd > 0) { v[0] /= 1 + kd; v[1] /= 1 + kd; v[2] /= 1 + kd; }
      const f = Math.exp(-(n ? 2.5 : 0.25) * h); w[0] *= f; w[1] *= f; w[2] *= f;     // يتباطأ دورانه: قليلاً في الهواء، وكثيراً وهو يحتكّ بالأرض
      // الحركة والدوران
      p[0] += v[0] * h; p[1] += v[1] * h; p[2] += v[2] * h;
      const wl = Math.hypot(w[0], w[1], w[2]);
      if (wl > 1e-7) { _ax.set(w[0] / wl, w[1] / wl, w[2] / wl); _dq.setFromAxisAngle(_ax, wl * h); b.q.premultiply(_dq).normalize(); }
    }
    // الجدران والمباني والأجسام الثابتة: تصدّه وترتدّ سرعته عنها
    this._mat(b); this._corners(b);
    const rr = clamp(Math.min(b.hx, b.hz, b.hy * 1.5), 0.15, 1.6), a = { x: b.p[0], z: b.p[2], y: b.y0 + 0.05, r: rr, h: Math.max(0.2, b.y1 - b.y0 - 0.05), step: 0.3 };
    const hit = this.phys.collide(a);
    if (hit) {
      b.p[0] = a.x; b.p[2] = a.z; const vn = b.v[0] * hit.nx + b.v[2] * hit.nz;
      if (vn < 0) { b.v[0] -= 1.3 * vn * hit.nx; b.v[2] -= 1.3 * vn * hit.nz; }
    }
    // يهدأ ويستقرّ: يتوقف حسابه حتى يُصدم من جديد
    const v = b.v, w = b.w;
    if (touching && Math.hypot(v[0], v[1], v[2]) < 0.06 && Math.hypot(w[0], w[1], w[2]) < 0.15) {
      b.still += dt;
      if (b.still > 0.5) {                                   // استقرّ: يُنزَل حتى تلمس أدنى زواياه الأرض تماماً (لا يبقى معلّقاً بسنتيمتر)
        b.awake = false; v.fill(0); w.fill(0);
        let gap = Infinity; for (let i = 0; i < 8; i++) gap = Math.min(gap, b.C[3 * i + 1] - this._floor(b.C[3 * i], b.C[3 * i + 2], b.C[3 * i + 1]));
        if (gap > 0 && gap < 0.04) { b.p[1] -= gap; this._corners(b); }
      }
    }
    else b.still = 0;
    if (b.p[1] < -60) { b.awake = false; b.obj.visible = false; }
    this._sync(b);
  }

  _sync(b) {
    const R = b.R, o = b.obj; this._mat(b);
    o.quaternion.copy(b.q);
    o.position.set(b.p[0] - (R[0] * b.cx + R[1] * b.cy + R[2] * b.cz), b.p[1] - (R[3] * b.cx + R[4] * b.cy + R[5] * b.cz), b.p[2] - (R[6] * b.cx + R[7] * b.cy + R[8] * b.cz));
  }

  /** الغلاف المحدّب لمسقط الجسم على الأرض (عكس عقارب الساعة) */
  _hull(b) {
    const C = b.C, P = [];
    for (let i = 0; i < 8; i++) P.push([C[3 * i], C[3 * i + 2]]);
    P.sort((u, v) => u[0] - v[0] || u[1] - v[1]);
    const cr = (o, a, c) => (a[0] - o[0]) * (c[1] - o[1]) - (a[1] - o[1]) * (c[0] - o[0]), lo = [], up = [];
    for (const q of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-9) lo.pop(); lo.push(q); }
    for (let i = P.length - 1; i >= 0; i--) { const q = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 1e-9) up.pop(); up.push(q); }
    lo.pop(); up.pop(); return lo.concat(up);
  }

  /**
   * صدمة جسم متحرّك (السيارة أو الماشي) بالأجسام: a = { x, z, r, y0 (قاعدته), y1 (أعلاه), vx, vz, b0, b1 (شريط الصدم فوق قاعدته: مصدّ السيارة أو ساق الماشي) }، M كتلته.
   * يعيد ما يتغيّر فيه: { dx, dz (دفعه خارج الجسم), jx, jz (الدفعة عليه)، cx, cz (نقطة الصدم) } أو null
   */
  hit(a, M) {
    if (!this._o) this._o = [0, 0, 0];
    let out = null;
    for (const b of this.list) {
      if (!b.obj.visible) continue;
      const dx0 = b.p[0] - a.x, dz0 = b.p[2] - a.z, R0 = b.r + a.r; if (dx0 * dx0 + dz0 * dz0 > R0 * R0) continue;
      this._mat(b); this._corners(b);
      if (b.y1 < a.y0 + 0.12 || b.y0 > a.y1) continue;                  // أدنى من أن يصدمه (يمرّ فوقه) أو أعلى منه
      const H = this._hull(b); let inside = true, bd = Infinity, cpx = 0, cpz = 0, enx = 0, enz = 0, ed = Infinity;
      for (let i = 0; i < H.length; i++) {
        const P0 = H[i], P1 = H[(i + 1) % H.length], ex = P1[0] - P0[0], ez = P1[1] - P0[1], L2 = ex * ex + ez * ez || 1e-9;
        const side = ex * (a.z - P0[1]) - ez * (a.x - P0[0]); if (side < 0) inside = false;
        const t = clamp(((a.x - P0[0]) * ex + (a.z - P0[1]) * ez) / L2, 0, 1), qx = P0[0] + ex * t, qz = P0[1] + ez * t, d2 = (a.x - qx) ** 2 + (a.z - qz) ** 2;
        if (d2 < bd) { bd = d2; cpx = qx; cpz = qz; }
        const L = Math.sqrt(L2), dl = side / L; if (dl < ed) { ed = dl; enx = ez / L; enz = -ex / L; }   // أقرب ضلع والعمودي الخارج منه
      }
      let nx, nz, pen;
      if (inside) { nx = enx; nz = enz; pen = a.r + ed; cpx = a.x + nx * ed; cpz = a.z + nz * ed; }
      else { const d = Math.sqrt(bd); if (d >= a.r) continue; nx = d > 1e-6 ? (a.x - cpx) / d : 1; nz = d > 1e-6 ? (a.z - cpz) / d : 0; pen = a.r - d; }
      // نقطة الصدم: على سطح الجسم بارتفاع مصدّ السيارة (أو ساق الماشي)
      const lo = Math.max(b.y0, a.y0 + a.b0), hi = Math.min(b.y1, a.y0 + a.b1), cy = lo < hi ? (lo + hi) / 2 : clamp(a.y0 + (a.b0 + a.b1) / 2, b.y0 + 0.02, b.y1 - 0.02);
      const rx = cpx - b.p[0], ry = cy - b.p[1], rz = cpz - b.p[2], v = b.v, w = b.w, AN = 0.55;   // وجه المصدّ العريض يوزّع الصدمة: دوران أقل من صدمة نقطة
      const bvx = v[0] + (w[1] * rz - w[2] * ry), bvz = v[2] + (w[0] * ry - w[1] * rx);
      const vn = (a.vx - bvx) * nx + (a.vz - bvz) * nz;                 // سالب: يقترب منه
      const sh = b.im / (b.im + 1 / M);                                   // نصيب الجسم من الفصل بينهما (الخفيف يُزاح كله)
      b.p[0] -= nx * pen * sh; b.p[2] -= nz * pen * sh;
      const r = { dx: nx * pen * (1 - sh), dz: nz * pen * (1 - sh), jx: 0, jz: 0, cx: cpx, cz: cpz };
      if (vn < 0) {
        const K = 1 / M + this._k(b, rx, ry, rz, nx, 0, nz, AN), e = vn < -2 ? E_HIT : 0, J = -(1 + e) * vn / K;
        // الخفيف القصير يرتفع على مقدّمة السيارة المائلة فيطير؛ والثقيل ينزلق على الأرض
        const lift = 0.35 * clamp(1 - b.m / 250, 0, 1) * (b.y1 - a.y0 < 1.3 ? 1 : 0.3) * (0.75 + 0.5 * Math.random());
        let jx = -nx * J, jz = -nz * J; const jy = lift * J;
        // الاحتكاك في الصدمة المائلة: السيارة تجرّ الجسم معها جانباً
        const tvx = (a.vx - bvx) - vn * nx, tvz = (a.vz - bvz) - vn * nz, tv = Math.hypot(tvx, tvz);
        if (tv > 1e-4) { const kt = 1 / M + this._k(b, rx, ry, rz, tvx / tv, 0, tvz / tv, AN), jt = Math.min(tv / kt, MU_HIT * J); jx += tvx / tv * jt; jz += tvz / tv * jt; }
        this._imp(b, rx, ry, rz, jx, jy, jz, AN);
        const wl = Math.hypot(w[0], w[1], w[2]); if (wl > 22) { w[0] *= 22 / wl; w[1] *= 22 / wl; w[2] *= 22 / wl; }   // أقصى دوران بعد الصدمة: 3.5 دورات في الثانية
        r.jx = -jx; r.jz = -jz;                                             // الدفعة المعاكسة على السيارة
        r.hits = [{ e: b.e, J, vn: -vn, m: b.m, x: cpx, y: cy, z: cpz, dv: J / M }];   // الصدمة نفسها: قوّتها وسرعة الاقتراب، لصوتها وأثرها بحسب مادّة الجسم
      }
      b.awake = true; b.still = 0; this.moved.add(b.e); this._sync(b);
      if (!out) out = r; else { out.dx += r.dx; out.dz += r.dz; out.jx += r.jx; out.jz += r.jz; out.cx = r.cx; out.cz = r.cz; if (r.hits) out.hits = (out.hits || []).concat(r.hits); }
    }
    return out;
  }
}
