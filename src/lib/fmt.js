// Decoración SHARKNEX (la misma del menú original)
const UP = 0x1d5d4; const LO = 0x1d5ee; const DG = 0x1d7ec;

export function bold(s) {
  let out = '';
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90) out += String.fromCodePoint(UP + c - 65);
    else if (c >= 97 && c <= 122) out += String.fromCodePoint(LO + c - 97);
    else if (c >= 48 && c <= 57) out += String.fromCodePoint(DG + c - 48);
    else out += ch;
  }
  return out;
}

export const PHRASES = [
  'No me hagas trabajar extra... pero si es necesario, seré rápida y letal.',
  'Tengo sueño. Hazlo corto.',
  'Si hay algo dulce de por medio, puede que me interese.',
  'Las horas extra no están en mi contrato.',
  'Mmm... ya voy. Dame un segundo.',
  'Esto se resuelve rápido. No me despiertes por menos.',
  'Trabajo terminado. Ahora, a dormir.',
  'Cumplo, pero no esperes entusiasmo.',
];
export const phrase = () => PHRASES[Math.floor(Math.random() * PHRASES.length)];

// Líneas tipo cita de WhatsApp: > ✎ Clave: valor
export function rowsText(rows) {
  return rows.map(([k, v]) => `> ✎ ${bold(k)}: *${v}*`).join('\n');
}

// Respuesta sencilla: "✦ mensaje" y debajo "> ✎ clave: valor" (sin título ni frase de Ellen)
export function card({ title, rows, body }) {
  let out = `✦ ${body || title}`;
  if (rows?.length) out += `\n${rowsText(rows)}`;
  return out;
}

export const coins = (n) => `${Math.floor(Number(n) || 0).toLocaleString('es')} coins`;
export const nf = (n) => Number(n).toLocaleString('es');

export function dur(ms) {
  let s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400); s %= 86400;
  const h = Math.floor(s / 3600); s %= 3600;
  const m = Math.floor(s / 60); s %= 60;
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`, (!d && !h && `${s}s`)].filter(Boolean).join(' ') || '0s';
}

// Formato WhatsApp a partir de markdown de IA
export function waFormat(t) {
  return String(t)
    .replace(/\r/g, '')
    .replace(/^#{1,6}\s*(.+)$/gm, '*$1*')
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/__(.+?)__/g, '_$1_')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1).trimEnd()}…` : String(s));
