import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownCircle, ArrowUpCircle, Search, Edit2, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../config/api';
import { useSettings } from '../hooks/useSettings';
import { formatCurrency } from '../utils/currency';
import { enqueueOutboxItem, newUuid } from '../db/db';
import { refreshPendingCount } from '../db/syncService';
import { getBankAccounts, fetchBankAccounts, adjustBankAccountBalance } from '../utils/bankAccounts';
import { fetchWithCache, withPendingRows } from '../utils/offlineData';

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const BLANK_FORM = {
  id: null,
  category_id: '',
  amount: '',
  notes: '',
  date: localToday(),
};

export default function Expenses() {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const [rows, setRows] = useState([]);
  const DEFAULT_EXPENSE_CATEGORIES = [
  { id: 'exp_timber', name: 'Timber & Wood Raw Material' },
  { id: 'exp_foam', name: 'Foam, Fabric & Velvet' },
  { id: 'exp_hardware', name: 'Hardware, Nails & Fittings' },
  { id: 'exp_polish', name: 'Polish, Paint & Varnish' },
  { id: 'exp_transport', name: 'Transport, Freight & Diesel' },
  { id: 'exp_loading', name: 'Loading & Unloading Charges' },
  { id: 'exp_salary', name: 'Staff & Carpenter Salary' },
  { id: 'exp_rent', name: 'Showroom & Factory Rent' },
  { id: 'exp_eb', name: 'Electricity & Water Bill' },
  { id: 'exp_machine', name: 'Machinery & Tool Maintenance' },
  { id: 'exp_marketing', name: 'Marketing & Posters' },
  { id: 'exp_tea', name: 'Tea, Snacks & Office Misc' },
];
  const [categories, setCategories] = useState(DEFAULT_EXPENSE_CATEGORIES);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(BLANK_FORM);
  const [isEditing, setIsEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [accounts, setAccounts] = useState(() => getBankAccounts());
  const [paidFrom, setPaidFrom] = useState(() => String(getBankAccounts()[0]?.id || 1));

  const load = () =>
    fetchWithCache('/expenses', 'expenses')
      .then(async ({ data }) => setRows(await withPendingRows('expense', data)))
      .catch(() => {});
  useEffect(() => {
    load();
    fetchBankAccounts().then((list) => {
      if (Array.isArray(list) && list.length > 0) {
        setAccounts(list);
        setPaidFrom((prev) => (list.some((a) => String(a.id) === String(prev)) ? prev : String(list[0].id)));
      }
    }).catch(() => {});
    fetchWithCache('/lookup/expense-categories', 'expense_categories').then(({ data }) => {
      if (Array.isArray(data) && data.length > 0) {
        const names = new Set(data.map((c) => c.name.toLowerCase()));
        setCategories([...data, ...DEFAULT_EXPENSE_CATEGORIES.filter((d) => !names.has(d.name.toLowerCase()))]);
      }
    }).catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    const amt = Number(form.amount);
    if (!amt || amt <= 0) {
      alert(t('expenses.amount_positive_error'));
      return;
    }
    setSubmitting(true);
    try {
      if (isEditing && form.id) {
        // Updating existing expense
        try {
          await api.put(`/expenses/${form.id}`, {
            category_id: Number(form.category_id),
            amount: amt,
            bank_account_id: paidFrom ? Number(paidFrom) : null,
            notes: form.notes,
            date: form.date,
          });
          fetchBankAccounts().then(setAccounts).catch(() => {});
        } catch (err) {
          if (err.response) {
            alert(err.response.data?.error || 'Failed to update expense');
            return;
          }
          // If offline, update locally in list
        }
        setRows((prev) =>
          prev.map((r) =>
            r.id === form.id
              ? {
                  ...r,
                  category_id: Number(form.category_id),
                  category_name: categories.find((c) => c.id === Number(form.category_id))?.name || r.category_name,
                  amount: amt,
                  notes: form.notes,
                  expense_date: form.date,
                  date: form.date,
                }
              : r
          )
        );
      } else {
        // Adding new expense
        const payload = { uuid: newUuid(), ...form, amount: amt, bank_account_id: paidFrom ? Number(paidFrom) : null };
        try {
          await api.post('/expenses', payload);
          fetchBankAccounts().then(setAccounts).catch(() => {});
        } catch (err) {
          if (err.response) {
            alert(err.response.data?.error || 'Failed to save expense');
            return;
          }
          adjustBankAccountBalance(paidFrom, -amt);
          setAccounts(getBankAccounts());
          await enqueueOutboxItem({ client_id: payload.uuid, type: 'expense', payload });
          refreshPendingCount();
          setRows((r) => [
            { ...payload, id: payload.uuid, _pendingSync: true, category_name: categories.find((c) => c.id === Number(form.category_id))?.name },
            ...r,
          ]);
        }
      }
      load();
      resetForm();
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (r) => {
    setForm({
      id: r.id,
      category_id: String(r.category_id || ''),
      amount: String(r.amount || ''),
      notes: r.notes || '',
      date: r.expense_date || r.date || new Date().toISOString().slice(0, 10),
    });
    if (r.bank_account_id) {
      setPaidFrom(String(r.bank_account_id));
    }
    setIsEditing(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetForm = () => {
    setForm(BLANK_FORM);
    setIsEditing(false);
  };

  const deleteExpense = async (r) => {
    if (!window.confirm(`Are you sure you want to delete this expense of ${formatCurrency(r.amount, currency)}?`)) {
      return;
    }
    try {
      await api.delete(`/expenses/${r.id}`);
      setRows((prev) => prev.filter((item) => item.id !== r.id));
      fetchBankAccounts().then(setAccounts).catch(() => {});
      load();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to delete expense');
    }
  };

  const currency = settings?.currency_symbol || '₹';

  const filteredRows = rows.filter((r) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      (r.category_name || '').toLowerCase().includes(q) ||
      (r.notes || '').toLowerCase().includes(q) ||
      String(r.amount).includes(q)
    );
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Internal Navigation Tabs */}
      <div className="lg:col-span-3 flex items-center gap-2 pb-3 border-b border-[#DCE5EF] dark:border-[#22354B]">
        <Link
          to="/expenses"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#0B4228] text-white dark:bg-[#D4AF37] dark:text-[#0B131E] shadow-xs"
        >
          <ArrowDownCircle className="w-3.5 h-3.5" />
          <span>{t('nav.expenses')}</span>
        </Link>
        <Link
          to="/income"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#5A6B82] dark:text-[#94A3B8] hover:text-[#0B4228] dark:hover:text-[#D4AF37] hover:bg-[#E6F2EB] dark:hover:bg-[#1A2A3D] transition-colors"
        >
          <ArrowUpCircle className="w-3.5 h-3.5" />
          <span>{t('nav.income')}</span>
        </Link>
      </div>
      <div className="lg:col-span-2 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h1 className="text-xl font-bold">{t('expenses.title')}</h1>
          <div className="relative w-full sm:w-60">
            <Search className="w-4 h-4 text-[#5A6B82] absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('expenses.search_placeholder')}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] focus:outline-none"
            />
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C]">
          <table className="min-w-full text-sm">
            <thead className="bg-[#F4F7FB] dark:bg-[#1A2A3D] text-left">
              <tr>
                <th className="px-3 py-2">{t('common.date')}</th>
                <th className="px-3 py-2">{t('common.category')}</th>
                <th className="px-3 py-2">{t('common.notes')}</th>
                <th className="px-3 py-2 text-right">{t('common.amount')}</th>
                <th className="px-3 py-2 text-center w-20">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r) => (
                <tr key={r.id} className="border-t border-[#DCE5EF] dark:border-[#22354B] hover:bg-[#F8FAFC] dark:hover:bg-[#162334] transition-colors">
                  <td className="px-3 py-2">{r.expense_date || r.date}</td>
                  <td className="px-3 py-2">{r.category_name}</td>
                  <td className="px-3 py-2">{r.notes || '-'}</td>
                  <td className="px-3 py-2 text-right font-bold text-rose-500">{formatCurrency(r.amount, currency)}</td>
                  <td className="px-3 py-2 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        onClick={() => startEdit(r)}
                        className="p-1 rounded-md text-[#5A6B82] hover:text-[#0B4228] dark:hover:text-[#D4AF37] hover:bg-[#E6F2EB] dark:hover:bg-[#1A2A3D] transition-colors"
                        title="Edit expense"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => deleteExpense(r)}
                        className="p-1 rounded-md text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                        title="Delete expense"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-[#5A6B82] text-xs">
                    {t('expenses.no_records')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <form onSubmit={submit} className="rounded-xl bg-white dark:bg-[#121E2C] p-4 shadow-sm border border-[#DCE5EF] dark:border-[#22354B] space-y-3 self-start">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-sm">
            {isEditing ? t('expenses.edit_expense') : t('expenses.add_expense')}
          </h2>
          {isEditing && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-[#5A6B82] hover:text-[#1C2736] flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" /> {t('common.cancel')}
            </button>
          )}
        </div>
        <select
          required
          value={form.category_id}
          onChange={(e) => setForm({ ...form, category_id: e.target.value })}
          className="w-full rounded-md border border-[#DCE5EF] dark:border-[#22354B] bg-transparent px-3 py-2 text-xs"
        >
          <option value="">{t('common.category')}</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input
          required
          type="date"
          value={form.date}
          onChange={(e) => setForm({ ...form, date: e.target.value })}
          className="w-full rounded-md border border-[#DCE5EF] dark:border-[#22354B] bg-transparent px-3 py-2 text-xs"
        />
        <input
          required
          type="number"
          step="any"
          value={form.amount}
          onChange={(e) => {
            const val = e.target.value;
            setForm({ ...form, amount: val === '' ? '' : val.replace(/^0+(?=\d)/, '') });
          }}
          placeholder={t('common.amount')}
          className="w-full rounded-md border border-[#DCE5EF] dark:border-[#22354B] bg-transparent px-3 py-2 text-xs font-bold"
        />
        <select
          value={paidFrom}
          onChange={(e) => setPaidFrom(e.target.value)}
          className="w-full rounded-md border border-[#DCE5EF] dark:border-[#22354B] bg-transparent px-3 py-2 text-xs font-semibold"
        >
          {accounts.map((acc) => (
            <option key={acc.id} value={acc.id}>
              Paid From: {acc.account_name} (₹{Number(acc.balance || 0).toFixed(0)})
            </option>
          ))}
        </select>
        <input
          value={form.notes}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
          placeholder={t('common.notes')}
          className="w-full rounded-md border border-[#DCE5EF] dark:border-[#22354B] bg-transparent px-3 py-2 text-xs"
        />
        <div className="flex gap-2 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="flex-1 rounded-md bg-[#0B4228] hover:bg-[#062818] dark:bg-[#D4AF37] dark:hover:bg-[#E5C158] text-white dark:text-[#0B131E] py-2 text-xs font-bold transition-colors disabled:opacity-50"
          >
            {submitting ? 'Saving...' : isEditing ? 'Update Expense' : t('common.save')}
          </button>
          {isEditing && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 rounded-md border border-[#DCE5EF] dark:border-[#22354B] text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
