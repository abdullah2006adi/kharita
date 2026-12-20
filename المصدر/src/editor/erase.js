// الممحاة: فرشاة دائرية تمسح فقط ما تلمسه مما بدأ عليه الضغط — من المساحة (والتلّ والماء) الجزءَ الذي تمرّ عليه بحجمها
// (زاوية أو حافّة أو بقعة صغيرة: يُحفظ ضرباتٍ في العنصر erase)، ومن الجدار ما تمرّ عليه من طوله، ومن الطريق: يُمحى من أصله حيث تلمسه الفرشاة
// — بعرضه كله، بسطحه وخطوطه وحواجزه وأعمدته واصطدامه ونقاطه — فينقسم طريقين أو يقصر (kit/roadcut.js). والنفق كذلك: حيث تلمسه الفرشاة يُقصّ
// بعرضه كله (جدرانه وسقفه وأرضيّته وفتحة الأرض فوقه)، فينقسم نفقين بفوهتين جديدتين أو يقصر. والمبنى والجسم والعلامة تُمسح كلها بالنقر عليها. المسح يظهر أثناء السحب، ويُثبَّت عند الإفلات (Ctrl+Z يعيده)
// حجم الفرشاة يختاره المستخدم (شريط الممحاة، أو Ctrl مع عجلة الماوس). والممحاة تُفتح أيضاً من خصائص العنصر المحدَّد (طريق، مساحة، جدار) فتكون
// مقيَّدةً به: لا يُمسح إلا منه ما دام هو المحدَّد، أيّاً كان ما فوقه أو تحته
import * as THREE from 'three';
import { ed } from './core.js';
import { pick, surfaceHit, placeBox } from './view.js';
import { remove, commit, deselect, select } from './actions.js';
import { revert } from './history.js';
import { newId, r2, DEG, toLocal, cutRoad, brushSpan, keepOf, mergeIv, RoadShape, tunnelPoints, tunnelDims } from '../kit/index.js';
import { tunnelBase, syncMouths } from './tunnels.js';
import { toast } from './dom.js';

/** حجم الفرشاة بالدرجات (ed.defaults.erase.size): كل درجة 6 بكسل من نصف قطرها على الشاشة — والتقريب يدقّق المسح والتبعيد يوسّعه */
export const ERASE_MIN = 1, ERASE_MAX = 40;
const BRUSH_STEP = 6;
const brushPx = () => BRUSH_STEP * Math.max(ERASE_MIN, Math.min(ERASE_MAX, ed.defaults.erase.size || 4));
/** يكبّر الفرشاة أو يصغّرها درجات (d موجب أو سالب). يعيد true إن تغيّرت */
export function eraseSize(d) { const D = ed.defaults.erase, v = Math.max(ERASE_MIN, Math.min(ERASE_MAX, Math.round((D.size || 4) + d))); if (v === D.size) return false; D.size = v; return true; }
/** ما يُمسح منه جزءٌ بالفرشاة (فتُعرض الممحاة في خصائصه): الطريق والمساحة والجدار والنفق. والمبنى والجسم والعلامة تُمسح كلها */
export const erasable = (e, kind) => !!e && (kind === 'roads' || kind === 'areas' || kind === 'walls');
/** اسم ما قُيّدت به الممحاة */
export const ONLY_NAME = { roads: 'الطريق المحدَّد وحده', areas: 'المساحة المحدَّدة وحدها', walls: 'الجدار المحدَّد وحده', tun: 'النفق المحدَّد وحده' };
export const onlyName = (L) => ONLY_NAME[L.tun ? 'tun' : L.kind];

/** منحنى محور النفق كما يُبنى (tunnelPath يبنيه بالإعداد نفسه): عليه تُقاس الفرشاة ويُقصّ. ارتفاعاته فوق قاعدة النفق */
function tunShape(t) { return new RoadShape({ type: 'asphalt', width: Math.max(2, Math.min(60, t.thick || 12)), points: tunnelPoints(t).map((p) => [p[0], p[1] || 0, p[2]]), level: true }); }
/** أجزاء النفق الباقية بعد مسح المدى iv (مسافات على محوره): نقاط المستخدم فيها كما هي، وفوهتان جديدتان على محوره حيث قُصّ،
 *  وكل نقطة في موضعها المطلق نفسه (قاعدة النفق تتبع أرض فوهتيه، فتتغيّر بالقصّ: تُعاد الارتفاعات فوقها) */
export function cutTunnel(t, sh, iv, b0) {
  const pseudo = { points: tunnelPoints(t).map((p) => [p[0], p[1] || 0, p[2]]), width: t.thick || 12, level: true };
  const { _id, points, from, to, ...rest } = t;
  return cutRoad(pseudo, sh, iv).map((q) => {
    const n = { ...rest, points: q.points }; syncMouths(n);
    const b = tunnelBase(n); for (const p of n.points) p[1] = r2(p[1] + b0 - b);
    return n;
  });
}

/** أجزاء الجدار الباقية بعد مسح المدى iv (نسب من 0 إلى 1 على طوله) */
export function cutWall(w, iv) {
  const [ax, az] = w.from, [bx, bz] = w.to, L = Math.hypot(bx - ax, bz - az) || 1e-6;
  const keep = keepOf(mergeIv(iv.map(([a, b]) => [Math.max(0, a), Math.min(1, b)])), 1, false).filter(([a, b]) => (b - a) * L > 0.3);
  const { _id, from, to, ...rest } = w, P = (t) => [r2(ax + (bx - ax) * t), r2(az + (bz - az) * t)];
  return keep.map(([a, b]) => ({ ...rest, from: P(a), to: P(b) }));
}

/** طول بكسل واحد بالمتر عند النقطة p */
function mPerPxAt(p) {
  const c = ed.camera, h = ed.canvas.clientHeight || innerHeight;
  return c.position.distanceTo(p) * 2 * Math.tan((c.fov * Math.PI) / 360) / h;
}

/** هل مُسح العنصر كله تقريباً (فيُحذف)؟ */
function allErased(e, kind) {
  const W = ed.world; let n = 0, k = 0;
  if (kind === 'areas') {
    const rot = (e.rot || 0) * DEG, c = Math.cos(rot), s = Math.sin(rot), hw = e.size[0] / 2, hd = e.size[1] / 2, N = 14;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const lx = (-1 + (2 * i + 1) / N) * hw, lz = (-1 + (2 * j + 1) / N) * hd; if (e.shape === 'circle' && (lx * lx) / (hw * hw) + (lz * lz) / (hd * hd) > 1) continue;
      n++; if (W.erasedAt(e, e.pos[0] + lx * c + lz * s, e.pos[1] - lx * s + lz * c)) k++;
    }
  } else {
    const sh = W.shapeOf(e); if (!sh) return false;
    for (let i = 0; i < sh.N; i += 2) for (const o of [-0.7, 0, 0.7]) { n++; if (W.erasedAt(e, sh.x[i] + sh.nx[i] * sh.hw * o, sh.z[i] + sh.nz[i] * sh.hw * o)) k++; }
  }
  return n > 0 && k >= n * 0.985;
}

export const eraseTool = {
  id: 'erase', name: 'ممحاة', icon: 'eraser', st: null, ringObj: null,
  only: null,             // الممحاة مقيَّدة بالمحدَّد: { kind, set: ما يُمسح منه (هو، ثم ما بقي من قطعه إن قُصّ), ids: أرقامها (ليُعرف بعد التراجع) }
  pend: null, keep: false,
  hint() {
    const L = this.only, size = 'الحجم من الشريط أسفل الشاشة، أو Ctrl مع عجلة الماوس';
    if (L) return 'الممحاة مقيَّدة: تمحو من ' + onlyName(L) + '، ولا تمسّ ما فوق' + (L.kind === 'areas' ? 'ها ولا ما تحتها' : 'ه ولا ما تحته') + ' · ' + size + ' · «تم» أو Esc للرجوع · Ctrl+Z يعيد ما مُسح';
    return 'اضغط على ما تريد المسح منه واسحب: من المساحة والتلّ والماء يُمسح ما تلمسه الفرشاة فقط، والطريق والنفق يُمحيان من أصلهما حيث تلمسهما (بعرضهما كله) · ' + size + ' · المبنى والجسم يُمسح كله بنقرة · Ctrl+Z يعيد ما مُسح';
  },
  /** تُفتح الممحاة مقيَّدةً بعنصر (من زرّ «ممحاة» في خصائصه): يبقى محدَّداً، ولا يُمسح إلا منه */
  lockTo(e, kind) {
    const L = { kind, set: new Set([e]), ids: [e._id], tun: !!e.tunnel };
    if (ed.tool === 'erase') { this.only = L; ed.emit('tool'); ed.emit('hint'); return; }
    this.pend = L; ed.setTool('erase', true);
  },
  enter() { this.only = this.pend; this.pend = null; },
  key(e) {
    if (e.code === 'Escape' && this.only && !this.st && !document.querySelector('.modal-back')) { ed.setTool('select'); return true; }
    // Ctrl مع + أو −: تكبير الفرشاة وتصغيرها (وCtrl مع عجلة الماوس في input.js)
    const d = !(e.ctrlKey || e.metaKey) ? 0 : e.code === 'Equal' || e.code === 'NumpadAdd' ? 1 : e.code === 'Minus' || e.code === 'NumpadSubtract' ? -1 : 0;
    if (d) { this.resize(d); return true; }
    return false;
  },
  /** يكبّر الفرشاة أو يصغّرها درجات، ويُري دائرتها بحجمها الجديد حيث المؤشّر */
  resize(d) { if (d && eraseSize(d)) ed.emit('tool'); if (this.lastRay) this.ring({ ray: this.lastRay }); },
  down(ev) {
    const L = this.only;
    if (ed.sel && !L) deselect();
    const hit = L ? null : pick(ev.ray), st = this.st = { hit, mode: null, targets: [], roads: new Map(), walls: new Map(), tuns: new Map(), gen: new Set(), last: null, changed: false, t: 0, r0: 0, locked: !!L };
    // ما بدأ عليه الضغط هو ما يُمسح منه طوال هذه السحبة (كممحاة الطبقة الواحدة): لا يتعدّاه إلى ما تحته. والمقيَّدة: المحدَّد نفسه أيّاً كان ما تحت المؤشّر
    // ركن فم الفرع المستدير (المثلّث بين الفرع والأصل): يُمسح كله بنقرة الممحاة عليه (يُحفظ في الفرع noCorner، وCtrl+Z يعيده)
    const cp = !L && surfaceHit(ev.ray), cr = cp && ed.world.cornerAt(cp.x, cp.z);
    if (cr && cr.road && ed.map.roads.includes(cr.road) && !cr.road._lock && !cr.road._hide) {
      const R = cr.road; R.noCorner = [...new Set([...(R.noCorner || []), cr.key])]; st.mode = 'corner';
      ed.world.refreshAllRoads(); ed.invalidate(); commit(); this.ring(ev); return 'tool';
    }
    if (L) this.aim(st, ev);
    else if (hit && hit.kind === 'walls' && !hit.e.tunnel) st.mode = 'walls';
    else if (hit && hit.kind === 'walls') this.tunMode(st, hit.e, ev);
    else if (hit && hit.kind === 'roads') this.roadMode(st, hit.e, ev);
    else if (hit && hit.kind === 'areas') this.areaMode(st, hit.e);
    this.stamp(ev); this.ring(ev);
    return 'tool';
  },
  /** الطريق يُمحى من أصله: حيث تلمسه الفرشاة يُقصّ بعرضه كله (لا «مسح لون» يُبقي اصطدامه وحواجزه ونقاطه). list: الطرق التي يجوز قصّها في هذه السحبة */
  roadMode(st, road, ev, list) {
    st.mode = 'cut'; st.cutList = list || [road];
    // الفرشاة تبقى على مستوى الطريق الذي بدأ عليه الضغط: على الجسر المرتفع تتحرّك على ارتفاعه (لا على الأرض تحته)، فتمحو منه حيث تمرّ
    // ولو خرجت قليلاً عن حافّته — كما تمحو الطريق الذي على الأرض
    const sh = !list && ed.world.shapeOf(road), hp = st.hit && st.hit.point;
    if (sh && hp) { const loc = sh.locate(hp.x, hp.z, 1e7); if (loc) st.cutY = loc.y + (sh.lift || 0); }
  },
  /** النفق يُقصّ من أصله حيث تلمسه الفرشاة. list: الأنفاق التي يجوز قصّها في هذه السحبة (الممحاة المقيَّدة) */
  tunMode(st, t, ev, list) {
    st.mode = 'tun'; st.tunList = list || [t];
    const p = this.tunHit(st, ev.ray), hp = st.hit && st.hit.point;
    st.cutY = p ? p.y : hp ? hp.y : tunnelBase(t) + (tunnelPoints(t)[0][1] || 0);
  },
  /** أقرب ما تحت الشعاع من جسم الأنفاق التي تُقصّ (جدرانها وسقفها وأرضيّتها الظاهرة) */
  tunHit(st, ray) {
    const rc = this.rc || (this.rc = new THREE.Raycaster()); rc.ray.copy(ray); rc.near = 0; rc.far = Infinity;
    let best = null;
    for (const t of st.tunList) {
      const en = st.tuns.get(t);
      for (const p of en ? en.cur : [t]) {
        const v = ed.world.viewOf(p); if (!v || !v.obj) continue;
        const x = rc.intersectObject(v.obj, true).find((h) => h.object.isMesh && h.object.visible !== false && (!h.object.parent || h.object.parent.visible !== false));
        if (x && (!best || x.distance < best.distance)) best = x;
      }
    }
    return best ? best.point.clone() : null;
  },
  /** موضع الفرشاة أثناء قصّ نفق: على جسمه تحت المؤشّر، وإلا على مستوى آخر موضعٍ لها عليه */
  tunPoint(st, ray) {
    const p = this.tunHit(st, ray); if (p) { st.cutY = p.y; return p; }
    if (Math.abs(ray.direction.y) < 1e-6) return null;
    const t = (st.cutY - ray.origin.y) / ray.direction.y; return t > 0 ? ray.at(t, new THREE.Vector3()) : null;
  },
  /** موضع الفرشاة أثناء محو طريقٍ واحد: على سطحه تحت المؤشّر، أو على جانبه وأعمدته وحواجزه (على ارتفاع سطحه فوق ذلك الموضع)،
   *  وإلا على مستواه (ارتفاعه حيث مرّت الفرشاة آخر مرّة) — فلا تسقط الفرشاة إلى الأرض تحت الجسر */
  cutPoint(st, ray) {
    const road = st.cutList[0], en = st.roads.get(road), cur = en ? en.cur : [road], rc = this.rc || (this.rc = new THREE.Raycaster());
    rc.ray.copy(ray); rc.near = 0; rc.far = Infinity;
    const onRoad = (r, p) => { const sh = ed.world.shapeOf(r), loc = sh && sh.locate(p.x, p.z, 1e7); if (loc && Math.abs(loc.d) < sh.hw + 6) { st.cutY = loc.y + (sh.lift || 0); p.y = st.cutY; } return p; };
    let best = null, br = null;
    for (const r of cur) {
      const v = ed.world.viewOf(r); if (!v || !v.obj || !v.obj.children[0]) continue;
      const x = rc.intersectObject(v.obj.children[0], false)[0]; if (x && (!best || x.distance < best.distance)) { best = x; br = null; }
    }
    if (best) { st.cutY = best.point.y; return best.point.clone(); }
    for (const r of cur) {
      const v = ed.world.viewOf(r); if (!v || !v.obj) continue;
      const x = rc.intersectObject(v.obj, true).find((h) => h.object.isMesh && h.object.visible !== false); if (x && (!best || x.distance < best.distance)) { best = x; br = r; }
    }
    if (best) return onRoad(br, best.point.clone());
    if (Math.abs(ray.direction.y) < 1e-6) return null;
    const t = (st.cutY - ray.origin.y) / ray.direction.y; if (t <= 0) return null;
    return onRoad(road, ray.at(t, new THREE.Vector3()));
  },
  /** المساحة (والمدمجة كيانٌ واحد: يُمسح منها ومن كل ما دُمج فيها) */
  areaMode(st, a) {
    st.mode = 'mask'; st.host = a; st.targets = [{ e: a, kind: 'areas' }];
    if (a.parts) { for (const q of a.parts.areas || []) st.targets.push({ e: q, kind: 'areas' }); for (const q of a.parts.roads || []) st.targets.push({ e: q, kind: 'roads' }); }
  },
  /** الممحاة المقيَّدة: ما يُمسح منه هو المحدَّد (أو أقرب ما بقي من قطعه إلى المؤشّر) */
  aim(st, ev) {
    const L = this.only, items = [...L.set].filter((e) => ed.map[L.kind].includes(e)); if (!items.length) return;
    if (L.kind === 'walls' && items.some((w) => w.tunnel)) { this.tunMode(st, items.find((w) => w.tunnel), ev, items.filter((w) => w.tunnel)); return; }
    if (L.kind === 'walls') { st.mode = 'walls'; st.onlyWalls = new Set(items); return; }
    if (L.kind === 'areas') { this.areaMode(st, items[0]); return; }
    const p = surfaceHit(ev.ray); let best = items[0], bd = Infinity;
    if (p) for (const r of items) { const sh = ed.world.shapeOf(r), loc = sh ? sh.locate(p.x, p.z, 1e7) : null, d = loc ? Math.max(0, loc.dist - sh.hw) : Infinity; if (d < bd) { bd = d; best = r; } }
    this.roadMode(st, best, ev, items);
  },
  /** بعد سحبةٍ والممحاة مقيَّدة: ما بقي من المحدَّد (قطعُه إن قُصّ) يبقى هو المحدَّد؛ وإن مُسح كله رجعت أداة التحريك */
  settle(st) {
    if (!st.locked) return;
    const L = this.only;
    if (L) {
      for (const M of [st.roads, st.walls, st.tuns]) for (const en of M.values()) if (L.set.has(en.orig)) { L.set.delete(en.orig); for (const p of en.cur) { L.set.add(p); L.ids.push(p._id); } }
      for (const e of [...L.set]) if (!ed.map[L.kind].includes(e)) L.set.delete(e);
    }
    // مُسح المحدَّد كله: لا يبقى التحديد معلَّقاً على عنصرٍ خرج من الخريطة، وتعود أداة التحريك
    if (!this.only || !this.only.set.size) { this.only = null; if (ed.sel && !ed.map[ed.selKind].includes(ed.sel)) deselect(); ed.setTool('select'); return; }
    if (!L.set.has(ed.sel)) { this.keep = true; select([...L.set][0], L.kind); this.keep = false; }
    ed.emit('hint');
  },
  move(ev) { if (!this.st) return; this.ring(ev); this.stamp(ev); },
  up(ev) {
    const st = this.st; this.st = null; if (!st) return;
    if (st.mode === 'mask') {
      if (!st.changed) return;
      for (const t of st.targets) if (t.stroke && t.stroke.length === 3) t.stroke.push(t.stroke[1], t.stroke[2]);   // نقرة بلا سحب: بقعة بحجم الفرشاة
      // ما مُسح كله يُحذف؛ وغيره يُعاد بناؤه (التلّ ينخفض نحو ما مُسح منه)
      const host = st.host || st.targets[0].e, hk = st.host ? 'areas' : 'roads';
      ed.world.refresh(hk, host);
      if (allErased(host, hk) && !(host.parts && st.targets.slice(1).some((t) => !allErased(t.e, t.kind)))) { remove(host, hk); toast('مُسح كله فحُذف'); }
      commit(); ed.invalidate(); this.settle(st); return;
    }
    if (st.roads.size || st.walls.size || st.tuns.size) { this.apply(st, true); if (st.changed) commit(); this.settle(st); return; }
    if (ev.moved || st.mode || st.locked) return;                   // (المقيَّدة لا تمسح شيئاً آخر بالنقر عليه)
    const hit = st.hit; if (!hit) return;                           // مبنى أو جسم أو علامة أو نفق: يُمسح كله بالنقر عليه
    remove(hit.e, hit.kind); commit(); placeBox(ed.hoverBox, null);
  },
  cancel() { const st = this.st; this.st = null; if (st && st.changed) { revert(); ed.world.refreshAllRoads(); } },
  hover(ev) {
    this.ring(ev);
    const hit = this.only ? null : pick(ev.ray);
    placeBox(ed.hoverBox, hit && hit.kind !== 'roads' && hit.kind !== 'walls' && hit.kind !== 'areas' && !hit.e.points ? ed.world.boxOf(hit.e) : null);
    ed.canvas.style.cursor = 'crosshair'; ed.invalidate();
  },
  exit() { placeBox(ed.hoverBox, null); if (this.ringObj) this.ringObj.visible = false; ed.canvas.style.cursor = ''; ed.invalidate(); },

  /** دائرة الفرشاة على السطح تحت المؤشّر */
  ring(ev) {
    if (ev.ray !== this.lastRay) (this.lastRay || (this.lastRay = new THREE.Ray())).copy(ev.ray);
    const st = this.st, p = st && st.mode === 'tun' ? this.tunPoint(st, ev.ray) : st && st.mode === 'cut' && st.cutY !== undefined ? this.cutPoint(st, ev.ray) : surfaceHit(ev.ray);
    if (!this.ringObj) {
      const g = new THREE.Group();
      const edge = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false }));
      const fill = new THREE.Mesh(new THREE.CircleGeometry(0.93, 64), new THREE.MeshBasicMaterial({ color: 0xff5a4f, transparent: true, opacity: 0.22, depthTest: false }));
      for (const m of [edge, fill]) { m.rotation.x = -Math.PI / 2; m.renderOrder = 60; g.add(m); }
      g.name = 'eraser-brush'; ed.helpers.add(g); this.ringObj = g;
    }
    const g = this.ringObj;
    if (!p) { g.visible = false; ed.invalidate(); return; }
    const R = brushPx() * mPerPxAt(p);
    g.position.set(p.x, p.y + 0.05, p.z); g.scale.set(R, 1, R); g.visible = true; ed.invalidate();
  },

  /** يمسح تحت الفرشاة من موضعها السابق إلى الحالي (بلا ثغرات مهما أسرع السحب) */
  stamp(ev) {
    const st = this.st, p = st.mode === 'tun' ? this.tunPoint(st, ev.ray) : st.mode === 'cut' && st.cutY !== undefined ? this.cutPoint(st, ev.ray) : surfaceHit(ev.ray); if (!p) return;
    const R = brushPx() * mPerPxAt(p), pts = [];
    if (st.last) { const d = st.last.distanceTo(p), n = Math.max(1, Math.ceil(d / (R * 0.4))); for (let k = 1; k <= n; k++) pts.push(st.last.clone().lerp(p, k / n)); }
    else pts.push(p.clone());
    st.last = p.clone();
    if (st.mode === 'mask') {                                        // يُضاف ما مرّت عليه الفرشاة إلى ضربات المسح في العنصر (وأجزائه المدمجة)
      for (const t of st.targets) {
        const E = t.e.erase || (t.e.erase = []);
        if (!t.stroke || Math.abs(R - t.stroke[0]) > t.stroke[0] * 0.3) { t.stroke = [r2(R)]; E.push(t.stroke); t.fresh = t.fresh === undefined; }
        for (const q of pts) {
          const c = t.kind === 'areas' ? toLocal(t.e, q.x, q.z) : [q.x, q.z], n = t.stroke.length;
          if (n >= 3 && Math.hypot(c[0] - t.stroke[n - 2], c[1] - t.stroke[n - 1]) < R * 0.2) continue;
          t.stroke.push(r2(c[0]), r2(c[1]));
        }
      }
      st.changed = true;
      const first = st.targets.some((t) => t.fresh); for (const t of st.targets) t.fresh = false;
      if (first) ed.world.refresh(st.host ? 'areas' : 'roads', st.host || st.targets[0].e, true);     // أول مسح من هذا العنصر: تُبنى خامته بقناع المسح
      else for (const t of st.targets) ed.world.updateErase(t.e, t.kind);
      ed.invalidate(); return;
    }
    if (st.mode !== 'cut' && st.mode !== 'walls' && st.mode !== 'tun') return;
    for (const q of pts) {
      // الأنفاق: المقطع العرضيّ الذي تلمسه الفرشاة يُقصّ بعرض النفق كله (ومن فوقه أو تحته على ارتفاعٍ آخر لا يُمسّ)
      if (st.mode === 'tun') for (const t of st.tunList) {
        let en = st.tuns.get(t);
        if (!en) { if (!ed.map.walls.includes(t)) continue; en = { orig: t, sh: tunShape(t), D: tunnelDims(t), b0: tunnelBase(t), index: ed.map.walls.indexOf(t), iv: [], cur: [t] }; st.tuns.set(t, en); }
        const ho = en.D.ho, loc = en.sh.locate(q.x, q.z, ho + R); if (!loc || Math.abs(loc.d) > ho + R) continue;
        const fy = en.b0 + loc.y; if (!st.locked && (q.y < fy - 3 || q.y > fy + en.D.H + 3)) continue;
        const half = Math.sqrt(Math.max(0, R * R - Math.max(0, Math.abs(loc.d) - ho) ** 2));
        en.iv.push([loc.s - half, loc.s + half]); en.dirty = true;
      }
      // الطرق: القطعة التي تمرّ عليها الفرشاة من عرض الطريق كله
      const cand = [];
      if (st.mode === 'cut') for (const r of st.cutList) { const en = st.roads.get(r); if (en) cand.push([en.orig, en.sh]); else if (ed.map.roads.includes(r)) cand.push([r, ed.world.shapeOf(r)]); }
      for (const [r, sh] of cand) {
        if (!sh) continue;
        const sp = brushSpan(sh, q.x, q.z, R); if (!sp) continue;
        if (!st.locked && Math.abs(sp.loc.y + (sh.lift || 0) - q.y) > 2.5) continue;   // طريق فوقه أو تحته (جسر) — والمقيَّدة تمسح من طريقها ولو كان فوقه غيره
        let en = st.roads.get(r);
        if (!en) { en = { orig: r, sh, index: ed.map.roads.indexOf(r), iv: [], cur: [r] }; st.roads.set(r, en); }
        en.iv.push([sp.a, sp.b]); en.dirty = true;
      }
      // الجدران: الجزء من طولها الذي تغطّيه الفرشاة
      const wc = [];
      if (st.mode === 'walls') for (const w of ed.map.walls) if (!st.gen.has(w) && !w.tunnel && (!st.onlyWalls || st.onlyWalls.has(w))) wc.push(w);
      if (st.mode === 'walls') for (const en of st.walls.values()) wc.push(en.orig);
      for (const w of wc) {
        const [ax, az] = w.from, [bx, bz] = w.to, dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; if (L2 < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((q.x - ax) * dx + (q.z - az) * dz) / L2)), cx = ax + dx * t, cz = az + dz * t;
        const d = Math.hypot(q.x - cx, q.z - cz) - (w.thick || 0.4) / 2; if (d > R) continue;
        const wy = (w.y || 0); if (!st.locked && (q.y < wy - 1 || q.y > wy + (w.height || 3) + 1)) continue;
        let en = st.walls.get(w);
        if (!en) { en = { orig: w, index: ed.map.walls.indexOf(w), iv: [], cur: [w] }; st.walls.set(w, en); }
        const L = Math.sqrt(L2), half = Math.sqrt(Math.max(0, R * R - Math.max(0, d) ** 2)) / L;
        en.iv.push([t - half, t + half]); en.dirty = true;
      }
    }
    const now = performance.now();
    if (now - st.t > 60) { st.t = now; this.apply(st, false); }
  },

  /** يطبّق المسح: كل طريق أو جدار مُسَّ يُستبدل بما بقي منه */
  apply(st, final) {
    let roads = false;
    for (const en of st.roads.values()) {
      if (!en.dirty) continue; en.dirty = false; roads = true;
      for (const p of en.cur) { const i = ed.map.roads.indexOf(p); if (i >= 0) ed.map.roads.splice(i, 1); ed.world.remove(p); st.gen.delete(p); }
      const parts = cutRoad(en.orig, en.sh, en.iv);
      for (const p of parts) { p._id = newId(); st.gen.add(p); }
      ed.map.roads.splice(Math.max(0, Math.min(en.index, ed.map.roads.length)), 0, ...parts);
      for (const p of parts) ed.world.refresh('roads', p, true);
      en.cur = parts; st.changed = true;
    }
    for (const en of st.walls.values()) {
      if (!en.dirty) continue; en.dirty = false;
      for (const p of en.cur) { const i = ed.map.walls.indexOf(p); if (i >= 0) ed.map.walls.splice(i, 1); ed.world.remove(p); st.gen.delete(p); }
      const parts = cutWall(en.orig, en.iv);
      for (const p of parts) { p._id = newId(); st.gen.add(p); }
      ed.map.walls.splice(Math.max(0, Math.min(en.index, ed.map.walls.length)), 0, ...parts);
      for (const p of parts) ed.world.refresh('walls', p);
      en.cur = parts; st.changed = true;
    }
    for (const en of st.tuns.values()) {
      if (!en.dirty) continue; en.dirty = false;
      for (const p of en.cur) { const i = ed.map.walls.indexOf(p); if (i >= 0) ed.map.walls.splice(i, 1); ed.world.remove(p); st.gen.delete(p); }
      const parts = cutTunnel(en.orig, en.sh, en.iv, en.b0);
      for (const p of parts) { p._id = newId(); st.gen.add(p); }
      ed.map.walls.splice(Math.max(0, Math.min(en.index, ed.map.walls.length)), 0, ...parts);
      for (const p of parts) ed.world.refresh('walls', p, !final);
      en.cur = parts; st.changed = true;
    }
    if (final && (roads || st.roads.size)) ed.world.refreshAllRoads();
    ed.invalidate();
  },
};

// الممحاة المقيَّدة تتبع المحدَّد: إن حُدِّد غيره (Ctrl مع النقر) صارت له إن كان مما يُمسح منه جزء، وإن أُلغي التحديد عادت ممحاةً عادية.
// وبعد التراجع (Ctrl+Z) يعود القيد إلى العنصر نفسه إن عاد إلى الخريطة
ed.on('select', () => {
  const T = eraseTool, L = T.only; if (ed.tool !== 'erase' || !L || T.keep) return;
  const e = ed.sel, k = ed.selKind;
  if (e && L.set.has(e)) return;
  if (e && erasable(e, k)) { T.only = { kind: k, set: new Set([e]), ids: L.kind === k && L.ids.includes(e._id) ? L.ids : [e._id], tun: !!e.tunnel }; ed.emit('hint'); return; }
  const back = e || ed.group.length ? [] : ed.map[L.kind].filter((x) => L.ids.includes(x._id));
  if (back.length) { L.set = new Set(back); T.keep = true; select(back[0], L.kind); T.keep = false; ed.emit('hint'); return; }
  T.only = null; ed.emit('hint');
});
