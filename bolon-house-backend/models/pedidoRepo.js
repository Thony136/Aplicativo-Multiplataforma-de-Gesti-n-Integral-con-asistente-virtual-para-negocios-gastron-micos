const { pool } = require('../config/db');
const { estimar } = require('../utils/tiempoPedido');
const { rutaComprobante } = require('../services/pagoTransferencia');

// Acceso a TB_T_pedido y TB_T_detalle_pedido (PostgreSQL).
//
// Equivalencias entre la API (nombres que usa el frontend) y la base de datos:
//   estado      en_proceso <-> preparando, completado <-> entregado (los demas son iguales)
//   mesa        "3" -> tipo_pedido 'mesa' + id_mesa de la mesa numero 3; vacio -> 'para_llevar'
//   metodoPago  -> metodo_pago_previsto (el cobro real queda en TB_T_pago)
//   montoRecibido / vuelto -> se leen del pago (TB_T_pago) cuando el pedido ya fue cobrado
//   comprobante -> recibo emitido (TB_T_factura) del pago del pedido

const ESTADO_A_BD = {
  pendiente: 'pendiente',
  en_proceso: 'preparando',
  preparando: 'preparando',
  listo: 'listo',
  completado: 'entregado',
  entregado: 'entregado',
  cancelado: 'cancelado',
};
const ESTADO_A_API = {
  pendiente: 'pendiente',
  preparando: 'en_proceso',
  listo: 'listo',
  entregado: 'completado',
  cancelado: 'cancelado',
};

const SELECT_PEDIDO = `
  SELECT p.*, m.numero AS mesa_numero,
         u.nombre AS u_nombre, u.email AS u_email, u.rol AS u_rol,
         pg.monto_recibido, pg.cambio, pg.metodo AS pago_metodo, pg.numero_voucher,
         f.id_factura, f.numero_comprobante, f.fecha_emision,
         COALESCE((
           SELECT json_agg(json_build_object(
                    'producto', d.id_producto,
                    'nombre', d.nombre_producto,
                    'precioUnitario', d.precio_unitario,
                    'cantidad', d.cantidad,
                    'personalizacion', COALESCE(d.personalizacion, ''),
                    'incluyeIva', false,
                    'aplicaIva', d.aplica_iva
                  ) ORDER BY d.id_detalle)
             FROM TB_T_detalle_pedido d
            WHERE d.id_pedido = p.id_pedido AND d.estado = 'activo'
         ), '[]'::json) AS items
    FROM TB_T_pedido p
    LEFT JOIN TB_M_mesa m     ON m.id_mesa = p.id_mesa
    LEFT JOIN TB_M_usuario u  ON u.id_usuario = p.id_usuario
    LEFT JOIN TB_T_pago pg    ON pg.id_pago = p.id_pago AND pg.estado = 'registrado'
    LEFT JOIN TB_T_factura f  ON f.id_pago = p.id_pago AND f.estado = 'emitida'`;

const num = (v) => (v === null || v === undefined ? undefined : Number(v));

// Formato de salida compatible con el frontend.
const aSalida = (f) =>
  f && {
    _id: f.id_pedido,
    id: f.id_pedido,
    numero: f.numero,
    origen: f.origen,
    tipoPedido: f.tipo_pedido,
    items: f.items,
    subtotal: num(f.subtotal),
    descuentoTipo: f.descuento_tipo,
    descuentoValor: num(f.descuento_valor),
    descuento: num(f.descuento),
    iva: num(f.iva),
    ivaPorcentaje: num(f.porcentaje_iva),
    propina: num(f.propina),
    total: num(f.total),
    montoRecibido: num(f.monto_recibido),
    vuelto: num(f.cambio),
    estado: ESTADO_A_API[f.estado] || f.estado,
    cliente: f.cliente || 'Consumidor final',
    mesa: f.mesa_numero ? String(f.mesa_numero) : '',
    // Ya cobrado: metodo real del cobro. Si no: el metodo previsto al tomar el pedido.
    metodoPago: f.pago_metodo || f.metodo_pago_previsto || undefined,
    referenciaPago: f.numero_voucher || undefined,
    pagado: f.id_pago !== null,
    telefonoCliente: f.telefono_cliente || undefined,
    direccionEntrega: f.direccion_entrega || undefined,
    confirmadoEn: f.confirmado_en || undefined,
    // Pedido de WhatsApp pagado por transferencia: hay foto/PDF del comprobante para verificar
    comprobanteTransferencia: f.origen === 'whatsapp' && !!rutaComprobante(f.id_pedido),
    minutosEstimados: num(f.minutos_estimados),
    entregaEstimada: f.entrega_estimada || undefined,
    notas: f.notas || '',
    creadoPor: f.id_usuario
      ? { _id: f.id_usuario, nombre: f.u_nombre, email: f.u_email, rol: f.u_rol }
      : null,
    comprobante: f.id_factura
      ? { id: f.id_factura, numeroComprobante: f.numero_comprobante, fecha: f.fecha_emision }
      : null,
    createdAt: f.fecha_creacion,
  };

const idValido = (id) => /^[1-9][0-9]*$/.test(String(id));

async function porcentajeIva(db = pool) {
  const { rows } = await db.query('SELECT porcentaje_iva FROM TB_M_configuracion_negocio WHERE id_config = 1');
  return rows[0] ? Number(rows[0].porcentaje_iva) : null;
}

// Producto por id numerico o por codigo del menu (b1, t3...), que usa el frontend.
async function buscarProducto(referencia, db = pool) {
  const ref = String(referencia ?? '').trim();
  if (!ref) return null;
  const { rows } = await db.query(
    `SELECT id_producto, nombre, precio, aplica_iva
       FROM TB_M_producto
      WHERE activo AND (codigo_menu = $1 OR ($2::int IS NOT NULL AND id_producto = $2::int))
      ORDER BY (codigo_menu = $1) DESC
      LIMIT 1`,
    [ref, idValido(ref) && ref.length < 10 ? ref : null]
  );
  return rows[0] || null;
}

async function idMesaPorNumero(numero, db = pool) {
  const { rows } = await db.query('SELECT id_mesa FROM TB_M_mesa WHERE numero = $1 AND activa', [numero]);
  return rows[0] ? rows[0].id_mesa : null;
}

async function listar({ estado } = {}, db = pool) {
  const valores = [];
  let where = '';
  if (estado !== undefined) {
    valores.push(ESTADO_A_BD[estado] || estado);
    where = 'WHERE p.estado = $1';
  }
  const { rows } = await db.query(`${SELECT_PEDIDO} ${where} ORDER BY p.fecha_creacion DESC, p.id_pedido DESC`, valores);
  return rows;
}

async function buscarPorId(id, db = pool) {
  if (!idValido(id)) return null;
  const { rows } = await db.query(`${SELECT_PEDIDO} WHERE p.id_pedido = $1`, [id]);
  return rows[0] || null;
}

// pedido: { idUsuario, idMesa, cliente, notas, metodoPago, totales, descuentoTipo, descuentoValor }
// lineas: [{ idProducto, nombre, precioUnitario, cantidad, personalizacion, aplicaIva }]
async function crear(pedido, lineas, db = pool) {
  const t = pedido.totales;
  const tipoPedido = pedido.idMesa ? 'mesa' : 'para_llevar';
  // Tiempo estimado segun la cola de la cocina y el tamano del pedido
  const est = await estimar({ lineas, tipoPedido }, db);
  const { rows } = await db.query(
    `INSERT INTO TB_T_pedido
       (origen, tipo_pedido, id_mesa, id_usuario, cliente, metodo_pago_previsto,
        subtotal, descuento_tipo, descuento_valor, descuento, iva, porcentaje_iva, propina, total, notas,
        minutos_estimados, entrega_estimada)
     VALUES ('local', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     RETURNING id_pedido`,
    [
      tipoPedido,
      pedido.idMesa || null,
      pedido.idUsuario,
      pedido.cliente,
      pedido.metodoPago || null,
      t.subtotal,
      pedido.descuentoTipo,
      pedido.descuentoValor,
      t.descuento,
      t.iva,
      t.ivaPorcentaje,
      t.propina,
      t.total,
      pedido.notas,
      est.minutos,
      est.entregaEstimada,
    ]
  );
  const idPedido = rows[0].id_pedido;
  for (const l of lineas) {
    await db.query(
      `INSERT INTO TB_T_detalle_pedido
         (id_pedido, id_producto, nombre_producto, cantidad, precio_unitario, personalizacion, aplica_iva)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [idPedido, l.idProducto, l.nombre, l.cantidad, l.precioUnitario, l.personalizacion || null, l.aplicaIva]
    );
  }
  return buscarPorId(idPedido, db);
}

// Pedido confirmado por el cliente en WhatsApp (origen 'whatsapp', sin colaborador).
// pedido: { idConversacion, telefono, cliente, tipoEntrega: 'retiro'|'domicilio', direccion, totales }
// El pago es al recibir: lo coordina el local (retiro) o el repartidor (domicilio).
// pedido.estimacion: la que se calculo al confirmar (si no viene, se calcula aqui).
async function crearWhatsapp(pedido, lineas, db) {
  const t = pedido.totales;
  const est = pedido.estimacion || (await estimar({ lineas, tipoPedido: pedido.tipoEntrega }, db));
  const { rows } = await db.query(
    `INSERT INTO TB_T_pedido
       (origen, tipo_pedido, id_conversacion, cliente, telefono_cliente, direccion_entrega, confirmado_en,
        subtotal, descuento, iva, porcentaje_iva, propina, total, notas, minutos_estimados, entrega_estimada,
        metodo_pago_previsto)
     VALUES ('whatsapp', $1, $2, $3, $4, $5, now(), $6, 0, $7, $8, 0, $9, $10, $11, $12, $13)
     RETURNING id_pedido`,
    [
      pedido.tipoEntrega,
      pedido.idConversacion,
      pedido.cliente,
      pedido.telefono,
      pedido.tipoEntrega === 'domicilio' ? pedido.direccion : null,
      t.subtotal,
      t.iva,
      t.ivaPorcentaje,
      t.total,
      pedido.notas || null,
      est.minutos,
      est.entregaEstimada,
      pedido.metodoPago || null, // 'transferencia': el cliente envio el comprobante por WhatsApp
    ]
  );
  const idPedido = rows[0].id_pedido;
  for (const l of lineas) {
    await db.query(
      `INSERT INTO TB_T_detalle_pedido
         (id_pedido, id_producto, nombre_producto, cantidad, precio_unitario, personalizacion, aplica_iva)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [idPedido, l.idProducto, l.nombre, l.cantidad, l.precioUnitario, l.personalizacion || null, l.aplicaIva]
    );
  }
  return buscarPorId(idPedido, db);
}

// cambios: { estado?, cliente?, notas?, idMesa? (null = para llevar) }
async function actualizar(id, cambios, db = pool) {
  const sets = [];
  const valores = [id];
  const agregar = (columna, valor) => {
    valores.push(valor);
    sets.push(`${columna} = $${valores.length}`);
  };
  if (cambios.estado !== undefined) agregar('estado', ESTADO_A_BD[cambios.estado]);
  if (cambios.cliente !== undefined) agregar('cliente', cambios.cliente);
  if (cambios.notas !== undefined) agregar('notas', cambios.notas);
  if (cambios.idMesa !== undefined) {
    agregar('id_mesa', cambios.idMesa);
    agregar('tipo_pedido', cambios.idMesa ? 'mesa' : 'para_llevar');
  }
  if (sets.length) {
    const { rowCount } = await db.query(`UPDATE TB_T_pedido SET ${sets.join(', ')} WHERE id_pedido = $1`, valores);
    if (!rowCount) return null;
  }
  return buscarPorId(id, db);
}

// Pedidos de WhatsApp del cliente que aun no se cobran ni se entregan (ultimas 24 h).
// Se bloquean para cancelarlos dentro de la misma transaccion.
async function whatsappActivosDe(telefono, db) {
  const { rows } = await db.query(
    `SELECT id_pedido, numero, estado, total, tipo_pedido, fecha_creacion,
            (SELECT string_agg(d.cantidad || '× ' || d.nombre_producto, ', ' ORDER BY d.id_detalle)
               FROM TB_T_detalle_pedido d
              WHERE d.id_pedido = p.id_pedido AND d.estado = 'activo') AS productos
       FROM TB_T_pedido p
      WHERE origen = 'whatsapp' AND telefono_cliente = $1 AND id_pago IS NULL
        AND estado IN ('pendiente', 'preparando', 'listo')
        AND confirmado_en > now() - interval '24 hours'
      ORDER BY numero DESC
      FOR UPDATE`,
    [telefono]
  );
  return rows;
}

// Cocina agrega minutos a la hora estimada de un pedido activo. Si ya estaba vencido, los
// minutos se cuentan desde ahora. minutos_estimados (el calculo inicial, max 45) no cambia:
// el tiempo agregado es la diferencia entre la nueva hora y ese calculo.
async function agregarTiempo(idPedido, minutos, db = pool) {
  const { rowCount } = await db.query(
    `UPDATE TB_T_pedido
        SET entrega_estimada = GREATEST(COALESCE(entrega_estimada, now()), now()) + make_interval(mins => $2)
      WHERE id_pedido = $1 AND estado IN ('pendiente', 'preparando', 'listo')`,
    [idPedido, minutos]
  );
  return rowCount > 0 ? buscarPorId(idPedido, db) : null;
}

// El cliente solo puede cancelar mientras cocina no lo empieza (estado pendiente)
async function cancelarWhatsapp(idPedido, db) {
  const { rowCount } = await db.query(
    `UPDATE TB_T_pedido SET estado = 'cancelado'
      WHERE id_pedido = $1 AND origen = 'whatsapp' AND estado = 'pendiente' AND id_pago IS NULL`,
    [idPedido]
  );
  return rowCount > 0;
}

async function eliminar(id, db = pool) {
  const { rowCount } = await db.query('DELETE FROM TB_T_pedido WHERE id_pedido = $1', [id]);
  return rowCount > 0;
}

module.exports = {
  ESTADO_A_BD,
  aSalida,
  idValido,
  porcentajeIva,
  buscarProducto,
  idMesaPorNumero,
  listar,
  buscarPorId,
  crear,
  crearWhatsapp,
  whatsappActivosDe,
  cancelarWhatsapp,
  agregarTiempo,
  actualizar,
  eliminar,
};
