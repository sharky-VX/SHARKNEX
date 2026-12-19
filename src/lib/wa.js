// Carga diferida de Baileys (la web funciona aunque falte la librería)
import makeWASocket, * as WA from 'baileys';
export const makeSock = makeWASocket;
export { WA };
