// Antibots automático: si está encendido, expulsa a quien mande comandos en serie (conducta de bot).
// Nunca expulsa a admins, a tu número oficial ni a tus sub bots.
import { db } from './db.js';
import { cfg } from '../config.js';
import { num } from './msg.js';

const protectedNums = () => {
  const s = new Set([cfg.ownerNumber]);
  for (const r of Object.values(db.bots.data.list || {})) {
    const n = r?.number || r?.jid || r?.id;
    if (n) s.add(num(String(n)));
  }
  return s;
};

const hits = new Map(); // chat|sender -> [timestamps]
const CMD = /^[./!#]\S/;

export async function antiBots(sock, chat, sender, text = '') {
  const g = db.chats.data.groups[chat];
  if (!g?.antibots) return false;
  const n = num(sender);
  if (protectedNums().has(n)) return false;
  if (g.botBlock?.[n]) { await sock.groupParticipantsUpdate(chat, [sender], 'remove').catch(() => {}); return true; }
  if (!CMD.test(String(text).trim())) return false;

  const key = `${chat}|${n}`;
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(key, list);
  if (list.length < 4) return false;

  // revisar que no sea admin antes de expulsar
  const meta = await sock.groupMetadata(chat).catch(() => null);
  const isAdmin = !!meta?.participants?.some((p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).some((x) => num(x) === n));
  if (isAdmin) return false;

  hits.delete(key);
  await sock.groupParticipantsUpdate(chat, [sender], 'remove').catch(() => {});
  await sock.sendMessage(chat, { text: `✦ Antibots: expulsé a *${n}* por mandar comandos en serie (conducta de bot).` }).catch(() => {});
  return true;
}
