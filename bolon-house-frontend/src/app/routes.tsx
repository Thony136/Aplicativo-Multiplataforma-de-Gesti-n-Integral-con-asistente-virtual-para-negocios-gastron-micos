import { createBrowserRouter, Navigate } from 'react-router';
import { Root } from './components/Root';
import { Login } from './components/Login';
import { Register } from './components/Register';
import { Dashboard } from './components/Dashboard';
import { NewOrder } from './components/NewOrder';
import { OrdersList } from './components/OrdersList';
import { ManageUsers } from './components/ManageUsers';
import { ManageProducts } from './components/ManageProducts';
import { Reports } from './components/Reports';
import { RoleRoute } from './components/RoleRoute';
import { TablesView } from './components/TablesView';
import { useAuth } from './context/AppContext';
import { CashClosing } from './components/CashClosing';
import { AdminCashHistory } from './components/AdminCashHistory';
import { PruebaPaypal } from './components/PruebaPaypal';

function IndexRedirect() {
  const { user } = useAuth();
  if (user?.role === 'employee') return <Navigate to="/mesas" replace />;
  if (user?.role === 'cocina') return <Navigate to="/orders" replace />;
  return <Navigate to="/dashboard" replace />;
}

export const router = createBrowserRouter([
  {
    path: '/login',
    Component: Login,
  },
  {
    path: '/register',
    Component: Register,
  },
  {
    path: '/',
    Component: Root,
    children: [
      { index: true, Component: IndexRedirect },
      {
        path: 'dashboard',
        element: <RoleRoute allowed={['admin', 'cajero']}><Dashboard /></RoleRoute>,
      },
      {
        path: 'mesas',
        element: <RoleRoute allowed={['employee']}><TablesView /></RoleRoute>,
      },
      {
        path: 'orders/new',
        element: <RoleRoute allowed={['employee', 'cajero']}><NewOrder /></RoleRoute>,
      },
      {
        path: 'orders',
        element: <RoleRoute allowed={['cajero', 'cocina']}><OrdersList /></RoleRoute>,
      },
      {
        path: 'cierre-caja',
        element: <RoleRoute allowed={['cajero']}><CashClosing /></RoleRoute>,
      },
      {
        path: 'admin/users',
        element: <RoleRoute allowed={['admin']}><ManageUsers /></RoleRoute>,
      },
      {
        path: 'admin/products',
        element: <RoleRoute allowed={['admin']}><ManageProducts /></RoleRoute>,
      },
      {
        path: 'admin/reports',
        element: <RoleRoute allowed={['admin']}><Reports /></RoleRoute>,
      },
      {
        path: 'admin/cierres',
        element: <RoleRoute allowed={['admin']}><AdminCashHistory /></RoleRoute>,
      },
      {
        path: 'pruebas/paypal',
        element: <RoleRoute allowed={['admin', 'cajero']}><PruebaPaypal /></RoleRoute>,
      },
    ],
  },
]);