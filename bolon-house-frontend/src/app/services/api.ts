const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

// La sesion se guarda por pestaña (sessionStorage): si en una pestaña entra el admin y en otra
// el cajero, cada una envia su propio token y los pedidos quedan a nombre de quien los hizo.
// (Con localStorage todas las pestañas compartian el ultimo token iniciado.)
const CLAVE_TOKEN = 'bolonhouse_token';

function getToken(): string | null {
  try {
    return sessionStorage.getItem(CLAVE_TOKEN);
  } catch {
    return null;
  }
}

async function request(path: string, options: RequestInit = {}) {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.mensaje || 'Error en la solicitud al servidor');
  }
  return data;
}

// ---- Auth ----
export const api = {
  login: (email: string, password: string) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),

  register: (nombre: string, email: string, password: string, rol: string) =>
    request('/auth/register', { method: 'POST', body: JSON.stringify({ nombre, email, password, rol }) }),

  me: () => request('/auth/me'),

  listarUsuarios: () => request('/auth/usuarios'),

  actualizarUsuario: (id: string, cambios: Record<string, unknown>) =>
    request(`/auth/usuarios/${id}`, { method: 'PUT', body: JSON.stringify(cambios) }),

  eliminarUsuario: (id: string) => request(`/auth/usuarios/${id}`, { method: 'DELETE' }),

  // ---- Productos ----
  listarProductos: () => request('/productos'),

  crearProducto: (producto: Record<string, unknown>) =>
    request('/productos', { method: 'POST', body: JSON.stringify(producto) }),

  actualizarProducto: (id: string, cambios: Record<string, unknown>) =>
    request(`/productos/${id}`, { method: 'PUT', body: JSON.stringify(cambios) }),

  eliminarProducto: (id: string) => request(`/productos/${id}`, { method: 'DELETE' }),

  // ---- Pedidos ----
  listarPedidos: () => request('/pedidos'),

  crearPedido: (pedido: Record<string, unknown>) =>
    request('/pedidos', { method: 'POST', body: JSON.stringify(pedido) }),

  actualizarPedido: (id: string, cambios: Record<string, unknown>) =>
    request(`/pedidos/${id}`, { method: 'PUT', body: JSON.stringify(cambios) }),
  // Comprobante de transferencia (foto o PDF) de un pedido de WhatsApp: devuelve una URL local (blob)
  comprobanteTransferencia: async (id: string): Promise<{ url: string; tipo: string }> => {
    const token = getToken();
    // Si el servidor no responde en 15 s (por ejemplo, mientras se reinicia) se corta la espera
    const control = new AbortController();
    const limite = setTimeout(() => control.abort(), 15000);
    let res: Response;
    try {
      res = await fetch(`${API_URL}/pedidos/${id}/transferencia`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store',
        signal: control.signal,
      });
    } catch {
      throw new Error('El servidor no respondió. Intenta de nuevo.');
    } finally {
      clearTimeout(limite);
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.mensaje || 'No se pudo abrir el comprobante');
    }
    const blob = await res.blob();
    return { url: URL.createObjectURL(blob), tipo: blob.type };
  },
  // Cocina pide más tiempo para un pedido
  agregarTiempoPedido: (id: string, minutos: number) =>
    request(`/pedidos/${id}/tiempo`, { method: 'POST', body: JSON.stringify({ minutos }) }),

  eliminarPedido: (id: string) => request(`/pedidos/${id}`, { method: 'DELETE' }),

  // ---- Mesas (estado y próximas reservas) ----
  listarMesas: () => request('/mesas'),
  // El mesero cambia la mesa de una reserva (el servidor avisa al cliente por WhatsApp)
  reasignarMesaReserva: (idReserva: number, idMesa: number) =>
    request(`/mesas/reservas/${idReserva}/mesa`, { method: 'PUT', body: JSON.stringify({ idMesa }) }),

  // ---- Cobro de mesa ----
  cobrarPedidos: (datos: Record<string, unknown>) =>
    request('/cobros', { method: 'POST', body: JSON.stringify(datos) }),

    // ---- Facturas (comprobantes) ----
  generarFactura: (pedidoId: string, datos: { nombreCliente?: string; identificacion?: string }) =>
    request('/facturas', { method: 'POST', body: JSON.stringify({ pedidoId, ...datos }) }),
  obtenerFactura: (id: string) => request(`/facturas/${id}`),
  paypalToken: () => request('/paypal/token'),

  paypalCrearOrden: (datos: Record<string, unknown>) =>
    request('/paypal/ordenes', { method: 'POST', body: JSON.stringify(datos) }),

  paypalCapturar: (orderId: string) =>
    request(`/paypal/ordenes/${orderId}/capturar`, { method: 'POST' }),
  // ---- Gastos ----
  listarGastosHoy: () => request('/gastos/hoy'),

  crearGasto: (gasto: Record<string, unknown>) =>
    request('/gastos', { method: 'POST', body: JSON.stringify(gasto) }),

  eliminarGasto: (id: string) => request(`/gastos/${id}`, { method: 'DELETE' }),

    // ---- Cierres de Caja ----
  listarCierres: () => request('/cierres'),

  cajaActual: () => request('/cierres/actual'),

  abrirCaja: (montoInicial: number) =>
    request('/cierres/abrir', { method: 'POST', body: JSON.stringify({ montoInicial }) }),

  cerrarCaja: (datos: { efectivoContado: number; totalGastos: number }) =>
    request('/cierres/cerrar', { method: 'POST', body: JSON.stringify(datos) }),

    // ---- Empleados ----
  listarEmpleados: () => request('/empleados'),

  obtenerEmpleado: (idUsuario: string) => request(`/empleados/usuario/${idUsuario}`),

  guardarEmpleado: (idUsuario: string, datos: Record<string, unknown>) =>
    request(`/empleados/usuario/${idUsuario}`, { method: 'PUT', body: JSON.stringify(datos) }),
};

export function guardarToken(token: string) {
  try {
    sessionStorage.setItem(CLAVE_TOKEN, token);
    localStorage.removeItem(CLAVE_TOKEN); // token compartido de versiones anteriores
  } catch {
    // almacenamiento bloqueado: la sesion no se recordara al recargar
  }
}

export function borrarToken() {
  try {
    sessionStorage.removeItem(CLAVE_TOKEN);
    localStorage.removeItem(CLAVE_TOKEN);
  } catch {
    // sin almacenamiento disponible
  }
}

export { getToken };
