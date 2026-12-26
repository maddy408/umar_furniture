import { openDB } from 'idb';

const DB_NAME = 'universal_pos_offline';
const DB_VERSION = 5;

// Every business entity list that a screen needs to keep working offline.
// Each gets its own keyPath:'id' object store via the generic helpers below —
// no more hand-writing a cache{Entity}/getCached{Entity} pair per module.
const GENERIC_STORES = [
  'suppliers', 'purchases', 'invoices', 'expenses', 'income',
  'customer_payments', 'supplier_payments', 'orders', 'van_orders',
  'day_returns', 'vehicles', 'brands', 'units', 'tax_rates', 'payment_methods',
  'bank_accounts', 'audit_log',
];

let dbPromise = null;

export function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const products = db.createObjectStore('products', { keyPath: 'id' });
          products.createIndex('barcode', 'barcode');
          products.createIndex('business_type', 'business_type');

          db.createObjectStore('customers', { keyPath: 'id' });

          // Offline write queue. client_id is the browser-generated uuid used
          // for idempotency on the server, so a retried push never double-applies.
          const outbox = db.createObjectStore('outbox', { keyPath: 'client_id' });
          outbox.createIndex('status', 'status');
          outbox.createIndex('created_at', 'created_at');

          db.createObjectStore('held_bills_local', { keyPath: 'uuid' });
          db.createObjectStore('meta', { keyPath: 'key' });
        }
        if (oldVersion < 2) {
          if (!db.objectStoreNames.contains('categories')) {
            db.createObjectStore('categories', { keyPath: 'id' });
          }
        }
        if (oldVersion < 3) {
          for (const name of GENERIC_STORES) {
            if (!db.objectStoreNames.contains(name)) {
              db.createObjectStore(name, { keyPath: 'id' });
            }
          }
        }
        if (oldVersion < 4) {
          for (const name of ['expense_categories', 'income_categories', 'stock_movements', 'users']) {
            if (!db.objectStoreNames.contains(name)) {
              db.createObjectStore(name, { keyPath: 'id' });
            }
          }
        }
        if (oldVersion < 5) {
          if (!db.objectStoreNames.contains('bank_accounts')) {
            db.createObjectStore('bank_accounts', { keyPath: 'id' });
          }
        }
      },
    });
  }
  return dbPromise;
}

// --- Generic per-entity cache (suppliers, purchases, invoices, expenses,
// income, payments, orders, van sales, masters, ...) ------------------------
//
// One store per entity, all keyed by server `id`. Offline-created rows don't
// have a server id yet, so they're tracked separately in the outbox and
// merged into the UI list by the page itself (see utils/offlineData.js).

export async function cacheList(storeName, rows) {
  if (!Array.isArray(rows) || rows.length === 0) return;
  const db = await getDb();
  const tx = db.transaction(storeName, 'readwrite');
  for (const row of rows) {
    if (row && row.id != null) await tx.store.put(row);
  }
  await tx.done;
}

export async function getCachedList(storeName) {
  const db = await getDb();
  return db.getAll(storeName);
}

export async function putCachedItem(storeName, row) {
  const db = await getDb();
  await db.put(storeName, row);
}

export async function deleteCachedItem(storeName, id) {
  const db = await getDb();
  await db.delete(storeName, id);
}

// --- Categories cache -------------------------------------------------

export async function cacheCategories(categories) {
  return cacheList('categories', categories);
}

export async function getCachedCategories() {
  return getCachedList('categories');
}

// --- Products cache ---------------------------------------------------

export async function cacheProducts(products) {
  const db = await getDb();
  const tx = db.transaction('products', 'readwrite');
  for (const p of products) {
    await tx.store.put(p);
  }
  await tx.done;
}

export async function getCachedProducts() {
  const db = await getDb();
  return db.getAll('products');
}

export async function searchCachedProducts(term) {
  const all = await getCachedProducts();
  const t = term.trim().toLowerCase();
  if (!t) return all;
  return all.filter(
    (p) =>
      p.name?.toLowerCase().includes(t) ||
      p.barcode?.toLowerCase() === t ||
      p.sku?.toLowerCase() === t
  );
}

export async function applyLocalStockDelta(productId, qtyDelta) {
  const db = await getDb();
  const product = await db.get('products', productId);
  if (!product) return;
  product.stock_qty = Number(product.stock_qty || 0) + qtyDelta;
  await db.put('products', product);
}

// --- Customers cache ---------------------------------------------------

export async function cacheCustomers(customers) {
  const db = await getDb();
  const tx = db.transaction('customers', 'readwrite');
  for (const c of customers) {
    await tx.store.put(c);
  }
  await tx.done;
}

export async function getCachedCustomers() {
  const db = await getDb();
  return db.getAll('customers');
}

export async function addLocalCustomer(customer) {
  const db = await getDb();
  await db.put('customers', customer);
}

/** Applies a local balance delta so collections/credit sales reflect
 * immediately offline, without waiting for a server round-trip. */
export async function applyLocalCustomerBalanceDelta(customerId, delta) {
  const db = await getDb();
  const customer = await db.get('customers', customerId);
  if (!customer) return;
  customer.balance = Number(customer.balance || 0) + delta;
  await db.put('customers', customer);
}

export async function applyLocalSupplierBalanceDelta(supplierId, delta) {
  const db = await getDb();
  const supplier = await db.get('suppliers', supplierId);
  if (!supplier) return;
  supplier.balance = Number(supplier.balance || 0) + delta;
  await db.put('suppliers', supplier);
}

// --- Settings / meta cache ---------------------------------------------

export async function cacheSettings(settings) {
  const db = await getDb();
  await db.put('meta', { key: 'settings', value: settings });
}

export async function getCachedSettings() {
  const db = await getDb();
  const row = await db.get('meta', 'settings');
  return row?.value ?? null;
}

/** Generic cached-value accessors for anything that isn't a list of
 * records — e.g. the last successful dashboard summary or a report result. */
export async function cacheMeta(key, value) {
  const db = await getDb();
  await db.put('meta', { key, value });
}

export async function getCachedMeta(key) {
  const db = await getDb();
  const row = await db.get('meta', key);
  return row?.value ?? null;
}

export async function getLastSyncTime() {
  const db = await getDb();
  const row = await db.get('meta', 'last_sync_time');
  return row?.value ?? null;
}

export async function setLastSyncTime(iso) {
  const db = await getDb();
  await db.put('meta', { key: 'last_sync_time', value: iso });
}

// --- Outbox (offline write queue) --------------------------------------

export async function enqueueOutboxItem(item) {
  const db = await getDb();
  const record = {
    client_id: item.client_id,
    type: item.type,
    payload: item.payload,
    status: 'pending',
    retries: 0,
    error: null,
    created_at: new Date().toISOString(),
  };
  await db.put('outbox', record);
  return record;
}

export async function getPendingOutboxItems() {
  const db = await getDb();
  const all = await db.getAll('outbox');
  return all
    .filter((i) => i.status === 'pending' || i.status === 'failed')
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
}

/** Pending/failed outbox items of one type — lets a screen show its own
 * not-yet-synced rows alongside the server-confirmed ones. */
export async function getPendingOutboxItemsByType(type) {
  const all = await getPendingOutboxItems();
  return all.filter((i) => i.type === type);
}

export async function getAllOutboxItems() {
  const db = await getDb();
  return db.getAll('outbox');
}

export async function markOutboxApplied(clientId) {
  const db = await getDb();
  await db.delete('outbox', clientId);
}

export async function markOutboxFailed(clientId, error) {
  const db = await getDb();
  const item = await db.get('outbox', clientId);
  if (!item) return;
  item.status = 'failed';
  item.retries = (item.retries || 0) + 1;
  item.error = error;
  item.last_attempt_at = new Date().toISOString();
  await db.put('outbox', item);
}

export async function countPendingOutbox() {
  const items = await getPendingOutboxItems();
  return items.length;
}

/** Resets a failed item back to pending so the next sync cycle retries it. */
export async function retryOutboxItem(clientId) {
  const db = await getDb();
  const item = await db.get('outbox', clientId);
  if (!item) return;
  item.status = 'pending';
  await db.put('outbox', item);
}

/** Permanently discards a queued write — used when staff decide a failed item should not be retried. */
export async function discardOutboxItem(clientId) {
  const db = await getDb();
  await db.delete('outbox', clientId);
}

// --- Held bills kept locally while offline ------------------------------

export async function saveLocalHeldBill(bill) {
  const db = await getDb();
  await db.put('held_bills_local', bill);
}

export async function getLocalHeldBills() {
  const db = await getDb();
  return db.getAll('held_bills_local');
}

export async function removeLocalHeldBill(uuid) {
  const db = await getDb();
  await db.delete('held_bills_local', uuid);
}

export function newUuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
