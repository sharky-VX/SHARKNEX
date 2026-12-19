import { cfg } from './config.js';
import { db } from './lib/db.js';
import { startWeb, ensureAdmin } from './web/server.js';
import { ensureMain, restoreAll } from './lib/bot-manager.js';
import { cleanTmp } from './lib/media.js';

process.on('unhandledRejection', (e) => console.error('[promesa]', e?.message || e));
process.on('uncaughtException', (e) => console.error('[error]', e?.message || e));

console.log('\n  SHARKNEX  ·  Ellen Joe');
const admin = await ensureAdmin();
ensureMain(admin.id);
startWeb();
setInterval(cleanTmp, 15 * 60 * 1000).unref();
// reconecta solos los bots que ya estaban vinculados
restoreAll().then((n) => n && console.log(`  ${n} bot(s) reconectándose...`)).catch((e) => console.error(e.message));
