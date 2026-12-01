const { pool } = require('../config/db');

// Cobros (TB_T_pago). Todo cobro queda ligado a la caja abierta (id_cierre).

// Caja abierta; FOR SHARE impide que se cierre mientras se registra el cobro.
async function cajaAbierta(db = pool) {
  const { rows } = await db.query("SELECT id_cierre FROM TB_T_cierre_caja WHERE estado = 'abierta' FOR SHARE");
  return rows[0] ? rows[0].id_cierre : null;
}

// Pedidos a cobrar, bloqueados para que nadie los cobre al mismo tiempo.
async function pedidosParaCobrar(ids, db) {
  const { rows } = await db.query(
    `SELECT id_pedido, numero, estado, id_pago, cliente
       FROM TB_T_pedido WHERE id_pedido = ANY($1::int[]) ORDER BY id_pedido FOR UPDATE`,
    [ids]
  );
  return rows;
}

async function lineasDePedido(idPedido, db) {
  const { rows } = await db.query(
    `SELECT precio_unitario, cantidad, aplica_iva FROM TB_T_detalle_pedido
      WHERE id_pedido = $1 AND estado = 'activo' ORDER BY id_detalle`,
    [idPedido]
  );
  return rows.map((l) => ({
    precioUnitario: Number(l.precio_unitario),
    cantidad: l.cantidad,
    incluyeIva: false,
    aplicaIva: l.aplica_iva,
  }));
}

// pago: { idCierre, idUsuario, metodo, monto, montoRecibido, tipoTarjeta, numeroVoucher }
async function crear(p, db) {
  const { rows } = await db.query(
    `INSERT INTO TB_T_pago (id_cierre, id_usuario, metodo, monto, monto_recibido, tipo_tarjeta, numero_voucher)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id_pago, cambio`,
    [
      p.idCierre,
      p.idUsuario,
      p.metodo,
      p.monto,
      p.metodo === 'efectivo' && p.montoRecibido !== undefined ? p.montoRecibido : null,
      p.metodo === 'tarjeta' ? p.tipoTarjeta : null,
      p.metodo === 'tarjeta' ? p.numeroVoucher : null,
    ]
  );
  return rows[0];
}

// Guarda en el pedido su parte del desglose y lo marca como cobrado (id_pago).
// marcarEntregado: al cobrar una MESA el pedido se da por entregado (como antes).
// Las ventas de mostrador (para llevar), con cualquier metodo de pago, conservan su
// estado para que cocina las prepare.
async function asignarAPedido(idPedido, idPago, d, db, marcarEntregado = true) {
  await db.query(
    `UPDATE TB_T_pedido
        SET subtotal = $3, descuento_tipo = $4, descuento_valor = $5, descuento = $6,
            iva = $7, porcentaje_iva = $8, propina = $9, total = $10,
            id_pago = $2,
            estado = CASE WHEN $11::boolean AND tipo_pedido = 'mesa' THEN 'entregado' ELSE estado END
      WHERE id_pedido = $1`,
    [idPedido, idPago, d.subtotal, d.descuentoTipo, d.descuentoValor, d.descuento, d.iva, d.ivaPorcentaje, d.propina, d.total,
      Boolean(marcarEntregado)]
  );
}

// Datos del cobro de un pedido (para emitir el recibo despues del cobro).
async function pagoDePedido(idPedido, db = pool) {
  const { rows } = await db.query(
    `SELECT p.id_pedido, p.estado, p.cliente, p.id_pago, pg.estado AS estado_pago
       FROM TB_T_pedido p LEFT JOIN TB_T_pago pg ON pg.id_pago = p.id_pago
      WHERE p.id_pedido = $1`,
    [idPedido]
  );
  return rows[0] || null;
}

// Suma del desglose de los pedidos de un cobro (es igual al total cobrado).
async function desgloseDePago(idPago, db) {
  const { rows } = await db.query(
    `SELECT SUM(subtotal) AS subtotal, SUM(descuento) AS descuento, SUM(iva) AS iva,
            MAX(porcentaje_iva) AS porcentaje_iva, SUM(propina) AS propina, SUM(total) AS total
       FROM TB_T_pedido WHERE id_pago = $1`,
    [idPago]
  );
  const r = rows[0];
  return {
    subtotal: Number(r.subtotal),
    descuento: Number(r.descuento),
    iva: Number(r.iva),
    ivaPorcentaje: Number(r.porcentaje_iva),
    propina: Number(r.propina),
    total: Number(r.total),
  };
}

module.exports = { cajaAbierta, pedidosParaCobrar, lineasDePedido, crear, asignarAPedido, pagoDePedido, desgloseDePago };
