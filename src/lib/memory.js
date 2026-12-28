// Memoria de Ellen y SHARK: se guarda en el disco del bot (sobrevive a reinicios de Render)
// y no depende del prompt, así que cambiar el prompt no la borra.
import { db } from './db.js';

const MAX = { private: 400, group: 120, web: 200 };
const store = () => (db.meta.data.mem ||= {});

export const getMem = (key) => (store()[key]?.h || []).slice();

export function addMem(key, kind, role, text) {
  const s = store();
  const cur = (s[key] ||= { h: [], kind });
  cur.h.push({ role, parts: [{ text: String(text).slice(0, 1200) }] });
  const max = MAX[kind] || 120;
  if (cur.h.length > max) cur.h.splice(0, cur.h.length - max);
  cur.t = Date.now();
  db.meta.save();
}

// Guarda un intercambio (lo que dijo la persona y lo que respondió la IA)
export function remember(key, kind, q, a) {
  addMem(key, kind, 'user', q);
  addMem(key, kind, 'model', a);
}
