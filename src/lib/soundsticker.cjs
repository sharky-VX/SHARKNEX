'use strict';
/**
 * Sticker animado + audio (campo 26).
 * Sin reenvío de canal. EXIF pack en el WebP para poder guardar.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

let hooked = false;
const audioByHash = new Map();

function sha1(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex');
}

function cacheDir() {
  const roots = [];
  if (process.env.DATA_DIR) roots.push(path.join(process.env.DATA_DIR, 'sticker_audio'));
  if (process.env.RENDER_DISK_PATH) roots.push(path.join(process.env.RENDER_DISK_PATH, 'sticker_audio'));
  roots.push(path.join(process.cwd(), 'data', 'sticker_audio'));
  for (const r of roots) {
    try { fs.mkdirSync(r, { recursive: true }); return r; } catch {}
  }
  return path.join(process.cwd(), 'tmp_sticker_audio');
}

function rememberAudio(webp, opus) {
  try {
    if (!webp?.length || !opus?.length) return;
    const h = sha1(webp);
    audioByHash.set(h, opus);
    try { fs.writeFileSync(path.join(cacheDir(), h + '.ogg'), opus); } catch {}
  } catch {}
}

function recallAudio(webp) {
  try {
    if (!webp?.length) return null;
    const h = sha1(webp);
    if (audioByHash.has(h)) return audioByHash.get(h);
    const f = path.join(cacheDir(), h + '.ogg');
    if (fs.existsSync(f)) {
      const b = fs.readFileSync(f);
      if (b.length > 50) {
        audioByHash.set(h, b);
        return b;
      }
    }
  } catch {}
  return null;
}

function isAnimatedWebp(buf) {
  if (!buf || buf.length < 20 || buf.slice(0, 4).toString() !== 'RIFF') return false;
  const s = buf.toString('binary');
  return s.includes('ANIM') || s.includes('ANMF');
}

function installEncodeHook(proto) {
  if (hooked) return true;
  const Sticker = proto?.Message?.StickerMessage;
  const Audio = proto?.Message?.AudioMessage;
  if (!Sticker || !Audio || typeof Sticker.encode !== 'function') return false;
  const orig = Sticker.encode.bind(Sticker);
  Sticker.encode = function (message, writer) {
    const msg = message || {};
    const audio = msg.audioMessage;
    const clean = Object.assign({}, msg);
    try { delete clean.audioMessage; } catch {}
    writer = orig(clean, writer);
    if (audio) {
      try {
        const bytes = Audio.encode(Audio.create(audio)).finish();
        writer.uint32((26 << 3) | 2).bytes(bytes);
      } catch (e) {
        console.error('[soundsticker] embed', e?.message || e);
      }
    }
    return writer;
  };
  hooked = true;
  return true;
}

function finalizeStickerMsg(sm) {
  if (!sm) return;
  try { delete sm.contextInfo; } catch {}
  sm.mimetype = 'image/webp';
  sm.isAnimated = true;
  sm.isLottie = false;
  sm.isAvatar = false;
  sm.isAiSticker = false;
  sm.isAvatarSticker = false;
  sm.width = 512;
  sm.height = 512;
  sm.stickerSentTs = Date.now();
}

async function sendSoundSticker(sock, jid, webp, opus, quoted, seconds) {
  const { prepareWAMessageMedia, generateWAMessageFromContent, proto } = require('baileys');
  if (!Buffer.isBuffer(webp) || webp.length < 1000) throw new Error('WebP vacío');
  if (webp.slice(0, 4).toString() !== 'RIFF') throw new Error('WebP inválido');
  if (!isAnimatedWebp(webp)) throw new Error('WebP sin animación (ANIM)');
  if (!Buffer.isBuffer(opus) || opus.length < 50) throw new Error('Audio vacío');
  if (!installEncodeHook(proto)) throw new Error('Encode hook falló');

  rememberAudio(webp, opus);

  const st = await prepareWAMessageMedia(
    { sticker: webp },
    { upload: sock.waUploadToServer }
  );
  const au = await prepareWAMessageMedia(
    { audio: opus, mimetype: 'audio/ogg; codecs=opus', ptt: false, seconds: Math.max(1, Math.round(seconds || 1)) },
    { upload: sock.waUploadToServer }
  );
  const stickerMessage = st.stickerMessage || st.message?.stickerMessage;
  const audioMessage = au.audioMessage || au.message?.audioMessage;
  if (!stickerMessage || !audioMessage) throw new Error('Upload falló');

  finalizeStickerMsg(stickerMessage);
  stickerMessage.audioMessage = audioMessage;

  const full = generateWAMessageFromContent(
    jid,
    { stickerMessage },
    { userJid: sock.user?.id, quoted: quoted || undefined }
  );
  if (full.message?.stickerMessage) {
    finalizeStickerMsg(full.message.stickerMessage);
    full.message.stickerMessage.audioMessage = audioMessage;
  }
  try {
    // se conserva la respuesta al mensaje; solo se quitan las marcas de canal reenviado
    const ci = full.message?.stickerMessage?.contextInfo;
    if (ci) { delete ci.forwardedNewsletterMessageInfo; delete ci.isForwarded; delete ci.forwardingScore; }
  } catch {}

  // el sticker cita el mensaje original (igual que .menu)
  if (quoted?.key?.id) {
    const sm = full.message.stickerMessage;
    sm.contextInfo = { ...(sm.contextInfo || {}), stanzaId: quoted.key.id, participant: quoted.key.participant || quoted.key.remoteJid, remoteJid: jid, quotedMessage: quoted.message };
  }
  await sock.relayMessage(jid, full.message, { messageId: full.key.id });
  return { ok: true, bytes: webp.length, animated: true };
}

async function sendPlainSticker(sock, jid, webp, quoted) {
  return sock.sendMessage(jid, { sticker: webp }, { quoted: quoted || undefined });
}

module.exports = {
  sendSoundSticker,
  sendPlainSticker,
  installEncodeHook,
  rememberAudio,
  recallAudio,
  sha1,
  isAnimatedWebp,
};
