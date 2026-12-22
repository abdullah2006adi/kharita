// إحداثيات موضع المؤشّر على طرف الشاشة: ليُعرف الموضع بدقّة حين تُرسل ملاحظة عن مكانٍ في الخريطة (اضغطها تُنسخ)
import { ed } from './core.js';
import { rayAt, surfaceHit } from './view.js';
import { el, toast } from './dom.js';

export function initCoords() {
  const box = el('div', { id: 'coords', title: 'موضع المؤشّر في الخريطة — اضغط لنسخه' });
  document.body.appendChild(box);
  const cv = ed.renderer ? ed.renderer.domElement : document.querySelector('canvas');
  let last = null, pend = null, raf = 0;
  const f = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const show = () => {
    raf = 0; if (!pend || !ed.map) return;
    let p = null; try { p = surfaceHit(rayAt(pend[0], pend[1])); } catch (er) { /* */ }
    if (!p) return;
    last = [p.x, p.y, p.z];
    const n = (v) => `<span class="n">${f(v)}</span>`;
    box.innerHTML = `س ${n(p.x)} <i>·</i> ع ${n(p.y)} <i>·</i> ص ${n(p.z)}`;
  };
  addEventListener('pointermove', (e) => {
    if (e.target !== cv || ed.playing || document.pointerLockElement) return;
    pend = [e.clientX, e.clientY]; if (!raf) raf = requestAnimationFrame(show);
  }, { passive: true });
  box.addEventListener('click', () => {
    if (!last) return;
    const t = `(${f(last[0])}, ${f(last[1])}, ${f(last[2])})`;
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('نُسخ الموضع: ' + t)).catch(() => toast('الموضع: ' + t));
  });
  box.textContent = 'حرّك المؤشّر على الخريطة';
  const sync = () => { box.style.display = ed.playing ? 'none' : ''; };
  ed.on && ed.on('play', sync); setInterval(sync, 1000);
}
