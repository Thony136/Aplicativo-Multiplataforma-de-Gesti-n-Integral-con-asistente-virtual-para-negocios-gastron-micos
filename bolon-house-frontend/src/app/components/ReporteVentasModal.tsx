import { useMemo, useState } from 'react';
import { X, FileDown, CalendarRange, ListChecks } from 'lucide-react';
import { useAuth, Order, PaymentMethod } from '../context/AppContext';

// Nombre que sale en el encabezado del PDF
const NOMBRE_NEGOCIO = 'Cavalero & Co.';

type Modo = 'fechas' | 'transacciones';
type FiltroPago = 'todos' | PaymentMethod;
type FiltroEstado = 'todas' | 'entregadas';

const dos = (n: number) => String(n).padStart(2, '0');
// Fecha local en formato yyyy-mm-dd (el que usa <input type="date">)
const aISO = (d: Date) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
const aTexto = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const dinero = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;

const ETIQUETA_PAGO: Record<PaymentMethod, string> = { cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta' };

export function ReporteVentasModal({ orders, onClose }: { orders: Order[]; onClose: () => void }) {
  const { user } = useAuth();
  const hoy = new Date();

  const [modo, setModo] = useState<Modo>('fechas');
  const [desde, setDesde] = useState(aISO(new Date(hoy.getFullYear(), hoy.getMonth(), 1)));
  const [hasta, setHasta] = useState(aISO(hoy));
  const [pago, setPago] = useState<FiltroPago>('todos');
  const [estado, setEstado] = useState<FiltroEstado>('todas');
  const [incluirDetalle, setIncluirDetalle] = useState(true);
  const [excluidas, setExcluidas] = useState<Set<string>>(new Set()); // transacciones desmarcadas
  const [generando, setGenerando] = useState(false);
  const [error, setError] = useState('');

  const rangoInvalido = !!desde && !!hasta && desde > hasta;

  // Pedidos dentro del rango de fechas y con el filtro de pago (incluye cancelados para contarlos)
  const delPeriodo = useMemo(() => {
    if (rangoInvalido) return [];
    const ini = desde ? new Date(`${desde}T00:00:00`).getTime() : -Infinity;
    const fin = hasta ? new Date(`${hasta}T23:59:59.999`).getTime() : Infinity;
    return orders
      .filter(o => {
        const t = new Date(o.createdAt).getTime();
        return t >= ini && t <= fin && (pago === 'todos' || o.paymentMethod === pago);
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [orders, desde, hasta, pago, rangoInvalido]);

  // Ventas candidatas: sin cancelados y, si se pide, solo las entregadas
  const candidatas = useMemo(
    () => delPeriodo.filter(o => !o.cancelled && (estado === 'todas' || o.status === 'delivered')),
    [delPeriodo, estado]
  );
  const canceladas = useMemo(() => delPeriodo.filter(o => o.cancelled), [delPeriodo]);

  // Lo que realmente entra al reporte
  const seleccion = useMemo(
    () => (modo === 'fechas' ? candidatas : candidatas.filter(o => !excluidas.has(o.id))),
    [modo, candidatas, excluidas]
  );
  const totalSeleccion = useMemo(() => seleccion.reduce((s, o) => s + o.total, 0), [seleccion]);

  const aplicarAtajo = (tipo: 'hoy' | '7dias' | 'mes' | 'mesAnterior' | 'todo') => {
    const ahora = new Date();
    if (tipo === 'hoy') { setDesde(aISO(ahora)); setHasta(aISO(ahora)); }
    if (tipo === '7dias') { setDesde(aISO(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 6))); setHasta(aISO(ahora)); }
    if (tipo === 'mes') { setDesde(aISO(new Date(ahora.getFullYear(), ahora.getMonth(), 1))); setHasta(aISO(ahora)); }
    if (tipo === 'mesAnterior') {
      setDesde(aISO(new Date(ahora.getFullYear(), ahora.getMonth() - 1, 1)));
      setHasta(aISO(new Date(ahora.getFullYear(), ahora.getMonth(), 0)));
    }
    if (tipo === 'todo') { setDesde(''); setHasta(''); }
  };

  const alternar = (id: string) =>
    setExcluidas(prev => {
      const sig = new Set(prev);
      if (sig.has(id)) sig.delete(id); else sig.add(id);
      return sig;
    });

  const generar = async () => {
    if (seleccion.length === 0 || generando) return;
    setError('');
    setGenerando(true);
    try {
      // La libreria del PDF se descarga solo al generar el reporte
      const { generarReporteVentasPdf } = await import('../utils/reporteVentasPdf');

      const fechas = seleccion.map(o => new Date(o.createdAt).getTime());
      const primera = aISO(new Date(Math.min(...fechas)));
      const ultima = aISO(new Date(Math.max(...fechas)));

      let periodo: string;
      if (modo === 'fechas') {
        periodo = !desde && !hasta
          ? 'Todo el historial'
          : `Del ${desde ? aTexto(desde) : 'inicio'} al ${hasta ? aTexto(hasta) : 'hoy'}`;
      } else {
        periodo = `${seleccion.length} transacciones seleccionadas (del ${aTexto(primera)} al ${aTexto(ultima)})`;
      }

      const filtros = [
        modo === 'fechas' ? 'Selección: rango de fechas' : 'Selección: transacciones elegidas',
        `Pago: ${pago === 'todos' ? 'todos los métodos' : ETIQUETA_PAGO[pago]}`,
        `Estado: ${estado === 'todas' ? 'todas las ventas' : 'solo entregadas'}`,
      ];

      const doc = generarReporteVentasPdf(seleccion, {
        negocio: NOMBRE_NEGOCIO,
        generadoPor: user?.name ?? 'Administrador',
        periodo,
        filtros,
        canceladas: modo === 'fechas'
          ? { cantidad: canceladas.length, monto: canceladas.reduce((s, o) => s + o.total, 0) }
          : undefined,
        incluirDetalle,
      });

      const nombre = modo === 'fechas'
        ? `reporte-ventas_${desde || 'inicio'}_a_${hasta || aISO(new Date())}.pdf`
        : `reporte-ventas_seleccion_${aISO(new Date())}.pdf`;
      doc.save(nombre);
      onClose();
    } catch {
      setError('No se pudo generar el PDF. Intenta de nuevo.');
    } finally {
      setGenerando(false);
    }
  };

  const tarjeta = { backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' };
  const campo = { backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' };
  const etiqueta = 'block text-xs mb-1.5 font-medium';

  const botonAtajo = (texto: string, tipo: Parameters<typeof aplicarAtajo>[0]) => (
    <button
      key={tipo}
      type="button"
      onClick={() => aplicarAtajo(tipo)}
      className="px-2.5 py-1 rounded-lg text-xs font-medium hover:opacity-80"
      style={{ backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}
    >
      {texto}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full sm:max-w-2xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-2xl" style={tarjeta}>
        {/* Encabezado */}
        <div className="flex items-start justify-between gap-3 p-5" style={{ borderBottom: '1px solid var(--color-border)' }}>
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
              <FileDown className="w-5 h-5" style={{ color: 'var(--color-accent)' }} />
              Reporte de ventas en PDF
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
              Elige qué ventas incluir. Los pedidos cancelados no suman a las ventas.
            </p>
          </div>
          <button type="button" onClick={onClose} className="hover:opacity-70" style={{ color: 'var(--color-text-muted)' }} aria-label="Cerrar">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {/* Modo de selección */}
          <div className="grid grid-cols-2 gap-2">
            {([
              { v: 'fechas', texto: 'Rango de fechas', icono: CalendarRange },
              { v: 'transacciones', texto: 'Elegir transacciones', icono: ListChecks },
            ] as { v: Modo; texto: string; icono: typeof CalendarRange }[]).map(({ v, texto, icono: Icono }) => (
              <button
                key={v}
                type="button"
                onClick={() => setModo(v)}
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-all"
                style={modo === v
                  ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
                  : { backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}
              >
                <Icono className="w-4 h-4 shrink-0" />
                <span className="truncate">{texto}</span>
              </button>
            ))}
          </div>

          {/* Fechas */}
          <div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={etiqueta} style={{ color: 'var(--color-text-muted)' }}>Desde</label>
                <input type="date" value={desde} max={hasta || undefined} onChange={e => setDesde(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl text-sm outline-none" style={campo} />
              </div>
              <div>
                <label className={etiqueta} style={{ color: 'var(--color-text-muted)' }}>Hasta</label>
                <input type="date" value={hasta} min={desde || undefined} onChange={e => setHasta(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl text-sm outline-none" style={campo} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mt-2.5">
              {botonAtajo('Hoy', 'hoy')}
              {botonAtajo('Últimos 7 días', '7dias')}
              {botonAtajo('Este mes', 'mes')}
              {botonAtajo('Mes anterior', 'mesAnterior')}
              {botonAtajo('Todo', 'todo')}
            </div>
            {rangoInvalido && (
              <p className="text-xs mt-2" style={{ color: 'var(--color-error)' }}>La fecha inicial no puede ser posterior a la final.</p>
            )}
          </div>

          {/* Filtros */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className={etiqueta} style={{ color: 'var(--color-text-muted)' }}>Método de pago</label>
              <select value={pago} onChange={e => setPago(e.target.value as FiltroPago)}
                className="w-full px-3 py-2.5 rounded-xl text-sm outline-none" style={campo}>
                <option value="todos">Todos</option>
                <option value="cash">Efectivo</option>
                <option value="transfer">Transferencia</option>
                <option value="card">Tarjeta</option>
              </select>
            </div>
            <div>
              <label className={etiqueta} style={{ color: 'var(--color-text-muted)' }}>Estado de los pedidos</label>
              <select value={estado} onChange={e => setEstado(e.target.value as FiltroEstado)}
                className="w-full px-3 py-2.5 rounded-xl text-sm outline-none" style={campo}>
                <option value="todas">Todas las ventas</option>
                <option value="entregadas">Solo entregadas</option>
              </select>
            </div>
          </div>

          {/* Lista de transacciones */}
          {modo === 'transacciones' && (
            <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--color-border)' }}>
              <div className="flex items-center justify-between px-3 py-2" style={{ backgroundColor: 'var(--color-card-inner)', borderBottom: '1px solid var(--color-border)' }}>
                <span className="text-xs font-medium" style={{ color: 'var(--color-text-muted)' }}>
                  {seleccion.length} de {candidatas.length} marcadas
                </span>
                <div className="flex gap-3">
                  <button type="button" onClick={() => setExcluidas(new Set())} className="text-xs font-medium hover:opacity-70" style={{ color: 'var(--color-accent)' }}>
                    Marcar todas
                  </button>
                  <button type="button" onClick={() => setExcluidas(new Set(candidatas.map(o => o.id)))} className="text-xs font-medium hover:opacity-70" style={{ color: 'var(--color-text-muted)' }}>
                    Quitar todas
                  </button>
                </div>
              </div>
              {candidatas.length === 0 ? (
                <p className="text-sm text-center py-6" style={{ color: 'var(--color-text-muted)' }}>No hay ventas con estos filtros</p>
              ) : (
                <ul className="max-h-60 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {candidatas.map(o => {
                    const marcada = !excluidas.has(o.id);
                    return (
                      <li key={o.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                        <label className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:opacity-90">
                          <input type="checkbox" checked={marcada} onChange={() => alternar(o.id)} className="w-4 h-4 shrink-0" style={{ accentColor: 'var(--color-accent)' }} />
                          <span className="text-sm font-bold w-12 shrink-0" style={{ color: 'var(--color-text)' }}>#{o.orderNumber}</span>
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm truncate" style={{ color: 'var(--color-text)' }}>{o.customerName}</span>
                            <span className="block text-xs" style={{ color: 'var(--color-text-muted)' }}>
                              {new Date(o.createdAt).toLocaleDateString('es-EC', { day: '2-digit', month: 'short' })}{' '}
                              {new Date(o.createdAt).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })}
                              {' · '}{ETIQUETA_PAGO[o.paymentMethod]}
                            </span>
                          </span>
                          <span className="text-sm font-semibold shrink-0" style={{ color: 'var(--color-accent)' }}>{dinero(o.total)}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--color-text)' }}>
            <input type="checkbox" checked={incluirDetalle} onChange={e => setIncluirDetalle(e.target.checked)} className="w-4 h-4" style={{ accentColor: 'var(--color-accent)' }} />
            Incluir el detalle de cada transacción al final
          </label>

          {error && (
            <p className="text-sm rounded-xl px-3 py-2" style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}>{error}</p>
          )}
        </div>

        {/* Pie con la vista previa y el botón */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-5" style={{ borderTop: '1px solid var(--color-border)' }}>
          <div className="flex-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>
            {seleccion.length === 0 ? (
              'No hay ventas para incluir'
            ) : (
              <>
                <span className="font-semibold" style={{ color: 'var(--color-text)' }}>{seleccion.length} pedidos</span>
                {' · '}
                <span className="font-semibold" style={{ color: 'var(--color-accent)' }}>{dinero(totalSeleccion)}</span>
              </>
            )}
            {modo === 'fechas' && canceladas.length > 0 && (
              <span className="block text-xs">{canceladas.length} cancelados no incluidos</span>
            )}
          </div>
          <button
            type="button"
            onClick={generar}
            disabled={seleccion.length === 0 || generando}
            className="px-5 py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
          >
            <FileDown className="w-4 h-4" />
            {generando ? 'Generando...' : 'Descargar PDF'}
          </button>
        </div>
      </div>
    </div>
  );
}