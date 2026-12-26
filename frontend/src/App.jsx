import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth';
import { SettingsProvider } from './hooks/useSettings';
import { ThemeProvider } from './theme/ThemeProvider';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import { ErrorBoundary } from './components/ErrorBoundary';

import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import MasterSettings from './pages/MasterSettings';
import Products from './pages/Products';
import POS from './pages/POS';
import Customers from './pages/Customers';
import Collection from './pages/Collection';
import Suppliers from './pages/Suppliers';
import Purchases from './pages/Purchases';
import Inventory from './pages/Inventory';
import Expenses from './pages/Expenses';
import Income from './pages/Income';
import InvoicePrint from './pages/InvoicePrint';
import Invoices from './pages/Invoices';
import OrderManagement from './pages/OrderManagement';
import ManufacturingDelivery from './pages/ManufacturingDelivery';
import VanSales from './pages/VanSales';
import Reports from './pages/Reports';
import MasterData from './pages/MasterData';
import Users from './pages/Users';
import RolesPermissions from './pages/RolesPermissions';
import AuditLog from './pages/AuditLog';
import ProductGallery from './pages/ProductGallery';

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SettingsProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/invoices/:id/print" element={<ProtectedRoute permission="pos.access"><InvoicePrint /></ProtectedRoute>} />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <ErrorBoundary>
                      <Layout />
                    </ErrorBoundary>
                  </ProtectedRoute>
                }
              >
                <Route index element={<ProtectedRoute disallowRole="cashier"><Dashboard /></ProtectedRoute>} />
                <Route path="pos" element={<ProtectedRoute permission="pos.access"><POS /></ProtectedRoute>} />
                <Route path="products" element={<ProtectedRoute permission="products.view" disallowRole="cashier"><Products /></ProtectedRoute>} />
                <Route path="invoices" element={<ProtectedRoute permission="pos.access"><Invoices /></ProtectedRoute>} />
                <Route path="orders" element={<ProtectedRoute permission={['orders.view', 'van_sales.view']} disallowRole="cashier"><OrderManagement /></ProtectedRoute>} />
                <Route path="manufacturing" element={<ProtectedRoute role="admin"><ManufacturingDelivery /></ProtectedRoute>} />
                <Route path="van-sales" element={<ProtectedRoute permission="van_sales.view"><VanSales /></ProtectedRoute>} />
                <Route path="customers" element={<ProtectedRoute permission="customers.manage"><Customers /></ProtectedRoute>} />
                <Route path="collection" element={<ProtectedRoute permission="customers.manage"><Collection /></ProtectedRoute>} />
                <Route path="collections" element={<ProtectedRoute permission="customers.manage"><Collection /></ProtectedRoute>} />
                <Route path="suppliers" element={<ProtectedRoute permission={['purchases.manage', 'suppliers.manage']}><Suppliers /></ProtectedRoute>} />
                <Route path="purchases" element={<ProtectedRoute permission={['purchases.manage', 'suppliers.manage']}><Purchases /></ProtectedRoute>} />
                <Route path="inventory" element={<ProtectedRoute permission="inventory.view"><Inventory /></ProtectedRoute>} />
                <Route path="expenses" element={<ProtectedRoute permission={['expenses.manage', 'income.manage']}><Expenses /></ProtectedRoute>} />
                <Route path="income" element={<ProtectedRoute permission={['expenses.manage', 'income.manage']}><Income /></ProtectedRoute>} />
                <Route path="reports" element={<ProtectedRoute permission="reports.view"><Reports /></ProtectedRoute>} />
                <Route path="master-data" element={<ProtectedRoute permission="products.view"><MasterData /></ProtectedRoute>} />
                <Route path="users" element={<ProtectedRoute permission="users.manage"><Users /></ProtectedRoute>} />
                <Route path="users/roles" element={<ProtectedRoute permission="users.manage"><RolesPermissions /></ProtectedRoute>} />
                <Route path="audit-log" element={<ProtectedRoute permission="users.manage"><AuditLog /></ProtectedRoute>} />
                <Route path="gallery" element={<ProductGallery />} />
                <Route path="settings" element={<ProtectedRoute permission="settings.manage"><MasterSettings /></ProtectedRoute>} />
              </Route>
            </Routes>
          </BrowserRouter>
        </SettingsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
