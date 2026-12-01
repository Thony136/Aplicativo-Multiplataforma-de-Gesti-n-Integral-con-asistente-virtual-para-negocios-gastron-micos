import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { CreditCard } from 'lucide-react';
import { api } from '../services/api';

// Pago con tarjeta usando el modo de pruebas (sandbox) de PayPal. Los datos de la tarjeta los escribe
// el usuario en campos que muestra PayPal (no pasan por nuestro servidor ni por nuestra base de datos).
// El servidor calcula el monto, valida el pago y registra el cobro de los pedidos.

const SDK_URL = 'https://www.sandbox.paypal.com/web-sdk/v6/core';

declare global {
  interface Window {
    paypal?: any;
  }
}

// Carga el SDK de PayPal una sola vez
let promesaSdk: Promise<void> | null = null;
const cargarSdk = (): Promise<void> => {
  if (window.paypal) return Promise.resolve();
  if (!promesaSdk) {
    promesaSdk = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SDK_URL;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        promesaSdk = null;
        reject(new Error('No se pudo cargar el SDK de PayPal'));
      };
      document.head.appendChild(script);
    });
  }
  return promesaSdk;
};

export type ResultadoPagoTarjeta = {
  idTransaccion: string | null;
  monto: number | null;
  moneda: string | null;
  factura?: unknown; // comprobante generado (si se pidió)
  aviso?: string; // el cobro se guardó, pero el comprobante no se pudo generar
};

type Props = {
  pedidoIds: string[];
  descuento?: { tipo: 'monto' | 'porcentaje'; valor: number };
  propina?: number;
  nombreCliente?: string;
  identificacion?: string;
  conFactura?: boolean;
  deshabilitado?: boolean; // por ejemplo, si la cédula o el descuento no son válidos
  textoBoton?: string;
  onExito: (resultado: ResultadoPagoTarjeta) => void;
};

const estiloCampo: CSSProperties = {
  height: 44,
  borderRadius: 12,
  backgroundColor: '#ffffff',
  overflow: 'hidden',
};

export function PagoTarjetaPaypal({
  pedidoIds, descuento, propina, nombreCliente, identificacion, conFactura, deshabilitado, textoBoton, onExito,
}: Props) {
  const refNombre = useRef<HTMLDivElement>(null);
  const refNumero = useRef<HTMLDivElement>(null);
  const refVence = useRef<HTMLDivElement>(null);
  const refCvv = useRef<HTMLDivElement>(null);
  const sesion = useRef<any>(null);

  const [estado, setEstado] = useState<'cargando' | 'listo' | 'no_disponible' | 'error'>('cargando');
  const [mensaje, setMensaje] = useState('');
  const [pagando, setPagando] = useState(false);
  const [codigoPostal, setCodigoPostal] = useState('');

  useEffect(() => {
    let cancelado = false;
    const contenedores = [refNombre, refNumero, refVence, refCvv];

    const iniciar = async () => {
      try {
        await cargarSdk();
        const { accessToken } = (await api.paypalToken()) as { accessToken: string };
        const sdk = await window.paypal.createInstance({
          clientToken: accessToken,
          components: ['card-fields'],
          pageType: 'checkout',
        });

        const metodos = await sdk.findEligibleMethods();
        if (cancelado) return;
        if (!metodos.isEligible('advanced_cards')) {
          console.log('PayPal: métodos elegibles', metodos);
          setEstado('no_disponible');
          return;
        }

        const s = sdk.createCardFieldsOneTimePaymentSession();
        sesion.current = s;
        const estilo = { input: { fontSize: '16px', lineHeight: '24px' }, '.invalid': { color: 'orange' } };

        const montar = (ref: RefObject<HTMLDivElement>, opciones: Record<string, unknown>) => {
          const elemento = s.createCardFieldsComponent({ ...opciones, style: estilo });
          if (ref.current) {
            ref.current.innerHTML = '';
            ref.current.appendChild(elemento);
          }
        };
        montar(refNombre, { type: 'name', placeholder: 'Nombre en la tarjeta' });
        montar(refNumero, { type: 'number', placeholder: 'Número de tarjeta' });
        montar(refVence, { type: 'expiry', placeholder: 'MM/AA' });
        montar(refCvv, { type: 'cvv', placeholder: 'CVV' });
        setEstado('listo');
      } catch (e) {
        if (cancelado) return;
        setMensaje(e instanceof Error ? e.message : 'No se pudo iniciar el pago con tarjeta');
        setEstado('error');
      }
    };
    iniciar();

    return () => {
      cancelado = true;
      sesion.current = null;
      contenedores.forEach((r) => {
        if (r.current) r.current.innerHTML = '';
      });
    };
  }, []);

  const pagar = async () => {
    if (!sesion.current || pagando || deshabilitado) return;
    setMensaje('');
    setPagando(true);
    try {
      // 1) El servidor calcula el monto y crea la orden en PayPal
      const orden = (await api.paypalCrearOrden({
        pedidoIds, descuento, propina, nombreCliente, identificacion, conFactura,
      })) as { orderId: string };

      // 2) Los campos de PayPal envían la tarjeta directamente a PayPal
      const opciones = codigoPostal.trim() ? { billingAddress: { postalCode: codigoPostal.trim() } } : undefined;
      const { data, state } = await sesion.current.submit(orden.orderId, opciones);

      if (state === 'canceled') {
        setMensaje('La verificación de la tarjeta fue cancelada. Puedes intentarlo de nuevo.');
        return;
      }
      if (state !== 'succeeded') {
        setMensaje((data && data.message) || 'PayPal no aprobó la tarjeta. Revisa los datos o prueba otra tarjeta.');
        return;
      }

      // 3) El servidor captura el pago, comprueba que esté aprobado y registra el cobro
      const captura = (await api.paypalCapturar(orden.orderId)) as {
        estado: string;
        estadoCaptura: string | null;
        idTransaccion: string | null;
        monto: number | null;
        moneda: string | null;
        factura?: unknown;
        avisoFactura?: string;
      };
      if (captura.estado !== 'COMPLETED' || captura.estadoCaptura !== 'COMPLETED') {
        setMensaje(
          `El pago no se completó (orden: ${captura.estado}, cobro: ${captura.estadoCaptura ?? 'sin dato'}).`
        );
        return;
      }
      onExito({
        idTransaccion: captura.idTransaccion,
        monto: captura.monto,
        moneda: captura.moneda,
        factura: captura.factura ?? undefined,
        aviso: captura.avisoFactura,
      });
    } catch (e) {
      setMensaje(e instanceof Error ? e.message : 'No se pudo procesar el pago');
    } finally {
      setPagando(false);
    }
  };

  const etiqueta = 'block text-xs font-medium mb-1';

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
        <CreditCard className="w-4 h-4" style={{ color: 'var(--color-accent)' }} />
        Pago con tarjeta 
      </div>

      {estado === 'cargando' && (
        <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Cargando el formulario de tarjeta…</p>
      )}
      {estado === 'no_disponible' && (
        <p className="text-xs" style={{ color: 'var(--color-error)' }}>
          La cuenta de pruebas de PayPal no ofrece pago con tarjeta (advanced_cards). Revisa la consola del navegador y la
          configuración de la cuenta Business.
        </p>
      )}
      {estado === 'error' && (
        <p className="text-xs" style={{ color: 'var(--color-error)' }}>{mensaje}</p>
      )}

      <div style={{ display: estado === 'listo' ? 'block' : 'none' }} className="space-y-3">
        <div>
          <span className={etiqueta} style={{ color: 'var(--color-text-muted)' }}>Nombre en la tarjeta</span>
          <div ref={refNombre} style={estiloCampo} />
        </div>
        <div>
          <span className={etiqueta} style={{ color: 'var(--color-text-muted)' }}>Número de tarjeta</span>
          <div ref={refNumero} style={estiloCampo} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className={etiqueta} style={{ color: 'var(--color-text-muted)' }}>Vencimiento</span>
            <div ref={refVence} style={estiloCampo} />
          </div>
          <div>
            <span className={etiqueta} style={{ color: 'var(--color-text-muted)' }}>CVV</span>
            <div ref={refCvv} style={estiloCampo} />
          </div>
        </div>
        <div>
          <span className={etiqueta} style={{ color: 'var(--color-text-muted)' }}>Código postal (opcional)</span>
          <input
            value={codigoPostal}
            onChange={(e) => setCodigoPostal(e.target.value)}
            className="w-full px-3 py-2 rounded-xl text-sm"
            style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
          />
        </div>

        {mensaje && <p className="text-xs" style={{ color: 'var(--color-error)' }}>{mensaje}</p>}

        <button
          type="button"
          onClick={pagar}
          disabled={pagando || !!deshabilitado}
          className="w-full py-3 rounded-xl font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: 'var(--color-accent)' }}
        >
          {pagando ? 'Procesando…' : textoBoton ?? 'Pagar con tarjeta'}
        </button>
      </div>
    </div>
  );
}