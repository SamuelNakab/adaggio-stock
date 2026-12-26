// Lo que la tablet guarda en su memoria: catálogo, último pedido y la cola sin conexión.
import { api, isOffline } from './api.js';

const K = {
  catalog: 'adaggio.catalog',
  orders: 'adaggio.queue.orders',
  loads: 'adaggio.queue.loads',
  last: 'adaggio.lastOrder',
  rejected: 'adaggio.rejected',
};

const read = (k, fallback) => {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
};
const write = (k, v) => (v === null || v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)));

export const loadCatalog = () => read(K.catalog, null);
export const saveCatalog = (c) => write(K.catalog, c);
export const loadLast = () => read(K.last, null);
export const saveLast = (o) => write(K.last, o);
export const orderQueue = () => read(K.orders, []);
export const loadQueue = () => read(K.loads, []);
export const pendingCount = () => orderQueue().length + loadQueue().length;
export const rejectedList = () => read(K.rejected, []);

export function enqueueOrder(order) {
  write(K.orders, [...orderQueue(), order]);
}
export function enqueueLoad(load) {
  write(K.loads, [...loadQueue(), load]);
}
/** Saca un pedido que todavía no llegó al servidor (para anularlo sin conexión). */
export function dropQueuedOrder(id) {
  const q = orderQueue();
  const next = q.filter((o) => o.id !== id);
  write(K.orders, next);
  return next.length !== q.length;
}
const reject = (item, error) => write(K.rejected, [{ ...item, error, at: new Date().toISOString() }, ...rejectedList()].slice(0, 50));

/** Manda todo lo pendiente. Devuelve true si hubo conexión. */
export async function flushQueues() {
  const orders = orderQueue();
  if (orders.length) {
    const payload = orders.map(({ id, size, flavors, occurred_at }) => ({ id, size, flavors, occurred_at }));
    const { results } = await api('/orders/batch', { method: 'POST', body: { orders: payload }, timeout: 15000 });
    const done = new Set();
    for (const r of results) {
      if (r.ok) done.add(r.id);
      else {
        // Error que no se arregla reintentando (sabor dado de baja, etc.): se aparta para revisar.
        const item = orders.find((o) => o.id === r.id);
        if (item) reject(item, r.error);
        done.add(r.id);
      }
    }
    write(K.orders, orderQueue().filter((o) => !done.has(o.id)));
  }
  for (const load of loadQueue()) {
    try {
      await api('/stock-loads', { method: 'POST', body: { id: load.id, flavor_id: load.flavor_id, kg: load.kg } });
    } catch (err) {
      if (isOffline(err)) throw err;
      reject(load, err.code);
    }
    write(K.loads, loadQueue().filter((l) => l.id !== load.id));
  }
}

export function clearAll() {
  Object.values(K).forEach((k) => localStorage.removeItem(k));
}
