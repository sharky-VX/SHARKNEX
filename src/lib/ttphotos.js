import { getText } from './http.js';

// Imágenes de una publicación de TikTok (fotos o banners animados) y su audio
export async function ttPhotos(u) {
  const html = await getText(u, { timeout: 15000 }).catch(() => '');
  const images = [];
  for (const m of html.matchAll(/"imageURL":\{"urlList":\["(https:[^"]+)"/g)) {
    const x = m[1].replace(/\\u002F/g, '/'); if (!images.includes(x)) images.push(x);
  }
  const music = html.match(/"playUrl":"(https:[^"]+)"/)?.[1]?.replace(/\\u002F/g, '/') || null;
  return { images: images.slice(0, 10), music };
}
