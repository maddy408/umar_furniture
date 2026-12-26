import api from '../config/api';
import { cacheList, getCachedList, deleteCachedItem, putCachedItem } from '../db/db';

const STORAGE_KEY = 'uf_bank_accounts';

const DEFAULT_ACCOUNTS = [
  {
    id: 1,
    account_name: 'Office Cash',
    bank_name: 'Cash in Hand',
    account_number: 'CASH-001',
    opening_balance: 0,
    balance: 0,
    is_default_cash: 1,
    is_active: 1,
  },
];

export function getBankAccounts() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_ACCOUNTS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_ACCOUNTS;
  } catch {
    return DEFAULT_ACCOUNTS;
  }
}

export function saveBankAccounts(accounts) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts));
  } catch {}
}

export async function fetchBankAccounts({ all = false } = {}) {
  try {
    const { data } = await api.get('/bank-accounts', { params: all ? { all: 1 } : {} });
    const list = Array.isArray(data) ? data : [];
    if (list.length > 0) {
      await cacheList('bank_accounts', list);
      saveBankAccounts(list.filter((a) => Number(a.is_active ?? 1) === 1));
    }
    return list;
  } catch {
    const cached = await getCachedList('bank_accounts');
    const list = Array.isArray(cached) && cached.length > 0 ? cached : getBankAccounts();
    return all ? list : list.filter((a) => Number(a.is_active ?? 1) === 1);
  }
}

export async function registerBankAccount({ account_name, bank_name, account_number, opening_balance }) {
  const { data } = await api.post('/bank-accounts', {
    account_name: account_name.trim(),
    bank_name: bank_name.trim(),
    account_number: account_number?.trim() || '',
    opening_balance: Number(opening_balance || 0),
  });
  await putCachedItem('bank_accounts', data);
  return fetchBankAccounts({ all: true });
}

export async function updateBankAccount(id, patch) {
  const { data } = await api.put(`/bank-accounts/${id}`, patch);
  await putCachedItem('bank_accounts', data);
  return fetchBankAccounts({ all: true });
}

export async function deleteBankAccount(id) {
  await api.delete(`/bank-accounts/${id}`);
  await deleteCachedItem('bank_accounts', Number(id));
  return fetchBankAccounts({ all: true });
}

export async function adjustBankAccountBalance(accountId, delta) {
  if (!accountId || !delta) return;
  if (String(accountId).match(/^\d+$/)) {
    try {
      const { data } = await api.post(`/bank-accounts/${accountId}/adjust`, { delta: Number(delta) });
      await putCachedItem('bank_accounts', data);
      return fetchBankAccounts();
    } catch {}
  }
  const accounts = getBankAccounts();
  const next = accounts.map((acc) =>
    String(acc.id) === String(accountId)
      ? { ...acc, balance: Math.round((Number(acc.balance || 0) + Number(delta)) * 100) / 100 }
      : acc
  );
  saveBankAccounts(next);
  return next;
}
