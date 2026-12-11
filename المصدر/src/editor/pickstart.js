// «مكان البدء»: ينقر المستخدم مكاناً في الخريطة فتبدأ التجربة منه — على الطريق تتجه السيارة باتجاهه (الأقرب إلى نظر الكاميرا)،
// وفي غيره باتجاه نظر الكاميرا. والطريق تحت الجسر يبقى هو المختار (لا الجسر فوقه)
import * as THREE from 'three';
import { ed } from './core.js';
import { rig, surfaceHit } from './view.js';
import { startPlay } from './play.js';
import { toast } from './dom.js';

let prev = 'select', mode = 'drive';

/** الوضع (الموضع والاتجاه) للبدء عند النقطة p */
export function poseAt(p) {
  let h = rig.yaw + Math.PI;                                     // اتجاه نظر الكاميرا
  let best = null;
  for (const r of ed.map.roads) {
    const sh = ed.world.shapeOf(r); if (!sh) continue;
    const loc = sh.locate(p.x, p.z, sh.hw); if (!loc || Math.abs(loc.d) > sh.hw) continue;
    const dy = Math.abs(loc.y + (sh.lift || 0) - p.y); if (dy > 2) continue;   // الطريق الذي نُقر عليه نفسه، لا جسرٌ فوقه أو طريقٌ تحته
    if (!best || dy < best.dy) best = { sh, loc, dy };
  }
  if (best) {
    const { sh, loc } = best, i = loc.i, j = (i + 1) % sh.N;
    let hr = Math.atan2(sh.x[j] - sh.x[i], sh.z[j] - sh.z[i]);
    if (Math.cos(hr - h) < 0) hr += Math.PI;                      // من اتجاهَي الطريق: الأقرب إلى نظر الكاميرا
    h = hr;
  }
  return { x: p.x, z: p.z, y: p.y, h };
}

export const pickTool = {
  id: 'pickstart', name: 'مكان البدء', mark: null,
  hint() { return 'انقر مكاناً في الخريطة لتبدأ التجربة منه — على الطريق تتجه السيارة باتجاهه · اسحب للتنقّل في الخريطة · Esc للإلغاء'; },
  enter() { ed.canvas.style.cursor = 'crosshair'; },
  down() { return 'pan'; },                                       // السحب يحرّك الخريطة، والنقر يختار المكان
  up(ev) {
    if (ev.moved) return;
    const p = surfaceHit(ev.ray); if (!p) return;
    const pose = poseAt(p), m = mode;
    ed.setTool(ed.tools[prev] ? prev : 'select');
    startPlay(m, pose);
  },
  hover(ev) {
    const p = surfaceHit(ev.ray);
    if (!this.mark) {
      // سهم بحجم السيارة يشير إلى اتجاه البدء
      const s = new THREE.Shape(); s.moveTo(0, 2.9); s.lineTo(1.25, 0.6); s.lineTo(0.55, 0.6); s.lineTo(0.55, -2.3); s.lineTo(-0.55, -2.3); s.lineTo(-0.55, 0.6); s.lineTo(-1.25, 0.6); s.lineTo(0, 2.9);
      const g = new THREE.ShapeGeometry(s); g.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff6a13, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }));
      m.renderOrder = 60; m.name = 'start-pick'; ed.helpers.add(m); this.mark = m;
    }
    if (!p) { this.mark.visible = false; ed.invalidate(); return; }
    const pose = poseAt(p);
    this.mark.position.set(p.x, p.y + 0.1, p.z); this.mark.rotation.y = pose.h; this.mark.visible = true;
    ed.canvas.style.cursor = 'crosshair'; ed.invalidate();
  },
  exit() { if (this.mark) this.mark.visible = false; ed.canvas.style.cursor = ''; ed.invalidate(); },
};

/** يبدأ اختيار مكان البدء (m: قيادة أو مشي) */
export function pickStart(m) {
  if (m) mode = m;
  if (ed.tool !== 'pickstart') prev = ed.tool;
  ed.setTool('pickstart');
  toast('انقر مكاناً في الخريطة لتبدأ التجربة منه');
}

export function initPickStart() {
  ed.tools.pickstart = pickTool;
  ed.on('pickstart', (m) => pickStart(m));                        // من زرّ «مكان البدء» في واجهة التجربة
}
