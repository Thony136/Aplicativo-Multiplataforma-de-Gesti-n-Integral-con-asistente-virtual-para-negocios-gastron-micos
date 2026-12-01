import { useState, useMemo, useEffect } from 'react';
import { DollarSign, Plus, Trash2, AlertCircle, CheckCircle, Receipt, Unlock, User as UserIcon } from 'lucide-react';
import { useOrders } from '../context/AppContext';
import { useCash, rolEtiqueta } from '../context/CashContext';
import { BotonReporteCierre } from './BotonReporteCierre';

const hora = (d: Date) => d.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });
const fechaCorta = (d: Date) => d.toLocaleDateString('es-EC', { day: '2-digit', month: 'short' });

export function CashClosing() {
  const { orders } = useOrders();
  const {
    gastosHoy, refreshGastosHoy, addGasto, deleteGasto,
    cierres, refreshCierres,
    cajaActual, cajaCargada, refreshCajaActual, abrirCaja, cerrarCaja,
  } = useCash();

  useEffect(() => {
    refreshCajaActual();
    refreshGastosHoy();
    refreshCierres();
  }, [refreshCajaActual, refreshGastosHoy, refreshCierres]);

  const [montoInicial, setMontoInicial] = useState('');
  const [efectivoContado, setEfectivoContado] = useState('');
  const [nuevoGastoDesc, setNuevoGastoDesc] = useState('');
  const [nuevoGastoMonto, setNuevoGastoMonto] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  // Ventas de la jornada: pedidos creados desde la apertura de caja, sin los cancelados
  const ventasJornada = useMemo(() => {
    if (!cajaActual) return [];
    return orders
      .filter(o => !o.cancelled && o.createdAt.getTime() >= cajaActual.openedAt.getTime())
      .sort((a, b) => b.orderNumber - a.orderNumber);
  }, [orders, cajaActual]);

  const ventasEfectivo = useMemo(
    () => ventasJornada.filter(o => o.paymentMethod === 'cash').reduce((s, o) => s + o.total, 0),
    [ventasJornada]
  );
  const ventasTransferencia = useMemo(
    () => ventasJornada.filter(o => o.paymentMethod === 'transfer').reduce((s, o) => s + o.total, 0),
    [ventasJornada]
  );
  const ventasTarjeta = useMemo(
    () => ventasJornada.filter(o => o.paymentMethod === 'card').reduce((s, o) => s + o.total, 0),
    [ventasJornada]
  );
  const ventaTotal = ventasEfectivo + ventasTransferencia + ventasTarjeta;

  // Propinas de la jornada por forma de pago (ya incluidas en las ventas de cada método)
  const propinas = useMemo(() => {
    const de = (m: string) => ventasJornada.filter(o => o.paymentMethod === m).reduce((s, o) => s + (o.tip || 0), 0);
    const efectivo = de('cash'), transferencia = de('transfer'), tarjeta = de('card');
    // A quién pertenece cada propina: al colaborador que tomó el pedido
    const mapa = new Map<string, { nombre: string; rol: string; pedidos: number; total: number }>();
    ventasJornada.filter(o => (o.tip || 0) > 0).forEach(o => {
      const clave = o.createdBy?.id ?? (o.origin === 'whatsapp' ? 'whatsapp' : 'sin-usuario');
      const nombre = o.createdBy?.name ?? (o.origin === 'whatsapp' ? 'WhatsApp' : 'Usuario eliminado');
      const prev = mapa.get(clave) ?? { nombre, rol: o.createdBy?.role ?? '', pedidos: 0, total: 0 };
      mapa.set(clave, { ...prev, pedidos: prev.pedidos + 1, total: prev.total + (o.tip || 0) });
    });
    const porPersona = [...mapa.values()].sort((a, b) => b.total - a.total);
    return { efectivo, transferencia, tarjeta, total: efectivo + transferencia + tarjeta, porPersona };
  }, [ventasJornada]);

  const totalGastos = useMemo(() => gastosHoy.reduce((s, g) => s + g.monto, 0), [gastosHoy]);

  const inicial = cajaActual?.montoInicial ?? 0;
  const efectivoEsperado = useMemo(
    () => Math.round((inicial + ventasEfectivo - totalGastos) * 100) / 100,
    [inicial, ventasEfectivo, totalGastos]
  );

  const contado = parseFloat(efectivoContado);
  const diferencia = useMemo(() => {
    if (isNaN(contado)) return null;
    return Math.round((contado - efectivoEsperado) * 100) / 100;
  }, [contado, efectivoEsperado]);

  const handleAddGasto = async (e: React.FormEvent) => {
    e.preventDefault();
    const monto = parseFloat(nuevoGastoMonto);
    if (!nuevoGastoDesc.trim()) { setError('Describe el gasto'); return; }
    if (isNaN(monto) || monto <= 0) { setError('Ingresa un monto válido'); return; }
    setError('');
    const ok = await addGasto(nuevoGastoDesc.trim(), monto);
    if (ok) { setNuevoGastoDesc(''); setNuevoGastoMonto(''); }
    else setError('No se pudo registrar el gasto');
  };

  const handleAbrirCaja = async () => {
    setError('');
    const monto = parseFloat(montoInicial);
    if (montoInicial === '' || isNaN(monto) || monto < 0) { setError('Ingresa el monto inicial de caja'); return; }
    setLoading(true);
    const fallo = await abrirCaja(monto);
    setLoading(false);
    if (fallo) setError(fallo);
    else setMontoInicial('');
  };

  const handleCerrarCaja = async () => {
    setError('');
    if (efectivoContado === '' || isNaN(contado) || contado < 0) { setError('Ingresa el efectivo contado'); return; }
    setLoading(true);
    const fallo = await cerrarCaja({
      efectivoContado: contado,
      totalGastos: Math.round(totalGastos * 100) / 100,
    });
    setLoading(false);
    if (fallo) { setError(fallo); return; }
    setSuccess(true);
    setEfectivoContado('');
  };

  const inputStyle = { backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' };
  const onFocus = (e: React.FocusEvent<HTMLInputElement>) => (e.target.style.borderColor = 'var(--color-accent)');
  const onBlur = (e: React.FocusEvent<HTMLInputElement>) => (e.target.style.borderColor = 'var(--color-border)');
  const noSpinners = '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';
  const card = { backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' };

  const errorBox = error && (
    <div className="flex items-center gap-2 text-sm px-3 py-2.5 rounded-xl" style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}>
      <AlertCircle className="w-4 h-4 shrink-0" />{error}
    </div>
  );

  // Ultimo cierre registrado (el que se acaba de hacer, si success es true)
  const ultimoCierre = cierres.find(c => c.estado === 'cerrada');
  if (success) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <div className="w-20 h-20 rounded-full flex items-center justify-center shadow-2xl" style={{ backgroundColor: 'var(--color-success)' }}>
          <CheckCircle className="w-10 h-10 text-white" />
        </div>
        <h2 className="text-2xl font-bold" style={{ color: 'var(--color-text)' }}>Caja Cerrada</h2>
        <p style={{ color: 'var(--color-text-muted)' }}>El cierre quedó registrado en el historial.</p>
          {ultimoCierre && <BotonReporteCierre cierre={ultimoCierre} gastos={gastosHoy} />}
        <button
          onClick={() => setSuccess(false)}
          className="mt-2 px-5 py-2.5 rounded-xl font-semibold text-sm"
          style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
        >
          Continuar
        </button>
      </div>
    );
  }

  const historial = cierres.filter(c => c.estado === 'cerrada').slice(0, 10);

  return (
    <div className="space-y-6 max-w-4xl mx-auto overflow-x-hidden">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
          <DollarSign className="w-6 h-6" style={{ color: 'var(--color-accent)' }} />
          Cierre de Caja
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
          {new Date().toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </p>
      </div>

      {!cajaCargada ? null : !cajaActual ? (
        /* ---------- Caja cerrada: apertura ---------- */
        <div className="rounded-2xl p-5 space-y-4" style={card}>
          <h3 className="font-semibold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
            <Unlock className="w-4 h-4" style={{ color: 'var(--color-accent)' }} />
            Abrir caja
          </h3>
          <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
            No hay una caja abierta. Registra el dinero con el que empieza la jornada. Quedará guardado quién la abrió y a qué hora.
          </p>
          <div>
            <label className="block text-xs mb-1.5 font-medium" style={{ color: 'var(--color-text-muted)' }}>Monto inicial de caja</label>
            <input
              type="number"
              value={montoInicial}
              onChange={e => setMontoInicial(e.target.value)}
              placeholder="0.00"
              min="0"
              step="0.01"
              className={`w-full px-3 py-2.5 rounded-xl text-sm outline-none ${noSpinners}`}
              style={inputStyle}
              onFocus={onFocus}
              onBlur={onBlur}
            />
          </div>
          {errorBox}
          <button
            onClick={handleAbrirCaja}
            disabled={loading}
            className="w-full py-3 rounded-xl font-semibold text-sm transition-all hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
          >
            {loading ? 'Abriendo...' : 'Abrir Caja'}
          </button>
        </div>
      ) : (
        <>
          {/* ---------- Caja abierta ---------- */}
          <div className="rounded-2xl p-4 flex items-center gap-3" style={{ ...card, borderColor: 'var(--color-success)' }}>
            <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: 'color-mix(in srgb, var(--color-success) 15%, transparent)' }}>
              <UserIcon className="w-5 h-5" style={{ color: 'var(--color-success)' }} />
            </div>
            <div className="text-sm">
              <p className="font-semibold" style={{ color: 'var(--color-success)' }}>Caja abierta</p>
              <p style={{ color: 'var(--color-text-muted)' }}>
                Abierta por <span style={{ color: 'var(--color-text)' }}>{cajaActual.openedBy?.name ?? '—'}</span>
                {cajaActual.openedBy ? ` (${rolEtiqueta(cajaActual.openedBy.role)})` : ''} · {fechaCorta(cajaActual.openedAt)} {hora(cajaActual.openedAt)} · Monto inicial ${cajaActual.montoInicial.toFixed(2)}
              </p>
            </div>
          </div>

          {/* Resumen de ventas de la jornada */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl p-4" style={card}>
              <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Ventas Efectivo</p>
              <p className="text-xl font-bold mt-1" style={{ color: 'var(--color-success)' }}>${ventasEfectivo.toFixed(2)}</p>
            </div>
            <div className="rounded-2xl p-4" style={card}>
              <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Ventas Transferencia</p>
              <p className="text-xl font-bold mt-1" style={{ color: 'var(--color-info)' }}>${ventasTransferencia.toFixed(2)}</p>
            </div>
            <div className="rounded-2xl p-4" style={card}>
              <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Ventas Tarjeta</p>
              <p className="text-xl font-bold mt-1" style={{ color: 'var(--color-warning)' }}>${ventasTarjeta.toFixed(2)}</p>
            </div>
            <div className="rounded-2xl p-4" style={card}>
              <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Venta Total de la Jornada</p>
              <p className="text-xl font-bold mt-1" style={{ color: 'var(--color-accent)' }}>${ventaTotal.toFixed(2)}</p>
            </div>
          </div>

          {/* Propinas: son del personal; ya están dentro de las ventas de cada forma de pago */}
          <div className="rounded-2xl p-4" style={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Propinas de la jornada</p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>Incluidas en las ventas de arriba · son del personal</p>
              </div>
              <p className="text-xl font-bold" style={{ color: '#a78bfa' }}>${propinas.total.toFixed(2)}</p>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3 text-sm">
              {[['Efectivo', propinas.efectivo, 'var(--color-success)'], ['Transferencia', propinas.transferencia, 'var(--color-info)'], ['Tarjeta', propinas.tarjeta, 'var(--color-warning)']].map(([n, v, c]) => (
                <div key={n as string} className="rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--color-card-inner)' }}>
                  <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{n as string}</p>
                  <p className="font-semibold" style={{ color: c as string }}>${(v as number).toFixed(2)}</p>
                </div>
              ))}
            </div>
            {propinas.porPersona.length > 0 && (
              <div className="mt-3 pt-3 space-y-1.5" style={{ borderTop: '1px solid var(--color-border)' }}>
                <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>Por persona</p>
                {propinas.porPersona.map(p => (
                  <div key={p.nombre} className="flex items-center justify-between text-sm">
                    <span style={{ color: 'var(--color-text)' }}>
                      {p.nombre}
                      {p.rol && <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}> · {rolEtiqueta(p.rol)}</span>}
                      <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}> · {p.pedidos} pedido{p.pedidos !== 1 ? 's' : ''}</span>
                    </span>
                    <span className="font-semibold" style={{ color: '#a78bfa' }}>${p.total.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Ventas de la jornada: quién vendió */}
          <div className="rounded-2xl overflow-hidden" style={card}>
            <div className="p-5" style={{ borderBottom: '1px solid var(--color-border)' }}>
              <h3 className="font-semibold" style={{ color: 'var(--color-text)' }}>
                Ventas de la jornada <span className="text-xs font-normal" style={{ color: 'var(--color-text-muted)' }}>({ventasJornada.length})</span>
              </h3>
            </div>
            {ventasJornada.length === 0 ? (
              <p className="text-sm text-center py-4" style={{ color: 'var(--color-text-muted)' }}>Aún no hay ventas desde la apertura</p>
            ) : (
              <div className="overflow-auto max-h-64 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <table className="w-full min-w-[420px]">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                      {['Venta', 'Hora', 'Vendió', 'Pago', 'Total'].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ventasJornada.map(o => (
                      <tr key={o.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                        <td className="px-4 py-2.5 text-sm font-medium" style={{ color: 'var(--color-text)' }}>#{o.orderNumber}</td>
                        <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--color-text-muted)' }}>{hora(o.createdAt)}</td>
                        <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--color-text)' }}>
                          {o.origin === 'whatsapp' ? (
                            <span className="font-medium" style={{ color: 'var(--color-success)' }}>WhatsApp</span>
                          ) : (
                            <>
                              {o.createdBy?.name ?? '—'}
                              {o.createdBy && <span className="block text-xs" style={{ color: 'var(--color-text-muted)' }}>{rolEtiqueta(o.createdBy.role)}</span>}
                            </>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--color-text-muted)' }}>{o.paymentMethod === 'cash' ? 'Efectivo' : o.paymentMethod === 'card' ? 'Tarjeta' : 'Transferencia'}</td>
                        <td className="px-4 py-2.5 text-sm font-semibold" style={{ color: 'var(--color-text)' }}>${o.total.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Gastos del día */}
          <div className="rounded-2xl p-5" style={card}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
                <Receipt className="w-4 h-4" style={{ color: 'var(--color-warning)' }} />
                Gastos del Día
              </h3>
              <span className="text-sm font-bold" style={{ color: 'var(--color-error)' }}>-${totalGastos.toFixed(2)}</span>
            </div>

            <form onSubmit={handleAddGasto} className="flex flex-col sm:flex-row gap-2 mb-4">
              <input
                type="text"
                value={nuevoGastoDesc}
                onChange={e => setNuevoGastoDesc(e.target.value)}
                placeholder="Ej: Compra de huevos"
                className="flex-1 px-3 py-2 rounded-xl text-sm outline-none"
                style={inputStyle}
                onFocus={onFocus}
                onBlur={onBlur}
              />
              <input
                type="number"
                value={nuevoGastoMonto}
                onChange={e => setNuevoGastoMonto(e.target.value)}
                placeholder="Monto"
                min="0"
                step="0.01"
                className={`w-full sm:w-28 px-3 py-2 rounded-xl text-sm outline-none ${noSpinners}`}
                style={inputStyle}
                onFocus={onFocus}
                onBlur={onBlur}
              />
              <button
                type="submit"
                className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl font-semibold text-sm transition-all hover:opacity-90"
                style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
              >
                <Plus className="w-4 h-4" /> Agregar
              </button>
            </form>

            {gastosHoy.length === 0 ? (
              <p className="text-sm text-center py-3" style={{ color: 'var(--color-text-muted)' }}>Sin gastos registrados hoy</p>
            ) : (
              <div className="space-y-2">
                {gastosHoy.map(g => (
                  <div key={g.id} className="flex items-center justify-between text-sm py-2" style={{ borderBottom: '1px solid var(--color-border)' }}>
                    <div>
                      <p style={{ color: 'var(--color-text)' }}>{g.descripcion}</p>
                      <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{hora(new Date(g.createdAt))}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold" style={{ color: 'var(--color-error)' }}>-${g.monto.toFixed(2)}</span>
                      <button onClick={() => deleteGasto(g.id)} className="hover:opacity-70" style={{ color: 'var(--color-error)' }}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Conteo de caja */}
          <div className="rounded-2xl p-5 space-y-4" style={card}>
            <h3 className="font-semibold" style={{ color: 'var(--color-text)' }}>Conteo de Caja</h3>

            <div>
              <label className="block text-xs mb-1.5 font-medium" style={{ color: 'var(--color-text-muted)' }}>Efectivo contado físicamente</label>
              <input
                type="number"
                value={efectivoContado}
                onChange={e => setEfectivoContado(e.target.value)}
                placeholder="0.00"
                min="0"
                step="0.01"
                className={`w-full px-3 py-2.5 rounded-xl text-sm outline-none ${noSpinners}`}
                style={inputStyle}
                onFocus={onFocus}
                onBlur={onBlur}
              />
            </div>

            <div className="rounded-xl p-4 space-y-2 text-sm" style={{ backgroundColor: 'var(--color-card-inner)' }}>
              <div className="flex justify-between"><span style={{ color: 'var(--color-text-muted)' }}>Monto inicial</span><span style={{ color: 'var(--color-text)' }}>${inicial.toFixed(2)}</span></div>
              <div className="flex justify-between"><span style={{ color: 'var(--color-text-muted)' }}>+ Ventas en efectivo</span><span style={{ color: 'var(--color-success)' }}>${ventasEfectivo.toFixed(2)}</span></div>
              {propinas.efectivo > 0 && (
                <div className="flex justify-between text-xs pl-3"><span style={{ color: 'var(--color-text-muted)' }}>incluye propinas en efectivo</span><span style={{ color: '#a78bfa' }}>${propinas.efectivo.toFixed(2)}</span></div>
              )}
              <div className="flex justify-between"><span style={{ color: 'var(--color-text-muted)' }}>− Gastos del día</span><span style={{ color: 'var(--color-error)' }}>${totalGastos.toFixed(2)}</span></div>
              <div className="flex justify-between pt-2 font-semibold" style={{ borderTop: '1px solid var(--color-border)' }}>
                <span style={{ color: 'var(--color-text)' }}>= Efectivo esperado en caja</span>
                <span style={{ color: 'var(--color-accent)' }}>${efectivoEsperado.toFixed(2)}</span>
              </div>
            </div>

            {diferencia !== null && (
              <div
                className="flex items-center justify-between px-4 py-3 rounded-xl"
                style={{
                  backgroundColor: diferencia === 0
                    ? 'color-mix(in srgb, var(--color-success) 12%, transparent)'
                    : 'color-mix(in srgb, var(--color-error) 12%, transparent)',
                  border: `1px solid ${diferencia === 0 ? 'var(--color-success)' : 'var(--color-error)'}`,
                }}
              >
                <span className="font-medium" style={{ color: diferencia === 0 ? 'var(--color-success)' : 'var(--color-error)' }}>
                  {diferencia === 0 ? 'Caja cuadrada' : diferencia > 0 ? 'Sobrante' : 'Faltante'}
                </span>
                <span className="font-bold text-lg" style={{ color: diferencia === 0 ? 'var(--color-success)' : 'var(--color-error)' }}>
                  {diferencia > 0 ? '+' : ''}${diferencia.toFixed(2)}
                </span>
              </div>
            )}

            {errorBox}

            <button
              onClick={handleCerrarCaja}
              disabled={loading}
              className="w-full py-3 rounded-xl font-semibold text-sm transition-all hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
            >
              {loading ? 'Registrando...' : 'Confirmar Cierre de Caja'}
            </button>
          </div>
        </>
      )}

      {/* Historial de cierres */}
      {historial.length > 0 && (
        <div className="rounded-2xl overflow-hidden" style={card}>
          <div className="p-5" style={{ borderBottom: '1px solid var(--color-border)' }}>
            <h3 className="font-semibold" style={{ color: 'var(--color-text)' }}>Historial de Cierres</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px]">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                  {['Fecha', 'Abrió', 'Cerró', 'Efectivo', 'Transferencia', 'Tarjeta', 'Propinas', 'Gastos', 'Esperado', 'Contado', 'Diferencia', 'PDF'].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {historial.map(c => (
                  <tr key={c.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                    <td className="px-4 py-3 text-sm" style={{ color: 'var(--color-text)' }}>{fechaCorta(c.openedAt)}</td>
                    <td className="px-4 py-3 text-sm" style={{ color: 'var(--color-text-muted)' }}>{c.openedBy?.name ?? '—'}</td>
                    <td className="px-4 py-3 text-sm" style={{ color: 'var(--color-text-muted)' }}>{c.closedBy?.name ?? '—'}</td>
                    <td className="px-4 py-3 text-sm" style={{ color: 'var(--color-success)' }}>${c.ventasEfectivo.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm" style={{ color: 'var(--color-info)' }}>${c.ventasTransferencia.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm" style={{ color: 'var(--color-warning)' }}>${c.ventasTarjeta.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm" style={{ color: '#a78bfa' }}>${c.propinas.total.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm" style={{ color: 'var(--color-error)' }}>${c.totalGastos.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm" style={{ color: 'var(--color-text-muted)' }}>${c.efectivoEsperado.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm" style={{ color: 'var(--color-text)' }}>${c.efectivoContado.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm font-semibold" style={{ color: c.diferencia === 0 ? 'var(--color-success)' : 'var(--color-error)' }}>
                        {c.diferencia > 0 ? '+' : ''}${c.diferencia.toFixed(2)}
                    </td>
                    <td className="px-4 py-3"><BotonReporteCierre cierre={c} compacto /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}