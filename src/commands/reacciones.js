import { getJson, getBuf } from '../lib/http.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { num } from '../lib/msg.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];

const FACES = [
  '(˘ʃƪ˘)', '(⁄ ⁄>⁄ ▽ ⁄<⁄ ⁄)', '(≧◡≦)', '(´∀｀)♡', '(◕‿◕)♡',
  '(づ｡◕‿‿◕｡)づ', '(っ˘ω˘ς)', '(＾ω＾)', '(≧∇≦)ﾉ', '(๑˃̵ᴗ˂̵)و',
  '(｡♥‿♥｡)', '(✿◠‿◠)', '(⁄ ⁄•⁄ω⁄•⁄ ⁄)', '(⁄˘⁄ ⁄ ω⁄ ⁄˘⁄)♡', '(灬º‿º灬)♡',
  '(つ≧▽≦)つ', '(っ.❛ ᴗ ❛.)っ', '(˶˃ ᵕ ˂˶) .ᐟ.ᐟ', '(´꒳`)♡', '(๑>ᴗ<๑)',
  '♡(˃͈ દ ˂͈ ༶ )', '(ﾉ´ з `)ノ', '( ˶ˆᗜˆ˵ )', '(๑•́ ₃ •̀๑)', '(≧ω≦)',
];

// APIs de gifs (varias por si una falla)
async function gifUrl(keys) {
  const list = Array.isArray(keys) ? keys : [keys];
  for (const k of list) {
    // PurrBot NSFW / SFW
    for (const base of [
      `https://purrbot.site/api/img/nsfw/${k}/gif`,
      `https://purrbot.site/api/img/sfw/${k}/gif`,
    ]) {
      try {
        const j = await getJson(base, { timeout: 12000 });
        if (j?.link) return j.link;
      } catch { /* next */ }
    }
    // waifu.pics
    for (const base of [
      `https://api.waifu.pics/nsfw/${k}`,
      `https://api.waifu.pics/sfw/${k}`,
    ]) {
      try {
        const j = await getJson(base, { timeout: 12000 });
        if (j?.url) return j.url;
      } catch { /* next */ }
    }
    // nekos.best
    try {
      const j = await getJson(`https://nekos.best/api/v2/${k}`, { timeout: 12000 });
      const u = j?.results?.[0]?.url;
      if (u) return u;
    } catch { /* next */ }
  }
  return null;
}

function mentionOf(jid) {
  return `@${num(jid)}`;
}

async function react(ctx, {
  name,
  gifs,
  lines, // (a, b) => string[]  a=autor, b=objetivo
  needTarget = false,
}) {
  let target = ctx.target();
  if (needTarget && !target) {
    throw usageErr(`Menciona o responde a alguien.\n> Ejemplo: .${name} @usuario`);
  }
  if (!target) target = ctx.sender;

  const a = mentionOf(ctx.sender);
  const b = mentionOf(target);
  const self = num(target) === num(ctx.sender);

  const pool = lines(a, b, self);
  const text = `${pick(pool)}\n${pick(FACES)}`;
  const mentions = [...new Set([ctx.sender, target].filter(Boolean))];

  const url = await gifUrl(gifs);
  if (!url) throw new CmdError('No pude traer el gif ahora. Intenta de nuevo.', name.toUpperCase());

  try {
    const buf = await getBuf(url, { timeout: 25000 });
    const isGif = /\.gif(\?|$)/i.test(url) || /gif/i.test(url);
    if (isGif) {
      await ctx.send({
        video: buf,
        gifPlayback: true,
        caption: text,
        mentions,
        mimetype: 'video/mp4',
      }, { quoted: ctx.m });
    } else {
      await ctx.send({
        image: buf,
        caption: text,
        mentions,
      }, { quoted: ctx.m });
    }
  } catch {
    // fallback por url directa
    await ctx.send({
      video: { url },
      gifPlayback: true,
      caption: text,
      mentions,
    }, { quoted: ctx.m }).catch(async () => {
      await ctx.send({ image: { url }, caption: text, mentions }, { quoted: ctx.m });
    });
  }
}

const cmd = (name, opts) => ({
  name,
  aliases: opts.aliases || [],
  cat: 'nsfw',
  usage: opts.needTarget === false ? '' : '@usuario',
  desc: opts.desc || `Reaccion ${name}`,
  run: (ctx) => react(ctx, { name, ...opts }),
});

export default [
  cmd('fuck', {
    aliases: ['coger', 'follar'],
    gifs: ['fuck', 'anal'],
    desc: 'Gif hentai: se lo coje',
    lines: (a, b, self) => self ? [
      `${a} se está follando a sí mism@ con ganas`,
      `${a} no necesita a nadie más esta noche`,
      `${a} se da placer sin vergüenza`,
    ] : [
      `${a} se está follando a ${b}`,
      `${a} no deja respirar a ${b}`,
      `${a} se empina a ${b} sin piedad`,
      `${b} está siendo follad@ por ${a}`,
      `${a} mete todo dentro de ${b}`,
      `${a} usa a ${b} como quiere`,
    ],
  }),
  cmd('anal', {
    aliases: ['poratras'],
    gifs: ['anal', 'fuck'],
    desc: 'Gif hentai: por atrás',
    lines: (a, b, self) => self ? [
      `${a} se lo hace por atrás a solas`,
    ] : [
      `${a} se lo está metiendo por atrás a ${b}`,
      `${a} no perdona el trasero de ${b}`,
      `${b} recibe todo de ${a} por detrás`,
      `${a} abre a ${b} sin aviso`,
    ],
  }),
  cmd('blowjob', {
    aliases: ['bj', 'mamada', 'chupar'],
    gifs: ['blowjob'],
    desc: 'Gif hentai: mamada',
    lines: (a, b, self) => self ? [
      `${a} se la mamá solit@`,
    ] : [
      `${a} le está haciendo una mamada a ${b}`,
      `${a} no saca la boca de ${b}`,
      `${b} se corre en la boca de ${a}`,
      `${a} chupa a ${b} con ganas`,
      `${a} deja a ${b} temblando`,
    ],
  }),
  cmd('pussylick', {
    aliases: ['oral', 'lamer'],
    gifs: ['pussylick', 'yuri'],
    desc: 'Gif hentai: oral',
    lines: (a, b, self) => self ? [
      `${a} se lame con ganas`,
    ] : [
      `${a} le está lamiendo a ${b}`,
      `${a} no levanta la cara de ${b}`,
      `${b} se retuerce por la lengua de ${a}`,
      `${a} disfruta el sabor de ${b}`,
    ],
  }),
  cmd('cum', {
    aliases: ['leche', 'corrida'],
    gifs: ['cum', 'blowjob', 'fuck'],
    desc: 'Gif hentai: corrida',
    lines: (a, b, self) => self ? [
      `${a} se corre a solas`,
    ] : [
      `${a} se corre sobre ${b}`,
      `${a} llena a ${b} por completo`,
      `${b} queda marcado por ${a}`,
      `${a} no puede aguantar más con ${b}`,
    ],
  }),
  cmd('spank', {
    aliases: ['nalgada', 'azotar'],
    gifs: ['spank', 'slap'],
    desc: 'Gif: nalgada',
    lines: (a, b, self) => self ? [
      `${a} se da una nalgada`,
    ] : [
      `${a} le está dando nalgadas a ${b}`,
      `${a} deja rojo el trasero de ${b}`,
      `${b} recibe nalgadas de ${a}`,
      `${a} no para de azotar a ${b}`,
    ],
  }),
  cmd('kiss', {
    aliases: ['besar', 'kissu'],
    gifs: ['kiss'],
    desc: 'Gif anime: beso',
    lines: (a, b, self) => self ? [
      `${a} se manda un beso al espejo`,
    ] : [
      `${a} está besando a ${b}`,
      `${a} roba un beso a ${b}`,
      `${a} y ${b} se besan sin prisa`,
      `${a} no suelta los labios de ${b}`,
    ],
  }),
  cmd('hug', {
    aliases: ['abrazar', 'abrazo'],
    gifs: ['hug', 'cuddle'],
    desc: 'Gif anime: abrazo',
    lines: (a, b, self) => self ? [
      `${a} se abraza a sí mism@`,
    ] : [
      `${a} está abrazando a ${b}`,
      `${a} aprieta fuerte a ${b}`,
      `${a} no quiere soltar a ${b}`,
      `${b} queda envuelt@ en los brazos de ${a}`,
    ],
  }),
  cmd('cuddle', {
    aliases: ['acurrucar', 'mimos'],
    gifs: ['cuddle', 'hug'],
    desc: 'Gif anime: mimos',
    lines: (a, b, self) => self ? [
      `${a} se da mimos solit@`,
    ] : [
      `${a} se acurruca con ${b}`,
      `${a} da mimos a ${b}`,
      `${a} y ${b} no se separan`,
      `${b} se derrite con los mimos de ${a}`,
    ],
  }),
  cmd('pat', {
    aliases: ['acariciar', 'patpat'],
    gifs: ['pat'],
    desc: 'Gif anime: caricia en la cabeza',
    lines: (a, b, self) => self ? [
      `${a} se acaricia la cabeza`,
    ] : [
      `${a} le está haciendo pat-pat a ${b}`,
      `${a} acaricia la cabeza de ${b}`,
      `${b} se pone mans@ con ${a}`,
      `${a} no para de consentir a ${b}`,
    ],
  }),
  cmd('slap', {
    aliases: ['bofetada', 'cachetada'],
    gifs: ['slap'],
    desc: 'Gif anime: bofetada',
    lines: (a, b, self) => self ? [
      `${a} se da una cachetada`,
    ] : [
      `${a} le dio una bofetada a ${b}`,
      `${a} cachetea a ${b} sin piedad`,
      `${b} recibe un buen golpe de ${a}`,
      `${a} no se aguantó y abofeteó a ${b}`,
    ],
  }),
  cmd('bite', {
    aliases: ['morder', 'mordida'],
    gifs: ['bite'],
    desc: 'Gif anime: mordida',
    lines: (a, b, self) => self ? [
      `${a} se muerde el labio`,
    ] : [
      `${a} está mordiendo a ${b}`,
      `${a} clava los dientes en ${b}`,
      `${b} siente la mordida de ${a}`,
      `${a} no suelta a ${b}`,
    ],
  }),
  cmd('lick', {
    aliases: ['lengua'],
    gifs: ['lick'],
    desc: 'Gif anime: lamida',
    lines: (a, b, self) => self ? [
      `${a} saca la lengua`,
    ] : [
      `${a} está lamiendo a ${b}`,
      `${a} pasa la lengua por ${b}`,
      `${b} se estremece por ${a}`,
      `${a} no deja seco a ${b}`,
    ],
  }),
  cmd('suck', {
    aliases: ['chupete'],
    gifs: ['blowjob', 'suck'],
    desc: 'Gif hentai: chupa',
    lines: (a, b, self) => self ? [
      `${a} se chupa los dedos`,
    ] : [
      `${a} está chupando a ${b}`,
      `${a} no saca la boca de ${b}`,
      `${b} gime por ${a}`,
      `${a} chupa hasta el fondo a ${b}`,
    ],
  }),
  cmd('sex', {
    aliases: ['sexo', 'coger2'],
    gifs: ['fuck', 'sex'],
    desc: 'Gif hentai: sexo',
    lines: (a, b, self) => self ? [
      `${a} se da placer a solas`,
    ] : [
      `${a} está teniendo sexo con ${b}`,
      `${a} y ${b} no paran`,
      `${a} monta a ${b} sin descanso`,
      `${b} queda hech@ un desastre por ${a}`,
    ],
  }),
  cmd('ride', {
    aliases: ['montar', 'cabalgando'],
    gifs: ['fuck', 'ride'],
    desc: 'Gif hentai: montando',
    lines: (a, b, self) => self ? [
      `${a} se monta solit@`,
    ] : [
      `${a} se está montando a ${b}`,
      `${a} cabalga a ${b} sin parar`,
      `${b} aguanta mientras ${a} sube y baja`,
      `${a} no le da respiro a ${b}`,
    ],
  }),
  cmd('boobs', {
    aliases: ['tetas', 'pechos'],
    gifs: ['boobs', 'waifu'],
    desc: 'Gif hentai: pechos',
    lines: (a, b, self) => self ? [
      `${a} se toca el pecho`,
    ] : [
      `${a} no quita las manos del pecho de ${b}`,
      `${a} aprieta a ${b}`,
      `${b} se sonroja por ${a}`,
      `${a} disfruta el cuerpo de ${b}`,
    ],
  }),
  cmd('ahegao', {
    aliases: ['caracara'],
    gifs: ['ahegao', 'neko', 'waifu'],
    desc: 'Gif hentai: ahegao',
    lines: (a, b, self) => self ? [
      `${a} pone cara de ahegao`,
    ] : [
      `${a} deja a ${b} con cara de ahegao`,
      `${b} no puede ni hablar por ${a}`,
      `${a} saca esa cara de ${b}`,
      `${b} termina temblando por ${a}`,
    ],
  }),
  cmd('trap', {
    aliases: ['femboy'],
    gifs: ['trap', 'neko'],
    desc: 'Gif hentai: trap',
    lines: (a, b, self) => self ? [
      `${a} se mira al espejo todo cute`,
    ] : [
      `${a} no puede dejar de mirar a ${b}`,
      `${a} se acerca demasiado a ${b}`,
      `${b} pone nervios@ a ${a}`,
      `${a} cae rendid@ ante ${b}`,
    ],
  }),
  cmd('yuri', {
    aliases: ['les'],
    gifs: ['yuri', 'pussylick'],
    desc: 'Gif hentai: yuri',
    lines: (a, b, self) => self ? [
      `${a} se da amor propio`,
    ] : [
      `${a} y ${b} se estánen entre ellas`,
      `${a} no suelta a ${b}`,
      `${b} se derrite con ${a}`,
      `${a} besa a ${b} sin prisa`,
    ],
  }),
  cmd('yaoi', {
    aliases: ['boyslove'],
    gifs: ['fuck', 'kiss'],
    desc: 'Gif hentai: yaoi',
    lines: (a, b, self) => self ? [
      `${a} se mima solo`,
    ] : [
      `${a} empuja a ${b} contra la pared`,
      `${a} no suelta a ${b}`,
      `${b} se deja llevar por ${a}`,
      `${a} y ${b} se enredan sin control`,
    ],
  }),
  cmd('spank2', {
    aliases: ['nalgada2'],
    gifs: ['spank'],
    desc: 'Gif: otra nalgada',
    lines: (a, b, self) => self ? [
      `${a} se azota la cola`,
    ] : [
      `${a} le pega una nalgada sonora a ${b}`,
      `${a} deja temblando a ${b}`,
      `${b} pide más nalgadas a ${a}`,
    ],
  }),
  cmd('creampie', {
    aliases: ['relleno'],
    gifs: ['cum', 'fuck'],
    desc: 'Gif hentai: creampie',
    lines: (a, b, self) => self ? [
      `${a} se llena a solas`,
    ] : [
      `${a} se corre dentro de ${b}`,
      `${a} deja a ${b} replet@`,
      `${b} no puede retener lo de ${a}`,
      `${a} no se saca de ${b}`,
    ],
  }),
  cmd('finger', {
    aliases: ['dedos'],
    gifs: ['pussylick', 'fuck'],
    desc: 'Gif hentai: dedos',
    lines: (a, b, self) => self ? [
      `${a} se mete los dedos`,
    ] : [
      `${a} mete los dedos en ${b}`,
      `${a} no para de tocar a ${b}`,
      `${b} se dobla por los dedos de ${a}`,
      `${a} encuentra el punto de ${b}`,
    ],
  }),
  cmd('tease', {
    aliases: ['provocar', 'tentar'],
    gifs: ['tease', 'dance', 'neko'],
    desc: 'Gif: provocación',
    lines: (a, b, self) => self ? [
      `${a} se provoca al espejo`,
    ] : [
      `${a} está provocando a ${b}`,
      `${a} no deja en paz a ${b}`,
      `${b} se pone roj@ por ${a}`,
      `${a} juega con la paciencia de ${b}`,
    ],
  }),
  cmd('moan', {
    aliases: ['gemir', 'gime'],
    gifs: ['fuck', 'blowjob'],
    desc: 'Gif hentai: gemidos',
    lines: (a, b, self) => self ? [
      `${a} no puede dejar de gemir`,
    ] : [
      `${a} hace gemir a ${b}`,
      `${b} no calla por culpa de ${a}`,
      `${a} saca sonidos de ${b}`,
      `${b} se escucha tod@ por ${a}`,
    ],
  }),
  cmd('dominant', {
    aliases: ['dom', 'dominante'],
    gifs: ['fuck', 'spank'],
    desc: 'Gif hentai: dominante',
    lines: (a, b, self) => self ? [
      `${a} se manda sol@`,
    ] : [
      `${a} domina por completo a ${b}`,
      `${a} pone a ${b} en su lugar`,
      `${b} obedece a ${a}`,
      `${a} no pide permiso con ${b}`,
    ],
  }),
  cmd('submissive', {
    aliases: ['sub', 'sumiso'],
    gifs: ['spank', 'fuck'],
    desc: 'Gif hentai: sumiso',
    lines: (a, b, self) => self ? [
      `${a} se entrega a solas`,
    ] : [
      `${a} se entrega a ${b}`,
      `${a} deja que ${b} haga lo que quiera`,
      `${b} toma el control de ${a}`,
      `${a} no se resiste a ${b}`,
    ],
  }),
  cmd('nekogif', {
    aliases: ['michi', 'catgirl'],
    gifs: ['neko', 'pat'],
    desc: 'Gif anime: neko',
    lines: (a, b, self) => self ? [
      `${a} saca las orejitas de neko`,
    ] : [
      `${a} se frota como neko contra ${b}`,
      `${a} maulla por ${b}`,
      `${b} no resiste a la neko ${a}`,
      `${a} pide mimos a ${b}`,
    ],
  }),
  cmd('miwaifu', {
    aliases: ['esposa'],
    gifs: ['waifu', 'hug', 'kiss'],
    desc: 'Gif anime: waifu',
    lines: (a, b, self) => self ? [
      `${a} se declara su propia waifu`,
    ] : [
      `${a} reclama a ${b} como su waifu`,
      `${a} no suelta a su waifu ${b}`,
      `${b} es la waifu de ${a}`,
      `${a} cuida a ${b} como su waifu`,
    ],
  }),
];
