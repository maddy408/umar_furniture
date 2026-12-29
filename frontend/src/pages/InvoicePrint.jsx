import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../config/api';
import { formatCurrency } from '../utils/currency';
import { Printer } from 'lucide-react';

export default function InvoicePrint() {
  const { t } = useTranslation();
  const { id } = useParams();
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get(`/invoices/${id}/print`).then(({ data }) => setData(data));
  }, [id]);

  if (!data) return <div className="p-8 text-center text-sm font-medium text-[#5A6B82] dark:text-[#94A3B8]">{t('common.loading')}</div>;
  const { invoice, settings } = data;
  const currency = settings?.currency_symbol || '₹';

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#0B131E] py-10 px-4 font-sans">
      <div className="mx-auto max-w-sm bg-white p-6 rounded-2xl shadow-lg border border-[#DCE5EF] font-mono text-sm text-[#1C2736]">
        <h2 className="text-center text-lg font-bold tracking-tight">{settings.company_name}</h2>
        <div className="text-center text-xs text-[#5A6B82]">{settings.company_address}</div>
        <hr className="my-3 border-dashed border-[#DCE5EF]" />
        <div className="text-xs text-[#5A6B82]">{t('receipt.invoice_label')}: <span className="font-bold text-[#1C2736]">{invoice.invoice_no}</span></div>
        <div className="text-xs text-[#5A6B82]">{t('common.date')}: {new Date(invoice.created_at).toLocaleString()}</div>
        {invoice.customer_name && <div className="text-xs text-[#5A6B82]">{t('pos.customer')}: <span className="font-semibold text-[#1C2736]">{invoice.customer_name}</span></div>}
        <hr className="my-3 border-dashed border-[#DCE5EF]" />
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-[#DCE5EF] pb-1"><th className="text-left py-1">{t('receipt.item')}</th><th className="py-1">{t('pos.qty')}</th><th className="text-right py-1">{t('pos.price')}</th><th className="text-right py-1">{t('common.total')}</th></tr>
          </thead>
          <tbody className="divide-y divide-[#DCE5EF]/50">
            {invoice.items.map((it) => (
              <tr key={it.id}>
                <td className="py-1.5">{it.product_name_snapshot}</td>
                <td className="text-center py-1.5">{it.qty}</td>
                <td className="text-right py-1.5">{formatCurrency(it.unit_price, currency)}</td>
                <td className="text-right font-bold py-1.5">{formatCurrency(it.line_total, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <hr className="my-3 border-dashed border-[#DCE5EF]" />
        <div className="flex justify-between font-black text-base pt-1">
          <span>{t('pos.grand_total')}</span>
          <span className="text-[#0B4228]">{formatCurrency(invoice.grand_total, currency)}</span>
        </div>
        {Number(invoice.advance_amount || 0) > 0 && (
          <div className="flex justify-between text-xs font-bold text-emerald-700 pt-1">
            <span>{t('pos.advance_paid')}</span>
            <span>{formatCurrency(invoice.advance_amount, currency)}</span>
          </div>
        )}
        {((Array.isArray(invoice.advance_payments) && invoice.advance_payments.length > 0) ||
          (Array.isArray(invoice.payments) && invoice.payments.length > 0)) && (
          <div className="mt-2 pt-2 border-t border-dashed border-[#DCE5EF] text-xs space-y-0.5">
            <div className="text-[10px] font-bold uppercase text-[#5A6B82]">{t('pos.payment_breakdown')}</div>
            {(invoice.advance_payments || []).map((p, idx) => (
              <div key={`adv-${idx}`} className="flex justify-between text-[#1C2736]">
                <span>
                  {p.method_name || p.code || p.payment_method} ({t('pos.advance_short')})
                  {p.account_name ? ` — ${p.account_name}` : ''}
                </span>
                <span className="font-semibold">{formatCurrency(p.amount, currency)}</span>
              </div>
            ))}
            {(invoice.payments || []).map((p, idx) => (
              <div key={idx} className="flex justify-between text-[#1C2736]">
                <span>
                  {p.method_name || p.code || p.payment_method}
                  {Number(p.is_advance) === 1 ? ` (${t('pos.advance_short')})` : ''}
                  {p.account_name ? ` — ${p.account_name}` : ''}
                </span>
                <span className="font-semibold">{formatCurrency(p.amount, currency)}</span>
              </div>
            ))}
          </div>
        )}
        {Number(invoice.balance_amount || 0) > 0 && (
          <div className="flex justify-between text-xs font-bold text-rose-600 pt-1">
            <span>{t('pos.balance_due')}</span>
            <span>{formatCurrency(invoice.balance_amount, currency)}</span>
          </div>
        )}
        <button
          onClick={() => window.print()}
          className="mt-6 w-full rounded-xl bg-[#0B4228] hover:bg-[#062818] py-2.5 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-colors print:hidden"
        >
          <Printer className="w-4 h-4" />
          <span>{t('common.print')}</span>
        </button>
      </div>
    </div>
  );
}
