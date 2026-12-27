import { db } from '../lib/db.js';
import { user, save as saveEco, cooldown } from '../lib/eco.js';
import { coins, clip } from '../lib/fmt.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { num } from '../lib/msg.js';
import { randomWaifu } from '../lib/waifusrc.js';
import { sendImg } from '../lib/imgsend.js';
import { getJson } from '../lib/http.js';

const G = (uid) => (db.gacha.data.users[uid] ||= { chars: [], lastRoll: 0 });
const RARE = ['Legendario', 'Épico', 'Raro', 'Común'];
const rnd = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const H = 3600e3;
const pageOf = (list, p) => list.slice((p - 1) * 10, p * 10);
const line = (c, i) => `> ✎ *${i}.* ${clip(c.name, 28)} · ${c.rarity} · ${coins(c.value)}`;
const card = (ctx, title, rows) => ctx.card({ title, rows, foot: false });
const fromColl = (ctx, n) => { const c = G(ctx.uid).chars[n - 1]; if (!c) throw usageErr('Ese número no existe en tu colección (.harem).'); return c; };

const defs = [
  { name: 'gtop', aliases: ['topgacha', 'rankgacha'], desc: 'Top de gacha: quién tiene más valor en waifus', run: async (ctx) => {
    const rows = Object.entries(db.gacha.data.users).map(([id, u]) => {
      const L = u.chars || [];
      return { id, n: L.length, v: L.reduce((a, c) => a + (c.value || 0), 0) };
    }).filter((r) => r.n > 0).sort((a, b) => b.v - a.v).slice(0, 10);
    if (!rows.length) throw new CmdError('Todavía nadie tiene waifus.', 'GTOP');
    const name = (id) => db.eco.data.users[id]?.name || db.profiles.data.list[id]?.name || (/^\d{8,13}$/.test(id) ? `+${id}` : 'usuario');
    await ctx.send({ text: `✦ *TOP GACHA*\n\n${rows.map((r, i) => `> ✎ *${i + 1}.* ${name(r.id)} · ${r.n} waifus · ${coins(r.v)}`).join('\n')}` }, { quoted: ctx.m });
  } },
  { name: 'galeria', aliases: ['lista', 'paginas'], desc: 'Tu colección paginada (10 por página)', run: async (ctx) => {
    const L = G(ctx.uid).chars; if (!L.length) throw new CmdError('Tu colección está vacía. Usa .rw', 'GACHA');
    const p = Math.max(1, Number(ctx.args[0]) || 1); const pages = Math.ceil(L.length / 10);
    if (p > pages) throw usageErr(`Solo hay ${pages} página(s).`);
    await ctx.send({ text: `✦ GALERÍA · pág ${p}/${pages}\n\n${pageOf(L, p).map((c, i) => line(c, (p - 1) * 10 + i + 1)).join('\n')}` }, { quoted: ctx.m });
  } },
  { name: 'buscarharem', aliases: ['buscarw'], desc: 'Busca en tu colección por nombre', run: async (ctx) => {
    const q = (ctx.text || '').toLowerCase(); if (!q) throw usageErr('Escribe el nombre.');
    const hits = G(ctx.uid).chars.map((c, i) => [c, i + 1]).filter(([c]) => c.name.toLowerCase().includes(q)).slice(0, 10);
    if (!hits.length) throw new CmdError('No tienes ninguna waifu con ese nombre.', 'GACHA');
    await ctx.send({ text: `✦ RESULTADOS\n\n${hits.map(([c, i]) => line(c, i)).join('\n')}` }, { quoted: ctx.m });
  } },
  { name: 'winfo', aliases: ['ficha'], desc: 'Ficha completa de una waifu tuya', run: async (ctx) => {
    const c = fromColl(ctx, Number(ctx.args[0]));
    await sendImg(ctx, c.img, `✦ FICHA · ${c.rarity}\n\n❀ *${c.name}*\n> ✎ Valor: *${coins(c.value)}*\n> ✎ Anime: *${c.anime || '—'}*\n> ✎ Favoritos: *${(c.fav || 0).toLocaleString('es')}*`, { quoted: ctx.m });
  } },
  { name: 'destruir', aliases: ['deshacer'], desc: 'Destruye una waifu y recibes el 30 % de su valor', usage: '<número>', run: async (ctx) => {
    const A = G(ctx.uid); const i = Number(ctx.args[0]); const c = fromColl(ctx, i);
    A.chars.splice(i - 1, 1); delete db.gacha.data.claimed[c.id]; db.gacha.save();
    const gain = Math.round(c.value * 0.3); const u = user(ctx.uid, ctx.pushName); u.cash += gain; saveEco();
    await card(ctx, 'Destruida', [['Waifu', c.name], ['Recibiste', coins(gain)]]);
  } },
  { name: 'fusion', aliases: ['fusionar'], desc: 'Fusiona 3 waifus de la misma rareza en una mejor', usage: '<n1> <n2> <n3>', run: async (ctx) => {
    const A = G(ctx.uid); const idx = ctx.args.slice(0, 3).map(Number).sort((a, b) => b - a);
    if (idx.length < 3 || idx.some((x) => !Number.isInteger(x))) throw usageErr('Usa 3 números de tu colección. Ej: .fusion 1 4 7');
    const cs = idx.map((i) => fromColl(ctx, i));
    if (!cs.every((c) => c.rarity === cs[0].rarity)) throw new CmdError('Las 3 deben ser de la misma rareza.', 'FUSION');
    if (cs[0].rarity === 'Legendario') throw new CmdError('Las Legendarias no se fusionan.', 'FUSION');
    idx.forEach((i) => { const [c] = A.chars.splice(i - 1, 1); delete db.gacha.data.claimed[c.id]; });
    const next = RARE[RARE.indexOf(cs[0].rarity) - 1];
    const nw = await randomWaifu(); nw.rarity = next; nw.value = { Épico: 4000, Raro: 800, Común: 150, Legendario: 15000 }[next];
    A.chars.push({ id: nw.id, name: nw.name, img: nw.img, rarity: nw.rarity, value: nw.value, anime: nw.anime, fav: nw.fav });
    db.gacha.data.claimed[nw.id] = ctx.uid; db.gacha.save();
    await sendImg(ctx, nw.img, `✦ FUSIÓN\n\n❀ *${nw.name}*\n> ✎ Rareza: *${nw.rarity}*\n> ✎ Valor: *${coins(nw.value)}*`, { quoted: ctx.m });
  } },
  { name: 'sobrepremium', aliases: ['packpremium'], desc: '5 waifus con mejores chances (5000 coins)', run: async (ctx) => {
    const u = user(ctx.uid, ctx.pushName); const P = 5000;
    if (u.cash < P) throw new CmdError(`Cuesta ${coins(P)}.`, 'SOBRE');
    u.cash -= P; saveEco(); const got = [];
    for (let k = 0; k < 5; k++) { let c = await randomWaifu(); for (let t = 0; t < 3 && c.rarity === 'Común'; t++) c = await randomWaifu(); got.push(c); G(ctx.uid).chars.push({ id: c.id, name: c.name, img: c.img, rarity: c.rarity, value: c.value, anime: c.anime, fav: c.fav }); db.gacha.data.claimed[c.id] = ctx.uid; }
    db.gacha.save(); const best = [...got].sort((a, b) => b.value - a.value)[0];
    await sendImg(ctx, best.img, `✦ SOBRE PREMIUM\n\n${got.map((c) => `> ✎ ${clip(c.name, 28)} · ${c.rarity}`).join('\n')}`, { quoted: ctx.m });
  } },
  { name: 'regalogacha', aliases: ['gachadaily'], desc: 'Recompensa diaria de 300 coins (24 h)', run: async (ctx) => {
    const u = user(ctx.uid, ctx.pushName); cooldown(u.lastGd || 0, 24 * H); u.cash += 300; u.lastGd = Date.now(); saveEco();
    await card(ctx, 'Diario', [['Recibiste', coins(300)], ['Cartera', coins(u.cash)]]);
  } },
  { name: 'misestadisticas', aliases: ['mistats', 'gachastats'], desc: 'Tus estadísticas de gacha', run: async (ctx) => {
    const t = ctx.target(); const id = t ? num(t) : ctx.uid; const L = G(id).chars;
    const by = RARE.map((r) => `${L.filter((c) => c.rarity === r).length}`).join(' · ');
    await card(ctx, 'Estadísticas', [['Waifus', L.length], ['Valor', coins(L.reduce((a, c) => a + c.value, 0))], ['Legendario · Épico · Raro · Común', by], ['Favorita', L[0]?.name || '—']]);
  } },
  { name: 'venderuser', aliases: ['ventawaifu'], desc: 'Vende una waifu a otro usuario (él paga)', usage: '@usuario <número>', run: async (ctx) => {
    const t = ctx.target(); if (!t) throw usageErr('Menciona al comprador.');
    const i = Number(ctx.args.find((a) => /^\d+$/.test(a))); const c = fromColl(ctx, i);
    const price = Math.round(c.value * 1.1); const buyer = user(num(t)); const seller = user(ctx.uid);
    if (buyer.cash < price) throw new CmdError(`@${num(t)} necesita ${coins(price)} en la cartera.`, 'VENTA');
    buyer.cash -= price; seller.cash += price; saveEco();
    const A = G(ctx.uid); const k = A.chars.findIndex((x) => x.id === c.id); A.chars.splice(k, 1);
    G(num(t)).chars.push(c); db.gacha.data.claimed[c.id] = num(t); db.gacha.save();
    await ctx.send({ text: `✦ VENTA\n\n> ✎ ${c.name} pasa a @${num(t)} por ${coins(price)}`, mentions: [t] }, { quoted: ctx.m });
  } },
  { name: 'refreshtienda', aliases: ['renovartienda'], desc: 'Renueva la tienda ya (solo owner)', owner: true, run: async (ctx) => {
    db.gacha.data.shop = { at: 0, items: [] }; db.gacha.save();
    await card(ctx, 'Tienda', [['Estado', 'se renovará en la próxima consulta']]);
  } },
  { name: 'progreso', aliases: ['coleccionpct'], desc: 'Qué porcentaje de personajes disponibles tienes', run: async (ctx) => {
    const total = Object.keys(db.gacha.data.claimed).length + 1000; const mine = G(ctx.uid).chars.length;
    await card(ctx, 'Progreso', [['Tienes', mine], ['Reclamados en el bot', Object.keys(db.gacha.data.claimed).length], ['Tu parte', `${((mine / Math.max(1, total)) * 100).toFixed(2)} %`]]);
  } },
  { name: 'pjrandom', aliases: ['pjazar'], desc: 'Un personaje al azar con su ficha (sin reclamar)', run: async (ctx) => {
    const c = await randomWaifu();
    await sendImg(ctx, c.img, `✦ PERSONAJE AL AZAR\n\n❀ *${c.name}*\n> ✎ Anime: *${c.anime || '—'}*\n> ✎ Rareza: *${c.rarity}*\n> ✎ Favoritos: *${(c.fav || 0).toLocaleString('es')}*`, { quoted: ctx.m });
  } },
  { name: 'rarezas', aliases: ['rates', 'probabilidades'], desc: 'Rarezas y valores de las waifus', run: async (ctx) => {
    await ctx.send({ text: '✦ RAREZAS\n\n> ✎ Legendario (10 000+ favoritos): *15.000 coins*\n> ✎ Épico (1 500+): *4.000 coins*\n> ✎ Raro (200+): *800 coins*\n> ✎ Común: *150 coins*' }, { quoted: ctx.m });
  } },
  { name: 'rwsemana', aliases: ['rwweekly'], desc: 'Waifu garantizada Épico o mejor (una vez por semana)', run: async (ctx) => {
    const A = G(ctx.uid); const left = (A.lastWeek || 0) + 7 * 24 * H - Date.now();
    if (left > 0) throw new CmdError(`Vuelve en ${Math.ceil(left / H)} h.`, 'SEMANA');
    let c = await randomWaifu(); for (let t = 0; t < 6 && !['Épico', 'Legendario'].includes(c.rarity); t++) c = await randomWaifu();
    A.lastWeek = Date.now(); A.chars.push({ id: c.id, name: c.name, img: c.img, rarity: c.rarity, value: c.value, anime: c.anime, fav: c.fav }); db.gacha.data.claimed[c.id] = ctx.uid; db.gacha.save();
    await sendImg(ctx, c.img, `✦ SEMANAL · ${c.rarity}\n\n❀ *${c.name}*\n> ✎ Valor: *${coins(c.value)}*`, { quoted: ctx.m });
  } },
  { name: 'rwpremium', aliases: ['rwpro'], desc: 'Tirada premium (500 coins) con mejores chances', run: async (ctx) => {
    const u = user(ctx.uid, ctx.pushName); if (u.cash < 500) throw new CmdError('Cuesta 500 coins.', 'PREMIUM');
    u.cash -= 500; saveEco();
    let c = await randomWaifu(); for (let t = 0; t < 2 && c.rarity === 'Común'; t++) c = await randomWaifu();
    G(ctx.uid).chars.push({ id: c.id, name: c.name, img: c.img, rarity: c.rarity, value: c.value, anime: c.anime, fav: c.fav }); db.gacha.data.claimed[c.id] = ctx.uid; db.gacha.save();
    await sendImg(ctx, c.img, `✦ PREMIUM · ${c.rarity}\n\n❀ *${c.name}*\n> ✎ Valor: *${coins(c.value)}*\n> ✎ Guardada en tu colección`, { quoted: ctx.m });
  } },
  { name: 'topfav', aliases: ['topfavoritos'], desc: 'Tus 10 waifus con más favoritos', run: async (ctx) => {
    const L = [...G(ctx.uid).chars].sort((a, b) => (b.fav || 0) - (a.fav || 0)).slice(0, 10);
    if (!L.length) throw new CmdError('Aún no tienes waifus.', 'GACHA');
    await ctx.send({ text: `✦ TOP FAVORITOS\n\n${L.map((c, i) => `> ✎ *${i + 1}.* ${clip(c.name, 28)}: ${(c.fav || 0).toLocaleString('es')}`).join('\n')}` }, { quoted: ctx.m });
  } },
  { name: 'duplicados', desc: 'Waifus repetidas en tu colección', run: async (ctx) => {
    const cnt = {}; G(ctx.uid).chars.forEach((c) => { cnt[c.name] = (cnt[c.name] || 0) + 1; });
    const d = Object.entries(cnt).filter(([, n]) => n > 1);
    await card(ctx, 'Duplicados', [['Repetidas', d.length ? d.map(([n, k]) => `${clip(n, 22)} x${k}`).join(', ') : 'ninguna']]);
  } },
  { name: 'ultimo', aliases: ['lastroll'], desc: 'La última waifu que te salió', run: async (ctx) => {
    const L = G(ctx.uid).chars; const c = L[L.length - 1];
    if (!c) throw new CmdError('Aún no tienes waifus.', 'GACHA');
    await sendImg(ctx, c.img, `✦ ÚLTIMA\n\n❀ *${c.name}*\n> ✎ Rareza: *${c.rarity}*\n> ✎ Valor: *${coins(c.value)}*`, { quoted: ctx.m });
  } },
  { name: 'reciclar', aliases: ['limpiarcomunes'], desc: 'Vende todas tus waifus Comunes (150 coins c/u)', run: async (ctx) => {
    const A = G(ctx.uid); const comunes = A.chars.filter((c) => c.rarity === 'Común');
    if (!comunes.length) throw new CmdError('No tienes waifus Comunes.', 'RECICLAR');
    A.chars = A.chars.filter((c) => c.rarity !== 'Común'); comunes.forEach((c) => { delete db.gacha.data.claimed[c.id]; }); db.gacha.save();
    const gain = comunes.length * 150; const u = user(ctx.uid, ctx.pushName); u.cash += gain; saveEco();
    await card(ctx, 'Reciclaje', [['Vendidas', comunes.length], ['Recibiste', coins(gain)]]);
  } },
  { name: 'top10rarez', aliases: ['toprare'], desc: 'Tus 10 waifus más raras', run: async (ctx) => {
    const L = [...G(ctx.uid).chars].sort((a, b) => RARE.indexOf(a.rarity) - RARE.indexOf(b.rarity) || b.value - a.value).slice(0, 10);
    if (!L.length) throw new CmdError('Aún no tienes waifus.', 'GACHA');
    await ctx.send({ text: `✦ MÁS RARAS\n\n${L.map((c, i) => line(c, i + 1)).join('\n')}` }, { quoted: ctx.m });
  } },
  { name: 'tiendainfo', aliases: ['shopinfo'], desc: 'Cuándo se renueva la tienda de waifus', run: async (ctx) => {
    const s = db.gacha.data.shop || { at: 0 }; const left = (s.at || 0) + 6 * H - Date.now();
    await card(ctx, 'Tienda', [['Items', (s.items || []).length], ['Se renueva en', left > 0 ? `${Math.ceil(left / 60e3)} min` : 'ahora']]);
  } },
  { name: 'pjanime', aliases: ['animepj'], desc: 'Personajes populares de un anime (lista)', usage: '<anime>', run: async (ctx) => {
    if (!ctx.text) throw usageErr('Escribe el anime.');
    const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'query($s:String){ Media(search:$s, type:ANIME){ title{romaji} characters(sort:FAVOURITES_DESC, perPage:8){ nodes{ name{full} favourites } } } }', variables: { s: ctx.text } }), signal: AbortSignal.timeout(8000) }).then((x) => x.json()).catch(() => null);
    const m = r?.data?.Media; if (!m) throw new CmdError('No encontré ese anime.', 'GACHA');
    await ctx.send({ text: `✦ ${m.title.romaji}\n\n${m.characters.nodes.map((c, i) => `> ✎ *${i + 1}.* ${c.name.full}: ${(c.favourites || 0).toLocaleString('es')}`).join('\n')}` }, { quoted: ctx.m });
  } },
  { name: 'cofrecard', aliases: ['cartaregalo'], desc: 'Regala una waifu a otro usuario gratis', usage: '@usuario <número>', run: async (ctx) => {
    const t = ctx.target(); if (!t) throw usageErr('Menciona a quien le regalas.');
    const c = fromColl(ctx, Number(ctx.args.find((a) => /^\d+$/.test(a))));
    if (num(t) === ctx.uid) throw new CmdError('No te la puedes regalar a ti.', 'REGALO');
    const A = G(ctx.uid); A.chars.splice(A.chars.findIndex((x) => x.id === c.id), 1); G(num(t)).chars.push(c); db.gacha.data.claimed[c.id] = num(t); db.gacha.save();
    await ctx.send({ text: `✦ REGALO\n\n> ✎ ${c.name} es ahora de @${num(t)}`, mentions: [t] }, { quoted: ctx.m });
  } },
  { name: 'contarw', aliases: ['cuantas'], desc: 'Cuántas waifus tienes por rareza', run: async (ctx) => {
    const L = G(ctx.uid).chars;
    await card(ctx, 'Conteo', RARE.map((r) => [r, L.filter((c) => c.rarity === r).length]));
  } },
  { name: 'wbuscar', aliases: ['buscarwaifu'], desc: 'Busca una waifu en AniList (sin reclamar)', usage: '<nombre>', run: async (ctx) => {
    if (!ctx.text) throw usageErr('Escribe el nombre.');
    const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'query($s:String){ Character(search:$s){ name{full} image{large} favourites media(perPage:1){nodes{title{romaji}}} } }', variables: { s: ctx.text } }), signal: AbortSignal.timeout(8000) }).then((x) => x.json()).catch(() => null);
    const d = r?.data?.Character; if (!d) throw new CmdError('No encontré a ese personaje.', 'GACHA');
    await sendImg(ctx, d.image?.large, `✦ ${d.name.full}\n\n> ✎ Anime: *${d.media?.nodes?.[0]?.title?.romaji || '—'}*\n> ✎ Favoritos: *${(d.favourites || 0).toLocaleString('es')}*`, { quoted: ctx.m });
  } },
  { name: 'rwduo', aliases: ['doble'], desc: 'Dos tiradas seguidas por 150 coins', run: async (ctx) => {
    const u = user(ctx.uid, ctx.pushName); if (u.cash < 150) throw new CmdError('Cuesta 150 coins.', 'DUO');
    u.cash -= 150; saveEco(); const got = [];
    for (let k = 0; k < 2; k++) { const c = await randomWaifu(); got.push(c); G(ctx.uid).chars.push({ id: c.id, name: c.name, img: c.img, rarity: c.rarity, value: c.value, anime: c.anime, fav: c.fav }); db.gacha.data.claimed[c.id] = ctx.uid; }
    db.gacha.save(); await ctx.send({ text: `✦ DOBLE\n\n${got.map((c) => `> ✎ ${clip(c.name, 28)} · ${c.rarity}`).join('\n')}` }, { quoted: ctx.m });
  } },
  { name: 'waifuazar', aliases: ['azarw'], desc: 'Una waifu aleatoria de tu colección', run: async (ctx) => {
    const L = G(ctx.uid).chars; if (!L.length) throw new CmdError('Aún no tienes waifus.', 'GACHA');
    const c = L[rnd(0, L.length - 1)];
    await sendImg(ctx, c.img, `✦ AL AZAR · tu colección\n\n❀ *${c.name}*\n> ✎ Rareza: *${c.rarity}*\n> ✎ Valor: *${coins(c.value)}*`, { quoted: ctx.m });
  } },
];
export default defs.map((d) => ({ cat: 'gacha', usage: '', aliases: [], ...d }));
