// Ellen y SHARK en los grupos: listar, contar miembros y agregar al creador (solo si el bot es admin)
import { db } from './db.js';
import { cfg } from '../config.js';
import { num } from './msg.js';

const OWNER = () => `${cfg.ownerNumber}@s.whatsapp.net`;

export async function groupCommand(sock, text) {
  const t = (text || '').toLowerCase();
  const n = Number((t.match(/(\d{1,3})/) || [])[1]);
  if (/(mis |lista|cuáles|cuales|todos los )?grupos/.test(t) && !/(agr|mete|meter|entra|añade|añad|pon)/.test(t) && !/cu[aá]nt[oa]s?/.test(t)) {
    const all = Object.values(await sock.groupFetchAllParticipating().catch(() => ({})));
    if (!all.length) return 'No estoy en ningún grupo.';
    db.meta.data.lastGroups = all.map((g, i) => ({ n: i + 1, id: g.id }));
    db.meta.save();
    return `Estos son tus grupos:\n\n${all.map((g, i) => `${i + 1}. ${g.subject} (${g.participants?.length || 0} personas)`).join('\n')}\n\nDime el número y te digo lo que necesites.`;
  }
  const g = (db.meta.data.lastGroups || []).find((x) => x.n === n);
  if (/cu[aá]nt[oa]s?|gente|personas|miembros/.test(t) && g) {
    const m = await sock.groupMetadata(g.id).catch(() => null);
    return m ? `En ese grupo hay ${m.participants.length} personas y ${m.participants.filter((p) => p.admin).length} admins.` : 'No pude leer ese grupo.';
  }
  if (/(agr[eé]game|m[eé]teme|meteme|ponme|añádeme|anádeme|entra|entrarme|agregarme)/.test(t) && g) {
    const m = await sock.groupMetadata(g.id).catch(() => null);
    const botNum = sock.user?.id ? num(sock.user.id) : '';
    const botAdmin = !!m?.participants?.some((p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).some((x) => num(x) === botNum));
    if (!botAdmin) return 'No soy admin en ese grupo, así que no puedo agregarte.';
    const res = await sock.groupParticipantsUpdate(g.id, [OWNER()], 'add').catch(() => null);
    return res ? `Listo, te agregué a ${m.subject}.` : 'No pude agregarte. Revisa si el grupo permite añadir miembros.';
  }
  return null;
}
