// عناصر تحكّم كبيرة وبسيطة تُبنى من وصف: خيارات، ألوان، زائد/ناقص، أزرار
import { el, icon, clear } from './dom.js';
import { PALETTE } from './core.js';
import { r2 } from '../kit/index.js';

/** قائمة صغيرة فوق الشريحة: خياران أو أكثر (مثل: مساحة · طريق) */
let menu = null;
function closeMenu() { if (menu) { menu.remove(); menu = null; removeEventListener('pointerdown', outside, true); } }
addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu) closeMenu(); }, true);
// الضغط خارج القائمة يغلقها فقط، ولا يصل إلى العالم (فلا يرسم شيئاً)
function outside(e) { if (menu && !menu.contains(e.target)) { e.stopPropagation(); e.preventDefault(); closeMenu(); } }
function choose(anchor, items, done) {
  closeMenu();
  menu = el('div', { class: 'cmenu' }, ...items.map((it) => el('button', { class: 'cm', onclick: () => { closeMenu(); it.fn(); done(true); } }, el('span', { html: icon(it.icon) }), it.label)));
  document.body.append(menu);
  const r = anchor.getBoundingClientRect(), mr = menu.getBoundingClientRect();
  menu.style.left = Math.max(6, Math.min(innerWidth - mr.width - 6, r.left + r.width / 2 - mr.width / 2)) + 'px';
  menu.style.top = Math.max(6, r.top - mr.height - 8) + 'px';
  addEventListener('pointerdown', outside, true);   // ضغطة الفتح انتهت قبل هذا، فلا تُغلقها
}
function group(label, node) { return el('div', { class: 'ctl' }, label ? el('span', { class: 'ctl-l', text: label }) : null, node); }

/** يرسم قائمة عناصر التحكّم داخل الحاوية. done(): يُنادى بعد أي تغيير نهائي */
export function renderControls(host, specs, done) {
  clear(host);
  for (const s of specs) {
    if (!s) continue;
    if (s.t === 'sep') { host.append(el('span', { class: 'sep' })); continue; }
    if (s.t === 'label') { host.append(el('div', { class: 'ctl-name' }, s.icon ? el('span', { html: icon(s.icon) }) : null, s.text)); continue; }
    if (s.t === 'chips') {
      const cur = s.get(), box = el('div', { class: 'chips' + (s.options.length > 8 ? ' many' : '') });
      for (const o of s.options) {
        box.append(el('button', { class: 'chip' + (o.id === cur ? ' on' : ''), title: o.name, onclick: (ev) => { if (s.choices) { choose(ev.currentTarget, s.choices(o), done); return; } s.set(o.id); done(true); } },
          o.img ? el('img', { class: 'thumb', src: o.img, alt: '' }) : o.color ? el('i', { class: 'dot', style: 'background:' + o.color }) : null, o.icon ? el('span', { html: icon(o.icon) }) : null, o.name));
      }
      host.append(group(s.label, box)); continue;
    }
    if (s.t === 'colors') {
      const cur = (s.get() || '').toLowerCase(), box = el('div', { class: 'sws' });
      for (const c of s.palette || PALETTE) box.append(el('button', { class: 'sw' + (c === cur ? ' on' : ''), style: 'background:' + c, title: c, onclick: () => { s.set(c); done(true); } }));
      const inp = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#888888', title: 'لون آخر', oninput: (e) => { s.set(e.target.value); done(false); }, onchange: () => done(true) });
      box.append(el('label', { class: 'sw any', title: 'لون آخر' }, inp));
      if (s.reset) box.append(el('button', { class: 'chip small', onclick: () => { s.set(null); done(true); } }, s.reset));
      host.append(group(s.label, box)); continue;
    }
    if (s.t === 'step') {
      const val = el('b', { class: 'val', dir: 'auto', title: 'اضغط لتكتب الرقم' }), fmt = (v) => (s.fmt ? s.fmt(v) : r2(v) + (s.unit || ''));
      const upd = () => { val.textContent = fmt(s.get()); };
      // الضغط على الرقم: خانة تُكتب فيها القيمة مباشرة (أيّ رقم بين الحدّين، لا خطوات الزرّين فقط) — Enter أو الضغط خارجها يثبّتها، و Esc يلغي
      val.addEventListener('click', () => {
        const inp = el('input', { type: 'number', class: 'val-in', dir: 'ltr', step: 'any', min: s.min, max: s.max, value: r2(s.get()), title: 'اكتب الرقم ثم Enter' });
        let closed = false;
        const finish = (ok) => {
          if (closed) return; closed = true;
          const n = parseFloat(inp.value); inp.replaceWith(val);
          if (ok && isFinite(n)) { const v = r2(Math.max(s.min, Math.min(s.max, n))); if (v !== r2(s.get())) { s.set(v); upd(); done(true, true); return; } }
          upd();
        };
        inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
        inp.addEventListener('blur', () => finish(true));
        val.replaceWith(inp); inp.focus(); inp.select();
      });
      const bump = (d) => { const v = Math.max(s.min, Math.min(s.max, Math.round((s.get() + d * s.step) / s.step) * s.step)); s.set(r2(v)); upd(); done(false); };
      const hold = (d) => { // ضغط مطوّل = تكرار، ويُحسب كله خطوة تراجع واحدة
        let t1 = 0, t2 = 0, on = false; const stop = () => { clearTimeout(t1); clearInterval(t2); if (on) { on = false; done(true, true); } };
        return { onpointerdown: (e) => { e.preventDefault(); on = true; bump(d); t1 = setTimeout(() => { t2 = setInterval(() => bump(d), 70); }, 380); }, onpointerup: stop, onpointerleave: stop, onpointercancel: stop };
      };
      upd();
      host.append(group(s.label, el('div', { class: 'step' }, el('button', { class: 'rb', title: 'أقل', html: icon('minus'), ...hold(-1) }), val, el('button', { class: 'rb', title: 'أكثر', html: icon('plus'), ...hold(1) }))));
      continue;
    }
    if (s.t === 'range') {
      const inp = el('input', { type: 'range', min: s.min, max: s.max, step: s.step, value: s.get(), oninput: (e) => { s.set(+e.target.value); done(false); }, onchange: () => done(true) });
      host.append(group(s.label, inp)); continue;
    }
    if (s.t === 'toggle') {
      host.append(el('button', { class: 'chip tg' + (s.get() ? ' on' : ''), title: s.title || s.label, onclick: () => { s.set(!s.get()); done(true); } }, s.icon ? el('span', { html: icon(s.icon) }) : null, s.label)); continue;
    }
    if (s.t === 'btn') {
      host.append(el('button', { class: 'chip act ' + (s.cls || ''), title: s.title || s.label, onclick: () => s.fn() }, s.icon ? el('span', { html: icon(s.icon) }) : null, s.label)); continue;
    }
    if (s.t === 'text') {
      const inp = el('input', { type: 'text', class: 'txt', value: s.get() || '', placeholder: s.placeholder || '', maxlength: s.max || 40, oninput: (e) => { s.set(e.target.value); done(false); }, onchange: () => done(true) });
      host.append(group(s.label, inp)); continue;
    }
    if (s.t === 'num') {                                   // خانة رقم واحدة بوحدتها (مثل الوزن بالكيلوغرام) وتحتها مثال
      const v = s.get(), lo = s.min ?? -Infinity, hi = s.max ?? Infinity;
      const inp = el('input', { type: 'number', dir: 'ltr', min: s.min, max: s.max, step: s.step || 'any', value: v === null || v === undefined ? '' : r2(v), title: s.title || s.label,
        onchange: (e) => { const n = parseFloat(e.target.value); if (isFinite(n)) { const c = Math.max(lo, Math.min(hi, n)); s.set(c); e.target.value = r2(c); done(true, true); } else e.target.value = r2(s.get()); } });
      host.append(group(s.label, el('div', { class: 'numu' }, inp, s.unit ? el('b', { text: s.unit }) : null, s.note ? el('small', { text: s.note }) : null)));
      continue;
    }
    if (s.t === 'nums') {
      const box = el('div', { class: 'nums' });
      for (const f of s.fields) {
        const v = f.get();
        box.append(el('label', {}, el('span', { text: f.label }), el('input', { type: 'number', dir: 'ltr', step: f.step || 0.5, value: v === null || v === undefined ? '' : r2(v), placeholder: f.placeholder || '',
          onchange: (e) => { const t = e.target.value.trim(); if (t === '' && f.blank) { f.set(null); done(true); return; } const n = parseFloat(t); if (isFinite(n)) { f.set(n); done(true); } } })));
      }
      host.append(box); continue;
    }
  }
}
