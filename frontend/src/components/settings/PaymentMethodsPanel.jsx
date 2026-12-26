import { useEffect, useState } from 'react';
import api from '../../config/api';
import { fetchWithCache } from '../../utils/offlineData';
import { deleteCachedItem } from '../../db/db';
import { Edit2, Trash2, Power, PowerOff, CheckCircle2, X, Search } from 'lucide-react';

export default function PaymentMethodsPanel() {
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState({ id: null, code: '', name: '', is_active: 1 });
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = async () => {
    try {
      const { data } = await fetchWithCache('/lookup/payment-methods', 'payment_methods');
      setRows(Array.isArray(data) ? data : []);
    } catch {}
  };

  useEffect(() => {
    load();
  }, []);

  const resetForm = () => {
    setForm({ id: null, code: '', name: '', is_active: 1 });
    setError('');
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!form.code.trim() || !form.name.trim()) return;

    const payload = {
      code: form.code.trim().toLowerCase(),
      name: form.name.trim(),
      is_active: form.is_active,
    };
    try {
      if (form.id) {
        await api.put(`/lookup/payment-methods/${form.id}`, payload);
        setSuccess('Payment method updated successfully!');
      } else {
        await api.post('/lookup/payment-methods', payload);
        setSuccess('Payment method created successfully!');
      }
      resetForm();
      await load();
      setTimeout(() => setSuccess(''), 3000);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save payment method');
    }
  };

  const toggleStatus = async (pm) => {
    setError('');
    const nextStatus = (pm.is_active ?? 1) ? 0 : 1;
    try {
      await api.put(`/lookup/payment-methods/${pm.id}`, {
        code: pm.code,
        name: pm.name,
        is_active: nextStatus,
      });
      await load();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update status');
    }
  };

  const deleteRow = async (id) => {
    if (!confirm('Are you sure you want to permanently delete this payment method?')) return;
    setError('');
    try {
      await api.delete(`/lookup/payment-methods/${id}`);
      await deleteCachedItem('payment_methods', id).catch(() => {});
      setRows((prev) => prev.filter((r) => Number(r.id) !== Number(id)));
      await load();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to delete payment method');
    }
  };

  const filtered = rows.filter(
    (r) =>
      !search.trim() ||
      r.name?.toLowerCase().includes(search.toLowerCase()) ||
      r.code?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <section className="rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-sm border border-[#DCE5EF] dark:border-[#22354B] space-y-4 self-start">
        <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
          <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">
            {form.id ? 'Edit Payment Method' : 'Add Payment Method'}
          </h2>
          {form.id && (
            <button type="button" onClick={resetForm} className="text-xs text-[#5A6B82] hover:underline flex items-center gap-1">
              <X className="w-3 h-3" /> Cancel
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-600 border border-red-200 dark:border-red-900 font-medium">
            {error}
          </div>
        )}
        {success && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-600 border border-emerald-200 dark:border-emerald-800 font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" /> {success}
          </div>
        )}

        <form onSubmit={submit} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">Code *</label>
            <input
              required
              disabled={!!form.id}
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              placeholder="e.g. bank_transfer, upi"
              className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] px-3.5 py-2.5 focus:ring-1 focus:ring-[#0B4228] focus:outline-none font-mono disabled:opacity-60"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">Display Name *</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Bank Transfer"
              className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] px-3.5 py-2.5 focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">Status</label>
            <select
              value={form.is_active}
              onChange={(e) => setForm({ ...form, is_active: Number(e.target.value) })}
              className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] px-3.5 py-2.5 focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
            >
              <option value={1}>Active</option>
              <option value={0}>Inactive (Deactivated)</option>
            </select>
          </div>
          <button
            type="submit"
            className="w-full rounded-xl bg-[#0B4228] hover:bg-[#062818] dark:bg-[#D4AF37] dark:hover:bg-[#E5C158] text-white dark:text-[#0B131E] font-bold py-2.5 transition-colors shadow-sm text-xs"
          >
            {form.id ? 'Save Changes' : 'Save Payment Method'}
          </button>
        </form>
      </section>

      <section className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-sm border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">Payment Methods ({filtered.length})</h2>
          <div className="relative w-full sm:w-60">
            <Search className="w-3.5 h-3.5 text-[#5A6B82] absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search payment methods..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-xs focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#DCE5EF] dark:border-[#22354B]">
          <table className="min-w-full text-xs">
            <thead className="bg-[#F4F7FB] dark:bg-[#1A2A3D] text-left font-semibold text-[#5A6B82] dark:text-[#94A3B8]">
              <tr>
                <th className="px-3.5 py-2.5">Name</th>
                <th className="px-3.5 py-2.5">Code</th>
                <th className="px-3.5 py-2.5">Status</th>
                <th className="px-3.5 py-2.5 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE5EF] dark:divide-[#22354B]">
              {filtered.map((r) => {
                const isActive = (r.is_active ?? 1) === 1;
                return (
                  <tr key={r.id} className="hover:bg-[#F4F7FB]/60 dark:hover:bg-[#1A2A3D]/40">
                    <td className="px-3.5 py-2.5 font-bold text-[#1C2736] dark:text-[#F1F5F9]">{r.name}</td>
                    <td className="px-3.5 py-2.5 font-mono">{r.code}</td>
                    <td className="px-3.5 py-2.5">
                      {isActive ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded text-[10px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#5A6B82] dark:text-[#94A3B8] font-medium bg-[#E6F2EB] dark:bg-[#1A2A3D] px-2 py-0.5 rounded text-[10px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#5A6B82]"></span>
                          Inactive
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => {
                            setError('');
                            setForm({ id: r.id, code: r.code, name: r.name, is_active: r.is_active ?? 1 });
                          }}
                          className="p-1.5 text-[#0B4228] dark:text-[#D4AF37] hover:bg-[#E6F2EB] dark:hover:bg-[#1A2A3D] rounded-lg"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title={isActive ? 'Deactivate' : 'Reactivate'}
                          onClick={() => toggleStatus(r)}
                          className={`p-1.5 rounded-lg ${isActive ? 'text-red-500 hover:bg-red-50' : 'text-emerald-600 hover:bg-emerald-50'}`}
                        >
                          {isActive ? <PowerOff className="w-3.5 h-3.5" /> : <Power className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          title="Delete"
                          onClick={() => deleteRow(r.id)}
                          className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3.5 py-8 text-center text-[#5A6B82]">No payment methods found</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
