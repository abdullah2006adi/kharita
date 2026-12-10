// التخزين المحلي (IndexedDB): الخرائط والمجسّمات والأجسام المضافة — يعمل عند فتح الملف مباشرة وعلى GitHub Pages
const DB = 'kharita-editor', VER = 1;
let _db = null, _fail = false;
const mem = { maps: new Map(), models: new Map(), kv: new Map() }; // بديل في الذاكرة إن تعذّر IndexedDB

function open() {
  if (_db || _fail) return Promise.resolve(_db);
  return new Promise((res) => {
    try {
      const rq = indexedDB.open(DB, VER);
      rq.onupgradeneeded = () => { const d = rq.result; for (const s of ['maps', 'models', 'kv']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
      rq.onsuccess = () => { _db = rq.result; res(_db); };
      rq.onerror = rq.onblocked = () => { _fail = true; res(null); };
    } catch (e) { _fail = true; res(null); }
  });
}
function tx(store, mode, fn) {
  return open().then((d) => new Promise((res) => {
    if (!d) { res(fn(null)); return; }
    try {
      const t = d.transaction(store, mode), s = t.objectStore(store); let out;
      const r = fn(s); if (r && 'onsuccess' in r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out); t.onerror = t.onabort = () => res(undefined);
    } catch (e) { res(undefined); }
  }));
}
export const store = {
  get(st, key) { return tx(st, 'readonly', (s) => (s ? s.get(key) : mem[st].get(key))); },
  set(st, key, val) { return tx(st, 'readwrite', (s) => (s ? s.put(val, key) : (mem[st].set(key, val), undefined))); },
  del(st, key) { return tx(st, 'readwrite', (s) => (s ? s.delete(key) : (mem[st].delete(key), undefined))); },
  keys(st) { return tx(st, 'readonly', (s) => (s ? s.getAllKeys() : [...mem[st].keys()])); },
  all(st) { return tx(st, 'readonly', (s) => (s ? s.getAll() : [...mem[st].values()])); },
  get persistent() { return !_fail; },
};
/** نطلب من المتصفح ألا يمسح بياناتنا عند امتلاء القرص */
export function askPersist() { try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* لا بأس */ } }
