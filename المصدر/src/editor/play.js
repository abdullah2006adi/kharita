// «جرّب الخريطة»: قيادة سيارة أو مشي بمنظور اللاعب داخل الخريطة نفسها، ثم العودة للتعديل بضغطة
import * as THREE from 'three';
import { ed } from './core.js';
import { rig } from './view.js';
import { $, el, icon, clear, toast } from './dom.js';
import { Bodies } from './bodies.js';
import { Physics, GroundFx, buildPrefab, buildBoard, buildPlane, pathCurve, DEG, clamp, disposeObject, isBody } from '../kit/index.js';

const G = 20;                                            // الجاذبية (كما تحسّها الألعاب)
const CAR = { grip: 6.8, hb: 0.9, fall: 0.09, turn: 7, yawMax: 2.4 };   // التوجيه والانزلاق الجانبي (ضبط «كامارو» من لعبة التفحيط)
const GR = 9.81;                                         // الجاذبية الأرضية الحقيقية (للسيارة)
// السيارة بأرقام حقيقية نحو «كامارو»: الكتلة 1650 كغ، قدرة المحرّك 340 كيلوواط، تماسك الإطارات، مقاومة الهواء، أقصى سرعة 216 كم/س
const CARP = { m: 1650, P: 340e3, top: 60, cda: 0.75, mu: 0.78, brake: 0.95, rev: 12, L: 2.7 };
const CLR = [0.3, 0, 0.3, 0, 0.3];                      // ارتفاع أسفل الجسم فوق الأرض عند نقاط السيارة الخمس: المصدّ، العجلة، الوسط، العجلة، المصدّ
/** تماسك السطح ومقاومة التدحرج عليه: [التماسك، معامل التدحرج] */
function surf(key) {
  if (/^(road:asphalt|road:sidewalk|asphalt|concrete|white)/.test(key)) return [1, 0.013];
  if (/dirt/.test(key)) return [0.75, 0.035];
  if (/grass/.test(key)) return [0.66, 0.045];
  if (/sand/.test(key)) return [0.7, 0.06];               // رمل الصحراء المتماسك
  if (key === 'water') return [0.5, 0.02];
  return [0.85, 0.03];
}
const KM = { ArrowUp: 'fwd', KeyW: 'fwd', ArrowDown: 'back', KeyS: 'back', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'brake', ShiftLeft: 'run', ShiftRight: 'run' };
const BOARD_COLORS = ['#1f6fe0', '#7b3fe4', '#0f9d74', '#e0482f'];
const P = { mode: null, phys: null, extras: [], boards: [], planes: [], flying: [], pushed: new Set(), K: {}, joy: { x: 0, y: 0 }, S: null, W: null, car: null, saved: null, locked: false, custom: null };
const _v = new THREE.Vector3(), _t = new THREE.Vector3();

function startPose() {
  if (P.custom) return P.custom;                                   // مكان البدء الذي اختاره المستخدم بالنقر
  const st = ed.map.markers.find((m) => m.type === 'start' && m.pos);
  if (st) return { x: st.pos[0], z: st.pos[st.pos.length - 1], h: (st.dir || 0) * DEG };
  return { x: rig.target.x, z: rig.target.z, h: rig.yaw + Math.PI };
}
function spawn() {
  const p = startPose(), y = P.phys.floorY(p.x, p.z, p.y != null ? p.y + 1.5 : 400);   // المكان المختار تحت جسر: الطريق نفسه لا الجسر فوقه
  if (P.mode === 'drive') {
    P.S = { x: p.x, y, z: p.z, vx: 0, vz: 0, vy: 0, h: p.h, yr: 0, steer: 0, slope: 0, pitch: 0, ground: true, camH: p.h };
    ed.camera.position.set(p.x - Math.sin(p.h) * 9, y + 3.2, p.z - Math.cos(p.h) * 9);
  } else P.W = { x: p.x, y, z: p.z, vx: 0, vz: 0, vy: 0, yaw: p.h, pitch: -0.05, ground: true, eye: y + 1.62 };
}

const _skip = new Set();      // الأنفاق التي في جوفها السيارة أو الماشي (يُعاد استعماله كل خطوة)
export function startPlay(mode, at) {
  if (ed.playing) return;
  P.custom = at || null;
  const t = ed.tools[ed.tool]; if (t && t.exit) t.exit();
  if (document.activeElement) document.activeElement.blur();
  ed.world.refineNow();                                 // ما بُني خاماً أثناء سحبٍ قبل لحظة: يُدقَّق قبل التجربة
  ed.playing = true; P.mode = mode; document.body.classList.add('playing');
  P.saved = { fov: ed.camera.fov, near: ed.camera.near };
  ed.world.layers.markers.visible = false; ed.helpers.visible = false; ed.world.setEditOnly(false);
  P.phys = new Physics(ed.world); P.K = {}; P.joy.x = P.joy.y = 0; P.pushed.clear(); P.flying = [];
  // الأجسام التي «تتزحزح مع قوة الاصطدام»: صناديق صلبة بأوزانها، تدفعها السيارة والماشي
  P.bodies = new Bodies(ed.world, P.phys);
  for (const e of ed.map.objects) if (isBody(e)) { const v = ed.world.viewOf(e); if (v && v.obj) P.bodies.add(e, v.obj); }
  // معاينة علامات اللعب كما ستظهر في اللعبة
  const addX = (o) => { ed.scene.add(o); P.extras.push(o); return o; };
  P.boards = []; let bi = 0;
  for (const m of ed.map.markers) {
    if (m.points) {
      if (m.type !== 'plane' || m.points.length < 2) continue;
      const curve = pathCurve(m.points, m.loop); P.planes.push({ obj: addX(buildPlane()), curve, len: Math.max(1, curve.getLength()), t: 0, speed: m.speed || 25 });
      continue;
    }
    const x = m.pos[0], z = m.pos[m.pos.length - 1], y = m.pos.length === 3 ? m.pos[1] : P.phys.floorY(x, z, 400);
    if (m.type === 'board') { const b = addX(buildBoard('إجابة ' + (bi + 1), BOARD_COLORS[bi % 4])); b.position.set(x, y, z); P.boards.push({ obj: b, x, y, z, state: 'up', t: 0, vel: new THREE.Vector3(), spin: new THREE.Vector3() }); bi++; }
    else if (m.type === 'car' || m.type === 'enemy') { const o = addX(buildPrefab(m.type === 'car' ? 'car' : '_person', { color: m.type === 'car' ? '#2f6fd0' : '#ef4444' })); o.position.set(x, y, z); o.rotation.y = (m.dir || 0) * DEG; }
  }
  P.car = addX(buildPrefab('car', { color: '#ff6a13' })); P.car.rotation.order = 'YXZ'; P.car.visible = mode === 'drive';
  P.fx = new GroundFx(ed.scene, { quality: () => [1, 0.85, 0.65, 0.5][ed.quality | 0] || 0.5, heightAt: nearGround }); P.fx.setLight(ed.world.env); P.sp = []; P.fm = [];   // تطاير الرمل وآثار الإطارات
  spawn(); buildHud();
  ed.camera.near = 0.15; ed.camera.far = 16000; ed.camera.updateProjectionMatrix();   // يرى حتى يذوب الأفق كله في الضباب
  if (mode === 'walk' && !ed.touch) lock();
  ed.emit('play'); ed.invalidate();
}
export function stopPlay() {
  if (!ed.playing) return;
  ed.playing = false; document.body.classList.remove('playing');
  if (document.pointerLockElement) document.exitPointerLock();
  for (const o of P.extras) { disposeObject(o); ed.scene.remove(o); } P.extras = []; P.boards = []; P.planes = []; P.flying = [];
  for (const e of P.pushed) ed.world.refresh('objects', e); P.pushed.clear();
  if (P.bodies) { for (const e of P.bodies.moved) ed.world.refresh('objects', e); P.bodies = null; }   // تعود الأجسام إلى أماكنها في الخريطة
  if (P.fx) { P.fx.dispose(); P.fx = null; }
  ed.world.layers.markers.visible = true; ed.helpers.visible = true; ed.world.setEditOnly(true);
  ed.camera.fov = P.saved.fov; ed.camera.near = P.saved.near; ed.camera.rotation.order = 'XYZ'; ed.camera.updateProjectionMatrix();
  clear($('play')); rig.apply(); ed.emit('play'); ed.invalidate();
}
function lock() { try { const r = ed.canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* */ } }

// ---------------- واجهة التجربة ----------------
function buildHud() {
  const h = clear($('play')), drive = P.mode === 'drive';
  const hold = (key, label, cls = '') => {
    const b = el('button', { class: 'pbtn ' + cls, 'aria-label': label, html: label });
    const on = (e) => { e.preventDefault(); P.K[key] = 1; }, off = (e) => { e.preventDefault(); P.K[key] = 0; };
    b.addEventListener('pointerdown', on); for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, off);
    return b;
  };
  h.append(
    el('div', { class: 'ptop' },
      el('button', { class: 'playbtn back', title: 'رجوع للتعديل (Esc)', onclick: stopPlay }, el('span', { html: icon('pencil-simple') }), el('b', { text: 'رجوع للتعديل' })),
      el('button', { class: 'tbtn wide', title: 'بدّل بين القيادة والمشي', onclick: () => { const m = drive ? 'walk' : 'drive'; switchMode(m); } }, el('span', { html: icon(drive ? 'person-simple-walk' : 'car') }), el('b', { text: drive ? 'انزل وامشِ' : 'اركب السيارة' })),
      el('button', { class: 'tbtn wide', title: P.custom ? 'ارجع إلى مكان البدء الذي اخترته (R)' : 'ارجع إلى نقطة البداية (R)', onclick: spawn }, el('span', { html: icon('flag') }), el('b', { text: 'البداية' })),
      el('button', { class: 'tbtn wide', id: 'pickstartbtn', title: 'اختر مكاناً في الخريطة وابدأ منه', onclick: () => { const m = P.mode; stopPlay(); ed.emit('pickstart', m); } }, el('span', { html: icon('map-pin') }), el('b', { text: 'مكان البدء' }))),
    el('div', { id: 'pspeed', class: 'pspeed' }),
    el('div', { id: 'ppos', class: 'ppos', title: 'موضعك في الخريطة' }),
    el('div', { class: 'pkeys', text: drive ? 'الأسهم أو WASD للقيادة · المسافة للتفحيط · R للبداية · Esc للرجوع' : 'WASD للمشي · الماوس للنظر · المسافة للقفز · Shift للجري · Esc للرجوع' }));
  if (drive) h.append(el('div', { class: 'pad' }, el('div', {}, hold('left', '◀'), hold('right', '▶')), el('div', {}, hold('brake', 'تفحيط', 'hb'), hold('back', '▼'), hold('fwd', '▲'))));
  else {
    const stick = el('div', { class: 'stick' }, el('i')); let sid = null, cx = 0, cy = 0;
    stick.addEventListener('pointerdown', (e) => { sid = e.pointerId; const r = stick.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; stick.setPointerCapture(sid); mv(e); });
    const mv = (e) => { if (e.pointerId !== sid) return; const dx = clamp((e.clientX - cx) / 50, -1, 1), dy = clamp((e.clientY - cy) / 50, -1, 1); P.joy.x = dx; P.joy.y = -dy; stick.firstChild.style.transform = `translate(${dx * 34}px,${dy * 34}px)`; };
    const en = (e) => { if (e.pointerId !== sid) return; sid = null; P.joy.x = P.joy.y = 0; stick.firstChild.style.transform = ''; };
    stick.addEventListener('pointermove', mv); stick.addEventListener('pointerup', en); stick.addEventListener('pointercancel', en);
    h.append(el('div', { class: 'pad' }, el('div', {}, stick), el('div', {}, hold('brake', 'قفز', 'hb'))));
    h.append(el('div', { id: 'plock', class: 'plock', style: ed.touch || P.locked ? 'display:none' : '', onclick: lock }, el('b', { text: 'اضغط هنا للنظر بالماوس' })));
    h.append(el('div', { class: 'cross' }));
  }
}
function switchMode(m) {
  const from = P.mode === 'drive' ? P.S : P.W; P.mode = m; P.K = {};
  const h = P.mode === 'drive' ? (from.yaw || 0) : from.h;
  if (m === 'drive') { P.S = { x: from.x, y: from.y, z: from.z, vx: 0, vz: 0, vy: 0, h, yr: 0, steer: 0, slope: 0, pitch: 0, ground: false, camH: h }; if (document.pointerLockElement) document.exitPointerLock(); }
  else { const sx = Math.cos(from.h) * 2.2, sz = -Math.sin(from.h) * 2.2; P.W = { x: from.x + sx, y: from.y, z: from.z + sz, vx: 0, vz: 0, vy: 0, yaw: h, pitch: -0.05, ground: false, eye: from.y + 1.62 }; if (!ed.touch) lock(); }
  P.car.visible = true; ed.camera.rotation.order = 'XYZ';
  buildHud();
}

// ---------------- القيادة ----------------
function onPush(it) {
  const e = it.ref, v = e && ed.world.viewOf(e); if (!v || !v.obj || P.pushed.has(e)) return;
  P.pushed.add(e); const S = P.S;
  P.flying.push({ obj: v.obj, vel: new THREE.Vector3(S.vx * 0.8 + (Math.random() - 0.5) * 4, 4 + Math.hypot(S.vx, S.vz) * 0.12, S.vz * 0.8 + (Math.random() - 0.5) * 4), spin: new THREE.Vector3(Math.random() * 8 - 4, Math.random() * 4 - 2, Math.random() * 8 - 4), rest: false });
}
const _si = { color: null };
/** الرمل تحت العجلات: يتطاير خلفها بقدر الدفع والانزلاق، وتبقى آثارها عليه */
/** ارتفاع الأرض (سهل أو تلّ أو طريق) عند النقطة، قرب الارتفاع y: لآثار الإطارات والغبار فوق المنحدرات */
function nearGround(x, z, y) { const g = ed.world.groundY(x, z, y + 1.2); return Math.abs(g - y) < 1.2 ? g : y; }
const HARD = /^(road:asphalt|road:sidewalk|asphalt|concrete)/, _s2 = {};      // السطوح الصلبة: عليها أثر المطاط، وعليها ينتثر تراب الجوار
function sandFx(dt, wasGround, vyIn) {
  const S = P.S, K = P.K, fx = P.fx; if (!fx) return;
  const f0 = Math.sin(S.h), f1 = Math.cos(S.h), l0 = Math.cos(S.h), l1 = -Math.sin(S.h);
  const vf = S.vx * f0 + S.vz * f1, vl = S.vx * l0 + S.vz * l1, v = Math.hypot(S.vx, S.vz), hb = K.brake && Math.abs(vf) > 3;
  const back = K.back && vf < 1, kmh = v * 3.6;
  // كمية الغبار تتبع السرعة: لا غبار في السير البطيء (تحت 12 كم/س)، ثم يزداد كلما أسرعت، وفي التفحيط يبلغ أقصاه وينتشر حول السيارة
  const base = Math.pow(clamp((kmh - 12) / 88, 0, 1), 0.85);
  const drift = Math.max(clamp((Math.abs(vl) - 1.5) / 5, 0, 1), hb ? 0.75 : 0) * clamp((kmh - 8) / 14, 0, 1);          // انزلاق جانبي أو فرملة يد
  const spin = (K.fwd && vf > -1 && vf < 15) || back ? (1 - clamp(Math.abs(vf) / 15, 0, 1)) * clamp((kmh - 5) / 10, 0, 1) * 0.55 : 0;   // دوران العجلات عند الانطلاق
  const rear = Math.min(2, base * 0.8 + spin + drift * 1.2), front = Math.min(2, base * 0.4 + drift * 1.0);
  let bx = back ? f0 : -f0, bz = back ? f1 : -f1;       // التراب يُقذف عكس دوران العجلة
  if (v > 2) { const k = clamp(Math.abs(vl) / 8, 0, 0.6); bx = bx * (1 - k) - (S.vx / v) * k; bz = bz * (1 - k) - (S.vz / v) * k; const n = Math.hypot(bx, bz) || 1; bx /= n; bz /= n; }
  for (let i = 0; i < 4; i++) {                           // 0 و1 خلفيتان · 2 و3 أماميتان
    const wz = i < 2 ? -1.35 : 1.35, wx = i % 2 ? 0.92 : -0.92, x = S.x + f0 * wz + l0 * wx, z = S.z + f1 * wz + l1 * wx;
    const k0 = S.ground ? ed.world.surfaceAt(x, z, S.y, _si) : 'none', key = k0 === 'road:dirt' ? 'dirt' : k0, on = S.ground && fx.loose(key);
    // التراب والرمل: أخدود دائماً · الإسفلت والخرسانة: أثر أسود عند التفحيط (الانزلاق الجانبي أو فرملة اليد) فقط
    const hard = S.ground && HARD.test(key), skid = Math.max(clamp((Math.abs(vl) - 2.5) / 6, 0, 1), hb ? 0.8 : 0);
    const wy = S.ground ? nearGround(x, z, S.y) : S.y;      // كل عجلة على ارتفاع الأرض تحتها (فوق السفح تختلف العجلات)
    if (on) fx.track(i, true, x, wy, z, f0, f1, 0, 1, key, _si.color);
    else fx.track(i, hard && skid > 0.05, x, wy, z, f0, f1, 1, skid);
    const pw = i < 2 ? rear : front, ox = wx > 0 ? l0 : -l0, oz = wx > 0 ? l1 : -l1;
    if (key === 'water' && S.ground) {                    // الماء يطشّ من حول العجلة بقدر السرعة والعمق
      const wdw = ed.world.waterAt(x, z, S.y), pw2 = (clamp((kmh - 2) / 18, 0, 1.7) * (i < 2 ? 1 : 0.85) + drift * 0.6) * (0.35 + 0.65 * Math.min(1, wdw / 0.5));
      if (wdw > 0.02) {
        fx.splash(i, x, wy, z, bx, bz, pw2, S.vx, S.vz, dt, ox, oz);
        P.fm[i] = (P.fm[i] || 0) + dt * (kmh > 3 ? 2 + kmh * 0.09 : 0);       // زبد أبيض يتخلّف وراء العجلة على سطح الماء
        while (P.fm[i] >= 1) { P.fm[i]--; const r = Math.random(); fx.foam(x + bx * r * 1.5 + ox * (Math.random() - 0.3), wy, z + bz * r * 1.5 + oz * (Math.random() - 0.3), 0.6 + Math.random() * (0.5 + kmh * 0.012), 0.5 + Math.random() * 0.35); }
      }
      continue;
    }
    if (on && pw > 0.02) {
      fx.wheel(i, key, x, wy, z, bx, bz, pw, S.vx, S.vz, dt, ox, oz, _si.color, drift);
      // التراب الذي تقذفه العجلة يقع بعضه على الإسفلت المجاور فيبقى منثوراً على طرفه
      const col = _si.color; P.sp[i] = (P.sp[i] || 0) + dt * (8 + 34 * Math.min(1.5, pw));
      while (P.sp[i] >= 1) {
        P.sp[i]--; const d = (0.5 + Math.random() * 3) * (0.5 + 0.5 * Math.min(1.4, pw)), a = (Math.random() - 0.5) * 2.2, ca = Math.cos(a), sa = Math.sin(a), ko = Math.random() * 1.4;
        const dx = bx * ca - bz * sa + ox * ko, dz = bx * sa + bz * ca + oz * ko, n = Math.hypot(dx, dz) || 1, px = x + dx / n * d, pz = z + dz / n * d;
        if (HARD.test(ed.world.surfaceAt(px, pz, wy + 0.3, _s2))) fx.splat(px, nearGround(px, pz, wy), pz, key, col, 0.25 + Math.random() * Math.random() * 1.1, (0.3 + Math.random() * 0.3) * Math.min(1, 0.5 + 0.5 * pw));
      }
    }
  }
  if (!wasGround && S.ground && vyIn < -3) fx.burst(ed.world.surfaceAt(S.x, S.z, S.y, _si), S.x, S.y, S.z, clamp(-vyIn / 9, 0.5, 1.6), _si.color);   // هبوط من قفزة
}
function drive(dt) {
  const S = P.S, K = P.K, H = CAR, C = CARP, ph = P.phys, wasGround = S.ground, vyIn = S.vy;
  const fx = Math.sin(S.h), fz = Math.cos(S.h), lx = Math.cos(S.h), lz = -Math.sin(S.h);
  let vf = S.vx * fx + S.vz * fz, vl = S.vx * lx + S.vz * lz; const sp = Math.abs(vf);
  const wd = S.ground ? ed.world.waterAt(S.x, S.z, S.y) : 0, wf = clamp(wd / 0.8, 0, 1);   // الماء يثقل الحركة بقدر عمقه
  const cs0 = 1 / Math.hypot(1, S.slope);                // ميل الأرض تحت السيارة في الإطار السابق
  if (S.ground) {
    // الحركة على طول السطح بقوانين نيوتن: دفع المحرّك (محدود بقدرته وبتماسك الإطارات) والفرامل ومقاومة التدحرج والهواء،
    // ومركّبة الجاذبية على المنحدر: الطلعة تأخذ من السرعة بقدر ميلها، والنزلة تزيدها، والقوة التي تمسك الإطارات تقلّ كلما اشتدّ الميل
    const sn0 = S.slope * cs0; let u = vf / cs0;
    const [grip, crr] = surf(ed.world.surfaceAt(S.x, S.z, S.y)), N = C.m * GR * cs0, trac = C.mu * grip * N * (1 - 0.45 * wf);
    let push = 0, res = crr * N + 0.5 * 1.225 * C.cda * u * u;
    if (K.fwd) { if (u < -0.5) res += C.brake * grip * N; else if (u < C.top) push += Math.min(C.P / Math.max(u, 3), trac); }
    if (K.back) { if (u > 0.5) res += C.brake * grip * N; else if (u > -C.rev) push -= Math.min(C.P * 0.35 / Math.max(-u, 3), trac); }
    if (!K.fwd && !K.back) res += 0.045 * C.m * GR;      // كبح المحرّك حين ترفع قدمك
    if (K.brake && sp > 3) res += 0.55 * grip * N;       // فرملة اليد: العجلتان الخلفيتان تنزلقان
    u += (push - C.m * GR * sn0) / C.m * dt;             // المحرّك والجاذبية
    const r = res / C.m * dt; u = Math.abs(u) <= r ? 0 : u - Math.sign(u) * r;   // المقاومة تبطئ ولا تعكس الاتجاه
    if (!K.fwd && !K.back && Math.abs(u) < 0.35 && Math.abs(S.slope) < 0.55 * grip) u = 0;   // السائق يثبّتها بالفرامل حيث تقدر الإطارات على المنحدر
    if (wf > 0) { const kq = 0.1 * wf; u /= 1 + (kq * Math.abs(u) + 0.25 * wf) * dt; vl /= 1 + (2 * kq * Math.abs(vl) + 0.5 * wf) * dt; }   // مقاومة الماء: تزداد مع مربّع السرعة وعمق الماء
    vf = u * cs0;
    const hb = K.brake && sp > 3;
    const want = ((K.left ? 1 : 0) - (K.right ? 1 : 0)) / (1 + sp * 0.045);
    S.steer += (want - S.steer) * Math.min(1, dt * (want === 0 ? 7 : 4.5));
    let ty = vf * Math.tan(S.steer * 0.6) / 2.8;
    if (hb) ty *= 1.6; if (K.fwd && Math.abs(vl) > 3) ty *= 1.15;
    ty = clamp(ty, -H.yawMax * (hb ? 1.3 : 1), H.yawMax * (hb ? 1.3 : 1));
    S.yr += (ty - S.yr) * Math.min(1, dt * H.turn);
    const g = hb ? H.hb : H.grip / (1 + Math.abs(vl) * H.fall * (K.fwd ? 1.6 : 1)), before = Math.abs(vl);
    vl *= Math.exp(-g * dt); if (!hb && vf > 2) vf += (before - Math.abs(vl)) * 0.18;
  } else {
    S.yr *= Math.pow(0.4, dt);
    // في الطيران: لا دفع للعجلات، ومقاومة الهواء على السرعة كلها (أفقية وعمودية) بقدر مربّعها
    const k = 0.5 * 1.225 * C.cda / C.m * Math.hypot(vf, vl, S.vy) * dt; vf /= 1 + k; vl /= 1 + k; S.vy /= 1 + k;
  }
  S.vx = fx * vf + lx * vl; S.vz = fz * vf + lz * vl;
  const onRoad = S.ground ? (S.onRoad = ed.world.roadUnder(S.x, S.z, S.y)) : S.onRoad;   // الطريق الذي تسير عليه السيارة (وفي الطيران: آخر طريق كانت عليه، فلا يصدّها منحدره)
  S.h += S.yr * dt; S.x += S.vx * dt; S.z += S.vz * dt;
  // الاصطدام: دائرتان أمامية وخلفية كما في اللعبة (والطريق الذي تسير عليه السيارة لا يصدّها منحدره، فتصعد الجسر)
  for (const sg of [1, -1]) {
    const a = { x: S.x + Math.sin(S.h) * 1.25 * sg, z: S.z + Math.cos(S.h) * 1.25 * sg, y: S.ground ? S.y + 1.25 * sg * clamp(S.slope, -3, 3) : S.y, r: 1.05, h: 1.4, step: 0.45, car: true, on: onRoad, vx: S.vx, vz: S.vz }, ax = a.x, az = a.z;   // على المنحدر: ارتفاع السيارة عند الدائرة نفسها
    a.skipTun = ed.world.tunnelsAt(a.x, a.z, a.y, _skip);              // بلاطتا أرضيّة النفق وسقفه لا تصدّان من في جوفه (وجدرانه تصدّ بالرؤوس التي تُرسم بها، كما في اللعبة)
    const hit = ph.collide(a, onPush); if (!hit) continue;
    S.x += a.x - ax; S.z += a.z - az;
    if (hit.depth > 0.011) {
      const vn = S.vx * hit.nx + S.vz * hit.nz;
      if (vn < 0) { // نزيل السرعة المتجهة نحو العائق مع ارتداد خفيف، ونخسر سرعة بقدر قوة الصدمة
        const e = vn < -3 ? 1.25 : 1, loss = Math.min(0.45, -vn * 0.015);
        S.vx -= e * vn * hit.nx; S.vz -= e * vn * hit.nz; S.vx *= 1 - loss; S.vz *= 1 - loss;
        S.yr += sg * (hit.nx * Math.cos(S.h) - hit.nz * Math.sin(S.h)) * vn * 0.05;
      }
    }
  }
  // الأجسام التي تتزحزح: دفعة تحفظ الزخم بين كتلة السيارة وكتلة الجسم، فتخسر السيارة من سرعتها بقدر ثقله وتنعطف بعزم الصدمة
  if (P.bodies && P.bodies.list.length) for (const sg of [1, -1]) {
    const cx = S.x + Math.sin(S.h) * 1.25 * sg, cz = S.z + Math.cos(S.h) * 1.25 * sg;
    const r = P.bodies.hit({ x: cx, z: cz, r: 1.05, y0: S.y, y1: S.y + 1.4, vx: S.vx + S.yr * (cz - S.z), vz: S.vz - S.yr * (cx - S.x), b0: 0.25, b1: 0.75 }, C.m);
    if (!r) continue;
    S.x += r.dx; S.z += r.dz; S.vx += r.jx / C.m; S.vz += r.jz / C.m;
    S.yr += ((r.cz - S.z) * r.jx - (r.cx - S.x) * r.jz) / (C.m * (4.8 * 4.8 + 1.9 * 1.9) / 12);   // عزم الصدمة حول مركز السيارة
  }
  // الارتفاع والميل من العجلتين الأماميتين والخلفيتين (قاعدة العجلات 2.7 م): السيارة تتبع الأرض ما دامت الجاذبية تكفي لإبقائها عليها،
  // وتطير حين تنحني الأرض تحتها أسرع مما تجذبها الجاذبية (فوق قمّة حادّة بسرعة كبيرة) أو عند حافة حقيقية، ثم تهبط بقوانين السقوط
  const hs = Math.hypot(S.vx, S.vz), L2 = C.L / 2, up = Math.max(0, S.slope), step = hs * dt * (1.3 + up);
  // yb: قاعدة السيارة المتوقّعة عند العيّنة — بلاطة الجسر فوقها ليست أرضاً لها (لا تُرفع من تحت الجسر إلى سطحه)
  const gAt = (x, z, yo, yr, yb) => Math.max(ph.floorY(x, z, yo, true, yb), ed.world.groundY(x, z, S.ground ? yr : S.y + 0.6 + hs * dt * 3, yb));   // الطائرة تلتقط الطريق الذي ترتفع أرضه إليها
  // الأرض تحت السيارة في خمس نقاط على طولها: المصدّان والعجلتان والوسط. الحركة من العجلتين (قاعدة العجلات 2.7 م)،
  // وهيئة السيارة المرسومة جسمٌ صلب يستقرّ على أعلاها (عند أسفل منحدر حادّ يرتكز المصدّ فلا يدخل في الأرض)
  const D = [-2.2, -L2, 0, L2, 2.2], Gs = [];
  const SMAX = 7;                                                           // أقصى ميلٍ يُعدّ سفحاً تسير عليه السيارة (≈ 82°) — ما فوقه جدار
  const se = S.ground ? S.slope : clamp(S.vy / Math.max(hs, 1), -SMAX, SMAX);     // ميل الأرض المتوقَّع (في الطيران: اتجاه الحركة)
  for (const d of D) { const e = Math.max(S.y, S.y + se * d); Gs.push(gAt(S.x + fx * d, S.z + fz * d, e + 0.6 + CLR[2], e + 1 + step + CLR[2], S.ground ? undefined : S.y)); }   // (والقاعدة قد تنزل عن قمّة حادّة بقدر خلوص البطن)
  // فوق هوّة عند حافة لا تُحسب العيّنة: ولا ما هبط فجأة تحت خطّ الميل الحالي (طرف منحدر القفز: العجلتان الأماميتان خرجتا منه
  // والخلفيتان تحملان السيارة حتى تغادره، لا «منحدر نازل» وهميّ إلى الأرض البعيدة تحته)
  // «الأرض متّصلة» عند كل عيّنة: قريبةٌ من الخطّ المارّ بالوسط بميل السفح نفسه — لا من الأفق. فالسفح المستوي متّصلٌ مهما اشتدّ ميله
  // (كان القياس من الأفق، فكل سفحٍ أشدّ من ~74° يُحسب جرفاً: يُصفَّر الميل وتستوي السيارة وترتجّ)، والجرف والجدار ما خرج عن ذلك الخطّ
  const gC = Gs[2], gF = Gs[3], gB = Gs[1], plane = Math.abs(gF + gB - 2 * gC) < 0.5 + 0.2 * Math.abs(gF - gB), sK = plane ? (gF - gB) / C.L : (S.ground ? se : 0);
  const ok = Gs.map((g, i) => Math.abs(g - gC - sK * D[i]) < 1 + 3 * Math.abs(D[i]) && (!S.ground || g > gC + se * D[i] - (0.6 + 1.2 * Math.abs(D[i]))));   // (الحافّة تُعرف والسيارة على الأرض، لا في الهبوط)
  const okF = ok[3], okB = ok[1];
  const gy = okF && okB ? Math.max(gC - CLR[2], (gF + gB) / 2) : gC;   // العجلتان على الأرض، وفوق قمّة أعلى من خلوص البطن (30 سم) ترتكز عليها
  const sNow = clamp(okF && okB ? (gF - gB) / C.L : okF ? (gF - gC) / L2 : okB ? (gC - gB) / L2 : 0, -SMAX, SMAX);
  const kap = okF && okB ? (gF - 2 * gC + gB) / (L2 * L2) : 0;   // انحناء الأرض تحت السيارة (سالب فوق القمّة)
  // خطّ الارتكاز: يمرّ بنقطتين ولا تعلوه نقطة أخرى، وأدناها. العجلتان تلمسان الأرض، والمصدّان والبطن أعلى منها بـ 30 سم:
  // فلا يرتكز جسم السيارة عليها إلا إذا ارتفعت الأرض تحتها أكثر من ذلك (في المنحنى المقعّر تبقى العجلتان على السطح)
  const Gc = Gs.map((g, k) => g - CLR[k]);
  let showY = gy, showS = sNow, best = Infinity;
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) {
    if (!ok[i] || !ok[j]) continue;
    const sl = (Gc[j] - Gc[i]) / (D[j] - D[i]), y0 = Gc[i] - sl * D[i];
    let fit = true; for (let k = 0; k < 5; k++) if (ok[k] && Gc[k] > y0 + sl * D[k] + 1e-3) { fit = false; break; }
    if (fit && y0 < best) { best = y0; showY = Math.max(gy, y0); showS = clamp(sl, -SMAX, SMAX); }
  }
  const free = S.y + S.vy * dt - 0.5 * GR * dt * dt;
  const stay = !S.ground ? free <= gy + 0.002                  // هبوط
    : hs * hs * -kap > GR * 1.1 ? false                         // القمّة أشدّ انحناءً مما تقدر عليه الجاذبية: تطير (والتعليق يمدّ العجلات قليلاً قبل ذلك)
      : free - gy <= 0.06;                                      // تبقى على الأرض (والتعليق يمتصّ النزول الصغير)، وما زاد حافةٌ تسقط منها
  if (_debug.trace) _debug.trace.push([+S.x.toFixed(2), +S.y.toFixed(2), +S.vy.toFixed(2), +S.slope.toFixed(2), +gC.toFixed(2), +gF.toFixed(2), +gB.toFixed(2), +free.toFixed(2), +kap.toFixed(3), +sNow.toFixed(2), stay ? 1 : 0, +hs.toFixed(1)]);
  if (stay) {
    const csN = 1 / Math.hypot(1, sNow), snN = sNow * csN;
    let vfh = S.vx * fx + S.vz * fz, u;
    if (!S.ground) { u = vfh * csN + S.vy * snN; S.land = true; }   // الهبوط: تبقى مركّبة السرعة على طول السطح وتضيع العمودية عليه (الصدمة)
    else {                                                      // على الأرض: السرعة على طول السطح نفسها، واتجاهها مع الميل الجديد
      u = vfh / cs0;
      // انعطاف الأرض نحو الأعلى: المنحنى السلس (نصف قطره 6 م فأكثر، كمنحدر القفز) تتبعه السيارة بلا خسارة — قوّته عمودية على الحركة؛
      // أما الزاوية الحادّة (أسفل جدار أو منحدر مفاجئ) فيرتطم بها المصدّ: التعليق يمتصّ حتى 2.5g، وما زاد صدمةٌ تأخذ من السرعة
      const dth = (Math.atan(sNow) - Math.atan(S.slope)) * Math.sign(u), au = Math.abs(u);
      if (dth > 0) { const ex = au * Math.sin(dth) - Math.max(2.5 * GR, au * au / 6) * dt; if (ex > 0) u = Math.sign(u) * Math.max(0, au * Math.cos(dth) - 0.8 * ex); }
    }
    const vlh = S.vx * lx + S.vz * lz; vfh = u * csN;
    S.vx = fx * vfh + lx * vlh; S.vz = fz * vfh + lz * vlh;
    S.y = gy; S.ground = true; S.slope = sNow; S.vy = u * snN;
  } else {
    S.y = free; S.vy -= GR * dt; S.ground = false;
    // بطن الجسر فوقها سقفٌ يردّها إن صعدت إليه (من قفزة أو ارتداد تحت الجسر)، فلا تخترق البلاطة لتقع على سطحه
    // (السقف عند كل نقطة من سقف السيارة المائلة معها، وما كان السقف فوقه قبل حركة هذا الإطار — كأرض الطريق الصاعد أمامها — ليس سقفاً)
    if (S.vy > 0) {
      const bs = -Math.tan(S.pitch); let over = 0;
      for (const d of [-1.6, 0, 1.6]) { const roof = S.y + d * bs + 1.4, c = ed.world.ceilY(S.x + fx * d, S.z + fz * d, roof - S.vy * dt - 0.05); if (roof > c) over = Math.max(over, roof - c); }
      if (over > 0) { S.y -= over; S.vy = -0.25 * S.vy; }
    }
  }
  S.showY = showY; S.showS = showS; S.near = !S.ground && S.y - showY < 1.6;   // طائرة قرب الأرض (عن حافة القمّة): تميل معها
  if (S.y < -30) spawn();                               // الفراغ مفتوح: لا تعود السيارة إلى البداية مهما ابتعدت
  const tp = S.ground || S.near ? -Math.atan(S.showS ?? S.slope) : -Math.atan2(S.vy, Math.max(6, Math.hypot(S.vx, S.vz))) * 0.6;
  S.pitch += (tp - S.pitch) * (S.land || S.ground ? 1 : Math.min(1, dt * (S.near ? 14 : 3))); S.land = false;   // على الأرض وعند الهبوط: مع ميلها فوراً
  // الهيئة المرسومة لا تدخل في الأرض أبداً: تُرفع حتى تكون النقاط الخمس كلها فوق ما تحتها
  const bs = -Math.tan(S.pitch); let dispY = S.ground || S.near ? Math.max(S.y, showY) : S.y;
  for (let k = 0; k < 5; k++) if (ok[k]) dispY = Math.max(dispY, Gs[k] - CLR[k] - D[k] * bs);
  // الميل الجانبي مع الأرض: فوق سفح التلّ تميل السيارة مع المنحدر
  // وضع السيارة من عموديّ السطح تحتها: السفح المستوي (جانباه متناظران حول وسطه) تميل معه كلَّ ميله فتبقى عجلاتها الأربع عليه،
  // ومقدار الميل الجانبي جيبُه = الميل الجانبي ÷ طول العمودي (يُدار حول محورها بعد أن مال أنفها مع السفح). والحافّة (جانبٌ يهوي) يؤخذ لها ميل الجانب الباقي
  const yb = S.ground ? undefined : S.y, yL = ph.floorY(S.x + lx * 0.92, S.z + lz * 0.92, S.y + 3, true, yb), yR = ph.floorY(S.x - lx * 0.92, S.z - lz * 0.92, S.y + 3, true, yb);
  let tr = 0;
  if (S.ground && Math.abs(yL - yR) > 0.03) { const dL = yL - gC, dR = yR - gC, flat = Math.abs(dL + dR) < 0.35 + 0.18 * Math.abs(dL - dR), sL = flat ? (yL - yR) / 1.84 : (Math.abs(dL) < Math.abs(dR) ? dL : -dR) / 0.92; tr = clamp(Math.asin(sL / Math.hypot(1, sL, showS)), -1.36, 1.36); }
  S.roll = (S.roll || 0) + (tr - (S.roll || 0)) * Math.min(1, dt * 10);
  // في الماء تغوص السيارة بقدر عمقه، ويطشّ الماء عند اقتحامه
  S.sink = (S.sink || 0) + (Math.min(wd * 0.35, 0.42) - (S.sink || 0)) * Math.min(1, dt * 3);
  const v0 = Math.hypot(S.vx, S.vz);
  if (P.fx && wd > 0.12 && !P.wIn && (v0 > 4 || (!wasGround && vyIn < -3))) {
    P.fx.splashBurst(S.x + fx * 1.2, S.y, S.z + fz * 1.2, clamp(Math.max(v0 / 14, -vyIn / 8), 0.4, 2), S.vx, S.vz);
    for (let k = 0; k < 12; k++) { const a = Math.random() * 6.283, r = 1 + Math.random() * 3.5; P.fx.foam(S.x + Math.cos(a) * r, S.y, S.z + Math.sin(a) * r, 1.1 + Math.random() * 1.8, 0.85); }
  }
  if (wd > 0.12) P.wIn = true; else if (wd < 0.05) P.wIn = false;
  const c = P.car; c.position.set(S.x, dispY - S.sink, S.z); c.rotation.set(S.pitch, S.h, S.roll + clamp(-vl * 0.012, -0.08, 0.08));
  sandFx(dt, wasGround, vyIn);
  // لوحات الإجابة تطير عند صدمها كما في اللعبة
  for (const b of P.boards) if (b.state === 'up' && Math.hypot(b.x - S.x, b.z - S.z) < 2.9 && Math.abs(b.y - S.y) < 2.5) {
    b.state = 'fly'; b.t = 0; const v = Math.hypot(S.vx, S.vz); b.vel.set(S.vx * 0.7, 6 + v * 0.15, S.vz * 0.7); b.spin.set(Math.random() * 6 - 3, Math.random() * 4 - 2, Math.random() * 6 - 3);
  }
  // الكاميرا تتبع السيارة
  const cam = ed.camera, v = Math.hypot(S.vx, S.vz);
  let dh = S.h - S.camH; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); S.camH += dh * Math.min(1, dt * 3.2);
  _t.set(S.x - Math.sin(S.camH) * (8.2 + v * 0.08), S.y + 2.9 + v * 0.025, S.z - Math.cos(S.camH) * (8.2 + v * 0.08));
  cam.position.lerp(_t, 1 - Math.pow(0.0008, dt));
  {                                                       // الكاميرا لا تدخل ردم الطريق (صلبٌ إلى الأرض): والسيارة فوقه تعلوه معها، وإلا تقترب من السيارة إلى ما قبل جداره
    const W = ed.world, p = cam.position, h = W.fillAt(p.x, p.z, p.y - 0.3);
    if (h !== null) {
      if (P.S.y >= h - 0.6) p.y = Math.max(p.y, h + 0.7);
      else {
        const sx = P.S.x, sz = P.S.z, sy = P.S.y + 1.2, dx = p.x - sx, dz = p.z - sz, dy = p.y - sy, L = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(L / 0.25));
        let k = 1; for (; k <= n; k++) { const f = k / n; if (W.fillAt(sx + dx * f, sz + dz * f, sy + dy * f - 0.3) !== null) break; }
        const f = Math.max(0, (k - 1) / n - 0.3 / Math.max(L, 0.3)); p.set(sx + dx * f, sy + dy * f, sz + dz * f);
      }
    }
  }
  {                                                       // السيارة تحت جسر: تبقى الكاميرا تحت بطنه معها (لا داخل البلاطة ولا فوق سطحه)
    const c = ed.world.ceilY(cam.position.x, cam.position.z, P.S.y + 1.2);
    if (cam.position.y > c - 0.3) cam.position.y = Math.max(c - 0.3, P.S.y + 0.8);
    else { const sb = ed.world.slabAt(cam.position.x, cam.position.z, cam.position.y); if (sb && P.S.y >= sb.top - 0.5) cam.position.y = sb.top + 0.7; }   // والسيارة فوقه: فوق سطحه
  }
  const fl = ed.world.groundY(cam.position.x, cam.position.z, cam.position.y + 2, cam.position.y) + 0.7; if (cam.position.y < fl) cam.position.y = fl;   // سطح الجسر فوقها ليس أرضاً لها
  cam.lookAt(_v.set(S.x + fx * 3.5 + S.vx * 0.05, S.y + 1.1, S.z + fz * 3.5 + S.vz * 0.05));
  cam.fov += (56 + Math.min(v, 60) * 0.3 - cam.fov) * (1 - Math.pow(0.05, dt));
  if (_debug.cam) {                                       // للفحص الآلي فقط: [يمين، أعلى، خلف] للموضع ثم لنقطة النظر، منسوبةً للسيارة
    const o = _debug.cam, q = (r, u, b) => _v.set(S.x - lx * r - fx * b, S.y + u, S.z - lz * r - fz * b);
    cam.position.copy(q(o[0], o[1], o[2])); cam.lookAt(q(o[3] || 0, o[4] === undefined ? 1 : o[4], o[5] || 0)); cam.fov = 58;
  }
  cam.updateProjectionMatrix();
  const sp2 = $('pspeed'); if (sp2) sp2.textContent = Math.round(Math.hypot(v, S.vy) * 3.6) + ' كم/س';   // السرعة على طول الطريق (في الطلعة والنزلة أيضاً)
  showPos(S.x, S.y, S.z, S.h);
  return _v.set(S.x, S.y, S.z);
}

// الموضع بالأرقام في الزاوية اليمنى السفلى (لتحديد المكان بدقة في الملاحظات): س و ع بإحداثيات الخريطة نفسها (x و z في ملفها)،
// والارتفاع (y) بالمتر، والاتجاه بالدرجات (0 نحو ع الموجب، 90 نحو س الموجب). الأرقام معزولةً باتجاه اليسار-اليمين فلا تنقلب إشارة السالب
let _posTxt = '';
function showPos(x, y, z, h) {
  const e = $('ppos'); if (!e) return;
  const n = (v, k) => '\u2066' + (Math.abs(v) < 0.5 * Math.pow(10, -k) ? 0 : v).toFixed(k) + '\u2069', d = Math.round(((h * 180 / Math.PI) % 360 + 360) % 360) % 360;
  const t = `س ${n(x, 1)}  ·  ع ${n(z, 1)}\nالارتفاع ${n(y, 2)} م  ·  الاتجاه \u2066${d}°\u2069`;
  if (t !== _posTxt) { _posTxt = t; e.textContent = t; }
}

// ---------------- المشي ----------------
function walk(dt) {
  const W = P.W, K = P.K, ph = P.phys;
  let f = (K.fwd ? 1 : 0) - (K.back ? 1 : 0) + P.joy.y, s = (K.right ? 1 : 0) - (K.left ? 1 : 0) + P.joy.x;
  const l = Math.hypot(f, s); if (l > 1) { f /= l; s /= l; }
  const wd = W.ground ? ed.world.waterAt(W.x, W.z, W.y) : 0, wk = clamp(wd / 0.9, 0, 1), wg = W.ground;     // الماء يبطئ المشي بقدر عمقه
  const sp = (K.run ? 5.9 : 4.7) * (1 - 0.55 * wk), fx = Math.sin(W.yaw), fz = Math.cos(W.yaw), k = Math.min(1, dt * (W.ground ? 12 : 2.5));
  W.vx += ((fx * f - fz * s) * sp - W.vx) * k; W.vz += ((fz * f + fx * s) * sp - W.vz) * k;
  const onRoadW = W.ground ? ed.world.roadUnder(W.x, W.z, W.y) : null;
  W.x += W.vx * dt; W.z += W.vz * dt;
  const a = { x: W.x, z: W.z, y: W.y, r: 0.32, h: 1.78, step: 0.5, on: onRoadW, vx: W.vx, vz: W.vz, skipTun: ed.world.tunnelsAt(W.x, W.z, W.y, _skip) }; ph.collide(a); W.x = a.x; W.z = a.z;
  if (P.bodies && P.bodies.list.length) { const r = P.bodies.hit({ x: W.x, z: W.z, r: 0.32, y0: W.y, y1: W.y + 1.78, vx: W.vx, vz: W.vz, b0: 0.05, b1: 0.55 }, 75); if (r) { W.x += r.dx; W.z += r.dz; } }   // يركل الخفيف ويصدّه الثقيل
  if (W.ground && K.brake) { W.vy = 7.1; W.ground = false; K.brake = ed.touch ? 0 : K.brake; }
  const gy = ph.floorY(W.x, W.z, W.y + 0.5, false, W.y), free = W.y + W.vy * dt - 0.5 * G * dt * dt;
  if (W.vy <= 0 && gy >= free - (W.ground ? 0.3 : 0.002)) { W.y = gy; W.vy = 0; W.ground = true; } else { W.y = free; W.vy -= G * dt; W.ground = false; }
  if (W.y < -30) spawn();
  W.sink = (W.sink || 0) + (Math.min(wd * 0.75, 0.85) - (W.sink || 0)) * Math.min(1, dt * 4);      // يخوض في الماء: تنخفض العين بقدر العمق
  const ws = Math.hypot(W.vx, W.vz);
  if (P.fx && wd > 0.03 && W.ground && ws > 0.6) P.fx.splash(6, W.x + fx * 0.35, W.y, W.z + fz * 0.35, W.vx / ws, W.vz / ws, clamp(ws / 6, 0, 1) * 0.55 * (0.4 + 0.6 * Math.min(1, wd / 0.5)), W.vx, W.vz, dt, 0, 0, true);
  if (P.fx && !wg && W.ground && ed.world.waterAt(W.x, W.z, W.y) > 0.1) P.fx.splashBurst(W.x, W.y, W.z, 0.45, W.vx, W.vz);
  W.eye += (W.y + 1.62 - W.sink - W.eye) * Math.min(1, dt * 16);
  const cam = ed.camera; cam.rotation.order = 'YXZ'; cam.position.set(W.x, W.eye, W.z); cam.rotation.set(W.pitch, W.yaw + Math.PI, 0);
  if (Math.abs(cam.fov - 74) > 0.01) { cam.fov = 74; cam.updateProjectionMatrix(); }
  const sp2 = $('pspeed'); if (sp2) sp2.textContent = '';
  showPos(W.x, W.y, W.z, W.yaw);
  return _v.set(W.x, W.y, W.z);
}

function update(dt, manual) {
  if (!ed.playing || (_debug.hold && manual !== true)) return;   // hold: الفحص الآلي يحرّك الزمن بنفسه
  const focus = (P.mode === 'drive' ? drive(dt) : walk(dt)).clone();
  for (const b of P.boards) {
    b.t += dt;
    if (b.state === 'up') { const o = b.obj, tg = Math.atan2(ed.camera.position.x - b.x, ed.camera.position.z - b.z); o.rotation.y += Math.atan2(Math.sin(tg - o.rotation.y), Math.cos(tg - o.rotation.y)) * Math.min(1, dt * 3); o.children[0].position.y = 2.55 + Math.sin(b.t * 2 + b.x) * 0.08; }
    else { const o = b.obj; o.position.addScaledVector(b.vel, dt); b.vel.y -= 18 * dt; o.rotation.x += b.spin.x * dt; o.rotation.z += b.spin.z * dt; if (b.t > 3.2) { b.state = 'up'; b.t = 0; o.position.set(b.x, b.y, b.z); o.rotation.set(0, 0, 0); } }
  }
  for (const p of P.planes) {
    p.t = (p.t + p.speed * dt / p.len) % 1;
    const a = p.curve.getPointAt(p.t), tg = p.curve.getTangentAt(p.t);
    p.obj.position.copy(a); p.obj.rotation.y = Math.atan2(tg.x, tg.z);
  }
  for (const q of P.flying) {
    if (q.rest) continue; const o = q.obj;
    o.position.addScaledVector(q.vel, dt); q.vel.y -= G * dt; o.rotation.x += q.spin.x * dt; o.rotation.z += q.spin.z * dt;
    const gy = ed.world.groundY(o.position.x, o.position.z, o.position.y + 0.5, o.position.y); if (o.position.y <= gy && q.vel.y < 0) { o.position.y = gy; q.rest = true; }
  }
  if (P.bodies) P.bodies.step(dt);
  if (P.fx) P.fx.update(dt, ed.camera, P.mode === 'drive' ? focus : null);
  ed.world.env.update(dt, ed.camera, focus, 70);
}

export function initPlay() {
  ed.on('frame', update);
  addEventListener('keydown', (e) => {
    if (!ed.playing) return;
    if (e.code === 'Escape') { e.preventDefault(); stopPlay(); return; }
    if (e.code === 'KeyR') { spawn(); return; }
    if (KM[e.code]) { P.K[KM[e.code]] = 1; e.preventDefault(); }
  });
  addEventListener('keyup', (e) => { if (ed.playing && KM[e.code]) P.K[KM[e.code]] = 0; });
  addEventListener('blur', () => { P.K = {}; });
  document.addEventListener('pointerlockchange', () => { P.locked = document.pointerLockElement === ed.canvas; const n = $('plock'); if (n) n.style.display = P.locked || ed.touch ? 'none' : ''; });
  document.addEventListener('mousemove', (e) => { if (!ed.playing || P.mode !== 'walk' || !P.locked) return; const W = P.W; W.yaw -= e.movementX * 0.0023; W.pitch = clamp(W.pitch - e.movementY * 0.0023, -1.45, 1.45); });
  // النظر باللمس: اسحب بإصبعك على العالم
  let lid = null, lx = 0, ly = 0;
  ed.canvas.addEventListener('pointerdown', (e) => { if (!ed.playing || P.mode !== 'walk') return; if (e.pointerType === 'mouse') { if (!P.locked) lock(); return; } lid = e.pointerId; lx = e.clientX; ly = e.clientY; });
  ed.canvas.addEventListener('pointermove', (e) => { if (!ed.playing || e.pointerId !== lid || P.mode !== 'walk') return; const W = P.W; W.yaw -= (e.clientX - lx) * 0.006; W.pitch = clamp(W.pitch - (e.clientY - ly) * 0.006, -1.45, 1.45); lx = e.clientX; ly = e.clientY; });
  const end = (e) => { if (e.pointerId === lid) lid = null; };
  ed.canvas.addEventListener('pointerup', end); ed.canvas.addEventListener('pointercancel', end);
}
export const _debug = { P, update };
