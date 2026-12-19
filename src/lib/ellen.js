import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { DATA } from '../config.js';
const DEFAULT = fs.readFileSync(fileURLToPath(new URL('./ellen_prompt.txt', import.meta.url)), 'utf8').trim();
const SAVED = `${DATA}/ellen_prompt.txt`;
export const getPrompt = () => { try { return fs.readFileSync(SAVED, 'utf8').trim() || DEFAULT; } catch { return DEFAULT; } };
export const setPrompt = (t) => fs.writeFileSync(SAVED, String(t).slice(0, 8000));
export const defaultPrompt = () => DEFAULT;

export function ellenPrompt({ userName = 'alguien', where = 'un chat', owner = false } = {}) {
  return `${getPrompt()}\n\n[Contexto interno: hablas con ${userName} en ${where}.${owner ? ' Es Sharky, tu creador.' : ''} Responde corto, como chat real.]`;
}
