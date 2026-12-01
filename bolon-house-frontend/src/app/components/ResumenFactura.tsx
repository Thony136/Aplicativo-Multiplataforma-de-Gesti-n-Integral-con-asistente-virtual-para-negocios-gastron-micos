import { useMemo, useState } from 'react';
import { FileText } from 'lucide-react';
import { useAdmin } from '../context/AdminContext';
import { calcularTotales, detalleLineas, r2, DescuentoTipo, LineaCalculo, Totales } from '../utils/calculos';

const noSpinners =
  '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';
const IDENT_REGEX = /^\d{10}(\d{3})?$/;

// Convierte el carrito en las líneas del cálculo.
// El IVA se suma al precio del producto; solo los productos sin IVA (exentos) no lo pagan.
// Los productos de pedidos ya guardados traen su propia configuración (ivaIncluido / sinIva).
export function useLineasCalculo(
  cart: { menuItemId: string; name?: string; price: number; quantity: number; sinIva?: boolean; ivaIncluido?: boolean }[]
): LineaCalculo[] {
  const { products } = useAdmin();
  return useMemo(() => {
    const aplica = new Map(products.map(p => [p.id, p.appliesTax !== false]));
    return cart.map(c => ({
      nombre: c.name,
      precioUnitario: c.price,
      cantidad: c.quantity,
      incluyeIva: c.ivaIncluido ?? false,
      aplicaIva: c.sinIva !== undefined ? !c.sinIva : (aplica.get(c.menuItemId) ?? true),
    }));
  }, [cart, products]);
}

// Estado y cálculos del descuento, la propina y el vuelto
export function useAjustes(lineas: LineaCalculo[], efectivo: boolean) {
  const [descuentoTipo, setDescuentoTipo] = useState<DescuentoTipo>('monto');
  const [descuentoValor, setDescuentoValor] = useState('');
  const [propina, setPropina] = useState('');
  const [montoRecibido, setMontoRecibido] = useState('');
  const [identificacion, setIdentificacion] = useState('');

  const resultado = useMemo(
    () =>
      calcularTotales({
        lineas,
        descuentoTipo,
        descuentoValor: parseFloat(descuentoValor) || 0,
        propina: parseFloat(propina) || 0,
      }),
    [lineas, descuentoTipo, descuentoValor, propina]
  );

  const error = 'error' in resultado ? resultado.error : '';
  // Si hay un error en los ajustes, se muestran los totales sin descuento ni propina
  const totales: Totales = 'error' in resultado ? (calcularTotales({ lineas }) as Totales) : resultado;

  const detalle = useMemo(() => detalleLineas(lineas), [lineas]);

  const vuelto = useMemo(() => {
    const monto = parseFloat(montoRecibido);
    if (!efectivo || montoRecibido === '' || isNaN(monto)) return null;
    return r2(monto - totales.total);
  }, [efectivo, montoRecibido, totales.total]);

  const identificacionValida = identificacion.trim() === '' || IDENT_REGEX.test(identificacion.trim());

  const reset = () => {
    setDescuentoTipo('monto');
    setDescuentoValor('');
    setPropina('');
    setMontoRecibido('');
    setIdentificacion('');
  };

  // Campos que se agregan al pedido que se envía al servidor
  const paraPedido = () => ({
    discount: { type: descuentoTipo, value: parseFloat(descuentoValor) || 0 },
    tip: parseFloat(propina) || 0,
    amountReceived: efectivo && montoRecibido !== '' ? parseFloat(montoRecibido) : undefined,
  });

  return {
    descuentoTipo, setDescuentoTipo,
    descuentoValor, setDescuentoValor,
    propina, setPropina,
    montoRecibido, setMontoRecibido,
    identificacion, setIdentificacion,
    identificacionValida,
    totales, detalle, vuelto, error, reset, paraPedido,
  };
}

export type Ajustes = ReturnType<typeof useAjustes>;

type Props = {
  a: Ajustes;
  efectivo: boolean;
  hayItems: boolean;
  generando?: boolean;
  // Si no se pasa, el botón "Generar factura" no se muestra (lo pone la pantalla)
  onGenerarFactura?: () => void;
  // true: descuento, propina y recibido ya no se pueden cambiar (el pedido ya fue creado)
  bloqueado?: boolean;
};

const inputBox = { backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' };
const money = (n: number) => `$${n.toFixed(2)}`;

export function ResumenFactura({ a, efectivo, hayItems, generando = false, onGenerarFactura, bloqueado = false }: Props) {
  const t = a.totales;
  const muted = { color: 'var(--color-text-muted)' };

  const Fila = ({ label, valor, negativo }: { label: string; valor: number; negativo?: boolean }) => (
    <div className="flex justify-between text-xs">
      <span style={muted}>{label}</span>
      <span style={{ color: 'var(--color-text)' }}>{negativo ? '−' : ''}{money(valor)}</span>
    </div>
  );

  return (
    <div className="space-y-2.5 pt-1">
      <fieldset disabled={bloqueado} className="contents">
      {/* Descuento */}
      <div className="flex items-center gap-2">
        <span className="text-xs w-16 shrink-0" style={muted}>Descuento</span>
        <div className="flex rounded-lg overflow-hidden shrink-0" style={{ border: '1px solid var(--color-border)' }}>
          {(['monto', 'porcentaje'] as DescuentoTipo[]).map(tipo => (
            <button
              key={tipo}
              type="button"
              onClick={() => a.setDescuentoTipo(tipo)}
              className="px-2.5 py-1 text-xs font-semibold"
              style={a.descuentoTipo === tipo
                ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
                : { backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)' }}
            >
              {tipo === 'monto' ? '$' : '%'}
            </button>
          ))}
        </div>
        <input
          type="number"
          min="0"
          step="0.01"
          value={a.descuentoValor}
          onChange={e => a.setDescuentoValor(e.target.value)}
          placeholder="0"
          className={`w-full min-w-0 px-2.5 py-1.5 rounded-lg text-sm outline-none ${noSpinners}`}
          style={inputBox}
        />
      </div>

      {/* Propina */}
      <div className="flex items-center gap-2">
        <span className="text-xs w-16 shrink-0" style={muted}>Propina</span>
        <div className="flex items-center w-full rounded-lg" style={inputBox}>
          <span className="text-sm pl-2.5" style={muted}>$</span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={a.propina}
            onChange={e => a.setPropina(e.target.value)}
            placeholder="0.00"
            className={`w-full min-w-0 px-2 py-1.5 text-sm bg-transparent outline-none ${noSpinners}`}
            style={{ color: 'var(--color-text)' }}
          />
        </div>
      </div>

      </fieldset>

      {a.error && (
        <p className="text-xs" style={{ color: 'var(--color-error)' }}>{a.error}</p>
      )}

      {/* Desglose tipo factura */}
      <div className="space-y-1 pt-2" style={{ borderTop: '1px solid var(--color-border)' }}>
        {a.detalle.length > 0 && (
          <div className="pb-2 mb-1 space-y-1" style={{ borderBottom: '1px solid var(--color-border)' }}>
            <div className="flex text-[11px] font-semibold" style={muted}>
              <span className="flex-1">Detalle por producto</span>
              <span className="w-16 text-right">Sin IVA</span>
              <span className="w-16 text-right">Con IVA</span>
            </div>
            {a.detalle.map((d, i) => (
              <div key={i} className="flex text-xs items-baseline">
                <span className="flex-1 min-w-0 truncate" style={{ color: 'var(--color-text)' }}>
                  {d.cantidad}× {d.nombre}
                  {!d.aplicaIva && <span className="ml-1 text-[10px]" style={muted}>(sin IVA)</span>}
                </span>
                <span className="w-16 text-right" style={{ color: 'var(--color-text)' }}>{money(d.sinIva)}</span>
                <span className="w-16 text-right" style={{ color: 'var(--color-text)' }}>{money(d.conIva)}</span>
              </div>
            ))}
          </div>
        )}
        <Fila label="Subtotal" valor={t.subtotal} />
        {t.descuento > 0 && <Fila label="Descuento" valor={t.descuento} negativo />}
        <Fila label={`IVA (${t.ivaPorcentaje}%)`} valor={t.iva} />
        {t.propina > 0 && <Fila label="Propina" valor={t.propina} />}
        <div className="flex justify-between items-center pt-1.5 mt-1" style={{ borderTop: '1px solid var(--color-border)' }}>
          <span className="font-semibold" style={{ color: 'var(--color-text)' }}>Total</span>
          <span className="font-bold text-xl" style={{ color: 'var(--color-accent)' }}>{money(t.total)}</span>
        </div>
      </div>

      {/* Vuelto (solo efectivo) */}
      {efectivo && (
        <fieldset disabled={bloqueado} className="contents">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="text-xs w-16 shrink-0" style={muted}>Recibido</span>
            <div className="flex items-center w-full rounded-lg" style={inputBox}>
              <span className="text-sm pl-2.5" style={muted}>$</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={a.montoRecibido}
                onChange={e => a.setMontoRecibido(e.target.value)}
                placeholder="Monto que entrega el cliente"
                className={`w-full min-w-0 px-2 py-1.5 text-sm bg-transparent outline-none ${noSpinners}`}
                style={{ color: 'var(--color-text)' }}
              />
            </div>
          </div>
          {a.vuelto !== null && (
            <div
              className="flex items-center justify-between px-3 py-2 rounded-lg text-sm"
              style={{
                backgroundColor: a.vuelto < 0 ? 'color-mix(in srgb, var(--color-error) 15%, transparent)' : 'var(--color-card-inner)',
                border: `1px solid ${a.vuelto < 0 ? 'var(--color-error)' : 'var(--color-border)'}`,
              }}
            >
              {a.vuelto < 0 ? (
                <span className="font-semibold" style={{ color: 'var(--color-error)' }}>
                  Falta {money(Math.abs(a.vuelto))} — no alcanza
                </span>
              ) : (
                <>
                  <span style={muted}>Cambio</span>
                  <span className="font-bold text-base" style={{ color: 'var(--color-accent)' }}>{money(a.vuelto)}</span>
                </>
              )}
            </div>
          )}
        </div>
        </fieldset>
      )}

      {/* Datos para la factura */}
      <div className="flex items-center gap-2">
        <span className="text-xs w-16 shrink-0" style={muted}>Cédula/RUC</span>
        <input
          type="text"
          inputMode="numeric"
          maxLength={13}
          value={a.identificacion}
          onChange={e => a.setIdentificacion(e.target.value.replace(/\D/g, ''))}
          placeholder="Opcional"
          className="w-full min-w-0 px-2.5 py-1.5 rounded-lg text-sm outline-none"
          style={{ ...inputBox, borderColor: a.identificacionValida ? 'var(--color-border)' : 'var(--color-error)' }}
        />
      </div>
      {!a.identificacionValida && (
        <p className="text-xs" style={{ color: 'var(--color-error)' }}>La cédula debe tener 10 dígitos o el RUC 13.</p>
      )}

      {onGenerarFactura && (
      <button
        type="button"
        onClick={onGenerarFactura}
        disabled={!hayItems || generando || !!a.error || !a.identificacionValida}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ backgroundColor: 'var(--color-card-inner)', color: 'var(--color-accent)', border: '1px solid var(--color-accent)' }}
      >
        <FileText className="w-4 h-4" />
        {generando ? 'Generando...' : 'Generar Comprobante'}
      </button>
      )}
      {onGenerarFactura && !hayItems && (
        <p className="text-[11px] text-center" style={muted}>Confirma la orden para poder generar el comprobante.</p>
      )}
    </div>
  );
}