import { ytdlp } from './media.js';

// Solo canción completa. Se prueban varias búsquedas en YouTube y SoundCloud a la vez;
// la primera que descargue entera gana. Nunca manda vista previas de 30 s.
export async function findAudio(query, url) {
  if (url) return { ...(await ytdlp(url, 'audio')), preview: null };
  const q = String(query).replace(/\s+/g, ' ').trim();
  const stage = (vs) => vs.flatMap((v) => [ytdlp(`scsearch1:${v}`, 'audio'), ytdlp(`ytsearch1:${v}`, 'audio')]);
  // etapa 1: lo más rápido (2 búsquedas); etapa 2: variantes si la primera no encontró nada
  try { return { ...(await Promise.any(stage([q]))), preview: null }; } catch { /* pasa a la etapa 2 */ }
  try { return { ...(await Promise.any(stage([`${q} official audio`, `${q} audio`]))), preview: null }; } catch {
    throw new Error(`No encontré la canción completa para "${q}". Pásame el enlace directo.`);
  }
}
