import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './lib/env.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(path.join(ROOT, '.env'));
const e = process.env;
const list = (v, d) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : d);

// Los datos (sesiones de WhatsApp, usuarios, economía) viven FUERA de la carpeta del código,
// así actualizar el proyecto no los borra. Si existían en la carpeta vieja, se mueven solos.
export const DATA = path.resolve(e.DATA_DIR || path.join(os.homedir(), 'sharknex-data'));
const OLD = path.join(ROOT, 'data');
if (fs.existsSync(OLD) && !fs.existsSync(DATA)) fs.renameSync(OLD, DATA);
export const SESS = path.join(DATA, 'sessions');
export const UPLOADS = path.join(DATA, 'uploads');
export const TMP = path.join(DATA, 'tmp');
export const ASSETS = path.join(ROOT, 'assets');
export const PUBLIC = path.join(ROOT, 'public');
for (const d of [DATA, SESS, UPLOADS, TMP]) fs.mkdirSync(d, { recursive: true });

export const cfg = {
  port: Number(e.PORT || 3000),
  host: e.HOST || '0.0.0.0',
  publicUrl: (e.PUBLIC_URL || '').replace(/\/$/, ''),
  adminUser: (e.ADMIN_USER || 'sharky').toLowerCase(),
  adminPass: e.ADMIN_PASS || '',
  googleClientId: e.GOOGLE_CLIENT_ID || '',
  adminEmail: (e.ADMIN_EMAIL || '').toLowerCase(),

  brand: 'SHARKNEX',
  persona: 'Ellen Joe',
  ownerName: 'Sharky',
  ownerNumber: '584228157928',
  ownerDisplay: '+58 422 815 7928',
  pairingCode: 'SHARKNEX', // se muestra como SHAR-KNEX

  channelLink: 'https://whatsapp.com/channel/0029Vb97wt53rZZe6ioWpt3Q',
  channelInvite: '0029Vb97wt53rZZe6ioWpt3Q',
  channelName: '𓆩 𝗦𝗛𝗔𝗥𝗞𝗡𝗘𝗫𝕏 𝗕𝗢𝗧 𓆪',
  channelJid: e.CHANNEL_JID || '',
  forwardAll: e.FORWARD_ALL === 'true',

  geminiKey: e.GEMINI_API_KEY || '',
  geminiKey2: e.GEMINI_API_KEY_GEMINI || e.GEMINI_API_KEY || '',
  sharkKey: e.GEMINI_API_KEY_SHARK || e.GEMINI_API_KEY || '',
  geminiModels: list(e.GEMINI_MODEL, ['gemini-flash-lite-latest', 'gemini-flash-latest']),

  auddKey: e.AUDD_TOKEN || '',
  maxSubBots: Number(e.MAX_SUBBOTS || 90),
  maxPerUser: Number(e.MAX_PER_USER || 5),

  ytdlp: e.YTDLP_PATH || 'yt-dlp',
  ytdlpCookies: e.YTDLP_COOKIES || '',
  ytdlpProxy: e.YTDLP_PROXY || '',
  youtubeKey: e.YOUTUBE_API_KEY || '',
  sharknexApiKey: e.SHARKNEX_API_KEY || '',
  maxAudioSeconds: 60 * 60,
  maxVideoSeconds: 20 * 60,
  maxFileMB: 90,
};
