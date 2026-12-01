// Cálculo de recargos, IVA, descuento y propina de un pedido.
// El IVA vigente se toma de la variable de entorno IVA_PORCENTAJE (por defecto 15).
// Confirmar la tarifa y el orden de los cálculos con el contador del negocio.
const IVA_PORCENTAJE = Number(process.env.IVA_PORCENTAJE) || 15;

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// Recargos por variante, leídos del texto de personalización
// (ej. "Relleno: Queso, Masa: Mixta, Presentación: Para llevar").
const calcularRecargo = (personalizacion = '') => {
  const masa = /Masa:\s*([^,]+)/i.exec(personalizacion);
  const presentacion = /Presentaci.n:\s*([^,]+)/i.exec(personalizacion);
  let recargo = 0;
  const m = masa ? masa[1].trim() : '';
  if (m === 'Mixta') recargo += 0.25;
  if (m === 'Maduro') recargo += 0.5;
  const p = presentacion ? presentacion[1].trim() : '';
  if (p === 'Para llevar') recargo += 0.25;
  return recargo;
};

// lineas: [{ precioUnitario, cantidad, incluyeIva, aplicaIva }]
//   aplicaIva  = false -> el producto NO paga IVA (base = precio, IVA = 0)
//   incluyeIva = true  -> el precio ya trae el IVA dentro
//   incluyeIva = false -> al precio se le suma el IVA
// Importes de una línea (antes del descuento): base sin IVA, IVA y total con IVA
const importesLinea = (l, ivaPorcentaje = IVA_PORCENTAJE) => {
  const r = ivaPorcentaje / 100;
  const bruto = l.precioUnitario * l.cantidad;
  if (l.aplicaIva === false) return { base: bruto, iva: 0 };
  const base = l.incluyeIva === false ? bruto : bruto / (1 + r);
  return { base, iva: base * r };
};

// Detalle por producto para mostrar en pantalla y en el comprobante
const detalleLineas = (lineas, ivaPorcentaje = IVA_PORCENTAJE) =>
  lineas.map((l) => {
    const { base, iva } = importesLinea(l, ivaPorcentaje);
    const sinIva = r2(base);
    const conIva = r2(base + iva);
    return { sinIva, iva: r2(conIva - sinIva), conIva, aplicaIva: l.aplicaIva !== false };
  });

// descuento: se resta del subtotal SIN IVA (en dólares o en porcentaje)
// propina: se suma al final y no paga IVA
const calcularTotales = ({
  lineas,
  descuentoTipo = 'monto',
  descuentoValor = 0,
  propina = 0,
  ivaPorcentaje = IVA_PORCENTAJE,
}) => {
  const valor = Number(descuentoValor) || 0;
  const prop = Number(propina) || 0;

  if (descuentoTipo !== 'monto' && descuentoTipo !== 'porcentaje') return { error: 'Tipo de descuento no válido' };
  if (valor < 0) return { error: 'El descuento no puede ser negativo' };
  if (descuentoTipo === 'porcentaje' && valor > 100) return { error: 'El descuento no puede pasar de 100%' };
  if (prop < 0) return { error: 'La propina no puede ser negativa' };

  let subtotalRaw = 0;
  let ivaRaw = 0;
  for (const l of lineas) {
    const { base, iva } = importesLinea(l, ivaPorcentaje);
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
  // El total sin propina se redondea una sola vez y el IVA es la diferencia:
  // así las líneas de la factura siempre suman exacto y, sin descuento, el total es el precio listado.
  const totalSinPropina = r2(subtotalRaw - descuentoUsado + ivaRaw * k);
  const iva = r2(totalSinPropina - base);
  const propinaR = r2(prop);
  const total = r2(totalSinPropina + propinaR);

  return { subtotal, descuento, base, iva, ivaPorcentaje, propina: propinaR, total };
};

module.exports = { IVA_PORCENTAJE, r2, calcularRecargo, calcularTotales, detalleLineas };