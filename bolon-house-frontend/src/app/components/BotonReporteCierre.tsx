import { useState } from 'react';
import { FileDown } from 'lucide-react';
import { useAuth } from '../context/AppContext';
import type { Cierre, Gasto } from '../context/CashContext';

const NOMBRE_NEGOCIO = 'Cavalero & Co.';
const dos = (n: number) => String(n).padStart(2, '0');

type Props = {
  cierre: Cierre;
  gastos?: Gasto[];        // opcional: detalle de gastos (solo se imprime si suma el total del cierre)
  compacto?: boolean;      // true = solo icono (para tablas)
};

export function BotonReporteCierre({ cierre, gastos, compacto = false }: Props) {
  const { user } = useAuth();
  const [generando, setGenerando] = useState(false);

  if (cierre.estado !== 'cerrada') return null; // solo se entrega una caja ya cerrada

  const descargar = async (e: React.MouseEvent) => {
    e.stopPropagation(); // en el historial del administrador la fila se despliega al hacer clic
    if (generando) return;
    setGenerando(true);
    try {
      const { generarReporteCierreCajaPdf } = await import('../utils/reporteCierreCajaPdf');
      const doc = generarReporteCierreCajaPdf(cierre, {
        negocio: NOMBRE_NEGOCIO,
        generadoPor: user?.name ?? '—',
        gastos: gastos?.map(g => ({ descripcion: g.descripcion, monto: g.monto, createdAt: g.createdAt })),
        incluirDetalle: true,
      });
      const f = cierre.closedAt ?? cierre.openedAt;
      doc.save(`cierre-caja_${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}_${dos(f.getHours())}${dos(f.getMinutes())}.pdf`);
    } finally {
      setGenerando(false);
    }
  };

  if (compacto) {
    return (
      <button
        type="button"
        onClick={descargar}
        disabled={generando}
        title="Descargar reporte de cierre con firmas (PDF)"
        className="p-1.5 rounded-lg hover:opacity-80 disabled:opacity-40"
        style={{ backgroundColor: 'var(--color-card-inner)', color: 'var(--color-accent)', border: '1px solid var(--color-border)' }}
      >
        <FileDown className="w-4 h-4" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={descargar}
      disabled={generando}
      className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm hover:opacity-90 disabled:opacity-50"
      style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
    >
      <FileDown className="w-4 h-4" />
      {generando ? 'Generando...' : 'Descargar reporte de cierre (PDF)'}
    </button>
  );
}