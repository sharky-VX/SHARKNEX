// Audio guardado por usuario (.s3 lo guarda, .sa lo pone en un sticker)
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from '../config.js';

const dir = path.join(DATA, 'saved_audio');
fs.mkdirSync(dir, { recursive: true });
const file = (uid) => path.join(dir, `${String(uid).replace(/\D/g, '')}.ogg`);

export const saveAudio = (uid, buf) => fs.writeFileSync(file(uid), buf);
export const loadAudio = (uid) => { try { return fs.readFileSync(file(uid)); } catch { return null; } };
