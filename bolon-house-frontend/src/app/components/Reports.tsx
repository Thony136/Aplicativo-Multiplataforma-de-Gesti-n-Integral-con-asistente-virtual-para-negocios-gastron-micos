import { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { CalendarRange, TrendingUp, FileDown, XCircle } from 'lucide-react';
import { useOrders } from '../context/AppContext';
import { BotonComprobante } from './BotonComprobante';
import { ReporteVentasModal } from './ReporteVentasModal';

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

export function Reports() {
  const { orders } = useOrders();
  const [mesSeleccionado, setMesSeleccionado] = useState<string | null>(null);
  const [mostrarReporte, setMostrarReporte] = useState(false);

  // Los pedidos cancelados no son ventas: no suman a los ingresos
  const ventas = useMemo(() => orders.filter(o => !o.cancelled), [orders]);

  const registrosPorMes = useMemo(() => {
    const map = new Map<string, { year: number; month: number; ordenes: number; ingresos: number; cancelados: number }>();

    // Los cancelados se cuentan aparte y no suman a los ingresos
    orders.forEach(o => {
      const fecha = new Date(o.createdAt);
      const year = fecha.getFullYear();
      const month = fecha.getMonth();
      const key = `${year}-${month}`;
      const prev = map.get(key) ?? { year, month, ordenes: 0, ingresos: 0, cancelados: 0 };
      map.set(key, o.cancelled
        ? { ...prev, cancelados: prev.cancelados + 1 }
        : { ...prev, ordenes: prev.ordenes + 1, ingresos: prev.ingresos + o.total });
    });

    return Array.from(map.values())
      .sort((a, b) => (b.year - a.year) || (b.month - a.month))
      .map(r => ({
        ...r,
        ingresos: Math.round(r.ingresos * 100) / 100,
        label: `${MESES[r.month]} ${r.year}`,
        promedio: r.ordenes > 0 ? Math.round((r.ingresos / r.ordenes) * 100) / 100 : 0,
      }));
  }, [orders]);

  const chartData = useMemo(
    () => [...registrosPorMes].reverse().map(r => ({ name: `${MESES[r.month].slice(0, 3)} ${r.year}`, ingresos: r.ingresos })),
    [registrosPorMes]
  );

  const totalGeneral = useMemo(() => registrosPorMes.reduce((s, r) => s + r.ingresos, 0), [registrosPorMes]);

  const ordenesDelMes = useMemo(() => {
    if (!mesSeleccionado) return [];
    const [year, month] = mesSeleccionado.split('-').map(Number);
    // Incluye los cancelados (en rojo) para que quede el registro
    return orders
      .filter(o => {
        const fecha = new Date(o.createdAt);
        return fecha.getFullYear() === year && fecha.getMonth() === month;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [mesSeleccionado, orders]);

  const mesSeleccionadoLabel = useMemo(() => {
    if (!mesSeleccionado) return '';
    const [year, month] = mesSeleccionado.split('-').map(Number);
    return `${MESES[month]} ${year}`;
  }, [mesSeleccionado]);

  return (
    <div className="space-y-6 max-w-6xl mx-auto overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
            <CalendarRange className="w-6 h-6" style={{ color: '#E9C040' }} />
            Registros Mensuales
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--color-text-muted)' }}>Ingresos históricos agrupados por mes</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs px-2.5 py-1 rounded-full font-medium" style={{ backgroundColor: 'color-mix(in srgb, var(--color-accent) 15%, transparent)', color: 'var(--color-accent)' }}>
            Total histórico: ${totalGeneral.toFixed(2)}
          </span>
          <button
            type="button"
            onClick={() => setMostrarReporte(true)}
            disabled={ventas.length === 0}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
          >
            <FileDown className="w-4 h-4" />
            Generar reporte PDF
          </button>
        </div>
      </div>

      {registrosPorMes.length === 0 ? (
        <div className="text-center py-20 rounded-2xl" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
          <CalendarRange className="w-12 h-12 mx-auto mb-3" style={{ color: 'var(--color-border)' }} />
          <p className="font-medium" style={{ color: 'var(--color-text-muted)' }}>Aún no hay órdenes registradas</p>
        </div>
      ) : (
        <>
          {/* Gráfico */}
          <div className="rounded-2xl p-4" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-center gap-2 mb-3">
              <TrendingUp className="w-5 h-5" style={{ color: 'var(--color-accent)' }} />
              <h3 className="font-semibold" style={{ color: 'var(--color-text)' }}>Ingresos por Mes</h3>
            </div>
            <ResponsiveContainer width="100%" height={160}>
              <BarChart data={chartData} barSize={24} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: 'var(--color-text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: 'var(--color-text-muted)', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={v => `$${v}`} />
                <Tooltip
                  contentStyle={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', borderRadius: '12px', color: 'var(--color-text)', fontSize: 13 }}
                  formatter={(v: number) => [`$${v.toFixed(2)}`, 'Ingresos']}
                  cursor={{ fill: '#F97316', fillOpacity: 0.08 }}
                />
                <Bar dataKey="ingresos" fill="#F97316" radius={[6, 6, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Tabla */}
          <div className="rounded-2xl overflow-hidden" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[500px]">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                    {['Mes', 'Órdenes', 'Cancelados', 'Ingresos', 'Promedio por orden'].map(h => (
                      <th key={h} className="px-5 py-4 text-left text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {registrosPorMes.map(r => {
                    const key = `${r.year}-${r.month}`;
                    const isSelected = mesSeleccionado === key;
                    return (
                      <tr
                        key={key}
                        onClick={() => setMesSeleccionado(isSelected ? null : key)}
                        className="transition-colors cursor-pointer"
                        style={{
                          borderBottom: '1px solid var(--color-border)',
                          backgroundColor: isSelected ? 'color-mix(in srgb, var(--color-accent) 12%, transparent)' : 'transparent',
                        }}
                      >
                        <td className="px-5 py-4 font-medium text-sm" style={{ color: 'var(--color-text)' }}>{r.label}</td>
                        <td className="px-5 py-4 text-sm" style={{ color: 'var(--color-text-muted)' }}>{r.ordenes}</td>
                        <td className="px-5 py-4 text-sm" style={{ color: r.cancelados > 0 ? 'var(--color-error)' : 'var(--color-text-muted)' }}>{r.cancelados}</td>
                        <td className="px-5 py-4 font-bold text-sm" style={{ color: 'var(--color-accent)' }}>${r.ingresos.toFixed(2)}</td>
                        <td className="px-5 py-4 text-sm" style={{ color: 'var(--color-text-muted)' }}>${r.promedio.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Desglose del mes seleccionado */}
          {mesSeleccionado && (
            <div className="rounded-2xl p-3" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold" style={{ color: 'var(--color-text)' }}>Desglose — {mesSeleccionadoLabel}</h3>
                <button
                  onClick={() => setMesSeleccionado(null)}
                  className="text-sm transition-colors hover:opacity-70"
                  style={{ color: 'var(--color-text-muted)' }}
                >
                  Cerrar
                </button>
              </div>
              <div className="overflow-auto max-h-[230px] -mx-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <table className="w-full min-w-[700px]">
                  <thead>
                    <tr className="sticky top-0 z-10" style={{ borderBottom: '1px solid var(--color-border)', backgroundColor: 'var(--color-card)' }}>
                      {['#', 'Cliente', 'Productos', 'Pago', 'Total', 'Fecha', 'Comprobante'].map(h => (
                        <th key={h} className="pb-2 px-3 text-left text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ordenesDelMes.map(order => (
                      <tr key={order.id} className="transition-colors" style={{ borderBottom: '1px solid var(--color-border)', ...(order.cancelled ? { backgroundColor: 'color-mix(in srgb, var(--color-error) 8%, transparent)' } : {}) }}>
                        <td className="px-3 py-2 text-sm font-bold" style={{ color: 'var(--color-text)' }}>#{order.orderNumber}</td>
                        <td className="px-3 py-2 text-sm" style={{ color: 'var(--color-text)' }}>{order.customerName}</td>
                        <td className="px-3 py-2 text-xs" style={{ color: 'var(--color-text-muted)' }}>
                          {order.items.slice(0, 2).map((it, i) => (
                            <span key={`${order.id}-${i}`}>{i > 0 && ', '}{it.quantity}× {it.name}</span>
                          ))}
                          {order.items.length > 2 && <span> +{order.items.length - 2}</span>}
                        </td>
                        <td className="px-3 py-2 text-xs" style={{ color: order.cancelled ? 'var(--color-error)' : 'var(--color-text-muted)' }}>
                          {order.cancelled
                            ? <span className="flex items-center gap-1 font-medium"><XCircle className="w-3 h-3" />Cancelado</span>
                            : order.paymentMethod === 'cash' ? 'Efectivo' : order.paymentMethod === 'card' ? 'Tarjeta' : 'Transferencia'}
                        </td>
                        <td className={`px-3 py-2 font-bold text-sm ${order.cancelled ? 'line-through' : ''}`} style={{ color: order.cancelled ? 'var(--color-error)' : 'var(--color-accent)' }}>${order.total.toFixed(2)}</td>
                        <td className="px-3 py-2 text-xs whitespace-nowrap" style={{ color: 'var(--color-text-muted)' }}>
                          {new Date(order.createdAt).toLocaleDateString('es-EC', { day: '2-digit', month: 'short' })}
                          {' '}
                          {new Date(order.createdAt).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="px-3 py-2">
                          <BotonComprobante invoice={order.invoice} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {mostrarReporte && <ReporteVentasModal orders={orders} onClose={() => setMostrarReporte(false)} />}
    </div>
  );
}