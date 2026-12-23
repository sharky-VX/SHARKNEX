import { getJson, sleep } from './http.js';

// Reserva de personajes precargados para que .roll responda al instante
const pool = [];
let filling = false;
const TARGET = 12;

export const rarityOf = (fav) => (fav >= 10000 ? 'Legendario' : fav >= 1500 ? 'Épico' : fav >= 200 ? 'Raro' : 'Común');
export const valueOf = (r) => ({ Común: 150, Raro: 800, Épico: 4000, Legendario: 15000 }[r]);

async function fetchOne() {
  const j = await getJson('https://api.jikan.moe/v4/random/characters', { timeout: 12000 });
  const d = j?.data;
  const img = d?.images?.jpg?.image_url || d?.images?.webp?.image_url;
  if (!d?.mal_id || !img || /questionmark/i.test(img)) return null;
  const rarity = rarityOf(d.favorites || 0);
  return { id: String(d.mal_id), name: d.name, img, url: d.url, fav: d.favorites || 0, rarity, value: Math.round(valueOf(rarity) * (0.9 + Math.random() * 0.3)) };
}

export async function fill() {
  if (filling) return;
  filling = true;
  try {
    let fails = 0;
    while (pool.length < TARGET && fails < 4) {
      try { const c = await fetchOne(); if (c && !pool.some((p) => p.id === c.id)) pool.push(c); } catch { fails++; }
      await sleep(450);
    }
  } finally { filling = false; }
}

// Respaldo: si la fuente de personajes falla, se manda una waifu con imagen de waifu.pics
export async function fallbackChar() {
  // imagen: waifu.pics o nekos.best; si ambas fallan, la waifu sale sin imagen (en texto)
  const j = await getJson('https://api.waifu.pics/sfw/waifu', { timeout: 6000 }).catch(() => null);
  const n = await getJson('https://nekos.best/api/v2/neko', { timeout: 6000 }).catch(() => null);
  const img = j?.url || n?.results?.[0]?.url || null;
  const id = `w${Date.now().toString(36)}${Math.floor(Math.random() * 999)}`;
  const names = ['Aiko', 'Yuki', 'Hana', 'Sora', 'Rin', 'Mio', 'Kaede', 'Luna', 'Nagi', 'Ren', 'Momo', 'Akane'];
  const nm = `${names[Math.floor(Math.random() * names.length)]} #${id.slice(-4).toUpperCase()}`;
  return { id, name: nm, img, url: '', fav: 0, rarity: 'Común', value: 150 };
}

export async function take(excludeIds = new Set()) {
  const ok = (c) => c && !excludeIds.has(c.id);
  const i0 = pool.findIndex((c) => ok(c));
  if (i0 >= 0) { const [c] = pool.splice(i0, 1); fill(); return c; }
  // pool vacío: intenta una directa con límite de espera y, si falla, la waifu de respaldo
  const direct = await Promise.race([fetchOne().catch(() => null), new Promise((r) => setTimeout(() => r(null), 6000))]);
  fill();
  if (ok(direct)) return direct;
  return fallbackChar();
}

export async function takeOld(excludeIds = new Set()) {
  let i = pool.findIndex((c) => !excludeIds.has(c.id));
  if (i < 0) {
    const fb = await fallbackChar(); if (fb) return fb;
    for (let t = 0; t < 3 && i < 0; t++) { // pool vacío: pide uno directo
      try { const c = await fetchOne(); if (c && !excludeIds.has(c.id)) { fill(); return c; } } catch { await sleep(500); }
    }
    fill();
    return null;
  }
  const [c] = pool.splice(i, 1);
  fill();
  return c;
}
