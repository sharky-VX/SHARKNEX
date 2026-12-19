// Estado compartido de ejecución (evita imports circulares)
export const runtime = new Map(); // botId -> rt
export const startedAt = Date.now();

export function stats() {
  let online = 0; let total = 0;
  for (const rt of runtime.values()) { total++; if (rt.status === 'online') online++; }
  return { online, total };
}
