// Modelo elegido en la web para cada IA (shark, ellen, gemini). Si no hay, se usa el automático de siempre.
import { db } from './db.js';

export const MODEL_LIST = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-pro-latest', 'gemini-2.5-flash', 'gemini-2.5-pro'];

export const withPref = (key, list) => {
  const m = db.meta.data.models?.[key];
  return m ? [m, ...list.filter((x) => x !== m)] : list;
};
