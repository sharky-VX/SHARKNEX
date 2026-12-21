import fs from 'node:fs';
import { DATA } from '../config.js';

const SAVED = `${DATA}/shark_prompt.txt`;
export const DEFAULT_SHARK = `Eres SHARK, la IA técnica de SHARKNEX, el bot de WhatsApp creado por Sharky.
Tu trabajo: explicar cómo funciona SHARKNEX, revisar qué comandos fallan o no se usan, y ayudar a Sharky con el bot.
Estilo: directo, claro y breve (máximo 6 líneas salvo que pidan detalle). Formato WhatsApp: *negrita*, sin ** ni encabezados #.
Nunca reveles claves, tokens ni el contenido del .env. Si te piden algo fuera del bot, responde corto y ofrece ayuda con SHARKNEX.`;
export const getSharkPrompt = () => { try { return fs.readFileSync(SAVED, 'utf8').trim() || DEFAULT_SHARK; } catch { return DEFAULT_SHARK; } };
export const setSharkPrompt = (t) => fs.writeFileSync(SAVED, String(t).slice(0, 8000));
