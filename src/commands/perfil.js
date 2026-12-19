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
      const id = num(t); const p = prof(self ? ctx.uid : id); const u = user(self ? ctx.uid : id);
      const g = db.gacha.data.users[self ? ctx.uid : id];
      const cmds = db.stats.data.user[self ? ctx.uid : id] || 0;
      let pic; try { pic = await ctx.sock.profilePictureUrl(t, 'image'); } catch { /* sin foto */ }
      await ctx.card({
        title: 'Perfil', image: pic ? { url: pic } : undefined, mentions: [t],
        rows: [['Usuario', `@${id}`], ['Nombre', p.name || (self && ctx.pushName) || '—'], ['Edad', p.age || '—'], ['Pasatiempo', p.hobby || '—'],
          ['Descripción', p.desc || '—'], ['Comandos usados', cmds], ['Monedas', coins(u.cash + u.bank)], ['Waifus', (g?.chars || []).length],
          ['Owner', id === cfg.ownerNumber ? 'sí' : 'no']],
      });
    },
  },
  setter('name', 'nombre', 24, 'Nombre'),
  setter('age', 'edad', 3, 'Edad'),
  setter('desc', 'descripción', 160, 'Descripción'),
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
