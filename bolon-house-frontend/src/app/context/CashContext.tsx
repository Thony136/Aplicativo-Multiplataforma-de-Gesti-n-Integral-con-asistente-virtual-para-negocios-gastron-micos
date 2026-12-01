import React, { createContext, useContext, useState, useCallback } from 'react';
import { api } from '../services/api';

export type Gasto = {
  id: string;
  descripcion: string;
  monto: number;
  createdAt: Date;
};

export type UsuarioRef = {
  id: string;
  name: string;
  role: string; // rol del backend: admin, cajero, mesero, cocina
};

// Propinas de una persona (el colaborador que tomó los pedidos)
export type PropinaPersona = {
  nombre: string;
  rol: string;
  pedidos: number;
  efectivo: number;
  transferencia: number;
  tarjeta: number;
  total: number;
};
export type Propinas = { efectivo: number; transferencia: number; tarjeta: number; total: number; porPersona: PropinaPersona[] };

export type VentaCierre = {
  orderNumber: number;
  createdAt: Date;
  total: number;
  tip: number; // propina incluida en el total
  paymentMethod: 'cash' | 'transfer' | 'card';
  table: string;
  customer: string;
  items: { name: string; quantity: number; price: number; customization: string }[];
  sellerName: string;
  sellerRole: string;
};

export type Cierre = {
  id: string;
  estado: 'abierta' | 'cerrada';
  montoInicial: number;
  openedBy: UsuarioRef | null;
  openedAt: Date;
  closedBy: UsuarioRef | null;
  closedAt: Date | null;
  ventasEfectivo: number;
  ventasTransferencia: number;
  ventasTarjeta: number;
  totalGastos: number;
  // Propinas por forma de pago. Ya están incluidas en las ventas de cada método.
  propinas: Propinas;
  efectivoEsperado: number;
  efectivoContado: number;
  diferencia: number;
  ventas: VentaCierre[];
  createdAt: Date; // igual a la fecha de apertura
};

// Nombre legible del rol del backend
export const rolEtiqueta = (rol: string): string => {
  const etiquetas: Record<string, string> = {
    admin: 'Administrador',
    cajero: 'Cajero',
    mesero: 'Mesero',
    cocina: 'Cocina',
  };
  return etiquetas[rol] || rol || '—';
};

const gastoBackendAGasto = (g: any): Gasto => ({
  id: g._id,
  descripcion: g.descripcion,
  monto: g.monto,
  createdAt: new Date(g.createdAt),
});

const usuarioRef = (u: any): UsuarioRef | null =>
  u && typeof u === 'object' ? { id: u._id, name: u.nombre, role: u.rol || '' } : null;

const ventaBackendAVenta = (v: any): VentaCierre => ({
  orderNumber: v.numero,
  createdAt: new Date(v.fecha),
  total: v.total,
  tip: v.propina ?? 0,
    paymentMethod: v.metodoPago === 'transferencia' ? 'transfer' : v.metodoPago === 'tarjeta' ? 'card' : 'cash',
  table: v.mesa || '',
  customer: v.cliente || '',
  items: (v.items || []).map((it: any) => ({
    name: it.nombre,
    quantity: it.cantidad,
    price: it.precioUnitario,
    customization: it.personalizacion || '',
  })),
  sellerName: v.vendedorNombre || 'Usuario eliminado',
  sellerRole: v.vendedorRol || '',
});

const cierreBackendACierre = (c: any): Cierre => ({
  id: c._id,
  estado: c.estado === 'abierta' ? 'abierta' : 'cerrada',
  montoInicial: c.montoInicial ?? 0,
  openedBy: usuarioRef(c.abiertoPor),
  openedAt: new Date(c.fechaApertura || c.createdAt),
  closedBy: usuarioRef(c.cerradoPor),
  closedAt: c.fechaCierre ? new Date(c.fechaCierre) : null,
  ventasEfectivo: c.ventasEfectivo ?? 0,
  ventasTransferencia: c.ventasTransferencia ?? 0,
  ventasTarjeta: c.ventasTarjeta ?? 0,
  totalGastos: c.totalGastos ?? 0,
  propinas: {
    efectivo: c.propinas?.efectivo ?? 0,
    transferencia: c.propinas?.transferencia ?? 0,
    tarjeta: c.propinas?.tarjeta ?? 0,
    total: c.propinas?.total ?? 0,
    porPersona: (c.propinas?.porPersona || []).map((p: any) => ({
      nombre: p.nombre,
      rol: p.rol || '',
      pedidos: p.pedidos ?? 0,
      efectivo: p.efectivo ?? 0,
      transferencia: p.transferencia ?? 0,
      tarjeta: p.tarjeta ?? 0,
      total: p.total ?? 0,
    })),
  },
  efectivoEsperado: c.efectivoEsperado ?? 0,
  efectivoContado: c.efectivoContado ?? 0,
  diferencia: c.diferencia ?? 0,
  ventas: (c.ventas || []).map(ventaBackendAVenta),
  createdAt: new Date(c.fechaApertura || c.createdAt),
});

const mensajeDeError = (e: unknown, porDefecto: string) =>
  e instanceof Error && e.message ? e.message : porDefecto;

type CashContextType = {
  gastosHoy: Gasto[];
  refreshGastosHoy: () => Promise<void>;
  addGasto: (descripcion: string, monto: number) => Promise<boolean>;
  deleteGasto: (id: string) => Promise<void>;
  cierres: Cierre[];
  refreshCierres: () => Promise<void>;
  cajaActual: Cierre | null;
  cajaCargada: boolean;
  refreshCajaActual: () => Promise<void>;
  // Las dos devuelven null si salió bien, o el mensaje de error si falló
  abrirCaja: (montoInicial: number) => Promise<string | null>;
  cerrarCaja: (datos: { efectivoContado: number; totalGastos: number }) => Promise<string | null>;
};

const CashContext = createContext<CashContextType | null>(null);

export function CashProvider({ children }: { children: React.ReactNode }) {
  const [gastosHoy, setGastosHoy] = useState<Gasto[]>([]);
  const [cierres, setCierres] = useState<Cierre[]>([]);
  const [cajaActual, setCajaActual] = useState<Cierre | null>(null);
  const [cajaCargada, setCajaCargada] = useState(false);

  const refreshGastosHoy = useCallback(async () => {
    try {
      const data = await api.listarGastosHoy();
      setGastosHoy(data.map(gastoBackendAGasto));
    } catch {
      // requiere sesión; falla silenciosamente si aún no hay token
    }
  }, []);

  const refreshCierres = useCallback(async () => {
    try {
      const data = await api.listarCierres();
      setCierres(data.map(cierreBackendACierre));
    } catch {
      // idem
    }
  }, []);

  const refreshCajaActual = useCallback(async () => {
    try {
      const data = await api.cajaActual();
      setCajaActual(data ? cierreBackendACierre(data) : null);
      setCajaCargada(true);
    } catch {
      // idem
    }
  }, []);

  const addGasto = useCallback(async (descripcion: string, monto: number) => {
    try {
      const creado = await api.crearGasto({ descripcion, monto });
      setGastosHoy(prev => [gastoBackendAGasto(creado), ...prev]);
      return true;
    } catch {
      return false;
    }
  }, []);

  const deleteGasto = useCallback(async (id: string) => {
    try {
      await api.eliminarGasto(id);
      setGastosHoy(prev => prev.filter(g => g.id !== id));
    } catch {
      // ignorar
    }
  }, []);

  const abrirCaja = useCallback(async (montoInicial: number): Promise<string | null> => {
    try {
      const creada = await api.abrirCaja(montoInicial);
      const caja = cierreBackendACierre(creada);
      setCajaActual(caja);
      setCierres(prev => [caja, ...prev.filter(c => c.id !== caja.id)]);
      return null;
    } catch (e) {
      return mensajeDeError(e, 'No se pudo abrir la caja');
    }
  }, []);

  const cerrarCaja = useCallback(
    async (datos: { efectivoContado: number; totalGastos: number }): Promise<string | null> => {
      try {
        const cerrada = cierreBackendACierre(await api.cerrarCaja(datos));
        setCajaActual(null);
        setCierres(prev => [cerrada, ...prev.filter(c => c.id !== cerrada.id)]);
        return null;
      } catch (e) {
        return mensajeDeError(e, 'No se pudo cerrar la caja');
      }
    },
    []
  );

  return (
    <CashContext.Provider
      value={{
        gastosHoy, refreshGastosHoy, addGasto, deleteGasto,
        cierres, refreshCierres,
        cajaActual, cajaCargada, refreshCajaActual, abrirCaja, cerrarCaja,
      }}
    >
      {children}
    </CashContext.Provider>
  );
}

export function useCash() {
  const ctx = useContext(CashContext);
  if (!ctx) throw new Error('useCash must be used within CashProvider');
  return ctx;
}