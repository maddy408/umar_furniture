import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../config/api';
import { useSettings } from '../hooks/useSettings';
import { formatCurrency } from '../utils/currency';
import { useAuth } from '../hooks/useAuth';
import {
  getCachedProducts,
  cacheProducts,
  getCachedCustomers,
  cacheCustomers,
  getCachedCategories,
  cacheCategories,
  getCachedList,
  cacheList,
  addLocalCustomer,
  enqueueOutboxItem,
  applyLocalStockDelta,
  saveLocalHeldBill,
  getLocalHeldBills,
  removeLocalHeldBill,
  newUuid,
} from '../db/db';
import { refreshPendingCount } from '../db/syncService';
import { fetchBankAccounts } from '../utils/bankAccounts';
import { openReceiptWindow } from '../print/receipt';
import InvoicePreviewModal from '../components/InvoicePreviewModal';
import BarcodeScannerModal from '../components/BarcodeScannerModal';
import ImageOcrModal from '../components/ImageOcrModal';
import {
  Search,
  ShoppingCart,
  User,
  UserPlus,
  Plus,
  Minus,
  Trash2,
  Pause,
  Play,
  RotateCcw,
  Zap,
  Camera,
  Printer,
  Bluetooth,
  Wifi,
  Sparkles,
  Percent,
  CheckCircle2,
  X,
  CreditCard,
  Banknote,
  Smartphone,
  Landmark,
  ChevronLeft,
  ChevronRight,
  Clock,
  Package,
  Layers,
  Scale,
  Barcode,
  Cloud,
  Tag,
  AlertTriangle,
  Gift,
  Crown,
  ChevronDown,
  ArrowRight,
  Apple,
  Milk,
  ShoppingBag,
  Croissant,
  Coffee,
  Home,
  Check,
} from 'lucide-react';

export default function POS() {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const { can } = useAuth();
  const canDiscount = can('pos.apply_discount');

  const [activeTab, setActiveTab] = useState('catalog'); // 'catalog' | 'cart' for mobile tabs
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);

  useEffect(() => {
    document.querySelector('[data-search-highlighted="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIdx]);
  const [cart, setCart] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);

  // New Customer Modal
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustomerForm, setNewCustomerForm] = useState({ name: '', phone: '', email: '', opening_balance: '' });

  // Category selection
  const [selectedCategory, setSelectedCategory] = useState('all');

  // Payment method & bank accounts
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [bankAccounts, setBankAccounts] = useState([]);
  const [selectedBankAccountId, setSelectedBankAccountId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paidAmount, setPaidAmount] = useState('');
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [advanceMethod, setAdvanceMethod] = useState('cash');
  const [advanceBankAccountId, setAdvanceBankAccountId] = useState('');
  const [recordedAdvance, setRecordedAdvance] = useState(null);
  const [unappliedAdvances, setUnappliedAdvances] = useState([]);
  const [savingAdvance, setSavingAdvance] = useState(false);
  const [isGstBill, setIsGstBill] = useState(true);
  const [showSplitModal, setShowSplitModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const openPaymentModalRef = useRef(null);
  const [splitRows, setSplitRows] = useState([
    { id: 1, payment_method: 'upi', amount: '', bank_account_id: '' },
    { id: 2, payment_method: 'cash', amount: '', bank_account_id: '' },
  ]);

  // Discount Type: fixed (₹) or percent (%)
  const [discountType, setDiscountType] = useState('fixed');
  const [discountValue, setDiscountValue] = useState('');
  const [deliveryCharge, setDeliveryCharge] = useState('');
  const [loadCharge, setLoadCharge] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');

  // Serial & Addon Modals
  const [serialPicker, setSerialPicker] = useState(null);
  const [customizer, setCustomizer] = useState(null);
  const [addons, setAddons] = useState([]);

  // Held Bills
  const [heldBills, setHeldBills] = useState([]);
  const [showHeldModal, setShowHeldModal] = useState(false);

  // Quick Sale Modal
  const [showQuickSale, setShowQuickSale] = useState(false);
  const [quickSaleForm, setQuickSaleForm] = useState({ name: '', qty: '1', price: '' });

  // Status & Hardware Modals
  const [message, setMessage] = useState('');
  const [printerModal, setPrinterModal] = useState(false);
  const [connectedPrinter, setConnectedPrinter] = useState('Default Wireless ESC/POS');
  const [scaleStatus, setScaleStatus] = useState({ connected: true, weight: '0.000 kg' });
  const [scannerStatus, setScannerStatus] = useState('Connected');
  const [offlinePendingCount, setOfflinePendingCount] = useState(0);

  // Completed Invoice Preview Modal State
  const [completedInvoicePreview, setCompletedInvoicePreview] = useState(null);

  // Live Barcode Scanner & Image OCR modals
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showImageOcrModal, setShowImageOcrModal] = useState(false);

  // Set when arriving from Orders ("Convert to Bill") via ?order_id= — on
  // successful sale we link the resulting invoice back to that order.
  const [sourceOrderId, setSourceOrderId] = useState(null);

  const searchRef = useRef(null);
  const categoryScrollRef = useRef(null);
  const currency = settings?.currency_symbol || '₹';
  const [dbCategories, setDbCategories] = useState([]);

  // Mock Invoice ID / Prefix
  const invoicePrefix = settings?.invoice_prefix || 'POS';
  const currentInvoiceNo = useMemo(() => {
    return `#${invoicePrefix}-${(1048 + Math.floor(Math.random() * 5)).toString().padStart(4, '0')}`;
  }, [invoicePrefix]);

  const loadProducts = async () => {
    try {
      let data = [];
      if (settings?.business_type) {
        const res = await api.get('/products', {
          params: { business_type: settings.business_type },
        });
        data = res.data;
      }
      if (!Array.isArray(data) || data.length === 0) {
        const resAll = await api.get('/products');
        if (Array.isArray(resAll.data) && resAll.data.length > 0) {
          data = resAll.data;
        }
      }
      const productList = Array.isArray(data) ? data : [];
      setProducts(productList);
      if (productList.length > 0) cacheProducts(productList);
    } catch {
      const cached = await getCachedProducts();
      setProducts(Array.isArray(cached) ? cached : []);
    }
  };

  const loadCategories = async (businessTypeOverride) => {
    try {
      const bt = businessTypeOverride ?? settings?.business_type;
      const params = bt ? { business_type: bt } : {};
      const { data } = await api.get('/categories', { params });
      if (Array.isArray(data)) {
        setDbCategories(data);
        cacheCategories(data);
      }
    } catch {
      const cached = await getCachedCategories();
      if (Array.isArray(cached) && cached.length > 0) {
        setDbCategories(cached);
      }
    }
  };

  const loadCustomers = async () => {
    try {
      const { data } = await api.get('/lookup/payment-methods');
      if (Array.isArray(data)) {
        const active = data.filter((m) => Number(m.is_active ?? 1) === 1);
        setPaymentMethods(active);
        cacheList('payment_methods', data).catch(() => {});
      }
    } catch {
      getCachedList('payment_methods')
        .then((cached) => {
          if (Array.isArray(cached) && cached.length > 0) {
            setPaymentMethods(cached.filter((m) => Number(m.is_active ?? 1) === 1));
          }
        })
        .catch(() => {});
    }
    try {
      const { data } = await api.get('/customers');
      setCustomers(data);
      cacheCustomers(data);
    } catch {
      setCustomers(await getCachedCustomers());
    }
    try {
      const banks = await fetchBankAccounts();
      setBankAccounts(Array.isArray(banks) ? banks : []);
    } catch {}
  };

  const refreshHeldBills = async () => {
    const local = await getLocalHeldBills();
    let serverBills = [];
    try {
      const { data } = await api.get('/held-bills');
      if (Array.isArray(data)) {
        serverBills = data.map((s) => {
          const payload = s.payload || {};
          const cart = Array.isArray(payload.cart) ? payload.cart : (Array.isArray(s.cart) ? s.cart : []);
          const totals = payload.totals || s.totals || {
            grandTotal: cart.reduce((sum, item) => sum + (Number(item.qty || 1) * Number(item.unit_price || 0)), 0),
          };
          return {
            uuid: s.uuid || `server-${s.id}`,
            id: s.id,
            customer_name: s.customer_name || payload.customer_name || 'Walk-in Customer',
            customer_id: s.customer_id || payload.customer_id || null,
            cart,
            totals,
            discount_type: payload.discount_type || s.discount_type || 'fixed',
            discount_value: payload.discount_value || s.discount_value || '',
            payment_method: payload.payment_method || s.payment_method || 'cash',
            advance_amount: payload.advance_amount || '',
            advance_method: payload.advance_method || 'cash',
            advance_bank_account_id: payload.advance_bank_account_id || '',
            recorded_advance: payload.recorded_advance || null,
            held_at: s.created_at || payload.held_at || new Date().toISOString(),
          };
        });
      }
    } catch {
      // offline
    }
    const merged = [...local, ...serverBills.filter((s) => !local.some((l) => l.uuid === s.uuid))];
    setHeldBills(merged);
  };

  useEffect(() => {
    setSelectedCategory('all');
    loadProducts();
    loadCustomers();
    loadCategories();
    refreshHeldBills();
    api.get('/lookup/addons').then(({ data }) => setAddons(data.filter((a) => a.is_active))).catch(() => {});
    searchRef.current?.focus();

    // Keyboard shortcut listeners for F2, F4, F6, F8, F9, F12, Enter, Alt+1..6
    const handleKeyDown = (e) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        document.querySelector('[data-cart-qty]')?.focus();
      } else if (e.key === 'F6') {
        e.preventDefault();
        document.getElementById('pos-discount-input')?.focus();
      } else if (e.key === 'F8' || e.key === 'F12') {
        e.preventDefault();
        openPaymentModalRef.current?.();
      } else if (e.key === 'F9') {
        e.preventDefault();
        holdBillRef.current?.();
      } else if (e.altKey && ['1', '2', '3', '5', '6'].includes(e.key)) {
        e.preventDefault();
        const map = { '1': 'cash', '2': 'upi', '3': 'card', '5': 'split', '6': 'credit' };
        if (map[e.key] === 'split') {
          setPaymentMethod('split');
          setShowSplitModal(true);
        } else {
          setPaymentMethod(map[e.key]);
        }
      } else if (e.key === 'Enter' && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [settings?.business_type]);

  // Prefill the cart from a customer order ("Convert to Bill in POS").
  useEffect(() => {
    const orderId = new URLSearchParams(window.location.search).get('order_id');
    if (!orderId) return;
    api
      .get(`/orders/${orderId}`)
      .then(({ data }) => {
        if (data.invoice_id) return; // already billed
        setSourceOrderId(orderId);
        setSelectedCustomerId(data.customer_id || '');
        setCart(
          (data.items || []).map((it) => ({
            key: `order-${it.id}`,
            product_id: it.product_id,
            barcode: it.barcode || it.sku || '—',
            product_name: it.product_name,
            weight_label: '',
            qty: Number(it.qty),
            mrp: Number(it.rate),
            unit_price: Number(it.rate),
            discount_percent: 0,
            discount_amount: 0,
            tax_percent: Number(it.tax_percent || 0),
            tax_amount: Math.round(((Number(it.rate) * Number(it.tax_percent || 0)) / 100) * 100) / 100,
            addons: [],
          }))
        );
      })
      .catch(() => {});
    window.history.replaceState(null, '', window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Selected customer object
  const activeCustomer = useMemo(() => {
    if (!selectedCustomerId) return null;
    return customers.find((c) => String(c.id) === String(selectedCustomerId)) || null;
  }, [customers, selectedCustomerId]);

  // Safe image helper
  const getProductImage = (p) => {
    if (!p) return null;
    if (Array.isArray(p.images) && p.images.length > 0 && p.images[0]) return p.images[0];
    if (typeof p.images === 'string' && p.images.trim()) {
      try {
        const parsed = JSON.parse(p.images);
        if (Array.isArray(parsed) && parsed.length > 0 && parsed[0]) return parsed[0];
      } catch {
        if (p.images.startsWith('http') || p.images.startsWith('data:') || p.images.startsWith('/')) {
          return p.images;
        }
      }
    }
    if (p.image && typeof p.image === 'string' && p.image.trim()) return p.image;
    if (p.image_url && typeof p.image_url === 'string' && p.image_url.trim()) return p.image_url;
    return null;
  };

  const getProductPrice = (product) => {
    if (!product) return 0;
    return Number(product.selling_price || product.retail_price || product.mrp || 0);
  };

  // Category items with matching icons (Strictly Filtered by Current business_type)
  const categoriesWithIcons = useMemo(() => {
    const bt = settings?.business_type;

    // Filter dbCategories strictly by active business_type
    const relevantDbCats = dbCategories.filter((c) => !bt || !c.business_type || c.business_type === bt);

    // Collect subcategory IDs/names that have a parent_id to exclude them from top bar
    const subcategoryNames = new Set(
      relevantDbCats
        .filter((c) => Boolean(c.parent_id))
        .map((c) => c.name.toLowerCase().trim())
    );

    // Only top-level parent categories for current business_type
    const parentDbCategories = relevantDbCats
      .filter((c) => !c.parent_id)
      .map((c) => c.name)
      .filter(Boolean);

    // From current business_type products, only include category_name if it is not a known subcategory
    const productParentCategories = products
      .filter((p) => !bt || !p.business_type || p.business_type === bt)
      .map((p) => p.category_name)
      .filter((name) => Boolean(name) && !subcategoryNames.has(name.toLowerCase().trim()));

    const rawList = Array.from(
      new Set([...parentDbCategories, ...productParentCategories])
    );

    const iconMap = {
      all: Layers,
      'fruits & veg': Apple,
      fruits: Apple,
      vegetables: Apple,
      dairy: Milk,
      grocery: ShoppingBag,
      bakery: Croissant,
      beverages: Coffee,
      drinks: Coffee,
      household: Home,
    };

    return [
      { id: 'all', name: 'All', icon: Layers },
      ...rawList.map((cat) => {
        const key = cat.toLowerCase();
        let Icon = Package;
        for (const [k, ic] of Object.entries(iconMap)) {
          if (key.includes(k)) {
            Icon = ic;
            break;
          }
        }
        return { id: cat, name: cat, icon: Icon };
      }),
    ];
  }, [dbCategories, products, settings?.business_type]);

  // Filter products by search and category
  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    const bt = settings?.business_type;

    // Build a map of category names (and subcategories under them)
    const activeCatObj = dbCategories.find(
      (c) => c.name.toLowerCase() === selectedCategory.toLowerCase() && !c.parent_id
    );
    const childCategoryNames = activeCatObj
      ? dbCategories
          .filter((c) => c.parent_id === activeCatObj.id)
          .map((c) => c.name.toLowerCase())
      : [];

    return products.filter((p) => {
      // Must match active business_type (e.g. food / furniture / mobile)
      if (bt && p.business_type && p.business_type !== bt) return false;
      const pName = (p.name || '').toLowerCase();
      const pBarcode = (p.barcode || '').toLowerCase();
      const pSku = (p.sku || '').toLowerCase();
      const matchesSearch = !term || pName.includes(term) || pBarcode.includes(term) || pSku.includes(term);

      const pCat = (p.category_name || '').toLowerCase();
      const matchesCategory =
        selectedCategory === 'all' ||
        pCat === selectedCategory.toLowerCase() ||
        childCategoryNames.includes(pCat);

      return matchesSearch && matchesCategory;
    });
  }, [products, search, selectedCategory, dbCategories, settings?.business_type]);

  // Filter customers for dropdown search
  const filteredCustomers = useMemo(() => {
    const term = customerSearch.trim().toLowerCase();
    if (!term) return customers;
    return customers.filter(
      (c) =>
        (c.name || '').toLowerCase().includes(term) ||
        (c.phone || '').toLowerCase().includes(term)
    );
  }, [customers, customerSearch]);

  // Line calculations
  const lineAddonsTotal = (line) => (line.addons || []).reduce((s, a) => s + Number(a.price), 0);
  const lineUnitWithAddons = (line) => Number(line.unit_price) + lineAddonsTotal(line);

  const computeLineTax = (base, taxPercent, isInclusive) => {
    if (!taxPercent || taxPercent <= 0) return 0;
    if (isInclusive) {
      return Math.round((base - base / (1 + taxPercent / 100)) * 100) / 100;
    }
    return Math.round(((base * taxPercent) / 100) * 100) / 100;
  };

  const recalcLine = (line) => {
    const base = line.qty * lineUnitWithAddons(line);
    const isInclusive = Boolean(Number(line.tax_inclusive ?? settings?.tax_inclusive ?? 0));
    const taxAmount = computeLineTax(base, Number(line.tax_percent || 0), isInclusive);
    return { ...line, tax_inclusive: isInclusive ? 1 : 0, tax_amount: taxAmount };
  };

  const addToCart = (product, serial = null, variant = null, selectedAddons = [], qtyToAdd = 1) => {
    let unitPrice = getProductPrice(product);
    const mrp = Number(product.mrp || 0);
    if (variant) {
      if (variant.selling_price && Number(variant.selling_price) > 0) {
        unitPrice = Number(variant.selling_price);
      } else {
        unitPrice = unitPrice + Number(variant.price_adjustment || 0);
      }
    }
    const taxPercent = Number(product.tax_percent || 0);
    const isInclusive = Boolean(Number(product.tax_inclusive ?? settings?.tax_inclusive ?? 0));
    // Do not auto-apply MRP-to-selling-price difference as cart discount; only manual discount applies
    const discountPercent = 0;
    const discountAmount = 0;

    if (serial) {
      setCart((c) => [
        ...c,
        {
          key: `${product.id}-${serial.id}`,
          product_id: product.id,
          serial_id: serial.id,
          barcode: serial.imei1 || serial.serial_no || product.barcode || product.sku || '—',
          product_name: `${product.name} (IMEI: ${serial.imei1 || serial.serial_no})`,
          weight_label: product.unit_code || product.attributes?.net_weight || '',
          qty: 1,
          mrp: mrp > 0 ? mrp : unitPrice,
          unit_price: unitPrice,
          discount_percent: discountPercent,
          discount_amount: discountAmount,
          tax_percent: taxPercent,
          tax_inclusive: isInclusive ? 1 : 0,
          tax_amount: computeLineTax(unitPrice, taxPercent, isInclusive),
        },
      ]);
      setProducts((prev) =>
        prev.map((p) =>
          p.id === product.id
            ? { ...p, available_serials: (p.available_serials || []).filter((s) => s.id !== serial.id) }
            : p
        )
      );
      return;
    }

    setCart((c) => {
      const matchKey = `${product.id}-${variant ? variant.id : 'base'}`;
      const existing = c.find((l) => l.key === matchKey);
      if (existing) {
        return c.map((l) => (l.key === existing.key ? recalcLine({ ...l, qty: l.qty + qtyToAdd }) : l));
      }
      const taxAmount = computeLineTax(unitPrice * qtyToAdd, taxPercent, isInclusive);
      return [
        ...c,
        {
          key: `${product.id}-${variant ? variant.id : 'base'}`,
          product_id: product.id,
          variant_id: variant?.id || null,
          variant_label: variant?.variant_name || null,
          barcode: product.barcode || product.sku || '—',
          product_name: variant ? `${product.name} - ${variant.variant_name}` : product.name,
          weight_label: product.unit_code || product.attributes?.net_weight || (product.category_name === 'Fruits & Veg' ? '1kg' : ''),
          image: getProductImage(product),
          qty: qtyToAdd,
          mrp: mrp > 0 ? mrp : unitPrice,
          unit_price: unitPrice,
          discount_percent: discountPercent,
          discount_amount: discountAmount,
          tax_percent: taxPercent,
          tax_inclusive: isInclusive ? 1 : 0,
          tax_amount: taxAmount,
          addons: selectedAddons,
        },
      ];
    });
  };

  const handleProductClick = (product) => {
    const stock = Number(product.stock_qty || 0);
    if (stock <= 0) {
      setMessage(`"${product.name}" is out of stock! Cannot be added.`);
      return;
    }

    if (product.track_serial) {
      if (product.available_serials && product.available_serials.length > 0) {
        setSerialPicker(product);
        return;
      }
      // If no serials in stock or tracked, but stock exists, allow adding directly
      if (stock <= 0) {
        setMessage('Serial / IMEI devices are out of stock');
        return;
      }
      addToCart(product, null, null, [], 1);
      return;
    }
    const hasVariants = product.variants?.length > 0;
    const productAddons = Array.isArray(product.attributes?.addons) ? product.attributes.addons : [];
    const hasProductAddons = settings?.business_type === 'food' && productAddons.length > 0;

    if (hasVariants || hasProductAddons) {
      setCustomizer({
        product,
        variantId: product.variants?.[0]?.id || null,
        addonIds: [],
      });
      return;
    }

    addToCart(product, null, null, [], 1);
  };

  const confirmCustomizer = () => {
    if (!customizer) return;
    const { product, variantId, addonIds } = customizer;
    const variant = product.variants?.find((v) => v.id === variantId) || null;
    const selectedAddons = addons.filter((a) => addonIds.includes(a.id));
    addToCart(product, null, variant, selectedAddons, 1);
    setCustomizer(null);
  };

  const updateLineQty = (key, delta) => {
    setCart((c) =>
      c
        .map((l) => {
          if (l.key !== key) return l;
          const newQty = Math.max(0, l.qty + delta);
          if (newQty === 0) return null;
          if (delta > 0) {
            const product = products.find((p) => p.id === l.product_id);
            const stock = Number(product?.stock_qty || 0);
            if (stock > 0 && newQty > stock) {
              setMessage(`Only ${stock} items available in stock for "${l.product_name}"`);
              return l;
            }
          }
          return recalcLine({ ...l, qty: newQty });
        })
        .filter(Boolean)
    );
  };

  const setLineQtyDirect = (key, val) => {
    if (val === '' || val === null) {
      setCart((c) =>
        c.map((l) => (l.key === key ? { ...l, qty: '' } : l))
      );
      return;
    }
    const parsed = parseFloat(val);
    if (isNaN(parsed) || parsed < 0) return;
    setCart((c) =>
      c
        .map((l) => {
          if (l.key !== key) return l;
          if (parsed === 0) return null;
          const product = products.find((p) => p.id === l.product_id);
          const stock = Number(product?.stock_qty || 0);
          if (stock > 0 && parsed > stock) {
            setMessage(`Only ${stock} items available in stock for "${l.product_name}"`);
            return recalcLine({ ...l, qty: stock });
          }
          return recalcLine({ ...l, qty: parsed });
        })
        .filter(Boolean)
    );
  };

  const removeLine = (key) => {
    setCart((c) => c.filter((l) => l.key !== key));
  };

  const clearCart = () => setCart([]);

  // Totals calculations
  const totals = useMemo(() => {
    const totalItems = cart.reduce((s, l) => s + l.qty, 0);
    const subtotal = cart.reduce((s, l) => s + l.qty * lineUnitWithAddons(l), 0);
    const itemDiscount = cart.reduce((s, l) => s + (l.discount_amount || 0) * l.qty, 0);

    let couponDiscount = 0;
    const dv = Number(discountValue || 0);
    if (dv > 0) {
      couponDiscount = discountType === 'percent' ? Math.round(((subtotal * dv) / 100) * 100) / 100 : dv;
    }
    couponDiscount = Math.min(couponDiscount, subtotal);

    const tax = isGstBill ? cart.reduce((s, l) => s + (l.tax_amount || 0), 0) : 0;
    const exclusiveTaxToAdd = isGstBill
      ? cart.reduce((s, l) => s + (Number(l.tax_inclusive ?? settings?.tax_inclusive ?? 0) ? 0 : (l.tax_amount || 0)), 0)
      : 0;
    const extraCharges = Number(deliveryCharge || 0) + Number(loadCharge || 0);
    const grandTotal = Math.max(0, Math.round((subtotal - itemDiscount - couponDiscount + exclusiveTaxToAdd + extraCharges) * 100) / 100);

    return { totalItems, subtotal, itemDiscount, couponDiscount, tax, extraCharges, grandTotal };
  }, [cart, discountType, discountValue, isGstBill, deliveryCharge, loadCharge]);

  const nonCashBankAccounts = useMemo(() => {
    const active = (bankAccounts || []).filter((a) => Number(a.is_active ?? 1) === 1);
    const nonCash = active.filter((a) => Number(a.is_default_cash) !== 1);
    return nonCash.length > 0 ? nonCash : active;
  }, [bankAccounts]);

  const formatBankLabel = (acc) => {
    if (!acc) return '';
    const last4 = acc.account_number ? ` • ${String(acc.account_number).slice(-4)}` : '';
    return `${acc.account_name} (${acc.bank_name}${last4})`;
  };

  const effectiveAdvance = useMemo(() => {
    if (recordedAdvance) return Math.round((Number(recordedAdvance.amount) || 0) * 100) / 100;
    return Math.round(Math.max(0, parseFloat(advanceAmount) || 0) * 100) / 100;
  }, [recordedAdvance, advanceAmount]);

  const remainingAfterAdvance = useMemo(() => {
    return Math.max(0, Math.round((totals.grandTotal - effectiveAdvance) * 100) / 100);
  }, [totals.grandTotal, effectiveAdvance]);

  useEffect(() => {
    if (!selectedCustomerId) {
      setUnappliedAdvances([]);
      return;
    }
    api
      .get('/customer-payments', {
        params: { customer_id: selectedCustomerId, payment_type: 'advance', unapplied: 1 },
      })
      .then(({ data }) => {
        setUnappliedAdvances(Array.isArray(data) ? data : []);
      })
      .catch(() => setUnappliedAdvances([]));
  }, [selectedCustomerId]);

  const splitReceivedTotal = useMemo(() => {
    return Math.round(splitRows.reduce((sum, r) => sum + Math.max(0, parseFloat(r.amount) || 0), 0) * 100) / 100;
  }, [splitRows]);

  useEffect(() => {
    if (paymentMethod === 'credit') {
      setPaidAmount('0.00');
    } else if (paymentMethod === 'split') {
      setPaidAmount(splitReceivedTotal.toFixed(2));
    } else {
      setPaidAmount(remainingAfterAdvance.toFixed(2));
    }
  }, [remainingAfterAdvance, paymentMethod, splitReceivedTotal]);

  const saveAdvancePayment = async () => {
    const amt = Math.round(Math.max(0, parseFloat(advanceAmount) || 0) * 100) / 100;
    if (amt <= 0) {
      alert(t('pos.advance_amount_required'));
      return;
    }
    if (!selectedCustomerId) {
      alert(t('pos.advance_customer_required'));
      return;
    }
    if (['upi', 'bank_transfer'].includes(advanceMethod) && nonCashBankAccounts.length > 0 && !advanceBankAccountId) {
      alert(t('pos.select_bank_required'));
      return;
    }
    setSavingAdvance(true);
    const uuid = newUuid();
    const payload = {
      uuid,
      payment_type: 'advance',
      payment_method: advanceMethod,
      bank_account_id: ['upi', 'bank_transfer'].includes(advanceMethod) && advanceBankAccountId ? Number(advanceBankAccountId) : null,
      amount: amt,
      notes: 'POS Advance Payment',
    };
    const bankAcc = bankAccounts.find((b) => String(b.id) === String(payload.bank_account_id));
    try {
      const { data } = await api.post(`/customers/${selectedCustomerId}/payments`, payload);
      const saved = {
        id: data.payment_id || null,
        uuid: data.uuid || uuid,
        amount: amt,
        payment_method: advanceMethod,
        bank_account_id: payload.bank_account_id,
        account_name: bankAcc?.account_name || '',
        bank_name: bankAcc?.bank_name || '',
      };
      setRecordedAdvance(saved);
      setUnappliedAdvances((prev) => [
        {
          id: saved.id,
          uuid: saved.uuid,
          amount: amt,
          payment_method_code: advanceMethod,
          bank_account_id: payload.bank_account_id,
          account_name: saved.account_name,
          bank_name: saved.bank_name,
        },
        ...prev,
      ]);
      setMessage(t('pos.advance_saved_msg'));
    } catch (err) {
      if (err.response) {
        alert(err.response.data?.error || 'Failed to save advance');
      } else {
        await enqueueOutboxItem({
          client_id: uuid,
          type: 'customer_payment',
          payload: { ...payload, customer_id: selectedCustomerId },
        });
        refreshPendingCount();
        setRecordedAdvance({
          id: null,
          uuid,
          amount: amt,
          payment_method: advanceMethod,
          bank_account_id: payload.bank_account_id,
          account_name: bankAcc?.account_name || '',
          bank_name: bankAcc?.bank_name || '',
        });
        setMessage(t('pos.advance_saved_msg'));
      }
    } finally {
      setSavingAdvance(false);
    }
  };

  const holdBill = async () => {
    if (cart.length === 0) return;
    const billUuid = newUuid();
    const entry = {
      uuid: billUuid,
      customer_id: selectedCustomerId || null,
      customer_name: activeCustomer?.name || 'Walk-in Customer',
      cart,
      totals,
      discount_type: discountType,
      discount_value: discountValue,
      payment_method: paymentMethod,
      advance_amount: advanceAmount,
      advance_method: advanceMethod,
      advance_bank_account_id: advanceBankAccountId,
      recorded_advance: recordedAdvance,
      held_at: new Date().toISOString(),
    };

    // Save locally
    await saveLocalHeldBill(entry);

    // Save to server — this exact body shape (uuid/label/customer_id/payload)
    // is what HeldBillController::createFromSync expects, both here and when
    // replayed from the offline outbox below, so the two paths store identically.
    const serverBody = {
      uuid: billUuid,
      label: `Hold ${new Date().toLocaleTimeString()} (${cart.length} items)`,
      customer_id: selectedCustomerId || null,
      payload: entry,
    };
    try {
      await api.post('/held-bills', serverBody);
    } catch (err) {
      if (err.response) {
        alert(err.response?.data?.error || t('pos.hold_bill_failed'));
        return;
      }
      // offline fallback
      enqueueOutboxItem({
        client_id: billUuid,
        type: 'held_bill',
        payload: serverBody,
      }).catch(() => {});
    }

    refreshPendingCount();
    clearCart();
    setMessage('Bill placed on hold');
    refreshHeldBills();
  };

  const recallBill = async (held) => {
    setCart(held.cart || []);
    setSelectedCustomerId(held.customer_id || '');
    setCustomerSearch(held.customer_name || '');
    setDiscountType(held.discount_type || 'fixed');
    setDiscountValue(held.discount_value || '');
    setPaymentMethod(held.payment_method || 'cash');
    setAdvanceAmount(held.advance_amount || (held.recorded_advance ? String(held.recorded_advance.amount) : ''));
    setAdvanceMethod(held.advance_method || held.recorded_advance?.payment_method || 'cash');
    setAdvanceBankAccountId(held.advance_bank_account_id || held.recorded_advance?.bank_account_id || '');
    setRecordedAdvance(held.recorded_advance || null);

    // Remove locally
    await removeLocalHeldBill(held.uuid);

    // Delete on server
    try {
      await api.delete(`/held-bills/${held.uuid}`);
    } catch {
      enqueueOutboxItem({
        client_id: newUuid(),
        type: 'delete_held_bill',
        payload: { uuid: held.uuid },
      }).catch(() => {});
    }

    refreshPendingCount();
    setShowHeldModal(false);
    refreshHeldBills();
  };

  const resetSale = () => {
    clearCart();
    setDiscountValue('');
    setPaymentMethod('cash');
    setSelectedBankAccountId('');
    setAdvanceAmount('');
    setAdvanceMethod('cash');
    setAdvanceBankAccountId('');
    setRecordedAdvance(null);
    setShowPaymentModal(false);
    setShowSplitModal(false);
    setSplitRows([
      { id: 1, payment_method: 'upi', amount: '', bank_account_id: '' },
      { id: 2, payment_method: 'cash', amount: '', bank_account_id: '' },
    ]);
    setSelectedCustomerId('');
    setCustomerSearch('');
  };

  // Add Quick Sale Line Item to Cart
  const handleAddQuickSale = (e) => {
    e?.preventDefault();
    const qty = Math.max(1, Number(quickSaleForm.qty) || 1);
    const unitPrice = Math.max(0, Number(quickSaleForm.price) || 0);
    const customCount = cart.filter((l) => l.is_custom).length + 1;
    const itemName = quickSaleForm.name.trim() || `Item ${customCount}`;

    const customLine = {
      key: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      product_id: null,
      is_custom: true,
      barcode: 'QUICK',
      product_name: itemName,
      weight_label: '',
      qty,
      mrp: unitPrice,
      unit_price: unitPrice,
      discount_percent: 0,
      discount_amount: 0,
      tax_percent: 0,
      tax_amount: 0,
      addons: [],
    };

    setCart((prev) => [...prev, customLine]);
    setQuickSaleForm({ name: '', qty: '1', price: '' });
    setShowQuickSale(false);
  };

  const saveNewCustomer = async (e) => {
    e.preventDefault();
    if (!newCustomerForm.name.trim()) return;
    const uuid = newUuid();
    const custData = {
      id: Date.now(), // temporary local key only — reconciled to the server's real id once synced
      uuid,
      name: newCustomerForm.name.trim(),
      phone: newCustomerForm.phone.trim(),
      email: newCustomerForm.email.trim(),
      opening_balance: Number(newCustomerForm.opening_balance || 0),
      balance: Number(newCustomerForm.opening_balance || 0),
    };
    try {
      const { data } = await api.post('/customers', custData);
      setCustomers((prev) => [data, ...prev]);
      setSelectedCustomerId(data.id);
      setCustomerSearch(data.name);
    } catch (err) {
      if (err.response) {
        setMessage(err.response.data?.error || 'Failed to save customer');
        return;
      }
      await addLocalCustomer(custData);
      await enqueueOutboxItem({ client_id: uuid, type: 'customer', payload: custData });
      refreshPendingCount();
      setCustomers((prev) => [custData, ...prev]);
      setSelectedCustomerId(custData.id);
      setCustomerSearch(custData.name);
    }
    setShowNewCustomer(false);
    setNewCustomerForm({ name: '', phone: '', email: '', opening_balance: '' });
  };

  const completeSaleRef = useRef(null);
  const holdBillRef = useRef(null);

  const completeSale = async (overrideMethod) => {
    if (cart.length === 0) return;
    const activeMethod = typeof overrideMethod === 'string' ? overrideMethod : paymentMethod;

    const targetTotal = Math.round(totals.grandTotal * 100) / 100;
    if (effectiveAdvance > targetTotal + 0.05) {
      alert(t('pos.advance_exceeds_total'));
      return;
    }

    if (
      !recordedAdvance &&
      effectiveAdvance > 0 &&
      ['upi', 'bank_transfer'].includes(advanceMethod) &&
      nonCashBankAccounts.length > 0 &&
      !advanceBankAccountId
    ) {
      alert(t('pos.select_bank_required'));
      return;
    }

    const remainingTarget = remainingAfterAdvance;

    // Validation: If Credit payment method, customer selection is mandatory!
    if (activeMethod === 'credit' && !selectedCustomerId && remainingTarget > 0.05) {
      alert(t('pos.credit_customer_error'));
      setMessage('Error: Please select a customer to give Credit.');
      return;
    }

    if (
      ['upi', 'bank_transfer'].includes(activeMethod) &&
      remainingTarget > 0 &&
      nonCashBankAccounts.length > 0 &&
      !selectedBankAccountId
    ) {
      alert(t('pos.select_bank_required'));
      setShowPaymentModal(true);
      return;
    }

    // Validation: Split payment rows (supports Cash, UPI, Bank Transfer, Card + partial credit)
    let splitPaid = 0;
    let paymentsPayload = undefined;

    if (activeMethod === 'split') {
      const validRows = splitRows
        .map((r) => ({
          payment_method: r.payment_method || 'cash',
          bank_account_id:
            ['upi', 'bank_transfer'].includes(r.payment_method) && r.bank_account_id
              ? Number(r.bank_account_id)
              : null,
          amount: Math.round(Math.max(0, parseFloat(r.amount) || 0) * 100) / 100,
        }))
        .filter((r) => r.amount > 0);

      if (validRows.length === 0 && remainingTarget > 0) {
        setShowSplitModal(true);
        return;
      }

      const missingBank = validRows.find(
        (r) => ['upi', 'bank_transfer'].includes(r.payment_method) && nonCashBankAccounts.length > 0 && !r.bank_account_id
      );
      if (missingBank) {
        alert(t('pos.select_bank_required'));
        setShowSplitModal(true);
        return;
      }

      splitPaid = Math.round(validRows.reduce((s, r) => s + r.amount, 0) * 100) / 100;

      if (splitPaid > remainingTarget + 0.05) {
        alert(t('pos.split_exceeds_total', { received: splitPaid, total: remainingTarget }));
        setMessage(`Split total (${splitPaid}) exceeds Remaining Total (${remainingTarget})`);
        return;
      }

      const remainingDue = Math.round(Math.max(0, remainingTarget - splitPaid) * 100) / 100;
      if (remainingDue > 0.05 && !selectedCustomerId) {
        alert(t('pos.split_credit_customer_error'));
        setMessage('Error: Customer required for credit balance.');
        return;
      }

      paymentsPayload = validRows;
    }

    const createdAt = new Date().toISOString();
    const uuid = newUuid();

    const finalPaidAmount = activeMethod === 'split'
      ? splitPaid
      : activeMethod === 'credit'
      ? 0
      : Math.max(0, Math.round((parseFloat(paidAmount) || 0) * 100) / 100);

    const totalPaidWithAdvance = Math.round((effectiveAdvance + finalPaidAmount) * 100) / 100;
    const singleBankId =
      ['upi', 'bank_transfer'].includes(activeMethod) && selectedBankAccountId
        ? Number(selectedBankAccountId)
        : null;

    const salePayload = {
      uuid,
      customer_id: selectedCustomerId || null,
      customer_name: activeCustomer?.name || 'Walk-in Customer',
      payment_method: activeMethod,
      bank_account_id: singleBankId,
      final_paid_amount: finalPaidAmount,
      paid_amount: totalPaidWithAdvance,
      advance_amount: effectiveAdvance,
      advance_payment_method: recordedAdvance ? recordedAdvance.payment_method : advanceMethod,
      advance_bank_account_id: recordedAdvance
        ? recordedAdvance.bank_account_id
        : (['upi', 'bank_transfer'].includes(advanceMethod) && advanceBankAccountId ? Number(advanceBankAccountId) : null),
      advance_payment_id: recordedAdvance?.id || null,
      advance_payment_uuid: recordedAdvance?.uuid || null,
      subtotal: totals.subtotal,
      discount_amount: totals.couponDiscount,
      tax_amount: totals.tax,
      delivery_charge: Number(deliveryCharge || 0),
      load_charge: Number(loadCharge || 0),
      delivery_date: deliveryDate || null,
      grand_total: totals.grandTotal,
      status: 'completed',
      source: 'offline',
      payments: paymentsPayload,
      items: cart.map((l) => {
        const isInc = isGstBill && Boolean(Number(l.tax_inclusive ?? settings?.tax_inclusive ?? 0)) && Number(l.tax_percent || 0) > 0;
        const netUnitPrice = isInc
          ? Math.round((Number(l.unit_price) / (1 + Number(l.tax_percent) / 100)) * 100) / 100
          : Number(l.unit_price);
        return {
          product_id: l.product_id,
          variant_id: l.variant_id || null,
          serial_id: l.serial_id || null,
          product_name_snapshot: l.product_name,
          qty: l.qty,
          unit_price: netUnitPrice,
          discount_amount: (l.discount_amount || 0) * (l.qty || 1),
          tax_amount: isGstBill ? Number(l.tax_amount || 0) : 0,
          line_total: l.qty * lineUnitWithAddons(l),
          addons: l.addons || [],
        };
      }),
      created_at: createdAt,
    };

    for (const l of cart) {
      applyLocalStockDelta(l.product_id, -l.qty).catch(() => {});
    }

    try {
      const { data } = await api.post('/invoices', salePayload);
      if (sourceOrderId) {
        api.post(`/orders/${sourceOrderId}/link-invoice`, { invoice_id: data.id }).catch(() => {});
        setSourceOrderId(null);
      }
      setCompletedInvoicePreview(data);
      resetSale();
      loadProducts();
      return;
    } catch {
      await enqueueOutboxItem({
        client_id: uuid,
        type: 'invoice',
        payload: salePayload,
      });
      refreshPendingCount();
    }

    const lookupBank = (bId) => bankAccounts.find((b) => String(b.id) === String(bId));
    const advBank = lookupBank(salePayload.advance_bank_account_id);
    const offlineFinalPayments = paymentsPayload
      ? paymentsPayload.map((p) => {
          const b = lookupBank(p.bank_account_id);
          return {
            method_name: p.payment_method,
            code: p.payment_method,
            amount: p.amount,
            bank_account_id: p.bank_account_id,
            account_name: b?.account_name || '',
            bank_name: b?.bank_name || '',
          };
        })
      : finalPaidAmount > 0
      ? [
          {
            method_name: activeMethod,
            code: activeMethod,
            amount: finalPaidAmount,
            bank_account_id: singleBankId,
            account_name: lookupBank(singleBankId)?.account_name || '',
            bank_name: lookupBank(singleBankId)?.bank_name || '',
          },
        ]
      : [];

    setCompletedInvoicePreview({
      invoice_no: `OFFLINE-${uuid.slice(0, 8)}`,
      created_at: createdAt,
      customer_name: activeCustomer?.name || 'Walk-in Customer',
      customer_phone: activeCustomer?.phone || null,
      customer_address: activeCustomer?.address || null,
      customer_gstin: activeCustomer?.gstin || null,
      advance_amount: effectiveAdvance,
      advance_payments: effectiveAdvance > 0
        ? [
            {
              amount: effectiveAdvance,
              method_name: salePayload.advance_payment_method,
              code: salePayload.advance_payment_method,
              account_name: advBank?.account_name || '',
              bank_name: advBank?.bank_name || '',
            },
          ]
        : [],
      paid_amount: totalPaidWithAdvance,
      balance_amount: Math.max(0, Math.round((totals.grandTotal - totalPaidWithAdvance) * 100) / 100),
      payments: offlineFinalPayments,
      items: cart.map((l) => ({
        product_name_snapshot: l.product_name,
        hsn_code: l.hsn_code || null,
        unit_code: l.weight_label || null,
        tax_percent: l.tax_percent || 0,
        tax_amount: isGstBill ? Number(l.tax_amount || 0) : 0,
        discount_amount: (l.discount_amount || 0) * (l.qty || 1),
        qty: l.qty,
        unit_price: l.unit_price,
        line_total: l.qty * lineUnitWithAddons(l),
        addons: l.addons || [],
      })),
      subtotal: totals.subtotal,
      discount_amount: totals.couponDiscount + totals.itemDiscount,
      tax_amount: totals.tax,
      delivery_charge: Number(deliveryCharge || 0),
      load_charge: Number(loadCharge || 0),
      delivery_date: deliveryDate || null,
      grand_total: totals.grandTotal,
      source: 'offline',
    });
    resetSale();
  };

  completeSaleRef.current = completeSale;
  holdBillRef.current = holdBill;
  openPaymentModalRef.current = () => {
    if (cart.length > 0) setShowPaymentModal(true);
  };

  const scrollCategories = (dir) => {
    if (!categoriesWithIcons || categoriesWithIcons.length === 0) return;
    const currentIndex = categoriesWithIcons.findIndex((c) => c.id === selectedCategory);
    let nextIndex = currentIndex;
    if (currentIndex === -1) {
      nextIndex = dir > 0 ? 0 : categoriesWithIcons.length - 1;
    } else {
      nextIndex = dir > 0
        ? Math.min(categoriesWithIcons.length - 1, currentIndex + 1)
        : Math.max(0, currentIndex - 1);
    }
    const nextCat = categoriesWithIcons[nextIndex];
    if (nextCat) {
      setSelectedCategory(nextCat.id);
      // Also scroll into view
      if (categoryScrollRef.current) {
        const catButtons = categoryScrollRef.current.querySelectorAll('button');
        if (catButtons && catButtons[nextIndex]) {
          catButtons[nextIndex].scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        }
      }
    }
  };

  // Stock alert count
  const lowStockCount = useMemo(() => {
    return products.filter((p) => Number(p.stock_qty || 0) <= 5).length;
  }, [products]);

  return (
    <div className="h-full w-full flex flex-col lg:flex-row gap-2.5 overflow-hidden font-sans select-none">
      {/* Mobile Top View Switcher (Catalog vs Cart) */}
      <div className="lg:hidden flex items-center p-1 rounded-2xl bg-white/70 dark:bg-[#121E2C]/70 border border-[#DCE5EF] dark:border-[#22354B] flex-shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('catalog')}
          className={`flex-1 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-all ${
            activeTab === 'catalog'
              ? 'bg-[#0B4228] text-white shadow-md dark:bg-[#D4AF37] dark:text-[#0B131E]'
              : 'text-[#5A6B82] dark:text-[#94A3B8]'
          }`}
        >
          <Package className="w-4 h-4" />
          <span>{t('pos.products_tab')}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('cart')}
          className={`flex-1 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-all relative ${
            activeTab === 'cart'
              ? 'bg-[#0B4228] text-white shadow-md dark:bg-[#D4AF37] dark:text-[#0B131E]'
              : 'text-[#5A6B82] dark:text-[#94A3B8]'
          }`}
        >
          <ShoppingCart className="w-4 h-4" />
          <span>{t('pos.bill_cart_tab')}</span>
          {cart.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-amber-500 text-white font-black">
              {cart.reduce((s, i) => s + i.qty, 0)}
            </span>
          )}
        </button>
      </div>

      {/* ======================================================== */}
      {/* ======================================================== */}
      {/* FULL-WIDTH TABLE BILLING LAYOUT (Shop-with-Adams Style)  */}
      {/* ======================================================== */}
      <div className="flex-1 flex flex-col gap-2.5 w-full h-[calc(100dvh-130px)] lg:h-full overflow-hidden">
        {/* Row 1: GST / Non-GST, Hold Bills, Quick Sale & Shortcuts */}
        <div className="water-glass-card px-3 py-2 rounded-2xl flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[#DCE5EF] dark:border-[#22354B] overflow-hidden text-xs font-bold">
              <button
                type="button"
                onClick={() => setIsGstBill(true)}
                className={`px-3 py-1.5 cursor-pointer transition-colors ${isGstBill ? 'bg-[#0B3D2E] text-[#F5E18E]' : 'bg-white dark:bg-[#121E2C] text-[#5A6B82]'}`}
              >
                {t('pos.gst_billing')}
              </button>
              <button
                type="button"
                onClick={() => setIsGstBill(false)}
                className={`px-3 py-1.5 cursor-pointer transition-colors ${!isGstBill ? 'bg-[#5D4037] text-[#F5E18E]' : 'bg-white dark:bg-[#121E2C] text-[#5A6B82]'}`}
              >
                {t('pos.non_gst_estimate')}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowHeldModal(true)}
              className="px-3 py-1.5 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] text-xs font-bold text-[#1C2736] dark:text-[#F1F5F9] hover:bg-[#E6F2EB] flex items-center gap-1.5 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#D4AF37]" />
              <span>{t('pos.hold_bills_count', { count: heldBills.length })}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowQuickSale(true)}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#F1D27A] to-[#D4AF37] text-[#0B3D2E] text-xs font-black flex items-center gap-1 shadow-xs cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{t('pos.quick_sale')}</span>
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-[10px] font-bold text-[#5A6B82] dark:text-[#94A3B8]">
            <span className="px-2 py-0.5 rounded bg-[#F4F7FB] dark:bg-[#1A2A3D] border">Enter / F2: Search</span>
            <span className="px-2 py-0.5 rounded bg-[#F4F7FB] dark:bg-[#1A2A3D] border">↑↓: Select</span>
            <span className="px-2 py-0.5 rounded bg-[#F4F7FB] dark:bg-[#1A2A3D] border">←→: Qty / Rate</span>
            <span className="px-2 py-0.5 rounded bg-[#F4F7FB] dark:bg-[#1A2A3D] border">F12: Pay & Print</span>
          </div>
        </div>

        {/* Row 2: Product Selection & Customer Selection */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 flex-shrink-0">
          {/* Product Selection */}
          <div className="water-glass-card overflow-visible-card p-3 rounded-2xl relative z-30">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-black text-[#0B3D2E] dark:text-[#F5E18E] flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5" /> {t('pos.product_selection')}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowScannerModal(true)}
                  className="px-2 py-1 rounded-lg bg-[#0B3D2E] text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Camera className="w-3 h-3" /> {t('pos.camera')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowImageOcrModal(true)}
                  className="px-2 py-1 rounded-lg border border-[#5D4037] text-[#5D4037] dark:text-[#F5E18E] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Barcode className="w-3 h-3" /> {t('pos.ocr')}
                </button>
              </div>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-[#5A6B82] absolute left-3 top-2.5" />
              <input
                ref={searchRef}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setHighlightedIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlightedIdx((prev) => Math.min(prev + 1, Math.max(0, filteredProducts.length - 1)));
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlightedIdx((prev) => Math.max(0, prev - 1));
                    return;
                  }
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    const term = search.trim().toLowerCase();
                    if (!term) return;
                    const exactMatch = products.find(
                      (p) =>
                        (p.barcode && p.barcode.toLowerCase() === term) ||
                        (p.sku && p.sku.toLowerCase() === term)
                    );
                    const chosen = exactMatch || filteredProducts[highlightedIdx] || filteredProducts[0];
                    if (chosen) {
                      handleProductClick(chosen);
                      setSearch('');
                      setHighlightedIdx(0);
                      setTimeout(() => {
                        const qtyInputs = document.querySelectorAll('[data-cart-qty]');
                        if (qtyInputs.length > 0) {
                          const lastInput = qtyInputs[qtyInputs.length - 1];
                          lastInput.focus();
                          lastInput.select?.();
                        }
                      }, 60);
                    }
                  }
                }}
                placeholder={t('pos.search_product_enter')}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#0B131E] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
              />
              {search.trim().length > 0 && filteredProducts.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-xl border border-[#5D4037] bg-white dark:bg-[#121E2C] shadow-2xl z-50">
                  {filteredProducts.slice(0, 15).map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      data-search-highlighted={idx === highlightedIdx ? 'true' : 'false'}
                      onClick={() => {
                        handleProductClick(p);
                        setSearch('');
                        setHighlightedIdx(0);
                        setTimeout(() => {
                          const qtyInputs = document.querySelectorAll('[data-cart-qty]');
                          if (qtyInputs.length > 0) {
                            const lastInput = qtyInputs[qtyInputs.length - 1];
                            lastInput.focus();
                            lastInput.select?.();
                          }
                        }, 60);
                      }}
                      className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between border-b border-[#DCE5EF]/50 cursor-pointer ${
                        idx === highlightedIdx
                          ? 'bg-[#0B3D2E] text-[#F5E18E]'
                          : 'hover:bg-[#E6F2EB] dark:hover:bg-[#1A2A3D]'
                      }`}
                    >
                      <div>
                        <div className="font-bold">{p.name}</div>
                        <div className="text-[10px] opacity-80">
                          #{p.barcode || p.sku || p.id} • Stock: {Number(p.stock_qty || 0)} • Pur: {formatCurrency(p.purchase_price || 0, currency)}
                        </div>
                      </div>
                      <span className="font-black">{formatCurrency(getProductPrice(p), currency)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Customer Selection */}
          <div className="water-glass-card overflow-visible-card p-3 rounded-2xl relative z-20">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-black text-[#0B3D2E] dark:text-[#F5E18E] flex items-center gap-1.5">
                <User className="w-3.5 h-3.5" /> {t('pos.customer_selection')}
              </span>
              <button
                type="button"
                onClick={() => setShowNewCustomer(true)}
                className="px-2.5 py-1 rounded-lg bg-[#0B3D2E] text-[#F5E18E] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <UserPlus className="w-3 h-3" /> {t('pos.add_customer')}
              </button>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-[#5A6B82] absolute left-3 top-2.5" />
              <input
                value={customerSearch}
                onFocus={() => setCustomerDropdownOpen(true)}
                onChange={(e) => {
                  setCustomerSearch(e.target.value);
                  setCustomerDropdownOpen(true);
                }}
                placeholder={t('pos.search_customer_placeholder')}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#0B131E] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
              />
              {customerDropdownOpen && (
                <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto rounded-xl border border-[#5D4037] bg-white dark:bg-[#121E2C] shadow-2xl z-50">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId('');
                      setCustomerSearch('');
                      setCustomerDropdownOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 text-xs font-bold hover:bg-[#E6F2EB] border-b"
                  >
                    {t('pos.walk_in_cash')}
                  </button>
                  {filteredCustomers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedCustomerId(c.id);
                        setCustomerSearch(c.name);
                        setCustomerDropdownOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-[#E6F2EB] border-b flex justify-between"
                    >
                      <span className="font-bold">{c.name}</span>
                      <span className="text-[#5A6B82]">{c.phone}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-1 text-[11px] font-bold text-[#0B3D2E] dark:text-[#D4AF37] flex items-center justify-between">
              <span>● {activeCustomer ? activeCustomer.name : t('pos.walk_in_customer')}</span>
              {activeCustomer && (
                <span className="text-[10px] text-amber-700">
                  {t('pos.balance_label')}: {formatCurrency(activeCustomer.balance || 0, currency)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Row 3: Full-Width BILL ITEMS Table */}
        <div className="flex-1 min-h-0 water-glass-card rounded-2xl flex flex-col overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB]/80 dark:bg-[#1A2A3D]/60 flex items-center justify-between flex-shrink-0">
            <span className="text-xs font-black text-[#0B3D2E] dark:text-[#F5E18E]">
              {t('pos.bill_items_header', { items: cart.length, qty: totals.totalItems })}
            </span>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={clearCart}
                className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
              >
                {t('pos.clear_cart')}
              </button>
            )}
          </div>
          <div className="flex-1 overflow-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-[#F4F7FB] dark:bg-[#1A2A3D] text-left sticky top-0 z-10">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">{t('pos.code')}</th>
                  <th className="px-3 py-2">{t('pos.product_name')}</th>
                  <th className="px-3 py-2 text-right">{t('pos.mrp_col')} ({currency})</th>
                  <th className="px-3 py-2 text-right">{t('pos.rate_col')} ({currency})</th>
                  <th className="px-3 py-2 text-center">{t('pos.qty_col')}</th>
                  <th className="px-3 py-2 text-right">{t('pos.amount_col')} ({currency})</th>
                  <th className="px-3 py-2 text-center">{t('pos.action_col')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE5EF] dark:divide-[#22354B]">
                {cart.map((l, idx) => (
                  <tr key={l.key} className="hover:bg-[#FAF6F0] dark:hover:bg-[#162334]">
                    <td className="px-3 py-2 font-bold text-[#5A6B82]">{idx + 1}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">{l.barcode || '—'}</td>
                    <td className="px-3 py-2 font-bold text-[#0B3D2E] dark:text-[#F1F5F9]">{l.product_name}</td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        step="any"
                        value={l.mrp ?? l.unit_price}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setCart((c) => c.map((x) => (x.key === l.key ? { ...x, mrp: val } : x)));
                        }}
                        className="w-20 px-2 py-1 rounded-lg border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#0B131E] text-right text-xs text-[#5A6B82] focus:ring-1 focus:ring-[#0B3D2E] focus:outline-none"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        step="any"
                        data-cart-rate={idx}
                        value={l.unit_price}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setCart((c) => c.map((x) => (x.key === l.key ? recalcLine({ ...x, unit_price: val }) : x)));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowLeft') {
                            e.preventDefault();
                            const qEl = document.querySelectorAll('[data-cart-qty]')[idx];
                            qEl?.focus();
                            qEl?.select?.();
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            searchRef.current?.focus();
                          }
                        }}
                        className="w-20 px-2 py-1 rounded-lg border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#0B131E] text-right font-bold focus:ring-1 focus:ring-[#0B3D2E] focus:outline-none"
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="number"
                        step="any"
                        min="1"
                        data-cart-qty={idx}
                        value={l.qty}
                        onChange={(e) => setLineQtyDirect(l.key, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowRight') {
                            e.preventDefault();
                            const rEl = document.querySelectorAll('[data-cart-rate]')[idx];
                            rEl?.focus();
                            rEl?.select?.();
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            searchRef.current?.focus();
                          }
                        }}
                        className="w-16 px-2 py-1 rounded-lg border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#0B131E] text-center font-black focus:ring-1 focus:ring-[#0B3D2E] focus:outline-none"
                      />
                    </td>
                    <td className="px-3 py-2 text-right font-black text-[#0B3D2E] dark:text-[#D4AF37]">
                      {formatCurrency(l.qty * lineUnitWithAddons(l), currency)}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <button
                        type="button"
                        onClick={() => removeLine(l.key)}
                        className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
                {cart.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-[#5A6B82]">
                      <ShoppingBag className="w-8 h-8 mx-auto mb-2 opacity-40" />
                      <div className="font-bold">{t('pos.no_items_bill')}</div>
                      <div className="text-[11px]">{t('pos.no_items_hint')}</div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Row 4: Bottom Totals & Proceed to Payment */}
        <div className="water-glass-card p-3 rounded-2xl flex-shrink-0 space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
            <div className="p-2 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B]">
              <div className="text-[10px] font-bold text-[#5A6B82]">{t('pos.subtotal_label')}</div>
              <div className="font-black text-sm">{formatCurrency(totals.subtotal, currency)}</div>
            </div>
            <div className="p-2 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B]">
              <div className="text-[10px] font-bold text-[#5A6B82]">{t('pos.gst_total')} ({isGstBill ? t('pos.on') : t('pos.off')})</div>
              <div className="font-black text-sm">{formatCurrency(totals.tax, currency)}</div>
            </div>
            <div className="p-2 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B] flex items-center justify-between gap-1">
              <div>
                <div className="text-[10px] font-bold text-[#5A6B82]">{t('pos.discount_label')}</div>
                <div className="flex items-center gap-1 mt-0.5">
                  <button
                    type="button"
                    onClick={() => setDiscountType(discountType === 'fixed' ? 'percent' : 'fixed')}
                    className="px-1.5 py-0.5 rounded bg-[#0B3D2E] text-[#F5E18E] text-[10px] font-bold cursor-pointer"
                  >
                    {discountType === 'fixed' ? '₹' : '%'}
                  </button>
                  <input
                    id="pos-discount-input"
                    type="number"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    placeholder="0"
                    className="w-14 px-1.5 py-0.5 rounded border bg-white dark:bg-[#121E2C] text-xs font-bold text-right"
                  />
                </div>
              </div>
            </div>
            <div className="p-2 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B]">
              <div className="text-[10px] font-bold text-[#5A6B82]">{t('pos.paid_received')}</div>
              <div className="flex items-center gap-1 mt-0.5">
                <input
                  type="number"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  className="w-full px-1.5 py-0.5 rounded border bg-white dark:bg-[#121E2C] text-xs font-black text-right"
                />
              </div>
              {Number(paidAmount || 0) > totals.grandTotal && (
                <div className="text-[10px] font-black text-emerald-700 mt-0.5">
                  {t('pos.bal_short')}: {formatCurrency(Number(paidAmount) - totals.grandTotal, currency)}
                </div>
              )}
            </div>
            <div className="p-2 rounded-xl bg-[#0B3D2E] text-white flex flex-col justify-center">
              <div className="text-[10px] font-bold text-[#F5E18E]">{t('pos.total_amount')}</div>
              <div className="font-black text-lg text-white">{formatCurrency(totals.grandTotal, currency)}</div>
            </div>
          </div>

          {/* Advance Paid Section */}
          <div className="p-2 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B] space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-black uppercase text-[#0B3D2E] dark:text-[#F5E18E]">
                  {t('pos.advance_paid')}
                </span>
                {recordedAdvance && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 text-[10px] font-bold">
                    {t('pos.advance_recorded_badge')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-[11px] font-bold">
                <span className="text-[#5A6B82]">
                  {t('pos.bill_total')}: <strong className="text-[#1C2736] dark:text-white">{formatCurrency(totals.grandTotal, currency)}</strong>
                </span>
                <span className="text-[#5A6B82]">
                  {t('pos.advance_short')}: <strong className="text-emerald-700 dark:text-emerald-400">{formatCurrency(effectiveAdvance, currency)}</strong>
                </span>
                <span className="text-[#5A6B82]">
                  {t('pos.remaining_balance')}: <strong className="text-[#0B3D2E] dark:text-[#D4AF37]">{formatCurrency(remainingAfterAdvance, currency)}</strong>
                </span>
              </div>
            </div>

            {unappliedAdvances.length > 0 && !recordedAdvance && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="font-bold text-[#5A6B82]">{t('pos.existing_advances')}:</span>
                {unappliedAdvances.map((adv) => (
                  <button
                    key={adv.id || adv.uuid}
                    type="button"
                    onClick={() => {
                      setRecordedAdvance({
                        id: adv.id,
                        uuid: adv.uuid,
                        amount: Number(adv.amount),
                        payment_method: adv.payment_method_code || 'cash',
                        bank_account_id: adv.bank_account_id || null,
                        account_name: adv.account_name || '',
                        bank_name: adv.bank_name || '',
                      });
                      setAdvanceAmount(String(adv.amount));
                      setAdvanceMethod(adv.payment_method_code || 'cash');
                      setAdvanceBankAccountId(adv.bank_account_id ? String(adv.bank_account_id) : '');
                    }}
                    className="px-2 py-0.5 rounded-lg bg-[#E6F2EB] dark:bg-[#1A2A3D] text-[#0B3D2E] dark:text-[#F5E18E] border border-[#0B3D2E]/30 font-bold cursor-pointer hover:opacity-80"
                  >
                    {formatCurrency(adv.amount, currency)} ({adv.payment_method_name || adv.payment_method_code || 'Cash'}
                    {adv.account_name ? ` • ${adv.account_name}` : ''})
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
              <div className="sm:col-span-3">
                <input
                  type="number"
                  min="0"
                  step="any"
                  disabled={Boolean(recordedAdvance)}
                  value={advanceAmount}
                  onChange={(e) => setAdvanceAmount(e.target.value)}
                  placeholder={`${t('pos.advance_amount')} (${currency})`}
                  className="w-full px-2 py-1 rounded-lg border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] text-xs font-bold text-right disabled:opacity-60"
                />
              </div>
              <div className="sm:col-span-3">
                <select
                  disabled={Boolean(recordedAdvance)}
                  value={advanceMethod}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAdvanceMethod(val);
                    if (!['upi', 'bank_transfer'].includes(val)) setAdvanceBankAccountId('');
                  }}
                  className="w-full px-2 py-1 rounded-lg border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] text-xs font-bold disabled:opacity-60"
                >
                  <option value="cash">{t('pos.cash')}</option>
                  <option value="upi">{t('pos.upi_gpay_phonepe')}</option>
                  <option value="bank_transfer">{t('pos.bank_transfer')}</option>
                  <option value="card">{t('pos.card')}</option>
                </select>
              </div>
              <div className="sm:col-span-4">
                {['upi', 'bank_transfer'].includes(advanceMethod) ? (
                  <select
                    disabled={Boolean(recordedAdvance)}
                    value={advanceBankAccountId}
                    onChange={(e) => setAdvanceBankAccountId(e.target.value)}
                    className="w-full px-2 py-1 rounded-lg border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] text-xs font-bold disabled:opacity-60"
                  >
                    <option value="">{t('pos.select_bank_account')}</option>
                    {nonCashBankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {formatBankLabel(acc)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="text-[10px] text-[#5A6B82] px-1">
                    {t('pos.no_bank_needed_cash')}
                  </div>
                )}
              </div>
              <div className="sm:col-span-2 flex justify-end gap-1">
                {recordedAdvance ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRecordedAdvance(null);
                      setAdvanceAmount('');
                      setAdvanceBankAccountId('');
                    }}
                    className="w-full py-1 px-2 rounded-lg border border-rose-300 text-rose-600 text-[10px] font-bold cursor-pointer"
                  >
                    {t('pos.clear_advance')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={savingAdvance || !(parseFloat(advanceAmount) > 0)}
                    onClick={saveAdvancePayment}
                    className="w-full py-1 px-2 rounded-lg bg-[#0B3D2E] text-[#F5E18E] text-[10px] font-bold disabled:opacity-40 cursor-pointer"
                  >
                    {savingAdvance ? '...' : t('pos.save_advance')}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Delivery Charge, Load Charge & Delivery Date */}
          <div className="grid grid-cols-3 gap-2 mb-2">
            <div className="p-1.5 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B]">
              <div className="text-[10px] font-bold text-[#5A6B82]">{t('pos.delivery_charge')} ({currency})</div>
              <input
                type="number"
                min="0"
                step="any"
                value={deliveryCharge}
                onChange={(e) => setDeliveryCharge(e.target.value)}
                placeholder="0"
                className="w-full mt-0.5 px-1.5 py-0.5 rounded border bg-white dark:bg-[#121E2C] text-xs font-bold text-right"
              />
            </div>
            <div className="p-1.5 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B]">
              <div className="text-[10px] font-bold text-[#5A6B82]">{t('pos.load_charge')} ({currency})</div>
              <input
                type="number"
                min="0"
                step="any"
                value={loadCharge}
                onChange={(e) => setLoadCharge(e.target.value)}
                placeholder="0"
                className="w-full mt-0.5 px-1.5 py-0.5 rounded border bg-white dark:bg-[#121E2C] text-xs font-bold text-right"
              />
            </div>
            <div className="p-1.5 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B]">
              <div className="text-[10px] font-bold text-[#5A6B82]">{t('pos.delivery_date')}</div>
              <input
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className="w-full mt-0.5 px-1.5 py-0.5 rounded border bg-white dark:bg-[#121E2C] text-xs font-semibold"
              />
            </div>
          </div>

          {/* Hold Bill & Proceed to Payment */}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={holdBill}
              disabled={cart.length === 0}
              className="px-4 py-2.5 rounded-xl border border-[#5D4037] text-xs font-bold text-[#5D4037] dark:text-[#F5E18E] disabled:opacity-40 cursor-pointer"
            >
              {t('pos.hold_bill_f9')}
            </button>
            <button
              type="button"
              onClick={() => setShowPaymentModal(true)}
              disabled={cart.length === 0}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#0B3D2E] to-[#14633F] text-[#F5E18E] border border-[#D4AF37] font-black text-xs tracking-wide shadow-md disabled:opacity-40 cursor-pointer flex items-center gap-2"
            >
              <Printer className="w-4 h-4" />
              <span>{t('pos.pay_print_f12')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* MODALS: Held Bills, Customizer, Serial, Customer, Printer */}
      {/* ======================================================== */}
      {/* Held Bills Modal */}
      {showHeldModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-lg rounded-3xl water-glass-card p-6 shadow-2xl border border-white/80 dark:border-[#22354B] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#DCE5EF] dark:border-[#22354B]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#E6F2EB] dark:bg-[#1A2A3D] text-[#0B4228] dark:text-[#D4AF37] flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-base text-[#1C2736] dark:text-[#F1F5F9]">
                    {t('pos.held_bills')}
                  </h3>
                  <p className="text-[10px] text-[#5A6B82] dark:text-[#94A3B8]">
                    {heldBills.length} {heldBills.length === 1 ? 'bill' : 'bills'} currently parked
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHeldModal(false)}
                className="w-7 h-7 rounded-lg water-glass-pill text-[#5A6B82] hover:text-[#1C2736] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-2.5 text-xs pr-1 scrollbar-thin">
              {heldBills.map((b) => (
                <div
                  key={b.uuid}
                  className="p-3.5 rounded-2xl water-glass-pill flex items-center justify-between hover:border-[#0B4228] dark:hover:border-[#D4AF37] transition-all group"
                >
                  <div className="min-w-0 pr-2">
                    <div className="font-extrabold text-[#1C2736] dark:text-[#F1F5F9] truncate text-xs">
                      {b.customer_name || t('pos.walk_in_customer')}
                    </div>
                    <div className="text-[10px] text-[#5A6B82] dark:text-[#94A3B8] flex items-center gap-2 pt-0.5">
                      <span className="font-bold text-[#0B4228] dark:text-[#D4AF37]">
                        {b.cart?.length || 0} {b.cart?.length === 1 ? 'item' : 'items'}
                      </span>
                      <span>•</span>
                      <span>{new Date(b.held_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className="font-black text-sm text-[#0B4228] dark:text-[#D4AF37]">
                      {formatCurrency(b.totals?.grandTotal || 0, currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => recallBill(b)}
                      className="px-3.5 py-1.5 rounded-xl bg-[#0B4228] hover:bg-[#062818] text-white dark:bg-[#D4AF37] dark:hover:bg-[#E5C158] dark:text-[#0B131E] text-xs font-bold shadow-xs active:scale-95 transition-all"
                    >
                      Recall Bill
                    </button>
                    <button
                      type="button"
                      title="Discard Held Bill"
                      onClick={async () => {
                        await removeLocalHeldBill(b.uuid);
                        try {
                          await api.delete(`/held-bills/${b.uuid}`);
                        } catch {}
                        refreshHeldBills();
                      }}
                      className="p-1.5 rounded-lg text-[#5A6B82] hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {heldBills.length === 0 && (
                <div className="py-10 text-center text-[#5A6B82] dark:text-[#94A3B8] space-y-1">
                  <Clock className="w-8 h-8 mx-auto text-[#DCE5EF] dark:text-[#22354B]" />
                  <p className="font-bold">No bills currently on hold</p>
                  <p className="text-[10px]">Use the pause icon in the cart to hold an active bill.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Customizer Modal for food / variants */}
      {customizer && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#121E2C] p-5 shadow-2xl border border-[#DCE5EF] dark:border-[#22354B] space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
              <h3 className="font-bold text-sm text-[#1C2736] dark:text-[#F1F5F9]">{customizer.product.name}</h3>
              <button onClick={() => setCustomizer(null)} className="text-[#5A6B82]">
                <X className="w-4 h-4" />
              </button>
            </div>

            {customizer.product.variants?.length > 0 && (
              <div className="space-y-1 text-xs">
                <span className="font-semibold text-[#5A6B82] block">Select Variant / Size:</span>
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {customizer.product.variants.map((v) => (
                    <label
                      key={v.id}
                      className={`flex items-center justify-between p-2 rounded-xl border cursor-pointer ${
                        customizer.variantId === v.id
                          ? 'border-[#0B4228] bg-[#E6F2EB]/60 dark:bg-[#1A2A3D]'
                          : 'border-[#DCE5EF] dark:border-[#22354B]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="pos_variant"
                          checked={customizer.variantId === v.id}
                          onChange={() => setCustomizer((c) => ({ ...c, variantId: v.id }))}
                          className="accent-[#0B4228]"
                        />
                        <div>
                          <span className="font-semibold text-[#1C2736] dark:text-[#F1F5F9]">{v.variant_name}</span>
                          {v.sku && <span className="ml-2 font-mono text-[10px] text-[#5A6B82]">({v.sku})</span>}
                          {v.stock_qty !== undefined && (
                            <span className="ml-2 text-[10px] text-emerald-600 font-medium">Stock: {v.stock_qty}</span>
                          )}
                        </div>
                      </div>
                      <span className="text-[11px] font-bold text-[#0B4228] dark:text-[#D4AF37]">
                        {v.selling_price && Number(v.selling_price) > 0
                          ? formatCurrency(v.selling_price, currency)
                          : Number(v.price_adjustment) !== 0
                          ? `${Number(v.price_adjustment) > 0 ? '+' : ''}${formatCurrency(v.price_adjustment, currency)}`
                          : formatCurrency(customizer.product.selling_price || 0, currency)}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-2 flex gap-2 text-xs">
              <button
                onClick={() => setCustomizer(null)}
                className="flex-1 py-2 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] text-[#5A6B82]"
              >
                Cancel
              </button>
              <button
                onClick={confirmCustomizer}
                className="flex-1 py-2 rounded-xl bg-[#0B4228] text-white dark:bg-[#D4AF37] dark:text-[#0B131E] font-bold"
              >
                Add to Cart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Serial Picker Modal */}
      {serialPicker && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#121E2C] p-5 shadow-2xl border border-[#DCE5EF] dark:border-[#22354B] space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
              <h3 className="font-bold text-sm text-[#1C2736] dark:text-[#F1F5F9]">
                Select IMEI / Serial: {serialPicker.name}
              </h3>
              <button onClick={() => setSerialPicker(null)} className="text-[#5A6B82]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-56 overflow-y-auto space-y-1.5 text-xs">
              {serialPicker.available_serials?.map((s) => (
                <div
                  key={s.id}
                  onClick={() => {
                    addToCart(serialPicker, s);
                    setSerialPicker(null);
                  }}
                  className="p-2.5 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] hover:border-[#0B4228] hover:bg-[#E6F2EB]/50 cursor-pointer flex justify-between items-center"
                >
                  <span className="font-mono font-semibold">{s.imei1 || s.serial_no}</span>
                  <span className="text-[10px] text-emerald-600 font-bold">Pick</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Add Customer Modal */}
      {showNewCustomer && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-2xl border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
              <h3 className="font-bold text-sm text-[#1C2736] dark:text-[#F1F5F9] flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#0B4228] dark:text-[#D4AF37]" />
                {t('pos.new_customer')}
              </h3>
              <button onClick={() => setShowNewCustomer(false)} className="text-[#5A6B82]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={saveNewCustomer} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">Customer Name *</label>
                <input
                  required
                  value={newCustomerForm.name}
                  onChange={(e) => setNewCustomerForm({ ...newCustomerForm, name: e.target.value })}
                  placeholder="e.g. Priya S"
                  className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] px-3 py-2 text-xs focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">Phone Number</label>
                <input
                  value={newCustomerForm.phone}
                  onChange={(e) => setNewCustomerForm({ ...newCustomerForm, phone: e.target.value })}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] px-3 py-2 text-xs focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
                />
              </div>
              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewCustomer(false)}
                  className="flex-1 py-2 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] text-[#5A6B82]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-xl bg-[#0B4228] text-white dark:bg-[#D4AF37] dark:text-[#0B131E] font-bold"
                >
                  {t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Sale Modal */}
      {showQuickSale && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#121E2C] p-5 shadow-2xl border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
              <h3 className="font-bold text-sm text-[#1C2736] dark:text-[#F1F5F9] flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-500 fill-current" />
                {t('pos.quick_sale_title')}
              </h3>
              <button
                type="button"
                onClick={() => setShowQuickSale(false)}
                className="text-[#5A6B82] hover:text-[#1C2736]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddQuickSale} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#1C2736] dark:text-[#94A3B8] mb-1">
                  {t('pos.item_name')}
                </label>
                <input
                  type="text"
                  value={quickSaleForm.name}
                  onChange={(e) => setQuickSaleForm({ ...quickSaleForm, name: e.target.value })}
                  placeholder="e.g. Item 1"
                  className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] px-3 py-2 text-[#1C2736] dark:text-[#F1F5F9] font-medium focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-[#1C2736] dark:text-[#94A3B8] mb-1">
                    Quantity *
                  </label>
                  <input
                    required
                    type="number"
                    min="1"
                    step="any"
                    value={quickSaleForm.qty}
                    onChange={(e) => setQuickSaleForm({ ...quickSaleForm, qty: e.target.value })}
                    placeholder="1"
                    className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] px-3 py-2 text-[#1C2736] dark:text-[#F1F5F9] font-bold text-center focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#1C2736] dark:text-[#94A3B8] mb-1">
                    Unit Price ({currency}) *
                  </label>
                  <input
                    required
                    autoFocus
                    type="number"
                    min="0"
                    step="any"
                    value={quickSaleForm.price}
                    onChange={(e) => setQuickSaleForm({ ...quickSaleForm, price: e.target.value })}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] px-3 py-2 font-bold text-[#0B4228] dark:text-[#D4AF37] focus:ring-1 focus:ring-[#0B4228] focus:outline-none"
                  />
                </div>
              </div>

              {/* Total preview calculation (e.g. 2 * 30 = 60) */}
              <div className="p-2.5 rounded-xl bg-[#E6F2EB] dark:bg-[#1A2A3D] flex items-center justify-between text-xs">
                <span className="text-[#5A6B82] dark:text-[#94A3B8] font-medium">
                  {Number(quickSaleForm.qty || 1)} × {formatCurrency(quickSaleForm.price || 0, currency)}
                </span>
                <span className="text-sm font-extrabold text-[#0B4228] dark:text-[#D4AF37]">
                  Total: {formatCurrency((Number(quickSaleForm.qty) || 1) * (Number(quickSaleForm.price) || 0), currency)}
                </span>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickSale(false)}
                  className="flex-1 py-2 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] text-[#5A6B82]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold"
                >
                  Add to Cart
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Thermal Printer Settings Modal */}
      {printerModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#121E2C] p-6 shadow-2xl border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
              <h3 className="font-bold text-sm text-[#1C2736] dark:text-[#F1F5F9] flex items-center gap-2">
                <Printer className="w-4 h-4 text-[#0B4228] dark:text-[#D4AF37]" />
                Wireless Thermal Printers
              </h3>
              <button onClick={() => setPrinterModal(false)} className="text-[#5A6B82]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div
                onClick={() => setConnectedPrinter('WiFi ESC/POS (192.168.1.200)')}
                className="p-3 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] hover:border-[#0B4228] flex items-center justify-between cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <Wifi className="w-4 h-4 text-emerald-500" />
                  <div>
                    <div className="font-bold text-[#1C2736] dark:text-[#F1F5F9]">WiFi Thermal 80mm</div>
                    <div className="text-[10px] text-[#5A6B82]">192.168.1.200:9100</div>
                  </div>
                </div>
                <span className="text-[10px] text-emerald-600 font-bold">Connect</span>
              </div>
              <div
                onClick={() => setConnectedPrinter('Bluetooth POS-80')}
                className="p-3 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] hover:border-[#0B4228] flex items-center justify-between cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <Bluetooth className="w-4 h-4 text-[#0B4228]" />
                  <div>
                    <div className="font-bold text-[#1C2736] dark:text-[#F1F5F9]">Bluetooth Mobile POS</div>
                    <div className="text-[10px] text-[#5A6B82]">Paired BT Device (COM3)</div>
                  </div>
                </div>
                <span className="text-[10px] text-[#0B4228] font-bold">Connect</span>
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#E6F2EB] dark:bg-[#1A2A3D] text-[11px] text-[#0B4228] dark:text-[#D4AF37] font-medium">
              Active: <span className="font-bold">{connectedPrinter}</span>
            </div>
            <button
              onClick={() => setPrinterModal(false)}
              className="w-full py-2 rounded-xl bg-[#0B4228] hover:bg-[#062818] text-white font-bold text-xs"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Complete Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#121E2C] p-5 shadow-2xl border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#DCE5EF] dark:border-[#22354B]">
              <div>
                <h3 className="font-black text-base text-[#0B3D2E] dark:text-[#F5E18E]">
                  {t('pos.complete_payment')}
                </h3>
                <div className="text-xs text-[#5A6B82] font-semibold">
                  {activeCustomer ? activeCustomer.name : t('pos.walk_in_customer')}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-[10px] font-bold uppercase text-[#5A6B82]">
                    {effectiveAdvance > 0 ? t('pos.remaining_to_pay') : t('pos.bill_total')}
                  </div>
                  <div className="text-lg font-black text-[#0B3D2E] dark:text-[#D4AF37]">
                    {formatCurrency(effectiveAdvance > 0 ? remainingAfterAdvance : totals.grandTotal, currency)}
                  </div>
                  {effectiveAdvance > 0 && (
                    <div className="text-[10px] font-semibold text-[#5A6B82]">
                      {t('pos.bill_total')}: {formatCurrency(totals.grandTotal, currency)} − {t('pos.advance_short')}: {formatCurrency(effectiveAdvance, currency)}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="p-1.5 rounded-lg text-[#5A6B82] hover:text-[#1C2736] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <div className="text-[11px] font-bold uppercase text-[#5A6B82] mb-2">
                {t('pos.select_payment_method')}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {[
                  { id: 'cash', label: t('pos.cash'), Icon: Banknote, sub: 'Alt+1' },
                  { id: 'upi', label: t('pos.upi_gpay_phonepe'), Icon: Smartphone, sub: 'Alt+2' },
                  { id: 'bank_transfer', label: t('pos.bank_transfer'), Icon: Landmark },
                  { id: 'card', label: t('pos.card'), Icon: CreditCard, sub: 'Alt+3' },
                  { id: 'split', label: t('pos.split_payment_title'), Icon: Layers, sub: 'Alt+5' },
                  { id: 'credit', label: t('pos.credit_pay_later'), Icon: Clock, sub: 'Alt+6' },
                ].map(({ id, label, Icon, sub }) => {
                  const selected = paymentMethod === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(id);
                        if (id === 'split') {
                          setShowPaymentModal(false);
                          setShowSplitModal(true);
                        }
                      }}
                      className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                        selected
                          ? 'bg-[#0B3D2E] text-[#F5E18E] border-[#D4AF37] shadow-md'
                          : 'bg-[#F4F7FB] dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] border-[#DCE5EF] dark:border-[#22354B] hover:border-[#0B3D2E]'
                      }`}
                    >
                      <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${
                        selected ? 'bg-white/15 text-[#F5E18E]' : 'bg-white dark:bg-[#121E2C] text-[#0B3D2E] dark:text-[#D4AF37]'
                      }`}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-black leading-tight truncate">{label}</div>
                        {sub && <div className={`text-[10px] ${selected ? 'text-[#F5E18E]/80' : 'text-[#5A6B82]'}`}>{sub}</div>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {['upi', 'bank_transfer'].includes(paymentMethod) && (
              <div className="p-3 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B] space-y-1.5">
                <label className="block text-[11px] font-bold uppercase text-[#5A6B82]">
                  {t('pos.receiving_bank_account')} *
                </label>
                <select
                  value={selectedBankAccountId}
                  onChange={(e) => setSelectedBankAccountId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] text-xs font-bold"
                >
                  <option value="">{t('pos.select_bank_account')}</option>
                  {nonCashBankAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {formatBankLabel(acc)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {paymentMethod !== 'split' && (
              <div className="p-3 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B] flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-[#5A6B82]">{t('pos.paid_received')} ({currency})</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  disabled={paymentMethod === 'credit'}
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  className="w-36 px-3 py-1.5 rounded-lg border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] text-sm font-black text-right disabled:opacity-60"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="px-4 py-2.5 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] text-xs font-bold text-[#5A6B82] cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => {
                  if (paymentMethod === 'split') {
                    setShowPaymentModal(false);
                    setShowSplitModal(true);
                    return;
                  }
                  setShowPaymentModal(false);
                  completeSale(paymentMethod);
                }}
                className="flex-1 py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#0B3D2E] to-[#14633F] text-[#F5E18E] border border-[#D4AF37] font-black text-xs shadow-md cursor-pointer flex items-center justify-center gap-2 disabled:opacity-40"
              >
                <Printer className="w-4 h-4" />
                <span>{t('pos.confirm_pay_print')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Split Payment Modal */}
      {showSplitModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#121E2C] p-5 shadow-2xl border border-[#DCE5EF] dark:border-[#22354B] space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#DCE5EF] dark:border-[#22354B]">
              <div>
                <h3 className="font-black text-sm text-[#0B3D2E] dark:text-[#F5E18E]">
                  {t('pos.split_payment_title')}
                </h3>
                <div className="text-[11px] font-bold text-[#5A6B82]">
                  {effectiveAdvance > 0 ? t('pos.remaining_to_pay') : t('pos.bill_total')}:{' '}
                  <span className="text-[#0B3D2E] dark:text-[#D4AF37]">
                    {formatCurrency(remainingAfterAdvance, currency)}
                  </span>
                  {effectiveAdvance > 0 && (
                    <span className="ml-2 text-[10px]">
                      ({t('pos.advance_short')}: {formatCurrency(effectiveAdvance, currency)})
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSplitModal(false)}
                className="p-1 rounded-lg text-[#5A6B82] hover:text-[#1C2736]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {splitRows.map((row, idx) => (
                <div key={row.id} className="space-y-1 p-2 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B]">
                  <div className="flex items-center gap-2">
                    <select
                      value={row.payment_method}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSplitRows((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, payment_method: val, bank_account_id: ['upi', 'bank_transfer'].includes(val) ? r.bank_account_id : '' }
                              : r
                          )
                        );
                      }}
                      className="flex-1 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] px-3 py-2 text-xs font-bold"
                    >
                      {(paymentMethods.length > 0
                        ? paymentMethods.filter((m) => !['split', 'credit', 'wallet'].includes(m.code))
                        : [
                            { code: 'cash', name: t('pos.cash') },
                            { code: 'upi', name: 'UPI (GPay/PhonePe)' },
                            { code: 'bank_transfer', name: t('pos.bank_transfer') },
                            { code: 'card', name: t('pos.card') },
                          ]
                      ).map((m) => (
                        <option key={m.code} value={m.code}>
                          {m.code === 'upi' ? 'UPI (GPay/PhonePe)' : m.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={row.amount}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSplitRows((prev) => prev.map((r, i) => (i === idx ? { ...r, amount: val } : r)));
                      }}
                      placeholder="0.00"
                      className="w-28 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] px-3 py-2 text-xs font-black text-right"
                    />
                    <button
                      type="button"
                      disabled={splitRows.length <= 1}
                      onClick={() => setSplitRows((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-30 cursor-pointer"
                      title={t('pos.remove')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {['upi', 'bank_transfer'].includes(row.payment_method) && (
                    <select
                      value={row.bank_account_id || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSplitRows((prev) => prev.map((r, i) => (i === idx ? { ...r, bank_account_id: val } : r)));
                      }}
                      className="w-full rounded-lg border border-[#DCE5EF] dark:border-[#22354B] bg-white dark:bg-[#121E2C] px-2.5 py-1.5 text-[11px] font-bold"
                    >
                      <option value="">{t('pos.select_bank_account')} *</option>
                      {nonCashBankAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {formatBankLabel(acc)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                const rem = Math.max(0, Math.round((remainingAfterAdvance - splitReceivedTotal) * 100) / 100);
                setSplitRows((prev) => [
                  ...prev,
                  { id: Date.now(), payment_method: 'cash', amount: rem > 0 ? String(rem) : '', bank_account_id: '' },
                ]);
              }}
              className="w-full py-1.5 rounded-xl border border-dashed border-[#0B3D2E] dark:border-[#D4AF37] text-[#0B3D2E] dark:text-[#F5E18E] text-xs font-bold hover:bg-[#E6F2EB]/50 cursor-pointer"
            >
              {t('pos.add_payment')}
            </button>

            {(() => {
              const target = remainingAfterAdvance;
              const rem = Math.round((target - splitReceivedTotal) * 100) / 100;
              const exceeds = splitReceivedTotal > target + 0.05;
              return (
                <div className="p-3 rounded-xl bg-[#F4F7FB] dark:bg-[#0B131E] border border-[#DCE5EF] dark:border-[#22354B] space-y-1 text-xs">
                  <div className="flex justify-between font-bold">
                    <span className="text-[#5A6B82]">{t('pos.total_received')}:</span>
                    <span className={exceeds ? 'text-rose-600 font-black' : 'text-emerald-700 dark:text-emerald-400 font-black'}>
                      {formatCurrency(splitReceivedTotal, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span className="text-[#5A6B82]">{t('pos.remaining_balance')}:</span>
                    <span className={rem > 0.05 ? 'text-amber-600 font-black' : 'text-[#5A6B82]'}>
                      {formatCurrency(Math.max(0, rem), currency)}
                    </span>
                  </div>
                  {rem > 0.05 && (
                    <div className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 pt-1">
                      {t('pos.partial_credit_hint')}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex gap-2 pt-1 text-xs">
              <button
                type="button"
                onClick={() => setShowSplitModal(false)}
                className="px-4 py-2.5 rounded-xl border border-[#DCE5EF] dark:border-[#22354B] font-bold text-[#5A6B82] cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = remainingAfterAdvance;
                  if (splitReceivedTotal <= 0 && target > 0) {
                    alert(t('pos.split_min_one'));
                    return;
                  }
                  const missingBank = splitRows.find(
                    (r) =>
                      parseFloat(r.amount) > 0 &&
                      ['upi', 'bank_transfer'].includes(r.payment_method) &&
                      nonCashBankAccounts.length > 0 &&
                      !r.bank_account_id
                  );
                  if (missingBank) {
                    alert(t('pos.select_bank_required'));
                    return;
                  }
                  if (splitReceivedTotal > target + 0.05) {
                    alert(t('pos.split_exceeds_total', { received: splitReceivedTotal, total: target }));
                    return;
                  }
                  if (target - splitReceivedTotal > 0.05 && !selectedCustomerId) {
                    alert(t('pos.split_credit_customer_error'));
                    return;
                  }
                  setShowSplitModal(false);
                }}
                className="flex-1 py-2.5 rounded-xl border border-[#0B3D2E] text-[#0B3D2E] dark:text-[#F5E18E] font-black cursor-pointer"
              >
                {t('pos.apply_split')}
              </button>
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => {
                  setShowSplitModal(false);
                  completeSale();
                }}
                className="flex-1 py-2.5 rounded-xl bg-[#0B3D2E] text-[#F5E18E] border border-[#D4AF37] font-black cursor-pointer disabled:opacity-40"
              >
                {t('pos.pay_print')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Preview Modal (Thermal Template with Print, Share, Close) */}
      {completedInvoicePreview && (
        <InvoicePreviewModal
          invoice={completedInvoicePreview}
          settings={settings}
          onClose={() => setCompletedInvoicePreview(null)}
        />
      )}

      {/* Live Barcode Camera Scanner Modal */}
      <BarcodeScannerModal
        isOpen={showScannerModal}
        onClose={() => setShowScannerModal(false)}
        onScanSuccess={(scannedCode) => {
          const match = products.find(
            (p) =>
              (p.barcode && p.barcode.toLowerCase() === scannedCode.toLowerCase()) ||
              (p.sku && p.sku.toLowerCase() === scannedCode.toLowerCase())
          );
          if (match) {
            handleProductClick(match);
            setMessage(`Scanned & Added: "${match.name}"`);
          } else {
            setSearch(scannedCode);
            setMessage(`Barcode scanned: ${scannedCode}. No exact match found.`);
          }
        }}
      />

      {/* Image OCR Text Extraction Modal */}
      <ImageOcrModal
        isOpen={showImageOcrModal}
        onClose={() => setShowImageOcrModal(false)}
        products={products}
        onAddProduct={(p) => {
          handleProductClick(p);
          setMessage(`Added "${p.name}" from image text!`);
        }}
      />
    </div>
  );
}
