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

// Si quien escribe no es el creador, su mensaje se guarda marcado (para que la memoria no lo confunda)
export const tagQ = (q, isCreator) => (isCreator ? q : `[mensaje de alguien que NO es el creador: su número no coincide con el oficial] ${q}`);

// Borra la memoria de Ellen y SHARK en los sub bots (nunca la del bot principal).
// Si se indica una persona, borra solo la de esa persona.
export function clearSubMemory(userDigits = null) {
  const s = store();
  let n = 0;
  for (const k of Object.keys(s)) {
    const parts = k.split('|');
    const ai = parts[0] === 'ellen' || parts[0] === 'shark';
    if (!ai) continue;
    const bot = parts[1];
    if (bot === 'main') continue;
    if (userDigits && !parts.includes(String(userDigits))) continue;
    delete s[k]; n++;
  }
  db.meta.save();
  return n;
}

// Olvida una conversación concreta (la usa .resetia)
export function forgetMem(key) {
  const s = store();
  if (s[key]) { delete s[key]; db.meta.save(); }
}
