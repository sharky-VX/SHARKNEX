import { db } from './db.js';
import { dur } from './fmt.js';
import { CmdError } from './errors.js';

export function user(uid, name) {
  const u = (db.eco.data.users[uid] ||= { cash: 0, bank: 0, lastDaily: 0, lastWork: 0, streak: 0, name: '' });
  if (name && u.name !== name) u.name = name;
  return u;
}
export const save = () => db.eco.save();

export function cooldown(last, ms) {
  const left = last + ms - Date.now();
  if (left > 0) throw new CmdError(`Todavía no. Vuelve en ${dur(left)}.`, 'ESPERA');
}

export function amount(arg, max, label = 'cantidad') {
  if (!arg) throw new CmdError(`Indica la ${label}.`);
  if (/^(all|todo|todas?)$/i.test(arg)) { if (max <= 0) throw new CmdError('No tienes nada ahí.'); return max; }
  const n = Math.floor(Number(String(arg).replace(/[.,_]/g, '')));
  if (!Number.isFinite(n) || n <= 0) throw new CmdError(`La ${label} debe ser un número mayor que 0.`);
  if (n > max) throw new CmdError('No te alcanza.');
  return n;
}
