// يحزم جسر الخرائط للّعبة: كل استيراد لـ three يُوجَّه إلى THREE العامّ في ملف اللعبة
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let esbuild; try { esbuild = require('esbuild'); } catch { esbuild = require('/home/claude/.npm-global/lib/node_modules/esbuild'); }
const shims = {
  'three': 'module.exports = window.THREE;',
  'three/addons/loaders/GLTFLoader.js': 'export const GLTFLoader = window.THREE.GLTFLoader;',
  'three/addons/libs/meshopt_decoder.module.js': 'export const MeshoptDecoder = window.THREE.MeshoptDecoder;',
  'three/addons/utils/SkeletonUtils.js': 'export const clone = window.THREE.cloneSkinned;',
  'three/addons/utils/BufferGeometryUtils.js': 'export const mergeGeometries = window.THREE.mergeGeometries;',
};
const plugin = { name: 'global-three', setup(b) {
  b.onResolve({ filter: /^three(\/|$)/ }, (a) => { if (!(a.path in shims)) throw new Error('غير معروف: ' + a.path); return { path: a.path, namespace: 'shim' }; });
  b.onLoad({ filter: /.*/, namespace: 'shim' }, (a) => ({ contents: shims[a.path], loader: 'js' }));
} };
await esbuild.build({ entryPoints: [new URL('./sniper-bridge.js', import.meta.url).pathname], bundle: true, format: 'iife', minify: true, target: 'es2020', charset: 'utf8', outfile: new URL('../dist/sniper-bridge.js', import.meta.url).pathname, plugins: [plugin], logLevel: 'warning' });
console.log('ok');
