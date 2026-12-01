import { useMemo, useState } from 'react';
import { X, ArrowRight, CalendarClock, Check, MessageCircle, PhoneCall, Users } from 'lucide-react';
import { api } from '../services/api';

export type ReservaParaReasignar = {
  id: number;
  nombreCliente: string;
  personas: number;
  fechaHora: string; // 'YYYY-MM-DDTHH:mm' (hora local del restaurante)
  duracionMin: number;
  mesaActual: number;
};

export type MesaParaReasignar = {
  id: number;
  numero: number;
  capacidad: number;
  reservas: { id: number; fechaHora: string; duracionMin: number }[];
  ocupadaAhora: boolean; // tiene pedidos en curso o por cobrar
};

type Resultado = {
  reserva: { id: number; mesaAnterior: number; mesaNueva: number };
  notificado: boolean;
  motivoAviso?: string;
  telefono?: string;
  nombreCliente?: string;
};

const inicio = (fechaHora: string) => new Date(fechaHora).getTime();
const fin = (fechaHora: string, duracionMin: number) => inicio(fechaHora) + duracionMin * 60000;

// Por qué no se puede elegir una mesa (null = disponible). El servidor vuelve a validarlo.
function motivoNoDisponible(mesa: MesaParaReasignar, reserva: ReservaParaReasignar): string | null {
  if (mesa.numero === reserva.mesaActual) return 'Mesa actual';
  if (mesa.capacidad < reserva.personas) return `Solo ${mesa.capacidad} pers.`;
  const desde = inicio(reserva.fechaHora);
  const hasta = fin(reserva.fechaHora, reserva.duracionMin);
  const cruce = mesa.reservas.some(r => r.id !== reserva.id && inicio(r.fechaHora) < hasta && desde < fin(r.fechaHora, r.duracionMin));
  if (cruce) return 'Reservada a esa hora';
  if (desde <= Date.now() && mesa.ocupadaAhora) return 'Ocupada ahora';
  return null;
}

const fechaLarga = (fechaHora: string) => {
  const [fecha, hora] = fechaHora.split('T');
  const dia = new Date(`${fecha}T12:00:00`).toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long' });
  return `${dia} a las ${hora}`;
};

export function ReasignarReservaModal({ reserva, mesas, onClose, onReasignada }: {
  reserva: ReservaParaReasignar;
  mesas: MesaParaReasignar[];
  onClose: () => void;
  onReasignada: () => void;
}) {
  const [destino, setDestino] = useState<number | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const opciones = useMemo(
    () => [...mesas].sort((a, b) => a.numero - b.numero).map(m => ({ mesa: m, motivo: motivoNoDisponible(m, reserva) })),
    [mesas, reserva]
  );
  const mesaDestino = mesas.find(m => m.id === destino);

  const confirmar = async () => {
    if (!mesaDestino || guardando) return;
    setGuardando(true);
    setError('');
    try {
      const r = await api.reasignarMesaReserva(reserva.id, mesaDestino.id);
      setResultado(r);
      onReasignada();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar la mesa');
      onReasignada(); // por si otra reserva tomó la mesa: se recargan los datos
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={guardando ? undefined : onClose} />
      <div className="relative z-10 rounded-2xl w-full max-w-md min-w-0 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
        style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
        <div className="flex items-center justify-between px-4 sm:px-5 py-4" style={{ borderBottom: '1px solid var(--color-border)' }}>
          <h3 className="font-bold text-base sm:text-lg" style={{ color: 'var(--color-text)' }}>Cambiar mesa de la reserva</h3>
          <button onClick={onClose} disabled={guardando} className="hover:opacity-70" style={{ color: 'var(--color-text-muted)' }}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-4 overflow-y-auto space-y-4">
          {/* Datos de la reserva */}
          <div className="rounded-xl p-3 space-y-1 text-sm" style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)' }}>
            <p className="font-semibold" style={{ color: 'var(--color-text)' }}>{reserva.nombreCliente}</p>
            <p className="flex items-center gap-1.5" style={{ color: 'var(--color-text-muted)' }}>
              <CalendarClock className="w-4 h-4 shrink-0" style={{ color: 'var(--color-info)' }} />
              <span className="first-letter:uppercase">{fechaLarga(reserva.fechaHora)}</span>
            </p>
            <p className="flex items-center gap-1.5" style={{ color: 'var(--color-text-muted)' }}>
              <Users className="w-4 h-4 shrink-0" /> {reserva.personas} {reserva.personas === 1 ? 'persona' : 'personas'} · Mesa {resultado ? resultado.reserva.mesaNueva : reserva.mesaActual}
            </p>
          </div>

          {resultado ? (
            <div className="space-y-3">
              <div className="flex items-center justify-center gap-3 py-2">
                <span className="w-11 h-11 rounded-xl flex items-center justify-center font-bold text-white" style={{ backgroundColor: 'var(--color-text-muted)' }}>{resultado.reserva.mesaAnterior}</span>
                <ArrowRight className="w-5 h-5" style={{ color: 'var(--color-text-muted)' }} />
                <span className="w-11 h-11 rounded-xl flex items-center justify-center font-bold text-white" style={{ backgroundColor: 'var(--color-success)' }}>{resultado.reserva.mesaNueva}</span>
              </div>
              {resultado.notificado ? (
                <p className="flex items-start gap-2 rounded-xl p-3 text-sm"
                  style={{ backgroundColor: 'color-mix(in srgb, var(--color-success) 15%, transparent)', border: '1px solid var(--color-success)', color: 'var(--color-success)' }}>
                  <MessageCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>Reserva movida a la mesa {resultado.reserva.mesaNueva}. Se avisó a {reserva.nombreCliente} por WhatsApp.</span>
                </p>
              ) : (
                <div className="rounded-xl p-3 text-sm space-y-1"
                  style={{ backgroundColor: 'color-mix(in srgb, var(--color-warning) 15%, transparent)', border: '1px solid var(--color-warning)', color: 'var(--color-text)' }}>
                  <p className="font-semibold" style={{ color: 'var(--color-warning)' }}>La mesa se cambió, pero no se pudo avisar por WhatsApp.</p>
                  {resultado.motivoAviso && <p>{resultado.motivoAviso}</p>}
                  {resultado.telefono && (
                    <a href={`tel:+${resultado.telefono}`} className="inline-flex items-center gap-1.5 font-semibold underline">
                      <PhoneCall className="w-4 h-4" /> Llamar a {resultado.nombreCliente}: +{resultado.telefono}
                    </a>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div>
              <p className="text-xs font-medium uppercase tracking-wide mb-2" style={{ color: 'var(--color-text-muted)' }}>Nueva mesa</p>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {opciones.map(({ mesa, motivo }) => {
                  const elegida = destino === mesa.id;
                  return (
                    <button
                      key={mesa.id}
                      disabled={!!motivo || guardando}
                      onClick={() => setDestino(mesa.id)}
                      className="min-w-0 rounded-xl px-1 py-2.5 flex flex-col items-center gap-0.5 transition-all disabled:cursor-not-allowed"
                      style={elegida
                        ? { backgroundColor: 'var(--color-accent)', color: '#ffffff', border: '1px solid var(--color-accent)' }
                        : { backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text)', border: '1px solid var(--color-border)', opacity: motivo ? 0.45 : 1 }}
                    >
                      <span className="font-bold text-sm">Mesa {mesa.numero}</span>
                      <span className="text-[10px] leading-tight text-center" style={{ color: elegida ? '#ffffff' : 'var(--color-text-muted)' }}>
                        {motivo ?? `${mesa.capacidad} pers.`}
                      </span>
                    </button>
                  );
                })}
              </div>
              {opciones.every(o => o.motivo) && (
                <p className="text-sm mt-3" style={{ color: 'var(--color-text-muted)' }}>No hay otra mesa libre para esa reserva.</p>
              )}
              <p className="text-xs mt-3 flex items-start gap-1.5" style={{ color: 'var(--color-text-muted)' }}>
                <MessageCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                Al confirmar se enviará un WhatsApp al cliente avisándole la nueva mesa.
              </p>
              {error && <p className="text-sm mt-3" style={{ color: 'var(--color-error)' }}>{error}</p>}
            </div>
          )}
        </div>

        <div className="px-4 sm:px-5 py-4" style={{ borderTop: '1px solid var(--color-border)' }}>
          {resultado ? (
            <button onClick={onClose} className="w-full py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-1.5"
              style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}>
              <Check className="w-4 h-4" /> Listo
            </button>
          ) : (
            <button onClick={confirmar} disabled={!mesaDestino || guardando}
              className="w-full py-3 rounded-xl font-semibold text-sm transition-all disabled:opacity-50"
              style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}>
              {guardando ? 'Cambiando…' : mesaDestino ? `Mover a la mesa ${mesaDestino.numero} y avisar` : 'Elige una mesa'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
