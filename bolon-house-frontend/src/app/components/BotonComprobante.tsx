import { useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import { api } from '../services/api';
import { ComprobanteModal, FacturaData, imprimirComprobante } from './ComprobanteModal';

// Botón "Imprimir" de una orden ya pagada: manda el comprobante directo a la impresora para
// entregarlo en físico. Si la orden pagada aún no tiene comprobante, lo genera primero
// (a nombre del cliente de la orden, como consumidor final).
export function BotonImprimirComprobante({
  pedidoId, invoice, nombreCliente, onGenerado,
}: {
  pedidoId: string;
  invoice?: { id: string; number: string };
  nombreCliente: string;
  onGenerado?: () => void;
}) {
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  const imprimirAhora = async () => {
    if (cargando) return;
    setError('');
    setCargando(true);
    try {
      let factura: FacturaData;
      if (invoice) {
        factura = (await api.obtenerFactura(invoice.id)) as FacturaData;
      } else {
        factura = (await api.generarFactura(pedidoId, { nombreCliente })) as FacturaData;
        onGenerado?.(); // la orden ya tiene comprobante: se recarga para mostrar su número
      }
      imprimirComprobante(factura);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo imprimir');
    } finally {
      setCargando(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        onClick={imprimirAhora}
        disabled={cargando}
        className="flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold transition-all hover:opacity-90 disabled:opacity-50"
        style={{ backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
        title={invoice ? `Imprimir comprobante ${invoice.number}` : 'Generar e imprimir el comprobante'}
      >
        <Printer className="w-3.5 h-3.5" /> {cargando ? 'Preparando...' : 'Imprimir'}
      </button>
      {error && <span className="text-[10px] mt-0.5" style={{ color: 'var(--color-error)' }}>{error}</span>}
    </span>
  );
}

// Muestra el número del comprobante de un pedido; al pulsarlo se abre para verlo o reimprimirlo.
// Si el pedido no tiene comprobante, muestra un guion.
export function BotonComprobante({ invoice }: { invoice?: { id: string; number: string } }) {
  const [factura, setFactura] = useState<FacturaData | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  if (!invoice) {
    return <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>—</span>;
  }

  const abrir = async () => {
    if (cargando) return;
    setError('');
    setCargando(true);
    try {
      setFactura((await api.obtenerFactura(invoice.id)) as FacturaData);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo abrir');
    } finally {
      setCargando(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        disabled={cargando}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold hover:opacity-80 disabled:opacity-50"
        style={{ backgroundColor: 'color-mix(in srgb, var(--color-accent) 15%, transparent)', color: 'var(--color-accent)' }}
        title="Ver comprobante"
      >
        <FileText className="w-3 h-3" />
        {cargando ? '...' : invoice.number}
      </button>
      {error && <span className="block text-[10px]" style={{ color: 'var(--color-error)' }}>{error}</span>}
      {factura && <ComprobanteModal factura={factura} onClose={() => setFactura(null)} />}
    </>
  );
}