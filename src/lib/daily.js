// Mensaje diario al creador desde el bot principal (Ellen o SHARK). Sin bot principal, no se envía.
import { db } from './db.js';
import { cfg } from '../config.js';
import { runtime } from './registry.js';
import { geminiAny } from './gemini.js';

const TZ = 'America/Caracas';
const HOUR = '09';
const PERSONA = {
  ellen: 'Eres Ellen Joe: directa, algo sarcástica y con carácter. Hablas corto y natural.',
  shark: 'Eres SHARK, la IA técnica de SHARKNEX. Hablas claro, breve y cercano.',
};

async function tick() {
  const d = db.meta.data.daily || {};
  if (!d.ai || d.ai === 'off') return;
  const hh = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date());
  const day = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
  if (hh !== HOUR || d.last === day) return;
  const sock = runtime.get('main')?.sock;
  if (!sock) return; // sin bot principal no se escribe al privado
  d.last = day; db.meta.data.daily = d; db.meta.save();
  const text = await geminiAny({
    system: PERSONA[d.ai] || PERSONA.ellen,
    text: 'Escribe un mensaje corto de buenos días para tu creador (Sharky). Cuéntale algo del día o pregúntale algo. Máximo 3 líneas.',
    maxTokens: 150, models: ['gemini-flash-lite-latest', 'gemini-flash-latest'],
  }, [cfg.geminiKey2, cfg.geminiKey, cfg.sharkKey]).catch(() => null);
  if (!text) return;
  const firma = d.ai === 'shark' ? '𓆩 𝗦𝗛𝗔𝗥𝗞 𓆪' : '𓆩 𝗘𝗟𝗟𝗘𝗡 𓆪';
  await sock.sendMessage(`${cfg.ownerNumber}@s.whatsapp.net`, { text: `${firma}\n\n${text}` }).catch(() => {});
}

export function startDaily() {
  setInterval(() => tick().catch(() => {}), 60 * 1000);
}
