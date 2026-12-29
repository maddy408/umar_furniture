import { getBankAccounts } from '../utils/bankAccounts.js';

const GST_STATE_CODES = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
};

function esc(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtNum(n, decimals = 2) {
  return Number(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtDate(val) {
  const d = val ? new Date(val) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dd = String(d.getDate()).padStart(2, '0');
  const mmm = months[d.getMonth()];
  const yy = String(d.getFullYear()).slice(-2);
  return `${dd}-${mmm}-${yy}`;
}

function fmtDateTime(val) {
  const d = val ? new Date(val) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return `${fmtDate(d)} ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}`;
}

function stateFromGstin(gstin) {
  if (!gstin || typeof gstin !== 'string' || gstin.trim().length < 2) return null;
  const code = gstin.trim().slice(0, 2);
  const name = GST_STATE_CODES[code];
  return name ? { code, name } : null;
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n) {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`.trim();
}

function intToIndianWords(num) {
  const n = Math.floor(Math.abs(Number(num) || 0));
  if (n === 0) return 'Zero';
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const hundred = Math.floor((n % 1000) / 100);
  const rest = n % 100;
  const parts = [];
  if (crore) parts.push(`${intToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rest) parts.push(twoDigitsToWords(rest));
  return parts.join(' ').trim();
}

export function amountToIndianWords(amount) {
  const val = Math.round((Number(amount) || 0) * 100) / 100;
  const rupees = Math.floor(val);
  const paise = Math.round((val - rupees) * 100);
  const rWords = intToIndianWords(rupees);
  if (paise > 0) {
    return `INR ${rWords} and ${intToIndianWords(paise)} paise Only`;
  }
  return `INR ${rWords} Only`;
}

function getAvailableBankDetails(settings) {
  if (settings?.bank_name || settings?.bank_account_no) {
    return {
      bankName: settings.bank_name || '',
      accountNo: settings.bank_account_no || '',
      branchIfsc: [settings.bank_branch, settings.bank_ifsc].filter(Boolean).join(' & '),
    };
  }
  const accounts = getBankAccounts();
  const realBank = accounts.find(
    (a) => a.id !== 'office_cash' && a.account_number !== 'CASH-001' && (a.bank_name || a.account_number)
  );
  if (!realBank) return null;
  return {
    bankName: realBank.bank_name || realBank.account_name || '',
    accountNo: realBank.account_number || '',
    branchIfsc: [realBank.branch, realBank.ifsc_code].filter(Boolean).join(' & '),
  };
}

/**
 * Extracts normalized seller, buyer, line-item, tax-split (CGST/SGST vs IGST),
 * HSN summary, and optional metadata from an existing invoice + settings object.
 */
function prepareInvoiceData(invoice, settings) {
  const sellerName = settings?.company_name || '';
  const sellerAddress = settings?.company_address || '';
  const sellerPhone = settings?.company_phone || '';
  const sellerGstin = settings?.company_gstin || '';
  const sellerState = stateFromGstin(sellerGstin);

  const buyerName = invoice.customer_name || 'Walk-in Customer';
  const buyerAddress = invoice.customer_address || '';
  const buyerPhone = invoice.customer_phone || '';
  const buyerGstin = invoice.customer_gstin || '';
  const buyerState = stateFromGstin(buyerGstin);

  const isInterState = Boolean(
    sellerState && buyerState && sellerState.code !== buyerState.code
  );

  const hasExplicitInvoiceTax = invoice.tax_amount !== null && invoice.tax_amount !== undefined;
  const invoiceTaxExplicitZero = hasExplicitInvoiceTax && Number(invoice.tax_amount) === 0;

  const rawItems = invoice.items || [];
  let sumTaxable = 0;
  let sumTax = 0;
  let sumQty = 0;

  const items = rawItems.map((it, idx) => {
    const qty = Number(it.qty || 0);
    const rate = Number(it.unit_price || 0);
    const lineTax = Number(it.tax_amount || 0);
    const lineDiscount = Number(it.discount_amount || 0);
    const rawLineTotal = Number(it.line_total ?? qty * rate);
    // Taxable value = line base minus discount (if tax was added on top)
    const taxable = Math.max(0, Math.round((qty * rate - lineDiscount) * 100) / 100);
    // Never invent item/HSN tax from product master rate when the saved invoice has tax_amount = 0
    const taxRate = invoiceTaxExplicitZero ? 0 : Number(it.tax_percent || 0);
    const effectiveTax = invoiceTaxExplicitZero
      ? 0
      : (lineTax > 0 ? lineTax : (taxRate > 0 ? Math.round((taxable * taxRate) / 100 * 100) / 100 : 0));

    sumTaxable += taxable;
    sumTax += effectiveTax;
    sumQty += qty;

    const unit = it.unit_code || it.unit || '';
    const addonsText = Array.isArray(it.addons) && it.addons.length > 0
      ? it.addons.map((a) => a.name).filter(Boolean).join(', ')
      : '';

    return {
      slNo: idx + 1,
      name: it.product_name_snapshot || it.product_name || 'Item',
      subDesc: addonsText,
      hsn: it.hsn_code || '',
      qty,
      unit,
      rate,
      taxRate,
      taxable,
      taxAmount: effectiveTax,
      lineTotal: rawLineTotal,
    };
  });

  const subtotal = Number(invoice.subtotal ?? sumTaxable);
  const discountAmount = Number(invoice.discount_amount || 0);
  const taxAmount = Number(invoice.tax_amount ?? sumTax);
  const grandTotal = Number(invoice.grand_total || 0);

  const computedBeforeRound = Math.round((subtotal - discountAmount + taxAmount) * 100) / 100;
  const roundOff = Math.round((grandTotal - computedBeforeRound) * 100) / 100;

  // Group HSN/SAC summary
  const hsnMap = new Map();
  items.forEach((it) => {
    const key = `${it.hsn || '—'}__${it.taxRate}`;
    const prev = hsnMap.get(key) || {
      hsn: it.hsn || '—',
      taxRate: it.taxRate,
      taxableValue: 0,
      taxAmount: 0,
    };
    prev.taxableValue += it.taxable;
    prev.taxAmount += it.taxAmount;
    hsnMap.set(key, prev);
  });

  // Reconcile HSN tax total with invoice-level taxAmount if item-level tax wasn't stored
  const hsnRows = Array.from(hsnMap.values());
  const hsnTaxSum = hsnRows.reduce((s, r) => s + r.taxAmount, 0);
  if (taxAmount > 0 && hsnTaxSum === 0 && sumTaxable > 0) {
    hsnRows.forEach((r) => {
      const share = r.taxableValue / sumTaxable;
      r.taxAmount = Math.round(taxAmount * share * 100) / 100;
      if (r.taxRate === 0 && r.taxableValue > 0) {
        r.taxRate = Math.round((r.taxAmount / r.taxableValue) * 100 * 100) / 100;
      }
    });
  }

  const currency = settings?.currency_symbol || '₹';
  const allPays = [
    ...(Array.isArray(invoice.advance_payments)
      ? invoice.advance_payments.map((p) => ({ ...p, _adv: true }))
      : []),
    ...(Array.isArray(invoice.payments) ? invoice.payments : []),
  ];
  const paymentTerms = allPays.length > 0
    ? allPays
        .map((p) => {
          const base = p.method_name || p.code || p.payment_method;
          const bankTag = p.account_name ? ` [${p.account_name}]` : '';
          const advTag = p._adv || Number(p.is_advance) === 1 ? ' (Advance)' : '';
          const label = `${base}${advTag}${bankTag}`;
          return allPays.length > 1 && p.amount != null
            ? `${label} (${currency}${Number(p.amount).toFixed(2)})`
            : label;
        })
        .filter(Boolean)
        .join(' + ')
    : (invoice.payment_method || '');

  const unitSummary = (() => {
    const units = [...new Set(items.map((i) => i.unit).filter(Boolean))];
    return units.length === 1 ? ` ${units[0]}` : '';
  })();

  const bank = getAvailableBankDetails(settings);

  return {
    sellerName,
    sellerAddress,
    sellerPhone,
    sellerGstin,
    sellerState,
    buyerName,
    buyerAddress,
    buyerPhone,
    buyerGstin,
    buyerState,
    isInterState,
    items,
    hsnRows,
    subtotal,
    discountAmount,
    taxAmount,
    roundOff,
    grandTotal,
    sumQty,
    unitSummary,
    paymentTerms,
    bank,
    currency: settings?.currency_symbol || '₹',
  };
}

function renderPartyKvRow(label, value, boldVal = false) {
  return `<div class="party-kv"><span class="party-k">${esc(label)}</span><span class="party-c">:</span><span class="party-v ${boldVal ? 'bold' : ''}">${esc(value)}</span></div>`;
}

function renderPartyAndMetaSection(invoice, data, showIrnBlock) {
  const irnHtml = showIrnBlock && (invoice.irn || invoice.ack_no || invoice.ack_date || invoice.signed_qr_code)
    ? `
      <div class="irn-row">
        <div class="irn-details">
          ${invoice.irn ? `<div><span class="lbl">IRN</span> : ${esc(invoice.irn)}</div>` : ''}
          ${invoice.ack_no ? `<div><span class="lbl">Ack No.</span> : ${esc(invoice.ack_no)}</div>` : ''}
          ${invoice.ack_date ? `<div><span class="lbl">Ack Date</span> : ${esc(invoice.ack_date)}</div>` : ''}
        </div>
        ${invoice.signed_qr_code ? `<div class="irn-qr"><img src="${esc(invoice.signed_qr_code)}" alt="e-Invoice QR" /></div>` : ''}
      </div>`
    : '';

  const sellerBlock = `
    <div class="party-block-compact">
      <div class="party-name">${esc(data.sellerName)}</div>
      ${data.sellerAddress ? `<div>${esc(data.sellerAddress)}</div>` : ''}
      ${data.sellerPhone ? `<div>MOB: ${esc(data.sellerPhone)}</div>` : ''}
      ${data.sellerGstin ? renderPartyKvRow('GSTIN/UIN', data.sellerGstin) : ''}
      ${data.sellerState ? renderPartyKvRow('State Name', `${data.sellerState.name}, Code : ${data.sellerState.code}`) : ''}
    </div>`;

  const consigneeBlock = `
    <div class="party-block-compact party-block-sep">
      <div class="party-sub-lbl">Consignee (Ship to)</div>
      <div class="party-name">${esc(data.buyerName)}</div>
      ${data.buyerAddress ? `<div>${esc(data.buyerAddress)}</div>` : ''}
      ${data.buyerPhone ? `<div>MOB : ${esc(data.buyerPhone)}</div>` : ''}
      ${data.buyerGstin ? renderPartyKvRow('GSTIN/UIN', data.buyerGstin) : ''}
      ${data.buyerState ? renderPartyKvRow('State Name', `${data.buyerState.name}, Code : ${data.buyerState.code}`) : ''}
    </div>`;

  const buyerBlock = `
    <div class="party-block-compact party-block-sep">
      <div class="party-sub-lbl">Buyer (Bill to)</div>
      <div class="party-name">${esc(data.buyerName)}</div>
      ${data.buyerAddress ? `<div>${esc(data.buyerAddress)}</div>` : ''}
      ${data.buyerPhone ? `<div>MOB : ${esc(data.buyerPhone)}</div>` : ''}
      ${data.buyerGstin ? renderPartyKvRow('GSTIN/UIN', data.buyerGstin) : ''}
      ${data.buyerState ? renderPartyKvRow('State Name', `${data.buyerState.name}, Code : ${data.buyerState.code}`) : ''}
    </div>`;

  const extraMetaRows = (invoice.delivery_date || invoice.slogan)
    ? `
      <tr>
        <td class="meta-cell">
          <div class="meta-lbl">Delivery Date</div>
          <div class="meta-val">${invoice.delivery_date ? esc(fmtDate(invoice.delivery_date)) : '—'}</div>
        </td>
        <td class="meta-cell">
          <div class="meta-lbl">Other References</div>
          <div class="meta-val">${esc(invoice.slogan || '—')}</div>
        </td>
      </tr>`
    : '';

  const metaGridHtml = `
    <tr>
      <td class="meta-cell">
        <div class="meta-lbl">Invoice No.</div>
        <div class="meta-val">${esc(invoice.invoice_no || '')}</div>
      </td>
      <td class="meta-cell">
        <div class="meta-lbl">Dated</div>
        <div class="meta-val">${esc(fmtDate(invoice.created_at))}</div>
      </td>
    </tr>
    <tr>
      <td class="meta-cell">
        <div class="meta-lbl">e-Way Bill No.</div>
        <div class="meta-val">${esc(invoice.eway_bill_no || '—')}</div>
      </td>
      <td class="meta-cell">
        <div class="meta-lbl">Mode/Terms of Payment</div>
        <div class="meta-val">${esc(data.paymentTerms || '—')}</div>
      </td>
    </tr>
    ${extraMetaRows}`;

  return `
    ${irnHtml}
    <table class="top-box">
      <tr>
        <td class="top-cell-left">
          ${sellerBlock}
          ${consigneeBlock}
          ${buyerBlock}
        </td>
        <td class="top-cell-right">
          <table class="meta-grid">
            ${metaGridHtml}
          </table>
        </td>
      </tr>
    </table>`;
}

function renderSummaryAndFooter(invoice, data) {
  const taxLabel = data.isInterState ? 'IGST' : 'CGST / SGST';
  const hsnRowsHtml = data.hsnRows
    .map((r) => {
      if (data.isInterState) {
        return `
          <tr>
            <td>${esc(r.hsn)}</td>
            <td class="num">${fmtNum(r.taxableValue)}</td>
            <td class="num">${r.taxRate ? `${fmtNum(r.taxRate, 0)}%` : '—'}</td>
            <td class="num">${fmtNum(r.taxAmount)}</td>
            <td class="num">${fmtNum(r.taxAmount)}</td>
          </tr>`;
      }
      const halfRate = r.taxRate / 2;
      const halfTax = Math.round((r.taxAmount / 2) * 100) / 100;
      const otherHalf = Math.round((r.taxAmount - halfTax) * 100) / 100;
      return `
        <tr>
          <td>${esc(r.hsn)}</td>
          <td class="num">${fmtNum(r.taxableValue)}</td>
          <td class="num">${halfRate ? `${fmtNum(halfRate, 1)}%` : '—'}</td>
          <td class="num">${fmtNum(halfTax)}</td>
          <td class="num">${halfRate ? `${fmtNum(halfRate, 1)}%` : '—'}</td>
          <td class="num">${fmtNum(otherHalf)}</td>
          <td class="num">${fmtNum(r.taxAmount)}</td>
        </tr>`;
    })
    .join('');

  const totalTaxable = data.hsnRows.reduce((s, r) => s + r.taxableValue, 0);
  const totalTax = data.taxAmount;
  const halfTotalTax = Math.round((totalTax / 2) * 100) / 100;
  const otherHalfTotalTax = Math.round((totalTax - halfTotalTax) * 100) / 100;

  const hsnTableHtml = data.hsnRows.length > 0
    ? `
      <table class="hsn-table">
        <thead>
          ${data.isInterState ? `
            <tr>
              <th rowspan="2">HSN/SAC</th>
              <th rowspan="2" class="num">Taxable Value</th>
              <th colspan="2" class="center">IGST</th>
              <th rowspan="2" class="num">Total Tax Amount</th>
            </tr>
            <tr>
              <th class="num">Rate</th>
              <th class="num">Amount</th>
            </tr>` : `
            <tr>
              <th rowspan="2">HSN/SAC</th>
              <th rowspan="2" class="num">Taxable Value</th>
              <th colspan="2" class="center">CGST</th>
              <th colspan="2" class="center">SGST</th>
              <th rowspan="2" class="num">Total Tax Amount</th>
            </tr>
            <tr>
              <th class="num">Rate</th>
              <th class="num">Amount</th>
              <th class="num">Rate</th>
              <th class="num">Amount</th>
            </tr>`}
        </thead>
        <tbody>
          ${hsnRowsHtml}
          <tr class="bold-row">
            <td class="num">Total</td>
            <td class="num">${fmtNum(totalTaxable)}</td>
            ${data.isInterState ? `
              <td></td>
              <td class="num">${fmtNum(totalTax)}</td>
            ` : `
              <td></td>
              <td class="num">${fmtNum(halfTotalTax)}</td>
              <td></td>
              <td class="num">${fmtNum(otherHalfTotalTax)}</td>
            `}
            <td class="num">${fmtNum(totalTax)}</td>
          </tr>
        </tbody>
      </table>`
    : '';

  const bankHtml = data.bank
    ? `
      <div class="bank-box">
        <div class="bold">Company's Bank Details</div>
        ${data.bank.bankName ? `<div>Bank Name : <strong>${esc(data.bank.bankName)}</strong></div>` : ''}
        ${data.bank.accountNo ? `<div>A/c No. : <strong>${esc(data.bank.accountNo)}</strong></div>` : ''}
        ${data.bank.branchIfsc ? `<div>Branch &amp; IFS Code : <strong>${esc(data.bank.branchIfsc)}</strong></div>` : ''}
      </div>`
    : '<div class="bank-box"></div>';

  return `
    <div class="words-box">
      <div class="words-row">
        <span class="muted">Amount Chargeable (in words)</span>
        <span class="eoe">E. &amp; O.E</span>
      </div>
      <div class="bold">${esc(amountToIndianWords(data.grandTotal))}</div>
    </div>

    ${hsnTableHtml}

    ${totalTax > 0 ? `
      <div class="tax-words">
        <span class="muted">Tax Amount (in words) :</span>
        <strong>${esc(amountToIndianWords(totalTax))}</strong>
      </div>` : ''}

    <table class="bottom-sign-box">
      <tr>
        <td class="decl-cell ${data.bank ? '' : 'decl-wide'}">
          <div class="decl-inner">
            <div class="decl-title">Declaration</div>
            <div>We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.</div>
          </div>
        </td>
        ${data.bank ? `<td class="bank-cell">${bankHtml}</td>` : ''}
        <td class="sign-cell">
          ${data.sellerName ? `<div class="bold">for ${esc(data.sellerName)}</div>` : ''}
          <div class="sign-space"></div>
          <div>Authorised Signatory</div>
        </td>
      </tr>
    </table>
    <div class="comp-gen">This is a Computer Generated Invoice</div>`;
}

function renderItemsRows(items) {
  return items
    .map(
      (it) => `
        <tr>
          <td class="center">${it.slNo}</td>
          <td class="left">
            <div class="bold">${esc(it.name)}</div>
            ${it.subDesc ? `<div class="sub-desc">${esc(it.subDesc)}</div>` : ''}
          </td>
          <td class="center">${esc(it.hsn) || ''}</td>
          <td class="center bold">${esc(it.qty)}${it.unit ? ` ${esc(it.unit)}` : ''}</td>
          <td class="num">${fmtNum(it.rate)}</td>
          <td class="center">${esc(it.unit) || ''}</td>
          <td class="num bold">${fmtNum(it.taxable)}</td>
        </tr>`
    )
    .join('');
}

function renderTaxAndTotalsRows(data) {
  const rows = [];
  rows.push(`
    <tr class="subtotal-row">
      <td></td>
      <td></td>
      <td></td><td></td><td></td><td></td>
      <td class="num subtotal-amt-cell">${fmtNum(data.subtotal)}</td>
    </tr>`);

  if (data.discountAmount > 0) {
    rows.push(`
      <tr>
        <td></td>
        <td class="num">Less: Discount</td>
        <td></td><td></td><td></td><td></td>
        <td class="num">-${fmtNum(data.discountAmount)}</td>
      </tr>`);
  }

  if (data.taxAmount > 0) {
    const distinctRates = [...new Set(data.items.map((i) => i.taxRate).filter((r) => r > 0))];
    const singleRate = distinctRates.length === 1 ? distinctRates[0] : null;
    if (data.isInterState) {
      rows.push(`
        <tr>
          <td></td>
          <td class="num bold italic">OUTWARD IGST${singleRate ? ` ${fmtNum(singleRate, 0)}%` : ''}</td>
          <td></td><td></td>
          <td class="num">${singleRate ? fmtNum(singleRate, 0) : ''}</td>
          <td class="center">${singleRate ? '%' : ''}</td>
          <td class="num bold">${fmtNum(data.taxAmount)}</td>
        </tr>`);
    } else {
      const half = Math.round((data.taxAmount / 2) * 100) / 100;
      const otherHalf = Math.round((data.taxAmount - half) * 100) / 100;
      const halfRate = singleRate ? singleRate / 2 : null;
      rows.push(`
        <tr>
          <td></td>
          <td class="num bold italic">OUTPUT CGST${halfRate ? ` ${fmtNum(halfRate, 1)}%` : ''}</td>
          <td></td><td></td>
          <td class="num">${halfRate ? fmtNum(halfRate, 1) : ''}</td>
          <td class="center">${halfRate ? '%' : ''}</td>
          <td class="num bold">${fmtNum(half)}</td>
        </tr>
        <tr>
          <td></td>
          <td class="num bold italic">OUTPUT SGST${halfRate ? ` ${fmtNum(halfRate, 1)}%` : ''}</td>
          <td></td><td></td>
          <td class="num">${halfRate ? fmtNum(halfRate, 1) : ''}</td>
          <td class="center">${halfRate ? '%' : ''}</td>
          <td class="num bold">${fmtNum(otherHalf)}</td>
        </tr>`);
    }
  }

  if (Math.abs(data.roundOff) >= 0.005) {
    rows.push(`
      <tr>
        <td></td>
        <td class="num italic">ROUND OFF</td>
        <td></td><td></td><td></td><td></td>
        <td class="num">${data.roundOff > 0 ? '' : ''}${fmtNum(data.roundOff)}</td>
      </tr>`);
  }

  rows.push(`
    <tr class="grand-total-row">
      <td></td>
      <td class="num bold">Total</td>
      <td></td>
      <td class="center bold">${fmtNum(data.sumQty, 2)}${esc(data.unitSummary)}</td>
      <td></td><td></td>
      <td class="num bold">${esc(data.currency)} ${fmtNum(data.grandTotal)}</td>
    </tr>`);

  return rows.join('');
}

function renderItemsTableHeader() {
  return `
    <colgroup>
      <col style="width:34px;" />
      <col />
      <col style="width:76px;" />
      <col style="width:80px;" />
      <col style="width:82px;" />
      <col style="width:44px;" />
      <col style="width:96px;" />
    </colgroup>
    <thead>
      <tr>
        <th class="center">Sl<br/>No</th>
        <th class="left">Description of Goods</th>
        <th class="center">HSN/SAC</th>
        <th class="center">Quantity</th>
        <th class="num">Rate</th>
        <th class="center">per</th>
        <th class="num">Amount</th>
      </tr>
    </thead>`;
}

function renderDocHeader(title, showEinv) {
  return `
    <div class="doc-header">
      <div class="doc-header-left"></div>
      <div class="doc-title">${esc(title)}</div>
      <div class="doc-header-right">
        <span class="doc-copy">(ORIGINAL FOR RECIPIENT)</span>
        ${showEinv ? '<span class="doc-einv">e-Invoice</span>' : ''}
      </div>
    </div>`;
}

/**
 * Builds the default A4 Tax Invoice HTML matching Reference Photos 1 & 2,
 * with dynamic pagination:
 * - Small invoices fit cleanly on 1 A4 page.
 * - Large invoices paginate across Page 2+ with repeated header and summary on the final page.
 */
export function buildA4TaxInvoiceHtml(invoice, settings) {
  const data = prepareInvoiceData(invoice, settings);
  const SINGLE_PAGE_LIMIT = 11;
  const PAGE_CHUNK = 16;
  const LAST_PAGE_MAX = 9;

  const pagesHtml = [];

  if (data.items.length <= SINGLE_PAGE_LIMIT) {
    pagesHtml.push(`
      <div class="a4-page single-page">
        ${renderDocHeader('Tax Invoice', Boolean(invoice.irn))}
        ${renderPartyAndMetaSection(invoice, data, true)}
        <table class="items-table">
          ${renderItemsTableHeader()}
          <tbody>
            ${renderItemsRows(data.items)}
            ${renderTaxAndTotalsRows(data)}
          </tbody>
        </table>
        ${renderSummaryAndFooter(invoice, data)}
      </div>`);
  } else {
    const chunks = [];
    let cursor = 0;
    while (cursor < data.items.length) {
      const remaining = data.items.length - cursor;
      if (remaining <= LAST_PAGE_MAX) {
        chunks.push(data.items.slice(cursor));
        break;
      }
      if (remaining <= PAGE_CHUNK) {
        // Leave enough room on the final page for totals, HSN summary & signatory
        const splitAt = Math.max(1, remaining - LAST_PAGE_MAX);
        chunks.push(data.items.slice(cursor, cursor + splitAt));
        cursor += splitAt;
      } else {
        chunks.push(data.items.slice(cursor, cursor + PAGE_CHUNK));
        cursor += PAGE_CHUNK;
      }
    }

    chunks.forEach((chunk, pageIdx) => {
      const isFirst = pageIdx === 0;
      const isLast = pageIdx === chunks.length - 1;
      const pageNo = pageIdx + 1;

      pagesHtml.push(`
        <div class="a4-page ${isFirst ? '' : 'page-break'}">
          ${renderDocHeader(isFirst ? 'Tax Invoice' : `Tax Invoice(Page ${pageNo})`, isFirst && Boolean(invoice.irn))}
          ${renderPartyAndMetaSection(invoice, data, isFirst)}
          <table class="items-table">
            ${renderItemsTableHeader()}
            <tbody>
              ${renderItemsRows(chunk)}
              ${isLast ? renderTaxAndTotalsRows(data) : ''}
            </tbody>
          </table>
          ${isLast
            ? renderSummaryAndFooter(invoice, data)
            : `<div class="cont-footer">continued to page number ${pageNo + 1}</div>
               <div class="comp-gen">This is a Computer Generated Invoice</div>`}
        </div>`);
    });
  }

  return wrapA4Document(invoice.invoice_no || 'Tax Invoice', pagesHtml.join('\n'));
}

/**
 * Builds the optional "Additional Bill" (e-Way Bill A4 layout matching Reference Photo 3).
 * Only rendered & printed when explicitly requested by the user.
 */
export function buildAdditionalBillHtml(invoice, settings) {
  const data = prepareInvoiceData(invoice, settings);

  const goodsRows = data.items
    .map(
      (it) => `
        <tr>
          <td class="center">${esc(it.hsn) || '—'}</td>
          <td class="left">${esc(it.name)}${it.subDesc ? ` (${esc(it.subDesc)})` : ''}</td>
          <td class="center">${esc(it.qty)}${it.unit ? ` ${esc(it.unit)}` : ''}</td>
          <td class="num">${fmtNum(it.taxable)}</td>
          <td class="num">${it.taxRate ? `${fmtNum(it.taxRate, 0)}` : '—'}</td>
        </tr>`
    )
    .join('');

  const taxSummaryBar = data.isInterState
    ? `<span class="ewb-kv"><b>IGST Amt</b> : ${fmtNum(data.taxAmount)}</span>`
    : `<span class="ewb-kv"><b>CGST Amt</b> : ${fmtNum(Math.round((data.taxAmount / 2) * 100) / 100)}</span>
       <span class="ewb-kv"><b>SGST Amt</b> : ${fmtNum(data.taxAmount - Math.round((data.taxAmount / 2) * 100) / 100)}</span>`;

  const kvRow = (label, value, boldVal = false) => {
    if (value === null || value === undefined || String(value).trim() === '') return '';
    return `
    <div class="ewb-kv-row">
      <span class="ewb-k">${esc(label)}</span>
      <span class="ewb-c">:</span>
      <span class="ewb-v ${boldVal ? 'bold' : ''}">${esc(value)}</span>
    </div>`;
  };

  const hasEwayMeta = Boolean(
    invoice.eway_bill_no || invoice.eway_bill_date || invoice.eway_valid_upto || invoice.eway_qr_code
  );
  const generatedBy = hasEwayMeta ? (invoice.eway_generated_by || data.sellerGstin || '') : '';

  const sec1Col1 = [
    kvRow('e-Way Bill No', invoice.eway_bill_no || '', true),
    kvRow('Generated By', generatedBy),
    kvRow('Supply Type', invoice.supply_type || ''),
  ].filter(Boolean).join('');

  const sec1Col2 = [
    kvRow('Mode', invoice.transport_mode || ''),
    kvRow('Approx Distance', invoice.approx_distance_km || ''),
    kvRow('Transaction Type', invoice.transaction_type || ''),
  ].filter(Boolean).join('');

  const sec1Col3 = [
    kvRow('Generated Date', invoice.eway_bill_date ? fmtDateTime(invoice.eway_bill_date) : ''),
    kvRow('Valid Upto', invoice.eway_valid_upto ? fmtDateTime(invoice.eway_valid_upto) : ''),
  ].filter(Boolean).join('');

  const sec1Cells = [sec1Col1, sec1Col2, sec1Col3].filter(Boolean);
  const sec1Html = sec1Cells.length > 0
    ? `
      <div class="ewb-sec-title">1. e-Way Bill Details</div>
      <table class="ewb-grid">
        <tr>
          ${sec1Cells.map((c) => `<td>${c}</td>`).join('')}
        </tr>
      </table>`
    : '';

  const hasTransport = Boolean(
    invoice.transporter_id || invoice.transporter_name || invoice.transporter_doc_no || invoice.transporter_doc_date
  );
  const transportHtml = hasTransport
    ? `
      <div class="ewb-sec-title">4. Transportation Details</div>
      <table class="ewb-grid ewb-grid-2">
        <tr>
          <td>
            ${kvRow('Transporter ID', invoice.transporter_id || '')}
            ${kvRow('Name', invoice.transporter_name || '')}
          </td>
          <td>
            ${kvRow('Doc No.', invoice.transporter_doc_no || '')}
            ${kvRow('Date', invoice.transporter_doc_date ? fmtDate(invoice.transporter_doc_date) : '')}
          </td>
        </tr>
      </table>`
    : '';

  const vehicleNo = invoice.vehicle_no || invoice.motor_vehicle_no || '';
  const dispatchFromPlace = invoice.dispatch_from_place || '';
  const hasVehicle = Boolean(vehicleNo || dispatchFromPlace);
  const vehicleHtml = hasVehicle
    ? `
      <div class="ewb-sec-title">5. Vehicle Details</div>
      <table class="ewb-grid ewb-grid-2">
        <tr>
          ${vehicleNo ? `<td>${kvRow('Vehicle No.', vehicleNo, true)}</td>` : ''}
          ${dispatchFromPlace ? `<td>${kvRow('From', dispatchFromPlace)}</td>` : ''}
        </tr>
      </table>`
    : '';

  const body = `
    <div class="a4-page ewb-page">
      <div class="ewb-top-header">
        <div class="ewb-inv-ref">
          <div>Tax Invoice - <strong>${esc(invoice.invoice_no || '')}</strong></div>
          <div>${fmtDate(invoice.created_at)}</div>
          ${invoice.irn ? `<div>IRN : ${esc(invoice.irn)}</div>` : ''}
          ${invoice.ack_no ? `<div>Ack No. : ${esc(invoice.ack_no)}</div>` : ''}
          ${invoice.ack_date ? `<div>Ack Date : ${esc(invoice.ack_date)}</div>` : ''}
        </div>
        <div class="ewb-title">e-Way Bill</div>
        <div class="ewb-right-tag">
          ${invoice.eway_qr_code ? `<img class="ewb-qr" src="${esc(invoice.eway_qr_code)}" alt="e-Way QR" />` : ''}
        </div>
      </div>

      ${sec1Html}

      <div class="ewb-sec-title">2. Address Details</div>
      <table class="ewb-addr-grid">
        <tr>
          <td>
            <div class="bold">From</div>
            <div>${esc(data.sellerName)}</div>
            ${data.sellerGstin ? `<div>GSTIN : ${esc(data.sellerGstin)}</div>` : ''}
            ${data.sellerState ? `<div>${esc(data.sellerState.name)}</div>` : ''}
          </td>
          <td>
            <div class="bold">To</div>
            <div>${esc(data.buyerName)}</div>
            ${data.buyerGstin ? `<div>GSTIN : ${esc(data.buyerGstin)}</div>` : ''}
            ${data.buyerState ? `<div>${esc(data.buyerState.name)}</div>` : ''}
          </td>
        </tr>
        <tr>
          <td>
            <div class="bold">Dispatch From</div>
            <div>${esc(data.sellerAddress)}</div>
            ${data.sellerPhone ? `<div>MOB: ${esc(data.sellerPhone)}</div>` : ''}
          </td>
          <td>
            <div class="bold">Ship To</div>
            <div>${esc(data.buyerAddress)}</div>
            ${data.buyerPhone ? `<div>MOB: ${esc(data.buyerPhone)}</div>` : ''}
          </td>
        </tr>
      </table>

      <div class="ewb-sec-title">3. Goods Details</div>
      <table class="ewb-goods-table">
        <colgroup>
          <col style="width:76px;" />
          <col />
          <col style="width:76px;" />
          <col style="width:88px;" />
          <col style="width:78px;" />
        </colgroup>
        <thead>
          <tr>
            <th class="center">HSN Code</th>
            <th class="left">Product Name &amp; Desc</th>
            <th class="center">Quantity</th>
            <th class="num">Taxable Amt</th>
            <th class="num">Tax Rate (${data.isInterState ? 'I' : 'C+S'})</th>
          </tr>
        </thead>
        <tbody>
          ${goodsRows}
        </tbody>
      </table>

      <div class="ewb-totals-bar">
        <span class="ewb-kv"><b>Tot. Taxable Amt</b> : ${fmtNum(data.subtotal - data.discountAmount)}</span>
        ${taxSummaryBar}
        ${Math.abs(data.roundOff) >= 0.005 ? `<span class="ewb-kv"><b>Other Amt</b> : ${fmtNum(data.roundOff)}</span>` : ''}
        <span class="ewb-kv"><b>Total Inv Amt</b> : <strong>${fmtNum(data.grandTotal)}</strong></span>
      </div>

      ${transportHtml}
      ${vehicleHtml}
    </div>`;

  return wrapA4Document(`${invoice.invoice_no || 'Invoice'} - Additional Bill`, body);
}

function wrapA4Document(title, bodyHtml) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm 11mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 10.5px;
      line-height: 1.38;
      color: #111;
      margin: 0;
      padding: 0;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .a4-page {
      width: 100%;
      max-width: 188mm;
      margin: 0 auto;
    }
    .page-break {
      page-break-before: always;
      break-before: page;
    }
    .bold { font-weight: 700; }
    .italic { font-style: italic; }
    .underline { text-decoration: underline; }
    .muted { color: #444; font-size: 9.5px; }
    .left { text-align: left; }
    .center { text-align: center; }
    .num { text-align: right; }

    /* Header */
    .doc-header {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: baseline;
      margin-bottom: 6px;
    }
    .doc-title {
      font-size: 15px;
      font-weight: 700;
      text-align: center;
      letter-spacing: 0.2px;
    }
    .doc-header-right {
      text-align: right;
      display: flex;
      justify-content: flex-end;
      gap: 14px;
      align-items: baseline;
    }
    .doc-copy {
      font-size: 9.5px;
      font-style: italic;
      color: #333;
    }
    .doc-einv {
      font-size: 10px;
      font-weight: 700;
    }

    /* IRN Block */
    .irn-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border: 1px solid #444;
      border-bottom: none;
      padding: 6px 8px;
      font-size: 9.5px;
    }
    .irn-details .lbl { display: inline-block; width: 58px; color: #333; }
    .irn-qr img { width: 72px; height: 72px; object-fit: contain; }

    /* Top Party & Meta Grid (Tally 2-column stacked layout) */
    .top-box {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      border: 1px solid #444;
    }
    .top-cell-left {
      width: 52%;
      vertical-align: top;
      border-right: 1px solid #444;
      padding: 0;
    }
    .top-cell-right {
      width: 48%;
      vertical-align: top;
      padding: 0;
    }
    .party-block-compact {
      padding: 6px 8px;
      font-size: 10px;
      line-height: 1.38;
    }
    .party-block-sep {
      border-top: 1px solid #444;
    }
    .party-kv {
      display: grid;
      grid-template-columns: 64px 10px 1fr;
      align-items: baseline;
      margin-top: 1px;
    }
    .party-k { color: #333; }
    .party-c { text-align: center; }
    .party-v { word-break: break-word; }
    .party-sub-lbl { font-size: 9px; color: #444; margin-bottom: 1px; }
    .party-name { font-weight: 700; font-size: 10.8px; text-transform: uppercase; margin-bottom: 1px; }

    .meta-grid {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
    }
    .meta-cell {
      width: 50%;
      border-bottom: 1px solid #888;
      border-right: 1px solid #888;
      padding: 6px 8px;
      vertical-align: top;
    }
    .meta-cell:last-child { border-right: none; }
    .meta-grid tr:last-child .meta-cell { border-bottom: 1px solid #888; }
    .meta-lbl { font-size: 9px; color: #444; margin-bottom: 2px; }
    .meta-val { font-weight: 700; font-size: 10.5px; min-height: 14px; word-break: break-word; }

    /* Items Table */
    .items-table {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      border: 1px solid #444;
      margin-top: 10px;
    }
    .items-table th {
      border-bottom: 1px solid #444;
      border-right: 1px solid #888;
      padding: 6px 7px;
      font-size: 9.8px;
      font-weight: 700;
      background: #f7f8fa;
    }
    .items-table th:last-child, .items-table td:last-child { border-right: none; }
    .items-table td {
      border-right: 1px solid #888;
      border-bottom: 1px solid #e5e7eb;
      padding: 5.5px 7px;
      vertical-align: top;
      font-size: 10.2px;
      line-height: 1.35;
      word-wrap: break-word;
    }
    .sub-desc { font-size: 9px; color: #444; padding-left: 8px; font-style: italic; margin-top: 1px; }
    .subtotal-row td { padding-top: 5px; padding-bottom: 4px; border-bottom: none; }
    .subtotal-amt-cell { border-top: 1px solid #666; }
    .grand-total-row td {
      border-top: 1px solid #444;
      border-bottom: 1px solid #444;
      padding: 6.5px 7px;
      font-size: 11px;
      background: #f7f8fa;
    }

    /* Words & HSN Summary */
    .words-box {
      border: 1px solid #444;
      border-top: none;
      padding: 6px 8px;
      font-size: 10.5px;
      line-height: 1.4;
    }
    .words-row { display: flex; justify-content: space-between; margin-bottom: 2px; }
    .eoe { font-size: 9px; font-style: italic; color: #444; }

    .hsn-table {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      border: 1px solid #444;
      border-top: none;
      font-size: 9.5px;
    }
    .hsn-table th {
      background: #f7f8fa;
      font-weight: 700;
      border-right: 1px solid #888;
      border-bottom: 1px solid #444;
      padding: 4.5px 6px;
    }
    .hsn-table td {
      border-right: 1px solid #888;
      border-bottom: 1px solid #ddd;
      padding: 4px 6px;
    }
    .hsn-table th:last-child, .hsn-table td:last-child { border-right: none; }
    .bold-row td { font-weight: 700; border-top: 1px solid #444; border-bottom: none; background: #f7f8fa; }

    .tax-words {
      border: 1px solid #444;
      border-top: none;
      padding: 5px 8px;
      font-size: 10px;
    }

    /* Bottom Declaration, Bank, Signatory */
    .bottom-sign-box {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      border: 1px solid #444;
      border-top: none;
    }
    .bottom-sign-box td {
      vertical-align: top;
      padding: 8px 9px;
      font-size: 9.8px;
      line-height: 1.4;
    }
    .decl-cell { width: 42%; vertical-align: bottom !important; }
    .decl-wide { width: 68%; }
    .decl-title { text-decoration: underline; font-weight: 700; margin-bottom: 3px; }
    .bank-cell { width: 32%; border-left: 1px solid #888; }
    .sign-cell {
      width: 26%;
      text-align: right;
      vertical-align: bottom !important;
      border-left: 1px solid #444;
    }
    .sign-space { height: 40px; }

    .cont-footer {
      text-align: right;
      font-size: 9.5px;
      font-style: italic;
      padding: 5px 8px;
      border: 1px solid #444;
      border-top: none;
    }
    .comp-gen {
      text-align: center;
      font-size: 9px;
      color: #444;
      margin-top: 7px;
    }

    /* Additional Bill (e-Way Bill) */
    .ewb-page {
      font-size: 10.5px;
      line-height: 1.42;
    }
    .ewb-top-header {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: start;
      border-bottom: 1.5px solid #333;
      padding-bottom: 8px;
      margin-bottom: 10px;
    }
    .ewb-inv-ref { font-size: 10px; }
    .ewb-title { font-size: 16px; font-weight: 700; text-align: center; padding-top: 2px; }
    .ewb-right-tag { text-align: right; }
    .ewb-qr { width: 68px; height: 68px; }
    .ewb-sec-title {
      font-weight: 700;
      font-size: 11px;
      margin: 10px 0 5px;
      padding-bottom: 3px;
      border-bottom: 1.5px solid #444;
    }
    .ewb-grid, .ewb-addr-grid, .ewb-goods-table {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      font-size: 10px;
      margin-bottom: 6px;
    }
    .ewb-grid td {
      vertical-align: top;
      padding: 6px 8px;
      border: 1px solid #aaa;
    }
    .ewb-grid-2 td { width: 50%; }
    .ewb-kv-row {
      display: grid;
      grid-template-columns: 105px 10px 1fr;
      align-items: baseline;
      line-height: 1.45;
    }
    .ewb-k { color: #444; }
    .ewb-c { color: #444; text-align: center; }
    .ewb-v { word-break: break-word; }
    .ewb-addr-grid td {
      width: 50%;
      vertical-align: top;
      padding: 7px 9px;
      border: 1px solid #aaa;
      line-height: 1.45;
    }
    .ewb-goods-table th, .ewb-goods-table td {
      border: 1px solid #aaa;
      padding: 5.5px 7px;
    }
    .ewb-goods-table th { background: #f7f8fa; font-weight: 700; }
    .ewb-totals-bar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 10px;
      padding: 7px 9px;
      border: 1px solid #aaa;
      background: #f7f8fa;
      font-size: 10.5px;
      margin: 6px 0 8px;
    }
  </style>
</head>
<body>
  ${bodyHtml}
</body>
</html>`;
}
