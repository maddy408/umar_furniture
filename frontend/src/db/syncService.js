import api from '../config/api';
import {
  getPendingOutboxItems,
  getAllOutboxItems,
  markOutboxApplied,
  markOutboxFailed,
  cacheProducts,
  cacheCustomers,
  cacheList,
  cacheSettings,
  deleteCachedItem,
  putCachedItem,
  getLastSyncTime,
  setLastSyncTime,
  countPendingOutbox,
} from './db';

// Which cache store each outbox record's reconciled server copy belongs in,
// so a client-side temporary id (Date.now(), etc.) gets replaced by the
// server's real id as soon as the create actually syncs — never leave a
// record addressable only by an id the server has never heard of.
const RECONCILE_STORE_BY_TYPE = {
  customer: 'customers',
  supplier: 'suppliers',
  product: 'products',
  purchase: 'purchases',
  invoice: 'invoices',
  expense: 'expenses',
  income: 'income',
  order: 'orders',
  van_order: 'van_orders',
  day_return: 'day_returns',
};

async function reconcileLocalId(item, serverData) {
  const storeName = RECONCILE_STORE_BY_TYPE[item.type];
  if (!storeName || !serverData || typeof serverData !== 'object' || serverData.id == null) return;
  const localId = item.payload?.id;
  if (localId != null && localId !== serverData.id) {
    await deleteCachedItem(storeName, localId);
  }
  await putCachedItem(storeName, serverData);
}

const listeners = new Set();
let state = {
  online: navigator.onLine,
  syncing: false,
  lastSyncAt: null,
  pendingCount: 0,
  failedCount: 0,
  lastError: null,
};

function notify() {
  listeners.forEach((fn) => fn({ ...state }));
}

export function subscribeSyncStatus(fn) {
  listeners.add(fn);
  fn({ ...state });
  return () => listeners.delete(fn);
}

async function refreshPendingCount() {
  state.pendingCount = await countPendingOutbox();
  const all = await getAllOutboxItems();
  state.failedCount = all.filter((i) => i.status === 'failed').length;
  notify();
}

/** Pushes every queued offline write to the server in one batch call. */
async function pushOutbox() {
  const items = await getPendingOutboxItems();
  if (items.length === 0) return;

  const operations = items.map((i) => ({ client_id: i.client_id, type: i.type, payload: i.payload }));

  try {
    const { data } = await api.post('/sync/push', { operations });
    for (const result of data.results) {
      if (result.status === 'applied') {
        const original = items.find((i) => i.client_id === result.client_id);
        if (original) await reconcileLocalId(original, result.data);
        await markOutboxApplied(result.client_id);
      } else {
        await markOutboxFailed(result.client_id, result.error || 'Sync failed');
      }
    }
  } catch (err) {
    // Network/server failure — leave items queued, they retry next cycle.
    for (const item of items) {
      await markOutboxFailed(item.client_id, err.message || 'Network error');
    }
    throw err;
  }
}

/** Pulls product/customer/supplier/master-data/settings deltas since the last successful sync. */
async function pullDeltas() {
  const since = (await getLastSyncTime()) || '1970-01-01T00:00:00Z';
  const { data } = await api.get('/sync/pull', { params: { since } });
  if (data.products?.length) await cacheProducts(data.products);
  if (data.customers?.length) await cacheCustomers(data.customers);
  if (data.suppliers?.length) await cacheList('suppliers', data.suppliers);
  if (data.categories?.length) await cacheList('categories', data.categories);
  if (data.brands?.length) await cacheList('brands', data.brands);
  if (data.units?.length) await cacheList('units', data.units);
  if (data.tax_rates?.length) await cacheList('tax_rates', data.tax_rates);
  if (data.payment_methods?.length) await cacheList('payment_methods', data.payment_methods);
  if (data.vehicles?.length) await cacheList('vehicles', data.vehicles);
  if (data.bank_accounts?.length) await cacheList('bank_accounts', data.bank_accounts);
  if (data.settings) await cacheSettings(data.settings);
  await setLastSyncTime(data.server_time);
  state.lastSyncAt = data.server_time;
}

export async function syncNow({ silent = false } = {}) {
  if (!navigator.onLine) {
    state.lastError = 'Offline — cannot sync right now';
    notify();
    return { ok: false, reason: 'offline' };
  }
  if (state.syncing) return { ok: false, reason: 'already-syncing' };

  state.syncing = true;
  state.lastError = null;
  notify();

  try {
    await pushOutbox();
    await pullDeltas();
    await refreshPendingCount();
    state.syncing = false;
    notify();
    return { ok: true };
  } catch (err) {
    state.syncing = false;
    state.lastError = err.message || 'Sync failed';
    await refreshPendingCount();
    notify();
    if (!silent) throw err;
    return { ok: false, reason: state.lastError };
  }
}

let autoSyncTimer = null;

export function initSyncEngine() {
  window.addEventListener('online', () => {
    state.online = true;
    notify();
    syncNow({ silent: true });
  });
  window.addEventListener('offline', () => {
    state.online = false;
    notify();
  });

  refreshPendingCount();
  getLastSyncTime().then((t) => {
    state.lastSyncAt = t;
    notify();
  });

  if (navigator.onLine) {
    syncNow({ silent: true });
  }

  // Fallback periodic sync every 60s in case the online event is missed.
  if (!autoSyncTimer) {
    autoSyncTimer = setInterval(() => {
      if (navigator.onLine) syncNow({ silent: true });
    }, 60000);
  }
}

export { refreshPendingCount };
