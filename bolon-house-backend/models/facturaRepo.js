const { pool } = require('../config/db');
const { r2, detalleLineas } = require('../utils/calculoPedido');

// Recibos (TB_T_factura).
// En el esquema v4 el recibo pertenece a un cobro (id_pago, uno por cobro): los productos,
// el metodo, el monto recibido y el vuelto se leen del cobro y de sus pedidos.
// Comprobante interno: NO es una factura electronica autorizada por el SRI.

const CONSUMIDOR_FINAL_ID = '9999999999999';

// Encabezado del recibo: TB_M_configuracion_negocio; si un dato falta, se usa el del .env.
async function datosNegocio(db = pool) {
  const { rows } = await db.query(
    'SELECT nombre, ruc, direccion, telefono FROM TB_M_configuracion_negocio WHERE id_config = 1'
  );
  const c = rows[0] || {};
  return {
    nombre: c.nombre || process.env.NEGOCIO_NOMBRE || 'Cavalero & Co.',
    ruc: c.ruc || process.env.NEGOCIO_RUC || '',
    direccion: c.direccion || process.env.NEGOCIO_DIRECCION || '',
    telefono: c.telefono || process.env.NEGOCIO_TELEFONO || '',
  };
}

// Siguiente numero F-000001, F-000002... El bloqueo evita que dos cobros a la vez
// obtengan el mismo numero (se libera al terminar la transaccion).
async function siguienteNumero(db) {
  await db.query("SELECT pg_advisory_xact_lock(hashtext('tb_t_factura.numero'))");
  const { rows } = await db.query(
    `SELECT COALESCE(MAX(substring(numero_comprobante FROM 3)::int), 0) + 1 AS n
       FROM TB_T_factura WHERE numero_comprobante ~ '^F-[0-9]+$'`
  );
  return `F-${String(rows[0].n).padStart(6, '0')}`;
}

// desglose: { subtotal, descuento, iva, ivaPorcentaje, propina, total }
async function crear({ idPago, nombreCliente, identificacion, desglose }, db) {
  const numero = await siguienteNumero(db);
  const { rows } = await db.query(
    `INSERT INTO TB_T_factura
       (id_pago, numero_comprobante, nombre_cliente, identificacion_cliente,
        subtotal, descuento, iva, porcentaje_iva, propina, total)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id_factura`,
    [
      idPago,
      numero,
      nombreCliente || 'Consumidor final',
      identificacion || CONSUMIDOR_FINAL_ID,
      desglose.subtotal,
      desglose.descuento,
      desglose.iva,
      desglose.ivaPorcentaje,
      desglose.propina,
      desglose.total,
    ]
  );
  return rows[0].id_factura;
}

async function idPorPago(idPago, db = pool) {
  const { rows } = await db.query('SELECT id_factura FROM TB_T_factura WHERE id_pago = $1', [idPago]);
  return rows[0] ? rows[0].id_factura : null;
}

// Recibo completo (formato que usa ComprobanteModal).
async function respuesta(idFactura, db = pool) {
  const { rows } = await db.query(
    `SELECT f.*, pg.metodo, pg.monto_recibido, pg.cambio, pg.numero_voucher, pg.id_usuario AS emitido_por
       FROM TB_T_factura f JOIN TB_T_pago pg ON pg.id_pago = f.id_pago
      WHERE f.id_factura = $1`,
    [idFactura]
  );
  const f = rows[0];
  if (!f) return null;

  const { rows: pedidos } = await db.query(
    `SELECT p.id_pedido, m.numero AS mesa
       FROM TB_T_pedido p LEFT JOIN TB_M_mesa m ON m.id_mesa = p.id_mesa
      WHERE p.id_pago = $1 ORDER BY p.id_pedido`,
    [f.id_pago]
  );
  const { rows: lineas } = await db.query(
    `SELECT d.nombre_producto, d.cantidad, d.precio_unitario, d.personalizacion, d.aplica_iva
       FROM TB_T_detalle_pedido d JOIN TB_T_pedido p ON p.id_pedido = d.id_pedido
      WHERE p.id_pago = $1 AND d.estado = 'activo'
      ORDER BY p.id_pedido, d.id_detalle`,
    [f.id_pago]
  );

  const porcentaje = Number(f.porcentaje_iva);
  const detalle = detalleLineas(
    lineas.map((l) => ({
      precioUnitario: Number(l.precio_unitario),
      cantidad: l.cantidad,
      incluyeIva: false,
      aplicaIva: l.aplica_iva,
    })),
    porcentaje
  );
  const mesa = pedidos.find((p) => p.mesa);

  return {
    _id: f.id_factura,
    id: f.id_factura,
    pedido: pedidos[0] ? pedidos[0].id_pedido : null,
    pedidos: pedidos.map((p) => p.id_pedido),
    numeroComprobante: f.numero_comprobante,
    fecha: f.fecha_emision,
    estado: f.estado,
    nombreCliente: f.nombre_cliente,
    identificacionCliente: f.identificacion_cliente === CONSUMIDOR_FINAL_ID ? '' : f.identificacion_cliente,
    items: lineas.map((l, i) => ({
      nombre: l.nombre_producto,
      cantidad: l.cantidad,
      precioUnitario: Number(l.precio_unitario),
      personalizacion: l.personalizacion || '',
      aplicaIva: detalle[i].aplicaIva,
      subtotalSinIva: detalle[i].sinIva,
      subtotalConIva: detalle[i].conIva,
    })),
    subtotal: Number(f.subtotal),
    descuento: Number(f.descuento),
    base: r2(Number(f.subtotal) - Number(f.descuento)),
    iva: Number(f.iva),
    ivaPorcentaje: porcentaje,
    propina: Number(f.propina),
    total: Number(f.total),
    metodoPago: f.metodo,
    referenciaPago: f.numero_voucher || undefined,
    montoRecibido: f.monto_recibido === null ? undefined : Number(f.monto_recibido),
    vuelto: f.cambio === null ? undefined : Number(f.cambio),
    mesa: mesa ? String(mesa.mesa) : '',
    emitidoPor: f.emitido_por,
    createdAt: f.fecha_emision,
    negocio: await datosNegocio(db),
  };
}

module.exports = { crear, idPorPago, respuesta, datosNegocio };
