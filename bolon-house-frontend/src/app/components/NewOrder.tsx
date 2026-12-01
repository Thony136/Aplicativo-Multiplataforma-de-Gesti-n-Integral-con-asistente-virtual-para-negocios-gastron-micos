import { useState, useMemo, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { Search, Plus, Minus, X, ShoppingCart, Check, Banknote, Smartphone, CreditCard } from 'lucide-react';
import { MenuItem } from '../data/menu';
import { useMenuData } from '../hooks/useMenuData';
import { useOrders, useAuth, PaymentMethod } from '../context/AppContext';
import { api } from '../services/api';
import { useLineasCalculo, useAjustes, ResumenFactura } from './ResumenFactura';
import { ComprobanteModal, FacturaData } from './ComprobanteModal';
import { PagoTarjetaPaypal, ResultadoPagoTarjeta } from './PagoTarjetaPaypal';
import { DatosTransferencia } from './DatosTransferencia';


type CartItem = {
  id: string;
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  customization: string;
};

type ModalState = {
  item: MenuItem;
  variants: Record<string, string>;
  qty: number;
};

export function NewOrder() {
  const { addOrder, recargarPedidos, cobrarMesa } = useOrders();
  const { user } = useAuth();
  const navigate = useNavigate();
  const menuCategories = useMenuData();

  const [activeCategory, setActiveCategory] = useState(menuCategories[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerName, setCustomerName] = useState('');
   const location = useLocation();
  const presetTable = (location.state as { presetTable?: number } | null)?.presetTable;
  const [tableNumber, setTableNumber] = useState(presetTable ? String(presetTable) : '');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [modal, setModal] = useState<ModalState | null>(null);
  const [success, setSuccess] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [pedidoCreadoId, setPedidoCreadoId] = useState<string | null>(null); // si la factura falla, se reintenta sin duplicar el pedido
  const [factura, setFactura] = useState<FacturaData | null>(null);
  const [mostrarComprobante, setMostrarComprobante] = useState(false); // cerrar el comprobante no termina la orden
  const [pagoTarjeta, setPagoTarjeta] = useState<ResultadoPagoTarjeta | null>(null); // pago con tarjeta aprobado
 

  const currentCat = useMemo(() => menuCategories.find(c => c.id === activeCategory) ?? menuCategories[0], [activeCategory, menuCategories]);

  const displayItems = useMemo(() => {
    if (!currentCat) return [];
    if (!search) return currentCat.items;
    const q = search.toLowerCase();
    return menuCategories.flatMap(c => c.items).filter(i =>
      i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q)
    );
  }, [search, currentCat, menuCategories]);

  const cartCount = useMemo(() => cart.reduce((s, i) => s + i.quantity, 0), [cart]);

  // Celular: la barra "Ver pedido" se oculta mientras la seccion del pedido esta en pantalla
  const [pedidoVisible, setPedidoVisible] = useState(false);
  useEffect(() => {
    const el = document.getElementById('pedido-actual');
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(([e]) => setPedidoVisible(e.isIntersecting), { threshold: 0.05 });
    obs.observe(el);
    return () => obs.disconnect();
  }, [cartCount > 0]);

  // Descuento, propina, IVA, total y vuelto (el servidor vuelve a calcular todo al guardar)
  const lineas = useLineasCalculo(cart);
  const ajustes = useAjustes(lineas, paymentMethod === 'cash');
  const totales = ajustes.totales;

  const getRecargo = (variants: Record<string, string>): number => {
    let recargo = 0;
    const masa = variants['Masa'];
    if (masa === 'Mixta') recargo += 0.25;
    if (masa === 'Maduro') recargo += 0.50;

    const presentacion = variants['Presentación'];
    if (presentacion === 'Para llevar') recargo += 0.25;

    return recargo;
  };

  const openModal = (item: MenuItem) => {
    if (pedidoCreadoId) return;
    if (item.variants?.length) {
      const defaults: Record<string, string> = {};
      item.variants.forEach(v => { defaults[v.label] = v.options[0]; });
      setModal({ item, variants: defaults, qty: 1 });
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
      if (existing) {
        return prev.map(ci => ci.id === cartId ? { ...ci, quantity: ci.quantity + qty } : ci);
      }
      return [...prev, { id: cartId, menuItemId: item.id, name: item.name, price: precioFinal, quantity: qty, customization }];
    });
    setModal(null);
  };

  const adjustQty = (id: string, delta: number) => {
    setCart(prev => prev.map(ci => ci.id === id ? { ...ci, quantity: Math.max(0, ci.quantity + delta) } : ci).filter(ci => ci.quantity > 0));
  };

  const updatePrice = (id: string, value: string) => {
    const parsed = parseFloat(value);
    setCart(prev => prev.map(ci => ci.id === id ? { ...ci, price: isNaN(parsed) || parsed < 0 ? ci.price : parsed } : ci));
  };

  const finalizar = () => {
    setPedidoCreadoId(null);
    setFactura(null);
    setMostrarComprobante(false);
    setPagoTarjeta(null);
    setSuccess(true);
    setTimeout(() => {
      if (presetTable) {
        navigate('/mesas');
      } else if (user?.role === 'employee') {
        setCart([]);
        setCustomerName('');
        setTableNumber('');
        setNotes('');
        ajustes.reset();
        setSuccess(false);
      } else {
        navigate('/orders');
      }
    }, 1800);
  };

  // "Confirmar Orden": solo crea el pedido. Luego se puede generar la factura o terminar.
  const handleSubmit = async () => {
    if (!cart.length || !customerName.trim() || ajustes.error || enviando || pedidoCreadoId) return;
    setOrderError('');
    setEnviando(true);
    let errorServidor = '';
    // Sin mesa = venta de mostrador: en efectivo o transferencia se cobra al crear el pedido
    // (con mesa se cobra después desde Mesas; con tarjeta, por PayPal).
    const cobrar = !tableNumber && paymentMethod !== 'card';
    const creada = await addOrder({
      customerName: customerName.trim(),
      tableNumber: tableNumber ? parseInt(tableNumber) : undefined,
      items: cart.map(ci => ({ id: ci.id, menuItemId: ci.menuItemId, name: ci.name, price: ci.price, quantity: ci.quantity, customization: ci.customization })),
      total: totales.total,
      status: 'pending',
      paymentMethod,
      notes,
      ...ajustes.paraPedido(),
    }, { cobrar, onError: (m) => { errorServidor = m; } });
    setEnviando(false);
    if (!creada) {
      setOrderError(errorServidor ? `No se pudo crear el pedido: ${errorServidor}` : 'No se pudo crear el pedido. Intenta de nuevo.');
      return;
    }
    setPedidoCreadoId(creada.id);
  };

  // "Generar factura": solo genera el comprobante del pedido ya creado
  const generarFactura = async () => {
    if (!pedidoCreadoId || enviando) return;
    if (factura) {
      setMostrarComprobante(true); // ya existe: se vuelve a mostrar el mismo comprobante
      return;
    }
    if (!ajustes.identificacionValida) return;
    setOrderError('');
    setEnviando(true);

    // Pedido de mesa (efectivo o transferencia): aún no está cobrado. Se cobra ahora y el
    // servidor emite el comprobante en el mismo paso. Si no se genera aquí, se cobra desde Mesas.
    if (tableNumber && paymentMethod !== 'card') {
      const extra = ajustes.paraPedido();
      const r = await cobrarMesa({
        pedidoIds: [pedidoCreadoId],
        metodoPago: paymentMethod === 'cash' ? 'efectivo' : 'transferencia',
        descuento: { tipo: extra.discount.type, valor: extra.discount.value },
        propina: extra.tip,
        montoRecibido: extra.amountReceived,
        nombreCliente: customerName.trim(),
        identificacion: ajustes.identificacion.trim(),
        conFactura: true,
        anticipado: true, // cocina aún no lo prepara: no pasa a "entregado"
      });
      setEnviando(false);
      if (r.error) {
        setOrderError(`No se pudo cobrar la orden (${r.error}). Intenta de nuevo.`);
        return;
      }
      if (r.factura) {
        setFactura(r.factura as FacturaData);
        setMostrarComprobante(true);
      } else {
        setOrderError(r.aviso || 'La orden se cobró, pero no se pudo generar el comprobante.');
      }
      return;
    }

    try {
      const f = await api.generarFactura(pedidoCreadoId, {
        nombreCliente: customerName.trim(),
        identificacion: ajustes.identificacion.trim(),
      });
      setFactura(f as FacturaData);
      setMostrarComprobante(true);
    } catch (e) {
      setOrderError(`No se pudo generar la factura (${e instanceof Error ? e.message : 'error'}). Intenta de nuevo.`);
    } finally {
      setEnviando(false);
    }
  };

  // El pago con tarjeta ya lo registró el servidor (pedido cobrado y, si se pidió, comprobante)
  const alPagarConTarjeta = async (r: ResultadoPagoTarjeta) => {
    setPagoTarjeta(r);
    if (r.factura) {
      setFactura(r.factura as FacturaData);
      setMostrarComprobante(true);
    } else if (r.aviso) setOrderError(r.aviso);
    await recargarPedidos();
  };

  if (success) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <div className="w-20 h-20 rounded-full flex items-center justify-center shadow-2xl" style={{ backgroundColor: 'var(--color-success)' }}>
          <Check className="w-10 h-10 text-white" />
        </div>
        <h2 className="text-2xl font-bold" style={{ color: 'var(--color-text)' }}>¡Orden Creada!</h2>
        <p style={{ color: 'var(--color-text-muted)' }}>
          {user?.role === 'employee' ? 'Listo para el siguiente pedido...' : 'Redirigiendo a órdenes...'}
        </p>
      </div>
    );
  }

  const inputClass = "w-full px-3 py-2.5 rounded-xl placeholder-gray-500 text-sm outline-none transition-all";
  const inputStyle = { backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' };
  const noSpinners = '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';
  const onFocus = (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => (e.target.style.borderColor = 'var(--color-accent)');
  const onBlur = (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => (e.target.style.borderColor = 'var(--color-border)');

  return (
    <div className="max-w-7xl mx-auto overflow-x-hidden">
      <div className="flex items-center gap-3 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold" style={{ color: 'var(--color-text)' }}>
            {user?.role === 'employee' ? 'Menú' : 'Nueva Orden'}
          </h1>
          <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Selecciona los productos del pedido</p>
        </div>
      </div>

      {/* grid-cols-1 + min-w-0: en el celular cada columna mide lo que la pantalla */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        {/* LEFT: Menu Browser */}
        <div className="lg:col-span-2 space-y-4 min-w-0">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5" style={{ color: 'var(--color-text-muted)' }} />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar en el menú..."
              className="w-full pl-12 pr-4 py-3 rounded-xl outline-none transition-all"
              style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
              onFocus={e => (e.target.style.borderColor = 'var(--color-accent)')}
              onBlur={e => (e.target.style.borderColor = 'var(--color-border)')}
            />
          </div>

          {/* Category Pills */}
          {!search && (
            <div className="flex flex-wrap gap-2">
              {menuCategories.map(cat => (
                <button
                  key={cat.id}
                  onClick={() => setActiveCategory(cat.id)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition-all"
                  style={activeCategory === cat.id
                    ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
                    : { backgroundColor: 'var(--color-card)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }
                  }
                >
                  <span>{cat.emoji}</span>
                  <span>{cat.name}</span>
                </button>
              ))}
            </div>
          )}

          {/* Category label when searching */}
          {search && (
            <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
              {displayItems.length} resultado{displayItems.length !== 1 ? 's' : ''} para "<span style={{ color: 'var(--color-text)' }}>{search}</span>"
            </p>
          )}

          {/* Items Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {displayItems.map(item => (
              <button
                key={item.id}
                onClick={() => openModal(item)}
                disabled={!!pedidoCreadoId}
                className="w-full min-w-0 flex items-center justify-between p-4 rounded-xl text-left transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] group disabled:opacity-50 disabled:pointer-events-none"
                style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex-1 min-w-0 pr-3">
                  <p className="font-medium text-sm leading-snug" style={{ color: 'var(--color-text)' }}>{item.name}</p>
                  <p className="text-xs mt-0.5 line-clamp-1" style={{ color: 'var(--color-text-muted)' }}>{item.description}</p>
                  {item.variants && (
                    <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--color-text-muted)', opacity: 0.8 }}>
                      {item.variants.map(v => v.options.join('/')).join(' · ')}
                    </p>
                  )}
                  <p className="font-bold text-sm mt-1.5" style={{ color: 'var(--color-accent)' }}>${item.price.toFixed(2)}</p>
                </div>
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-all group-hover:scale-105"
                  style={{ backgroundColor: 'var(--color-accent)' }}
                >
                  <Plus className="w-4 h-4 text-white" />
                </div>
              </button>
            ))}
          </div>

          {displayItems.length === 0 && (
            <div className="text-center py-12 rounded-2xl" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
              <p style={{ color: 'var(--color-text-muted)' }}>No se encontraron productos</p>
            </div>
          )}
        </div>

        {/* RIGHT: Order Cart */}
        <div id="pedido-actual" className="space-y-4 min-w-0 scroll-mt-4">
          {/* Customer Info */}
          <div className="rounded-2xl p-4 sm:p-5 space-y-3" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <h3 className="font-semibold" style={{ color: 'var(--color-text)' }}>Datos del Pedido</h3>
            <div>
              <label className="block text-xs mb-1.5 font-medium" style={{ color: 'var(--color-text-muted)' }}>Cliente *</label>
              <input
                type="text"
                value={customerName}
                onChange={e => setCustomerName(e.target.value)}
                placeholder="Nombre del cliente"
                className={inputClass}
                style={inputStyle}
                onFocus={onFocus}
                onBlur={onBlur}
              />
            </div>
            <div>
              <label className="block text-xs mb-1.5 font-medium" style={{ color: 'var(--color-text-muted)' }}>Mesa (opcional)</label>
              <input
                  type="number"
                  value={tableNumber}
                  onChange={e => setTableNumber(e.target.value)}
                  placeholder="Nro. de mesa"
                  min="1"
                  max="20"
                  disabled={!!presetTable}
                  className={`${inputClass} ${noSpinners} ${presetTable ? 'opacity-60 cursor-not-allowed' : ''}`}
                  style={inputStyle}
                  onFocus={onFocus}
                  onBlur={onBlur}
                />
            </div>
            <div>
              <label className="block text-xs mb-1.5 font-medium" style={{ color: 'var(--color-text-muted)' }}>Método de pago</label>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { value: 'cash',     label: 'Efectivo',      icon: Banknote },
                  { value: 'transfer', label: 'Transferencia', icon: Smartphone },
                  { value: 'card',     label: 'Tarjeta',       icon: CreditCard },
                ] as { value: PaymentMethod; label: string; icon: typeof Banknote }[]).map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    disabled={!!pedidoCreadoId}
                    onClick={() => setPaymentMethod(value)}
                    className="flex flex-col 2xl:flex-row items-center justify-center gap-1 2xl:gap-1.5 px-1 py-2 rounded-xl text-[11px] sm:text-xs font-medium transition-all min-w-0 disabled:opacity-60 disabled:cursor-not-allowed"
                    style={paymentMethod === value
                      ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
                      : { backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate max-w-full">{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs mb-1.5 font-medium" style={{ color: 'var(--color-text-muted)' }}>Notas</label>
              <textarea
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Instrucciones especiales..."
                rows={2}
                className={`${inputClass} resize-none`}
                style={inputStyle}
                onFocus={onFocus}
                onBlur={onBlur}
              />
            </div>
          </div>

          {/* Cart */}
          <div className="rounded-2xl p-4 sm:p-5" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-center gap-2 mb-4">
              <ShoppingCart className="w-5 h-5" style={{ color: 'var(--color-accent)' }} />
              <h3 className="font-semibold" style={{ color: 'var(--color-text)' }}>Pedido</h3>
              {cartCount > 0 && (
                <span className="ml-auto text-xs px-2 py-0.5 rounded-full font-semibold" style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}>
                  {cartCount}
                </span>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="text-center py-10">
                <ShoppingCart className="w-10 h-10 mx-auto mb-2" style={{ color: 'var(--color-border)' }} />
                <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Agrega productos al pedido</p>
              </div>
            ) : (
              <div className="space-y-3">
                {cart.map(ci => (
                  <div key={ci.id} className="pb-3" style={{ borderBottom: '1px solid var(--color-border)' }}>
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium leading-snug" style={{ color: 'var(--color-text)' }}>{ci.name}</p>
                        {ci.customization && (
                          <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>{ci.customization}</p>
                        )}
                      </div>
                      <div className={`flex items-center gap-1 shrink-0 ${pedidoCreadoId ? 'opacity-40 pointer-events-none' : ''}`}>
                        <button
                          onClick={() => adjustQty(ci.id, -1)}
                          className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors hover:opacity-80"
                          style={{ backgroundColor: 'var(--color-card-inner)' }}
                        >
                          <Minus className="w-3 h-3" style={{ color: 'var(--color-text)' }} />
                        </button>
                        <span className="text-sm w-6 text-center font-medium" style={{ color: 'var(--color-text)' }}>{ci.quantity}</span>
                        <button
                          onClick={() => adjustQty(ci.id, 1)}
                          className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors hover:opacity-80"
                          style={{ backgroundColor: 'var(--color-accent)' }}
                        >
                          <Plus className="w-3 h-3 text-white" />
                        </button>
                        <button
                          onClick={() => setCart(prev => prev.filter(c => c.id !== ci.id))}
                          className="w-7 h-7 ml-0.5 rounded-lg flex items-center justify-center hover:opacity-80 transition-colors"
                        >
                          <X className="w-3.5 h-3.5" style={{ color: 'var(--color-error)' }} />
                        </button>
                      </div>
                    </div>
                    {/* Precio unitario — bloqueado */}
                    <div className="flex items-center justify-between mt-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Precio unit.:</span>
                        <div className="flex items-center rounded-lg overflow-hidden" style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)' }}>
                          <span className="text-xs pl-2" style={{ color: 'var(--color-text-muted)' }}>$</span>
                          <input
                            type="number"
                            value={ci.price}
                            min="0"
                            step="0.01"
                            disabled
                            onChange={e => updatePrice(ci.id, e.target.value)}
                            className={`w-16 px-1.5 py-1 text-xs bg-transparent outline-none opacity-60 cursor-not-allowed ${noSpinners}`}
                            style={{ color: 'var(--color-text)' }}
                          />
                        </div>
                      </div>
                      <span className="font-semibold text-sm" style={{ color: 'var(--color-accent)' }}>
                        = ${(ci.price * ci.quantity).toFixed(2)}
                      </span>
                    </div>
                  </div>
                ))}

                {paymentMethod === 'transfer' && <DatosTransferencia total={totales.total} />} 
                <ResumenFactura
                  a={ajustes}
                  efectivo={paymentMethod === 'cash'}
                  hayItems={!!pedidoCreadoId}
                  generando={enviando}
                  onGenerarFactura={paymentMethod === 'card' && !pagoTarjeta ? undefined : generarFactura}
                  bloqueado={!!pedidoCreadoId}
                />
              </div>
            )}
          </div>

          {orderError && (
            <p className="text-sm rounded-xl px-3 py-2" style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}>{orderError}</p>
          )}

          {pedidoCreadoId && (
            <p className="text-sm rounded-xl px-3 py-2" style={{ backgroundColor: 'color-mix(in srgb, var(--color-success) 15%, transparent)', color: 'var(--color-success)' }}>
              {paymentMethod !== 'card'
                ? tableNumber && !factura
                  ? `Orden creada para la mesa ${tableNumber}. Puedes cobrarla ahora con «Generar Comprobante» o al final desde Mesas.`
                  : 'Orden creada. Puedes generar la factura o terminar.'
                : pagoTarjeta
                  ? `Pago con tarjeta aprobado (transacción ${pagoTarjeta.idTransaccion}). Puedes generar la factura o terminar.`
                  : 'Orden creada. Falta cobrar con tarjeta.'}
            </p>
          )}

          {pedidoCreadoId && paymentMethod === 'card' && !pagoTarjeta && (
            <div className="rounded-2xl p-4 sm:p-5" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
              <PagoTarjetaPaypal
                pedidoIds={[pedidoCreadoId]}
                descuento={{ tipo: ajustes.paraPedido().discount.type, valor: ajustes.paraPedido().discount.value }}
                propina={ajustes.paraPedido().tip}
                nombreCliente={customerName.trim()}
                identificacion={ajustes.identificacion.trim()}
                conFactura
                deshabilitado={!ajustes.identificacionValida}
                textoBoton={`Cobrar $${totales.total.toFixed(2)} con tarjeta y generar factura`}
                onExito={alPagarConTarjeta}
              />
            </div>
          )}

          {pedidoCreadoId ? (
            <button
              onClick={finalizar}
              disabled={enviando}
              className="w-full py-4 rounded-xl font-semibold text-base transition-all duration-200 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
            >
              <Check className="w-5 h-5" />
              Terminar
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={!cart.length || !customerName.trim() || !!ajustes.error || enviando}
              className="w-full py-3.5 sm:py-4 rounded-xl font-semibold text-sm sm:text-base transition-all duration-200 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
            >
              <Check className="w-5 h-5 shrink-0" />
              Confirmar Orden {totales.total > 0 && `· $${totales.total.toFixed(2)}`}
            </button>
          )}
        </div>
      </div>

      {/* Celular: el pedido queda debajo del menu; esta barra lleva directo a el y al boton de confirmar */}
      {cartCount > 0 && !pedidoCreadoId && !pedidoVisible && (
        <>
          <button
            type="button"
            onClick={() => document.getElementById('pedido-actual')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="lg:hidden fixed bottom-4 left-4 right-4 z-30 flex items-center justify-between gap-3 px-4 py-3 rounded-2xl font-semibold text-sm shadow-lg"
            style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
          >
            <span className="flex items-center gap-2 min-w-0">
              <ShoppingCart className="w-5 h-5 shrink-0" />
              <span className="truncate">Ver pedido ({cartCount})</span>
            </span>
            <span className="shrink-0">${totales.total.toFixed(2)}</span>
          </button>
        </>
      )}

      {/* Comprobante de la factura */}
      {/* Cerrarlo solo oculta el comprobante; la orden se termina con el botón "Terminar" */}
      {factura && mostrarComprobante && (
        <ComprobanteModal factura={factura} onClose={() => setMostrarComprobante(false)} />
      )}

      {/* Variant Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setModal(null)} />
          <div className="relative z-10 rounded-2xl p-6 w-full max-w-sm shadow-2xl" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="font-bold" style={{ color: 'var(--color-text)' }}>{modal.item.name}</p>
                <p className="text-sm mt-0.5" style={{ color: 'var(--color-text-muted)' }}>{modal.item.description}</p>
              </div>
              <button onClick={() => setModal(null)} className="transition-colors ml-3 hover:opacity-70" style={{ color: 'var(--color-text-muted)' }}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              {modal.item.variants?.map(variant => (
                <div key={variant.label}>
                  <label className="block text-sm font-medium mb-2" style={{ color: 'var(--color-text-muted)' }}>{variant.label}</label>
                  <div className="flex flex-wrap gap-2">
                    {variant.options.map(opt => (
                      <button
                        key={opt}
                        onClick={() => setModal(m => m ? { ...m, variants: { ...m.variants, [variant.label]: opt } } : null)}
                        className="px-4 py-2 rounded-xl text-sm font-medium transition-all"
                        style={modal.variants[variant.label] === opt
                          ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
                          : { backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }
                        }
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              <div>
                <label className="block text-sm font-medium mb-2" style={{ color: 'var(--color-text-muted)' }}>Cantidad</label>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setModal(m => m ? { ...m, qty: Math.max(1, m.qty - 1) } : null)}
                    className="w-10 h-10 rounded-xl flex items-center justify-center"
                    style={{ backgroundColor: 'var(--color-card-inner)' }}
                  >
                    <Minus className="w-4 h-4" style={{ color: 'var(--color-text)' }} />
                  </button>
                  <span className="text-xl font-bold w-8 text-center" style={{ color: 'var(--color-text)' }}>{modal.qty}</span>
                  <button
                    onClick={() => setModal(m => m ? { ...m, qty: m.qty + 1 } : null)}
                    className="w-10 h-10 rounded-xl flex items-center justify-center"
                    style={{ backgroundColor: 'var(--color-accent)' }}
                  >
                    <Plus className="w-4 h-4 text-white" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between mt-5 pt-4" style={{ borderTop: '1px solid var(--color-border)' }}>
              <p className="font-bold text-lg" style={{ color: 'var(--color-text)' }}>
                ${((modal.item.price + getRecargo(modal.variants)) * modal.qty).toFixed(2)}
              </p>
              <button
                onClick={() => addToCart(modal.item, modal.variants, modal.qty)}
                className="px-6 py-2.5 rounded-xl font-semibold transition-all hover:opacity-90"
                style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
              >
                Agregar al pedido
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}