import { withPref } from './modelcfg.js';
import { cfg } from '../config.js';
import { CmdError } from './errors.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const memo = new Map();
let found = null; // modelos Flash disponibles para esta clave (se consulta una vez)

async function candidates() {
  if (!found) {
    found = [];
    try {
      const r = await fetch(`${BASE}?pageSize=200`, { headers: { 'x-goog-api-key': cfg.geminiKey }, signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      found = (j.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map((m) => m.name.replace('models/', ''))
        .filter((n) => /flash/i.test(n) && !/lite|image|tts|live|audio|embed/i.test(n))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    } catch { /* usa la lista de .env */ }
  }
  return [...new Set([...cfg.geminiModels, ...found])];
}
 // modelo -> 'think' | 'plain' (variante que funcionó)

async function call(model, variant, body, key = cfg.geminiKey) {
  const b = structuredClone(body);
  if (variant === 'think') b.generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
  const res = await fetch(`${BASE}/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(b),
    signal: AbortSignal.timeout(45000),
  });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

export async function gemini({ system, history = [], text, image, images = [], maxTokens = 500, key, models, pref }) {
  const apiKey = key || cfg.geminiKey;
  if (!apiKey) throw new CmdError('Falta GEMINI_API_KEY en el archivo .env del servidor.', 'IA');
  const parts = [{ text }];
  if (image) parts.push({ inlineData: { mimeType: String(image.mime || 'image/jpeg').split(';')[0], data: image.buffer.toString('base64') } });
  for (const im of images) parts.push({ inlineData: { mimeType: String(im.mime || 'image/jpeg').split(';')[0], data: im.buffer.toString('base64') } });
  const body = { contents: [...history, { role: 'user', parts }], generationConfig: { maxOutputTokens: maxTokens } };
  if (system) body.systemInstruction = { parts: [{ text: system }] };

  let lastMsg = 'sin respuesta';
  for (const model of (pref ? withPref(pref, models || await candidates()) : (models || await candidates()))) {
    const variants = memo.has(model) ? [memo.get(model)] : ['think', 'plain'];
    for (const v of variants) {
      let r;
      try { r = await call(model, v, body, apiKey); } catch (e) { lastMsg = e.message; break; }
      const { res, data } = r;
      if (res.ok) {
        const out = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text).filter(Boolean).join('').trim();
        if (out) { memo.set(model, v); return out; }
        lastMsg = data.promptFeedback?.blockReason ? 'contenido bloqueado' : 'respuesta vacía';
        break;
      }
      const msg = data?.error?.message || `HTTP ${res.status}`;
      lastMsg = msg;
      if (res.status === 400 && v === 'think' && !/api key/i.test(msg)) continue; // reintenta sin "thinking"
      if (res.status === 401 || res.status === 403 || /api key/i.test(msg)) {
        throw new CmdError('La API key de Gemini no es válida o no tiene permiso.', 'IA');
      }
      break; // 404/429/5xx -> siguiente modelo
    }
  }
  throw new CmdError(`Gemini no respondió (${String(lastMsg).slice(0, 120)}).`, 'IA');
}

// Si una clave se queda sin cuota, prueba con las otras claves disponibles
export async function geminiAny(opts, keys = []) {
  const list = [...new Set(keys.filter(Boolean))];
  let lastErr;
  for (const key of list.length ? list : [undefined]) {
    try { return await gemini({ ...opts, key }); }
    catch (e) {
      lastErr = e;
      if (!/quota|exceeded|429|403|api key|permiso/i.test(String(e?.message || e))) throw e;
    }
  }
  throw lastErr;
}
