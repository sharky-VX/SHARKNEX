import { cfg } from '../config.js';
import { db } from './db.js';

export const channelJid = () => cfg.channelJid || db.meta.data.channelJid || '';

// Envía con (opcional) apariencia de "reenviado desde el canal"
export function send(rt, chat, content, { quoted, forward = false } = {}) {
  const c = { ...content };
  const jid = channelJid();
  if ((forward || cfg.forwardAll) && jid) {
    c.contextInfo = {
      ...(c.contextInfo || {}),
      isForwarded: true,
      forwardingScore: 999,
      forwardedNewsletterMessageInfo: { newsletterJid: jid, newsletterName: cfg.channelName, serverMessageId: 143 },
    };
  }
  return rt.sock.sendMessage(chat, c, quoted ? { quoted } : undefined);
}
