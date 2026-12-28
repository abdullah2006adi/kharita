// يبني صفحة المحرّر الواحدة المستقلة: dist/محرر-الخرائط.html
import { build } from 'esbuild';
import fs from 'fs';

const dev = process.argv.includes('--dev');
const b64 = (f) => fs.readFileSync(f).toString('base64');
const ICONS = ['hand-pointing', 'square', 'wave-sine', 'line-segment', 'road-horizon', 'buildings', 'wall', 'park', 'tree-palm', 'flag', 'paint-bucket', 'eraser', 'cloud-sun',
  'arrow-u-up-left', 'arrow-u-up-right', 'magnet', 'play', 'folder-open', 'floppy-disk', 'question', 'file-plus', 'upload-simple', 'download-simple',
  'copy', 'trash', 'arrows-clockwise', 'arrows-out', 'arrow-fat-up', 'arrows-out-cardinal', 'plus', 'minus', 'check', 'x', 'hash', 'infinity',
  'car', 'person-simple-walk', 'airplane-tilt', 'arrow-clockwise', 'arrow-counter-clockwise', 'magnifying-glass-plus', 'magnifying-glass-minus', 'house',
  'cube-focus', 'clipboard-text', 'clipboard', 'pencil-simple', 'arrow-left', 'arrows-horizontal', 'bounding-box', 'arrows-vertical', 'sign-out', 'warning-circle', 'info', 'lightbulb',
  'image-square', 'stack-plus', 'check-circle', 'map-pin', 'hand-grabbing', 'mouse-simple', 'hand-tap', 'export', 'sliders', 'eye', 'target', 'sparkle', 'cube', 'path', 'bridge', 'subway', 'mountains', 'file-arrow-up', 'caret-down', 'caret-left', 'stack', 'arrow-line-up', 'arrow-up', 'arrow-down', 'arrow-line-down', 'selection-all', 'dots-six-vertical', 'caret-up', 'eye-slash', 'lock-simple', 'lock-simple-open', 'list-numbers', 'chart-line-up', 'arrows-down-up'];
const ic = {};
for (const n of ICONS) {
  const svg = fs.readFileSync(`node_modules/@phosphor-icons/core/assets/duotone/${n}-duotone.svg`, 'utf8');
  ic[n] = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
}
fs.writeFileSync('src/editor/icons.gen.js', '// مولَّد تلقائياً من Phosphor Icons (رخصة MIT)\nexport const ICONS = ' + JSON.stringify(ic) + ';\n');

// صور الأرض الحقيقية (بلاطات تتكرر بلا فواصل) مضمّنة في الصفحة
{
  const P = {}, T = {};
  for (const f of fs.readdirSync('assets/ground')) {
    const id = f.replace(/(-thumb)?\.(webp|jpg)$/, '');
    if (f.endsWith('-thumb.jpg')) T[id] = 'data:image/jpeg;base64,' + b64(`assets/ground/${f}`);
    else if (f.endsWith('.webp')) P[id] = 'data:image/webp;base64,' + b64(`assets/ground/${f}`);
  }
  fs.writeFileSync('src/kit/photos.gen.js', '// مولَّد تلقائياً من صور المستخدم في assets/ground\nexport const PHOTOS = ' + JSON.stringify(P) + ';\nexport const PHOTO_THUMBS = ' + JSON.stringify(T) + ';\n');
}
// أطلس نفثات الغبار: «فيلم» نفثة حجمية مخبوزة (8×8 خانات = تسلسلان × 32 إطاراً): R ضوء من اليمين · G من الأعلى · B من اليسار · A الشفافية
// وأطلس رذاذ الماء: 8 مقاطع (4×2) مفصولة من صورتَي الطرطشة، لونها وعتامتها، ونسبة عرض كل مقطع إلى ارتفاعه في splash.json
fs.writeFileSync('src/kit/fx.gen.js', '// مولَّد تلقائياً من assets/fx\nexport const FX_DUST = ' + JSON.stringify('data:image/webp;base64,' + b64('assets/fx/dust.webp')) + ';\nexport const FX_SPLASH = ' + JSON.stringify('data:image/webp;base64,' + b64('assets/fx/splash.webp')) + ';\nexport const FX_SPLASH_AR = ' + fs.readFileSync('assets/fx/splash.json', 'utf8') + ';\n');
// السماء: بانوراما 360° مركّبة من صور المستخدم الأربع (assets/sky/sky.webp) + قناة الغيم (cloud.webp) + موضع الشمس ولون ضباب الأفق (sky.json)
fs.writeFileSync('src/kit/sky.gen.js', '// مولَّد تلقائياً من assets/sky\nexport const SKY_PANO = ' + JSON.stringify('data:image/webp;base64,' + b64('assets/sky/sky.webp')) + ';\nexport const SKY_CLOUD = ' + JSON.stringify('data:image/webp;base64,' + b64('assets/sky/cloud.webp')) + ';\nexport const SKY_INFO = ' + fs.readFileSync('assets/sky/sky.json', 'utf8') + ';\n');
// البطاقة المرجعية والخرائط الجاهزة تُولَّد من بيانات العدّة نفسها حتى تبقى متطابقة
const { makeCard } = await import('./src/card.mjs');
const { makeSamples } = await import('./src/samples.mjs');
const card = makeCard();
const samples = makeSamples();
fs.writeFileSync('src/editor/data.gen.js', 'export const CARD = ' + JSON.stringify(card) + ';\nexport const SAMPLES = ' + JSON.stringify(samples) + ';\n');
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/بطاقة-صيغة-الخرائط.txt', card);
for (const s of samples) fs.writeFileSync(`dist/${s.file}`, s.json);

const r = await build({ entryPoints: ['src/editor/main.js'], bundle: true, format: 'iife', minify: !dev, write: false, target: 'es2020', legalComments: 'none', logLevel: 'warning' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const F = 'node_modules/@fontsource-variable/cairo/files/';
const fontCss = `@font-face{font-family:Cairo;font-style:normal;font-weight:200 1000;font-display:swap;src:url(data:font/woff2;base64,${b64(F + 'cairo-arabic-wght-normal.woff2')}) format('woff2');unicode-range:U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0898-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC}
@font-face{font-family:Cairo;font-style:normal;font-weight:200 1000;font-display:swap;src:url(data:font/woff2;base64,${b64(F + 'cairo-latin-wght-normal.woff2')}) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
`;
const css = fs.readFileSync('src/editor/style.css', 'utf8');
let html = fs.readFileSync('src/editor/index.html', 'utf8');
html = html.replace('/*__CSS__*/', () => fontCss + css).replace('/*__JS__*/', () => js);
fs.writeFileSync('dist/محرر-الخرائط.html', html);
console.log('built', (html.length / 1024).toFixed(0) + ' KB', dev ? '(dev)' : '');
