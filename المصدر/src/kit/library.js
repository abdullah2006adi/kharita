// مكتبة الأجسام الجاهزة — كل جسم «وصفة» من أجزاء بسيطة.
// لإضافة جسم جديد: أضف مدخلاً هنا (أو أرسله كملف «حزمة أجسام» يُسحب إلى المحرّر).
// الجزء: shape = box | cyl | cone | sphere | ball | dome | torus | wedge | roof | panel
//   pos = مركز قاعدة الجزء [x,y,z] · rot = [x,y,z] بالدرجات (يُمال حول x ثم يُدار حول y)
//   size/radius/height بالمتر · color · tint:true (يأخذ لون النسخة) · glow:true (مضيء)
//   ring:n (تكرار دائري حول المحور) · mirror:"x"|"z"|"xz" · text:true (لوحة تحمل نصاً) · solid:true (هذا الجزء فقط يصدّ)
// الجسم: name · group · hit = solid | push | none · hitRadius · surface = wedge | flat · tint (اللون الافتراضي) · text

export const GROUPS = {
  nature: { name: 'طبيعة' },
  road: { name: 'طريق' },
  cover: { name: 'سواتر' },
  town: { name: 'مدينة' },
};

export const LIBRARY = {
  // ---------- طبيعة ----------
  tree: { name: 'شجرة', group: 'nature', hitRadius: 0.4, parts: [
    { shape: 'cyl', radius: [0.22, 0.34], height: 2.6, sides: 8, color: '#7d5a3c' },
    { shape: 'sphere', radius: 1.9, squash: [1, 0.85, 1], pos: [0, 2.0, 0], color: '#3f9b46' },
    { shape: 'sphere', radius: 1.3, pos: [0.95, 3.2, 0.3], color: '#57b15a' },
    { shape: 'sphere', radius: 1.2, pos: [-0.85, 3.4, -0.5], color: '#2f8438' },
    { shape: 'sphere', radius: 1.1, pos: [0.1, 4.2, 0.2], color: '#4aa64f' }] },
  palm: { name: 'نخلة', group: 'nature', hitRadius: 0.32, parts: [
    { shape: 'cyl', radius: [0.21, 0.32], height: 2.5, sides: 8, color: '#8b6b47' },
    { shape: 'cyl', radius: [0.19, 0.21], height: 2.4, sides: 8, pos: [0, 2.5, 0], color: '#7c5e3e' },
    { shape: 'cyl', radius: [0.17, 0.19], height: 2.2, sides: 8, pos: [0, 4.9, 0], color: '#8b6b47' },
    { shape: 'sphere', radius: 0.42, pos: [0, 6.75, 0], color: '#6f7d3a' },
    { shape: 'cone', radius: 0.5, height: 3.6, sides: 5, squash: [1, 1, 0.16], pos: [0, 7.15, 0], rot: [108, 0, 0], ring: 9, color: '#2f8f3a' },
    { shape: 'cone', radius: 0.42, height: 2.9, sides: 5, squash: [1, 1, 0.16], pos: [0, 7.3, 0], rot: [68, 0, 0], ring: 6, ringStart: 30, color: '#44a84c' },
    { shape: 'sphere', radius: 0.2, pos: [0.34, 6.5, 0], ring: 4, ringStart: 20, detail: 0, color: '#c9772b' }] },
  pine: { name: 'صنوبر', group: 'nature', hitRadius: 0.35, parts: [
    { shape: 'cyl', radius: [0.16, 0.24], height: 1.4, sides: 8, color: '#6e4f33' },
    { shape: 'cone', radius: 1.7, height: 2.4, sides: 9, pos: [0, 1.1, 0], color: '#2d6e3e' },
    { shape: 'cone', radius: 1.3, height: 2.1, sides: 9, pos: [0, 2.5, 0], color: '#357a45' },
    { shape: 'cone', radius: 0.9, height: 1.9, sides: 9, pos: [0, 3.8, 0], color: '#3f8a4e' }] },
  bush: { name: 'شجيرة', group: 'nature', hit: 'none', parts: [
    { shape: 'sphere', radius: 0.8, squash: [1.2, 0.8, 1.1], color: '#4a9e4a' },
    { shape: 'sphere', radius: 0.6, pos: [0.65, 0.05, 0.3], color: '#5cb85c' },
    { shape: 'sphere', radius: 0.55, pos: [-0.55, 0.1, -0.3], color: '#3b8a3e' }] },
  rock: { name: 'صخرة', group: 'nature', hitRadius: 1.1, parts: [
    { shape: 'sphere', radius: 1, detail: 0, squash: [1.3, 0.75, 1], rot: [0, 25, 0], color: '#8d8f8c' },
    { shape: 'sphere', radius: 0.5, detail: 0, squash: [1.1, 0.8, 1], pos: [1.0, 0, 0.45], color: '#a2a4a0' }] },

  // ---------- طريق ----------
  cone: { name: 'قمع', group: 'road', hit: 'push', parts: [
    { shape: 'box', size: [0.5, 0.05, 0.5], color: '#26272b' },
    { shape: 'cyl', radius: [0.04, 0.2], height: 0.7, pos: [0, 0.05, 0], color: '#ff6a13' },
    { shape: 'cyl', radius: [0.112, 0.146], height: 0.14, pos: [0, 0.29, 0], color: '#f7f7f5' }] },
  barrier: { name: 'حاجز خرساني', group: 'road', parts: [
    { shape: 'box', size: [2.6, 0.28, 0.62], color: '#b4b2aa' },
    { shape: 'box', size: [2.6, 0.3, 0.4], pos: [0, 0.28, 0], color: '#c2c0b8' },
    { shape: 'box', size: [2.6, 0.3, 0.24], pos: [0, 0.58, 0], color: '#cfcdc5' }] },
  barrier_rw: { name: 'حاجز أحمر وأبيض', group: 'road', hit: 'push', parts: [
    { shape: 'box', size: [0.55, 0.9, 0.45], pos: [-0.825, 0, 0], color: '#e23b3b' },
    { shape: 'box', size: [0.55, 0.9, 0.45], pos: [-0.275, 0, 0], color: '#f4f4f2' },
    { shape: 'box', size: [0.55, 0.9, 0.45], pos: [0.275, 0, 0], color: '#e23b3b' },
    { shape: 'box', size: [0.55, 0.9, 0.45], pos: [0.825, 0, 0], color: '#f4f4f2' },
    { shape: 'box', size: [2.3, 0.1, 0.6], color: '#3a3c40' }] },
  tires: { name: 'إطارات', group: 'road', hit: 'push', parts: [
    { shape: 'torus', radius: 0.36, tube: 0.15, color: '#232427' },
    { shape: 'torus', radius: 0.36, tube: 0.15, pos: [0, 0.28, 0], color: '#2b2c30' },
    { shape: 'torus', radius: 0.36, tube: 0.15, pos: [0, 0.56, 0], color: '#232427' }] },
  lamp: { name: 'عمود إنارة', group: 'road', hitRadius: 0.16, parts: [
    { shape: 'cyl', radius: 0.2, height: 0.35, sides: 8, color: '#4a4e55' },
    { shape: 'cyl', radius: [0.07, 0.11], height: 7, sides: 8, color: '#6b7078' },
    { shape: 'box', size: [1.7, 0.1, 0.1], pos: [0.8, 6.9, 0], color: '#6b7078' },
    { shape: 'box', size: [0.75, 0.14, 0.34], pos: [1.3, 6.76, 0], color: '#3b3f45' },
    { shape: 'box', size: [0.62, 0.04, 0.26], pos: [1.3, 6.72, 0], glow: true, color: '#fff3c4' }] },
  traffic_light: { name: 'إشارة مرور', group: 'road', hitRadius: 0.14, parts: [
    { shape: 'cyl', radius: 0.08, height: 3.3, sides: 8, color: '#3b3f45' },
    { shape: 'box', size: [0.38, 1.05, 0.3], pos: [0, 3.3, 0], color: '#1f2226' },
    { shape: 'ball', radius: 0.11, pos: [0, 4.0, 0.1], glow: true, color: '#ff4133' },
    { shape: 'ball', radius: 0.11, pos: [0, 3.7, 0.1], glow: true, color: '#ffc531' },
    { shape: 'ball', radius: 0.11, pos: [0, 3.4, 0.1], glow: true, color: '#3ddc65' }] },
  sign: { name: 'لوحة', group: 'road', hitRadius: 0.1, text: 'لوحة', parts: [
    { shape: 'cyl', radius: 0.05, height: 2.1, sides: 8, color: '#8f949c' },
    { shape: 'panel', size: [1.8, 0.75], pos: [0, 1.9, 0], color: '#1f6fe0', text: true }] },
  arrow_sign: { name: 'سهم منعطف', group: 'road', parts: [
    { shape: 'cyl', radius: 0.05, height: 1.0, sides: 6, pos: [0.9, 0, 0], mirror: 'x', color: '#8f949c' },
    { shape: 'panel', size: [2.4, 0.8], pos: [0, 0.9, 0], color: '#d92f2f' },
    { shape: 'box', size: [0.1, 0.36, 0.1], pos: [-0.5, 1.3, 0], rot: [0, 0, 45], color: '#ffffff' },
    { shape: 'box', size: [0.1, 0.36, 0.1], pos: [-0.5, 1.3, 0], rot: [0, 0, 135], color: '#ffffff' },
    { shape: 'box', size: [0.1, 0.36, 0.1], pos: [0.2, 1.3, 0], rot: [0, 0, 45], color: '#ffffff' },
    { shape: 'box', size: [0.1, 0.36, 0.1], pos: [0.2, 1.3, 0], rot: [0, 0, 135], color: '#ffffff' },
    { shape: 'box', size: [0.1, 0.36, 0.1], pos: [0.9, 1.3, 0], rot: [0, 0, 45], color: '#ffffff' },
    { shape: 'box', size: [0.1, 0.36, 0.1], pos: [0.9, 1.3, 0], rot: [0, 0, 135], color: '#ffffff' }] },
  billboard: { name: 'لوحة إعلانات', group: 'road', text: 'مرحباً', parts: [
    { shape: 'cyl', radius: 0.13, height: 3.8, sides: 8, pos: [2.1, 0, 0], mirror: 'x', color: '#6b7078', solid: true },
    { shape: 'panel', size: [6, 2.6], depth: 0.2, pos: [0, 3.6, 0], color: '#1f6fe0', text: true }] },
  ramp: { name: 'منحدر قفز', group: 'road', surface: 'wedge', tint: '#f2b23a', parts: [
    { shape: 'wedge', size: [4, 1.3, 5], tint: true },
    { shape: 'box', size: [4.1, 0.08, 0.3], pos: [0, 0, -2.45], color: '#2b2d31' }] },
  ramp_big: { name: 'منحدر كبير', group: 'road', surface: 'wedge', tint: '#e2573a', parts: [
    { shape: 'wedge', size: [7, 2.6, 10], tint: true },
    { shape: 'box', size: [7.1, 0.1, 0.4], pos: [0, 0, -4.9], color: '#2b2d31' }] },
  arch: { name: 'قوس البداية', group: 'road', tint: '#e23b3b', text: 'البداية', parts: [
    { shape: 'box', size: [0.7, 5.6, 0.7], pos: [7.5, 0, 0], mirror: 'x', tint: true, solid: true },
    { shape: 'box', size: [1.1, 0.3, 1.1], pos: [7.5, 0, 0], mirror: 'x', color: '#2b2d31' },
    { shape: 'panel', size: [15.7, 1.4], depth: 0.5, pos: [0, 4.4, 0], color: '#16181c', text: true }] },
  fence: { name: 'سياج', group: 'road', parts: [
    { shape: 'cyl', radius: 0.06, height: 1.5, sides: 6, pos: [1.5, 0, 0], mirror: 'x', color: '#7a7f87' },
    { shape: 'cyl', radius: 0.06, height: 1.5, sides: 6, color: '#7a7f87' },
    { shape: 'box', size: [3.1, 0.07, 0.05], pos: [0, 0.45, 0], color: '#9aa0a8' },
    { shape: 'box', size: [3.1, 0.07, 0.05], pos: [0, 0.92, 0], color: '#9aa0a8' },
    { shape: 'box', size: [3.1, 0.07, 0.05], pos: [0, 1.38, 0], color: '#9aa0a8' }] },
  bollard: { name: 'عمود قصير', group: 'road', hitRadius: 0.15, parts: [
    { shape: 'cyl', radius: 0.12, height: 0.9, sides: 10, color: '#f2c230' },
    { shape: 'cyl', radius: 0.125, height: 0.16, sides: 10, pos: [0, 0.52, 0], color: '#26272b' },
    { shape: 'dome', radius: 0.12, pos: [0, 0.9, 0], color: '#f2c230' }] },
  hay: { name: 'بالة قش', group: 'road', hit: 'push', parts: [
    { shape: 'cyl', radius: 0.62, height: 1.25, sides: 14, pos: [0.625, 0.62, 0], rot: [0, 0, 90], color: '#d9b44a' },
    { shape: 'cyl', radius: 0.635, height: 0.07, sides: 14, pos: [0.3, 0.62, 0], rot: [0, 0, 90], color: '#b88f2f' },
    { shape: 'cyl', radius: 0.635, height: 0.07, sides: 14, pos: [-0.23, 0.62, 0], rot: [0, 0, 90], color: '#b88f2f' }] },

  // ---------- سواتر ----------
  crate: { name: 'صندوق', group: 'cover', hit: 'push', surface: 'flat', parts: [
    { shape: 'box', size: [1, 1, 1], color: '#b98a52' },
    { shape: 'box', size: [0.12, 1.02, 0.12], pos: [0.46, 0, 0.46], mirror: 'xz', color: '#8f6638' },
    { shape: 'box', size: [1.04, 0.1, 1.04], color: '#8f6638' },
    { shape: 'box', size: [1.04, 0.1, 1.04], pos: [0, 0.92, 0], color: '#8f6638' }] },
  crate_big: { name: 'صندوق كبير', group: 'cover', surface: 'flat', parts: [
    { shape: 'box', size: [2, 2, 2], color: '#a67c48' },
    { shape: 'box', size: [0.2, 2.03, 0.2], pos: [0.93, 0, 0.93], mirror: 'xz', color: '#7d5a31' },
    { shape: 'box', size: [2.06, 0.18, 2.06], color: '#7d5a31' },
    { shape: 'box', size: [2.06, 0.18, 2.06], pos: [0, 1.85, 0], color: '#7d5a31' },
    { shape: 'box', size: [0.16, 2.5, 0.05], pos: [0.75, 0.2, 1.01], rot: [0, 0, 39], color: '#7d5a31' },
    { shape: 'box', size: [0.16, 2.5, 0.05], pos: [-0.75, 0.2, -1.01], rot: [0, 0, -39], color: '#7d5a31' }] },
  barrel: { name: 'برميل', group: 'cover', hit: 'push', tint: '#2f6fd0', parts: [
    { shape: 'cyl', radius: 0.42, height: 1.15, sides: 14, tint: true },
    { shape: 'cyl', radius: 0.445, height: 0.06, sides: 14, pos: [0, 0.3, 0], color: '#2b2d31' },
    { shape: 'cyl', radius: 0.445, height: 0.06, sides: 14, pos: [0, 0.8, 0], color: '#2b2d31' },
    { shape: 'cyl', radius: 0.38, height: 0.03, sides: 14, pos: [0, 1.14, 0], tint: true, shade: 0.6 }] },
  sandbags: { name: 'أكياس رمل', group: 'cover', parts: [
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [-1.38, 0, 0], color: '#bfa77a' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [-0.69, 0, 0], color: '#b39a6c' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], color: '#bfa77a' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [0.69, 0, 0], color: '#b39a6c' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [1.38, 0, 0], color: '#bfa77a' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [-1.03, 0.24, 0], color: '#c8b084' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [-0.34, 0.24, 0], color: '#bfa77a' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [0.34, 0.24, 0], color: '#c8b084' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [1.03, 0.24, 0], color: '#bfa77a' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [-0.69, 0.48, 0], color: '#b39a6c' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [0, 0.48, 0], color: '#c8b084' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [0.69, 0.48, 0], color: '#b39a6c' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [-0.34, 0.72, 0], color: '#bfa77a' },
    { shape: 'sphere', radius: 0.32, squash: [1.12, 0.42, 0.72], pos: [0.34, 0.72, 0], color: '#c8b084' }] },
  container: { name: 'حاوية', group: 'cover', surface: 'flat', tint: '#c0392b', parts: [
    { shape: 'box', size: [2.44, 2.6, 6.06], tint: true },
    { shape: 'box', size: [0.07, 2.3, 0.2], pos: [1.23, 0.15, -2.6], mirror: 'x', tint: true, shade: 0.8 },
    { shape: 'box', size: [0.07, 2.3, 0.2], pos: [1.23, 0.15, -2.02], mirror: 'x', tint: true, shade: 0.8 },
    { shape: 'box', size: [0.07, 2.3, 0.2], pos: [1.23, 0.15, -1.44], mirror: 'x', tint: true, shade: 0.8 },
    { shape: 'box', size: [0.07, 2.3, 0.2], pos: [1.23, 0.15, -0.86], mirror: 'x', tint: true, shade: 0.8 },
    { shape: 'box', size: [0.07, 2.3, 0.2], pos: [1.23, 0.15, -0.28], mirror: 'x', tint: true, shade: 0.8 },
    { shape: 'box', size: [0.07, 2.3, 0.2], pos: [1.23, 0.15, 0.3], mirror: 'x', tint: true, shade: 0.8 },
    { shape: 'box', size: [0.07, 2.3, 0.2], pos: [1.23, 0.15, 0.88], mirror: 'x', tint: true, shade: 0.8 },
    { shape: 'box', size: [0.07, 2.3, 0.2], pos: [1.23, 0.15, 1.46], mirror: 'x', tint: true, shade: 0.8 },
    { shape: 'box', size: [0.07, 2.3, 0.2], pos: [1.23, 0.15, 2.04], mirror: 'x', tint: true, shade: 0.8 },
    { shape: 'box', size: [0.07, 2.3, 0.2], pos: [1.23, 0.15, 2.62], mirror: 'x', tint: true, shade: 0.8 },
    { shape: 'box', size: [1.12, 2.36, 0.05], pos: [0.58, 0.12, 3.04], mirror: 'x', tint: true, shade: 0.85 },
    { shape: 'cyl', radius: 0.035, height: 2.3, sides: 6, pos: [0.3, 0.15, 3.09], mirror: 'x', color: '#d8dade' },
    { shape: 'cyl', radius: 0.035, height: 2.3, sides: 6, pos: [0.88, 0.15, 3.09], mirror: 'x', color: '#d8dade' }] },
  concrete_block: { name: 'بلوكة', group: 'cover', surface: 'flat', parts: [
    { shape: 'box', size: [1.4, 1.2, 1.4], color: '#b5b3ab' },
    { shape: 'box', size: [1.2, 0.07, 1.2], pos: [0, 1.2, 0], color: '#c6c4bc' },
    { shape: 'box', size: [1.42, 0.14, 1.42], pos: [0, 0.45, 0], color: '#f2c230' }] },
  tcover: { name: 'ساتر عالٍ', group: 'cover', parts: [
    { shape: 'box', size: [3, 0.3, 1.1], color: '#a3a199' },
    { shape: 'box', size: [3, 2.2, 0.32], pos: [0, 0.3, 0], color: '#b7b5ad' }] },
  watchtower: { name: 'برج مراقبة', group: 'cover', parts: [
    { shape: 'box', size: [0.26, 5, 0.26], pos: [1.3, 0, 1.3], mirror: 'xz', color: '#6e5437', solid: true },
    { shape: 'box', size: [3.4, 0.25, 3.4], pos: [0, 5, 0], color: '#8a6a45' },
    { shape: 'box', size: [3.4, 0.9, 0.1], pos: [0, 5.25, 1.65], mirror: 'z', color: '#7a5c3a' },
    { shape: 'box', size: [0.1, 0.9, 3.4], pos: [1.65, 5.25, 0], mirror: 'x', color: '#7a5c3a' },
    { shape: 'box', size: [0.14, 2.2, 0.14], pos: [1.6, 5.25, 1.6], mirror: 'xz', color: '#6e5437' },
    { shape: 'roof', size: [4.2, 1.2, 4.2], pos: [0, 7.45, 0], color: '#5b6b3a' },
    { shape: 'box', size: [0.08, 5.4, 0.08], pos: [-1.3, 0, 1.3], rot: [0, 0, -27], color: '#5a4530' },
    { shape: 'box', size: [0.08, 5.4, 0.08], pos: [1.3, 0, -1.3], rot: [0, 0, 27], color: '#5a4530' }] },
  tent: { name: 'خيمة', group: 'cover', tint: '#6b7a4a', parts: [
    { shape: 'roof', size: [5, 2.4, 4], rot: [0, 90, 0], tint: true }] },

  // ---------- مدينة ----------
  car: { name: 'سيارة واقفة', group: 'town', tint: '#d83a3a', parts: [
    { shape: 'box', size: [1.8, 0.55, 4.3], pos: [0, 0.3, 0], tint: true },
    { shape: 'box', size: [1.58, 0.52, 2.1], pos: [0, 0.85, -0.25], color: '#22303f' },
    { shape: 'box', size: [1.62, 0.07, 1.9], pos: [0, 1.36, -0.25], tint: true },
    { shape: 'cyl', radius: 0.34, height: 0.24, sides: 14, pos: [0.92, 0.34, 1.35], rot: [0, 0, 90], mirror: 'xz', color: '#1c1d20' },
    { shape: 'cyl', radius: 0.18, height: 0.25, sides: 10, pos: [0.925, 0.34, 1.35], rot: [0, 0, 90], mirror: 'xz', color: '#bfc3c9' },
    { shape: 'box', size: [0.42, 0.14, 0.05], pos: [0.6, 0.6, 2.15], mirror: 'x', glow: true, color: '#fff6d0' },
    { shape: 'box', size: [0.42, 0.12, 0.05], pos: [0.6, 0.62, -2.15], mirror: 'x', glow: true, color: '#ff3b30' }] },
  bench: { name: 'مقعد', group: 'town', parts: [
    { shape: 'box', size: [1.8, 0.08, 0.5], pos: [0, 0.45, 0], color: '#9b6b3f' },
    { shape: 'box', size: [1.8, 0.5, 0.06], pos: [0, 0.5, -0.24], rot: [-12, 0, 0], color: '#9b6b3f' },
    { shape: 'box', size: [0.08, 0.45, 0.46], pos: [0.8, 0, 0], mirror: 'x', color: '#3b3f45' }] },
  bin: { name: 'سلة مهملات', group: 'town', hit: 'push', tint: '#2e8b57', parts: [
    { shape: 'cyl', radius: [0.3, 0.25], height: 0.85, sides: 10, tint: true },
    { shape: 'cyl', radius: 0.32, height: 0.06, sides: 10, pos: [0, 0.85, 0], color: '#26272b' }] },
  flag: { name: 'علم', group: 'town', hitRadius: 0.1, tint: '#8a1538', parts: [
    { shape: 'cyl', radius: 0.05, height: 6, sides: 8, color: '#c0c4ca' },
    { shape: 'ball', radius: 0.09, pos: [0, 6, 0], color: '#d4af37' },
    { shape: 'box', size: [1.5, 1.1, 0.03], pos: [1.3, 4.8, 0], tint: true },
    { shape: 'box', size: [0.5, 1.1, 0.035], pos: [0.3, 4.8, 0], color: '#ffffff' }] },
  minaret: { name: 'مئذنة', group: 'town', hitRadius: 1.3, parts: [
    { shape: 'box', size: [2.3, 3, 2.3], color: '#e9e2d0' },
    { shape: 'cyl', radius: [0.75, 0.92], height: 8.6, pos: [0, 3, 0], color: '#f0eadb' },
    { shape: 'cyl', radius: [1.35, 1.0], height: 0.35, pos: [0, 11.5, 0], color: '#d8ceb6' },
    { shape: 'cyl', radius: 1.3, height: 0.5, sides: 12, pos: [0, 11.85, 0], color: '#e2d9c3' },
    { shape: 'cyl', radius: 0.6, height: 2.8, pos: [0, 11.85, 0], color: '#f0eadb' },
    { shape: 'cone', radius: 0.82, height: 2.3, pos: [0, 14.6, 0], color: '#2e8b6f' },
    { shape: 'cyl', radius: 0.03, height: 0.7, sides: 6, pos: [0, 16.8, 0], color: '#d4af37' },
    { shape: 'ball', radius: 0.16, pos: [0, 17.3, 0], color: '#d4af37' }] },
  stairs: { name: 'درج', group: 'town', surface: 'wedge', parts: [
    { shape: 'box', size: [2, 0.25, 0.4], pos: [0, 0, -1.0], color: '#b9b6ad' },
    { shape: 'box', size: [2, 0.5, 0.4], pos: [0, 0, -0.6], color: '#c2bfb6' },
    { shape: 'box', size: [2, 0.75, 0.4], pos: [0, 0, -0.2], color: '#b9b6ad' },
    { shape: 'box', size: [2, 1.0, 0.4], pos: [0, 0, 0.2], color: '#c2bfb6' },
    { shape: 'box', size: [2, 1.25, 0.4], pos: [0, 0, 0.6], color: '#b9b6ad' },
    { shape: 'box', size: [2, 1.5, 0.4], pos: [0, 0, 1.0], color: '#c2bfb6' }] },
};
