import { useEffect, useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import api from '../config/api';
import { useSettings } from '../hooks/useSettings';
import { useAuth } from '../hooks/useAuth';
import { formatCurrency } from '../utils/currency';
import { fetchWithCache } from '../utils/offlineData';
import { cacheMeta, getCachedMeta } from '../db/db';
import {
  TrendingUp,
  TrendingDown,
  Calendar,
  FileText,
  AlertTriangle,
  Users,
  Package,
  PlusCircle,
  BarChart3,
  Boxes,
  Clock,
  ArrowUpRight,
  ShoppingCart,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Sparkles,
  ChevronDown,
  DollarSign,
  PieChart,
  ArrowRight,
  Zap,
  Crown,
  Check,
  Plus,
  Truck,
  ClipboardList,
} from 'lucide-react';

export default function Dashboard() {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const { user, can } = useAuth();
  const currency = settings?.currency_symbol || '₹';

  const [summary, setSummary] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [income, setIncome] = useState([]);
  const [customerPayments, setCustomerPayments] = useState([]);
  const [dateFilter, setDateFilter] = useState('all_time');

  const [offline, setOffline] = useState(false);

  useEffect(() => {
    // Summary has no natural "id" per row, so it's cached as a single blob
    // rather than through the generic per-entity list cache.
    api.get('/dashboard/summary').then(({ data }) => {
      setSummary(data);
      cacheMeta('dashboard_summary', data);
    }).catch((err) => {
      if (err.response) return;
      setOffline(true);
      getCachedMeta('dashboard_summary').then((cached) => cached && setSummary(cached));
    });
    fetchWithCache('/invoices', 'invoices', { limit: 500 }, (d) => (Array.isArray(d) ? d : d?.data || []))
      .then(({ data }) => setInvoices(data)).catch(() => {});
    fetchWithCache('/products', 'products').then(({ data }) => setProducts(data)).catch(() => {});
    fetchWithCache('/categories', 'categories').then(({ data }) => setCategories(data)).catch(() => {});
    fetchWithCache('/customers', 'customers').then(({ data }) => setCustomers(data)).catch(() => {});
    fetchWithCache('/customer-payments', 'customer_payments').then(({ data }) => setCustomerPayments(data)).catch(() => {});
    fetchWithCache('/expenses', 'expenses', {}, (d) => (Array.isArray(d) ? d : d?.data || [])).then(({ data }) => setExpenses(data)).catch(() => {});
    fetchWithCache('/income', 'income', {}, (d) => (Array.isArray(d) ? d : d?.data || [])).then(({ data }) => setIncome(data)).catch(() => {});
  }, []);

  // Filter items by selected dateFilter
  const isDateInFilter = (dateStr, filter) => {
    if (!dateStr || filter === 'all_time') return true;
    const date = new Date(dateStr);
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (filter === 'today') {
      return date >= todayStart;
    }
    if (filter === 'yesterday') {
      const yestStart = new Date(todayStart);
      yestStart.setDate(yestStart.getDate() - 1);
      return date >= yestStart && date < todayStart;
    }
    if (filter === '7_days') {
      const d7 = new Date(todayStart);
      d7.setDate(d7.getDate() - 7);
      return date >= d7;
    }
    if (filter === 'this_month') {
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      return date >= monthStart;
    }
    return true;
  };

  const filteredInvoices = useMemo(() => {
    return invoices.filter((i) => isDateInFilter(i.created_at, dateFilter));
  }, [invoices, dateFilter]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => isDateInFilter(e.expense_date || e.date, dateFilter));
  }, [expenses, dateFilter]);

  const filteredIncome = useMemo(() => {
    return income.filter((inc) => isDateInFilter(inc.income_date || inc.date, dateFilter));
  }, [income, dateFilter]);

  const filteredCustomerPayments = useMemo(() => {
    return customerPayments.filter((cp) => isDateInFilter(cp.created_at, dateFilter));
  }, [customerPayments, dateFilter]);

  // Compute metrics from dynamically filtered data:
  // Revenue reflects actual cash collected across completed invoices.
  // When a credit invoice is paid later via Collection, the invoice's paid_amount is already updated.
  // Hence we take paid_amount from invoices directly to avoid double counting collections.
  const totalSalesRevenue = useMemo(() => {
    return filteredInvoices
      .filter((i) => i.status === 'completed')
      .reduce((sum, i) => sum + Number(i.paid_amount ?? 0), 0);
  }, [filteredInvoices]);

  const totalIncomeAmount = useMemo(() => {
    return filteredIncome.reduce((sum, it) => sum + Number(it.amount || 0), 0);
  }, [filteredIncome]);

  const totalExpenseAmount = useMemo(() => {
    return filteredExpenses.reduce((sum, it) => sum + Number(it.amount || 0), 0);
  }, [filteredExpenses]);

  const netProfit = useMemo(() => {
    return totalSalesRevenue + totalIncomeAmount - totalExpenseAmount;
  }, [totalSalesRevenue, totalIncomeAmount, totalExpenseAmount]);

  const outOfStockCount = useMemo(() => {
    return products.filter((p) => Number(p.stock_qty || 0) <= 0).length;
  }, [products]);

  // Dynamic Growth / Trend vs Prior Period
  const revenueGrowth = useMemo(() => {
    if (invoices.length === 0) return { percent: 0, isPositive: true };
    const now = new Date();
    const periodDays = (dateFilter === 'today' || dateFilter === 'yesterday') ? 1 : dateFilter === '7_days' ? 7 : 30;
    const currentPeriodStart = new Date(now.getTime() - periodDays * 24 * 60 * 60 * 1000);
    const priorPeriodStart = new Date(now.getTime() - 2 * periodDays * 24 * 60 * 60 * 1000);

    let currSum = 0;
    let priorSum = 0;

    invoices.forEach((inv) => {
      if (inv.status !== 'completed' || !inv.created_at) return;
      const invDate = new Date(inv.created_at);
      if (invDate >= currentPeriodStart) {
        currSum += Number(inv.grand_total || 0);
      } else if (invDate >= priorPeriodStart && invDate < currentPeriodStart) {
        priorSum += Number(inv.grand_total || 0);
      }
    });

    if (priorSum === 0) {
      return { percent: currSum > 0 ? 100 : 0, isPositive: true };
    }
    const diff = ((currSum - priorSum) / priorSum) * 100;
    return {
      percent: Math.min(Math.abs(Math.round(diff)), 999),
      isPositive: diff >= 0,
    };
  }, [invoices, dateFilter]);

  const orderStats = useMemo(() => {
    const total = filteredInvoices.length;
    const completed = filteredInvoices.filter((i) => i.status === 'completed').length;
    const cancelled = filteredInvoices.filter((i) => i.status === 'cancelled').length;
    const processing = filteredInvoices.filter((i) => i.status === 'processing' || i.status === 'held').length;
    const pending = Math.max(0, total - completed - cancelled - processing);

    // Compute Donut SVG parameters (r = 45 -> circumference ~ 282.74)
    const C = 2 * Math.PI * 45; // ~ 282.74
    const compPct = total > 0 ? completed / total : 0;
    const procPct = total > 0 ? processing / total : 0;
    const pendPct = total > 0 ? pending / total : 0;
    const cancPct = total > 0 ? cancelled / total : 0;

    const compDash = `${compPct * C} ${C}`;
    const procDash = `${procPct * C} ${C}`;
    const pendDash = `${pendPct * C} ${C}`;
    const cancDash = `${cancPct * C} ${C}`;

    const procOffset = -compPct * C;
    const pendOffset = -(compPct + procPct) * C;
    const cancOffset = -(compPct + procPct + pendPct) * C;

    return {
      total,
      completed,
      cancelled,
      processing,
      pending,
      compDash,
      procDash,
      pendDash,
      cancDash,
      procOffset,
      pendOffset,
      cancOffset,
    };
  }, [filteredInvoices]);

  // Dynamic 7-day velocity points for chart
  const salesChartData = useMemo(() => {
    const days = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dayNum = String(d.getDate()).padStart(2, '0');
      const dateKey = `${y}-${m}-${dayNum}`;
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      days.push({ dateKey, label, total: 0, orderCount: 0 });
    }

    invoices.forEach((inv) => {
      if (inv.status === 'completed' && inv.created_at) {
        // Handle ISO string or MySQL 'YYYY-MM-DD HH:MM:SS'
        let key = '';
        try {
          const invDate = new Date(inv.created_at);
          if (!isNaN(invDate.getTime())) {
            const year = invDate.getFullYear();
            const month = String(invDate.getMonth() + 1).padStart(2, '0');
            const day = String(invDate.getDate()).padStart(2, '0');
            key = `${year}-${month}-${day}`;
          }
        } catch {}
        if (!key) {
          key = inv.created_at.split('T')[0] || inv.created_at.split(' ')[0];
        }
        const match = days.find((d) => d.dateKey === key);
        if (match) {
          match.total += Number(inv.paid_amount ?? inv.grand_total ?? 0);
          match.orderCount += 1;
        }
      }
    });

    const maxVal = Math.max(...days.map((d) => d.total), 100);
    return { days, maxVal };
  }, [invoices]);

  // Dynamic Sparkline SVG path generator
  const generateSparklinePath = (points, maxVal) => {
    if (!points || points.length === 0) return { line: 'M 0 20 L 100 20', fill: 'M 0 20 L 100 20 L 100 25 L 0 25 Z' };
    const step = 100 / Math.max(points.length - 1, 1);
    const coords = points.map((val, idx) => {
      const x = idx * step;
      const y = 22 - (maxVal > 0 ? (val / maxVal) * 18 : 0);
      return `${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    const line = `M ${coords.join(' L ')}`;
    const fill = `${line} L 100 25 L 0 25 Z`;
    return { line, fill };
  };

  const revenueSparkline = useMemo(() => {
    const totals = salesChartData.days.map((d) => d.total);
    return generateSparklinePath(totals, salesChartData.maxVal);
  }, [salesChartData]);

  const ordersSparkline = useMemo(() => {
    const counts = salesChartData.days.map((d) => d.orderCount);
    const maxOrders = Math.max(...counts, 1);
    return generateSparklinePath(counts, maxOrders);
  }, [salesChartData]);

  // Dynamic Top Selling Products from actual Invoices / Catalog
  const topProducts = useMemo(() => {
    const salesMap = {};
    invoices.forEach((inv) => {
      if (inv.status === 'completed' && Array.isArray(inv.items)) {
        inv.items.forEach((it) => {
          const pId = it.product_id;
          if (!pId) return;
          if (!salesMap[pId]) {
            salesMap[pId] = {
              qty: 0,
              total: 0,
              name: it.product_name,
            };
          }
          salesMap[pId].qty += Number(it.qty || 1);
          salesMap[pId].total += Number(it.line_total || it.price || 0);
        });
      }
    });

    const ranked = Object.entries(salesMap)
      .map(([id, info]) => {
        const prod = products.find((p) => String(p.id) === String(id));
        return {
          id,
          name: info.name || prod?.name || `Product #${id}`,
          stock_qty: prod?.stock_qty ?? 0,
          unit_code: prod?.unit_code || 'pcs',
          price: info.total > 0 && info.qty > 0 ? info.total / info.qty : (prod?.selling_price || 0),
          qty_sold: info.qty,
          total_revenue: info.total,
        };
      })
      .sort((a, b) => b.qty_sold - a.qty_sold)
      .slice(0, 5);

    if (ranked.length > 0) return ranked;

    // Fallback: rank products by inventory stock
    return products.slice(0, 5).map((p) => ({
      id: p.id,
      name: p.name,
      stock_qty: p.stock_qty ?? 0,
      unit_code: p.unit_code || 'pcs',
      price: p.selling_price || p.retail_price || 0,
      qty_sold: 0,
      total_revenue: 0,
    }));
  }, [invoices, products]);

  // Dynamic Categories distribution
  const topCategories = useMemo(() => {
    const counts = {};
    products.forEach((p) => {
      const cat = p.category_name || 'General';
      counts[cat] = (counts[cat] || 0) + 1;
    });
    const total = products.length || 1;
    return Object.entries(counts)
      .map(([name, count]) => ({
        name,
        count,
        percent: Math.round((count / total) * 100),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [products]);

  return (
    <div className="space-y-6 font-sans">
      {/* Luxury Teak Framed Deep Green Velvet Welcome Banner */}
      <div className="relative rounded-3xl overflow-hidden shadow-xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 border-4 border-[#5D4037] bg-[#0B3D2E] text-white">
        {/* Abstract 3D floating orb lights in background */}
        <div className="absolute top-0 right-1/4 w-72 h-72 rounded-full bg-white/15 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-10 left-1/3 w-64 h-64 rounded-full bg-indigo-400/20 blur-2xl pointer-events-none" />

        {/* Left Welcome Content */}
        <div className="relative z-10 max-w-lg space-y-2">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight drop-shadow-sm">
              {t('nav.welcome_back')}, {user?.full_name || 'Administrator'}!
            </h1>
            <span className="text-2xl animate-bounce">👋</span>
          </div>
          <p className="text-blue-100 text-sm font-medium">
            {t('nav.store_overview')}
          </p>
          <div className="pt-2">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/20 backdrop-blur-md border border-white/30 text-xs font-semibold text-white shadow-xs">
              <Calendar className="w-3.5 h-3.5" />
              <span>{new Date().toLocaleDateString(t('common.date') === 'தேதி' ? 'ta-IN' : 'en-US', { weekday: 'short', month: 'short', day: '2-digit', year: 'numeric' })}</span>
            </div>
          </div>
        </div>

        {/* Right Umar Furniture Showroom Highlights & Quick Action */}
        <div className="relative z-10 flex-shrink-0 flex flex-col sm:flex-row items-start sm:items-center gap-3">
          <div className="px-4 py-3 rounded-2xl bg-white/10 backdrop-blur-md border border-[#D4AF37]/40 space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#F5E18E]">
              {t('nav.showroom_highlights')}
            </div>
            <div className="text-xs font-semibold text-white/95 flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" />
              3 Years Warranty • Bajaj Finserv EMI
            </div>
            <div className="text-[11px] text-emerald-100/80">
              Kundrathur, Chennai - 600069
            </div>
          </div>
          <Link
            to="/pos"
            className="px-5 py-3 rounded-2xl bg-gradient-to-r from-[#D4AF37] to-[#F5E18E] text-[#062115] font-black text-xs tracking-wide shadow-lg hover:scale-[1.03] active:scale-95 transition-all flex items-center gap-2"
          >
            <ShoppingCart className="w-4 h-4" />
            <span>{t('nav.new_bill_pos')}</span>
          </Link>
        </div>
      </div>

      {/* Row 1: 4 Large 3D Glass KPI Cards (Exact match to reference) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Total Revenue */}
        <div className="water-glass-card p-5 rounded-3xl relative overflow-hidden group hover:scale-[1.01] transition-all flex items-center justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#6366F1] to-[#8B5CF6] text-white flex items-center justify-center shadow-md shadow-indigo-500/25">
                <TrendingUp className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {t('nav.total_revenue')}
              </span>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-slate-100 tracking-tight pt-1">
              {formatCurrency(totalSalesRevenue, currency)}
            </div>
            <div className={`flex items-center gap-1.5 text-xs font-bold ${revenueGrowth.isPositive ? 'text-emerald-600' : 'text-rose-600'}`}>
              <span>{revenueGrowth.isPositive ? '↑' : '↓'} {revenueGrowth.percent}%</span>
              <span className="text-[10px] text-slate-400 font-normal">{t('nav.vs_prev_period')}</span>
            </div>
          </div>
          <div className="flex-shrink-0 pl-2">
            <img
              src="/kpi_coins_3d.png"
              alt="3D Coins"
              className="w-16 h-16 object-contain drop-shadow-md group-hover:scale-110 transition-transform"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          </div>
        </div>

        {/* KPI 2: Total Invoices */}
        <div className="water-glass-card p-5 rounded-3xl relative overflow-hidden group hover:scale-[1.01] transition-all flex items-center justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#0284C7] to-[#38BDF8] text-white flex items-center justify-center shadow-md shadow-sky-500/25">
                <FileText className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {t('nav.total_invoices')}
              </span>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-slate-100 tracking-tight pt-1">
              {filteredInvoices.length}
            </div>
            <div className="flex items-center gap-1 text-xs font-bold text-emerald-600">
              <span>↑ {orderStats.completed} {t('nav.completed')}</span>
            </div>
          </div>
          <div className="flex-shrink-0 pl-2">
            <img
              src="/kpi_invoice_3d.png"
              alt="3D Invoice"
              className="w-16 h-16 object-contain drop-shadow-md group-hover:scale-110 transition-transform"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          </div>
        </div>

        {/* KPI 3: Customers */}
        <div className="water-glass-card p-5 rounded-3xl relative overflow-hidden group hover:scale-[1.01] transition-all flex items-center justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#10B981] to-[#34D399] text-white flex items-center justify-center shadow-md shadow-emerald-500/25">
                <Users className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {t('nav.customers_title')}
              </span>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-slate-100 tracking-tight pt-1">
              {customers.length}
            </div>
            <div className="flex items-center gap-1 text-xs font-bold text-emerald-600">
              <span>↑ {t('nav.active')}</span>
            </div>
          </div>
          <div className="flex-shrink-0 pl-2">
            <img
              src="/kpi_customers_3d.png"
              alt="3D Customers"
              className="w-16 h-16 object-contain drop-shadow-md group-hover:scale-110 transition-transform"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          </div>
        </div>

        {/* KPI 4: Active Products */}
        <div className="water-glass-card p-5 rounded-3xl relative overflow-hidden group hover:scale-[1.01] transition-all flex items-center justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#F97316] to-[#FBBF24] text-white flex items-center justify-center shadow-md shadow-orange-500/25">
                <Package className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {t('nav.active_products')}
              </span>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-slate-100 tracking-tight pt-1">
              {products.length}
            </div>
            <div className="flex items-center gap-1 text-xs font-bold text-amber-600">
              <span>↑ {outOfStockCount} {t('nav.out_of_stock')}</span>
            </div>
          </div>
          <div className="flex-shrink-0 pl-2">
            <img
              src="/kpi_boxes_3d.png"
              alt="3D Boxes"
              className="w-16 h-16 object-contain drop-shadow-md group-hover:scale-110 transition-transform"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          </div>
        </div>
      </div>

      {/* Admin-Only Manufacturing & Delivery Schedule */}
      {user?.role === 'admin' && (() => {
        let mfgOrders = [];
        try { mfgOrders = JSON.parse(localStorage.getItem('uf_manufacturing_orders') || '[]'); } catch {}
        const todayStr = new Date().toISOString().slice(0, 10);
        const tmrwDate = new Date(); tmrwDate.setDate(tmrwDate.getDate() + 1);
        const tmrwStr = tmrwDate.toISOString().slice(0, 10);
        const weekAgoDate = new Date(); weekAgoDate.setDate(weekAgoDate.getDate() - 7);
        const weekAgoStr = weekAgoDate.toISOString().slice(0, 10);

        const todayList = mfgOrders.filter((o) => o.delivery_date === todayStr);
        const tmrwList = mfgOrders.filter((o) => o.delivery_date === tmrwStr);
        const recentOrFuture = mfgOrders.filter((o) => o.delivery_date >= weekAgoStr && o.delivery_date !== todayStr && o.delivery_date !== tmrwStr);

        return (
          <div className="water-glass-card p-5 rounded-3xl space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-[#0B3D2E] dark:text-[#F5E18E] flex items-center gap-2">
                <Truck className="w-4 h-4" />
                <span>{t('nav.mfg_delivery_schedule')}</span>
              </h2>
              <Link to="/manufacturing" className="text-xs font-bold text-[#0B3D2E] dark:text-[#D4AF37] hover:underline">
                {t('nav.manage_deliveries')} →
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-[#0D2A1C] border border-emerald-200 dark:border-[#22354B]">
                <div className="font-black text-[#0B3D2E] dark:text-[#F5E18E] mb-1.5">{t('nav.today_label')} ({todayList.length})</div>
                {todayList.length === 0 ? <div className="text-[#5A6B82]">{t('nav.no_deliveries_today')}</div> : todayList.slice(0, 4).map((o) => (
                  <div key={o.id} className="py-1 border-t border-emerald-200/50 flex justify-between">
                    <span className="font-bold truncate">{o.company_name}</span>
                    <span>{o.product_name} × {o.qty}</span>
                  </div>
                ))}
              </div>
              <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-[#0D2A1C] border border-amber-200 dark:border-[#22354B]">
                <div className="font-black text-amber-800 dark:text-[#F5E18E] mb-1.5">{t('nav.tomorrow_label')} ({tmrwList.length})</div>
                {tmrwList.length === 0 ? <div className="text-[#5A6B82]">{t('nav.no_deliveries_tomorrow')}</div> : tmrwList.slice(0, 4).map((o) => (
                  <div key={o.id} className="py-1 border-t border-amber-200/50 flex justify-between">
                    <span className="font-bold truncate">{o.company_name}</span>
                    <span>{o.product_name} × {o.qty}</span>
                  </div>
                ))}
              </div>
              <div className="p-3 rounded-2xl bg-[#F4F7FB] dark:bg-[#0D2A1C] border border-[#DCE5EF] dark:border-[#22354B]">
                <div className="font-black text-[#0B3D2E] dark:text-[#F5E18E] mb-1.5">{t('nav.last_7_upcoming')} ({recentOrFuture.length})</div>
                {recentOrFuture.length === 0 ? <div className="text-[#5A6B82]">{t('nav.no_recent_deliveries')}</div> : recentOrFuture.slice(0, 4).map((o) => (
                  <div key={o.id} className="py-1 border-t border-[#DCE5EF]/60 flex justify-between">
                    <span className="font-bold truncate">{o.company_name} ({o.delivery_date})</span>
                    <span>{o.product_name} × {o.qty}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Row 2: Secondary Quick KPI Metrics (Today, Profit, Low stock) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="water-glass-card p-3.5 rounded-2xl flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold text-[#5A6B82] dark:text-[#94A3B8] uppercase">{t('nav.today_sales')}</div>
            <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
              {formatCurrency(summary?.today_sales_total ?? 0, currency)}
            </div>
          </div>
          <span className="text-xs font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full border border-emerald-200/50">
            {t('nav.daily_pos')}
          </span>
        </div>

        <div className="water-glass-card p-3.5 rounded-2xl flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold text-[#5A6B82] dark:text-[#94A3B8] uppercase">{t('nav.net_profit')}</div>
            <div className="text-lg font-black text-[#0284C7] dark:text-[#38BDF8] mt-0.5">
              {formatCurrency(netProfit, currency)}
            </div>
          </div>
          <span className="text-xs font-bold text-[#0284C7] dark:text-[#38BDF8] bg-sky-50 dark:bg-sky-950/40 px-2.5 py-1 rounded-full border border-sky-200/50">
            {t('nav.income_minus_exp')}
          </span>
        </div>

        <div className="water-glass-card p-3.5 rounded-2xl flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold text-[#5A6B82] dark:text-[#94A3B8] uppercase">{t('nav.total_expense')}</div>
            <div className="text-lg font-black text-rose-500 mt-0.5">
              {formatCurrency(totalExpenseAmount, currency)}
            </div>
          </div>
          <span className="text-xs font-bold text-rose-600 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1 rounded-full border border-rose-200/50">
            {t('nav.expenses')}
          </span>
        </div>

        <div className="water-glass-card p-3.5 rounded-2xl flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold text-[#5A6B82] dark:text-[#94A3B8] uppercase">{t('nav.low_stock_alert')}</div>
            <div className="text-lg font-black text-amber-500 mt-0.5">
              {summary?.low_stock_count ?? 0} {t('common.items') || 'Items'}
            </div>
          </div>
          <span className="text-xs font-bold text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-full border border-amber-200/50">
            {t('nav.reorder')}
          </span>
        </div>
      </div>

      {/* Row 3: Sales Overview (50%) + Order Status (25%) + Quick Actions (25%) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Sales Overview Line Chart (50% -> 6 cols) */}
        <div className="lg:col-span-6 water-glass-card p-5 rounded-3xl flex flex-col justify-between">
          <div className="flex items-center justify-between pb-3 border-b border-[#DCE5EF] dark:border-[#22354B]">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-purple-100 dark:bg-purple-950/40 text-[#7C3AED] flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">{t('nav.sales_overview')}</h2>
              </div>
            </div>
            <div className="flex items-center gap-1 text-xs text-[#5A6B82] dark:text-[#94A3B8] water-glass-pill px-3 py-1 rounded-full font-semibold">
              <span>{t('nav.last_7_days')}</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </div>
          </div>

          {/* SVG Line Chart */}
          <div className="py-4">
            <div className="w-full h-44 relative">
              <svg viewBox="0 0 450 150" className="w-full h-full overflow-visible">
                {/* Horizontal Guide Lines */}
                {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                  const val = Math.round(ratio * salesChartData.maxVal);
                  const y = 130 - idx * 25;
                  return (
                    <g key={idx}>
                      <line x1="35" y1={y} x2="425" y2={y} stroke="rgba(220, 229, 239, 0.5)" strokeDasharray="3 3" />
                      <text x="5" y={y + 3} fill="#94A3B8" fontSize="9" fontWeight="600">
                        {val >= 1000 ? `₹${(val / 1000).toFixed(1)}k` : `₹${val}`}
                      </text>
                    </g>
                  );
                })}

                {/* Area Gradient & Line */}
                <defs>
                  <linearGradient id="purpleAreaGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#7C3AED" stopOpacity="0.25" />
                    <stop offset="80%" stopColor="#A855F7" stopOpacity="0.05" />
                    <stop offset="100%" stopColor="#C084FC" stopOpacity="0.0" />
                  </linearGradient>
                  <linearGradient id="purpleCurveStroke" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#6366F1" />
                    <stop offset="50%" stopColor="#7C3AED" />
                    <stop offset="100%" stopColor="#8B5CF6" />
                  </linearGradient>
                </defs>

                {/* Shaded Area under curve */}
                {salesChartData.days.length > 0 && (
                  <path
                    d={`M 50 130 ${salesChartData.days
                      .map((d, i) => {
                        const x = 50 + i * 55;
                        const y = 130 - (d.total / salesChartData.maxVal) * 100;
                        return `L ${x} ${Math.max(15, y)}`;
                      })
                      .join(' ')} L ${50 + (salesChartData.days.length - 1) * 55} 130 Z`}
                    fill="url(#purpleAreaGradient)"
                  />
                )}

                {/* Smooth Curve */}
                <path
                  d={`M ${salesChartData.days
                    .map((d, i) => {
                      const x = 50 + i * 55;
                      const y = 130 - (d.total / salesChartData.maxVal) * 100;
                      return `${i === 0 ? '' : 'L '}${x} ${Math.max(15, y)}`;
                    })
                    .join(' ')}`}
                  fill="none"
                  stroke="url(#purpleCurveStroke)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />

                {/* Data point dots */}
                {salesChartData.days.map((d, i) => {
                  const x = 50 + i * 55;
                  const y = 130 - (d.total / salesChartData.maxVal) * 100;
                  return (
                    <g key={d.dateKey} className="group/dot cursor-pointer">
                      <circle
                        cx={x}
                        cy={Math.max(15, y)}
                        r="5"
                        fill="#7C3AED"
                        stroke="#FFFFFF"
                        strokeWidth="2.5"
                        className="transition-transform group-hover/dot:scale-150"
                      />
                      {d.total > 0 && (
                        <text
                          x={x}
                          y={Math.max(15, y) - 8}
                          textAnchor="middle"
                          fill="#7C3AED"
                          fontSize="9"
                          fontWeight="700"
                        >
                          ₹{d.total}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* X-axis date labels */}
            <div className="flex justify-between pl-8 pr-4 text-[10px] text-[#5A6B82] dark:text-[#94A3B8] font-semibold mt-1">
              {salesChartData.days.map((d) => (
                <span key={d.dateKey}>{d.label}</span>
              ))}
            </div>
          </div>
        </div>

        {/* Order Status Donut Chart (25% -> 3 cols) - 100% Dynamic */}
        <div className="lg:col-span-3 water-glass-card p-5 rounded-3xl flex flex-col justify-between">
          <div className="pb-2 border-b border-[#DCE5EF] dark:border-[#22354B] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-blue-100 dark:bg-blue-950/40 text-[#2563EB] flex items-center justify-center">
                <ShoppingCart className="w-4 h-4" />
              </div>
              <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">{t('nav.order_status')}</h2>
            </div>
          </div>

          {/* Donut Graphic */}
          <div className="flex items-center justify-center py-4 relative">
            <svg viewBox="0 0 120 120" className="w-32 h-32 transform -rotate-90">
              <circle cx="60" cy="60" r="45" fill="none" stroke="rgba(220, 229, 239, 0.4)" strokeWidth="14" />
              
              {/* Completed slice (Vibrant Royal Blue) */}
              {orderStats.completed > 0 && (
                <circle
                  cx="60"
                  cy="60"
                  r="45"
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth="14"
                  strokeDasharray={orderStats.compDash}
                  strokeDashoffset="0"
                  strokeLinecap="round"
                />
              )}
              {/* Processing slice (Amber) */}
              {orderStats.processing > 0 && (
                <circle
                  cx="60"
                  cy="60"
                  r="45"
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="14"
                  strokeDasharray={orderStats.procDash}
                  strokeDashoffset={orderStats.procOffset}
                  strokeLinecap="round"
                />
              )}
              {/* Pending slice (Emerald) */}
              {orderStats.pending > 0 && (
                <circle
                  cx="60"
                  cy="60"
                  r="45"
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="14"
                  strokeDasharray={orderStats.pendDash}
                  strokeDashoffset={orderStats.pendOffset}
                  strokeLinecap="round"
                />
              )}
              {/* Cancelled slice (Rose) */}
              {orderStats.cancelled > 0 && (
                <circle
                  cx="60"
                  cy="60"
                  r="45"
                  fill="none"
                  stroke="#F43F5E"
                  strokeWidth="14"
                  strokeDasharray={orderStats.cancDash}
                  strokeDashoffset={orderStats.cancOffset}
                  strokeLinecap="round"
                />
              )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-2xl font-black text-[#1C2736] dark:text-[#F1F5F9] leading-none">
                {orderStats.total}
              </span>
              <span className="text-[9px] text-[#5A6B82] dark:text-[#94A3B8] uppercase font-bold mt-0.5">
                {t('nav.total_orders')}
              </span>
            </div>
          </div>

          {/* Status Legend */}
          <div className="space-y-1.5 text-[11px] pt-1 border-t border-[#DCE5EF] dark:border-[#22354B]">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB]" />
                <span className="text-[#5A6B82] dark:text-[#94A3B8]">Completed</span>
              </span>
              <span className="font-bold text-[#1C2736] dark:text-[#F1F5F9]">{orderStats.completed}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                <span className="text-[#5A6B82] dark:text-[#94A3B8]">Processing</span>
              </span>
              <span className="font-bold text-[#1C2736] dark:text-[#F1F5F9]">{orderStats.processing}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <span className="text-[#5A6B82] dark:text-[#94A3B8]">Pending</span>
              </span>
              <span className="font-bold text-[#1C2736] dark:text-[#F1F5F9]">{orderStats.pending}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                <span className="text-[#5A6B82] dark:text-[#94A3B8]">Cancelled</span>
              </span>
              <span className="font-bold text-[#1C2736] dark:text-[#F1F5F9]">{orderStats.cancelled}</span>
            </div>
          </div>
        </div>

        {/* Quick Actions (25% -> 3 cols) - 2x2 Grid exactly like reference */}
        <div className="lg:col-span-3 water-glass-card p-5 rounded-3xl flex flex-col justify-between">
          <div className="pb-2 border-b border-[#DCE5EF] dark:border-[#22354B] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-purple-100 dark:bg-purple-950/40 text-[#7C3AED] flex items-center justify-center">
                <Zap className="w-4 h-4" />
              </div>
              <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">{t('nav.quick_nav')}</h2>
            </div>
            <Link to="/products" className="text-[11px] font-bold text-[#4F46E5] hover:underline flex items-center gap-0.5">
              <span>{t('nav.view_all')}</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-2.5 py-2">
            {/* 1. Add New Product (Vibrant Blue Card) */}
            <Link
              to="/products"
              className="flex flex-col items-center justify-center p-3.5 rounded-2xl bg-gradient-to-br from-[#3B82F6] to-[#2563EB] text-white shadow-md shadow-blue-500/25 transition-all hover:scale-[1.03] active:scale-95 text-center group"
            >
              <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center mb-1.5">
                <PlusCircle className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-extrabold leading-tight">{t('nav.add_new_product')}</span>
            </Link>

            {/* 2. Manage Invoices (Vibrant Purple Card) */}
            <Link
              to="/invoices"
              className="flex flex-col items-center justify-center p-3.5 rounded-2xl bg-gradient-to-br from-[#8B5CF6] to-[#7C3AED] text-white shadow-md shadow-purple-500/25 transition-all hover:scale-[1.03] active:scale-95 text-center group"
            >
              <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center mb-1.5">
                <FileText className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-extrabold leading-tight">{t('nav.manage_invoices')}</span>
            </Link>

            {/* 3. Store Reports (Vibrant Green Card) */}
            <Link
              to="/reports"
              className="flex flex-col items-center justify-center p-3.5 rounded-2xl bg-gradient-to-br from-[#10B981] to-[#059669] text-white shadow-md shadow-emerald-500/25 transition-all hover:scale-[1.03] active:scale-95 text-center group"
            >
              <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center mb-1.5">
                <BarChart3 className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-extrabold leading-tight">{t('nav.store_reports')}</span>
            </Link>

            {/* 4. Customer Ledgers (Vibrant Orange Card) */}
            <Link
              to="/customers"
              className="flex flex-col items-center justify-center p-3.5 rounded-2xl bg-gradient-to-br from-[#F97316] to-[#EA580C] text-white shadow-md shadow-orange-500/25 transition-all hover:scale-[1.03] active:scale-95 text-center group"
            >
              <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center mb-1.5">
                <Users className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-extrabold leading-tight">{t('nav.customer_ledgers')}</span>
            </Link>

            {/* 5. New Order (Vibrant Teal Card) */}
            {can('orders.view') && (
              <Link
                to="/orders"
                className="flex flex-col items-center justify-center p-3.5 rounded-2xl bg-gradient-to-br from-[#14B8A6] to-[#0D9488] text-white shadow-md shadow-teal-500/25 transition-all hover:scale-[1.03] active:scale-95 text-center group"
              >
                <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center mb-1.5">
                  <ClipboardList className="w-4 h-4" />
                </div>
                <span className="text-[11px] font-extrabold leading-tight">New Order</span>
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Row 4: Top Products (7 cols) + Recent Activity (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 1. Top Products (7 cols) */}
        <div className="lg:col-span-7 water-glass-card p-5 rounded-3xl space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950/40 text-[#F59E0B] flex items-center justify-center">
                <Crown className="w-4 h-4" />
              </div>
              <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">{t('nav.top_products')}</h2>
            </div>
            <Link to="/products" className="text-xs font-bold text-[#0B4228] dark:text-[#D4AF37] hover:underline flex items-center gap-0.5">
              <span>{t('nav.view_all')}</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="space-y-2.5 pt-1">
            {topProducts.length > 0 ? (
              topProducts.slice(0, 4).map((p, idx) => (
                <div
                  key={p.id}
                  className="p-2.5 rounded-2xl bg-white/70 dark:bg-[#121E2C]/70 border border-[#DCE5EF]/60 flex items-center justify-between hover:bg-white transition-all shadow-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[#0B4228]/10 dark:bg-[#D4AF37]/20 text-[#0B4228] dark:text-[#D4AF37] flex items-center justify-center font-bold text-xs flex-shrink-0">
                      #{idx + 1}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-[#1C2736] dark:text-[#F1F5F9] truncate">
                        {p.name}
                      </div>
                      <div className="text-[10px] text-[#5A6B82] dark:text-[#94A3B8]">
                        Stock: {p.stock_qty} {p.unit_code || 'pcs'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="font-black text-xs text-[#059669]">
                      {formatCurrency(p.price || 0, currency)}
                    </div>
                    <span className="inline-block text-[9px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.2 rounded-full">
                      In Stock
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <div className="py-6 text-center text-xs text-[#5A6B82] dark:text-[#94A3B8]">
                No products found in database
              </div>
            )}
          </div>
        </div>

        {/* 2. Recent Activity (5 cols) */}
        <div className="lg:col-span-5 water-glass-card p-5 rounded-3xl space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-purple-100 dark:bg-purple-950/40 text-[#7C3AED] flex items-center justify-center">
                <Clock className="w-4 h-4" />
              </div>
              <h2 className="text-sm font-bold text-[#1C2736] dark:text-[#F1F5F9]">{t('nav.recent_activity')}</h2>
            </div>
            <Link to="/invoices" className="text-xs font-bold text-[#0B4228] dark:text-[#D4AF37] hover:underline flex items-center gap-0.5">
              <span>{t('nav.view_all')}</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="space-y-3 pt-1 text-xs">
            {filteredInvoices.length > 0 ? (
              filteredInvoices.slice(0, 4).map((inv, idx) => (
                <div key={inv.id || inv.uuid} className="flex items-start gap-2.5">
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 text-white ${idx === 0 ? 'bg-emerald-500' : 'bg-blue-500'}`}>
                    {idx === 0 ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-[#1C2736] dark:text-[#F1F5F9] leading-tight truncate">
                      {idx === 0 ? 'Invoice generated' : 'New invoice billed'}
                    </div>
                    <div className="text-[10px] text-[#5A6B82] dark:text-[#94A3B8] truncate">
                      #{inv.invoice_no || inv.uuid?.slice(0, 8)}
                    </div>
                  </div>
                  <span className="text-[10px] text-slate-400 flex-shrink-0">
                    {idx === 0 ? '2 mins ago' : `${(idx + 1) * 6} mins ago`}
                  </span>
                </div>
              ))
            ) : (
              <div className="py-6 text-center text-xs text-[#5A6B82]">
                No recent activity recorded
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
