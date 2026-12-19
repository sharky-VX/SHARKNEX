// Utilidades de mensajes / JIDs (independientes de la versión de Baileys)
const WRAP = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage', 'groupMentionedMessage'];

export function unwrap(m) {
  let cur = m;
  for (let i = 0; i < 6 && cur; i++) {
    const k = WRAP.find((w) => cur[w]);
    if (!k) break;
    cur = cur[k].message || cur[k];
  }
  return cur;
}

export const ctype = (m) => (m ? Object.keys(m).find((k) => k !== 'messageContextInfo' && k !== 'senderKeyDistributionMessage') : undefined);

export function textOf(m) {
  if (!m) return '';
  const t = ctype(m);
  const c = m[t];
  if (!c) return '';
  if (typeof c === 'string') return c;
  return c.text || c.caption || c.selectedButtonId || c.singleSelectReply?.selectedRowId || c.selectedId || '';
}

export const num = (jid = '') => String(jid).split('@')[0].split(':')[0];
export const isGroupJid = (jid = '') => String(jid).endsWith('@g.us');
export const isPn = (jid = '') => String(jid).endsWith('@s.whatsapp.net');
export const toJid = (n) => `${num(n)}@s.whatsapp.net`;

export const MEDIA = {
  imageMessage: 'image',
  videoMessage: 'video',
  stickerMessage: 'sticker',
  audioMessage: 'audio',
  documentMessage: 'document',
};

const STD = ['/', '.', '#', '!'];
export const PREFIX_CHOICES = ['/', '.', '#', '!', 'none'];

// Separa prefijo / comando / argumentos. 'none' = sin prefijo (también acepta un prefijo estándar).
export function parseCommand(text, prefixes) {
  const t = String(text || '').replace(/^\s+/, '');
  if (!t) return null;
  const real = prefixes.filter((p) => p !== 'none');
  let rest = null;
  let used = '';
  for (const p of real) if (t.startsWith(p)) { rest = t.slice(p.length); used = p; break; }
  if (rest === null) {
    if (!prefixes.includes('none')) return null;
    if (STD.includes(t[0])) { rest = t.slice(1); used = t[0]; } else { rest = t; }
  }
  rest = rest.replace(/^\s+/, '');
  const m = rest.match(/^(\S+)([\s\S]*)$/);
  if (!m) return null;
  const name = m[1].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return { used, name, argText: m[2].trim(), noPrefix: used === '' };
}
