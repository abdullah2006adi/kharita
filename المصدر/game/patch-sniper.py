# يربط ملف «قنّاص الإجابات» بملفات الخرائط: يضيف جسر الخرائط ومثالاً مضمّناً وتعديلات صغيرة محدّدة.
# الاستعمال: python3 -I patch-sniper.py <ملف اللعبة> <ملف الجسر> <خريطة المثال> <ملف الناتج>
import sys

src, bridge_p, sample_p, out_p = sys.argv[1:5]
html = open(src, encoding='utf-8').read()
bridge = open(bridge_p, encoding='utf-8').read()
sample = open(sample_p, encoding='utf-8').read()

def rep(old, new, count=1):
    global html
    n = html.count(old)
    if n != count:
        raise SystemExit(f'لم يُعثر على الموضع (وُجد {n}): {old[:90]!r}')
    html = html.replace(old, new)

# ---- 1) الجسر والمثال قبل كود اللعبة ----
assert '</script' not in bridge.lower()
sample_safe = sample.replace('</', '<\\/')
marker = '\n<script>\n(function(){\n\'use strict\';\n// ---- 00_config.js ----'
rep(marker, '\n<script type="application/json" id="kharita-sample">' + sample_safe + '</script>\n<script>' + bridge + '</script>' + marker)

# ---- 2) أنماط القائمة ----
rep('.mbtn.sel{background:#f2b134;border-color:#f2b134;color:#15100a}',
    '.mbtn.sel{background:#f2b134;border-color:#f2b134;color:#15100a}\n'
    '.mbtn{position:relative}.mbtn .mdel{position:absolute;left:8px;top:50%;transform:translateY(-50%);font-style:normal;font-size:13px;font-weight:900;padding:3px 10px;border-radius:9px;background:rgba(0,0,0,.28);color:#fff}'
    '.mbtn .mdel.ask{background:#c62828}.mbtn.madd{border-style:dashed;background:rgba(95,178,255,.12);align-items:center;text-align:center}')

# ---- 3) بناء خرائط المحرّر وإدارتها ----
rep("const Maps = {\n  cur: null, built: {}, scene: null,",
    """// ===================== خرائط «محرّر الخرائط»: تُبنى بالعدّة نفسها التي يستعملها المحرّر =====================
function buildKharita(root, map) {
  const K = KharitaGame.build(root, map);
  WORLD.kit = K; WORLD.colliders = K.colliders; WORLD.bounds = K.bounds;
  WORLD.spawn = K.spawn; WORLD.enemySpots = K.enemySpots; WORLD.menuSpot = K.menuSpot;
  WORLD.sun = K.sun; WORLD.hemi = K.hemi; WORLD.exposure = K.exposure; WORLD.navR = K.navR;
  WORLD.playCenter = new V3(0, 0, 0); WORLD.onFrame = K.frame;
  return WORLD;
}

const Maps = {
  cur: null, built: {}, scene: null,
  drop(key) {
    const rec = this.built[key]; if (!rec) return;
    this.scene.remove(rec.root); rec.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    delete this.built[key]; if (this.cur === key) this.cur = null;
  },""")
rep("(key === 'town' ? buildTown : buildArena)(root);", "(MAPS[key].build || (key === 'town' ? buildTown : buildArena))(root);")
rep("WORLD.menuSpot = key === 'town' ? { x: 0, z: 3.2 } : { x: 0, z: 24 };",
    "WORLD.menuSpot = WORLD.menuSpot || (key === 'town' ? { x: 0, z: 3.2 } : { x: 0, z: 24 });")
rep("rec.root.visible = true; this.scene.fog = rec.fog; this.cur = key;",
    "rec.root.visible = true; this.scene.fog = rec.fog; this.cur = key;\n    if (Game.renderer) Game.renderer.toneMappingExposure = WORLD.exposure || 1.16;")

# ---- 4) الرصاص وخط النظر: صناديق مائلة ----
rep("const r = c.cyl ? rayCylinder(o.x, o.y, o.z, d.x, d.y, d.z, c, maxT) : rayAABB(o.x, o.y, o.z, d.x, d.y, d.z, c, maxT);",
    "const r = c.cyl ? rayCylinder(o.x, o.y, o.z, d.x, d.y, d.z, c, maxT) : c.obb ? KharitaGame.rayOBB(o.x, o.y, o.z, d.x, d.y, d.z, c, maxT) : rayAABB(o.x, o.y, o.z, d.x, d.y, d.z, c, maxT);")

# ---- 5) أماكن الخصوم وحركتهم ----
rep("blocked(x, z, r = 0.36) {", "blocked(x, z, r = 0.36) {\n    if (WORLD.kit) { const fy = WORLD.kit.floorY(x, z, 0.5); return WORLD.kit.blockedY(x, z, r, fy + 0.5, fy + 1.7); }")
rep("ground(x, z) {", "ground(x, z) {\n    if (WORLD.kit) return WORLD.kit.floorY(x, z, 0.5);")
rep("R = Math.ceil(64 / c)", "R = Math.ceil((WORLD.navR || 64) / c)")
rep("push(pos, r = 0.34) {", "push(pos, r = 0.34) {\n    if (WORLD.kit) { WORLD.kit.collide(pos, r, 1.7, 0.5); return; }")
rep("""    for (let i = 0; i < 14; i++) {
      const c = Nav.pick(p.x, p.z, D.dist[0], D.dist[1] + 8, 30); if (!c) break;
      const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz) || 1;
      let score = -Math.abs(d - (D.dist[0] + D.dist[1]) / 2) * 0.4 + rand(0, 4);""",
    """    const marks = WORLD.enemySpots || [];          // أماكن الخصوم المرسومة في الخريطة لها الأفضلية
    for (let i = 0; i < 14 + marks.length; i++) {
      const c = i < marks.length ? marks[i] : Nav.pick(p.x, p.z, D.dist[0], D.dist[1] + 8, 30); if (!c) break;
      const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz) || 1;
      let score = -Math.abs(d - (D.dist[0] + D.dist[1]) / 2) * 0.4 + rand(0, 4) + (i < marks.length ? 3 : 0);""")

# ---- 6) اللاعب: التصادم والأرضية والمنحدرات ----
rep("this.pos.set(s.x, 0, s.z); this.vel.set(0, 0, 0);", "this.pos.set(s.x, s.y || 0, s.z); this.vel.set(0, 0, 0);")
rep("  collideXZ() {\n    const r = CFG.playerRadius;",
    "  collideXZ() {\n    const r = CFG.playerRadius;\n    if (WORLD.kit) { WORLD.kit.collide(this.pos, r, this.hull(), this.onGround ? CFG.stepHeight : 0.22); return; }")
rep("  support(maxY) {\n    const r = CFG.playerRadius * 0.8;",
    "  support(maxY) {\n    if (WORLD.kit) return WORLD.kit.floorY(this.pos.x, this.pos.z, maxY);\n    const r = CFG.playerRadius * 0.8;")
rep("    const r = CFG.playerRadius, y0 = this.pos.y + this.hullH, y1 = this.pos.y + toHull;\n",
    "    const r = CFG.playerRadius, y0 = this.pos.y + this.hullH, y1 = this.pos.y + toHull;\n    if (WORLD.kit) return !WORLD.kit.blockedY(this.pos.x, this.pos.z, r, y0, y1);\n")
rep("if (this.vel.y <= 0 && ny <= sup) {", "if (this.vel.y <= 0 && ny <= sup + (WORLD.kit && this.onGround ? 0.3 : 0)) {")

# ---- 7) القائمة: تحميل الخرائط، إضافتها، حذفها ----
rep("  async init() {\n    if (!CHARACTERS[this.charKey])",
    "  async init() {\n    try { await KharitaGame.loadAll(MAPS, buildKharita); } catch (e) { console.warn(e); }\n    if (!CHARACTERS[this.charKey])")
rep("""      b.addEventListener('click', () => { SFX.init(); SFX.resume(); this.selectMap(k); });
      list.appendChild(b);
    }
  },""", """      b.addEventListener('click', () => { SFX.init(); SFX.resume(); this.selectMap(k); });
      if (MAPS[k].user) {                       // خريطة أضافها المستخدم: زر حذف (يُضغط مرتين للتأكيد)
        const x = el('i', 'mdel', '✕'); x.title = 'احذف هذه الخريطة من اللعبة';
        x.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (!x.classList.contains('ask')) { x.classList.add('ask'); x.textContent = 'احذف؟'; setTimeout(() => { x.classList.remove('ask'); x.textContent = '✕'; }, 3000); return; }
          this.removeMap(k);
        });
        b.appendChild(x);
      }
      list.appendChild(b);
    }
    const add = el('button', 'mbtn madd', '<b>＋ أضف خريطة من «محرّر الخرائط»</b><span>اختر ملف الخريطة من جهازك</span>');
    add.id = 'addMapBtn';
    add.addEventListener('click', async () => { SFX.init(); SFX.resume(); const k = await KharitaGame.addFromDevice(); if (k) { this.buildMapList(); this.selectMap(k); this.refreshMenu(); } });
    list.appendChild(add);
  },
  async removeMap(k) {
    await KharitaGame.removeMap(k);
    Maps.drop(k); const name = MAPS[k].name; delete MAPS[k];
    if (this.mapKey === k) { this.mapKey = 'arena'; store.set('a_map', 'arena'); this.applyMap(); this.showPreview(this.charKey); }
    this.buildMapList(); this.refreshMenu();
    KharitaGame.note('حُذفت الخريطة «' + name + '» من اللعبة');
  },""")
rep("ch.root.position.set(ms.x, 0, ms.z); ch.root.rotation.y = 0.35;", "ch.root.position.set(ms.x, ms.y || 0, ms.z); ch.root.rotation.y = 0.35;")
rep("cam.position.set(ms.x + Math.sin(t * 0.13) * 0.12, 1.15 + Math.sin(t * 0.21) * 0.02, ms.z + md);\n    cam.lookAt(ms.x, 0.92, ms.z);",
    "cam.position.set(ms.x + Math.sin(t * 0.13) * 0.12, (ms.y || 0) + 1.15 + Math.sin(t * 0.21) * 0.02, ms.z + md);\n    cam.lookAt(ms.x, (ms.y || 0) + 0.92, ms.z);")

# ---- 8) كل إطار: سماء الخريطة تتبع الكاميرا ----
rep("if (WORLD.sky) WORLD.sky.material.uniforms.uTime.value = performance.now() / 1000;",
    "if (WORLD.sky) WORLD.sky.material.uniforms.uTime.value = performance.now() / 1000;\n    if (WORLD.onFrame) WORLD.onFrame(cam, 0.016);")

# ---- 9) عند بدء اللعبة على خريطة من المحرّر: تُجهَّز انعكاسات السلاح من سماء الساحة أولاً ----
rep("Maps.init(scene);\n    Maps.use(this.mapKey);", "Maps.init(scene);\n    Maps.use(MAPS[this.mapKey] && MAPS[this.mapKey].kharita ? 'arena' : this.mapKey);")
rep("scene.environment = Weapons.envMap; scene.environmentIntensity = 0.55;", "scene.environment = Weapons.envMap; scene.environmentIntensity = 0.55;\n    this.applyMap();")

open(out_p, 'w', encoding='utf-8').write(html)
print('ok', len(html.encode('utf-8')))
