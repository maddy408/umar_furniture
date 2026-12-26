import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSettings } from '../hooks/useSettings';
import { useTheme } from '../theme/ThemeProvider';
import { fetchBankAccounts, registerBankAccount, updateBankAccount, deleteBankAccount } from '../utils/bankAccounts';
import TaxRatesPanel from '../components/settings/TaxRatesPanel';
import PaymentMethodsPanel from '../components/settings/PaymentMethodsPanel';
import { changeLanguage } from '../i18n';
import { getAllOutboxItems, retryOutboxItem, discardOutboxItem } from '../db/db';
import { syncNow, subscribeSyncStatus, refreshPendingCount } from '../db/syncService';
import { Settings, Building, Receipt, Globe, Printer, RefreshCw, CheckCircle2, Users as UsersIcon, Edit2, Trash2, Power, PowerOff } from 'lucide-react';

const BUSINESS_TYPES = ['furniture'];

export default function MasterSettings() {
  const { t, i18n } = useTranslation();
  const { settings, update } = useSettings();
  const { theme, setTheme } = useTheme();
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(false);
  const [confirmSwitch, setConfirmSwitch] = useState(null);
  const [outbox, setOutbox] = useState([]);
  const [syncStatus, setSyncStatus] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [bankForm, setBankForm] = useState({ id: null, account_name: '', bank_name: '', account_number: '', opening_balance: '' });
  const [bankError, setBankError] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const VALID_TABS = ['general', 'bank', 'tax_rates', 'payment_methods'];
  const rawTab = searchParams.get('tab') || 'general';
  const [activeTab, setActiveTab] = useState(VALID_TABS.includes(rawTab) ? rawTab : 'general');

  const selectTab = (tabId) => {
    setActiveTab(tabId);
    if (tabId === 'general') {
      setSearchParams({});
    } else {
      setSearchParams({ tab: tabId });
    }
  };

  useEffect(() => {
    const qTab = searchParams.get('tab') || 'general';
    const normalized = VALID_TABS.includes(qTab) ? qTab : 'general';
    if (normalized !== activeTab) {
      setActiveTab(normalized);
    }
  }, [searchParams]);

  const loadAccounts = () => fetchBankAccounts({ all: true }).then(setAccounts).catch(() => {});

  const loadOutbox = () => getAllOutboxItems().then(setOutbox);

  useEffect(() => {
    loadAccounts();
    loadOutbox();
    const unsub = subscribeSyncStatus((s) => {
      setSyncStatus(s);
      loadOutbox();
    });
    return unsub;
  }, []);

  const retryItem = async (clientId) => {
    await retryOutboxItem(clientId);
    await refreshPendingCount();
    loadOutbox();
    syncNow({ silent: true });
  };

  const discardItem = async (clientId) => {
    if (!confirm(t('settings.discard_confirm'))) return;
    await discardOutboxItem(clientId);
    await refreshPendingCount();
    loadOutbox();
  };

  useEffect(() => {
    if (settings) setForm(settings);
  }, [settings]);

  if (!form) return <div className="p-8 text-sm font-medium text-[#5A6B82] dark:text-[#94A3B8]">{t('common.loading')}</div>;

  const set = (field, value) => setForm((f) => ({ ...f, [field]: value }));

  const save = async (patch) => {
    await update(patch);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleBusinessTypeChange = (newType) => {
    if (newType === form.business_type) return;
    setConfirmSwitch(newType);
  };

  const confirmBusinessTypeSwitch = async () => {
    set('business_type', confirmSwitch);
    await save({ business_type: confirmSwitch });
    setConfirmSwitch(null);
  };

  return (
    <div className="w-full space-y-6 font-sans">
      {/* Settings Navigation & Top Actions in One Line */}
      <div className="flex items-center justify-between gap-4 border-b border-[#DCE5EF] dark:border-[#22354B] pb-3">
        {/* Left: Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => selectTab('general')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold shadow-xs cursor-pointer ${
              activeTab === 'general'
                ? 'bg-[#0B4228] text-white dark:bg-[#D4AF37] dark:text-[#0B131E]'
                : 'text-[#5A6B82] hover:bg-[#E6F2EB]'
            }`}
          >
            {t('settings.tab_general')}
          </button>
          <Link
            to="/users"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#5A6B82] dark:text-[#94A3B8] hover:text-[#0B4228] dark:hover:text-[#D4AF37] hover:bg-[#E6F2EB] dark:hover:bg-[#1A2A3D] transition-colors"
          >
            <UsersIcon className="w-3.5 h-3.5" />
            <span>{t('nav.users')}</span>
          </Link>
          <button
            type="button"
            onClick={() => selectTab('bank')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold shadow-xs cursor-pointer ${
              activeTab === 'bank'
                ? 'bg-[#0B4228] text-white dark:bg-[#D4AF37] dark:text-[#0B131E]'
                : 'text-[#5A6B82] hover:bg-[#E6F2EB]'
            }`}
          >
            {t('settings.tab_bank')}
          </button>
          <button
            type="button"
            onClick={() => selectTab('tax_rates')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold shadow-xs cursor-pointer ${
              activeTab === 'tax_rates'
                ? 'bg-[#0B4228] text-white dark:bg-[#D4AF37] dark:text-[#0B131E]'
                : 'text-[#5A6B82] hover:bg-[#E6F2EB]'
            }`}
          >
            {t('settings.tab_tax_rates')}
          </button>
          <button
            type="button"
            onClick={() => selectTab('payment_methods')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold shadow-xs cursor-pointer ${
              activeTab === 'payment_methods'
                ? 'bg-[#0B4228] text-white dark:bg-[#D4AF37] dark:text-[#0B131E]'
                : 'text-[#5A6B82] hover:bg-[#E6F2EB]'
            }`}
          >
            {t('settings.tab_payment_methods')}
          </button>
        </div>

        {/* Right: Manage Users & Roles Button */}
        <div className="flex items-center gap-3">
          <Link
            to="/users"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-[#121E2C] border border-[#DCE5EF] dark:border-[#22354B] text-[#1C2736] dark:text-[#F1F5F9] text-xs font-bold hover:bg-[#E6F2EB] dark:hover:bg-[#1A2A3D] hover:border-[#0B4228] dark:hover:border-[#D4AF37] transition-all shadow-xs"
          >
            <UsersIcon className="w-4 h-4 text-[#0B4228] dark:text-[#D4AF37]" />
            <span>{t('nav.users')}</span>
          </Link>

          {saved && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 text-xs font-bold shadow-sm">
              <CheckCircle2 className="w-4 h-4" />
              <span>{t('settings.saved')}</span>
            </div>
          )}
        </div>
      </div>

      {activeTab === 'tax_rates' ? (
        <TaxRatesPanel />
      ) : activeTab === 'payment_methods' ? (
        <PaymentMethodsPanel />
      ) : activeTab === 'bank' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Register / Edit Bank Account Card */}
          <section className="water-glass-card p-6 rounded-3xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-[#0B3D2E] dark:text-[#F5E18E]">
                {bankForm.id ? t('settings.edit_bank_account') : t('settings.register_bank_account')}
              </h2>
              {bankForm.id && (
                <button
                  type="button"
                  onClick={() => {
                    setBankForm({ id: null, account_name: '', bank_name: '', account_number: '', opening_balance: '' });
                    setBankError('');
                  }}
                  className="text-xs font-semibold text-[#5A6B82] hover:underline"
                >
                  {t('common.cancel')}
                </button>
              )}
            </div>
            {bankError && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 text-xs text-red-600 font-semibold">
                {bankError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[#1C2736] dark:text-[#94A3B8] mb-1">
                  {t('settings.account_name')} *
                </label>
                <input
                  value={bankForm.account_name}
                  onChange={(e) => setBankForm({ ...bankForm, account_name: e.target.value })}
                  placeholder="e.g. SBI Main"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCE5EF] bg-white dark:bg-[#0B131E]"
                />
              </div>
              <div>
                <label className="block font-bold text-[#1C2736] dark:text-[#94A3B8] mb-1">
                  {t('settings.bank_name')} *
                </label>
                <input
                  value={bankForm.bank_name}
                  onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })}
                  placeholder="e.g. State Bank of India"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCE5EF] bg-white dark:bg-[#0B131E]"
                />
              </div>
              <div>
                <label className="block font-bold text-[#1C2736] dark:text-[#94A3B8] mb-1">
                  {t('settings.account_number')}
                </label>
                <input
                  value={bankForm.account_number}
                  onChange={(e) => setBankForm({ ...bankForm, account_number: e.target.value })}
                  placeholder="e.g. 3124000987"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCE5EF] bg-white dark:bg-[#0B131E]"
                />
              </div>
              <div>
                <label className="block font-bold text-[#1C2736] dark:text-[#94A3B8] mb-1">
                  Opening Balance (₹)
                </label>
                <input
                  type="number"
                  value={bankForm.opening_balance}
                  onChange={(e) => setBankForm({ ...bankForm, opening_balance: e.target.value })}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCE5EF] bg-white dark:bg-[#0B131E] font-bold"
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  setBankError('');
                  if (!bankForm.account_name.trim() || !bankForm.bank_name.trim()) {
                    setBankError(t('settings.bank_required_error'));
                    return;
                  }
                  try {
                    const next = bankForm.id
                      ? await updateBankAccount(bankForm.id, {
                          account_name: bankForm.account_name.trim(),
                          bank_name: bankForm.bank_name.trim(),
                          account_number: bankForm.account_number?.trim() || '',
                          opening_balance: Number(bankForm.opening_balance || 0),
                        })
                      : await registerBankAccount(bankForm);
                    setAccounts(next);
                    setBankForm({ id: null, account_name: '', bank_name: '', account_number: '', opening_balance: '' });
                  } catch (err) {
                    setBankError(err.response?.data?.error || t('settings.bank_save_failed'));
                  }
                }}
                className="w-full py-3 rounded-full bg-gradient-to-r from-[#F1D27A] to-[#D4AF37] text-[#0B3D2E] font-black text-xs shadow-md cursor-pointer"
              >
                {bankForm.id ? t('settings.save_bank_account') : t('settings.register_account_btn')}
              </button>
            </div>
          </section>

          {/* Registered Accounts List */}
          <section className="water-glass-card p-6 rounded-3xl space-y-3">
            <h2 className="text-base font-black text-[#0B3D2E] dark:text-[#F5E18E]">
              {t('settings.registered_accounts', { count: accounts.length })}
            </h2>
            <div className="space-y-2.5">
              {accounts.map((acc) => {
                const active = Number(acc.is_active ?? 1) === 1;
                return (
                  <div key={acc.id} className={`p-3.5 rounded-2xl bg-white dark:bg-[#121E2C] border border-[#DCE5EF] flex items-center justify-between gap-2 ${!active ? 'opacity-60' : ''}`}>
                    <div>
                      <div className="font-bold text-sm text-[#0B3D2E] dark:text-[#F5E18E] flex items-center gap-2">
                        <span>{acc.account_name}</span>
                        {!active && <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">Inactive</span>}
                      </div>
                      <div className="text-xs text-[#5A6B82]">{acc.bank_name} • {acc.account_number || '—'}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="text-base font-black text-[#0B3D2E] dark:text-[#D4AF37] mr-2">
                        ₹{Number(acc.balance || 0).toFixed(2)}
                      </div>
                      <button
                        type="button"
                        title="Edit Account"
                        onClick={() => {
                          setBankError('');
                          setBankForm({
                            id: acc.id,
                            account_name: acc.account_name,
                            bank_name: acc.bank_name,
                            account_number: acc.account_number || '',
                            opening_balance: String(acc.opening_balance ?? 0),
                          });
                        }}
                        className="p-1.5 rounded-lg text-[#0B4228] dark:text-[#D4AF37] hover:bg-[#E6F2EB] dark:hover:bg-[#1A2A3D]"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      {!Number(acc.is_default_cash) && (
                        <>
                          <button
                            type="button"
                            title={active ? 'Deactivate Account' : 'Reactivate Account'}
                            onClick={async () => {
                              try {
                                const next = await updateBankAccount(acc.id, { is_active: active ? 0 : 1 });
                                setAccounts(next);
                              } catch (err) {
                                alert(err.response?.data?.error || 'Failed to update status');
                              }
                            }}
                            className={`p-1.5 rounded-lg ${active ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'}`}
                          >
                            {active ? <PowerOff className="w-3.5 h-3.5" /> : <Power className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            title="Delete Account"
                            onClick={async () => {
                              if (!confirm('Delete this bank account?')) return;
                              try {
                                const next = await deleteBankAccount(acc.id);
                                setAccounts(next);
                              } catch (err) {
                                alert(err.response?.data?.error || 'Failed to delete bank account');
                              }
                            }}
                            className="p-1.5 rounded-lg text-red-500 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
      <>
      {/* Business Type Mode */}
      <section className="rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-sm border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
        <div>
          <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">
            {t('settings.business_type')}
          </h2>
          <p className="text-xs text-[#5A6B82] dark:text-[#94A3B8] mt-0.5">
            Select standard business vertical profile
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3">
          {BUSINESS_TYPES.map((bt) => (
            <button
              key={bt}
              onClick={() => handleBusinessTypeChange(bt)}
              className={`rounded-xl border px-4 py-3 text-xs font-bold transition-all ${
                form.business_type === bt
                  ? 'border-[#0B4228] bg-[#E6F2EB] text-[#0B4228] dark:border-[#D4AF37] dark:bg-[#1A2A3D] dark:text-[#D4AF37] shadow-sm'
                  : 'border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#0B131E] text-[#5A6B82] dark:text-[#94A3B8] hover:bg-[#F4F7FB] dark:hover:bg-[#1A2A3D]'
              }`}
            >
              {t(`settings.${bt}`)}
            </button>
          ))}
        </div>
        {confirmSwitch && (
          <div className="mt-3 rounded-xl bg-[#E6F2EB] dark:bg-[#1A2A3D] p-4 text-xs space-y-2 border border-[#DCE5EF] dark:border-[#22354B]">
            <p className="font-medium text-[#1C2736] dark:text-[#F1F5F9]">
              {t('settings.business_switch_confirm', { type: t(`settings.${confirmSwitch}`) })}
            </p>
            <div className="flex gap-2 pt-1">
              <button
                onClick={confirmBusinessTypeSwitch}
                className="rounded-xl bg-[#0B4228] hover:bg-[#062818] dark:bg-[#D4AF37] dark:hover:bg-[#E5C158] text-white dark:text-[#0B131E] font-bold px-4 py-2 text-xs shadow-sm"
              >
                {t('common.confirm')}
              </button>
              <button
                onClick={() => setConfirmSwitch(null)}
                className="rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] px-4 py-2 text-xs font-semibold hover:bg-[#F4F7FB] dark:hover:bg-[#1A2A3D]"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Company Profile */}
      <section className="rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-sm border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
          <Building className="w-4 h-4 text-[#0B4228] dark:text-[#D4AF37]" />
          <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">{t('settings.company_profile')}</h2>
        </div>
        <div className="space-y-3 text-xs">
          {['company_name', 'company_address', 'company_phone', 'company_gstin'].map((field) => (
            <div key={field}>
              <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">{t(`settings.${field}`)}</label>
              <input
                value={form[field] || ''}
                maxLength={field === 'company_gstin' ? 15 : undefined}
                placeholder={field === 'company_gstin' ? 'e.g. 33AGXPH5017M1Z0' : undefined}
                onChange={(e) => set(field, field === 'company_gstin' ? e.target.value.toUpperCase() : e.target.value)}
                className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] px-3.5 py-2 focus:ring-2 focus:ring-[#0B4228]/30 focus:border-[#0B4228] focus:outline-none"
              />
            </div>
          ))}
          <button
            onClick={() => save(form)}
            className="rounded-xl bg-[#0B4228] hover:bg-[#062818] dark:bg-[#D4AF37] dark:hover:bg-[#E5C158] text-white dark:text-[#0B131E] font-bold px-5 py-2.5 text-xs shadow-sm transition-colors"
          >
            {t('common.save')}
          </button>
        </div>
      </section>

      {/* Invoice Settings */}
      <section className="rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-sm border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
          <Receipt className="w-4 h-4 text-[#0B4228] dark:text-[#D4AF37]" />
          <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">{t('settings.invoice_settings')}</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">{t('settings.invoice_prefix')}</label>
            <input
              value={form.invoice_prefix || ''}
              onChange={(e) => set('invoice_prefix', e.target.value)}
              className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] px-3.5 py-2 focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">{t('settings.currency_symbol')}</label>
            <input
              value={form.currency_symbol || ''}
              onChange={(e) => set('currency_symbol', e.target.value)}
              className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] px-3.5 py-2 focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">{t('settings.low_stock_threshold')}</label>
            <input
              type="number"
              value={form.low_stock_threshold || 0}
              onChange={(e) => set('low_stock_threshold', e.target.value)}
              className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] px-3.5 py-2 focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
            />
          </div>
        </div>
        <button
          onClick={() => save(form)}
          className="rounded-xl bg-[#0B4228] hover:bg-[#062818] dark:bg-[#D4AF37] dark:hover:bg-[#E5C158] text-white dark:text-[#0B131E] font-bold px-5 py-2.5 text-xs shadow-sm transition-colors"
        >
          {t('common.save')}
        </button>
      </section>

      {/* Language & Theme Configuration */}
      <section className="rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-sm border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
          <Globe className="w-4 h-4 text-[#0B4228] dark:text-[#D4AF37]" />
          <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">
            {t('settings.language')} &amp; {t('settings.theme')}
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">Language</label>
            <select
              value={i18n.language}
              onChange={(e) => changeLanguage(e.target.value)}
              className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] px-3.5 py-2.5 focus:ring-1 focus:ring-[#0B4228]"
            >
              <option value="en">English (EN)</option>
              <option value="ta">தமிழ் (TA)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">Color Theme</label>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
              className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] px-3.5 py-2.5 focus:ring-1 focus:ring-[#0B4228]"
            >
              <option value="light">Light Mode (White + Royal Blue)</option>
              <option value="dark">Dark Mode (Deep Dark + Royal Blue)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Printer & Scanner Setup */}
      <section className="rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-sm border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
          <Printer className="w-4 h-4 text-[#0B4228] dark:text-[#D4AF37]" />
          <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">{t('settings.printer_scanner')}</h2>
        </div>
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">{t('settings.receipt_paper_width')}</label>
            <select
              value={form.receipt_paper_width || '80mm'}
              onChange={(e) => set('receipt_paper_width', e.target.value)}
              className="w-44 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] px-3.5 py-2 focus:ring-1 focus:ring-[#0B4228]"
            >
              <option value="58mm">{t('settings.paper_58mm')}</option>
              <option value="80mm">{t('settings.paper_80mm')}</option>
              <option value="a5">{t('settings.paper_a5')}</option>
            </select>
          </div>
          <label className="flex items-center gap-2 font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={!!Number(form.auto_print_on_sale)}
              onChange={(e) => set('auto_print_on_sale', e.target.checked ? 1 : 0)}
              className="rounded accent-[#0B4228]"
            />
            <span>{t('settings.auto_print')}</span>
          </label>
          <div>
            <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">{t('settings.barcode_scanner_mode')}</label>
            <select
              value={form.barcode_scanner_mode || 'keyboard_wedge'}
              onChange={(e) => set('barcode_scanner_mode', e.target.value)}
              className="w-64 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] px-3.5 py-2 focus:ring-1 focus:ring-[#0B4228]"
            >
              <option value="keyboard_wedge">{t('settings.scanner_keyboard')}</option>
              <option value="camera">{t('settings.scanner_camera')}</option>
            </select>
            <p className="mt-1 text-[11px] text-[#5A6B82] dark:text-[#94A3B8]">
              {t('settings.scanner_hint')}
            </p>
          </div>
          <button
            onClick={() => save(form)}
            className="rounded-xl bg-[#0B4228] hover:bg-[#062818] dark:bg-[#D4AF37] dark:hover:bg-[#E5C158] text-white dark:text-[#0B131E] font-bold px-5 py-2.5 text-xs shadow-sm transition-colors"
          >
            {t('common.save')}
          </button>
        </div>
      </section>

      {/* Offline Sync & Outbox */}
      <section className="rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-sm border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-[#0B4228] dark:text-[#D4AF37]" />
            <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">{t('settings.offline_sync')}</h2>
          </div>
          <button
            onClick={() => syncNow({ silent: true })}
            disabled={syncStatus?.syncing || !syncStatus?.online}
            className="rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#0B131E] px-3.5 py-1.5 text-xs font-bold text-[#0B4228] dark:text-[#D4AF37] hover:bg-[#E6F2EB] dark:hover:bg-[#1A2A3D] disabled:opacity-50 transition-colors shadow-sm"
          >
            {syncStatus?.syncing ? t('sync.syncing') : t('sync.sync_now')}
          </button>
        </div>
        <div className="text-xs text-[#5A6B82] dark:text-[#94A3B8]">
          {t('sync.last_synced')}: {syncStatus?.lastSyncAt ? new Date(syncStatus.lastSyncAt).toLocaleString() : t('sync.never')}
        </div>

        {outbox.length === 0 ? (
          <div className="text-xs text-[#5A6B82] dark:text-[#94A3B8] italic">{t('settings.no_queued_changes')}</div>
        ) : (
          <div className="space-y-2">
            {outbox.map((item) => (
              <div
                key={item.client_id}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs ${
                  item.status === 'failed'
                    ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/20'
                    : 'border-[#DCE5EF] dark:border-[#22354B] bg-[#E6F2EB]/60 dark:bg-[#1A2A3D]'
                }`}
              >
                <div>
                  <div className="font-bold text-[#1C2736] dark:text-[#F1F5F9] capitalize">{item.type} &middot; {item.status}</div>
                  <div className="text-[10px] text-[#5A6B82] dark:text-[#94A3B8]">{new Date(item.created_at).toLocaleString()}</div>
                  {item.error && <div className="mt-0.5 text-red-500 font-semibold">{item.error}</div>}
                </div>
                <div className="flex gap-2">
                  {item.status === 'failed' && (
                    <button onClick={() => retryItem(item.client_id)} className="text-[#0B4228] dark:text-[#D4AF37] font-bold hover:underline">{t('common.retry')}</button>
                  )}
                  <button onClick={() => discardItem(item.client_id)} className="text-red-500 font-bold hover:underline">{t('common.discard')}</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      </>
      )}
    </div>
  );
}
