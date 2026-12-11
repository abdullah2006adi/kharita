// الخامات: صور حقيقية للأرض (photos.gen.js) وخامات مرسومة بالكود لبقية الأشياء
import * as THREE from 'three';
import { PHOTOS } from './photos.gen.js';

function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function rng(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function tex(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16;   // الأرض البعيدة تبقى حادّة (لا تتغبّش بزاوية النظر المائلة)
  return t;
}
const g255 = (v) => { v = Math.max(0, Math.min(255, v | 0)); return `rgb(${v},${v},${v})`; };
/** يرسم الشكل نفسه عند الحواف أيضاً ليتكرر النقش بلا فواصل */
function wrap(W, H, x, y, r, fn) {
  for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) {
    const X = x + ox, Y = y + oy;
    if (X + r < 0 || X - r > W || Y + r < 0 || Y - r > H) continue;
    fn(X, Y);
  }
}
function blotches(g, W, H, R, n, rMin, rMax, lo, hi, a) {
  for (let i = 0; i < n; i++) {
    const x = R() * W, y = R() * H, r = rMin + R() * (rMax - rMin), v = lo + R() * (hi - lo);
    wrap(W, H, x, y, r, (X, Y) => {
      const gr = g.createRadialGradient(X, Y, 0, X, Y, r);
      gr.addColorStop(0, `rgba(${v | 0},${v | 0},${v | 0},${a})`); gr.addColorStop(1, `rgba(${v | 0},${v | 0},${v | 0},0)`);
      g.fillStyle = gr; g.beginPath(); g.arc(X, Y, r, 0, 7); g.fill();
    });
  }
}
function dots(g, W, H, R, n, lo, hi, size) {
  for (let i = 0; i < n; i++) { g.fillStyle = g255(lo + R() * (hi - lo)); const s = size * (0.6 + R()); g.fillRect(R() * W, R() * H, s, s); }
}

const MAKE = {
  // أسفلت: حبيبات ناعمة
  speckle() {
    const [c, g] = mk(256, 256), R = rng(11);
    g.fillStyle = g255(226); g.fillRect(0, 0, 256, 256);
    blotches(g, 256, 256, R, 26, 20, 60, 190, 250, 0.35);
    dots(g, 256, 256, R, 5200, 150, 255, 1.5);
    dots(g, 256, 256, R, 500, 95, 140, 1.4);
    return tex(c);
  },
  grass() {
    const [c, g] = mk(256, 256), R = rng(23);
    g.fillStyle = g255(222); g.fillRect(0, 0, 256, 256);
    blotches(g, 256, 256, R, 44, 18, 62, 165, 255, 0.5);
    g.lineCap = 'round';
    for (let i = 0; i < 1700; i++) {
      const x = R() * 256, y = R() * 256, l = 2 + R() * 4, a = -1.2 - R() * 0.8;
      g.strokeStyle = g255(160 + R() * 95); g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    return tex(c);
  },
  sand() {
    const [c, g] = mk(256, 256), R = rng(37);
    g.fillStyle = g255(236); g.fillRect(0, 0, 256, 256);
    blotches(g, 256, 256, R, 26, 24, 70, 205, 255, 0.5);
    g.lineWidth = 2;
    for (let k = 0; k < 9; k++) {
      const y0 = (k + 0.5) * 256 / 9, ph = R() * 6;
      g.strokeStyle = `rgba(175,175,175,${0.28 + R() * 0.2})`; g.beginPath();
      for (let x = 0; x <= 256; x += 4) { const y = y0 + Math.sin(x / 256 * Math.PI * 4 + ph) * 5; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    dots(g, 256, 256, R, 1500, 190, 255, 1.2);
    return tex(c);
  },
  dirt() {
    const [c, g] = mk(256, 256), R = rng(41);
    g.fillStyle = g255(218); g.fillRect(0, 0, 256, 256);
    blotches(g, 256, 256, R, 50, 12, 52, 150, 250, 0.5);
    dots(g, 256, 256, R, 2600, 140, 255, 1.8);
    for (let i = 0; i < 70; i++) { const x = R() * 256, y = R() * 256, r = 1.5 + R() * 2.5; wrap(256, 256, x, y, r, (X, Y) => { g.fillStyle = g255(120 + R() * 60); g.beginPath(); g.ellipse(X, Y, r, r * 0.7, R() * 3, 0, 7); g.fill(); }); }
    return tex(c);
  },
  concrete() {
    const [c, g] = mk(256, 256), R = rng(53);
    g.fillStyle = g255(232); g.fillRect(0, 0, 256, 256);
    blotches(g, 256, 256, R, 22, 30, 80, 200, 255, 0.4);
    dots(g, 256, 256, R, 1800, 190, 250, 1.3);
    g.strokeStyle = 'rgba(120,120,120,.55)'; g.lineWidth = 2;
    for (const v of [1, 129]) { g.beginPath(); g.moveTo(v, 0); g.lineTo(v, 256); g.stroke(); g.beginPath(); g.moveTo(0, v); g.lineTo(256, v); g.stroke(); }
    return tex(c);
  },
  pavers() {
    const [c, g] = mk(256, 256), R = rng(59);
    g.fillStyle = g255(150); g.fillRect(0, 0, 256, 256);
    const bw = 64, bh = 32;
    for (let r = 0; r < 8; r++) for (let q = -1; q < 4; q++) {
      const x = q * bw + (r % 2 ? bw / 2 : 0), y = r * bh;
      g.fillStyle = g255(205 + R() * 50); g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
    }
    return tex(c);
  },
  water() {
    const [c, g] = mk(256, 256), R = rng(61);
    g.fillStyle = g255(214); g.fillRect(0, 0, 256, 256);
    blotches(g, 256, 256, R, 30, 20, 70, 170, 255, 0.45);
    g.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const x = R() * 256, y = R() * 256, l = 10 + R() * 22;
      wrap(256, 256, x, y, l, (X, Y) => { g.strokeStyle = `rgba(255,255,255,${0.35 + R() * 0.4})`; g.lineWidth = 1.2 + R(); g.beginPath(); g.moveTo(X - l / 2, Y); g.quadraticCurveTo(X, Y - 3 - R() * 3, X + l / 2, Y); g.stroke(); });
    }
    return tex(c);
  },
  // جدار أملس
  plain() {
    const [c, g] = mk(128, 128), R = rng(71);
    g.fillStyle = g255(240); g.fillRect(0, 0, 128, 128);
    blotches(g, 128, 128, R, 14, 14, 40, 215, 255, 0.4);
    dots(g, 128, 128, R, 500, 215, 255, 1.2);
    return tex(c);
  },
  // خانة واحدة: نافذة داخل جدار (تتكرر لكل طابق وكل فتحة)
  windows() {
    const [c, g] = mk(128, 128), R = rng(73);
    g.fillStyle = g255(240); g.fillRect(0, 0, 128, 128);
    dots(g, 128, 128, R, 300, 218, 255, 1.2);
    g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(0, 122, 128, 6); // خط الطابق
    g.fillStyle = g255(120); g.fillRect(30, 26, 68, 70);          // إطار
    const gr = g.createLinearGradient(0, 30, 0, 92); gr.addColorStop(0, '#5e7ea4'); gr.addColorStop(1, '#2a3c55');
    g.fillStyle = gr; g.fillRect(34, 30, 60, 62);
    g.fillStyle = 'rgba(255,255,255,.22)'; g.beginPath(); g.moveTo(34, 30); g.lineTo(62, 30); g.lineTo(40, 92); g.lineTo(34, 92); g.fill();
    g.fillStyle = g255(120); g.fillRect(62, 30, 4, 62);
    g.fillStyle = g255(205); g.fillRect(26, 96, 76, 6);           // عتبة
    return tex(c);
  },
  brick() {
    const [c, g] = mk(128, 128), R = rng(79);
    g.fillStyle = g255(196); g.fillRect(0, 0, 128, 128);
    const bw = 32, bh = 16;
    for (let r = 0; r < 8; r++) for (let q = -1; q < 5; q++) {
      const x = q * bw + (r % 2 ? bw / 2 : 0), y = r * bh;
      g.fillStyle = g255(212 + R() * 43); g.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
    }
    return tex(c);
  },
  wood() {
    const [c, g] = mk(128, 128), R = rng(83);
    for (let q = 0; q < 4; q++) {
      g.fillStyle = g255(215 + R() * 40); g.fillRect(q * 32, 0, 32, 128);
      for (let i = 0; i < 9; i++) { g.strokeStyle = `rgba(90,90,90,${0.12 + R() * 0.16})`; g.lineWidth = 1; const x = q * 32 + 3 + R() * 26; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 3, 40, x - 3, 90, x, 128); g.stroke(); }
      g.fillStyle = 'rgba(40,40,40,.45)'; g.fillRect(q * 32, 0, 1.5, 128);
    }
    return tex(c);
  },
  glass() {
    const [c, g] = mk(128, 128);
    g.fillStyle = g255(90); g.fillRect(0, 0, 128, 128);
    for (let r = 0; r < 2; r++) for (let q = 0; q < 2; q++) {
      const x = q * 64 + 3, y = r * 64 + 3;
      const gr = g.createLinearGradient(x, y, x + 58, y + 58); gr.addColorStop(0, '#eaf6ff'); gr.addColorStop(0.5, '#a9cdea'); gr.addColorStop(1, '#7fb0d8');
      g.fillStyle = gr; g.fillRect(x, y, 58, 58);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.moveTo(x, y + 58); g.lineTo(x + 20, y); g.lineTo(x + 34, y); g.lineTo(x + 14, y + 58); g.fill();
    }
    return tex(c);
  },
  // صاج متموّج (حاويات وهناجر)
  metal() {
    const [c, g] = mk(64, 64);
    for (let x = 0; x < 64; x++) { const v = 205 + Math.sin(x / 64 * Math.PI * 8) * 40; g.fillStyle = g255(v); g.fillRect(x, 0, 1, 64); }
    return tex(c);
  },
};

const cache = {};
export const TEXTURES = Object.keys(MAKE);
const _photoWait = new Set();
/** يُستدعى حين تنتهي صورة حقيقية من التحميل (ليعيد المحرّر الرسم) */
export function onPhotoLoad(fn) { _photoWait.add(fn); }
/** تُبلِّغ المنتظرين بأن صورة (من خارج هذا الملف، كصورة السماء) اكتمل تحميلها */
export function photoReady(name) { for (const f of _photoWait) f(name); }
function photo(name) {
  const img = new Image(), t = new THREE.Texture(img);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16;
  img.onload = () => { t.needsUpdate = true; for (const f of _photoWait) f(name); };
  img.src = PHOTOS[name];
  return t;
}
export function getTexture(name) {
  if (PHOTOS[name]) return cache[name] || (cache[name] = photo(name));
  if (!MAKE[name]) name = 'plain';
  return cache[name] || (cache[name] = MAKE[name]());
}

/** نقطة توهّج ناعمة (ظلال وهمية، أضواء) */
let _glow = null;
export function glowTexture() {
  if (_glow) return _glow;
  const [c, g] = mk(64, 64); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  _glow = new THREE.CanvasTexture(c); return _glow;
}

/** لوحة نصية (لوحات الإجابات واللافتات) بخط Cairo مثل اللعبة */
const _txt = new Map();
export function textTexture(text, bg = '#1f6fe0', fg = '#ffffff', ratio = 2.44) {
  const key = text + '|' + bg + '|' + fg + '|' + ratio;
  let t = _txt.get(key); if (t) return t;
  const W = 512, H = Math.round(W / ratio); const [c, g] = mk(W, H);
  const rad = Math.min(46, H * 0.18);
  g.fillStyle = bg; g.beginPath();
  if (g.roundRect) g.roundRect(5, 5, W - 10, H - 10, rad); else g.rect(5, 5, W - 10, H - 10);
  g.fill(); g.lineWidth = 8; g.strokeStyle = 'rgba(255,255,255,.9)'; g.stroke();
  g.fillStyle = fg; g.direction = 'rtl'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let fs = Math.round(H * 0.5); const font = (s) => `800 ${s}px Cairo, "Segoe UI", Tahoma, sans-serif`;
  g.font = font(fs); while (g.measureText(text).width > W - 60 && fs > 22) { fs -= 4; g.font = font(fs); }
  g.fillText(text, W / 2, H / 2 + 2);
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  _txt.set(key, t);
  if (_txt.size > 90) { const k0 = _txt.keys().next().value, old = _txt.get(k0); _txt.delete(k0); old.dispose(); } // الأقدم يُحرَّر (ويُعاد رفعه تلقائياً إن لزم)
  return t;
}
