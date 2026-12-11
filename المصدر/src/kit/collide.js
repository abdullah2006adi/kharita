// الاصطدام والأرضية: يُبنى من الخريطة مرة واحدة ثم تسأله اللعبة كل إطار
import { Grid, clamp, DEG } from './util.js';
import { getPrefab, prefabInfo } from './prefabs.js';
import { getModel, modelSurface } from './models.js';
import { wallFrame } from './solids.js';
import { DECK_H, DECK_T, RAIL_H, RAIL_T } from './road.js';

const RAIL_MIN = 1.0;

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
      for (const lx of [H.x0, H.x0 + (H.nx - 1) * H.cs]) for (const lz of [H.z0, H.z0 + (H.nz - 1) * H.cs]) {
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
    for (const wl of map.walls) { const f = wallFrame(wl), y0 = (wl.y || 0) + w.footY('walls', wl); addBox(f.cx, f.cz, f.len / 2, wl.thick / 2, f.ang, y0, y0 + wl.height, { ref: wl }); }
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
    for (const r of map.roads) {                                   // أعمدة الجسر وعوارضها: تحت سطح الطريق نفسه (تصدّ من يمرّ تحته لا من يسير فوقه)
      const sh = w.shapeOf(r); if (!sh) continue;
      for (const p of sh.pillars) addCircle(p.x, p.z, p.r, p.y0, p.y1, { under: sh });
      for (const c of sh.caps || []) addBox(c.cx, c.cz, c.hw, c.hd, c.rot, c.y0, c.y1, { under: sh });
    }
    if (w.env.hasBorder) {
      const [sx, sz] = map.world.size, hx = sx / 2, hz = sz / 2, T = 3;
      addBox(0, hz + T, hx + 2 * T, T, 0, -5, 60, { border: true }); addBox(0, -hz - T, hx + 2 * T, T, 0, -5, 60, { border: true });
      addBox(hx + T, 0, T, hz + 2 * T, 0, -5, 60, { border: true }); addBox(-hx - T, 0, T, hz + 2 * T, 0, -5, 60, { border: true });
    }
    this.shapes = map.roads.map((r) => w.shapeOf(r)).filter(Boolean);
  }

  /** ارتفاع سطح المجسّم المستورد عند (x,z) في العالم، أو null خارجه (تداخل خطّي بين عقد الشبكة الموجودة) */
  _surfTop(it, x, z) {
    const H = it.H, dx = x - it.cx, dz = z - it.cz, lx = (dx * it.c - dz * it.s) / it.sx, lz = (dx * it.s + dz * it.c) / it.sz;
    const fx = (lx - H.x0) / H.cs, fz = (lz - H.z0) / H.cs;
    if (fx < -0.5 || fz < -0.5 || fx > H.nx - 0.5 || fz > H.nz - 0.5) return null;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j;
    let sum = 0, ws = 0;
    for (let q = 0; q < 4; q++) {
      const a = i + (q & 1), b = j + (q >> 1), wt = ((q & 1) ? u : 1 - u) * ((q >> 1) ? w : 1 - w);
      if (wt <= 0 || a < 0 || b < 0 || a >= H.nx || b >= H.nz) continue;
      const t = H.top[b * H.nx + a]; if (Number.isNaN(t)) continue;
      sum += t * wt; ws += wt;
    }
    return ws < 0.25 ? null : it.py + (sum / ws) * it.sy;
  }
  /** دفع الجسم a خارج ما يصدّه من المجسّم المستورد: فوق سطحه لا تصدّه إلا حافّة ترتفع أكثر مما يصعد،
   *  وتحت جزءٍ مرتفع منه (يمرّ تحته) تصدّه أرجله وما ينزل إلى مستواه، وخارجه تصدّه حوافّه */
  _surfPush(it, a) {
    const H = it.H, dx = a.x - it.cx, dz = a.z - it.cz, lx = (dx * it.c - dz * it.s) / it.sx, lz = (dx * it.s + dz * it.c) / it.sz;
    const rl = a.r / Math.min(it.sx, it.sz);
    const i0 = Math.max(0, Math.ceil((lx - rl - H.x0) / H.cs)), i1 = Math.min(H.nx - 1, Math.floor((lx + rl - H.x0) / H.cs));
    const j0 = Math.max(0, Math.ceil((lz - rl - H.z0) / H.cs)), j1 = Math.min(H.nz - 1, Math.floor((lz + rl - H.z0) / H.cs));
    if (i0 > i1 || j0 > j1) return null;
    const ct = this._surfTop(it, a.x, a.z), under = ct != null && ct > a.y + a.h;
    const base = ct != null && !under ? Math.max(a.y, ct) : a.y, yS = base + a.step, yH = base + a.h;   // فوق سطحه: يُقاس من السطح تحته فعلاً (منحنى المنحدر يسبق تقدير ارتفاع السيارة)
    let best = null;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * H.nx + i, t = H.top[k]; if (Number.isNaN(t)) continue;
      const top = it.py + t * it.sy, bot = it.py + H.bot[k] * it.sy;
      if (top <= yS || bot >= yH) continue;
      if (!under) {                                            // الحافّة المواجهة للجسم وحدها تصدّ: الفرق بين العقدة وجارتها من جهته
        const vx = lx - (H.x0 + i * H.cs), vz = lz - (H.z0 + j * H.cs), m = Math.max(Math.abs(vx), Math.abs(vz)) || 1;
        const a2 = i + Math.round(vx / m), b2 = j + Math.round(vz / m), q = a2 >= 0 && b2 >= 0 && a2 < H.nx && b2 < H.nz ? H.top[b2 * H.nx + a2] : NaN;
        if ((Number.isNaN(q) ? top - base : (t - q) * it.sy) < 0.3) continue;   // منحدر متّصل يُصعد (والحافّة البعيدة لا تصدّ من يأتيها من فوق السطح)
      }
      const LX = (H.x0 + i * H.cs) * it.sx, LZ = (H.z0 + j * H.cs) * it.sz, wx = it.cx + LX * it.c + LZ * it.s, wz = it.cz - LX * it.s + LZ * it.c;
      const ex = a.x - wx, ez = a.z - wz, d = Math.hypot(ex, ez); if (d >= a.r) continue;
      const pen = a.r - d;
      if (!best || pen > best.push) {
        let nx, nz;
        if (d > 1e-4) { nx = ex / d; nz = ez / d; } else { const q = Math.hypot(dx, dz) || 1; nx = dx / q; nz = dz / q; }
        best = { nx, nz, push: pen };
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
  floorY(x, z, yMax = Infinity, car = false) {
    let best = this.world.groundY(x, z, yMax);
    const cell = this.grid.at(x, z);
    if (cell) for (let i = 0; i < cell.length; i++) {
      const it = cell[i]; if (it.gone || it.border || it.under || (car && it.push)) continue;   // أعمدة الجسر وعوارضها تحت سطحه: ليست أرضاً يُوقف عليها
      if (it.t === 'surf') { const t = this._surfTop(it, x, z); if (t != null && t <= yMax && t > best) best = t; continue; }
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
      let moved = false;
      this.grid.each(a.x - a.r, a.z - a.r, a.x + a.r, a.z + a.r, (it) => {
        if (it.gone || it._p === this._stamp) return; it._p = this._stamp;
        if (a.y + a.h <= it.y0 || a.y >= it.y1) return;
        if (it.under && a.on === it.under && a.y > 1) return;     // من يسير فوق الجسر لا تصدمه أعمدته التي تحته (في المنحدر الحادّ يكون أخفض من رأس العمود القريب)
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
          const t = clamp(along / L, 0, 1), ry = y[i] + (y[j] - y[i]) * t;
          let beyond = 0, end = 0;
          if (!closed && i === 0 && along < 0) { beyond = -along; end = -1; } else if (!closed && i === segs - 1 && along > L) { beyond = along - L; end = 1; }
          const cxp = x[i] + ex * t, czp = z[i] + ez * t, d = end ? Math.max(Math.abs(lat), beyond) : Math.hypot(a.x - cxp, a.z - czp);
          // مع الطرق متعدّدة الطوابق نختار القطعة الأقرب عمودياً إلى مستوى الجسم
          const score = d + Math.abs(ry - a.y) * 0.02;
          if (score < bd) { bd = score; best = { tx, tz, lat, ry, beyond, end, d }; }
        }
        if (!best) continue;
        const top = best.ry + sh.lift, sgn = best.lat >= 0 ? 1 : -1, nx = best.tz * sgn, nz = -best.tx * sgn, al = Math.abs(best.lat);
        const along = a.on === sh && al < hw + 0.05;     // الجسم يسير على هذا الطريق نفسه: منحدره الصاعد أمامه طريقٌ لا جدار (والحاجز وحده يمنع السقوط)
        if (top <= a.y + a.step || along) {
          if (sh.rails && best.ry >= RAIL_MIN && a.y < top + RAIL_H - 0.05 && a.y > top - 1.5 && !best.end) {
            const lim = hw - RAIL_T - a.r;
            if (al < hw && al > lim && lim > 0) { const p = al - lim; a.x -= nx * p; a.z -= nz * p; moved = true; note(-nx, -nz, p, { rail: true }); }
            else if (al >= hw && al < hw + a.r) { const p = hw + a.r - al; a.x += nx * p; a.z += nz * p; moved = true; note(nx, nz, p, { rail: true }); }
          }
          continue;
        }
        const solid = best.ry < DECK_H ? a.y < top : (a.y + a.h > best.ry - DECK_T && a.y < top);
        if (!solid) continue;
        if (best.end) {
          if (al < hw + a.r * 0.5 && best.beyond < a.r) { const p = a.r - best.beyond; a.x += best.tx * best.end * p; a.z += best.tz * best.end * p; moved = true; note(best.tx * best.end, best.tz * best.end, p, { road: true }); }
        } else if (al < hw + a.r) { const p = hw + a.r - al; a.x += nx * p; a.z += nz * p; moved = true; note(nx, nz, p, { road: true }); }
      }
      if (!moved) break;
    }
    return hit;
  }

  /** يعيد الأجسام الخفيفة المصدومة إلى أماكنها */
  reset() { for (const it of this.items) it.gone = false; }
}
