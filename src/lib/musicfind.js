import { ytdlp } from './media.js';

// Solo canción completa. Se prueban varias búsquedas en YouTube y SoundCloud a la vez;
// la primera que descargue entera gana. Nunca manda vista previas de 30 s.
export async function findAudio(query, url) {
  if (url) return { ...(await ytdlp(url, 'audio')), preview: null };
  const q = String(query).replace(/\s+/g, ' ').trim();
  const variants = [q, `${q} official audio`, `${q} audio`];
  const races = [];
  for (const v of variants) {
    races.push(ytdlp(`scsearch1:${v}`, 'audio'));
    races.push(ytdlp(`ytsearch1:${v}`, 'audio'));
  }
  try {
    return { ...(await Promise.any(races)), preview: null };
  } catch {
    throw new Error(`No encontré la canción completa para "${q}". Pásame el enlace directo.`);
  }
}
