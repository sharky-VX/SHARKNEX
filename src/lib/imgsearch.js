import { getBuf, getText, getJson } from './http.js';

const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';
const H = { 'user-agent': UA };

async function pinterestApi(q, n) {
  const data = { options: { isPrefetch: false, query: q, scope: 'pins', no_fetch_context_on_resource: false }, context: {} };
  const url = `https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=${encodeURIComponent(`/search/pins/?q=${q}`)}&data=${encodeURIComponent(JSON.stringify(data))}&_=${Date.now()}`;
  const j = await getJson(url, { timeout: 12000, headers: { ...H, 'x-requested-with': 'XMLHttpRequest', 'x-pinterest-pws-handler': 'www/search/[scope].js' } });
  return (j?.resource_response?.data?.results || [])
    .map((p) => ({ img: p?.images?.orig?.url || p?.images?.['736x']?.url || p?.images?.['474x']?.url, title: (p.grid_title || p.title || '').trim(), id: p.id }))
    .filter((p) => p.img).slice(0, n * 3);
}

async function bing(q, n) {
  const html = await getText(`https://www.bing.com/images/async?q=${encodeURIComponent(q)}&first=0&count=40&mmasync=1&adlt=off`, { timeout: 12000, headers: { ...H, 'accept-language': 'es-ES,es;q=0.9' } });
  const out = [];
  for (const m of html.matchAll(/murl&quot;:&quot;(.*?)&quot;/g)) { out.push({ img: m[1].replace(/&amp;/g, '&'), title: '' }); if (out.length >= n * 3) break; }
  return out;
}

async function publicApis(q, n) {
  const eps = [
    `https://delirius-apiofc.vercel.app/search/pinterest?q=${encodeURIComponent(q)}`,
    `https://api.siputzx.my.id/api/s/pinterest?query=${encodeURIComponent(q)}`,
  ];
  for (const u of eps) {
    try {
      const d = await getJson(u, { timeout: 10000 });
      const list = d?.data || d?.result || d?.results || [];
      const out = list.map((i) => ({ img: i?.image || i?.img || i?.url || i?.media?.url || (typeof i === 'string' ? i : null), title: i?.title || '' })).filter((i) => /^https?:/i.test(i.img || ''));
      if (out.length) return out.slice(0, n * 3);
    } catch { /* siguiente */ }
  }
  return [];
}

const isImg = (b) => b && b.length > 4000 && ((b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50) || b.subarray(0, 4).toString() === 'RIFF');

// Busca en paralelo (Pinterest + Bing + APIs) y descarga hasta n imágenes en paralelo
export async function imageSearch(q, n = 16) {
  const parts = await Promise.all([pinterestApi(q, n).catch(() => []), bing(q, n).catch(() => []), publicApis(q, n).catch(() => [])]);
  const seen = new Set();
  const cands = [];
  for (const arr of parts) for (const c of arr) if (c.img && !seen.has(c.img)) { seen.add(c.img); cands.push(c); }
  if (!cands.length) throw new Error('No encontré imágenes.');
  // se descargan por lotes en paralelo hasta juntar las n imágenes (muchas enlaces fallan)
  const got = [];
  const tryOne = async (c) => { try { const b = await getBuf(c.img, { timeout: 10000, headers: { ...H, referer: 'https://www.pinterest.com/' } }); return isImg(b) ? { ...c, buf: b } : null; } catch { return null; } };
  for (let i = 0; i < cands.length && got.length < n; i += 8) {
    const lote = await Promise.all(cands.slice(i, i + 8).map(tryOne));
    for (const r of lote) if (r && got.length < n) got.push(r);
  }
  if (!got.length) throw new Error('Encontré enlaces pero no pude descargar las imágenes.');
  return got;
}
