const { pool } = require('../config/db');

// Intentos de pago con tarjeta (TB_T_intento_pago_tarjeta, script sql/05).

// Anula los intentos sin pagar de estos pedidos: solo el ultimo se puede capturar.
async function anularAnteriores(idsPedidos, db) {
  await db.query(
    `UPDATE TB_T_intento_pago_tarjeta i
        SET estado = 'anulada', fecha_actualizacion = now()
      WHERE i.estado = 'creada'
        AND EXISTS (SELECT 1 FROM TB_T_intento_pago_pedido ip
                     WHERE ip.id_intento = i.id_intento AND ip.id_pedido = ANY($1::int[]))`,
    [idsPedidos]
  );
}

// datos: { orderId, idUsuario, idsPedidos, descuentoTipo, descuentoValor, propina, total,
//          nombreCliente, identificacion, conFactura }
async function crear(d, db) {
  const { rows } = await db.query(
    `INSERT INTO TB_T_intento_pago_tarjeta
       (order_id, id_usuario, descuento_tipo, descuento_valor, propina, total, nombre_cliente, identificacion, con_factura)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id_intento`,
    [d.orderId, d.idUsuario, d.descuentoTipo, d.descuentoValor, d.propina, d.total,
      d.nombreCliente || null, d.identificacion || null, Boolean(d.conFactura)]
  );
  const idIntento = rows[0].id_intento;
  for (const idPedido of d.idsPedidos) {
    await db.query('INSERT INTO TB_T_intento_pago_pedido (id_intento, id_pedido) VALUES ($1, $2)', [idIntento, idPedido]);
  }
  return idIntento;
}

// Toma el intento para capturarlo: solo si sigue 'creada' y lo pide quien lo creo (un solo uso).
async function tomarParaCaptura(orderId, idUsuario, db = pool) {
  const { rows } = await db.query(
    `UPDATE TB_T_intento_pago_tarjeta
        SET estado = 'procesando', fecha_actualizacion = now()
      WHERE order_id = $1 AND estado = 'creada' AND id_usuario = $2
      RETURNING *`,
    [orderId, idUsuario]
  );
  const intento = rows[0];
  if (!intento) return null;
  const { rows: pedidos } = await db.query(
    'SELECT id_pedido FROM TB_T_intento_pago_pedido WHERE id_intento = $1 ORDER BY id_pedido',
    [intento.id_intento]
  );
  return {
    ...intento,
    total: Number(intento.total),
    descuento_valor: Number(intento.descuento_valor),
    propina: Number(intento.propina),
    pedidos: pedidos.map((p) => p.id_pedido),
  };
}

async function cambiarEstado(idIntento, estado, { idTransaccion, idPago } = {}, db = pool) {
  await db.query(
    `UPDATE TB_T_intento_pago_tarjeta
        SET estado = $2, id_transaccion = COALESCE($3, id_transaccion), id_pago = $4, fecha_actualizacion = now()
      WHERE id_intento = $1`,
    [idIntento, estado, idTransaccion ? String(idTransaccion).slice(0, 30) : null, idPago || null]
  );
}

module.exports = { anularAnteriores, crear, tomarParaCaptura, cambiarEstado };
