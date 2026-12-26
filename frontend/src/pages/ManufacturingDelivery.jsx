import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Factory, Truck, Building2, Plus, Calendar, CheckCircle2, XCircle, Edit2, Trash2, Printer, MessageCircle, Wallet, Tag } from 'lucide-react';
import api from '../config/api';
import { useSettings } from '../hooks/useSettings';
import { formatCurrency } from '../utils/currency';
import { getBankAccounts, fetchBankAccounts, adjustBankAccountBalance } from '../utils/bankAccounts';

const DIVISIONS = [
  { id: 'sofa', label: 'Sofa Manufacturing' },
  { id: 'particle_board', label: 'Particle Board' },
  { id: 'electronics', label: 'Electronics' },
  { id: 'price_history', label: 'Price History' },
];

const STORAGE_ORDERS_KEY = 'uf_manufacturing_orders';
const STORAGE_COMPANIES_KEY = 'uf_manufacturing_companies';
const STORAGE_PRICES_KEY = 'uf_manufacturing_prices';

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function ManufacturingDelivery() {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const currency = settings?.currency_symbol || '₹';

  const [activeDivision, setActiveDivision] = useState('sofa');
  const [products, setProducts] = useState([]);

  const [companies, setCompanies] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_COMPANIES_KEY) || '[]');
    } catch {
      return [];
    }
  });

  const [orders, setOrders] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_ORDERS_KEY) || '[]');
    } catch {
      return [];
    }
  });

  const [priceList, setPriceList] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_PRICES_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [priceForm, setPriceForm] = useState({ company_id: '', product_name: '', price: '' });
  const [accounts, setAccounts] = useState(() => getBankAccounts());
  const [payingOrder, setPayingOrder] = useState(null);
  const [partialPayForm, setPartialPayForm] = useState({
    date: localToday(),
    payment_method: 'cash',
    account_id: String(getBankAccounts()[0]?.id || 1),
    amount: '',
  });

  const [showCompanyModal, setShowCompanyModal] = useState(false);
  const [companyForm, setCompanyForm] = useState({ name: '', phone: '', address: '' });
  const [deliveringOrder, setDeliveringOrder] = useState(null);
  const [deliveryPayForm, setDeliveryPayForm] = useState({
    account_id: String(getBankAccounts()[0]?.id || 1),
    payment_method: 'cash',
    amount: '',
    date: localToday(),
  });

  const [editingOrderId, setEditingOrderId] = useState(null);
  const [orderForm, setOrderForm] = useState({
    company_id: '',
    product_name: '',
    qty: '1',
    unit_price: '',
    paid_amount: '',
    delivery_date: new Date().toISOString().slice(0, 10),
    status: 'pending',
    notes: '',
  });

  useEffect(() => {
    api.get('/products?business_type=furniture').then(({ data }) => {
      setProducts(Array.isArray(data) ? data : []);
    }).catch(() => {});
    fetchBankAccounts().then((list) => {
      if (Array.isArray(list) && list.length > 0) {
        setAccounts(list);
        setDeliveryPayForm((f) => ({ ...f, account_id: String(list[0].id) }));
      }
    }).catch(() => {});
  }, []);

  const saveCompanies = (next) => {
    setCompanies(next);
    try {
      localStorage.setItem(STORAGE_COMPANIES_KEY, JSON.stringify(next));
    } catch {}
  };

  const saveOrders = (next) => {
    setOrders(next);
    try {
      localStorage.setItem(STORAGE_ORDERS_KEY, JSON.stringify(next));
    } catch {}
  };

  const savePrices = (next) => {
    setPriceList(next);
    try {
      localStorage.setItem(STORAGE_PRICES_KEY, JSON.stringify(next));
    } catch {}
  };

  const printDeliveryOrder = (order) => {
    const comp = companies.find((c) => String(c.id) === String(order.company_id));
    const win = window.open('', '_blank', 'width=480,height=680');
    if (!win) return;
    win.document.write(`
      <html><head><title>Delivery Order - ${order.company_name}</title></head>
      <body style="font-family:monospace;padding:18px;font-size:13px;line-height:1.5;">
      <h2 style="text-align:center;margin:0;">UMAR FURNITURE MANUFACTURING</h2>
      <div style="text-align:center;font-weight:bold;">DELIVERY CHALLAN / ORDER RECEIPT</div><hr/>
      <div><b>Company / Customer:</b> ${order.company_name}</div>
      ${comp?.phone ? `<div><b>Contact:</b> ${comp.phone}</div>` : ''}
      ${comp?.address ? `<div><b>Address:</b> ${comp.address}</div>` : ''}
      <div><b>Delivery Date:</b> ${order.delivery_date || '-'}</div>
      <div><b>Status:</b> ${(order.status || 'scheduled').toUpperCase()}</div>
      ${order.notes ? `<div><b>Delivery Concept / Notes:</b> ${order.notes}</div>` : ''}
      <hr/>
      <div><b>Product:</b> ${order.product_name}</div>
      <div><b>Qty:</b> ${order.qty} × ${formatCurrency(order.unit_price, currency)}</div>
      <hr/>
      <div>Total Value: <b>${formatCurrency(order.total_amount, currency)}</b></div>
      <div>Paid Amount: <b>${formatCurrency(order.paid_amount, currency)}</b></div>
      <div>Balance Due: <b>${formatCurrency(Math.max(0, order.balance_amount), currency)}</b></div>
      <hr/>
      <div style="text-align:center;margin-top:12px;">Thank you for your business!</div>
      <script>window.onload=()=>window.print();</script></body></html>
    `);
    win.document.close();
  };

  const printPaymentReceipt = (order, pay) => {
    const win = window.open('', '_blank', 'width=360,height=420');
    if (!win) return;
    win.document.write(`
      <html><head><title>Payment Receipt</title>
      <style>body{font-family:monospace;padding:16px;font-size:12px;}h3{margin:0 0 6px;text-align:center;}hr{border:none;border-top:1px dashed #000;}</style>
      </head><body>
      <h3>UMAR FURNITURE MANUFACTURING</h3>
      <div style="text-align:center">B2B Delivery Payment Receipt</div><hr/>
      <div>Company: <b>${order.company_name}</b></div>
      <div>Product: ${order.product_name} x ${order.qty}</div>
      <div>Date: ${pay.date}</div>
      <div>Method: ${pay.payment_method}</div><hr/>
      <div>Paid Now: <b>${formatCurrency(pay.amount, currency)}</b></div>
      <div>Total Order: ${formatCurrency(order.total_amount, currency)}</div>
      <div>Total Paid: ${formatCurrency(order.paid_amount, currency)}</div>
      <div>Balance Due: ${formatCurrency(Math.max(0, order.balance_amount), currency)}</div><hr/>
      <div style="text-align:center">Thank you!</div>
      <script>window.onload=()=>window.print();</script></body></html>
    `);
    win.document.close();
  };

  const sharePaymentWhatsApp = (order, pay) => {
    const msg = `*UMAR FURNITURE MANUFACTURING*\nB2B Payment Receipt\nCompany: *${order.company_name}*\nProduct: ${order.product_name} x ${order.qty}\nDate: ${pay.date}\nPaid Amount: *${formatCurrency(pay.amount, currency)}*\nTotal Paid: ${formatCurrency(order.paid_amount, currency)}\nRemaining Due: *${formatCurrency(Math.max(0, order.balance_amount), currency)}*`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
  };

  const handleAddCompany = (e) => {
    e.preventDefault();
    if (!companyForm.name.trim()) return;
    const newComp = {
      id: Date.now(),
      name: companyForm.name.trim(),
      phone: companyForm.phone.trim(),
      address: companyForm.address.trim(),
    };
    const next = [newComp, ...companies];
    saveCompanies(next);
    setOrderForm((f) => ({ ...f, company_id: String(newComp.id) }));
    setCompanyForm({ name: '', phone: '', address: '' });
    setShowCompanyModal(false);
  };

  const totalAmount = Math.max(0, (Number(orderForm.qty) || 0) * (Number(orderForm.unit_price) || 0));
  const paidAmt = Number(orderForm.paid_amount || 0);
  const balanceDiff = totalAmount - paidAmt; // > 0 means Credit due from company; < 0 means Advance/Excess paid

  const handleSaveOrder = (e) => {
    e.preventDefault();
    if (!orderForm.company_id || !orderForm.product_name.trim()) {
      alert('Please select a Company and enter Product Name.');
      return;
    }
    const qty = Number(orderForm.qty || 1);
    const unitPrice = Number(orderForm.unit_price || 0);
    if (qty <= 0 || unitPrice < 0 || paidAmt < 0) {
      alert('Quantity must be positive and amounts cannot be negative.');
      return;
    }
    const comp = companies.find((c) => String(c.id) === String(orderForm.company_id));
    const existingOrder = editingOrderId ? orders.find((o) => o.id === editingOrderId) : null;
    const entry = {
      id: editingOrderId || Date.now(),
      division: activeDivision,
      company_id: orderForm.company_id,
      company_name: comp?.name || 'Company',
      product_name: orderForm.product_name.trim(),
      qty,
      unit_price: unitPrice,
      total_amount: totalAmount,
      paid_amount: paidAmt,
      balance_amount: balanceDiff,
      payment_history: existingOrder
        ? (existingOrder.payment_history || [])
        : (paidAmt > 0 ? [{ id: Date.now(), date: orderForm.delivery_date, payment_method: 'cash', amount: paidAmt }] : []),
      delivery_date: orderForm.delivery_date,
      status: orderForm.status,
      notes: orderForm.notes,
      created_at: existingOrder?.created_at || new Date().toISOString(),
    };

    if (editingOrderId) {
      saveOrders(orders.map((o) => (o.id === editingOrderId ? entry : o)));
      setEditingOrderId(null);
    } else {
      saveOrders([entry, ...orders]);
    }

    setOrderForm({
      company_id: orderForm.company_id,
      product_name: '',
      qty: '1',
      unit_price: '',
      paid_amount: '',
      delivery_date: new Date().toISOString().slice(0, 10),
      status: 'pending',
      notes: '',
    });
  };

  const startEdit = (o) => {
    setActiveDivision(o.division);
    setEditingOrderId(o.id);
    setOrderForm({
      company_id: String(o.company_id),
      product_name: o.product_name,
      qty: String(o.qty),
      unit_price: String(o.unit_price),
      paid_amount: String(o.paid_amount),
      delivery_date: o.delivery_date,
      status: o.status,
      notes: o.notes || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const updateStatus = (id, status) => {
    saveOrders(orders.map((o) => (o.id === id ? { ...o, status } : o)));
  };

  const deleteOrder = (id) => {
    if (!window.confirm('Delete this manufacturing/delivery order?')) return;
    saveOrders(orders.filter((o) => o.id !== id));
  };

  const divisionOrders = useMemo(
    () => orders.filter((o) => o.division === activeDivision),
    [orders, activeDivision]
  );

  return (
    <div className="space-y-5">
      {/* Header & 3 Division Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#0B3D2E] dark:text-[#F5E18E] flex items-center gap-2">
            <Factory className="w-5 h-5" />
            <span>{t('manufacturing.title')}</span>
          </h1>
          <p className="text-xs text-[#5A6B82] dark:text-[#94A3B8]">
            {t('manufacturing.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {DIVISIONS.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setActiveDivision(d.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeDivision === d.id
                  ? 'bg-[#0B3D2E] text-[#F5E18E] border border-[#D4AF37] shadow-sm'
                  : 'bg-white dark:bg-[#121E2C] text-[#5A6B82] border border-[#DCE5EF] dark:border-[#22354B]'
              }`}
            >
              {t(`manufacturing.div_${d.id}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {activeDivision === 'price_history' ? (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!priceForm.company_id || !priceForm.product_name.trim() || !priceForm.price) return;
                const comp = companies.find((c) => String(c.id) === String(priceForm.company_id));
                const existingIdx = priceList.findIndex(
                  (x) => String(x.company_id) === String(priceForm.company_id) && x.product_name.toLowerCase() === priceForm.product_name.trim().toLowerCase()
                );
                const item = {
                  id: existingIdx >= 0 ? priceList[existingIdx].id : Date.now(),
                  company_id: priceForm.company_id,
                  company_name: comp?.name || 'Company',
                  product_name: priceForm.product_name.trim(),
                  price: Number(priceForm.price),
                  updated_at: new Date().toLocaleDateString(),
                };
                const next = existingIdx >= 0
                  ? priceList.map((x, idx) => (idx === existingIdx ? item : x))
                  : [item, ...priceList];
                savePrices(next);
                setPriceForm({ company_id: priceForm.company_id, product_name: '', price: '' });
              }}
              className="water-glass-card p-4 rounded-3xl space-y-3 self-start"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-[#0B3D2E] dark:text-[#F5E18E] flex items-center gap-1.5">
                  <Tag className="w-4 h-4" />
                  <span>Set Company Product Price</span>
                </h2>
                <button
                  type="button"
                  onClick={() => setShowCompanyModal(true)}
                  className="px-2.5 py-1 rounded-lg bg-[#0B3D2E] text-[#F5E18E] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Building2 className="w-3 h-3" /> + Add Company
                </button>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Company *</label>
                <select
                  required
                  value={priceForm.company_id}
                  onChange={(e) => setPriceForm({ ...priceForm, company_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border bg-white dark:bg-[#0B131E] text-xs font-semibold"
                >
                  <option value="">-- Select Company --</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Product Name *</label>
                <input
                  required
                  list="uf-products-list"
                  value={priceForm.product_name}
                  onChange={(e) => setPriceForm({ ...priceForm, product_name: e.target.value })}
                  placeholder="Enter or choose product"
                  className="w-full px-3 py-2 rounded-xl border bg-white dark:bg-[#0B131E] text-xs font-semibold"
                />
                <datalist id="uf-products-list">
                  {products.map((p) => (
                    <option key={p.id} value={p.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Manufacturing Price ({currency}) *</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={priceForm.price}
                  onChange={(e) => setPriceForm({ ...priceForm, price: e.target.value })}
                  placeholder="0.00"
                  className="w-full px-3 py-2 rounded-xl border bg-white dark:bg-[#0B131E] text-xs font-bold"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#F1D27A] to-[#D4AF37] text-[#0B3D2E] font-black text-xs shadow-md cursor-pointer"
              >
                Save Company Price
              </button>
            </form>

            <div className="lg:col-span-2 water-glass-card p-4 rounded-3xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-black text-[#0B3D2E] dark:text-[#F5E18E]">
                  Company-Wise Manufacturing Price History ({priceList.filter((pr) => !priceForm.company_id || String(pr.company_id) === String(priceForm.company_id)).length})
                </h2>
                {priceForm.company_id && (
                  <button
                    type="button"
                    onClick={() => setPriceForm({ ...priceForm, company_id: '' })}
                    className="text-[11px] font-bold text-[#0B3D2E] dark:text-[#F5E18E] underline cursor-pointer"
                  >
                    Show All Companies
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead className="bg-[#F4F7FB] dark:bg-[#1A2A3D] text-left">
                    <tr>
                      <th className="px-3 py-2">Company Name</th>
                      <th className="px-3 py-2">Product</th>
                      <th className="px-3 py-2 text-right">Mfg Price</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE5EF] dark:divide-[#22354B]">
                    {priceList
                      .filter((pr) => !priceForm.company_id || String(pr.company_id) === String(priceForm.company_id))
                      .map((pr) => (
                      <tr key={pr.id}>
                        <td className="px-3 py-2 font-bold text-[#0B3D2E] dark:text-[#F5E18E]">{pr.company_name}</td>
                        <td className="px-3 py-2 font-semibold">{pr.product_name}</td>
                        <td className="px-3 py-2 text-right font-black">{formatCurrency(pr.price, currency)}</td>
                        <td className="px-3 py-2 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => setPriceForm({ company_id: String(pr.company_id), product_name: pr.product_name, price: String(pr.price) })}
                            className="text-[#0B3D2E] dark:text-[#D4AF37] font-bold hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => savePrices(priceList.filter((x) => x.id !== pr.id))}
                            className="text-rose-600 font-bold hover:underline"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                    {priceList.length === 0 && (
                      <tr><td colSpan={4} className="px-3 py-8 text-center text-[#5A6B82]">No company prices added yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : (
        <>
        {/* Left: Create / Edit Manufacturing & Delivery Order */}
        <form onSubmit={handleSaveOrder} className="water-glass-card p-4 rounded-3xl space-y-3 self-start">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-[#0B3D2E] dark:text-[#F5E18E] flex items-center gap-1.5">
              <Truck className="w-4 h-4" />
              <span>{editingOrderId ? t('manufacturing.edit_delivery_order') : t('manufacturing.new_delivery_order')}</span>
            </h2>
            <button
              type="button"
              onClick={() => setShowCompanyModal(true)}
              className="px-2.5 py-1 rounded-lg bg-[#0B3D2E] text-[#F5E18E] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Building2 className="w-3 h-3" /> {t('manufacturing.add_company')}
            </button>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Company *</label>
            <select
              required
              value={orderForm.company_id}
              onChange={(e) => {
                const newCompanyId = e.target.value;
                const mfgMatch = priceList.find(
                  (pr) => String(pr.company_id) === String(newCompanyId) && pr.product_name.toLowerCase() === orderForm.product_name.trim().toLowerCase()
                );
                setOrderForm({
                  ...orderForm,
                  company_id: newCompanyId,
                  unit_price: mfgMatch ? String(mfgMatch.price) : orderForm.unit_price,
                });
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#0B131E] text-xs font-semibold"
            >
              <option value="">-- Select Company --</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>{c.name} {c.phone ? `(${c.phone})` : ''}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Product / Item *</label>
            <input
              required
              list="uf-mfg-products-list"
              value={orderForm.product_name}
              onChange={(e) => {
                const val = e.target.value;
                const companyMfg = priceList.find(
                  (pr) => String(pr.company_id) === String(orderForm.company_id) && pr.product_name.toLowerCase() === val.trim().toLowerCase()
                );
                const anyMfg = companyMfg || priceList.find(
                  (pr) => pr.product_name.toLowerCase() === val.trim().toLowerCase()
                );
                const posFound = products.find((p) => p.name.toLowerCase() === val.trim().toLowerCase());
                setOrderForm({
                  ...orderForm,
                  product_name: val,
                  unit_price: anyMfg
                    ? String(anyMfg.price)
                    : posFound
                    ? String(posFound.selling_price || 0)
                    : orderForm.unit_price,
                });
              }}
              placeholder="Select or type manufacturing product"
              className="w-full px-3 py-2 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#0B131E] text-xs font-semibold"
            />
            <datalist id="uf-mfg-products-list">
              {Array.from(
                new Set([
                  ...priceList
                    .filter((pr) => !orderForm.company_id || String(pr.company_id) === String(orderForm.company_id))
                    .map((pr) => pr.product_name),
                  ...priceList.map((pr) => pr.product_name),
                ])
              ).map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Qty</label>
              <input
                type="number"
                min="1"
                required
                value={orderForm.qty}
                onChange={(e) => setOrderForm({ ...orderForm, qty: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border bg-white dark:bg-[#0B131E] text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Unit Price ({currency})</label>
              <input
                type="number"
                step="any"
                required
                value={orderForm.unit_price}
                onChange={(e) => setOrderForm({ ...orderForm, unit_price: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border bg-white dark:bg-[#0B131E] text-xs font-bold"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Paid Amount ({currency})</label>
              <input
                type="number"
                step="any"
                value={orderForm.paid_amount}
                onChange={(e) => setOrderForm({ ...orderForm, paid_amount: e.target.value })}
                placeholder="0"
                className="w-full px-3 py-2 rounded-xl border bg-white dark:bg-[#0B131E] text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Delivery Date *</label>
              <input
                type="date"
                required
                value={orderForm.delivery_date}
                onChange={(e) => setOrderForm({ ...orderForm, delivery_date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border bg-white dark:bg-[#0B131E] text-xs font-semibold"
              />
            </div>
          </div>

          {/* Live Amount & Credit/Advance Summary */}
          <div className="p-2.5 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B] text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-[#5A6B82]">Total Value:</span>
              <span className="font-black text-[#0B3D2E] dark:text-[#F5E18E]">{formatCurrency(totalAmount, currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A6B82]">{balanceDiff >= 0 ? 'Credit Due:' : 'Advance / Excess:'}</span>
              <span className={`font-black ${balanceDiff > 0 ? 'text-amber-600' : balanceDiff < 0 ? 'text-emerald-600' : 'text-[#5A6B82]'}`}>
                {formatCurrency(Math.abs(balanceDiff), currency)}
              </span>
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#F1D27A] to-[#D4AF37] text-[#0B3D2E] font-black text-xs shadow-md cursor-pointer"
          >
            {editingOrderId ? t('manufacturing.update_order') : t('manufacturing.create_order')}
          </button>
        </form>

        {/* Right: Delivery History & Stock/Amount Management */}
        <div className="lg:col-span-2 water-glass-card p-4 rounded-3xl space-y-3">
          <h2 className="text-sm font-black text-[#0B3D2E] dark:text-[#F5E18E] flex items-center gap-2">
            <Calendar className="w-4 h-4" />
            <span>{DIVISIONS.find((d) => d.id === activeDivision)?.label} — Delivery History ({divisionOrders.length})</span>
          </h2>

          <div className="space-y-2.5">
            {divisionOrders.map((o) => (
              <div key={o.id} className="p-3.5 rounded-2xl bg-white dark:bg-[#121E2C] border border-[#DCE5EF] dark:border-[#22354B] flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-black text-xs text-[#0B3D2E] dark:text-[#F5E18E]">{o.company_name}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      o.status === 'delivered'
                        ? 'bg-emerald-100 text-emerald-800'
                        : o.status === 'cancelled'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}>
                      {o.status}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      Number(o.balance_amount) <= 0
                        ? 'bg-emerald-100 text-emerald-800'
                        : Number(o.paid_amount) > 0
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-rose-100 text-rose-700'
                    }`}>
                      {Number(o.balance_amount) <= 0 ? 'PAID' : Number(o.paid_amount) > 0 ? 'PARTIAL' : 'UNPAID'}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-[#1C2736] dark:text-[#F1F5F9]">
                    {o.product_name} × {o.qty}
                  </div>
                  <div className="text-[11px] text-[#5A6B82]">
                    Delivery Date: <strong>{o.delivery_date}</strong>
                  </div>
                </div>

                <div className="text-right space-y-1">
                  <div className="text-xs font-black text-[#0B3D2E] dark:text-[#D4AF37]">
                    Total: {formatCurrency(o.total_amount, currency)} | Paid: {formatCurrency(o.paid_amount, currency)}
                  </div>
                  {o.balance_amount !== 0 && (
                    <div className={`text-[11px] font-bold ${o.balance_amount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                      {o.balance_amount > 0
                        ? `Credit Due: ${formatCurrency(o.balance_amount, currency)}`
                        : `Advance Given: ${formatCurrency(Math.abs(o.balance_amount), currency)}`}
                    </div>
                  )}
                  <div className="flex items-center justify-end gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setPayingOrder(o);
                        setPartialPayForm({
                          date: localToday(),
                          payment_method: 'cash',
                          account_id: String(accounts[0]?.id || 1),
                          amount: String(Math.max(0, o.balance_amount || 0)),
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#0B3D2E] text-[#F5E18E] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Wallet className="w-3 h-3" /> Pay / History
                    </button>
                    <button
                      type="button"
                      onClick={() => printDeliveryOrder(o)}
                      className="px-2 py-1 rounded-lg bg-[#F4F7FB] dark:bg-[#1A2A3D] text-[#0B3D2E] dark:text-[#F5E18E] border border-[#DCE5EF] dark:border-[#22354B] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3 h-3" /> Print
                    </button>
                    {o.status !== 'delivered' && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeliveringOrder(o);
                          setDeliveryPayForm({
                            account_id: String(accounts[0]?.id || 1),
                            payment_method: 'cash',
                            amount: String(Math.max(0, o.balance_amount || 0)),
                            date: localToday(),
                          });
                        }}
                        className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" /> Delivered
                      </button>
                    )}
                    {o.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => updateStatus(o.id, 'cancelled')}
                        className="px-2 py-1 rounded-lg bg-amber-600 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3 h-3" /> Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEdit(o)}
                      className="p-1 text-[#0B3D2E] dark:text-[#D4AF37] hover:bg-[#E6F2EB] rounded cursor-pointer"
                      title="Edit"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteOrder(o.id)}
                      className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {divisionOrders.length === 0 && (
              <div className="text-center py-10 text-xs text-[#5A6B82]">
                No delivery orders in this division yet.
              </div>
            )}
          </div>
        </div>
        </>
        )}
      </div>

      {/* Collect Partial Payment & Payment History Modal */}
      {payingOrder && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const amt = Number(partialPayForm.amount || 0);
              if (amt <= 0) {
                alert('Enter a valid amount');
                return;
              }
              const payEntry = {
                id: Date.now(),
                date: partialPayForm.date,
                payment_method: partialPayForm.payment_method,
                amount: amt,
              };
              const nextPaid = Number(payingOrder.paid_amount || 0) + amt;
              const nextBal = Number(payingOrder.total_amount || 0) - nextPaid;
              const updatedOrder = {
                ...payingOrder,
                paid_amount: nextPaid,
                balance_amount: nextBal,
                payment_history: [...(payingOrder.payment_history || []), payEntry],
              };
              saveOrders(orders.map((x) => (x.id === payingOrder.id ? updatedOrder : x)));
              adjustBankAccountBalance(partialPayForm.account_id, amt);
              setPayingOrder(updatedOrder);
              setPartialPayForm((f) => ({ ...f, amount: String(Math.max(0, nextBal)) }));
            }}
            className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#121E2C] p-6 space-y-4 border-2 border-[#5D4037] max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#0B3D2E] dark:text-[#F5E18E]">
                Payment &amp; History — {payingOrder.company_name}
              </h3>
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                Number(payingOrder.balance_amount) <= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
              }`}>
                {Number(payingOrder.balance_amount) <= 0 ? 'PAID' : 'PARTIAL'}
              </span>
            </div>

            {/* Previous Payment History Table */}
            <div className="p-3 rounded-2xl bg-[#FFFBF2] dark:bg-[#0B131E] border border-[#D4AF37]/40 space-y-2">
              <div className="text-xs font-black text-[#5D4037] dark:text-[#F5E18E]">
                Previous Payment History
              </div>
              <table className="min-w-full text-[11px]">
                <thead className="text-left text-[#5A6B82] border-b">
                  <tr>
                    <th className="py-1">DATE</th>
                    <th className="py-1">METHOD</th>
                    <th className="py-1 text-right">PAID</th>
                    <th className="py-1 text-right">RECEIPT</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(payingOrder.payment_history || []).map((ph) => (
                    <tr key={ph.id}>
                      <td className="py-1.5">{ph.date}</td>
                      <td className="py-1.5 uppercase">{ph.payment_method}</td>
                      <td className="py-1.5 text-right font-bold text-emerald-700">{formatCurrency(ph.amount, currency)}</td>
                      <td className="py-1.5 text-right space-x-1.5">
                        <button type="button" onClick={() => printPaymentReceipt(payingOrder, ph)} className="text-[#0B3D2E] font-bold hover:underline">
                          Print
                        </button>
                        <button type="button" onClick={() => sharePaymentWhatsApp(payingOrder, ph)} className="text-[#25D366] font-bold hover:underline">
                          WhatsApp
                        </button>
                      </td>
                    </tr>
                  ))}
                  {(!payingOrder.payment_history || payingOrder.payment_history.length === 0) && (
                    <tr><td colSpan={4} className="py-3 text-center text-[#5A6B82]">No payments recorded yet.</td></tr>
                  )}
                </tbody>
              </table>
              <div className="flex justify-between pt-2 border-t text-xs font-bold">
                <span>Total: {formatCurrency(payingOrder.total_amount, currency)}</span>
                <span className="text-emerald-700">Paid: {formatCurrency(payingOrder.paid_amount, currency)}</span>
                <span className="text-rose-600">Due: {formatCurrency(Math.max(0, payingOrder.balance_amount), currency)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-[#5A6B82] mb-1">Collection Date *</label>
                <input
                  type="date"
                  required
                  value={partialPayForm.date}
                  onChange={(e) => setPartialPayForm({ ...partialPayForm, date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-[#5A6B82] mb-1">Payment Method</label>
                <select
                  value={partialPayForm.payment_method}
                  onChange={(e) => setPartialPayForm({ ...partialPayForm, payment_method: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border font-semibold"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="net_banking">Net Banking</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-[#5A6B82] mb-1">Cash / Bank Account</label>
                <select
                  value={partialPayForm.account_id}
                  onChange={(e) => setPartialPayForm({ ...partialPayForm, account_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border font-semibold"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>{acc.account_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-[#5A6B82] mb-1">Amount Paid ({currency}) *</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={partialPayForm.amount}
                  onChange={(e) => setPartialPayForm({ ...partialPayForm, amount: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border font-black"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button type="submit" className="flex-1 py-2.5 rounded-full bg-gradient-to-r from-[#F1D27A] to-[#D4AF37] text-[#0B3D2E] font-black text-xs cursor-pointer">
                Collect Payment
              </button>
              <button type="button" onClick={() => setPayingOrder(null)} className="px-4 py-2.5 rounded-full border text-xs font-bold cursor-pointer">
                Close
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delivery & Payment Modal */}
      {deliveringOrder && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const amt = Number(deliveryPayForm.amount || 0);
              const newPaid = Number(deliveringOrder.paid_amount || 0) + amt;
              const newBal = Number(deliveringOrder.total_amount || 0) - newPaid;
              const newHistory = amt > 0
                ? [
                    ...(deliveringOrder.payment_history || []),
                    { id: Date.now(), date: deliveryPayForm.date, payment_method: deliveryPayForm.payment_method || 'cash', amount: amt },
                  ]
                : (deliveringOrder.payment_history || []);
              saveOrders(
                orders.map((o) =>
                  o.id === deliveringOrder.id
                    ? {
                        ...o,
                        status: 'delivered',
                        paid_amount: newPaid,
                        balance_amount: newBal,
                        payment_history: newHistory,
                        delivery_date: deliveryPayForm.date,
                        payment_method: deliveryPayForm.payment_method,
                      }
                    : o
                )
              );
              if (amt > 0) {
                adjustBankAccountBalance(deliveryPayForm.account_id || accounts[0]?.id, amt);
              }
              setDeliveringOrder(null);
            }}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#121E2C] p-6 space-y-3 border-2 border-[#5D4037]"
          >
            <h3 className="text-base font-black text-[#0B3D2E] dark:text-[#F5E18E]">
              Confirm Delivery &amp; Payment
            </h3>
            <div className="text-xs text-[#5A6B82]">
              {deliveringOrder.company_name} — {deliveringOrder.product_name} × {deliveringOrder.qty}
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Cash / Bank Account</label>
              <select
                value={deliveryPayForm.account_id}
                onChange={(e) => setDeliveryPayForm({ ...deliveryPayForm, account_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border text-xs font-semibold"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>{acc.account_name} ({acc.bank_name})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Amount Received ({currency})</label>
              <input
                type="number"
                step="any"
                value={deliveryPayForm.amount}
                onChange={(e) => setDeliveryPayForm({ ...deliveryPayForm, amount: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[#5A6B82] mb-1">Delivery Date</label>
              <input
                type="date"
                required
                value={deliveryPayForm.date}
                onChange={(e) => setDeliveryPayForm({ ...deliveryPayForm, date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border text-xs font-semibold"
              />
            </div>
            <div className="flex gap-2 pt-2">
              <button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#0B3D2E] text-[#F5E18E] font-bold text-xs cursor-pointer">
                Confirm Delivered
              </button>
              <button type="button" onClick={() => setDeliveringOrder(null)} className="px-4 py-2.5 rounded-xl border text-xs font-bold cursor-pointer">
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Company Modal */}
      {showCompanyModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <form onSubmit={handleAddCompany} className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#121E2C] p-6 space-y-3 border-2 border-[#5D4037]">
            <h3 className="text-base font-black text-[#0B3D2E] dark:text-[#F5E18E]">Add B2B Company</h3>
            <input
              required
              value={companyForm.name}
              onChange={(e) => setCompanyForm({ ...companyForm, name: e.target.value })}
              placeholder="Company Name *"
              className="w-full px-3 py-2 rounded-xl border text-xs"
            />
            <input
              value={companyForm.phone}
              onChange={(e) => setCompanyForm({ ...companyForm, phone: e.target.value })}
              placeholder="Phone Number"
              className="w-full px-3 py-2 rounded-xl border text-xs"
            />
            <input
              value={companyForm.address}
              onChange={(e) => setCompanyForm({ ...companyForm, address: e.target.value })}
              placeholder="Address"
              className="w-full px-3 py-2 rounded-xl border text-xs"
            />
            <div className="flex gap-2 pt-2">
              <button type="submit" className="flex-1 py-2 rounded-xl bg-[#0B3D2E] text-[#F5E18E] font-bold text-xs cursor-pointer">
                Save Company
              </button>
              <button type="button" onClick={() => setShowCompanyModal(false)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
