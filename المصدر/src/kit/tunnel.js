// النفق: جسم مستقل مفتوح من طرفيه، لا علاقة له برسم الطريق — أرضيةٌ بستايل يُختار (لا تتأثر بما حوله من رمل أو غيره)،
// جداران وسقف بإنارة، وإطار خرساني عند كل فوهة. يُدفن في تلّ أو يُنزل تحت الأرض وتبقى فوهتاه ظاهرتين.
import * as THREE from 'three';
import { MeshBuilder, color } from './util.js';
import { GROUNDS, TUNNEL, tunnelFloor } from './format.js';
import { surfaceMat, structMat, glowMat, groundOpts } from './materials.js';
import { straightMarks } from './road.js';

/** مقاسات النفق من عنصره: مركزه واتجاهه وطوله، نصف عرضه الكلي (ho) والداخلي (hi)، ارتفاعه الكلي (H) والداخلي (Hi) */
export function tunnelFrame(t) {
  const dx = t.to[0] - t.from[0], dz = t.to[1] - t.from[1], len = Math.max(0.5, Math.hypot(dx, dz));
  const ho = t.thick / 2, hi = Math.max(1, ho - TUNNEL.wall), H = t.height, Hi = Math.max(2, H - TUNNEL.roof);
  return { cx: (t.from[0] + t.to[0]) / 2, cz: (t.from[1] + t.to[1]) / 2, len, hl: len / 2, ang: Math.atan2(-dz, dx), ux: dx / len, uz: dz / len, ho, hi, H, Hi };
}
/** هل سطح أرضية النفق مرصوف (تُرسم عليه خطوط الطريق)؟ */
const pavedFloor = (k) => /^(asphalt)/.test(k);

const C_KERB = color('#55564f'), C_PANEL = color('#d9d6c8'), C_BAND = color('#b7772a'), C_WALL = color('#8f8c83'), C_CEIL = color('#6d6b65');
const C_OUT = color('#a5a298'), C_TOP = color('#b4b1a6'), C_PORT = color('#bcb9ad'), C_PORT_T = color('#cfccbf'), C_LAMP = color('#fff1cf'), C_CASE = color('#34373b');

/** يبني مجسّم النفق في إطاره المحلي: x على طوله، z على عرضه، وأسفله على y = 0 (يضعه العالم على الأرض ويرفعه أو يغرسه بمقدار y) */
export function buildTunnel(t) {
  const f = tunnelFrame(t), { hl, ho, hi, H, Hi, len } = f, FL = TUNNEL.floor;
  const grp = new THREE.Group(), mb = new MeshBuilder(), glow = new MeshBuilder();
  // الجداران من الداخل: حافّة داكنة عند الأرض، ثم ألواح فاتحة تعكس الضوء (كما في أنفاق الطرق) يعلوها شريط، ثم خرسانة
  const band = (y0, y1, col) => {
    mb.quad([hl, y0, hi], [-hl, y0, hi], [-hl, y1, hi], [hl, y1, hi], col);
    mb.quad([-hl, y0, -hi], [hl, y0, -hi], [hl, y1, -hi], [-hl, y1, -hi], col);
  };
  const p1 = Math.min(2.6, Hi * 0.45);
  band(0, 0.35, C_KERB); band(0.35, p1, C_PANEL); band(p1, p1 + 0.14, C_BAND); band(p1 + 0.14, Hi, C_WALL);
  mb.quad([-hl, Hi, -hi], [hl, Hi, -hi], [hl, Hi, hi], [-hl, Hi, hi], C_CEIL);                 // السقف من الداخل
  // الغلاف من الخارج (يظهر ما لم يُدفن): جداران وسطح
  mb.quad([-hl, 0, ho], [hl, 0, ho], [hl, H, ho], [-hl, H, ho], C_OUT);
  mb.quad([hl, 0, -ho], [-hl, 0, -ho], [-hl, H, -ho], [hl, H, -ho], C_OUT);
  mb.quad([-hl, H, ho], [hl, H, ho], [hl, H, -ho], [-hl, H, -ho], C_TOP);
  // إطار الفوهة: قائمتان وعتبة عليا أعرض وأعلى من جسم النفق قليلاً، يحدّان الفتحة ويستران حافة التلّ حولها
  const PD = 0.9, PO = 0.55, lip = 0.12;
  for (const sx of [1, -1]) {
    const cx = sx * (hl - PD / 2 + 0.15);
    for (const sz of [1, -1]) mb.box(cx, 0, sz * (hi - lip + ho + PO) / 2, PD, Hi - lip, ho + PO - (hi - lip), 0, C_PORT, C_PORT_T);
    mb.box(cx, Hi - lip, 0, PD, H + PO - (Hi - lip), 2 * (ho + PO), 0, C_PORT, C_PORT_T);
    mb.quad([cx - PD / 2, Hi - lip, -(hi - lip)], [cx + PD / 2, Hi - lip, -(hi - lip)], [cx + PD / 2, Hi - lip, hi - lip], [cx - PD / 2, Hi - lip, hi - lip], C_PORT);   // بطن العتبة
  }
  // الإنارة: صفّان من المصابيح الطولية في السقف
  if (t.lights !== false) {
    const n = Math.max(1, Math.round(len / 11)), zr = Math.max(0.6, hi - 1.3), LL = Math.min(2.6, len / n * 0.5), yy = Hi - 0.07;
    for (let k = 0; k < n; k++) {
      const x = -hl + (k + 0.5) * len / n;
      for (const z of hi > 3.4 ? [zr, -zr] : [0]) {
        mb.box(x, Hi - 0.16, z, LL + 0.3, 0.16, 0.62, 0, C_CASE, C_CASE);
        glow.quad([x - LL / 2, yy - 0.1, z - 0.2], [x + LL / 2, yy - 0.1, z - 0.2], [x + LL / 2, yy - 0.1, z + 0.2], [x - LL / 2, yy - 0.1, z + 0.2], C_LAMP);
      }
    }
  }
  const shell = new THREE.Mesh(mb.geometry(), structMat());
  shell.castShadow = true; shell.receiveShadow = true; shell.userData.part = 'structure'; grp.add(shell);
  if (!glow.empty) { const m = new THREE.Mesh(glow.geometry(), glowMat()); m.userData.part = 'lamps'; m.raycast = () => {}; grp.add(m); }
  // الأرضية: ستايل الأرض المختار، أغمق قليلاً كما تبدو في ظلّ النفق؛ وعلى الأسفلت خطوط الطريق
  const key = tunnelFloor(t.floor), G = GROUNDS[key], tl = G.tile || 4, fb = new MeshBuilder();
  fb.quad([-hl, FL, hi], [hl, FL, hi], [hl, FL, -hi], [-hl, FL, -hi], null, [[-hl / tl, hi / tl], [hl / tl, hi / tl], [hl / tl, -hi / tl], [-hl / tl, -hi / tl]]);
  const hex = '#' + color(t.floorColor || G.color).clone().multiplyScalar(0.8).getHexString();
  const floor = new THREE.Mesh(fb.geometry(), surfaceMat(G.tex, hex, 0, groundOpts(G, true)));
  floor.receiveShadow = true; floor.userData.part = 'floor'; grp.add(floor);
  if (pavedFloor(key) && hi * 2 >= 6) {
    const wide = hi * 2 >= 15;
    for (const m of straightMarks(len, hi * 2, wide ? 2 : 1, wide ? 'double' : 'dash', FL + 0.004, 0)) { m.receiveShadow = true; m.raycast = () => {}; grp.add(m); }
  }
  grp.position.set(f.cx, t.y || 0, f.cz); grp.rotation.y = f.ang;
  return grp;
}
