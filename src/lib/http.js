const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';

export async function http(url, { method = 'GET', headers = {}, body, timeout = 20000, as = 'text' } = {}) {
  const res = await fetch(url, {
    method,
    headers: { 'user-agent': UA, ...headers },
    body,
    redirect: 'follow',
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    try { err.body = await res.text(); } catch { /* */ }
    throw err;
  }
  if (as === 'json') return res.json();
  if (as === 'buffer') return Buffer.from(await res.arrayBuffer());
  return res.text();
}

export const getJson = (url, o = {}) => http(url, { ...o, as: 'json', headers: { accept: 'application/json', ...(o.headers || {}) } });
export const getBuf = (url, o = {}) => http(url, { ...o, as: 'buffer' });
export const getText = (url, o = {}) => http(url, { ...o, as: 'text' });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
