import { useState, useMemo, useEffect, useRef } from 'react';
import { ShoppingCart, DollarSign, X, Check, Search, Plus, Minus, Banknote, Smartphone, FileText, CreditCard, CalendarClock, BellRing, UtensilsCrossed, Timer, ArrowLeftRight } from 'lucide-react';
import { api } from '../services/api';
import { useOrders, Order } from '../context/AppContext';
import { useMenuData } from '../hooks/useMenuData';
import { useLineasCalculo, useAjustes, ResumenFactura } from './ResumenFactura';
import { ComprobanteModal, FacturaData } from './ComprobanteModal';
import { DatosTransferencia } from './DatosTransferencia';
import { PagoTarjetaPaypal, ResultadoPagoTarjeta } from './PagoTarjetaPaypal';
import { calcularTotales } from '../utils/calculos';
import { MenuItem } from '../data/menu';
import { ReasignarReservaModal, ReservaParaReasignar, MesaParaReasignar } from './ReasignarReservaModal';


const TOTAL_MESAS = 7;

// Minutos que cocina agregó al cálculo inicial del pedido
const minutosAgregados = (o: Order) =>
  o.estimatedAt && o.estimatedMinutes
    ? Math.max(0, Math.round((o.estimatedAt.getTime() - o.createdAt.getTime()) / 60000) - o.estimatedMinutes)
    : 0;
// Un aviso por pedido y por cantidad de minutos: si cocina vuelve a agregar tiempo, aparece otra vez
const claveAviso = (o: Order) => `${o.id}:${minutosAgregados(o)}`;
const CLAVE_AVISADOS = 'cavalero_demoras_avisadas';
const horaCorta = (d: Date) => d.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });

// "Ding" breve con Web Audio (sin archivos de sonido). Si el navegador lo bloquea, no pasa nada.
function sonarAviso() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [880, 1320].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = f;
      osc.connect(gain);
      gain.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.18;
      gain.gain.setValueAtTime(0.25, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.start(t);
      osc.stop(t + 0.3);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {
    // sin audio disponible
  }
}
const SIN_PEDIDOS: never[] = [];

type MesaStatus = 'libre' | 'reservada' | 'ocupada' | 'porCobrar';

const STATUS_STYLE: Record<MesaStatus, { bg: string; label: string }> = {
  libre:     { bg: 'var(--color-success)', label: 'Disponible' },
  reservada: { bg: 'var(--color-info)',    label: 'Reservada' },
  ocupada:   { bg: 'var(--color-warning)', label: 'Ocupada' },
  porCobrar: { bg: 'var(--color-error)',   label: 'Por cobrar' },
};

// Reserva confirmada que aún no termina (la crea el asistente de WhatsApp)
type ReservaMesa = { id: number; nombreCliente: string; personas: number; fechaHora: string; duracionMin: number };
type MesaBD = { id: number; numero: number; capacidad: number; estado: 'disponible' | 'reservada' | 'ocupada'; reservas: ReservaMesa[] };

// "2026-11-16T09:00" -> "Mañana 09:00" / "Hoy 20:30" / "18/11 13:00"
const cuandoReserva = (fechaHora: string) => {
  const [fecha, hora] = fechaHora.split('T');
  const dia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const hoy = new Date();
  const manana = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1);
  if (fecha === dia(hoy)) return `Hoy ${hora}`;
  if (fecha === dia(manana)) return `Mañana ${hora}`;
  const [, mes, d] = fecha.split('-');
  return `${d}/${mes} ${hora}`;
};

type CartItem = {
  id: string;
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  customization: string;
};

type VariantModalState = {
  item: MenuItem;
  variants: Record<string, string>;
  qty: number;
};

export function TablesView() {
  const { orders, addOrder, cobrarMesa, recargarPedidos, updateOrderStatus } = useOrders();
  const menuCategories = useMenuData();
  const [mesaCobrar, setMesaCobrar] = useState<number | null>(null);
  const [mesaAgregar, setMesaAgregar] = useState<number | null>(null);

  // --- Estado del modal de "Agregar productos" ---
  const [activeCategory, setActiveCategory] = useState(menuCategories[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'transfer'>('cash');
  const [variantModal, setVariantModal] = useState<VariantModalState | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorAgregar, setErrorAgregar] = useState('');

  // --- Estado del modal de "Cobrar" ---
  const [metodoCobro, setMetodoCobro] = useState<'cash' | 'transfer' | 'card'>('cash');
  const [cobrando, setCobrando] = useState(false);
  const [errorCobro, setErrorCobro] = useState('');
  const [facturaCobro, setFacturaCobro] = useState<FacturaData | null>(null);

  // Avisos de tiempo extra que el mesero ya comunicó al cliente (se recuerdan en este navegador)
  const [avisados, setAvisados] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(CLAVE_AVISADOS) || '[]'); } catch { return []; }
  });

  // Estado de las mesas en la base (VW_estado_mesa) y sus próximas reservas
  const [mesasBD, setMesasBD] = useState<MesaBD[]>([]);
  const cargarMesas = () => api.listarMesas().then(setMesasBD).catch(() => {});
  useEffect(() => {
    const cargar = cargarMesas;
    cargar();
    const intervalo = setInterval(cargar, 15000); // las reservas llegan por WhatsApp
    return () => clearInterval(intervalo);
  }, []);

  const mesas = useMemo(() => {
    return Array.from({ length: TOTAL_MESAS }, (_, i) => {
      const numero = i + 1;
      const bd = mesasBD.find(m => m.numero === numero);
      const reservas = bd?.reservas ?? [];
      // La mesa sigue abierta mientras tenga pedidos sin cobrar (aunque ya estén entregados)
      const activas = orders.filter(o => o.tableNumber === numero && !o.paid && !o.cancelled);
      // Pedidos ya cobrados al tomarlos (pago anticipado) que cocina aún no entrega: la mesa sigue ocupada
      const prepagadasEnCurso = orders.some(o => o.tableNumber === numero && o.paid && !o.cancelled && o.status !== 'delivered');
      let status: MesaStatus = 'libre';
      if (activas.length > 0) {
        status = activas.every(o => o.status === 'ready' || o.status === 'delivered') ? 'porCobrar' : 'ocupada';
      } else if (prepagadasEnCurso) {
        status = 'ocupada';
      } else if (bd?.estado === 'reservada') {
        // la reserva está en curso o empieza en los próximos 60 minutos
        status = 'reservada';
      }
      const total = activas.reduce((s, o) => s + o.total, 0);
      // Pedidos que cocina marcó como "Listo": el mesero debe servirlos
      const listos = orders.filter(o => o.tableNumber === numero && !o.cancelled && o.status === 'ready');
      // Pedidos a los que cocina agregó tiempo y el mesero aún no avisó al cliente
      const demorados = orders.filter(o =>
        o.tableNumber === numero && !o.cancelled && (o.status === 'pending' || o.status === 'preparing') &&
        minutosAgregados(o) > 0 && !avisados.includes(claveAviso(o)));
      return { numero, status, activas, total, reservas, listos, demorados };
    });
  }, [orders, mesasBD, avisados]);

  const demoras = useMemo(() => mesas.flatMap(m => m.demorados.map(o => ({ mesa: m.numero, order: o }))), [mesas]);

  // Sonido también cuando cocina agrega tiempo a un pedido de mesa
  const demorasVistas = useRef<Set<string> | null>(null);
  useEffect(() => {
    const claves = new Set(demoras.map(d => claveAviso(d.order)));
    if (demorasVistas.current && [...claves].some(c => !demorasVistas.current!.has(c))) sonarAviso();
    demorasVistas.current = claves;
  }, [demoras]);

  const marcarAvisado = (o: Order) => {
    const nuevos = [...avisados, claveAviso(o)].slice(-200);
    setAvisados(nuevos);
    try { localStorage.setItem(CLAVE_AVISADOS, JSON.stringify(nuevos)); } catch { /* sin almacenamiento */ }
  };

  // Aviso al mesero: todos los pedidos de mesa listos para servir
  const listosParaServir = useMemo(() => mesas.flatMap(m => m.listos.map(o => ({ mesa: m.numero, order: o }))), [mesas]);

  // Sonido corto cuando aparece un pedido listo nuevo (el navegador puede bloquearlo hasta
  // que el usuario haga clic en la página; el aviso visual se muestra igual)
  const listosVistos = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(listosParaServir.map(l => l.order.id));
    if (listosVistos.current) {
      const hayNuevo = [...ids].some(id => !listosVistos.current!.has(id));
      if (hayNuevo) sonarAviso();
    }
    listosVistos.current = ids;
  }, [listosParaServir]);

  // --- Cambiar la mesa de una reserva (se avisa al cliente por WhatsApp) ---
  const [reservaReasignar, setReservaReasignar] = useState<ReservaParaReasignar | null>(null);
  const [mesasExpandidas, setMesasExpandidas] = useState<number[]>([]);
  const mesasParaReasignar: MesaParaReasignar[] = useMemo(() => mesasBD.map(m => {
    const vista = mesas.find(x => x.numero === m.numero);
    return {
      id: m.id, numero: m.numero, capacidad: m.capacidad, reservas: m.reservas,
      ocupadaAhora: vista ? vista.status === 'ocupada' || vista.status === 'porCobrar' : m.estado === 'ocupada',
    };
  }), [mesasBD, mesas]);

  const marcarServido = (id: string) => updateOrderStatus(id, 'delivered');

  const mesaSeleccionada = mesas.find(m => m.numero === mesaCobrar);

  // Productos de la mesa que se está cobrando y su cálculo (descuento, propina, IVA, vuelto)
  const pedidosMesa = mesaSeleccionada?.activas ?? SIN_PEDIDOS;
  const itemsCobro = useMemo(() => pedidosMesa.flatMap(o => o.items), [pedidosMesa]);
  const lineasCobro = useLineasCalculo(itemsCobro);
  const ajustesCobro = useAjustes(lineasCobro, metodoCobro === 'cash');

  const abrirCobro = (numero: number) => {
    const mesa = mesas.find(m => m.numero === numero);
    const todasTransferencia = !!mesa && mesa.activas.length > 0 && mesa.activas.every(o => o.paymentMethod === 'transfer');
    setMetodoCobro(todasTransferencia ? 'transfer' : 'cash');
    ajustesCobro.reset();
    setErrorCobro('');
    setFacturaCobro(null);
    setMesaCobrar(numero);
  };

  const cerrarCobro = () => {
    setMesaCobrar(null);
    setFacturaCobro(null);
  };

  const handleCobrar = async (conFactura = false) => {
    if (metodoCobro === 'card') return; // la tarjeta se cobra con su propio botón (PayPal)
    if (!mesaSeleccionada || cobrando || pedidosMesa.length === 0 || ajustesCobro.error) return;
    if (conFactura && !ajustesCobro.identificacionValida) return;
    if (metodoCobro === 'cash' && ajustesCobro.vuelto !== null && ajustesCobro.vuelto < 0) {
      setErrorCobro('El monto recibido no alcanza para cubrir el total.');
      return;
    }
    setErrorCobro('');
    setCobrando(true);
    const extra = ajustesCobro.paraPedido();
    const r = await cobrarMesa({
      pedidoIds: pedidosMesa.map(o => o.id),
      metodoPago: metodoCobro === 'cash' ? 'efectivo' : 'transferencia',
      descuento: { tipo: extra.discount.type, valor: extra.discount.value },
      propina: extra.tip,
      montoRecibido: extra.amountReceived,
      nombreCliente: pedidosMesa[0]?.customerName,
      identificacion: ajustesCobro.identificacion.trim(),
      conFactura,
    });
    setCobrando(false);
    if (r.error) {
      setErrorCobro(r.error);
      return;
    }
    if (conFactura && r.factura) {
      setFacturaCobro(r.factura as FacturaData); // la mesa se cierra al cerrar el comprobante
      return;
    }
    if (conFactura && r.aviso) {
      setErrorCobro(r.aviso);
      return;
    }
    cerrarCobro();
  };

  // El pago con tarjeta ya lo registró el servidor: se actualizan los pedidos y se muestra el comprobante
  const alPagarConTarjeta = async (r: ResultadoPagoTarjeta) => {
    if (r.factura) {
      setFacturaCobro(r.factura as FacturaData); // la mesa se cierra al cerrar el comprobante
    } else if (r.aviso) {
      setErrorCobro(r.aviso);
    }
    await recargarPedidos();
    if (!r.factura && !r.aviso) cerrarCobro();
  };

  const currentCat = useMemo(() => menuCategories.find(c => c.id === activeCategory) ?? menuCategories[0], [activeCategory, menuCategories]);

  const displayItems = useMemo(() => {
    if (!currentCat) return [];
    if (!search) return currentCat.items;
    const q = search.toLowerCase();
    return menuCategories.flatMap(c => c.items).filter(i =>
      i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q)
    );
  }, [search, currentCat, menuCategories]);

  // Total del carrito con IVA (el descuento y la propina se aplican al cobrar la mesa)
  const lineasCarrito = useLineasCalculo(cart);
  const totalCarrito = useMemo(() => {
    const r = calcularTotales({ lineas: lineasCarrito });
    return 'error' in r ? 0 : r.total;
  }, [lineasCarrito]);

  const getRecargo = (variants: Record<string, string>): number => {
    let recargo = 0;
    const masa = variants['Masa'];
    if (masa === 'Mixta') recargo += 0.25;
    if (masa === 'Maduro') recargo += 0.50;
    const presentacion = variants['Presentación'];
    if (presentacion === 'Para llevar') recargo += 0.25;
    return recargo;
  };

  const openVariantModal = (item: MenuItem) => {
    if (item.variants?.length) {
      const defaults: Record<string, string> = {};
      item.variants.forEach(v => { defaults[v.label] = v.options[0]; });
      setVariantModal({ item, variants: defaults, qty: 1 });
    } else {
      addToCart(item, {}, 1);
    }
  };

  const addToCart = (item: MenuItem, variants: Record<string, string>, qty: number) => {
    const recargo = getRecargo(variants);
    const precioFinal = Math.round((item.price + recargo) * 100) / 100;
    const customization = Object.entries(variants).map(([k, v]) => `${k}: ${v}`).join(', ');
    const cartId = `${item.id}__${customization}`;
    setCart(prev => {
      const existing = prev.find(ci => ci.id === cartId);
      if (existing) return prev.map(ci => ci.id === cartId ? { ...ci, quantity: ci.quantity + qty } : ci);
      return [...prev, { id: cartId, menuItemId: item.id, name: item.name, price: precioFinal, quantity: qty, customization }];
    });
    setVariantModal(null);
  };

  const adjustQty = (id: string, delta: number) => {
    setCart(prev => prev.map(ci => ci.id === id ? { ...ci, quantity: Math.max(0, ci.quantity + delta) } : ci).filter(ci => ci.quantity > 0));
  };

  const abrirModalAgregar = (numero: number) => {
    setMesaAgregar(numero);
    setCart([]);
    setCustomerName('');
    setPaymentMethod('cash');
    setErrorAgregar('');
    setSearch('');
    setActiveCategory(menuCategories[0]?.id ?? '');
  };

  const cerrarModalAgregar = () => setMesaAgregar(null);

  const confirmarAgregar = async () => {
    if (!mesaAgregar || !cart.length || guardando) return;
    setErrorAgregar('');
    setGuardando(true);
    const creada = await addOrder({
      customerName: customerName.trim() || `Mesa ${mesaAgregar}`,
      tableNumber: mesaAgregar,
      items: cart.map(ci => ({ id: ci.id, menuItemId: ci.menuItemId, name: ci.name, price: ci.price, quantity: ci.quantity, customization: ci.customization })),
      total: totalCarrito,
      status: 'pending',
      paymentMethod,
      notes: '',
    });
    setGuardando(false);
    if (!creada) {
      setErrorAgregar('No se pudo guardar el pedido. Intenta de nuevo.');
      return;
    }
    cerrarModalAgregar();
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto overflow-x-hidden">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold" style={{ color: 'var(--color-text)' }}>Mapa de Mesas</h1>
        <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>{TOTAL_MESAS} mesas en total</p>
      </div>

      {/* Leyenda */}
      <div className="flex flex-wrap gap-4 text-sm">
        {(Object.keys(STATUS_STYLE) as MesaStatus[]).map(key => (
          <div key={key} className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full" style={{ backgroundColor: STATUS_STYLE[key].bg }} />
            <span style={{ color: 'var(--color-text-muted)' }}>{STATUS_STYLE[key].label}</span>
          </div>
        ))}
      </div>

      {/* Aviso general al mesero: cocina agregó tiempo a pedidos de mesa */}
      {demoras.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl px-4 py-3"
          style={{ backgroundColor: 'color-mix(in srgb, var(--color-warning) 15%, transparent)', border: '1px solid var(--color-warning)' }}>
          <Timer className="w-5 h-5 shrink-0 mt-0.5 animate-pulse" style={{ color: 'var(--color-warning)' }} />
          <div className="text-sm" style={{ color: 'var(--color-warning)' }}>
            <p className="font-semibold">Cocina necesita más tiempo · avisa al cliente</p>
            <p className="opacity-90">
              {demoras.map(d => `Mesa ${d.mesa}: +${minutosAgregados(d.order)} min (listo ${horaCorta(d.order.estimatedAt!)})`).join(' · ')}
            </p>
          </div>
        </div>
      )}

      {/* Aviso general al mesero: pedidos listos en cocina */}
      {listosParaServir.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl px-4 py-3"
          style={{ backgroundColor: 'color-mix(in srgb, var(--color-success) 15%, transparent)', border: '1px solid var(--color-success)' }}>
          <BellRing className="w-5 h-5 shrink-0 mt-0.5 animate-bounce" style={{ color: 'var(--color-success)' }} />
          <div className="text-sm" style={{ color: 'var(--color-success)' }}>
            <p className="font-semibold">
              {listosParaServir.length === 1 ? '¡Hay 1 pedido listo para servir!' : `¡Hay ${listosParaServir.length} pedidos listos para servir!`}
            </p>
            <p className="opacity-90">{listosParaServir.map(l => `Mesa ${l.mesa} (#${l.order.orderNumber})`).join(' · ')}</p>
          </div>
        </div>
      )}

      {/* Grid de mesas */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {mesas.map(mesa => {
          const style = STATUS_STYLE[mesa.status];
          const hayListos = mesa.listos.length > 0;
          return (
            <div key={mesa.numero} className="rounded-2xl p-4 flex flex-col items-center gap-2"
              style={hayListos
                ? { backgroundColor: 'color-mix(in srgb, var(--color-success) 10%, var(--color-card))', border: '2px solid var(--color-success)', boxShadow: '0 0 0 3px color-mix(in srgb, var(--color-success) 25%, transparent)' }
                : { backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
              <div className="w-14 h-14 rounded-2xl flex items-center justify-center text-white font-bold text-lg" style={{ backgroundColor: style.bg }}>
                {mesa.numero}
              </div>
              <p className="font-semibold" style={{ color: 'var(--color-text)' }}>Mesa {mesa.numero}</p>
              <p className="text-xs" style={{ color: style.bg }}>{style.label}</p>
              {mesa.activas.length > 0 && (
                <p className="text-sm font-bold" style={{ color: 'var(--color-accent)' }}>${mesa.total.toFixed(2)}</p>
              )}

              {/* Cocina agregó tiempo: el mesero se lo comunica al cliente y marca "Avisado" */}
              {mesa.demorados.map(o => (
                <div key={`demora-${o.id}`} className="w-full rounded-xl p-2.5 space-y-1.5"
                  style={{ backgroundColor: 'color-mix(in srgb, var(--color-warning) 18%, transparent)', border: '1px solid var(--color-warning)' }}>
                  <p className="flex items-center gap-1.5 text-xs font-bold animate-pulse" style={{ color: 'var(--color-warning)' }}>
                    <Timer className="w-3.5 h-3.5" /> Pedido #{o.orderNumber}: +{minutosAgregados(o)} min
                  </p>
                  <p className="text-[11px] leading-snug" style={{ color: 'var(--color-text)' }}>
                    Cocina necesita más tiempo. Nuevo tiempo: listo aprox. a las <span className="font-semibold">{horaCorta(o.estimatedAt!)}</span>. Comunícalo al cliente.
                  </p>
                  <button
                    onClick={() => marcarAvisado(o)}
                    className="w-full flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-semibold transition-all hover:opacity-90"
                    style={{ backgroundColor: 'var(--color-warning)', color: '#ffffff' }}
                  >
                    <Check className="w-3.5 h-3.5" /> Cliente avisado
                  </button>
                </div>
              ))}

              {/* Pedido listo en cocina: el mesero lo sirve y lo marca como servido */}
              {mesa.listos.map(o => (
                <div key={o.id} className="w-full rounded-xl p-2.5 space-y-1.5"
                  style={{ backgroundColor: 'color-mix(in srgb, var(--color-success) 18%, transparent)', border: '1px solid var(--color-success)' }}>
                  <p className="flex items-center gap-1.5 text-xs font-bold animate-pulse" style={{ color: 'var(--color-success)' }}>
                    <UtensilsCrossed className="w-3.5 h-3.5" /> ¡Pedido #{o.orderNumber} listo para servir!
                  </p>
                  <p className="text-[11px] leading-snug" style={{ color: 'var(--color-text)' }}>
                    {o.items.map(it => `${it.quantity}× ${it.name}`).join(', ')}
                  </p>
                  <button
                    onClick={() => marcarServido(o.id)}
                    className="w-full flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-semibold transition-all hover:opacity-90"
                    style={{ backgroundColor: 'var(--color-success)', color: '#ffffff' }}
                  >
                    <Check className="w-3.5 h-3.5" /> Servido
                  </button>
                </div>
              ))}
              {mesa.reservas.length > 0 && (
                <div className="w-full space-y-1">
                  {(mesasExpandidas.includes(mesa.numero) ? mesa.reservas : mesa.reservas.slice(0, 2)).map(r => (
                    <div key={r.id} className="rounded-lg px-2 py-1.5 text-xs space-y-1" style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)' }}>
                      <div className="flex items-start gap-1.5">
                        <CalendarClock className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: 'var(--color-info)' }} />
                        <span className="min-w-0" style={{ color: 'var(--color-text)' }}>
                          <span className="font-semibold">{cuandoReserva(r.fechaHora)}</span>
                          <span style={{ color: 'var(--color-text-muted)' }}> · {r.nombreCliente} · {r.personas} pers.</span>
                        </span>
                      </div>
                      <button
                        onClick={() => setReservaReasignar({ ...r, mesaActual: mesa.numero })}
                        className="w-full flex items-center justify-center gap-1 py-1 rounded-md text-[11px] font-semibold transition-all hover:opacity-90"
                        style={{ color: 'var(--color-info)', border: '1px solid var(--color-info)' }}
                      >
                        <ArrowLeftRight className="w-3 h-3" /> Cambiar mesa
                      </button>
                    </div>
                  ))}
                  {mesa.reservas.length > 2 && (
                    <button
                      onClick={() => setMesasExpandidas(xs => xs.includes(mesa.numero) ? xs.filter(n => n !== mesa.numero) : [...xs, mesa.numero])}
                      className="w-full text-[11px] text-center underline"
                      style={{ color: 'var(--color-text-muted)' }}
                    >
                      {mesasExpandidas.includes(mesa.numero) ? 'Ver menos' : `+${mesa.reservas.length - 2} reserva(s) más`}
                    </button>
                  )}
                </div>
              )}

              <div className="flex gap-2 w-full mt-1">
                <button
                  onClick={() => abrirModalAgregar(mesa.numero)}
                  className="flex-1 flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-medium transition-all hover:opacity-90"
                  style={{ backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  <ShoppingCart className="w-3.5 h-3.5" /> Agregar
                </button>
                {mesa.activas.length > 0 && (
                  <button
                    onClick={() => abrirCobro(mesa.numero)}
                    className="flex-1 flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold transition-all hover:opacity-90"
                    style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
                  >
                    <DollarSign className="w-3.5 h-3.5" /> Cobrar
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal: Cobrar mesa (efectivo, transferencia o tarjeta) */}
      {mesaSeleccionada && !facturaCobro && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={cerrarCobro} />
          <div className="relative z-10 rounded-2xl w-full max-w-md shadow-2xl flex flex-col max-h-[92vh]" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--color-border)' }}>
              <h3 className="font-bold text-lg" style={{ color: 'var(--color-text)' }}>Mesa {mesaSeleccionada.numero} — Cobrar</h3>
              <button onClick={cerrarCobro} className="hover:opacity-70" style={{ color: 'var(--color-text-muted)' }}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-4 overflow-y-auto space-y-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide mb-2" style={{ color: 'var(--color-text-muted)' }}>Productos consumidos</p>
                <div className="space-y-1.5 max-h-36 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {pedidosMesa.length === 0 && (
                    <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>No hay pedidos por cobrar en esta mesa.</p>
                  )}
                  {itemsCobro.map((item, i) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <div>
                        <p style={{ color: 'var(--color-text)' }}>{item.quantity}× {item.name}</p>
                        {item.customization && <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{item.customization}</p>}
                      </div>
                      <span style={{ color: 'var(--color-text-muted)' }}>${(item.price * item.quantity).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Forma de pago */}
              <div className="grid grid-cols-3 gap-2">
                {([
                  { value: 'cash' as const,     label: 'Efectivo',      icon: Banknote },
                  { value: 'transfer' as const, label: 'Transferencia', icon: Smartphone },
                  { value: 'card' as const,     label: 'Tarjeta',       icon: CreditCard },
                ]).map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setMetodoCobro(value)}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-all"
                    style={metodoCobro === value
                      ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
                      : { backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </button>
                ))}
              </div>

              {metodoCobro === 'transfer' && <DatosTransferencia total={ajustesCobro.totales.total} />}

              <ResumenFactura
                a={ajustesCobro}
                efectivo={metodoCobro === 'cash'}
                hayItems={pedidosMesa.length > 0}
              />

              {metodoCobro === 'card' && pedidosMesa.length > 0 && (
                <PagoTarjetaPaypal
                  pedidoIds={pedidosMesa.map(o => o.id)}
                  descuento={{ tipo: ajustesCobro.paraPedido().discount.type, valor: ajustesCobro.paraPedido().discount.value }}
                  propina={ajustesCobro.paraPedido().tip}
                  nombreCliente={pedidosMesa[0]?.customerName}
                  identificacion={ajustesCobro.identificacion.trim()}
                  conFactura
                  deshabilitado={!!ajustesCobro.error || !ajustesCobro.identificacionValida}
                  textoBoton={`Cobrar $${ajustesCobro.totales.total.toFixed(2)} con tarjeta y generar comprobante`}
                  onExito={alPagarConTarjeta}
                />
              )}
            </div>

            <div className="px-5 py-4 space-y-3" style={{ borderTop: '1px solid var(--color-border)' }}>
              {errorCobro && (
                <p className="text-sm rounded-xl px-3 py-2" style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}>{errorCobro}</p>
              )}
              <div className="flex gap-3">
                <button
                  onClick={cerrarCobro}
                  className="flex-1 py-2.5 rounded-xl font-semibold text-sm"
                  style={{ backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)' }}
                >
                  Cancelar
                </button>
                {metodoCobro !== 'card' && (
                <button
                  onClick={() => handleCobrar(true)}
                  disabled={cobrando || pedidosMesa.length === 0 || !!ajustesCobro.error || !ajustesCobro.identificacionValida}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl font-semibold text-sm hover:opacity-90 disabled:opacity-40"
                  style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
                >
                  <FileText className="w-4 h-4" />
                  {cobrando ? 'Cobrando...' : 'Confirmar y generar comprobante'}
                </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Comprobante de la mesa cobrada */}
      {facturaCobro && <ComprobanteModal factura={facturaCobro} onClose={cerrarCobro} />}

      {/* Modal: Agregar Productos */}
      {mesaAgregar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={cerrarModalAgregar} />
          <div className="relative z-10 rounded-2xl w-full max-w-3xl min-w-0 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-center justify-between gap-3 p-4 sm:p-5" style={{ borderBottom: '1px solid var(--color-border)' }}>
              <h3 className="font-bold text-base sm:text-lg min-w-0" style={{ color: 'var(--color-text)' }}>Mesa {mesaAgregar} — Agregar Productos</h3>
              <button onClick={cerrarModalAgregar} className="hover:opacity-70 shrink-0" style={{ color: 'var(--color-text-muted)' }}>
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* grid-cols-1 + min-w-0: en el celular todo mide lo que la pantalla (sin desplazamiento lateral) */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
              {/* Menú */}
              <div className="space-y-3 min-w-0">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: 'var(--color-text-muted)' }} />
                  <input
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Buscar producto..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl text-sm outline-none"
                    style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                  />
                </div>

                {!search && (
                  <div className="flex flex-wrap gap-2">
                    {menuCategories.map(cat => (
                      <button
                        key={cat.id}
                        onClick={() => setActiveCategory(cat.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap"
                        style={activeCategory === cat.id
                          ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
                          : { backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}
                      >
                        {cat.emoji} {cat.name}
                      </button>
                    ))}
                  </div>
                )}

                {/* En el celular la lista no tiene su propio desplazamiento: se desplaza todo el modal */}
                <div className="space-y-2 md:max-h-72 md:overflow-y-auto">
                  {displayItems.map(item => (
                    <button
                      key={item.id}
                      onClick={() => openVariantModal(item)}
                      className="w-full flex items-center justify-between p-3 rounded-xl text-left transition-all hover:opacity-90"
                      style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)' }}
                    >
                      <div className="min-w-0 pr-2">
                        <p className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>{item.name}</p>
                        <p className="text-xs font-bold" style={{ color: 'var(--color-accent)' }}>${item.price.toFixed(2)}</p>
                      </div>
                      <Plus className="w-4 h-4 shrink-0" style={{ color: 'var(--color-accent)' }} />
                    </button>
                  ))}
                </div>
              </div>

              {/* Carrito */}
              <div className="space-y-3 min-w-0">
                <input
                    type="text"
                    value={customerName}
                    onChange={e => setCustomerName(e.target.value)}
                    placeholder="Nombre del cliente (opcional)"
                    className="w-full px-3 py-2 rounded-xl text-sm outline-none"
                    style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    />

                    <div className="grid grid-cols-2 gap-2">
                    {([
                        { value: 'cash' as const,     label: 'Efectivo',      icon: Banknote },
                        { value: 'transfer' as const, label: 'Transferencia', icon: Smartphone },
                    ]).map(({ value, label, icon: Icon }) => (
                        <button
                        key={value}
                        type="button"
                        onClick={() => setPaymentMethod(value)}
                        className="flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-all"
                        style={paymentMethod === value
                            ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
                            : { backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }
                        }
                        >
                        <Icon className="w-3.5 h-3.5" />
                        {label}
                        </button>
                    ))}
                    </div>



                {cart.length === 0 ? (
                  <p className="text-sm text-center py-8" style={{ color: 'var(--color-text-muted)' }}>Agrega productos del menú</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {cart.map(ci => (
                      <div key={ci.id} className="flex items-center justify-between text-sm pb-2" style={{ borderBottom: '1px solid var(--color-border)' }}>
                        <div className="min-w-0">
                          <p style={{ color: 'var(--color-text)' }}>{ci.name}</p>
                          {ci.customization && <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{ci.customization}</p>}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button onClick={() => adjustQty(ci.id, -1)} className="w-6 h-6 rounded flex items-center justify-center" style={{ backgroundColor: 'var(--color-border)' }}>
                            <Minus className="w-3 h-3" style={{ color: 'var(--color-text)' }} />
                          </button>
                          <span style={{ color: 'var(--color-text)' }}>{ci.quantity}</span>
                          <button onClick={() => adjustQty(ci.id, 1)} className="w-6 h-6 rounded flex items-center justify-center" style={{ backgroundColor: 'var(--color-accent)' }}>
                            <Plus className="w-3 h-3 text-white" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {cart.length > 0 && (
                  <div className="flex justify-between items-center pt-1" style={{ borderTop: '1px solid var(--color-border)' }}>
                    <span className="font-semibold" style={{ color: 'var(--color-text)' }}>Total</span>
                    <span className="font-bold text-lg" style={{ color: 'var(--color-accent)' }}>${totalCarrito.toFixed(2)}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 sm:p-5" style={{ borderTop: '1px solid var(--color-border)' }}>
              {errorAgregar && (
                <p className="text-sm rounded-xl px-3 py-2 mb-3" style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}>{errorAgregar}</p>
              )}
              <button
                onClick={confirmarAgregar}
                disabled={!cart.length || guardando}
                className="w-full py-3 rounded-xl font-semibold text-sm transition-all hover:opacity-90 disabled:opacity-40"
                style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
              >
                {guardando ? 'Guardando...' : `Agregar a Mesa ${mesaAgregar} · $${totalCarrito.toFixed(2)}`}
              </button>
            </div>

            {/* Modal de variantes (Masa, Relleno, etc.) */}
            {variantModal && (
              <div className="absolute inset-0 z-10 flex items-center justify-center p-4 rounded-2xl" style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}>
                <div className="rounded-2xl p-5 w-full max-w-sm" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
                  <div className="flex items-start justify-between mb-4">
                    <p className="font-bold" style={{ color: 'var(--color-text)' }}>{variantModal.item.name}</p>
                    <button onClick={() => setVariantModal(null)} style={{ color: 'var(--color-text-muted)' }}>
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="space-y-3">
                    {variantModal.item.variants?.map(variant => (
                      <div key={variant.label}>
                        <p className="text-sm font-medium mb-1.5" style={{ color: 'var(--color-text-muted)' }}>{variant.label}</p>
                        <div className="flex flex-wrap gap-2">
                          {variant.options.map(opt => (
                            <button
                              key={opt}
                              onClick={() => setVariantModal(m => m ? { ...m, variants: { ...m.variants, [variant.label]: opt } } : null)}
                              className="px-3 py-1.5 rounded-lg text-xs font-medium"
                              style={variantModal.variants[variant.label] === opt
                                ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
                                : { backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={() => addToCart(variantModal.item, variantModal.variants, variantModal.qty)}
                    className="w-full mt-4 py-2.5 rounded-xl font-semibold text-sm"
                    style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
                  >
                    Agregar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Modal: cambiar la mesa de una reserva */}
      {reservaReasignar && (
        <ReasignarReservaModal
          reserva={reservaReasignar}
          mesas={mesasParaReasignar}
          onClose={() => setReservaReasignar(null)}
          onReasignada={cargarMesas}
        />
      )}
    </div>
  );
}