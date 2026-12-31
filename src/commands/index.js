import ia from './ia.js';
import utils from './utils.js';
import grupos from './grupos.js';
import descargas from './descargas.js';
import info from './info.js';
import stickers from './stickers.js';
import economia from './economia.js';
import gacha from './gacha.js';
import anime from './anime.js';
import socket from './socket.js';
import audio from './audio.js';
import { fun, panel } from './extra.js';
import perfil from './perfil.js';
import more from './more.js';
import code from './code.js';
import bots from './bots.js';
import music from './music.js';
import gacha2 from './gacha2.js';
import shark from './shark.js';
import eco2 from './economia2.js';
import eco3 from './economia3.js';
import eco4 from './economia4.js';
import gacha3 from './gacha3.js';
import music2 from './music2.js';
import gemini from './gemini.js';
import privado from './privado.js';
import anime2 from './anime2.js';
import kick from './kick.js';
import banchat from './banchat.js';
import antibots from './antibots.js';
import deezer from './deezer.js';
import nsfw from './nsfw.js';
import extra from './extra.js';

export const CATS = [
  { id: 'ia', label: 'IA' }, { id: 'utils', label: 'UTILS' }, { id: 'grupos', label: 'GRUPOS' },
  { id: 'descargas', label: 'DESCARGAS' }, { id: 'info', label: 'INFO' }, { id: 'stickers', label: 'STICKERS' },
  { id: 'economia', label: 'ECONOMÍA' }, { id: 'gacha', label: 'GACHA' }, { id: 'anime', label: 'ANIME' }, { id: 'socket', label: 'SOCKET' }, { id: 'perfil', label: 'PERFIL' },
];
const allCommands = [...kick, ...banchat, ...antibots, ...deezer, ...nsfw, ...anime2, ...ia, ...utils, ...grupos, ...descargas, ...info, ...stickers, ...economia, ...gacha, ...anime, ...socket, ...extra, ...audio, ...fun, ...panel, ...perfil, ...more, ...code, ...bots, ...music, ...gacha2, ...shark, ...eco2, ...eco3, ...eco4, ...gacha3, ...music2, ...gemini, ...privado, ...anime];

// Los comandos anime del módulo anime2 tienen prioridad: si otro módulo usa el mismo nombre, se descarta
const anime2Set = new Set(anime2);
// Todas las categorías se mantienen tal cual. Las reacciones anime van al final.
const restOfCommands = allCommands.filter((c) => !anime2Set.has(c));
export const commands = [...restOfCommands, ...anime2];
export const byName = new Map();
for (const c of commands) for (const n of [c.name, ...(c.aliases || [])]) {
  if (byName.has(n)) console.warn(`[comandos] alias repetido: ${n}`);
  byName.set(n, c);
}
export const registry = { CATS, commands, byName };
