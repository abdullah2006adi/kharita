// الخريطتان الجاهزتان: تُكتبان بالكود هنا ثم تُحفظان بصيغة ملف الخريطة نفسها
import { normalizeMap, serializeMap } from './kit/format.js';
import { RoadShape } from './kit/road.js';

const r1 = (v) => Math.round(v * 2) / 2;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function track() {
  const main = { type: 'asphalt', width: 14, closed: true, points: [
    [-180, 0, 120], [-60, 0, 130], [40, 0, 120], [150, 0, 130], [205, 0, 80], [200, 0, 10], [150, 0, -30], [110, 0, -80],
    [150, 0, -140], [90, 0, -170], [20, 3, -160], [-50, 7, -150], [-120, 3, -160], [-180, 0, -150], [-215, 0, -90], [-170, 0, -30], [-215, 0, 40], [-215, 0, 90]] };
  const under = { type: 'dirt', width: 8, points: [[-50, 0, -200], [-45, 0, -150], [-50, 0, -90], [-20, 0, -40], [20, 0, 10]] };
  const pit = { type: 'sidewalk', width: 4, points: [[-170, 0, 137], [-60, 0, 147], [40, 0, 137]] };
  const sh = new RoadShape(main), objects = [], markers = [];
  // نخيل وأعمدة إنارة على جانبَي المضمار
  for (let s = 0, k = 0; s < sh.total; s += 22, k++) {
    const p = sh.pointAt(s), nx = p.tz, nz = -p.tx, side = k % 2 ? 1 : -1, off = sh.hw + 5;
    if (p.y > 0.3) { // فوق الجسر: أعمدة إنارة على حافته من الداخل، وذراعها نحو وسط الطريق
      if (k % 2) objects.push({ type: 'lamp', pos: [Math.round((p.x + nx * (sh.hw - 0.8)) * 10) / 10, Math.round((p.z + nz * (sh.hw - 0.8)) * 10) / 10], rot: Math.round(Math.atan2(-nx, -nz) * 180 / Math.PI) - 90 });
      continue;
    }
    objects.push({ type: k % 5 === 0 ? 'tree' : 'palm', pos: [r1(p.x + nx * off * side), r1(p.z + nz * off * side)], rot: Math.round(rnd() * 24) * 15, scale: Math.round((0.9 + rnd() * 0.3) * 20) / 20 });
  }
  // لوحات الإجابة على محور المضمار وفي الساحة الداخلية
  for (let s = 60; s < sh.total - 30; s += 95) { const p = sh.pointAt(s); markers.push({ type: 'board', pos: [r1(p.x), r1(p.z)] }); }
  for (const p of [[-100, 60], [-20, 80], [60, -10], [-130, -80], [0, -100], [120, 60]]) markers.push({ type: 'board', pos: p });
  markers.unshift({ type: 'start', pos: [-140, 123.5], dir: 90 }, { type: 'car', pos: [-152, 119], dir: 90 }, { type: 'car', pos: [-152, 128], dir: 90 });
  // أسهم عند المنعطفات الحادّة وحواجز خارجها
  const arrows = [[214, 104, -45], [218, 40, -90], [100, -50, 150], [160, -160, 30], [-228, -110, 90], [-160, -60, 60], [-228, 20, 110]];
  for (const [x, z, rot] of arrows) objects.push({ type: 'arrow_sign', pos: [x, z], rot });
  for (let i = 0; i < 7; i++) objects.push({ type: 'barrier_rw', pos: [r1(212 + Math.cos(i * 0.32) * 6), r1(118 - i * 6.5)], rot: 75 + i * 4 });
  for (let i = 0; i < 6; i++) objects.push({ type: 'tires', pos: [r1(96 + i * 1.2), r1(-66 - i * 5)] });
  // أقماع متعرّجة على الخط المستقيم ومنحدر قفز جانبي
  for (let i = 0; i < 7; i++) objects.push({ type: 'cone', pos: [-30 + i * 14, r1(126 + (i % 2 ? 3 : -3))] });
  objects.push({ type: 'ramp', pos: [86, 121], rot: 90 }, { type: 'ramp_big', pos: [-110, 20], rot: 120, color: '#2f8fd0' });
  objects.push({ type: 'arch', pos: [-128, 124], rot: 90, text: 'البداية' }, { type: 'billboard', pos: [-60, 156], rot: 180, text: 'تفحيط الأسئلة' });
  objects.push({ type: 'minaret', pos: [8, 36] }, { type: 'flag', pos: [-128, 150] }, { type: 'flag', pos: [-118, 150] });
  for (const [x, z] of [[-90, 40], [-70, 30], [-50, 46], [-96, 14]]) objects.push({ type: 'pine', pos: [x, z], scale: 1.2 });
  for (let i = 0; i < 5; i++) objects.push({ type: 'hay', pos: [r1(150 + i * 3), r1(-18 - i * 3.5)], rot: 40 });
  const buildings = [
    { pos: [-100, 163], size: [56, 7, 12], color: '#e9e2d0', style: 'glass', roofColor: '#c0392b' },
    { pos: [-22, 164], size: [16, 10, 12], color: '#d8c7a6' }, { pos: [8, 166], size: [14, 6.5, 12], color: '#c96f4a', style: 'brick', roof: 'gable' },
    { pos: [24, 40], size: [22, 8, 16], color: '#f0eadb', style: 'plain', roof: 'dome' },
    { pos: [70, 30], size: [12, 6.5, 10], color: '#d8c7a6', roof: 'gable' }, { pos: [88, 34], size: [10, 9.5, 10], color: '#b9d3ea' }, { pos: [78, 12], size: [12, 6.5, 12], color: '#e8d2b0', style: 'brick' },
    { shape: 'cylinder', pos: [-150, 60], size: [16, 12, 16], color: '#cfd8e3', style: 'metal', roof: 'dome' },
    { pos: [-150, -60], size: [18, 13, 14], color: '#9fc4e8', style: 'glass' }, { pos: [20, -60], size: [14, 6.5, 22], color: '#d8c7a6' },
  ];
  const areas = [{ type: 'water', shape: 'circle', pos: [-40, 70], size: [70, 46] }, { type: 'sand', pos: [236, 106], size: [40, 70], rot: 12 },
    { type: 'concrete', pos: [-100, 152], size: [70, 16] }, { type: 'sand', shape: 'circle', pos: [120, -70], size: [50, 40] }];
  return { name: 'مضمار التلال', game: 'drift', world: { size: [520, 440], ground: 'grass', border: 'wall', sky: 'day', light: 1 }, roads: [main, under, pit], buildings, walls: [], areas, objects, markers };
}

function arena() {
  const W = (from, to, o = {}) => ({ from, to, height: 3, thick: 0.4, color: '#cfc4ad', ...o });
  const walls = [
    // غرفة لها باب ونافذة
    W([-43, -1], [-27, -1]), W([-43, -1], [-43, 11]), W([-43, 11], [-37, 11]), W([-34, 11], [-27, 11]), W([-27, -1], [-27, 3]), W([-27, 7], [-27, 11]),
    // ممرّ طويل
    W([25, -32], [25, 6], { style: 'brick', color: '#b5654a' }), W([31, -32], [31, -8], { style: 'brick', color: '#b5654a' }), W([31, -3], [31, 6], { style: 'brick', color: '#b5654a' }),
    // سواتر منخفضة قرب البداية
    W([-22, 62], [-10, 62], { height: 1.2, color: '#a9a69c' }), W([10, 62], [22, 62], { height: 1.2, color: '#a9a69c' }), W([-4, 48], [4, 48], { height: 1.2, color: '#a9a69c' }),
    // زاوية حماية
    W([50, 30], [62, 30], { height: 2.4 }), W([62, 30], [62, 44], { height: 2.4 }),
  ];
  const buildings = [
    { pos: [-55, -72], size: [30, 9.5, 16], color: '#d8c7a6' }, { pos: [0, -74], size: [36, 13, 14], color: '#e9e2d0', style: 'plain', roof: 'dome' }, { pos: [55, -72], size: [30, 6.5, 16], color: '#c96f4a', style: 'brick' },
    { pos: [76, -20], size: [14, 9.5, 30], color: '#cfd8e3' }, { pos: [76, 44], size: [14, 6.5, 26], color: '#d8c7a6', roof: 'gable' },
    { pos: [-76, 10], size: [14, 9.5, 40], color: '#e8d2b0' },
    { pos: [-50, -35], size: [12, 1.5, 8], color: '#b9b6ad', style: 'plain' },         // منصّة يُصعد إليها بالدرج
    { shape: 'ramp', pos: [44, -52], size: [6, 3, 12], rot: 90, color: '#b9b6ad' },   // منحدر إلى سطح
    { pos: [56, -52], size: [12, 3, 10], color: '#b9b6ad', style: 'plain' },
  ];
  const objects = [
    { type: 'stairs', pos: [-50, -29.8], rot: 180 },
    { type: 'container', pos: [10, 22], rot: 20 }, { type: 'container', pos: [-8, -24], rot: 90, color: '#2f6fd0' }, { type: 'container', pos: [-8, -30.5], rot: 90, color: '#f2b23a' },
    { type: 'crate_big', pos: [18, 44] }, { type: 'crate_big', pos: [42, 8], rot: 30 }, { type: 'crate_big', pos: [-24, 30], rot: 15 },
    { type: 'crate', pos: [-15, 38] }, { type: 'crate', pos: [-13.8, 38.3], rot: 20 }, { type: 'crate', pos: [-14.5, 39.6], rot: 45 }, { type: 'crate', pos: [20.5, 44.5], rot: 10 }, { type: 'crate', pos: [44.5, 9.5] },
    { type: 'barrel', pos: [4, 14] }, { type: 'barrel', pos: [5.1, 14.5], color: '#e23b3b' }, { type: 'barrel', pos: [-30, -14], color: '#57b15a' }, { type: 'barrel', pos: [36, 20], color: '#e23b3b' }, { type: 'barrel', pos: [37, 21.2] }, { type: 'barrel', pos: [-52, 40], color: '#f2b23a' },
    { type: 'sandbags', pos: [-36, 54], rot: 20 }, { type: 'sandbags', pos: [36, 54], rot: -20 }, { type: 'sandbags', pos: [0, -8] }, { type: 'sandbags', pos: [-58, 18], rot: 90 },
    { type: 'concrete_block', pos: [14, -4] }, { type: 'concrete_block', pos: [-12, 8], rot: 30 }, { type: 'concrete_block', pos: [46, -18] }, { type: 'concrete_block', pos: [-40, -52], rot: 10 },
    { type: 'tcover', pos: [0, 4] }, { type: 'tcover', pos: [-20, -14], rot: 30 }, { type: 'tcover', pos: [20, -44], rot: -20 }, { type: 'tcover', pos: [-56, 54], rot: 60 },
    { type: 'watchtower', pos: [58, 64] }, { type: 'watchtower', pos: [-62, -52] },
    { type: 'tent', pos: [-58, 64], rot: 30 }, { type: 'tent', pos: [-66, 46], rot: 60, color: '#b7a57a' },
    { type: 'car', pos: [40, 68], rot: 100, color: '#6b7078' }, { type: 'car', pos: [-30, 20], rot: 30, color: '#b7a57a' },
    { type: 'flag', pos: [-6, 80] }, { type: 'flag', pos: [6, 80] }, { type: 'lamp', pos: [-24, 44], rot: 90 }, { type: 'lamp', pos: [24, -12], rot: -90 }, { type: 'lamp', pos: [-20, -46] }, { type: 'lamp', pos: [44, 40], rot: 180 },
  ];
  for (const [x, z] of [[-84, 80], [-84, -40], [84, 78], [84, -84], [-30, -84], [30, -86], [-84, -84], [64, 14], [-64, -18], [38, 86], [-44, 76]]) objects.push({ type: 'palm', pos: [x, z], rot: Math.round(rnd() * 24) * 15, scale: Math.round((0.9 + rnd() * 0.3) * 20) / 20 });
  const markers = [
    { type: 'start', pos: [0, 76], dir: 180 },
    { type: 'enemy', pos: [-35, 5], dir: 20 }, { type: 'enemy', pos: [28, -20], dir: 0 }, { type: 'enemy', pos: [-50, -35], dir: 30 }, { type: 'enemy', pos: [56, -52], dir: -30 }, { type: 'enemy', pos: [0, -40], dir: 0 }, { type: 'enemy', pos: [56, 36], dir: -60 },
    { type: 'plane', points: [[-130, 30, -30], [-40, 34, -50], [40, 34, -45], [130, 30, -20]], speed: 24 },
    { type: 'plane', points: [[120, 42, 50], [30, 38, 0], [-40, 40, -40], [-125, 44, -70]], speed: 30 },
  ];
  const areas = [{ type: 'concrete', pos: [0, 0], size: [96, 96] }, { type: 'asphalt', pos: [0, 70], size: [60, 24] }, { type: 'grass', shape: 'circle', pos: [-66, 60], size: [36, 44] }];
  return { name: 'ساحة القنّاص', game: 'sniper', world: { size: [200, 200], ground: 'sand', border: 'wall', sky: 'day', light: 1 }, roads: [], buildings, walls, areas, objects, markers };
}

export function makeSamples() {
  const out = [];
  for (const [file, about, make] of [['خريطة-مضمار-التلال.json', 'مضمار مغلق بمنعطفات وطلعة ونزلة وجسر', track], ['خريطة-ساحة-القناص.json', 'ساحة فيها مبانٍ وسواتر ومسارات طائرات', arena]]) {
    const m = normalizeMap(make());
    out.push({ file, name: m.name, game: m.game, about, json: serializeMap(m) });
  }
  return out;
}
