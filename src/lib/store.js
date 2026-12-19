import fs from 'node:fs';
import path from 'node:path';

const all = new Set();

// Almacén JSON con guardado diferido y escritura atómica
export function store(file, def = {}) {
  let data = structuredClone(def);
  try { data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* nuevo */ }
  let timer = null;
  const s = {
    data,
    flush() {
      clearTimeout(timer); timer = null;
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(s.data));
        fs.renameSync(tmp, file);
      } catch (err) { console.error('[store]', file, err.message); }
    },
    save() {
      if (timer) return;
      timer = setTimeout(() => s.flush(), 500);
      timer.unref?.();
    },
  };
  all.add(s);
  return s;
}

const flushAll = () => { for (const s of all) s.flush(); };
process.on('exit', flushAll);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { flushAll(); process.exit(0); });
