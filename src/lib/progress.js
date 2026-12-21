// Niveles (hasta 10 000) y racha de días. Se guardan en stats.json
import { db } from './db.js';

const TZ = 'America/Caracas';
const MAX_LEVEL = 10000;
const XP_PER_CMD = 3;
const store = () => (db.stats.data.prog ||= {});
const me = (uid) => (store()[uid] ||= { xp: 0 });

export const dayKey = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const prevKey = (k) => { const d = new Date(`${k}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

// nivel L se alcanza con 3·(L-1)² de XP
export const levelOf = (xp) => Math.min(MAX_LEVEL, Math.floor(Math.sqrt((xp || 0) / XP_PER_CMD)) + 1);
export const xpForLevel = (L) => XP_PER_CMD * (L - 1) * (L - 1);
export const xpOf = (uid) => store()[uid]?.xp || 0;
export const streakOf = (uid) => store()[uid]?.streak || null;

// Se llama en cada comando ejecutado: suma XP y actualiza la racha si está activa
export function touch(uid) {
  const pr = me(uid);
  pr.xp = (pr.xp || 0) + XP_PER_CMD;
  const st = pr.streak;
  if (st && !st.cold) {
    const today = dayKey();
    if (st.last !== today) {
      if (st.last === prevKey(today)) st.days += 1; // un día más seguido
      else st.cold = true;                          // se faltó un día: la racha se enfría
      st.last = today;
    }
  }
  db.stats.save();
}

// .racha: activa (o reactiva, si está fría) la racha desde hoy
export function startStreak(uid) {
  const pr = me(uid); const today = dayKey();
  pr.streak = { days: 1, last: today, cold: false, start: today };
  db.stats.save();
  return pr.streak;
}
