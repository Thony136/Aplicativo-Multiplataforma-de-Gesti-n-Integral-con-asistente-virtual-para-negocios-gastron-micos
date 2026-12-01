// Misma lógica que backend/utils/calculoPedido.js. El servidor siempre vuelve a calcular;
// esto solo sirve para mostrar el resumen en pantalla antes de guardar.
// La tarifa debe coincidir con IVA_PORCENTAJE del .env del backend (por defecto 15).
export const IVA_PORCENTAJE = 15;

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type DescuentoTipo = 'monto' | 'porcentaje';

export type LineaCalculo = {
  nombre?: string;
  precioUnitario: number;
  cantidad: number;
  incluyeIva: boolean; // true: el precio ya trae el IVA; false: se le suma
  aplicaIva?: boolean; // false: este producto no paga IVA
};

export type DetalleLinea = {
  nombre: string;
  cantidad: number;
  sinIva: number; // subtotal del producto sin IVA (antes del descuento)
  iva: number;
  conIva: number; // subtotal del producto con IVA (antes del descuento)
  aplicaIva: boolean;
};

// Importes de una línea antes del descuento
function importesLinea(l: LineaCalculo, r: number) {
  const bruto = l.precioUnitario * l.cantidad;
  if (l.aplicaIva === false) return { base: bruto, iva: 0 };
  const base = l.incluyeIva === false ? bruto : bruto / (1 + r);
  return { base, iva: base * r };
}

// Detalle por producto (misma lógica que detalleLineas del backend)
export function detalleLineas(lineas: LineaCalculo[], ivaPorcentaje: number = IVA_PORCENTAJE): DetalleLinea[] {
  const r = ivaPorcentaje / 100;
  return lineas.map(l => {
    const { base, iva } = importesLinea(l, r);
    const sinIva = r2(base);
    const conIva = r2(base + iva);
    return {
      nombre: l.nombre || '',
      cantidad: l.cantidad,
      sinIva,
      iva: r2(conIva - sinIva),
      conIva,
      aplicaIva: l.aplicaIva !== false,
    };
  });
}

export type Totales = {
  subtotal: number;
  descuento: number;
  base: number;
  iva: number;
  ivaPorcentaje: number;
  propina: number;
  total: number;
};

export function calcularTotales(params: {
  lineas: LineaCalculo[];
  descuentoTipo?: DescuentoTipo;
  descuentoValor?: number;
  propina?: number;
  ivaPorcentaje?: number;
}): Totales | { error: string } {
  const { lineas, descuentoTipo = 'monto', ivaPorcentaje = IVA_PORCENTAJE } = params;
  const r = ivaPorcentaje / 100;
  const valor = Number(params.descuentoValor) || 0;
  const prop = Number(params.propina) || 0;

  if (valor < 0) return { error: 'El descuento no puede ser negativo' };
  if (descuentoTipo === 'porcentaje' && valor > 100) return { error: 'El descuento no puede pasar de 100%' };
  if (prop < 0) return { error: 'La propina no puede ser negativa' };

  let subtotalRaw = 0;
  let ivaRaw = 0;
  for (const l of lineas) {
    const { base, iva } = importesLinea(l, r);
    subtotalRaw += base;
    ivaRaw += iva;
  }

  const descuentoRaw = descuentoTipo === 'porcentaje' ? (subtotalRaw * valor) / 100 : valor;
  if (descuentoRaw > subtotalRaw + 0.005) return { error: 'El descuento no puede ser mayor al subtotal' };
  const descuentoUsado = Math.min(descuentoRaw, subtotalRaw);
  const k = subtotalRaw > 0 ? (subtotalRaw - descuentoUsado) / subtotalRaw : 0;

  const subtotal = r2(subtotalRaw);
  const descuento = r2(descuentoUsado);
  const base = r2(subtotal - descuento);
  const totalSinPropina = r2(subtotalRaw - descuentoUsado + ivaRaw * k);
  const iva = r2(totalSinPropina - base);
  const propinaR = r2(prop);
  const total = r2(totalSinPropina + propinaR);

  return { subtotal, descuento, base, iva, ivaPorcentaje, propina: propinaR, total };
}