import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { ShoppingBag, DollarSign, Clock, UtensilsCrossed, TrendingUp, Banknote, Smartphone, CreditCard, XCircle } from 'lucide-react';
import { useAuth, useOrders } from '../context/AppContext';
import { useMenuData } from '../hooks/useMenuData';

const STATUS_COLORS: Record<string, string> = {
  pending: 'var(--color-warning)',
  preparing: 'var(--color-info)',
  ready: 'var(--color-success)',
  delivered: 'var(--color-text-muted)',
  cancelled: 'var(--color-error)',
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pendiente',
  preparing: 'Preparando',
  ready: 'Listo',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

// Fila de un pedido cancelado: se muestra, pero no suma a las ventas
const FILA_CANCELADA = { backgroundColor: 'color-mix(in srgb, var(--color-error) 8%, transparent)' };

function getWeeklyData(orders: ReturnType<typeof useOrders>['orders']) {
  const dayNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const today = new Date();
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today);
    date.setDate(date.getDate() - (6 - i));
    const dayOrders = orders.filter(o => !o.cancelled && new Date(o.createdAt).toDateString() === date.toDateString());
    return {
      name: `day-${i}`,
      day: dayNames[date.getDay()],
      ingresos: Math.round(dayOrders.reduce((s, o) => s + o.total, 0) * 100) / 100,
      ordenes: dayOrders.length,
    };
  });
}

export function Dashboard() {
  const { user } = useAuth();
  const { orders } = useOrders();
  const navigate = useNavigate();
  const menuCategories = useMenuData();
  const totalMenuItems = useMemo(() => menuCategories.reduce((acc, cat) => acc + cat.items.length, 0), [menuCategories]);

  const todayStr = new Date().toDateString();
  // Ventas de hoy (sin cancelados) y cancelados de hoy, por separado
  const todayAll = useMemo(() => orders.filter(o => new Date(o.createdAt).toDateString() === todayStr), [orders, todayStr]);
  const todayOrders = useMemo(() => todayAll.filter(o => !o.cancelled), [todayAll]);
  const todayCancelled = useMemo(() => todayAll.filter(o => o.cancelled), [todayAll]);
  const totalCancelados = useMemo(() => orders.filter(o => o.cancelled).length, [orders]);
  const todayRevenue = useMemo(() => todayOrders.reduce((s, o) => s + o.total, 0), [todayOrders]);
  const weeklyRevenue = useMemo(() => getWeeklyData(orders).reduce((s, d) => s + d.ingresos, 0), [orders]);
  const weeklyData = useMemo(() => getWeeklyData(orders), [orders]);
  const recentOrders = useMemo(() => orders.slice(0, 6), [orders]);

  const topItemsToday = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; total: number }>();
    todayOrders.forEach(order => {
      order.items.forEach(item => {
        const prev = map.get(item.name) ?? { name: item.name, qty: 0, total: 0 };
        map.set(item.name, { name: item.name, qty: prev.qty + item.quantity, total: prev.total + item.price * item.quantity });
      });
    });
    return Array.from(map.values()).sort((a, b) => b.qty - a.qty).slice(0, 6);
  }, [todayOrders]);

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Buenos días';
    if (h < 18) return 'Buenas tardes';
    return 'Buenas noches';
  };

  const stats = [
    { label: 'Órdenes Hoy',     value: todayOrders.length.toString(),  icon: ShoppingBag,    accent: '#2563EB',
      sub: todayCancelled.length > 0
        ? `${todayCancelled.length} cancelada${todayCancelled.length !== 1 ? 's' : ''} ($${todayCancelled.reduce((s, o) => s + o.total, 0).toFixed(2)})`
        : undefined },
    { label: 'Ingresos Hoy',    value: `$${todayRevenue.toFixed(2)}`,  icon: DollarSign,     accent: '#F97316' },
    { label: 'Ingresos Semana', value: `$${weeklyRevenue.toFixed(2)}`, icon: TrendingUp,     accent: '#16A34A' },
    { label: 'Items en Menú',   value: totalMenuItems.toString(),      icon: UtensilsCrossed,accent: '#a78bfa' },
  ];

  return (
    <div className="space-y-4 max-w-7xl mx-auto overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold break-words" style={{ color: 'var(--color-text)' }}>
            {greeting()}, {user?.name?.split(' ')[0]}! 
          </h1>
          <p className="text-sm mt-0.5 capitalize" style={{ color: 'var(--color-text-muted)' }}>
            {new Date().toLocaleDateString('es-EC', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          </p>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {stats.map(({ label, value, icon: Icon, accent, sub }: { label: string; value: string; icon: typeof ShoppingBag; accent: string; sub?: string }) => (
          <div key={label} className="rounded-2xl p-3 min-w-0" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] sm:text-xs font-medium uppercase tracking-wide truncate" style={{ color: 'var(--color-text-muted)' }}>{label}</p>
                <p className="text-xl sm:text-2xl font-bold mt-1 truncate" style={{ color: 'var(--color-text)' }}>{value}</p>
                {sub && (
                  <p className="flex items-center gap-1 text-[11px] mt-0.5 truncate" style={{ color: 'var(--color-error)' }}>
                    <XCircle className="w-3 h-3 shrink-0" />{sub}
                  </p>
                )}
              </div>
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: `${accent}18` }}>
                <Icon className="w-4 h-4 sm:w-5 sm:h-5" style={{ color: accent }} />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Chart — full width */}
      <div className="rounded-2xl p-6" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
      <div className="flex items-center gap-2 mb-1">
          <TrendingUp className="w-4 h-4" style={{ color: 'var(--color-accent)' }} />
          <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>Ingresos de la Semana</h3>
        </div>
        <ResponsiveContainer width="100%" height={110}>
          <BarChart data={weeklyData} barSize={26} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
            <XAxis dataKey="day" tick={{ fill: 'var(--color-text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: 'var(--color-text-muted)', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={v => `$${v}`} />
            <Tooltip
              contentStyle={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', borderRadius: '12px', color: 'var(--color-text)', fontSize: 13 }}
              formatter={(v: number) => [`$${v.toFixed(2)}`, 'Ingresos']}
              cursor={{ fill: 'var(--color-accent)', fillOpacity: 0.08 }}
            />
            <Bar dataKey="ingresos" fill="#F97316" radius={[6, 6, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>

            {/* Recent Orders — cajero only */}
      {user?.role !== 'admin' && (
        <div className="rounded-2xl p-3" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold" style={{ color: 'var(--color-text)' }}>Órdenes Recientes</h3>
            <button
              onClick={() => navigate('/orders')}
              className="text-sm font-medium flex items-center gap-1 hover:opacity-80 transition-opacity"
              style={{ color: 'var(--color-accent)' }}
            >
              Ver todas →
            </button>
          </div>
          <div className="overflow-auto max-h-[230px] -mx-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <table className="w-full min-w-[560px]">
              <thead>
                <tr className="sticky top-0 z-10" style={{ borderBottom: '1px solid var(--color-border)', backgroundColor: 'var(--color-card)' }}>
                  {['#', 'Cliente', 'Mesa', 'Items', 'Total', 'Estado'].map(h => (
                    <th key={h} className="pb-2 text-left text-xs font-medium uppercase tracking-wide pr-4 last:pr-0" style={{ color: 'var(--color-text-muted)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {recentOrders.map(order => {
                  const estado = order.cancelled ? 'cancelled' : order.status;
                  return (
                  <tr key={order.id} style={{ borderBottom: '1px solid var(--color-border)', ...(order.cancelled ? FILA_CANCELADA : {}) }}>
                    <td className="py-2 pr-4 text-sm font-medium" style={{ color: 'var(--color-text)' }}>#{order.orderNumber}</td>
                    <td className="py-2 pr-4 text-sm" style={{ color: 'var(--color-text)' }}>{order.customerName}</td>
                    <td className="py-2 pr-4 text-sm" style={{ color: 'var(--color-text-muted)' }}>{order.tableNumber ?? '—'}</td>
                    <td className="py-2 pr-4 text-sm" style={{ color: 'var(--color-text-muted)' }}>{order.items.length} ítem{order.items.length !== 1 ? 's' : ''}</td>
                    <td className={`py-2 pr-4 font-semibold text-sm ${order.cancelled ? 'line-through' : ''}`} style={{ color: order.cancelled ? 'var(--color-error)' : 'var(--color-accent)' }}>${order.total.toFixed(2)}</td>
                    <td className="py-2">
                      <span className="px-2.5 py-1 rounded-full text-xs font-medium"
                        style={{ backgroundColor: `color-mix(in srgb, ${STATUS_COLORS[estado]} 15%, transparent)`, color: STATUS_COLORS[estado] }}>
                        {STATUS_LABELS[estado]}
                      </span>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tabla de últimas ventas + Top productos — admin only */}
      {user?.role === 'admin' && (
        // grid-cols-1 + min-w-0: en celular cada tarjeta mide lo que la pantalla; la tabla se
        // desplaza hacia los lados dentro de su tarjeta en lugar de ensanchar la pagina
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          {/* Últimas ventas — 2/3 */}
          <div className="xl:col-span-2 min-w-0 rounded-2xl p-3" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-semibold" style={{ color: 'var(--color-text)' }}>Últimas Ventas</h3>
              <span className="text-xs px-2.5 py-1 rounded-full font-medium" style={{ backgroundColor: 'color-mix(in srgb, var(--color-accent) 15%, transparent)', color: 'var(--color-accent)' }}>
                {orders.length - totalCancelados} ventas en total{totalCancelados > 0 ? ` · ${totalCancelados} cancelada${totalCancelados !== 1 ? 's' : ''}` : ''}
              </span>
            </div>
            <div className="overflow-auto max-h-[230px] -mx-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <table className="w-full min-w-[500px]">
                <thead>
                  <tr className="sticky top-0 z-10" style={{ borderBottom: '1px solid var(--color-border)', backgroundColor: 'var(--color-card)' }}>
                    {['#', 'Cliente', 'Productos', 'Pago', 'Total', 'Fecha'].map(h => (
                      <th key={h} className="pb-2 text-left text-xs font-medium uppercase tracking-wide pr-4 last:pr-0" style={{ color: 'var(--color-text-muted)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 10).map(order => {
                    const PayIcon = order.paymentMethod === 'cash' ? Banknote : order.paymentMethod === 'card' ? CreditCard : Smartphone;
                    const payColor = order.paymentMethod === 'cash' ? 'var(--color-success)' : order.paymentMethod === 'card' ? 'var(--color-warning)' : 'var(--color-info)';
                    const payLabel = order.paymentMethod === 'cash' ? 'Efectivo' : order.paymentMethod === 'card' ? 'Tarjeta' : 'Transferencia';
                    return (
                      <tr key={order.id} className="transition-colors" style={{ borderBottom: '1px solid var(--color-border)', ...(order.cancelled ? FILA_CANCELADA : {}) }}>
                        <td className="py-2 pr-4 text-sm font-bold" style={{ color: 'var(--color-text)' }}>#{order.orderNumber}</td>
                        <td className="py-2 pr-4">
                          <p className="text-sm" style={{ color: 'var(--color-text)' }}>{order.customerName}</p>
                          {order.tableNumber && order.customerName !== `Mesa ${order.tableNumber}` && (
                            <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Mesa {order.tableNumber}</p>
                          )}
                        </td>
                        <td className="py-2 pr-4">
                          <p className="text-xs max-w-[160px]" style={{ color: 'var(--color-text-muted)' }}>
                            {order.items.slice(0, 2).map((it, i) => (
                              <span key={`${order.id}-item-${i}`}>{i > 0 && ', '}{it.quantity}× {it.name}</span>
                            ))}
                            {order.items.length > 2 && <span> +{order.items.length - 2}</span>}
                          </p>
                        </td>
                        <td className="py-2 pr-4">
                          {order.cancelled ? (
                            <span className="flex items-center gap-1 text-xs font-medium w-fit px-2 py-1 rounded-full"
                              style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}>
                              <XCircle className="w-3 h-3" />Cancelado
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-xs font-medium w-fit px-2 py-1 rounded-full"
                              style={{ backgroundColor: `${payColor}18`, color: payColor }}>
                              <PayIcon className="w-3 h-3" />{payLabel}
                            </span>
                          )}
                        </td>
                        <td className={`py-2 pr-4 font-bold text-sm ${order.cancelled ? 'line-through' : ''}`} style={{ color: order.cancelled ? 'var(--color-error)' : 'var(--color-accent)' }}>${order.total.toFixed(2)}</td>
                        <td className="py-2 text-xs whitespace-nowrap" style={{ color: 'var(--color-text-muted)' }}>
                          {new Date(order.createdAt).toLocaleDateString('es-EC', { day: '2-digit', month: 'short' })}
                          {' '}
                          {new Date(order.createdAt).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Más vendidos hoy — 1/3 */}
          <div className="min-w-0 rounded-2xl p-3" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-center gap-2 mb-3">
              <ShoppingBag className="w-5 h-5" style={{ color: 'var(--color-accent)' }} />
              <h3 className="font-semibold" style={{ color: 'var(--color-text)' }}>Más Vendidos Hoy</h3>
            </div>

            {topItemsToday.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-4 text-center">
                <ShoppingBag className="w-8 h-8 mb-2" style={{ color: 'var(--color-border)' }} />
                <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Sin ventas registradas hoy</p>
              </div>
            ) : (
              <>
                <div className="space-y-2.5 overflow-auto max-h-[170px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {topItemsToday.map((item, idx) => {
                    const maxQty = topItemsToday[0].qty;
                    const pct = Math.round((item.qty / maxQty) * 100);
                    const medals = ['🥇', '🥈', '🥉'];
                    const barColor = idx === 0 ? 'var(--color-warning)' : idx === 1 ? 'var(--color-accent)' : 'var(--color-info)';
                    return (
                      <div key={item.name}>
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm shrink-0">{medals[idx] ?? `${idx + 1}.`}</span>
                            <p className="text-xs font-medium truncate" style={{ color: 'var(--color-text)' }}>{item.name}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 ml-2">
                            <span className="text-xs font-bold" style={{ color: 'var(--color-accent)' }}>{item.qty} uds.</span>
                            <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>${item.total.toFixed(2)}</span>
                          </div>
                        </div>
                        <div className="h-1.5 rounded-full" style={{ backgroundColor: 'var(--color-border)' }}>
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${pct}%`, backgroundColor: barColor }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3 pt-3 flex justify-between items-center" style={{ borderTop: '1px solid var(--color-border)' }}>
                  <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Total vendido hoy</span>
                  <span className="font-bold text-sm" style={{ color: 'var(--color-accent)' }}>${todayRevenue.toFixed(2)}</span>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}