import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DollarSign, TrendingUp, TrendingDown, MinusCircle, ChevronDown, ChevronRight, Banknote, Smartphone, CreditCard } from 'lucide-react';
import { useCash, rolEtiqueta, Cierre } from '../context/CashContext';
import { BotonReporteCierre } from './BotonReporteCierre';

const fecha = (d: Date) => d.toLocaleDateString('es-EC', { day: '2-digit', month: 'short', year: 'numeric' });
const hora = (d: Date) => d.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });

const card = { backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' };

function Persona({ nombre, rol, fechaHora }: { nombre?: string; rol?: string; fechaHora?: Date | null }) {
  if (!nombre) return <span style={{ color: 'var(--color-text-muted)' }}>—</span>;
  return (
    <div className="whitespace-nowrap">
      <p className="text-sm" style={{ color: 'var(--color-text)' }}>{nombre}</p>
      <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
        {rol ? rolEtiqueta(rol) : ''}{fechaHora ? ` · ${fecha(fechaHora)} ${hora(fechaHora)}` : ''}
      </p>
    </div>
  );
}

// Filas de ventas visibles antes de desplazarse dentro del cuadro
const VENTAS_VISIBLES = 4;

function DetalleVentas({ cierre }: { cierre: Cierre }) {
  const contenedor = useRef<HTMLDivElement>(null);
  const [alto, setAlto] = useState<number | undefined>(undefined);

  // Las filas tienen alturas distintas (varios productos), así que se mide hasta el final de la 4.ª fila
  useLayoutEffect(() => {
    const div = contenedor.current;
    if (!div) return;
    const medir = () => {
      const filas = div.querySelectorAll('tbody tr');
      if (filas.length <= VENTAS_VISIBLES) { setAlto(undefined); return; }
      const ultima = filas[VENTAS_VISIBLES - 1] as HTMLElement;
      const caja = div.getBoundingClientRect();
      setAlto(Math.ceil(ultima.getBoundingClientRect().bottom - caja.top + div.scrollTop));
    };
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(div.querySelector('table') as Element);
    return () => obs.disconnect();
  }, [cierre.ventas]);

  if (cierre.estado === 'abierta') {
    return (
      <p className="text-sm py-3" style={{ color: 'var(--color-text-muted)' }}>
        La caja sigue abierta. El detalle de ventas se guarda al momento del cierre.
      </p>
    );
  }
  if (cierre.ventas.length === 0) {
    return <p className="text-sm py-3" style={{ color: 'var(--color-text-muted)' }}>No hubo ventas en esta jornada.</p>;
  }
  return (
    <div ref={contenedor} className="overflow-auto" style={{ maxHeight: alto }}>
      <table className="w-full min-w-[640px]">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
            {['Venta', 'Hora', 'Vendió', 'Qué vendió', 'Pago', 'Total'].map(h => (
              <th key={h} className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide sticky top-0 z-10" style={{ color: 'var(--color-text-muted)', backgroundColor: 'var(--color-card-inner)' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cierre.ventas.map(v => (
            <tr key={v.orderNumber} style={{ borderBottom: '1px solid var(--color-border)' }}>
              <td className="px-3 py-2 text-sm font-medium align-top" style={{ color: 'var(--color-text)' }}>
                #{v.orderNumber}
                {v.table && <span className="block text-xs font-normal" style={{ color: 'var(--color-text-muted)' }}>Mesa {v.table}</span>}
              </td>
              <td className="px-3 py-2 text-sm align-top" style={{ color: 'var(--color-text-muted)' }}>{hora(v.createdAt)}</td>
              <td className="px-3 py-2 align-top">
                <Persona nombre={v.sellerName} rol={v.sellerRole} />
              </td>
              <td className="px-3 py-2 text-sm align-top" style={{ color: 'var(--color-text)' }}>
                {v.items.map((it, i) => (
                  <p key={i}>
                    {it.quantity}× {it.name}
                    {it.customization && <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}> ({it.customization})</span>}
                  </p>
                ))}
              </td>
              <td className="px-3 py-2 text-sm align-top" style={{ color: 'var(--color-text-muted)' }}>
                {v.paymentMethod === 'cash' ? 'Efectivo' : v.paymentMethod === 'card' ? 'Tarjeta' : 'Transferencia'}
              </td>
              <td className="px-3 py-2 text-sm font-semibold align-top" style={{ color: 'var(--color-text)' }}>${v.total.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdminCashHistory() {
  const { cierres, refreshCierres } = useCash();
  const [abierto, setAbierto] = useState<string | null>(null);

  useEffect(() => {
    refreshCierres();
  }, [refreshCierres]);

  const cerrados = useMemo(() => cierres.filter(c => c.estado === 'cerrada'), [cierres]);

  const totalEfectivo = useMemo(() => cerrados.reduce((s, c) => s + c.ventasEfectivo, 0), [cerrados]);
  const totalTransferencia = useMemo(() => cerrados.reduce((s, c) => s + c.ventasTransferencia, 0), [cerrados]);
  const totalTarjeta = useMemo(() => cerrados.reduce((s, c) => s + c.ventasTarjeta, 0), [cerrados]);
  const totalHistorico = totalEfectivo + totalTransferencia + totalTarjeta;
  const diferenciasNegativas = useMemo(() => cerrados.filter(c => c.diferencia < 0).length, [cerrados]);
  const cajaAbierta = cierres.find(c => c.estado === 'abierta');

  return (
    <div className="space-y-6 max-w-6xl mx-auto overflow-x-hidden">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
          <DollarSign className="w-6 h-6" style={{ color: 'var(--color-accent)' }} />
          Cierres de Caja
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
          {cerrados.length} cierres registrados
          {cajaAbierta && (
            <span style={{ color: 'var(--color-success)' }}>
              {' '}· Caja abierta por {cajaAbierta.openedBy?.name ?? '—'} desde {hora(cajaAbierta.openedAt)}
            </span>
          )}
        </p>
      </div>

      {/* Resumen */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl p-4 flex items-center gap-3" style={card}>
          <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'color-mix(in srgb, var(--color-accent) 15%, transparent)' }}>
            <TrendingUp className="w-5 h-5" style={{ color: 'var(--color-accent)' }} />
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Total Vendido</p>
            <p className="font-bold" style={{ color: 'var(--color-text)' }}>${totalHistorico.toFixed(2)}</p>
          </div>
        </div>
        <div className="rounded-2xl p-4 flex items-center gap-3" style={card}>
          <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'color-mix(in srgb, var(--color-success) 15%, transparent)' }}>
            <Banknote className="w-5 h-5" style={{ color: 'var(--color-success)' }} />
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Ventas en Efectivo</p>
            <p className="font-bold" style={{ color: 'var(--color-text)' }}>${totalEfectivo.toFixed(2)}</p>
          </div>
        </div>
        <div className="rounded-2xl p-4 flex items-center gap-3" style={card}>
          <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'color-mix(in srgb, var(--color-info) 15%, transparent)' }}>
            <Smartphone className="w-5 h-5" style={{ color: 'var(--color-info)' }} />
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Ventas Transferencias</p>
            <p className="font-bold" style={{ color: 'var(--color-text)' }}>${totalTransferencia.toFixed(2)}</p>
          </div>
        </div>
        <div className="rounded-2xl p-4 flex items-center gap-3" style={card}>
          <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'color-mix(in srgb, var(--color-warning) 15%, transparent)' }}>
            <CreditCard className="w-5 h-5" style={{ color: 'var(--color-warning)' }} />
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Ventas con Tarjeta</p>
            <p className="font-bold" style={{ color: 'var(--color-text)' }}>${totalTarjeta.toFixed(2)}</p>
          </div>
        </div>
        <div className="rounded-2xl p-4 flex items-center gap-3" style={card}>
          <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)' }}>
            <TrendingDown className="w-5 h-5" style={{ color: 'var(--color-error)' }} />
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Cierres con Faltante</p>
            <p className="font-bold" style={{ color: 'var(--color-text)' }}>{diferenciasNegativas}</p>
          </div>
        </div>
        <div className="rounded-2xl p-4 flex items-center gap-3" style={card}>
          <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'color-mix(in srgb, var(--color-info) 15%, transparent)' }}>
            <MinusCircle className="w-5 h-5" style={{ color: 'var(--color-info)' }} />
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Total de Cierres</p>
            <p className="font-bold" style={{ color: 'var(--color-text)' }}>{cerrados.length}</p>
          </div>
        </div>
      </div>

      {/* Tabla de cierres */}
      {cierres.length === 0 ? (
        <div className="text-center py-20 rounded-2xl" style={card}>
          <DollarSign className="w-12 h-12 mx-auto mb-3" style={{ color: 'var(--color-border)' }} />
          <p className="font-medium" style={{ color: 'var(--color-text-muted)' }}>Aún no se ha registrado ningún cierre de caja</p>
        </div>
      ) : (
        <div className="rounded-2xl overflow-hidden" style={card}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1060px]">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                  {['', 'Abrió', 'Cerró', 'Inicial', 'Efectivo', 'Transferencia', 'Tarjeta', 'Propinas', 'Gastos', 'Esperado', 'Contado', 'Diferencia', 'PDF'].map((h, i) => (                    <th key={i} className="px-3 py-3 text-left text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cierres.map(c => {
                  const expandido = abierto === c.id;
                  const esAbierta = c.estado === 'abierta';
                  return (
                    <Fragment key={c.id}>
                      <tr
                        className="cursor-pointer transition-colors"
                        style={{ borderBottom: expandido ? 'none' : '1px solid var(--color-border)' }}
                        onClick={() => setAbierto(expandido ? null : c.id)}
                      >
                        <td className="px-3 py-3" style={{ color: 'var(--color-text-muted)' }} title="Ver ventas">
                          {expandido ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </td>
                        <td className="px-3 py-3"><Persona nombre={c.openedBy?.name} rol={c.openedBy?.role} fechaHora={c.openedAt} /></td>
                        <td className="px-3 py-3">
                          {esAbierta ? (
                            <span className="px-2 py-0.5 rounded text-xs font-medium" style={{ backgroundColor: 'color-mix(in srgb, var(--color-success) 15%, transparent)', color: 'var(--color-success)' }}>
                              Caja abierta
                            </span>
                          ) : (
                            <Persona nombre={c.closedBy?.name} rol={c.closedBy?.role} fechaHora={c.closedAt} />
                          )}
                        </td>
                        <td className="px-3 py-3 text-sm" style={{ color: 'var(--color-text-muted)' }}>${c.montoInicial.toFixed(2)}</td>
                        {esAbierta ? (
                          <td colSpan={8} className="px-3 py-3 text-sm" style={{ color: 'var(--color-text-muted)' }}>En curso</td>
                        ) : (
                          <>
                            <td className="px-3 py-3 text-sm" style={{ color: 'var(--color-success)' }}>${c.ventasEfectivo.toFixed(2)}</td>
                            <td className="px-3 py-3 text-sm" style={{ color: 'var(--color-info)' }}>${c.ventasTransferencia.toFixed(2)}</td>
                            <td className="px-3 py-3 text-sm" style={{ color: 'var(--color-warning)' }}>${c.ventasTarjeta.toFixed(2)}</td>
                            <td className="px-3 py-3 text-sm" style={{ color: '#a78bfa' }} title={[
                              `Efectivo $${c.propinas.efectivo.toFixed(2)} · Transferencia $${c.propinas.transferencia.toFixed(2)} · Tarjeta $${c.propinas.tarjeta.toFixed(2)}`,
                              ...c.propinas.porPersona.map(p => `${p.nombre}: $${p.total.toFixed(2)}`),
                            ].join('\n')}>${c.propinas.total.toFixed(2)}</td>
                            <td className="px-3 py-3 text-sm" style={{ color: 'var(--color-error)' }}>${c.totalGastos.toFixed(2)}</td>
                            <td className="px-3 py-3 text-sm font-medium" style={{ color: 'var(--color-text)' }}>${c.efectivoEsperado.toFixed(2)}</td>
                            <td className="px-3 py-3 text-sm font-medium" style={{ color: 'var(--color-text)' }}>${c.efectivoContado.toFixed(2)}</td>
                            <td className="px-3 py-3 text-sm font-bold" style={{ color: c.diferencia === 0 ? 'var(--color-success)' : 'var(--color-error)' }}>
                              {c.diferencia > 0 ? '+' : ''}${c.diferencia.toFixed(2)}
                            </td>
                          </>
                        )}
                        <td className="px-3 py-3"><BotonReporteCierre cierre={c} compacto /></td>
                      </tr>
                      {expandido && (
                        <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                          <td colSpan={13} className="px-4 pb-4"style={{ backgroundColor: 'var(--color-card-inner)' }}>
                            <p className="text-xs uppercase tracking-wide pt-3 pb-1" style={{ color: 'var(--color-text-muted)' }}>
                              Ventas de la jornada ({c.ventas.length})
                            </p>
                            <DetalleVentas cierre={c} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}