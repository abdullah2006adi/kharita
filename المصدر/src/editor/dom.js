// مساعدات إنشاء عناصر الواجهة
import { ICONS } from './icons.gen.js';

export const $ = (id) => document.getElementById(id);
export function icon(name, cls = '') { return `<svg class="ic ${cls}" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${ICONS[name] || ''}</svg>`; }
/** el('div', {class:'x', onclick:fn, html:'..'}, child, child...) */
export function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k]; if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v; else if (k === 'html') n.innerHTML = v; else if (k === 'text') n.textContent = v;
    else if (k === 'style') n.style.cssText = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'value') n.value = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}
export function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }

/** بطاقة قياس صغيرة بجانب المؤشّر أثناء السحب (tip() بلا نص يخفيها) */
export function tip(text, ev) {
  const t = $('tip'); if (!text) { t.style.display = 'none'; return; }
  t.textContent = text; t.style.display = 'block';
  if (ev) { t.style.left = Math.min(innerWidth - 150, ev.x + 18) + 'px'; t.style.top = Math.max(8, ev.y - 44) + 'px'; }
}
let toastT = 0;
export function toast(msg, kind = '') {
  const t = $('toast'); t.textContent = msg; t.className = 'show ' + kind;
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, kind === 'err' ? 6000 : 2600);
}
/** نافذة بسيطة. buttons: [{label, cls, fn}] — تعيد دالة الإغلاق */
export function modal(title, body, buttons = [], opts = {}) {
  const back = el('div', { class: 'modal-back' });
  const close = () => { back.remove(); if (opts.onclose) opts.onclose(); };
  const card = el('div', { class: 'modal ' + (opts.cls || ''), role: 'dialog', 'aria-label': title },
    el('div', { class: 'modal-head' }, el('h2', { text: title }), el('button', { class: 'xbtn', title: 'إغلاق', html: icon('x'), onclick: close })),
    el('div', { class: 'modal-body' }, body),
    buttons.length ? el('div', { class: 'modal-foot' }, buttons.map((b) => el('button', { class: 'btn ' + (b.cls || ''), onclick: () => { if (b.fn && b.fn() === false) return; close(); } }, b.label))) : null);
  back.append(card); back.addEventListener('pointerdown', (e) => { if (e.target === back && !opts.sticky) close(); });
  document.body.append(back);
  return close;
}
export function confirmBox(title, text, yes, fn) { modal(title, el('p', { text }), [{ label: yes, cls: 'danger', fn }, { label: 'إلغاء', cls: 'ghost' }]); }
