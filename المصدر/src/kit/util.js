// أدوات مشتركة صغيرة يستعملها بنّاء الخرائط (المحرّر واللعبتان)
import * as THREE from 'three';

export const DEG = Math.PI / 180;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** طول المتجه. تُستعمل بدل Math.hypot في كل العدّة: تلك تحجز ذاكرة في كل نداء (قائمة أرقامها ونتيجتها)، وتُنادى آلاف المرات في كل صورة؛ وهذه تُدمج في موضعها فلا نداء ولا حجز */
export const hyp = (a, b) => Math.sqrt(a * a + b * b);
export const hyp3 = (a, b, c) => Math.sqrt(a * a + b * b + c * c);
export const lerp = (a, b, t) => a + (b - a) * t;
export const r2 = (v) => Math.round(v * 100) / 100;
export const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

const _colors = new Map();
/** لون THREE.Color من نص "#rrggbb" (مع تخزين مؤقت) */
export function color(c, fb = '#ffffff') {
  const k = typeof c === 'string' && c ? c : fb;
  let o = _colors.get(k);
  if (!o) {
    o = new THREE.Color();
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(k)) o.set(k); else o.set(fb);
    _colors.set(k, o);
  }
  return o;
}
export function shade(hex, k) {
  const c = color(hex).clone();
  if (k >= 1) c.lerp(new THREE.Color(1, 1, 1), k - 1); else c.multiplyScalar(k);
  return '#' + c.getHexString();
}

/** بنّاء شبكات بسيط: رباعيات ومثلثات مع ألوان رؤوس ومجموعات خامات */
export class MeshBuilder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.idx = []; this.groups = []; this._g = null; }
  material(i) {
    this._close();
    this._g = { start: this.idx.length, count: 0, materialIndex: i };
    this.groups.push(this._g);
    return this;
  }
  _close() { if (this._g) this._g.count = this.idx.length - this._g.start; }
  vert(x, y, z, nx, ny, nz, u, v, col) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v);
    if (col) this.c.push(col.r, col.g, col.b); else this.c.push(1, 1, 1);
    return this.p.length / 3 - 1;
  }
  /** رباعي a,b,c,d بعكس عقارب الساعة عند النظر من الأمام */
  quad(a, b, c, d, col, uvs) {
    let ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    let vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    let l = hyp3(nx, ny, nz);
    if (l < 1e-9) { // a,b,c على خط واحد: جرّب d
      vx = d[0] - a[0]; vy = d[1] - a[1]; vz = d[2] - a[2];
      nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx; l = hyp3(nx, ny, nz) || 1;
    }
    nx /= l; ny /= l; nz /= l;
    const U = uvs || [[0, 0], [1, 0], [1, 1], [0, 1]];
    const i0 = this.vert(a[0], a[1], a[2], nx, ny, nz, U[0][0], U[0][1], col);
    const i1 = this.vert(b[0], b[1], b[2], nx, ny, nz, U[1][0], U[1][1], col);
    const i2 = this.vert(c[0], c[1], c[2], nx, ny, nz, U[2][0], U[2][1], col);
    const i3 = this.vert(d[0], d[1], d[2], nx, ny, nz, U[3][0], U[3][1], col);
    this.idx.push(i0, i1, i2, i0, i2, i3);
  }
  tri(a, b, c, col, uvs) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = hyp3(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const U = uvs || [[0, 0], [1, 0], [0.5, 1]];
    const i0 = this.vert(a[0], a[1], a[2], nx, ny, nz, U[0][0], U[0][1], col);
    const i1 = this.vert(b[0], b[1], b[2], nx, ny, nz, U[1][0], U[1][1], col);
    const i2 = this.vert(c[0], c[1], c[2], nx, ny, nz, U[2][0], U[2][1], col);
    this.idx.push(i0, i1, i2);
  }
  /** صندوق محاذٍ للمحاور داخل إطار محلي (مركز القاعدة cx,y0,cz) مع دوران حول y */
  box(cx, y0, cz, w, h, d, rotY, col, topCol) {
    const s = Math.sin(rotY || 0), co = Math.cos(rotY || 0), hw = w / 2, hd = d / 2;
    const P = (lx, y, lz) => [cx + lx * co + lz * s, y, cz - lx * s + lz * co];
    const y1 = y0 + h;
    const a = P(-hw, y0, -hd), b = P(hw, y0, -hd), c = P(hw, y0, hd), e = P(-hw, y0, hd);
    const A = P(-hw, y1, -hd), B = P(hw, y1, -hd), C = P(hw, y1, hd), E = P(-hw, y1, hd);
    this.quad(e, c, C, E, col);   // +z
    this.quad(b, a, A, B, col);   // -z
    this.quad(c, b, B, C, col);   // +x
    this.quad(a, e, E, A, col);   // -x
    this.quad(E, C, B, A, topCol || col); // أعلى
  }
  get empty() { return this.idx.length === 0; }
  geometry() {
    this._close();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.idx);
    for (const gr of this.groups) if (gr.count > 0) g.addGroup(gr.start, gr.count, gr.materialIndex);
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** شبكة مكانية بسيطة لتسريع الاستعلامات */
export class Grid {
  constructor(cell = 16) { this.cell = cell; this.m = new Map(); }
  _k(i, j) { return (i + 32768) * 65536 + (j + 32768); }
  insert(item, x0, z0, x1, z1) {
    const c = this.cell;
    const i0 = Math.floor(x0 / c), i1 = Math.floor(x1 / c), j0 = Math.floor(z0 / c), j1 = Math.floor(z1 / c);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = this._k(i, j); let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(item);
    }
  }
  at(x, z) { return this.m.get(this._k(Math.floor(x / this.cell), Math.floor(z / this.cell))); }
  /** كل العناصر في المربع (قد تتكرر) */
  each(x0, z0, x1, z1, fn) {
    const c = this.cell;
    const i0 = Math.floor(x0 / c), i1 = Math.floor(x1 / c), j0 = Math.floor(z0 / c), j1 = Math.floor(z1 / c);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = this.m.get(this._k(i, j)); if (a) for (let q = 0; q < a.length; q++) fn(a[q]);
    }
  }
}

export function disposeObject(o) {
  if (!o) return;
  o.traverse((m) => {
    if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mt of mats) if (mt.userData && mt.userData.own) { if (mt.map && mt.map.userData.own) mt.map.dispose(); mt.dispose(); }
  });
  if (o.parent) o.parent.remove(o);
}
