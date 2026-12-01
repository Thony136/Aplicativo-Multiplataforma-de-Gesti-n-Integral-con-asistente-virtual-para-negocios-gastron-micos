import { useState } from 'react';
import { useOrders } from '../context/AppContext';
import { PagoTarjetaPaypal, ResultadoPagoTarjeta } from './PagoTarjetaPaypal';

// Pantalla TEMPORAL para probar el pago con tarjeta de PayPal (modo de pruebas).
// Todavía no guarda nada en la base de datos ni marca el pedido como cobrado.
export function PruebaPaypal() {
  const { orders } = useOrders();
  const [pedidoId, setPedidoId] = useState('');
  const [resultado, setResultado] = useState<ResultadoPagoTarjeta | null>(null);

  const pendientes = orders.filter((o) => !o.paid && !o.cancelled);
  const pedido = pendientes.find((o) => o.id === pedidoId);

  return (
    <div className="max-w-md mx-auto space-y-4">
      <h1 className="text-xl font-bold" style={{ color: 'var(--color-text)' }}>Prueba de pago con tarjeta</h1>
      <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
        Modo de pruebas de PayPal: no se cobra dinero real. Elige un pedido activo.
      </p>

      <select
        value={pedidoId}
        onChange={(e) => { setPedidoId(e.target.value); setResultado(null); }}
        className="w-full px-3 py-2 rounded-xl text-sm"
        style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
      >
        <option value="">Selecciona un pedido…</option>
        {pendientes.map((o) => (
          <option key={o.id} value={o.id}>
            #{o.orderNumber} · {o.customerName} · ${o.total.toFixed(2)}
          </option>
        ))}
      </select>

      {pedido && !resultado && (
        <div className="rounded-2xl p-4" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
          <PagoTarjetaPaypal key={pedido.id} pedidoIds={[pedido.id]} onExito={setResultado} />
        </div>
      )}

      {resultado && (
        <div className="rounded-2xl p-4 text-sm space-y-1" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}>
          <p className="font-semibold">Pago de prueba aprobado</p>
          <p>Transacción: {resultado.idTransaccion}</p>
          <p>Monto: {resultado.monto !== null ? `$${resultado.monto.toFixed(2)}` : '—'} {resultado.moneda}</p>
        </div>
      )}
    </div>
  );
}