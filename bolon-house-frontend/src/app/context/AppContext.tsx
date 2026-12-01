import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { api, guardarToken, borrarToken, getToken } from '../services/api';

export type UserRole = 'admin' | 'employee' | 'cajero' | 'cocina';

export type User = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
};

export type OrderItem = {
  id: string;
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  customization: string;
  sinIva?: boolean; // true: a este producto no se le cobra IVA
  ivaIncluido?: boolean; // true solo en pedidos antiguos (el IVA venía dentro del precio)
};

export type OrderStatus = 'pending' | 'preparing' | 'ready' | 'delivered';

export type PaymentMethod = 'cash' | 'transfer' | 'card';

// Cobro de una mesa (uno o varios pedidos)
export type CobroDatos = {
  pedidoIds: string[];
  metodoPago: 'efectivo' | 'transferencia';
  descuento?: { tipo: 'monto' | 'porcentaje'; valor: number };
  propina?: number;
  montoRecibido?: number;
  nombreCliente?: string;
  identificacion?: string;
  conFactura?: boolean;
  // Cobro de un pedido de mesa al tomarlo: no lo marca como entregado
  anticipado?: boolean;
  // Pedido de WhatsApp: el cajero revisó el comprobante de transferencia del cliente
  verificarTransferencia?: boolean;
};

export type CobroResultado = {
  error?: string;
  aviso?: string;
  factura?: unknown;
  total?: number;
  vuelto?: number;
  // Pedido de WhatsApp: resultado del envio del comprobante al cliente
  whatsapp?: { enviado: boolean; telefono?: string; formato?: 'pdf' | 'texto'; error?: string };
  // Transferencia verificada: el comprobante se envía al cliente al marcar el pedido como entregado
  envioAlEntregar?: boolean;
};

// Resultado de cambiar el estado de un pedido (al entregar, envío del comprobante por WhatsApp)
export type CambioEstadoResultado = {
  whatsapp?: { enviado: boolean; telefono?: string; formato?: 'pdf' | 'texto'; error?: string };
};

export type Order = {
  id: string;
  orderNumber: number;
  customerName: string;
  tableNumber?: number;
  items: OrderItem[];
  total: number;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  notes: string;
  createdAt: Date;
  createdBy?: { id: string; name: string; role: string }; // quién hizo la venta
  cancelled?: boolean;
  paid?: boolean; // true cuando el pedido ya tiene un cobro registrado
  // Pedidos recibidos por WhatsApp (se pagan al recibirlos)
  origin?: 'local' | 'whatsapp';
  deliveryType?: 'mesa' | 'para_llevar' | 'retiro' | 'domicilio';
  phone?: string;
  address?: string;
  // Tiempo estimado calculado al crear el pedido (cola de la cocina + tamaño, máximo 45 min)
  estimatedMinutes?: number;
  estimatedAt?: Date;
  // Pedido de WhatsApp con comprobante de transferencia enviado por el cliente (por verificar)
  transferReceipt?: boolean;
  // Ajustes que se envían al crear el pedido
  discount?: { type: 'monto' | 'porcentaje'; value: number };
  tip?: number;
  amountReceived?: number;
  // Desglose que devuelve el servidor
  subtotal?: number;
  discountAmount?: number;
  iva?: number;
  change?: number;
  // Comprobante generado para este pedido (si ya existe)
  invoice?: { id: string; number: string };
};

// --- Adaptadores entre el modelo en espanol del backend y los tipos del diseno ---

const rolBackendARole = (rol: string): UserRole => {
  if (rol === 'admin') return 'admin';
  if (rol === 'cajero') return 'cajero';
  if (rol === 'cocina') return 'cocina';
  return 'employee';
};

const roleAFrontendRol = (role: UserRole): string => {
  if (role === 'admin') return 'admin';
  if (role === 'cajero') return 'cajero';
  if (role === 'cocina') return 'cocina';
  return 'mesero';
};

const usuarioBackendAUser = (u: any): User => ({
  id: u._id,
  name: u.nombre,
  email: u.email,
  role: rolBackendARole(u.rol),
});

const estadoAStatus: Record<string, OrderStatus> = {
  pendiente: 'pending',
  en_proceso: 'preparing',
  listo: 'ready',
  completado: 'delivered',
  cancelado: 'delivered',
};
const statusAEstado: Record<OrderStatus, string> = {
  pending: 'pendiente',
  preparing: 'en_proceso',
  ready: 'listo',
  delivered: 'completado',
};
const metodoAPaymentMethod: Record<string, PaymentMethod> = {
  efectivo: 'cash',
  transferencia: 'transfer',
  tarjeta: 'card',
};
const paymentMethodAMetodo: Record<PaymentMethod, string> = {
  cash: 'efectivo',
  transfer: 'transferencia',
  card: 'tarjeta',
};

const pedidoBackendAOrder = (p: any): Order => ({
  id: p._id,
  orderNumber: p.numero,
  customerName: p.cliente || 'Consumidor final',
  tableNumber: p.mesa ? Number(p.mesa) || undefined : undefined,
  items: (p.items || []).map((it: any) => ({
    id: it.producto,
    menuItemId: it.producto,
    name: it.nombre,
    price: it.precioUnitario,
    quantity: it.cantidad,
    customization: it.personalizacion || '',
    sinIva: it.aplicaIva === false,
    ivaIncluido: it.incluyeIva !== false,
  })),
  total: p.total,
  status: estadoAStatus[p.estado] || 'pending',
  paymentMethod: metodoAPaymentMethod[p.metodoPago] || 'cash',
  notes: p.notas || '',
  createdAt: new Date(p.createdAt),
  createdBy:
    p.creadoPor && typeof p.creadoPor === 'object'
      ? { id: p.creadoPor._id, name: p.creadoPor.nombre, role: p.creadoPor.rol || '' }
      : undefined,
  cancelled: p.estado === 'cancelado',
  paid: p.pagado === true,
  origin: p.origen === 'whatsapp' ? 'whatsapp' : 'local',
  deliveryType: p.tipoPedido,
  phone: p.telefonoCliente,
  address: p.direccionEntrega,
  estimatedMinutes: p.minutosEstimados,
  estimatedAt: p.entregaEstimada ? new Date(p.entregaEstimada) : undefined,
  transferReceipt: p.comprobanteTransferencia === true,
  subtotal: p.subtotal,
  discountAmount: p.descuento,
  iva: p.iva,
  invoice: p.comprobante ? { id: String(p.comprobante.id), number: p.comprobante.numeroComprobante } : undefined,
  tip: p.propina,
  amountReceived: p.montoRecibido,
  change: p.vuelto,
});

type AuthContextType = {
  user: User | null;
  users: User[];
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<boolean>;
  logout: () => void;
  register: (name: string, email: string, password: string, role: UserRole) => Promise<boolean>;
  addUser: (name: string, email: string, password: string, role: UserRole) => Promise<boolean>;
  updateUserRole: (id: string, role: UserRole) => void;
  deleteUser: (id: string) => void;
};

type OrdersContextType = {
  orders: Order[];
  // opciones.cobrar: venta de mostrador (sin mesa) que se cobra al crearla
  addOrder: (
    order: Omit<Order, 'id' | 'orderNumber' | 'createdAt'>,
    opciones?: { cobrar?: boolean; onError?: (mensaje: string) => void }
  ) => Promise<Order | null>;
  updateOrderStatus: (id: string, status: OrderStatus) => Promise<CambioEstadoResultado>;
  deleteOrder: (id: string) => void;
  // Cocina pide más tiempo: devuelve un mensaje de error o null si salió bien
  addOrderTime: (id: string, minutos: number) => Promise<string | null>;
  cobrarMesa: (datos: CobroDatos) => Promise<CobroResultado>;
  recargarPedidos: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | null>(null);
const OrdersContext = createContext<OrdersContextType | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [checkedSession, setCheckedSession] = useState(false);

  // Al cargar la app, si hay un token guardado, valida la sesion contra el backend
  useEffect(() => {
    const restaurarSesion = async () => {
      const token = getToken();
      if (!token) {
        setCheckedSession(true);
        return;
      }
      try {
        const usuario = await api.me();
        setUser(usuarioBackendAUser(usuario));
      } catch {
        borrarToken();
      } finally {
        setCheckedSession(true);
      }
    };
    restaurarSesion();
  }, []);

  const cargarPedidos = useCallback(async () => {
    try {
      const data = await api.listarPedidos();
      setOrders(data.map(pedidoBackendAOrder));
    } catch {
      // si falla (ej. sin token todavia) simplemente no carga
    }
  }, []);

  const cargarUsuarios = useCallback(async () => {
    try {
      const data = await api.listarUsuarios();
      setUsers(data.map(usuarioBackendAUser));
    } catch {
      // solo el admin puede listar usuarios, ignorar error para otros roles
    }
  }, []);

  useEffect(() => {
    if (user) {
      cargarPedidos();
      if (user.role === 'admin') cargarUsuarios();
    }
  }, [user, cargarPedidos, cargarUsuarios]);

  // NUEVO: vuelve a pedir las órdenes cada 5 segundos, mientras haya sesión activa
  useEffect(() => {
    if (!user) return;
    const intervalo = setInterval(() => {
      cargarPedidos();
    }, 5000); // 5000 ms = 5 segundos

    return () => clearInterval(intervalo);
  }, [user, cargarPedidos]);

  const login = useCallback(async (email: string, password: string): Promise<boolean> => {
    try {
      const data = await api.login(email, password);
      guardarToken(data.token);
      setUser(usuarioBackendAUser({ ...data, rol: data.rol }));
      return true;
    } catch {
      return false;
    }
  }, []);

  const logout = useCallback(() => {
    borrarToken();
    setUser(null);
    setOrders([]);
    setUsers([]);
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string, role: UserRole): Promise<boolean> => {
      try {
        const data = await api.register(name, email, password, roleAFrontendRol(role));
        guardarToken(data.token);
        setUser(usuarioBackendAUser({ ...data, rol: data.rol }));
        return true;
      } catch {
        return false;
      }
    },
    []
  );

  const addUser = useCallback(
    async (name: string, email: string, password: string, role: UserRole): Promise<boolean> => {
      try {
        // Se crea la cuenta sin afectar la sesion del admin actual
        const tokenActual = getToken();
        await api.register(name, email, password, roleAFrontendRol(role));
        if (tokenActual) guardarToken(tokenActual);
        await cargarUsuarios();
        return true;
      } catch {
        return false;
      }
    },
    [cargarUsuarios]
  );

  const updateUserRole = useCallback((id: string, role: UserRole) => {
    api
      .actualizarUsuario(id, { rol: roleAFrontendRol(role) })
      .then(() => setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, role } : u))))
      .catch(() => {});
  }, []);

  const deleteUser = useCallback((id: string) => {
    api
      .eliminarUsuario(id)
      .then(() => setUsers((prev) => prev.filter((u) => u.id !== id)))
      .catch(() => {});
  }, []);

  const addOrder = useCallback(async (
    orderData: Omit<Order, 'id' | 'orderNumber' | 'createdAt'>,
    opciones?: { cobrar?: boolean; onError?: (mensaje: string) => void }
  ) => {
    try {
      const payload = {
        items: orderData.items.map((it) => ({
          producto: it.menuItemId,
          cantidad: it.quantity,
          personalizacion: it.customization,
          aplicaIva: !it.sinIva,
        })),
        cliente: orderData.customerName,
        mesa: orderData.tableNumber ? String(orderData.tableNumber) : '',
        notas: orderData.notes,
        metodoPago: paymentMethodAMetodo[orderData.paymentMethod],
        descuento: orderData.discount ? { tipo: orderData.discount.type, valor: orderData.discount.value } : undefined,
        propina: orderData.tip,
        montoRecibido: orderData.amountReceived,
        cobrar: opciones?.cobrar === true,
      };
      const creado = await api.crearPedido(payload);
      const nuevaOrden = pedidoBackendAOrder(creado);
      setOrders((prev) => [nuevaOrden, ...prev]);
      return nuevaOrden;
    } catch (e) {
      if (opciones?.onError && e instanceof Error && e.message) opciones.onError(e.message);
      return null;
    }
  }, []);

  const cobrarMesa = useCallback(
    async (datos: CobroDatos): Promise<CobroResultado> => {
      try {
        const r = await api.cobrarPedidos(datos);
        await cargarPedidos(); // las órdenes cobradas pasan a "completado"
        return { total: r.total, vuelto: r.vuelto, factura: r.factura ?? undefined, aviso: r.avisoFactura, whatsapp: r.whatsapp, envioAlEntregar: r.envioAlEntregar };
      } catch (e) {
        return { error: e instanceof Error ? e.message : 'No se pudo cobrar la mesa' };
      }
    },
    [cargarPedidos]
  );

  const updateOrderStatus = useCallback(async (id: string, status: OrderStatus): Promise<CambioEstadoResultado> => {
    try {
      const r = await api.actualizarPedido(id, { estado: statusAEstado[status] });
      setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status } : o)));
      return { whatsapp: r?.whatsapp };
    } catch {
      return {};
    }
  }, []);

  const addOrderTime = useCallback(async (id: string, minutos: number): Promise<string | null> => {
    try {
      const p = await api.agregarTiempoPedido(id, minutos);
      const actualizado = pedidoBackendAOrder(p);
      setOrders((prev) => prev.map((o) => (o.id === id ? actualizado : o)));
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'No se pudo agregar tiempo';
    }
  }, []);

  const deleteOrder = useCallback((id: string) => {
    api
      .eliminarPedido(id)
      .then(() => setOrders((prev) => prev.filter((o) => o.id !== id)))
      .catch(() => {});
  }, []);

  if (!checkedSession) return null;

  return (
    <AuthContext.Provider
      value={{ user, users, isAuthenticated: !!user, login, logout, register, addUser, updateUserRole, deleteUser }}
    >
      <OrdersContext.Provider value={{ orders, addOrder, updateOrderStatus, deleteOrder, addOrderTime, cobrarMesa, recargarPedidos: cargarPedidos }}>
        {children}
      </OrdersContext.Provider>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AppProvider');
  return ctx;
}

export function useOrders() {
  const ctx = useContext(OrdersContext);
  if (!ctx) throw new Error('useOrders must be used within AppProvider');
  return ctx;
}