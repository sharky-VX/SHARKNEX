import { getText } from './http.js';

// Elige la versión animada (WebP con movimiento) si TikTok la ofrece; si no, la primera
export function pickImage(list) {
  const urls = list.map((u) => u.replace(/\\u002F/g, '/'));
  return urls.find((u) => /\.webp|webp/i.test(u) && !/\.jpe?g/i.test(u)) || urls[0];
}


// Imágenes de una publicación de TikTok (fotos o banners animados) y su audio
export async function ttPhotos(u) {
  const html = await getText(u, { timeout: 15000 }).catch(() => '');
  // Solo es publicación de fotos si TikTok la marca como tal; si es video, las imágenes son portadas
  const isPhotos = /"imagePost"/.test(html);
  const images = [];
  for (const m of (isPhotos ? html.matchAll(/"imageURL":\{"urlList":\[([^\]]+)\]/g) : [])) {
    const list = [...m[1].matchAll(/"(https:[^"]+)"/g)].map((x) => x[1]);
    const x = list.length ? pickImage(list) : null;
    // misma imagen con otro enlace (tamaño o formato) = duplicado: se cuenta una sola vez
    const id = (u) => u.split('~')[0].split('?')[0];
    if (x && !images.some((i) => id(i) === id(x))) images.push(x);
  }
  const music = html.match(/"playUrl":"(https:[^"]+)"/)?.[1]?.replace(/\\u002F/g, '/') || null;
  return { images: images.slice(0, 10), music };
}
