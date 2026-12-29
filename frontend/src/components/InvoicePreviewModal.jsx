import { useTranslation } from 'react-i18next';
import { formatCurrency } from '../utils/currency';
import { Printer, Share2, X, Check, Copy, MessageCircle, FileText } from 'lucide-react';
import { useState, useMemo } from 'react';
import { buildA4TaxInvoiceHtml, buildAdditionalBillHtml } from '../print/a4Templates';

/**
 * InvoicePreviewModal
 * Displays the exact thermal receipt print template in a clean preview modal with:
 * - Print action (triggers window.print or iframe print)
 * - Share action (WhatsApp / Web Share API / Copy text)
 * - Close action
 */
export default function InvoicePreviewModal({ invoice, settings, onClose }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [paperSize, setPaperSize] = useState('a5'); // 'a5' | 'a4' | 'thermal'
  const currency = settings?.currency_symbol || '₹';

  const a4PreviewHtml = useMemo(
    () => (invoice && paperSize === 'a4' ? buildA4TaxInvoiceHtml(invoice, settings) : ''),
    [paperSize, invoice, settings]
  );

  if (!invoice) return null;

  const printHtmlDocument = (html) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();

    setTimeout(() => {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      setTimeout(() => {
        document.body.removeChild(iframe);
      }, 1000);
    }, 300);
  };

  const handlePrintAdditionalBill = () => {
    const html = buildAdditionalBillHtml(invoice, settings);
    printHtmlDocument(html);
  };

  const handlePrint = () => {
    if (paperSize === 'a4') {
      printHtmlDocument(buildA4TaxInvoiceHtml(invoice, settings));
      return;
    }

    const printContent = document.getElementById('printable-receipt-template');
    if (!printContent) return;

    let pageCss = '@page { margin: 0; size: 80mm auto; } body { font-family: monospace; width: 300px; margin: 0 auto; padding: 12px; }';
    if (paperSize === 'a5') {
      pageCss = '@page { margin: 10mm; size: A5 landscape; } body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; width: 100%; max-width: 580px; margin: 0 auto; padding: 15px; font-size: 12px; } h2 { font-size: 20px; } table { font-size: 11px; }';
    }

    printHtmlDocument(`
      <html>
        <head>
          <title>${invoice.invoice_no || 'Receipt'}</title>
          <style>
            ${pageCss}
            h2 { text-align: center; margin: 0 0 4px; font-weight: bold; }
            .center { text-align: center; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            th, td { padding: 4px 2px; }
            .totals td { font-weight: bold; }
            hr { border: none; border-top: 1px dashed #000; margin: 8px 0; }
          </style>
        </head>
        <body>
          ${printContent.innerHTML}
        </body>
      </html>
    `);
  };

  const generateReceiptText = () => {
    const lineItems = (invoice.items || [])
      .map((it) => `${it.product_name_snapshot || it.product_name} x ${it.qty} = ${formatCurrency(it.line_total || it.unit_price * it.qty, currency)}`)
      .join('\n');

    return `🧾 *${settings?.company_name || 'Universal POS'}*\n` +
      `${settings?.company_address || ''}\n` +
      `--------------------------------\n` +
      `Invoice: ${invoice.invoice_no}\n` +
      `Date: ${new Date(invoice.created_at || Date.now()).toLocaleString()}\n` +
      `Customer: ${invoice.customer_name || 'Walk-in Customer'}\n` +
      `--------------------------------\n` +
      `${lineItems}\n` +
      `--------------------------------\n` +
      `Subtotal: ${formatCurrency(invoice.subtotal, currency)}\n` +
      (invoice.discount_amount ? `Discount: -${formatCurrency(invoice.discount_amount, currency)}\n` : '') +
      (invoice.tax_amount ? `Tax: ${formatCurrency(invoice.tax_amount, currency)}\n` : '') +
      `*Grand Total: ${formatCurrency(invoice.grand_total, currency)}*\n` +
      `--------------------------------\n` +
      `Thank you for shopping with us!`;
  };

  const handleShare = async () => {
    const text = generateReceiptText();
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Receipt ${invoice.invoice_no}`,
          text: text,
        });
        return;
      } catch (err) {
        // Fallback to clipboard if share was cancelled or failed
      }
    }

    // Try WhatsApp web share or copy text
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in font-sans">
      <div className={`water-glass-card ${paperSize === 'a4' ? 'max-w-2xl' : 'max-w-sm'} w-full p-5 rounded-3xl relative shadow-2xl space-y-4 transition-all`}>
        {/* Header bar */}
        <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
          <div>
            <h3 className="font-bold text-sm text-[#1C2736] dark:text-[#F1F5F9]">
              Invoice Preview
            </h3>
            <span className="text-[10px] text-[#5A6B82] dark:text-[#94A3B8]">
              Format: {paperSize.toUpperCase()}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-[#DCE5EF] dark:border-[#22354B] p-0.5 bg-[#F4F7FB] dark:bg-[#0B131E] text-[10px]">
              {['thermal', 'a4', 'a5'].map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setPaperSize(size)}
                  className={`px-2 py-0.5 rounded capitalize font-bold transition-all ${
                    paperSize === size
                      ? 'bg-[#0B4228] text-white dark:bg-[#D4AF37] dark:text-[#0B131E] shadow-2xs'
                      : 'text-[#5A6B82] hover:text-[#1C2736]'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>
            <button
              onClick={onClose}
              className="p-1 rounded-full text-[#5A6B82] hover:text-black dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Preview View */}
        <div className="max-h-[60vh] overflow-y-auto pr-1">
          {paperSize === 'a4' ? (
            <iframe
              title="A4 Tax Invoice Preview"
              srcDoc={a4PreviewHtml}
              className="w-full h-[55vh] bg-white rounded-xl border border-[#DCE5EF] shadow-inner"
            />
          ) : (
          <div
            id="printable-receipt-template"
            className="bg-white text-black p-5 rounded-xl border-2 border-[#5D4037]/30 font-sans text-xs shadow-inner space-y-3"
          >
            {/* A5 Luxury Header with Logo */}
            <div className="bg-[#0B3D2E] text-white p-3.5 rounded-xl flex items-center justify-between gap-3 border-b-2 border-[#D4AF37]">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-full bg-[#062115] border-2 border-[#D4AF37] flex items-center justify-center font-serif font-bold text-[#F5E18E] text-sm flex-shrink-0">
                  UF
                </div>
                <div>
                  <h2 className="font-black text-sm tracking-wide text-[#F5E18E] !text-left !m-0">
                    {settings?.company_name || 'UMAR FURNITURE MANUFACTURING'}
                  </h2>
                  <div className="text-[10px] text-white/85">
                    {settings?.company_address || 'Seven Hills Nagar, Thandalam, Kundrathur, Chennai - 600069'}
                  </div>
                  <div className="text-[10px] text-[#F5E18E]/90 font-semibold">
                    Ph: {settings?.company_phone || '76959 84435 / 83445 55561'}
                  </div>
                </div>
              </div>
              <div className="text-right text-[10px]">
                <div className="font-black uppercase tracking-wider text-[#F5E18E]">TAX INVOICE</div>
                <div className="font-mono font-bold text-white">{invoice.invoice_no}</div>
              </div>
            </div>

            <hr className="my-2 border-t border-dashed border-black" />

            <div className="space-y-0.5 text-[11px]">
              <div>
                {t('receipt.invoice_label')}: {invoice.invoice_no}
              </div>
              <div>
                {t('common.date')}: {new Date(invoice.created_at || Date.now()).toLocaleString()}
              </div>
              {invoice.customer_name && (
                <div>
                  {t('pos.customer')}: {invoice.customer_name}
                </div>
              )}
            </div>

            <hr className="my-2 border-t border-dashed border-black" />

            <table className="w-full text-[11px]">
              <thead>
                <tr className="border-b border-dashed border-black">
                  <th className="text-left py-1">{t('receipt.item')}</th>
                  <th className="text-right py-1">{t('pos.qty')}</th>
                  <th className="text-right py-1">{t('pos.price')}</th>
                  <th className="text-right py-1">{t('common.total')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dotted divide-neutral-300">
                {(invoice.items || []).map((it, idx) => (
                  <tr key={idx}>
                    <td className="py-1 pr-1 max-w-[120px] truncate">
                      {it.product_name_snapshot || it.product_name}
                    </td>
                    <td className="text-right py-1">{it.qty}</td>
                    <td className="text-right py-1">{formatCurrency(it.unit_price, currency)}</td>
                    <td className="text-right py-1 font-bold">
                      {formatCurrency(it.line_total || it.unit_price * it.qty, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <hr className="my-2 border-t border-dashed border-black" />

            <table className="w-full text-[11px] font-semibold">
              <tbody>
                <tr>
                  <td>{t('pos.subtotal')}</td>
                  <td className="text-right">{formatCurrency(invoice.subtotal, currency)}</td>
                </tr>
                {Number(invoice.discount_amount || 0) > 0 && (
                  <tr>
                    <td>{t('pos.discount')}</td>
                    <td className="text-right">-{formatCurrency(invoice.discount_amount, currency)}</td>
                  </tr>
                )}
                {Number(invoice.tax_amount || 0) > 0 && (
                  <tr>
                    <td>{t('pos.tax')}</td>
                    <td className="text-right">{formatCurrency(invoice.tax_amount, currency)}</td>
                  </tr>
                )}
                <tr className="text-sm font-black border-t border-dashed border-black pt-1">
                  <td className="pt-1">{t('pos.grand_total')}</td>
                  <td className="text-right pt-1">{formatCurrency(invoice.grand_total, currency)}</td>
                </tr>
                {Number(invoice.advance_amount || 0) > 0 && (
                  <tr className="text-[11px] font-bold text-emerald-700">
                    <td>{t('pos.advance_paid')}</td>
                    <td className="text-right">{formatCurrency(invoice.advance_amount, currency)}</td>
                  </tr>
                )}
                {((Array.isArray(invoice.advance_payments) && invoice.advance_payments.length > 0) ||
                  (Array.isArray(invoice.payments) && invoice.payments.length > 0)) && (
                  <>
                    <tr className="border-t border-dotted border-neutral-300">
                      <td colSpan={2} className="pt-1.5 text-[10px] font-bold uppercase text-neutral-600">
                        {t('pos.payment_breakdown')}
                      </td>
                    </tr>
                    {(invoice.advance_payments || []).map((p, idx) => (
                      <tr key={`adv-${idx}`} className="text-[10px] font-normal">
                        <td>
                          {p.method_name || p.code || p.payment_method} ({t('pos.advance_short')})
                          {p.account_name ? ` — ${p.account_name}` : ''}
                        </td>
                        <td className="text-right font-semibold">{formatCurrency(p.amount, currency)}</td>
                      </tr>
                    ))}
                    {(invoice.payments || []).map((p, idx) => (
                      <tr key={idx} className="text-[10px] font-normal">
                        <td>
                          {p.method_name || p.code || p.payment_method}
                          {Number(p.is_advance) === 1 ? ` (${t('pos.advance_short')})` : ''}
                          {p.account_name ? ` — ${p.account_name}` : ''}
                        </td>
                        <td className="text-right font-semibold">{formatCurrency(p.amount, currency)}</td>
                      </tr>
                    ))}
                  </>
                )}
                {Number(invoice.balance_amount || 0) > 0 && (
                  <tr className="text-[11px] font-bold text-rose-700">
                    <td>{t('pos.balance_due')}</td>
                    <td className="text-right">{formatCurrency(invoice.balance_amount, currency)}</td>
                  </tr>
                )}
              </tbody>
            </table>

            {invoice.slogan && (
              <>
                <hr className="my-2 border-t border-dashed border-black" />
                <div className="text-center italic text-[11px]">"{invoice.slogan}"</div>
              </>
            )}

            <hr className="my-2 border-t border-dashed border-black" />
            <div className="text-center text-[10px] font-semibold">
              3 Years Warranty • Bajaj Finserv EMI Available
            </div>
            <div className="text-center text-[11px] font-medium pt-0.5">
              {t('receipt.thank_you')}
            </div>
          </div>
          )}
        </div>

        {/* Action Buttons: Print, WhatsApp, Share, Close */}
        <div className="space-y-2 pt-1">
          <div className="grid grid-cols-3 gap-2">
            {/* Print Button */}
            <button
              type="button"
              onClick={handlePrint}
              className="btn-luminous-blue py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-all"
            >
              <Printer className="w-4 h-4" />
              <span>{t('common.print')}</span>
            </button>

            {/* WhatsApp Image Share Button */}
            <button
              type="button"
              onClick={async () => {
                const items = invoice.items || [];
                const width = 420;
                const height = 280 + items.length * 26;
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, width, height);

                ctx.fillStyle = '#0B3D2E';
                ctx.fillRect(0, 0, width, 64);
                ctx.fillStyle = '#F5E18E';
                ctx.font = 'bold 16px Arial';
                ctx.textAlign = 'center';
                ctx.fillText(settings?.company_name || 'UMAR FURNITURE MANUFACTURING', width / 2, 28);
                ctx.fillStyle = '#FFFFFF';
                ctx.font = '11px Arial';
                ctx.fillText(settings?.company_phone || '76959 84435 / 83445 55561', width / 2, 48);

                ctx.textAlign = 'left';
                ctx.fillStyle = '#111827';
                ctx.font = 'bold 12px monospace';
                ctx.fillText(`Invoice: ${invoice.invoice_no}`, 20, 90);
                ctx.font = '11px monospace';
                ctx.fillText(`Date: ${new Date(invoice.created_at || Date.now()).toLocaleString()}`, 20, 108);
                ctx.fillText(`Customer: ${invoice.customer_name || 'Walk-in'}`, 20, 126);

                ctx.strokeStyle = '#CBD5E1';
                ctx.beginPath();
                ctx.moveTo(20, 140);
                ctx.lineTo(width - 20, 140);
                ctx.stroke();

                let y = 162;
                ctx.font = 'bold 11px monospace';
                ctx.fillText('Item', 20, y);
                ctx.textAlign = 'right';
                ctx.fillText('Qty x Rate = Total', width - 20, y);
                y += 18;

                ctx.font = '11px monospace';
                items.forEach((it) => {
                  ctx.textAlign = 'left';
                  const name = String(it.product_name_snapshot || it.product_name || '').slice(0, 22);
                  ctx.fillText(name, 20, y);
                  ctx.textAlign = 'right';
                  ctx.fillText(`${it.qty} x ${Number(it.unit_price).toFixed(0)} = ${formatCurrency(it.line_total || it.unit_price * it.qty, currency)}`, width - 20, y);
                  y += 24;
                });

                ctx.strokeStyle = '#0B3D2E';
                ctx.beginPath();
                ctx.moveTo(20, y);
                ctx.lineTo(width - 20, y);
                ctx.stroke();
                y += 24;

                ctx.textAlign = 'left';
                ctx.font = 'bold 15px Arial';
                ctx.fillStyle = '#0B3D2E';
                ctx.fillText('GRAND TOTAL:', 20, y);
                ctx.textAlign = 'right';
                ctx.fillText(formatCurrency(invoice.grand_total, currency), width - 20, y);

                ctx.textAlign = 'center';
                ctx.fillStyle = '#5D4037';
                ctx.font = '11px Arial';
                ctx.fillText('3 Years Warranty • Thank you for shopping!', width / 2, y + 32);

                canvas.toBlob(async (blob) => {
                  if (!blob) return;
                  const file = new File([blob], `${invoice.invoice_no || 'invoice'}.png`, { type: 'image/png' });
                  const phone = (invoice.customer_phone || '').replace(/\D/g, '');
                  const waPhone = phone ? (phone.length === 10 ? '91' + phone : phone) : '';
                  const msg = `*${settings?.company_name || 'UMAR FURNITURE MANUFACTURING'}*\nInvoice: *${invoice.invoice_no}*\nGrand Total: *${formatCurrency(invoice.grand_total, currency)}*`;

                  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
                  if (!waPhone && isMobile && navigator.canShare && navigator.canShare({ files: [file] })) {
                    try {
                      await navigator.share({ files: [file], title: invoice.invoice_no, text: msg });
                      return;
                    } catch {}
                  }

                  try {
                    if (navigator.clipboard && window.ClipboardItem) {
                      navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]).catch(() => {});
                    }
                  } catch {}
                  const dlUrl = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = dlUrl;
                  a.download = `${invoice.invoice_no || 'invoice'}.png`;
                  a.click();
                  URL.revokeObjectURL(dlUrl);
                  const waUrl = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
                  window.open(waUrl, '_blank');
                }, 'image/png');
              }}
              className="py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp</span>
            </button>

            {/* Share Button */}
            <button
              type="button"
              onClick={handleShare}
              className="py-2.5 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#1A2A3D] text-[#0B4228] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span className="text-emerald-600">Copied!</span>
                </>
              ) : (
                <>
                  <Share2 className="w-4 h-4" />
                  <span>Share</span>
                </>
              )}
            </button>
          </div>

          {/* Optional Additional Bill (e-Way Bill Layout — printed only on explicit click) */}
          <button
            type="button"
            onClick={handlePrintAdditionalBill}
            className="w-full py-2 rounded-xl border border-[#0B4228]/30 dark:border-[#D4AF37]/40 bg-[#F4F7FB] dark:bg-[#121E2C] text-[#0B4228] dark:text-[#D4AF37] hover:bg-[#E6F2EB] dark:hover:bg-[#1A2A3D] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Print Additional Bill</span>
          </button>

          {/* Close Button */}
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 rounded-xl text-xs font-semibold text-[#5A6B82] hover:text-[#1C2736] dark:hover:text-[#F1F5F9] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
