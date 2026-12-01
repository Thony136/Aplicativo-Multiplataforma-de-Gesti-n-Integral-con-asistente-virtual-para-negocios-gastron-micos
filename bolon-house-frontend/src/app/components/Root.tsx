import { useState } from 'react';
import { Outlet, NavLink, useNavigate, Navigate } from 'react-router';
import { LayoutDashboard, BookOpen, Plus, ClipboardList, LogOut, Menu, X, User, Users, Package, ShieldCheck, Shield, UserCheck, CalendarRange, Wallet, ChefHat, Sun, Moon, Grid3x3, DollarSign } from 'lucide-react';
import { useAuth } from '../context/AppContext';
import { useTheme } from '../context/ThemeContext';
import LogoCVClaro from '../../imports/LogoCV_Claro.png';
import LogoCVOscuro from '../../imports/LogoCV_Oscuro.png';

const navItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard', roles: ['cajero'] },
  { to: '/mesas', icon: Grid3x3, label: 'Mesas', roles: ['employee'] },
  { to: '/orders/new', icon: Plus, label: 'Nueva Orden', roles: ['cajero'] },
  { to: '/orders', icon: ClipboardList, label: 'Órdenes', roles: ['cajero', 'cocina'] },
  { to: '/cierre-caja', icon: DollarSign, label: 'Cierre de Caja', roles: ['cajero'] },
];

const adminNavItems = [
  { to: '/admin/users',    icon: Users,         label: 'Gestión de Usuarios'  },
  { to: '/admin/products', icon: Package,       label: 'Gestión de Productos' },
  { to: '/admin/reports',  icon: CalendarRange, label: 'Registros'            },
  { to: '/admin/cierres',  icon: DollarSign,    label: 'Cierres de Caja'      },
];

function NavItem({ to, icon: Icon, label, onClose }: { to: string; icon: typeof LayoutDashboard; label: string; onClose?: () => void }) {
  return (
    <NavLink
      to={to}
      end
      onClick={onClose}
      className={({ isActive }) =>
        `flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all duration-200 ${isActive ? 'font-semibold' : ''}`
      }
      style={({ isActive }) =>
        isActive
          ? { backgroundColor: 'var(--color-accent)', color: '#1C2E36' }
          : { color: 'var(--color-text-muted)' }
      }
    >
      {({ isActive }) => (
        <>
          <Icon className="w-5 h-5 shrink-0" style={isActive ? { color: '#1C2E36' } : {}} />
          <span>{label}</span>
        </>
      )}
    </NavLink>
  );
}

function ThemeToggleButton() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      onClick={toggleTheme}
      className="flex items-center gap-3 w-full px-4 py-3 rounded-xl transition-all duration-200 mb-1 hover:opacity-80"
      style={{ color: 'var(--color-text-muted)', backgroundColor: 'var(--color-card-inner)' }}
    >
      {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
      <span>{theme === 'dark' ? 'Modo Claro' : 'Modo Oscuro'}</span>
    </button>
  );
}

function SidebarContent({ onClose, user, onLogout }: { onClose?: () => void; user: { name: string; role: string } | null; onLogout: () => void }) {
  const { theme } = useTheme();
  const logo = theme === 'dark' ? LogoCVOscuro : LogoCVClaro;
  return (
    <div className="flex flex-col h-full">
      <div className="p-6" style={{ borderBottom: '1px solid var(--color-border)' }}>
        <div className="flex items-center gap-3">
          <img src={logo} alt="Cavalero & Co. Logo" className="w-11 h-11 object-contain shrink-0" />
          <div>
            <p className="font-bold leading-tight" style={{ color: 'var(--color-text)' }}>Cavalero</p>
            <p className="font-bold leading-tight" style={{ color: 'var(--color-accent)' }}>& Co.</p>
          </div>
        </div>
        <p className="text-xs mt-2 font-medium" style={{ color: 'var(--color-accent)', opacity: 0.7 }}>Servicio, Atención y Gestión</p>
      </div>

      <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
        {navItems
          .filter(item => user?.role === 'admin' ? item.to === '/dashboard' : item.roles.includes(user?.role ?? 'employee'))
          .map(item => (
            <NavItem
              key={item.to}
              to={item.to}
              icon={item.icon}
              label={item.label}
              onClose={onClose}
            />
          ))}

        {user?.role === 'admin' && (
          <>
            <div className="pt-3 pb-1">
              <div className="flex items-center gap-2 px-4">
                <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--color-accent-2)' }} />
                <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--color-accent-2)' }}>
                  Administración
                </p>
              </div>
            </div>
            {adminNavItems.map(item => <NavItem key={item.to} {...item} onClose={onClose} />)}
          </>
        )}
      </nav>

      <div className="p-4" style={{ borderTop: '1px solid var(--color-border)' }}>
        <div className="flex items-center gap-3 px-4 py-3 mb-2 rounded-xl" style={{ backgroundColor: 'var(--color-card-inner)' }}>
          {(() => {
            const ROLE_ICON_CONFIG: Record<string, { icon: typeof Shield; color: string }> = {
              admin:    { icon: Shield,    color: '#E9C040' },
              employee: { icon: UserCheck, color: '#76BC43' },
              cajero:   { icon: Wallet,    color: '#60a5fa' },
              cocina:   { icon: ChefHat,   color: '#f97316' },
            };
            const cfg = ROLE_ICON_CONFIG[user?.role ?? 'employee'];
            const RoleIcon = cfg.icon;
            return (
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                style={{ backgroundColor: cfg.color }}
              >
                <RoleIcon className="w-4 h-4" style={{ color: '#1C2E36' }} />
              </div>
            );
          })()}
          <div className="overflow-hidden">
            <p className="text-sm font-medium truncate" style={{ color: 'var(--color-text)' }}>{user?.name}</p>
            <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
              {user?.role === 'admin' ? 'Administrador'
                : user?.role === 'cajero' ? 'Cajero'
                : user?.role === 'cocina' ? 'Cocina'
                : 'Mesero'}
            </p>
          </div>
        </div>
        <ThemeToggleButton />
        <button
          onClick={onLogout}
          className="flex items-center gap-3 w-full px-4 py-3 rounded-xl transition-all duration-200 hover:bg-red-400/10 hover:text-red-400"
          style={{ color: 'var(--color-text-muted)' }}
        >
          <LogOut className="w-5 h-5" />
          <span>Cerrar Sesión</span>
        </button>
      </div>
    </div>
  );
}

export function Root() {
  const { user, isAuthenticated, logout } = useAuth();
  const { theme } = useTheme();
  const logo = theme === 'dark' ? LogoCVOscuro : LogoCVClaro;
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    // 100dvh: alto VISIBLE de la pantalla (en el celular 100vh incluye la barra del navegador y la
    // pagina entera se desplazaba). Si el navegador no lo soporta, queda h-screen.
    <div className="flex h-screen overflow-hidden" style={{ backgroundColor: 'var(--color-bg)', height: '100dvh' }}>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 flex-col shrink-0" style={{ backgroundColor: 'var(--color-sidebar)' }}>
        <SidebarContent user={user} onLogout={handleLogout} />
      </aside>

      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
          <aside className="relative z-50 w-64 flex flex-col" style={{ backgroundColor: 'var(--color-sidebar)' }}>
            <button
              onClick={() => setSidebarOpen(false)}
              className="absolute top-4 right-4 transition-colors"
              style={{ color: 'var(--color-text-muted)' }}
            >
              <X className="w-6 h-6" />
            </button>
            <SidebarContent user={user} onClose={() => setSidebarOpen(false)} onLogout={handleLogout} />
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Mobile Header: fijo arriba (position: fixed) para que no desaparezca al bajar en ninguna pantalla */}
        <header
          className="lg:hidden fixed top-0 left-0 right-0 z-40 h-14 flex items-center justify-between px-4"
          style={{ backgroundColor: 'var(--color-sidebar)', borderBottom: '1px solid var(--color-border)' }}
        >
          <button onClick={() => setSidebarOpen(true)} className="transition-colors" style={{ color: 'var(--color-text-muted)' }}>
            <Menu className="w-6 h-6" />
          </button>
          <div className="flex items-center gap-2">
            <img src={logo} alt="Cavalero & Co. Logo" className="w-6 h-6 object-contain" />
            <span className="font-bold" style={{ color: 'var(--color-text)' }}>Cavalero & Co.</span>
          </div>
          <div className="w-6" />
        </header>
        {/* Espacio que ocupa la barra fija, para que no tape el contenido */}
        <div className="lg:hidden h-14 shrink-0" aria-hidden />

        <main className="flex-1 overflow-y-auto p-4 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}