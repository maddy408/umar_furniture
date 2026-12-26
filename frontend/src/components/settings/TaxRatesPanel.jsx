import { useEffect, useState } from 'react';
import api from '../../config/api';
import { fetchWithCache } from '../../utils/offlineData';
import { deleteCachedItem } from '../../db/db';
import { Edit2, Trash2, CheckCircle2, X, Search } from 'lucide-react';

export default function TaxRatesPanel() {
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState({ id: null, name: '', percent: '' });
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = async () => {
    try {
      const { data } = await fetchWithCache('/lookup/tax-rates', 'tax_rates');
      setRows(Array.isArray(data) ? data : []);
    } catch {}
  };

  useEffect(() => {
    load();
  }, []);

  const resetForm = () => {
    setForm({ id: null, name: '', percent: '' });
    setError('');
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!form.name.trim() || form.percent === '') return;

    const payload = { name: form.name.trim(), percent: Number(form.percent) };
    try {
      if (form.id) {
        await api.put(`/lookup/tax-rates/${form.id}`, payload);
        setSuccess('Tax rate updated successfully!');
      } else {
        await api.post('/lookup/tax-rates', payload);
        setSuccess('Tax rate created successfully!');
      }
      resetForm();
      await load();
      setTimeout(() => setSuccess(''), 3000);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save tax rate');
    }
  };

  const deleteRow = async (id) => {
    if (!confirm('Are you sure you want to permanently delete this tax rate?')) return;
    setError('');
    try {
      await api.delete(`/lookup/tax-rates/${id}`);
      await deleteCachedItem('tax_rates', id).catch(() => {});
      setRows((prev) => prev.filter((r) => Number(r.id) !== Number(id)));
      await load();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to delete tax rate');
    }
  };

  const filtered = rows.filter((r) => !search.trim() || r.name?.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <section className="rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-sm border border-[#DCE5EF] dark:border-[#22354B] space-y-4 self-start">
        <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
          <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">
            {form.id ? 'Edit Tax Rate' : 'Add Tax Rate'}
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
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">Tax Name *</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. GST 18%, Exempt"
              className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] px-3.5 py-2.5 focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">Percentage (%) *</label>
            <input
              required
              type="number"
              step="0.01"
              value={form.percent}
              onChange={(e) => setForm({ ...form, percent: e.target.value })}
              placeholder="e.g. 18"
              className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] px-3.5 py-2.5 focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-xl bg-[#0B4228] hover:bg-[#062818] dark:bg-[#D4AF37] dark:hover:bg-[#E5C158] text-white dark:text-[#0B131E] font-bold py-2.5 transition-colors shadow-sm text-xs"
          >
            {form.id ? 'Save Changes' : 'Save Tax Rate'}
          </button>
        </form>
      </section>

      <section className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-sm border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">Tax Rates ({filtered.length})</h2>
          <div className="relative w-full sm:w-60">
            <Search className="w-3.5 h-3.5 text-[#5A6B82] absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tax rates..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-xs focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#DCE5EF] dark:border-[#22354B]">
          <table className="min-w-full text-xs">
            <thead className="bg-[#F4F7FB] dark:bg-[#1A2A3D] text-left font-semibold text-[#5A6B82] dark:text-[#94A3B8]">
              <tr>
                <th className="px-3.5 py-2.5">Name</th>
                <th className="px-3.5 py-2.5">Rate (%)</th>
                <th className="px-3.5 py-2.5 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE5EF] dark:divide-[#22354B]">
              {filtered.map((r) => (
                <tr key={r.id} className="hover:bg-[#F4F7FB]/60 dark:hover:bg-[#1A2A3D]/40">
                  <td className="px-3.5 py-2.5 font-bold text-[#1C2736] dark:text-[#F1F5F9]">{r.name}</td>
                  <td className="px-3.5 py-2.5 font-bold">{r.percent}%</td>
                  <td className="px-3.5 py-2.5 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        type="button"
                        title="Edit"
                        onClick={() => {
                          setError('');
                          setForm({ id: r.id, name: r.name, percent: String(r.percent) });
                        }}
                        className="p-1.5 text-[#0B4228] dark:text-[#D4AF37] hover:bg-[#E6F2EB] dark:hover:bg-[#1A2A3D] rounded-lg"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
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
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-3.5 py-8 text-center text-[#5A6B82]">No tax rates found</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
