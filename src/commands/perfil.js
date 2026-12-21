import { db } from '../lib/db.js';
import { user } from '../lib/eco.js';
import { cfg } from '../config.js';
import { num } from '../lib/msg.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { clip, coins } from '../lib/fmt.js';

export const prof = (uid) => (db.profiles.data.list[uid] ||= { name: '', age: '', desc: '', hobby: '' });
const save = () => db.profiles.save();
const setter = (key, label, max, title) => ({
  name: `set${key}`, aliases: [], cat: 'perfil', usage: `<${label}>`, desc: `Pon tu ${label}`,
  run: async (ctx) => {
    if (!ctx.text) throw usageErr(`Escribe tu ${label}.`);
    prof(ctx.uid)[key] = clip(ctx.text, max); save();
    await ctx.card({ title, body: `Listo, tu ${label} quedó guardado.`, rows: [[label[0].toUpperCase() + label.slice(1), clip(ctx.text, max)]] });
  },
});

export default [
  {
    name: 'perfil', aliases: ['profile', 'yo'], cat: 'perfil', usage: '[@usuario]', desc: 'Tu perfil completo con estadísticas',
    run: async (ctx) => {
      const t = ctx.target() || ctx.sender; const self = t === ctx.sender;
      const id = self ? ctx.uid : num(t);
      const p = prof(id); const u = user(id);
      const g = db.gacha.data.users[id];
      const cmds = db.stats.data.user[id] || 0;
      const rango = cmds >= 500 ? 'Leyenda' : cmds >= 150 ? 'Veterano' : cmds >= 40 ? 'Activo' : 'Nuevo';
      const pareja = p.married?.with;
      let pic; try { pic = await ctx.sock.profilePictureUrl(t, 'image'); } catch { /* sin foto */ }
      const desc = p.desc ? clip(p.desc, 400) : '—';
      const mentions = [t, ...(pareja ? [`${pareja}@s.whatsapp.net`] : [])];
      await ctx.card({
        title: 'Perfil', image: pic ? { url: pic } : undefined, mentions, forward: true,
        body: `❀ ${p.name || (self && ctx.pushName) || 'Sin nombre'}  ·  ${rango}\n\n${desc}`,
        rows: [['Usuario', `@${id}`], ['Edad', p.age || '—'], ['Pasatiempo', p.hobby || '—'],
          ['Casadx con', pareja ? `@${pareja} desde ${new Date(p.married.since).toLocaleDateString('es')}` : 'nadie 💔'],
          ['Comandos usados', cmds], ['Monedas', coins(u.cash + u.bank)], ['Waifus', (g?.chars || []).length],
          ['Owner', id === cfg.ownerNumber ? 'sí' : 'no']],
      });
    },
  },
  {
    name: 'marry', aliases: ['casarse', 'boda'], cat: 'perfil', usage: '@usuario', desc: 'Te casas con alguien del grupo', group: false,
    run: async (ctx) => {
      const t = ctx.target();
      if (!t) throw usageErr('Menciona a quien quieres casarte.');
      const tid = num(t);
      if (tid === ctx.uid) throw new CmdError('No te puedes casar contigo mismo.', 'MARRY');
      if (prof(ctx.uid).married) throw new CmdError('Ya estás casadx. Usa .divorcio primero.', 'MARRY');
      if (prof(tid).married) throw new CmdError('Esa persona ya está casada.', 'MARRY');
      const now = Date.now();
      prof(ctx.uid).married = { with: tid, since: now }; prof(tid).married = { with: ctx.uid, since: now }; save();
      await ctx.card({ title: 'Boda', body: `💍 @${ctx.uid} y @${tid} ya están casadxs. ¡Felicidades!`, mentions: [t, `${ctx.uid}@s.whatsapp.net`], forward: true });
    },
  },
  {
    name: 'divorcio', aliases: ['divorce'], cat: 'perfil', usage: '', desc: 'Termina tu matrimonio', group: false,
    run: async (ctx) => {
      const me = prof(ctx.uid);
      if (!me.married) throw new CmdError('No estás casadx con nadie.', 'DIVORCIO');
      const ex = me.married.with;
      delete me.married; if (prof(ex).married?.with === ctx.uid) delete prof(ex).married; save();
      await ctx.card({ title: 'Divorcio', body: `💔 @${ctx.uid} y @${ex} ya no están casadxs.`, mentions: [`${ctx.uid}@s.whatsapp.net`, `${ex}@s.whatsapp.net`], forward: true });
    },
  },
  setter('name', 'nombre', 24, 'Nombre'),
  setter('age', 'edad', 3, 'Edad'),
  setter('desc', 'descripción', 600, 'Descripción'),
  setter('hobby', 'pasatiempo', 40, 'Pasatiempo'),
  {
    name: 'setwelcome', aliases: ['bienvenida+'], cat: 'perfil', usage: '<texto con {user} {group}>', desc: 'Pon tu mensaje de bienvenida del grupo', group: true, admin: true,
    run: async (ctx) => {
      if (!ctx.text) throw usageErr('Escribe el texto. Usa {user} y {group}.');
      ((db.chats.data.groups[ctx.chat] ||= {}).welcomeText = ctx.text.slice(0, 500)); db.chats.save();
      await ctx.card({ title: 'Bienvenida', body: 'Mensaje de bienvenida guardado.' });
    },
  },
  {
    name: 'setbye', aliases: ['despedida'], cat: 'perfil', usage: '<texto con {user} {group}>', desc: 'Pon tu mensaje de despedida del grupo', group: true, admin: true,
    run: async (ctx) => {
      if (!ctx.text) throw usageErr('Escribe el texto. Usa {user} y {group}.');
      ((db.chats.data.groups[ctx.chat] ||= {}).byeText = ctx.text.slice(0, 500)); db.chats.save();
      await ctx.card({ title: 'Despedida', body: 'Mensaje de despedida guardado.' });
    },
  },
];
