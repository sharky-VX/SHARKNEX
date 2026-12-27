// Moderación automática de imágenes en grupos: Ellen mira la imagen y, si rompe las reglas, pone advertencia
import { gemini } from './gemini.js';
import { db } from './db.js';
import { cfg } from '../config.js';
import { num } from './msg.js';

// Ellen vigila el grupo solo si un admin se lo pide ("ellen cuida el grupo").
// Solo da warn si además un admin le da permiso ("ellen puedes dar warn").
// Si no es admin, solo avisa al grupo (sin warn y sin escribir en privado).
export const guardOf = (chat) => (db.chats.data.groups[chat] ||= {});

export async function autoModImage(rt, m, chat, sender) {
  const g = guardOf(chat);
  if (!g.ellenGuard) return;
  const sock = rt.sock;
  const { WA } = await import('./wa.js');
  const buf = await WA.downloadMediaMessage(m, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage }).catch(() => null);
  if (!buf || buf.length < 500) return;
  const meta = await sock.groupMetadata(chat).catch(() => null);
  const reglas = (meta?.desc || '').slice(0, 600) || 'no hay reglas escritas';
  const raw = await gemini({
    system: 'Eres un moderador de un grupo de WhatsApp. Respondes solo JSON válido.',
    text: `Reglas del grupo: ${reglas}\nMira la imagen y responde SOLO este JSON: {"infringe": true|false, "razon": "frase corta"}.\ninfringe=true si la imagen es +18 o sexual explícita, violencia o gore, o spam/estafa, o rompe las reglas del grupo. Si es normal, infringe=false.`,
    image: { buffer: buf, mime: 'image/jpeg' }, key: cfg.geminiKey, maxTokens: 80, models: ['gemini-flash-lite-latest'],
  }).catch(() => '');
  const j = JSON.parse((raw.match(/\{[\s\S]*\}/) || ['{}'])[0] || '{}');
  if (!j.infringe) return;

  // motivo dicho con la voz de Ellen
  const motivo = await gemini({
    system: 'Eres Ellen Joe: directa, algo sarcástica y con carácter. Hablas corto.',
    text: `Di en una frase corta, con tu voz, por qué esta imagen no se permite en el grupo: ${j.razon || 'incumple las reglas'}.`,
    key: cfg.geminiKey, maxTokens: 60, models: ['gemini-flash-lite-latest'],
  }).catch(() => j.razon || 'incumple las reglas');
  const razon = String(motivo).trim().replace(/\s+/g, ' ').slice(0, 200);

  const botNum = sock.user?.id ? num(sock.user.id) : '';
  const botAdmin = !!meta?.participants?.some((p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).some((x) => num(x) === botNum));
  if (!g.ellenWarnPerm || !botAdmin) {
    // sin permiso o sin ser admin: solo avisa en el grupo
    return sock.sendMessage(chat, { text: `✦ Ojo, esto no cumple las reglas: ${razon}\n> ✎ Admins, revisen.` });
  }

  const w = (g.warns ||= {});
  const id = num(sender);
  const n = (w[id]?.n || 0) + 1;
  w[id] = { n, last: razon };
  db.chats.save();
  await sock.sendMessage(chat, { delete: m.key }).catch(() => {});
  const name = m.pushName || 'usuario';
  if (n >= 3) {
    await sock.groupParticipantsUpdate(chat, [sender], 'remove').catch(() => {});
    delete w[id]; db.chats.save();
    return sock.sendMessage(chat, { text: `✦ EXPULSADO\n> ✎ @${name} llegó a 3 advertencias.\n> ✎ ${razon}`, mentions: [sender] });
  }
  await sock.sendMessage(chat, { text: `✦ ADVERTENCIA\n> ✎ Usuario: @${name}\n> ✎ Advertencias: ${n} de 3\n> ✎ ${razon}`, mentions: [sender] });
}
