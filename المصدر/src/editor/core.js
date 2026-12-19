// الحالة المشتركة للمحرّر
export const ed = {
  version: '1.0',
  map: null, mapId: null, world: null,
  tool: null, tools: {},
  sel: null, selKind: null, selPoint: -1,
  selPts: [],             // نقاط الطريق أو النفق المحدَّدة معاً (بالضغط عليها مع Ctrl، أو من قائمة النقاط): أرقامها، وselPoint آخرها
  group: [],              // التحديد المتعدّد: [{ e, kind }] (عنصران فأكثر)، وحينها لا يكون ed.sel
  opts: { snap: true, grid: 1 },
  defaults: {
    road: { type: 'asphalt', width: 12, lanes: 1, center: 'dash' },
    building: { shape: 'box', style: 'windows', roof: 'flat', color: '#d8c7a6', height: 9 },
    wall: { height: 3, thick: 0.4, color: '#c9c3b6', style: 'plain' },
    tunnel: { height: 6.8, thick: 13.2, floor: 'asphalt' },
    area: { type: 'grass', shape: 'rect' },
    relief: { shape: 'circle', height: 10 },
    object: { type: 'palm' },
    marker: { type: 'start' },
    paint: '#e23b3b',
    erase: { size: 4 },      // حجم فرشاة الممحاة بالدرجات (الدرجة 6 بكسل من نصف قطرها على الشاشة)
    scale: {},
  },
  playing: false, keys: {}, touch: false,
  _dirty: true, _ls: {},
  on(ev, fn) { (this._ls[ev] || (this._ls[ev] = [])).push(fn); },
  emit(ev, a, b) { for (const fn of this._ls[ev] || []) fn(a, b); },
  invalidate() { this._dirty = true; },
};
/** تقريب إلى الشبكة عند تفعيل الالتصاق */
export const snap = (v, step) => (ed.opts.snap ? Math.round(v / (step || ed.opts.grid)) * (step || ed.opts.grid) : v);
export const snapAngle = (deg) => (ed.opts.snap ? Math.round(deg / 15) * 15 : Math.round(deg));

export const PALETTE = ['#e23b3b', '#ff6a13', '#f2b23a', '#f7e15a', '#57b15a', '#2e8b6f', '#2f8fd0', '#1f6fe0', '#7b3fe4', '#e85d9c',
  '#8a1538', '#8a6a45', '#d8c7a6', '#f4f4f2', '#b9b9b3', '#6b7078', '#3b3f45', '#16181c'];
