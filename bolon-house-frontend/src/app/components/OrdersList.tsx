import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { Search, Clock, CheckCircle, Package, Truck, Trash2, Filter, ChevronDown, XCircle, Banknote, Smartphone, CreditCard, MessageCircle, MapPin, Phone, DollarSign, X, Timer, AlertTriangle, Plus } from 'lucide-react';
import { useOrders, useAuth, Order, OrderStatus, PaymentMethod } from '../context/AppContext';
import { ComprobanteModal, FacturaData } from './ComprobanteModal';
import { BotonImprimirComprobante } from './BotonComprobante';
import { api } from '../services/api';

const PAYMENT_CONFIG: Record<PaymentMethod, { label: string; icon: typeof Banknote; color: string }> = {
  cash:     { label: 'Efectivo',      icon: Banknote,   color: 'var(--color-success)' },
  transfer: { label: 'Transferencia', icon: Smartphone, color: 'var(--color-info)' },
  card:     { label: 'Tarjeta',       icon: CreditCard, color: 'var(--color-accent)' },
};

const STATUS_CONFIG: Record<OrderStatus, { label: string; color: string; icon: typeof Clock }> = {
  pending: { label: 'Pendiente', color: 'var(--color-warning)', icon: Clock },
  preparing: { label: 'Preparando', color: 'var(--color-info)', icon: Package },
  ready: { label: 'Listo', color: 'var(--color-success)', icon: CheckCircle },
  delivered: { label: 'Entregado', color: 'var(--color-text-muted)', icon: Truck },
};

// Pedido cancelado: se mantiene en la lista, en rojo y sin acciones
const CANCELADO = { label: 'Cancelado', color: 'var(--color-error)', icon: XCircle };
type Filtro = OrderStatus | 'all' | 'cancelled';

const NEXT_STATUS: Record<OrderStatus, OrderStatus | null> = {
  pending: 'preparing',
  preparing: 'ready',
  ready: 'delivered',
  delivered: null,
};

const NEXT_LABEL: Record<OrderStatus, string> = {
  pending: 'Iniciar',
  preparing: 'Listo',
  ready: 'Entregar',
  delivered: '',
};

function formatTime(date: Date) {
  return new Date(date).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(date: Date) {
  const d = new Date(date);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return `Hoy ${formatTime(date)}`;
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `Ayer ${formatTime(date)}`;
  return d.toLocaleDateString('es-EC', { day: 'numeric', month: 'short' }) + ' ' + formatTime(date);
}

// Pedido de WhatsApp: se cobra al entregarlo (retiro en el local o a domicilio)
const porCobrarWhatsapp = (o: Order) => o.origin === 'whatsapp' && !o.paid && !o.cancelled;

// Minutos que cocina agregó al cálculo inicial (hora estimada actual − creación − cálculo inicial)
const minutosAgregados = (o: Order) =>
  o.estimatedAt && o.estimatedMinutes
    ? Math.max(0, Math.round((o.estimatedAt.getTime() - o.createdAt.getTime()) / 60000) - o.estimatedMinutes)
    : 0;

// Minutos antes de la hora estimada en que la orden se marca en rojo
const MINUTOS_ALERTA = 5;

// Tiempo estimado de la orden: cuánto falta y si está por vencer o atrasada.
// Se sigue mientras la orden está pendiente o en preparación; una orden "lista" solo se sigue
// si es a domicilio (falta entregarla). Entregadas, canceladas y sin estimación: null.
function tiempoDe(o: Order, ahora: number) {
  if (!o.estimatedAt || o.cancelled || o.status === 'delivered') return null;
  if (o.status === 'ready' && o.deliveryType !== 'domicilio') return null;
  const restante = Math.ceil((o.estimatedAt.getTime() - ahora) / 60000);
  return { restante, alerta: restante <= MINUTOS_ALERTA, atrasado: restante < 0 };
}

export function OrdersList() {
  const { orders, updateOrderStatus, deleteOrder, cobrarMesa, addOrderTime, recargarPedidos } = useOrders();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [activeFilter, setActiveFilter] = useState<Filtro>('all');
  const [search, setSearch] = useState('');
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  // --- Más tiempo para una orden (cocina o caja) ---
  const [tiempoAbierto, setTiempoAbierto] = useState<string | null>(null);
  const [agregandoTiempo, setAgregandoTiempo] = useState(false);
  const [errorTiempo, setErrorTiempo] = useState('');
  // Solo cocina, y solo en órdenes que aún no termina (pendiente o en preparación)
  const puedeAgregarTiempo = (o: Order) =>
    user?.role === 'cocina' && !o.cancelled && (o.status === 'pending' || o.status === 'preparing');
  const agregarTiempo = async (id: string, minutos: number) => {
    setAgregandoTiempo(true);
    const error = await addOrderTime(id, minutos);
    setAgregandoTiempo(false);
    if (error) setErrorTiempo(error);
    else setTiempoAbierto(null);
  };

  // --- Cobro de un pedido de WhatsApp ---
  const [cobrarPedido, setCobrarPedido] = useState<Order | null>(null);
  const [metodoCobro, setMetodoCobro] = useState<'efectivo' | 'transferencia'>('efectivo');
  const [montoRecibido, setMontoRecibido] = useState('');
  const [cobrando, setCobrando] = useState(false);
  const [errorCobro, setErrorCobro] = useState('');
  const [identificacion, setIdentificacion] = useState('');
  // Comprobante del cobro y estado del envio por WhatsApp
  const [facturaCobro, setFacturaCobro] = useState<FacturaData | null>(null);
  const [avisoCobro, setAvisoCobro] = useState<{ ok: boolean; texto: string } | null>(null);
  // Reloj para la cuenta regresiva de las órdenes (se actualiza cada 15 s)
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  const porVencer = useMemo(() => orders.filter(o => tiempoDe(o, ahora)?.alerta), [orders, ahora]);

  // El aviso de comprobante enviado se cierra solo a los 10 s (los de error quedan hasta cerrarlos)
  useEffect(() => {
    if (!avisoCobro?.ok) return;
    const t = setTimeout(() => setAvisoCobro(null), 10000);
    return () => clearTimeout(t);
  }, [avisoCobro]);

  // Comprobante de transferencia que el cliente envió por WhatsApp (se muestra al cobrar)
  const [comprobanteVista, setComprobanteVista] = useState<{ url: string; tipo: string } | null>(null);
  const [errorComprobante, setErrorComprobante] = useState('');
  const cerrarComprobanteVista = () => {
    if (comprobanteVista) URL.revokeObjectURL(comprobanteVista.url);
    setComprobanteVista(null);
  };

  const abrirCobro = (o: Order) => {
    setCobrarPedido(o);
    // Pagado por transferencia en WhatsApp: el cajero verifica el comprobante y registra el cobro
    setMetodoCobro(o.transferReceipt ? 'transferencia' : 'efectivo');
    setMontoRecibido('');
    setIdentificacion('');
    setErrorCobro('');
    cerrarComprobanteVista();
    setErrorComprobante('');
    if (o.transferReceipt) cargarComprobante(o.id);
  };

  // Cambia el estado; al entregar un pedido de WhatsApp ya cobrado, el servidor le envía su
  // comprobante en PDF (si aún no lo recibió) y aquí se avisa el resultado
  const cambiarEstado = async (o: Order, estado: OrderStatus) => {
    const r = await updateOrderStatus(o.id, estado);
    if (r.whatsapp?.enviado) {
      setAvisoCobro({ ok: true, texto: `Pedido #${o.orderNumber} entregado. Comprobante en PDF enviado por WhatsApp al +${r.whatsapp.telefono}` });
    } else if (r.whatsapp) {
      setAvisoCobro({ ok: false, texto: `Pedido #${o.orderNumber} entregado, pero el comprobante no se pudo enviar por WhatsApp: ${r.whatsapp.error || 'error desconocido'}` });
    }
  };

  const cargarComprobante = (id: string) => {
    setErrorComprobante('');
    api.comprobanteTransferencia(id)
      .then(setComprobanteVista)
      .catch(e => setErrorComprobante(e instanceof Error ? e.message : 'No se pudo abrir el comprobante'));
  };

  const confirmarCobro = async () => {
    if (!cobrarPedido || cobrando) return;
    const recibido = montoRecibido.trim() === '' ? undefined : Number(montoRecibido);
    if (metodoCobro === 'efectivo' && recibido !== undefined && (isNaN(recibido) || recibido < cobrarPedido.total)) {
      setErrorCobro('El monto recibido no alcanza para cubrir el total.');
      return;
    }
    const ident = identificacion.trim();
    if (ident && !/^\d{10}(\d{3})?$/.test(ident)) {
      setErrorCobro('La cédula debe tener 10 dígitos o el RUC 13.');
      return;
    }
    setCobrando(true);
    setErrorCobro('');
    const esVerificacion = !!cobrarPedido.transferReceipt && metodoCobro === 'transferencia';
    const r = await cobrarMesa({
      pedidoIds: [cobrarPedido.id],
      metodoPago: metodoCobro,
      montoRecibido: metodoCobro === 'efectivo' ? recibido : undefined,
      nombreCliente: cobrarPedido.customerName,
      identificacion: ident || undefined,
      conFactura: true,
      // Transferencia de WhatsApp con comprobante: queda registrado quién la verificó
      verificarTransferencia: esVerificacion || undefined,
    });
    setCobrando(false);
    if (r.error) {
      setErrorCobro(r.error);
      return;
    }
    setCobrarPedido(null);
    cerrarComprobanteVista();
    // Transferencia verificada: solo se guarda; el comprobante se envía al cliente al entregar
    if (esVerificacion && !r.aviso) {
      setAvisoCobro({ ok: true, texto: 'Transferencia verificada y guardada. El comprobante se enviará al cliente por WhatsApp al marcar el pedido como entregado.' });
      return;
    }
    if (r.factura) setFacturaCobro(r.factura as FacturaData);
    if (r.aviso) setAvisoCobro({ ok: false, texto: r.aviso });
    else if (r.whatsapp?.enviado) setAvisoCobro({ ok: true, texto: `Comprobante ${r.whatsapp.formato === 'texto' ? '(en texto)' : 'en PDF'} enviado por WhatsApp al +${r.whatsapp.telefono}` });
    else if (r.whatsapp) setAvisoCobro({ ok: false, texto: `El cobro se guardó, pero el comprobante no se pudo enviar por WhatsApp: ${r.whatsapp.error || 'error desconocido'}` });
  };

  const counts = useMemo(() => ({
    all: orders.length,
    pending: orders.filter(o => !o.cancelled && o.status === 'pending').length,
    preparing: orders.filter(o => !o.cancelled && o.status === 'preparing').length,
    ready: orders.filter(o => !o.cancelled && o.status === 'ready').length,
    delivered: orders.filter(o => !o.cancelled && o.status === 'delivered').length,
    cancelled: orders.filter(o => o.cancelled).length,
  }), [orders]);

  const filtered = useMemo(() => orders
    .filter(o => activeFilter === 'all' || (activeFilter === 'cancelled' ? o.cancelled : !o.cancelled && o.status === activeFilter))
    .filter(o => !search ||
      o.customerName.toLowerCase().includes(search.toLowerCase()) ||
      o.orderNumber.toString().includes(search)
    ), [orders, activeFilter, search]);

  const handleDelete = (id: string) => {
    if (deleteConfirm === id) {
      deleteOrder(id);
      setDeleteConfirm(null);
    } else {
      setDeleteConfirm(id);
      setTimeout(() => setDeleteConfirm(null), 3000);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl mx-auto overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: 'var(--color-text)' }}>Órdenes</h1>
          <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>{orders.length} órdenes en total</p>
        </div>
      </div>

      {/* Aviso general: órdenes a 5 minutos o menos de su hora estimada (o atrasadas) */}
      {porVencer.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl px-4 py-3 animate-pulse"
          style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)', border: '1px solid var(--color-error)', color: 'var(--color-error)' }}>
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold">
              {porVencer.length === 1 ? '1 orden está por vencer su tiempo' : `${porVencer.length} órdenes están por vencer su tiempo`}
            </p>
            <p className="opacity-90">
              {porVencer.map(o => {
                const t = tiempoDe(o, ahora)!;
                return `#${o.orderNumber} ${t.atrasado ? `(atrasada ${-t.restante} min)` : `(faltan ${t.restante} min)`}`;
              }).join(' · ')}
            </p>
          </div>
        </div>
      )}

      {/* Status Filter Tabs */}
      {/* En varias filas: en el celular se ven todos los estados sin desplazarse */}
      <div className="flex flex-wrap gap-2">
        {(['all', 'pending', 'preparing', 'ready', 'delivered', 'cancelled'] as const).map(status => {
          const cfg = status === 'all' ? null : status === 'cancelled' ? CANCELADO : STATUS_CONFIG[status];
          const label = status === 'all' ? 'Todas' : cfg!.label;
          const count = counts[status];
          const isActive = activeFilter === status;
          return (
            <button
              key={status}
              onClick={() => setActiveFilter(status)}
              className="flex items-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-all"
              style={isActive
                ? { backgroundColor: cfg?.color || 'var(--color-accent)', color: '#ffffff' }
                : { backgroundColor: 'var(--color-card)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }
              }
            >
              {label}
              <span
                className="px-1.5 py-0.5 rounded-full text-xs font-bold"
                style={{ backgroundColor: 'rgba(0,0,0,0.15)', color: 'inherit' }}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5" style={{ color: 'var(--color-text-muted)' }} />
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar por cliente o número de orden..."
          className="w-full pl-12 pr-4 py-3 rounded-xl outline-none transition-all"
          style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
          onFocus={e => (e.target.style.borderColor = 'var(--color-accent)')}
          onBlur={e => (e.target.style.borderColor = 'var(--color-border)')}
        />
      </div>

      {/* Orders List */}
      {filtered.length === 0 ? (
        <div className="text-center py-20 rounded-2xl" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
          <Filter className="w-12 h-12 mx-auto mb-3" style={{ color: 'var(--color-border)' }} />
          <p className="font-medium" style={{ color: 'var(--color-text-muted)' }}>No hay órdenes</p>
          <p className="text-sm mt-1" style={{ color: 'var(--color-text-muted)', opacity: 0.7 }}>
            {search ? `Sin resultados para "${search}"` : 'No hay órdenes en esta categoría'}
          </p>
        </div>
      ) : (
        <div className="space-y-2 overflow-y-auto max-h-[calc(100vh-300px)] min-h-[260px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {filtered.map(order => {
            const cancelado = !!order.cancelled;
            const cfg = cancelado ? CANCELADO : STATUS_CONFIG[order.status];
            const StatusIcon = cfg.icon;
            const next = cancelado ? null : NEXT_STATUS[order.status];
            const isExpanded = expandedOrder === order.id;
            const tiempo = tiempoDe(order, ahora);

            return (
              <div
                key={order.id}
                className="rounded-2xl overflow-hidden transition-all duration-200"
                style={cancelado
                  ? { backgroundColor: 'color-mix(in srgb, var(--color-error) 8%, var(--color-card))', border: '1px solid color-mix(in srgb, var(--color-error) 55%, transparent)' }
                  : tiempo?.alerta
                    ? { backgroundColor: 'color-mix(in srgb, var(--color-error) 10%, var(--color-card))', border: '2px solid var(--color-error)', boxShadow: '0 0 0 3px color-mix(in srgb, var(--color-error) 20%, transparent)' }
                    : { backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}
              >
                {/* Order Header */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-5">
                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="font-bold" style={{ color: 'var(--color-text)' }}>#{order.orderNumber}</span>
                      <span className="font-medium" style={{ color: 'var(--color-text)' }}>{order.customerName}</span>
                      {order.tableNumber && (
                        <span className="px-2 py-0.5 rounded-md text-xs" style={{ backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)' }}>
                          Mesa {order.tableNumber}
                        </span>
                      )}
                      {order.origin === 'whatsapp' && (
                        <span className="flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium" style={{ backgroundColor: 'color-mix(in srgb, var(--color-success) 15%, transparent)', color: 'var(--color-success)' }}>
                          <MessageCircle className="w-3 h-3" />
                          WhatsApp · {order.deliveryType === 'domicilio' ? 'Domicilio' : 'Retiro'}
                        </span>
                      )}
                      <span
                        className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium"
                        style={{ backgroundColor: `color-mix(in srgb, ${cfg.color} 15%, transparent)`, color: cfg.color }}
                      >
                        <StatusIcon className="w-3 h-3" />
                        {cfg.label}
                      </span>
                    </div>

                    <p className="text-sm truncate" style={{ color: 'var(--color-text-muted)' }}>
                      {order.items.slice(0, 2).map((item, i) => (
                        <span key={item.id}>{i > 0 && ', '}{item.quantity}× {item.name}</span>
                      ))}
                      {order.items.length > 2 && <span> +{order.items.length - 2} más</span>}
                    </p>

                    <div className="flex items-center gap-3 mt-1.5">
                      <span className={`font-bold text-sm ${cancelado ? 'line-through' : ''}`} style={{ color: cancelado ? 'var(--color-error)' : 'var(--color-accent)' }}>${order.total.toFixed(2)}</span>
                      {cancelado ? (
                        <span className="text-xs" style={{ color: 'var(--color-error)' }}>No se cobra</span>
                      ) : porCobrarWhatsapp(order) && order.transferReceipt ? (
                        <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full" style={{ backgroundColor: 'color-mix(in srgb, var(--color-info) 15%, transparent)', color: 'var(--color-info)' }}>
                          <Smartphone className="w-3 h-3" />Transferencia por verificar
                        </span>
                      ) : porCobrarWhatsapp(order) ? (
                        <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full" style={{ backgroundColor: 'color-mix(in srgb, var(--color-warning) 15%, transparent)', color: 'var(--color-warning)' }}>
                          <DollarSign className="w-3 h-3" />Por cobrar
                        </span>
                      ) : order.paid && order.transferReceipt && order.paymentMethod === 'transfer' ? (
                        <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full" style={{ backgroundColor: 'color-mix(in srgb, var(--color-success) 15%, transparent)', color: 'var(--color-success)' }}
                          title={order.notes || 'Transferencia verificada'}>
                          <CheckCircle className="w-3 h-3" />Transferencia verificada
                        </span>
                      ) : (() => {
                        const pm = PAYMENT_CONFIG[order.paymentMethod] ?? PAYMENT_CONFIG['cash'];
                        const Icon = pm.icon;
                        return (
                          <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full" style={{ backgroundColor: `color-mix(in srgb, ${pm.color} 15%, transparent)`, color: pm.color }}>
                            <Icon className="w-3 h-3" />{pm.label}
                          </span>
                        );
                      })()}
                      <span className="text-xs" style={{ color: 'var(--color-text-muted)', opacity: 0.7 }}>{formatDate(order.createdAt)}</span>
                    </div>

                    {/* Tiempo estimado: cuenta regresiva; en rojo 5 min antes y si se atrasa */}
                    {(tiempo || puedeAgregarTiempo(order)) && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {tiempo && order.estimatedAt && (
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full ${tiempo.alerta ? 'animate-pulse' : ''}`}
                          style={tiempo.alerta
                            ? { backgroundColor: 'var(--color-error)', color: '#ffffff' }
                            : { backgroundColor: 'color-mix(in srgb, var(--color-info) 15%, transparent)', color: 'var(--color-info)' }}
                        >
                          {tiempo.alerta ? <AlertTriangle className="w-3.5 h-3.5" /> : <Timer className="w-3.5 h-3.5" />}
                          {tiempo.atrasado
                            ? `Atrasado ${-tiempo.restante} min`
                            : tiempo.alerta
                              ? `¡Faltan ${tiempo.restante} min!`
                              : `Faltan ${tiempo.restante} min`}
                          <span className="font-normal opacity-90">
                            · {order.deliveryType === 'domicilio' ? 'entrega' : 'listo'} {formatTime(order.estimatedAt)} ({order.estimatedMinutes} min{minutosAgregados(order) > 0 ? ` +${minutosAgregados(order)}` : ''})
                          </span>
                        </span>
                        )}

                        {/* Cocina (o caja) pide más tiempo para esta orden */}
                        {puedeAgregarTiempo(order) && (
                          tiempoAbierto === order.id ? (
                            <span className="inline-flex items-center gap-1">
                              {[5, 10, 15].map(m => (
                                <button
                                  key={m}
                                  onClick={() => agregarTiempo(order.id, m)}
                                  disabled={agregandoTiempo}
                                  className="text-xs font-semibold px-2.5 py-1 rounded-full transition-all hover:opacity-90 disabled:opacity-50"
                                  style={{ backgroundColor: 'var(--color-info)', color: '#ffffff' }}
                                >
                                  +{m} min
                                </button>
                              ))}
                              <button onClick={() => setTiempoAbierto(null)} className="hover:opacity-70 px-1" style={{ color: 'var(--color-text-muted)' }} title="Cancelar">
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </span>
                          ) : (
                            <button
                              onClick={() => { setTiempoAbierto(order.id); setErrorTiempo(''); }}
                              className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full transition-all hover:opacity-80"
                              style={{ border: '1px dashed var(--color-info)', color: 'var(--color-info)' }}
                            >
                              <Plus className="w-3 h-3" /> Más tiempo
                            </button>
                          )
                        )}
                        {errorTiempo && tiempoAbierto === order.id && (
                          <span className="text-xs" style={{ color: 'var(--color-error)' }}>{errorTiempo}</span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                      className="w-9 h-9 rounded-xl flex items-center justify-center transition-colors hover:opacity-80"
                      style={{ backgroundColor: 'var(--color-card-inner)' }}
                    >
                      <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} style={{ color: 'var(--color-text-muted)' }} />
                    </button>

                    {/* Cajero: orden pagada -> imprimir el comprobante para entregarlo en físico */}
                    {user?.role === 'cajero' && order.paid && !cancelado && (
                      <BotonImprimirComprobante
                        pedidoId={order.id}
                        invoice={order.invoice}
                        nombreCliente={order.customerName}
                        onGenerado={recargarPedidos}
                      />
                    )}

                    {porCobrarWhatsapp(order) && user?.role !== 'cocina' && (
                      <button
                        onClick={() => abrirCobro(order)}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold transition-all hover:opacity-90"
                        style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
                      >
                        <DollarSign className="w-3.5 h-3.5" /> {order.transferReceipt ? 'Verificar pago' : 'Cobrar'}
                      </button>
                    )}

                    {next && (user?.role !== 'cajero' || next === 'delivered') && (user?.role !== 'cocina' || next !== 'delivered') && (
                      <button
                        onClick={() => cambiarEstado(order, next)}
                        className="px-3 py-2 rounded-xl text-xs font-semibold transition-all hover:opacity-90"
                        style={{ backgroundColor: cfg.color, color: '#ffffff' }}
                      >
                        {NEXT_LABEL[order.status]}
                      </button>
                    )}

                    <button
                      onClick={() => handleDelete(order.id)}
                      className="w-9 h-9 rounded-xl flex items-center justify-center transition-all"
                      style={deleteConfirm === order.id
                        ? { backgroundColor: 'var(--color-error)', transform: 'scale(1.05)' }
                        : { backgroundColor: 'transparent' }
                      }
                    >
                      <Trash2 className="w-4 h-4" style={{ color: deleteConfirm === order.id ? '#ffffff' : 'var(--color-error)' }} />
                    </button>
                  </div>
                </div>

                {/* Expanded Detail */}
                {isExpanded && (
                  <div className="px-5 pb-5" style={{ borderTop: '1px solid var(--color-border)' }}>
                    {order.origin === 'whatsapp' && (
                      <div className="mt-4 p-3 rounded-xl space-y-1.5" style={{ backgroundColor: 'var(--color-card-inner)' }}>
                        {order.phone && (
                          <p className="flex items-center gap-2 text-sm" style={{ color: 'var(--color-text)' }}>
                            <Phone className="w-3.5 h-3.5" style={{ color: 'var(--color-text-muted)' }} />+{order.phone}
                          </p>
                        )}
                        <p className="flex items-start gap-2 text-sm" style={{ color: 'var(--color-text)' }}>
                          <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: 'var(--color-text-muted)' }} />
                          {order.deliveryType === 'domicilio' ? (order.address || 'Domicilio') : 'Retira en el local'}
                        </p>
                        {order.deliveryType === 'domicilio' && (
                          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>El repartidor coordina el envío y el pago con el cliente. El envío no está incluido en el total.</p>
                        )}
                      </div>
                    )}
                    <p className="text-xs font-medium uppercase tracking-wide mt-4 mb-3" style={{ color: 'var(--color-text-muted)' }}>Detalle del pedido</p>
                    <div className="space-y-2">
                      {order.items.map(item => (
                        <div key={item.id} className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2 min-w-0">
                            <span
                              className="text-xs font-bold w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5"
                              style={{ backgroundColor: 'color-mix(in srgb, var(--color-accent) 15%, transparent)', color: 'var(--color-accent)' }}
                            >
                              {item.quantity}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm" style={{ color: 'var(--color-text)' }}>{item.name}</p>
                              {item.customization && (
                                <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{item.customization}</p>
                              )}
                            </div>
                          </div>
                          <span className="text-sm shrink-0" style={{ color: 'var(--color-text-muted)' }}>${(item.price * item.quantity).toFixed(2)}</span>
                        </div>
                      ))}
                    </div>

                    {order.notes && (
                      <div className="mt-3 p-3 rounded-xl" style={{ backgroundColor: 'var(--color-card-inner)' }}>
                        <p className="text-xs font-medium mb-0.5" style={{ color: 'var(--color-text-muted)' }}>Nota:</p>
                        <p className="text-sm italic" style={{ color: 'var(--color-text-muted)' }}>{order.notes}</p>
                      </div>
                    )}

                    <div className="flex justify-between items-center mt-3 pt-3" style={{ borderTop: '1px solid var(--color-border)' }}>
                      <div className="flex items-center gap-2">
                        <span className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Total</span>
                        {(() => {
                          const pm = PAYMENT_CONFIG[order.paymentMethod] ?? PAYMENT_CONFIG['cash'];
                          const Icon = pm.icon;
                          return (
                            <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium" style={{ backgroundColor: `color-mix(in srgb, ${pm.color} 15%, transparent)`, color: pm.color }}>
                              <Icon className="w-3 h-3" />{pm.label}
                            </span>
                          );
                        })()}
                      </div>
                      <span className="font-bold text-lg" style={{ color: 'var(--color-accent)' }}>${order.total.toFixed(2)}</span>
                    </div>

                    {/* Status Progress */}
                    <div className="mt-4">
                      <p className="text-xs font-medium uppercase tracking-wide mb-3" style={{ color: 'var(--color-text-muted)' }}>Estado del pedido</p>
                      <div className="flex items-center gap-2">
                        {(['pending', 'preparing', 'ready', 'delivered'] as OrderStatus[]).map((s, i, arr) => {
                          const statuses: OrderStatus[] = ['pending', 'preparing', 'ready', 'delivered'];
                          const currentIdx = statuses.indexOf(order.status);
                          const thisIdx = statuses.indexOf(s);
                          const isDone = thisIdx <= currentIdx;
                          const cfg2 = STATUS_CONFIG[s];
                          return (
                            <div key={s} className="flex items-center gap-2 flex-1">
                              <div className="flex flex-col items-center gap-1">
                                <div
                                  className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
                                  style={{
                                    backgroundColor: isDone ? cfg2.color : 'var(--color-border)',
                                    color: isDone ? '#ffffff' : 'var(--color-text-muted)'
                                  }}
                                >
                                  {thisIdx < currentIdx ? '✓' : i + 1}
                                </div>
                                <p className="text-xs whitespace-nowrap" style={{ color: isDone ? cfg2.color : 'var(--color-text-muted)' }}>
                                  {cfg2.label}
                                </p>
                              </div>
                              {i < arr.length - 1 && (
                                <div
                                  className="h-0.5 flex-1 mb-4"
                                  style={{ backgroundColor: thisIdx < currentIdx ? 'var(--color-accent)' : 'var(--color-border)' }}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: cobrar pedido de WhatsApp al entregarlo */}
      {cobrarPedido && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => { if (!cobrando) { setCobrarPedido(null); cerrarComprobanteVista(); } }} />
          <div className="relative z-10 rounded-2xl w-full max-w-sm shadow-2xl p-5 space-y-4 max-h-[92vh] overflow-y-auto" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg" style={{ color: 'var(--color-text)' }}>
                {cobrarPedido.transferReceipt ? 'Verificar pago' : 'Cobrar pedido'} #{cobrarPedido.orderNumber}
              </h3>
              <button onClick={() => { setCobrarPedido(null); cerrarComprobanteVista(); }} disabled={cobrando} className="hover:opacity-70" style={{ color: 'var(--color-text-muted)' }}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm" style={{ color: 'var(--color-text-muted)' }}>{cobrarPedido.customerName}</span>
              <span className="font-bold text-xl" style={{ color: 'var(--color-accent)' }}>${cobrarPedido.total.toFixed(2)}</span>
            </div>

            {/* Comprobante de transferencia enviado por el cliente: verificar monto y cuenta */}
            {cobrarPedido.transferReceipt && (
              <div className="rounded-xl p-3 space-y-2" style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)' }}>
                <p className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                  Comprobante enviado por el cliente · revisa que el monto sea ${cobrarPedido.total.toFixed(2)} y la cuenta del local
                </p>
                {errorComprobante && (
                  <p className="text-xs flex items-center gap-2" style={{ color: 'var(--color-error)' }}>
                    {errorComprobante}
                    <button onClick={() => cargarComprobante(cobrarPedido.id)} className="underline font-semibold" style={{ color: 'var(--color-info)' }}>
                      Reintentar
                    </button>
                  </p>
                )}
                {!comprobanteVista && !errorComprobante && <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Cargando comprobante...</p>}
                {comprobanteVista && (comprobanteVista.tipo === 'application/pdf' ? (
                  <a href={comprobanteVista.url} target="_blank" rel="noreferrer" className="text-sm font-semibold underline" style={{ color: 'var(--color-info)' }}>
                    Abrir comprobante (PDF)
                  </a>
                ) : (
                  <a href={comprobanteVista.url} target="_blank" rel="noreferrer" title="Abrir en grande">
                    <img src={comprobanteVista.url} alt="Comprobante de transferencia" className="w-full max-h-72 object-contain rounded-lg" style={{ backgroundColor: '#fff' }} />
                  </a>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {([
                { value: 'efectivo' as const, label: 'Efectivo', icon: Banknote },
                { value: 'transferencia' as const, label: 'Transferencia', icon: Smartphone },
              ]).map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  onClick={() => setMetodoCobro(value)}
                  className="flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium transition-all"
                  style={metodoCobro === value
                    ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
                    : { backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  <Icon className="w-4 h-4" />{label}
                </button>
              ))}
            </div>
            {metodoCobro === 'efectivo' && (
              <div>
                <label className="text-xs font-medium" style={{ color: 'var(--color-text-muted)' }}>Monto recibido (opcional)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={montoRecibido}
                  onChange={e => setMontoRecibido(e.target.value)}
                  placeholder={cobrarPedido.total.toFixed(2)}
                  className="w-full mt-1 px-3 py-2.5 rounded-xl text-sm outline-none"
                  style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                {montoRecibido !== '' && Number(montoRecibido) >= cobrarPedido.total && (
                  <p className="text-sm mt-1" style={{ color: 'var(--color-success)' }}>Vuelto: ${(Number(montoRecibido) - cobrarPedido.total).toFixed(2)}</p>
                )}
              </div>
            )}
            <div>
              <label className="text-xs font-medium" style={{ color: 'var(--color-text-muted)' }}>Cédula o RUC para el comprobante (opcional)</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={13}
                value={identificacion}
                onChange={e => setIdentificacion(e.target.value.replace(/D/g, ''))}
                placeholder="Consumidor final"
                className="w-full mt-1 px-3 py-2.5 rounded-xl text-sm outline-none"
                style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
              />
              {cobrarPedido.phone && (
                <p className="text-xs mt-1 flex items-center gap-1" style={{ color: 'var(--color-text-muted)' }}>
                  <MessageCircle className="w-3 h-3" /> Se enviará el comprobante en PDF por WhatsApp
                </p>
              )}
            </div>
            {errorCobro && <p className="text-sm" style={{ color: 'var(--color-error)' }}>{errorCobro}</p>}
            <button
              onClick={confirmarCobro}
              disabled={cobrando}
              className="w-full py-3 rounded-xl font-semibold transition-all hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: cobrarPedido.transferReceipt && metodoCobro === 'transferencia' ? 'var(--color-success)' : 'var(--color-accent)', color: '#ffffff' }}
            >
              {cobrarPedido.transferReceipt && metodoCobro === 'transferencia'
                ? (cobrando ? 'Guardando verificación...' : `✓ Verificado · $${cobrarPedido.total.toFixed(2)}`)
                : (cobrando ? 'Cobrando...' : `Cobrar $${cobrarPedido.total.toFixed(2)}`)}
            </button>
          </div>
        </div>
      )}

      {/* Comprobante del cobro (la copia ya se envió por WhatsApp si correspondía) */}
      {facturaCobro && <ComprobanteModal factura={facturaCobro} onClose={() => setFacturaCobro(null)} />}
      {avisoCobro && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] max-w-md w-[calc(100%-2rem)] rounded-xl px-4 py-3 shadow-2xl flex items-start gap-2 text-sm"
          style={{ backgroundColor: 'var(--color-card)', border: `1px solid ${avisoCobro.ok ? 'var(--color-success)' : 'var(--color-warning)'}`, color: 'var(--color-text)' }}>
          <MessageCircle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: avisoCobro.ok ? 'var(--color-success)' : 'var(--color-warning)' }} />
          <span className="flex-1">{avisoCobro.texto}</span>
          <button onClick={() => setAvisoCobro(null)} className="hover:opacity-70" style={{ color: 'var(--color-text-muted)' }}><X className="w-4 h-4" /></button>
        </div>
      )}
    </div>
  );
}