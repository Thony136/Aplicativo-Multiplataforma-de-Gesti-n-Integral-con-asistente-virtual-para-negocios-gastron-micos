import { RouterProvider } from 'react-router';
import { router } from './routes';
import { AppProvider } from './context/AppContext';
import { AdminProvider } from './context/AdminContext';
import { ThemeProvider } from './context/ThemeContext';
import { CashProvider } from './context/CashContext';

export default function App() {
  return (
    <ThemeProvider>
      <AppProvider>
        <AdminProvider>
          <CashProvider>
            <RouterProvider router={router} />
          </CashProvider>
        </AdminProvider>
      </AppProvider>
    </ThemeProvider>
  );
}