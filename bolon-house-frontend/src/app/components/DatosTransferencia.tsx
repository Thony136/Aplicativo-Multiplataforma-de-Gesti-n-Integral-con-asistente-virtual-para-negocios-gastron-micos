import { useState } from 'react';
import { Check, Copy, Landmark } from 'lucide-react';
import { DATOS_TRANSFERENCIA } from '../config/datosTransferencia';

const money = (n: number) => `$${n.toFixed(2)}`;

type Fila = { etiqueta: string; valor: string };

export function DatosTransferencia({ total }: { total: number }) {
  const [copiado, setCopiado] = useState('');
  const d = DATOS_TRANSFERENCIA;
  const filas: Fila[] = [
    { etiqueta: 'Banco', valor: d.banco },
    { etiqueta: 'Tipo de cuenta', valor: d.tipoCuenta },
    { etiqueta: 'N.º de cuenta', valor: d.numeroCuenta },
    { etiqueta: 'Titular', valor: d.titular },
    { etiqueta: 'Cédula/RUC', valor: d.identificacion },
    { etiqueta: 'Correo', valor: d.correo },
  ].filter(f => f.valor);

  const copiar = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(texto);
      setTimeout(() => setCopiado(''), 1500);
    } catch {
      // si el navegador no permite copiar, no pasa nada
    }
  };

  const muted = { color: 'var(--color-text-muted)' };

  return (
    <div className="rounded-xl p-3 space-y-2" style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)' }}>
      <div className="flex items-center gap-2">
        <Landmark className="w-4 h-4" style={{ color: 'var(--color-accent)' }} />
        <p className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>Datos para la transferencia</p>
      </div>

      <div className="flex items-center justify-between text-sm">
        <span style={muted}>Monto a transferir</span>
        <span className="font-bold text-lg" style={{ color: 'var(--color-accent)' }}>{money(total)}</span>
      </div>

      {filas.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--color-warning)' }}>
          Faltan los datos de la cuenta. Complétalos en el archivo .env del frontend (VITE_TRANSFERENCIA_*).
        </p>
      ) : (
        <div className="space-y-1">
          {filas.map(f => (
            <div key={f.etiqueta} className="flex items-center justify-between gap-2 text-sm">
              <span className="text-xs shrink-0" style={muted}>{f.etiqueta}</span>
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="truncate" style={{ color: 'var(--color-text)' }}>{f.valor}</span>
                <button type="button" onClick={() => copiar(f.valor)} className="shrink-0 hover:opacity-70" style={muted} title="Copiar">
                  {copiado === f.valor ? <Check className="w-3.5 h-3.5" style={{ color: 'var(--color-success)' }} /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </span>
            </div>
          ))}
        </div>
      )}

      <p className="text-[11px]" style={muted}>Confirma que el pago llegó antes de entregar el pedido.</p>
    </div>
  );
}