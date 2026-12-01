const { pool } = require('../config/db');

// Caja (TB_T_cierre_caja).
// Al cerrar, las ventas por metodo y el total de gastos se toman de la vista VW_RESUMEN_CIERRE
// (solo cobros y gastos 'registrado' de esa caja). efectivo_esperado y diferencia los calcula la tabla.

const SELECT_CAJA = `
  SELECT c.*,
         ua.nombre AS ua_nombre, ua.rol AS ua_rol,
         uc.nombre AS uc_nombre, uc.rol AS uc_rol
    FROM TB_T_cierre_caja c
    LEFT JOIN TB_M_usuario ua ON ua.id_usuario = c.id_usuario_apertura
    LEFT JOIN TB_M_usuario uc ON uc.id_usuario = c.id_usuario_cierre`;

const num = (v) => (v === null || v === undefined ? undefined : Number(v));

// Ventas de una caja: un registro por pedido cobrado en ella.
async function ventasDeCaja(idCierre, db = pool) {
  const { rows } = await db.query(
    `SELECT p.id_pedido, p.numero, p.fecha_creacion, p.total, p.propina, p.origen, pg.metodo, m.numero AS mesa,
            p.cliente, u.id_usuario, u.nombre AS u_nombre, u.rol AS u_rol,
            COALESCE((SELECT json_agg(json_build_object(
                        'nombre', d.nombre_producto, 'cantidad', d.cantidad,
                        'precioUnitario', d.precio_unitario,
                        'personalizacion', COALESCE(d.personalizacion, '')) ORDER BY d.id_detalle)
                        FROM TB_T_detalle_pedido d
                       WHERE d.id_pedido = p.id_pedido AND d.estado = 'activo'), '[]'::json) AS items
       FROM TB_T_pago pg
       JOIN TB_T_pedido p ON p.id_pago = pg.id_pago
       LEFT JOIN TB_M_mesa m ON m.id_mesa = p.id_mesa
       LEFT JOIN TB_M_usuario u ON u.id_usuario = p.id_usuario
      WHERE pg.id_cierre = $1 AND pg.estado = 'registrado'
      ORDER BY p.numero`,
    [idCierre]
  );
  return rows.map((v) => ({
    pedido: v.id_pedido,
    numero: v.numero,
    fecha: v.fecha_creacion,
    total: Number(v.total),
    propina: Number(v.propina),
    metodoPago: v.metodo,
    mesa: v.mesa ? String(v.mesa) : '',
    cliente: v.cliente || '',
    items: v.items,
    origen: v.origen,
    vendedor: v.id_usuario || undefined,
    // Los pedidos de WhatsApp no tienen colaborador: los toma el asistente
    vendedorNombre: v.origen === 'whatsapp' ? 'WhatsApp' : v.u_nombre || (v.id_usuario ? '' : 'Usuario eliminado'),
    vendedorRol: v.origen === 'whatsapp' ? '' : v.u_rol || '',
  }));
}

// Propinas cobradas en la caja, por forma de pago. Ya estan DENTRO de las ventas de cada
// metodo (el cobro incluye la propina); se informan aparte porque son del personal.
async function propinasDeCaja(idCierre, db = pool) {
  const { rows } = await db.query(
    `SELECT pg.metodo, COALESCE(SUM(p.propina), 0) AS propinas
       FROM TB_T_pago pg JOIN TB_T_pedido p ON p.id_pago = pg.id_pago
      WHERE pg.id_cierre = $1 AND pg.estado = 'registrado'
      GROUP BY pg.metodo`,
    [idCierre]
  );
  const de = (m) => Number((rows.find((r) => r.metodo === m) || {}).propinas || 0);
  const efectivo = de('efectivo');
  const transferencia = de('transferencia');
  const tarjeta = de('tarjeta');

  // A quien pertenece cada propina: al colaborador que tomo el pedido (mesero o cajero)
  const { rows: personas } = await db.query(
    `SELECT u.id_usuario, COALESCE(u.nombre, CASE WHEN p.origen = 'whatsapp' THEN 'WhatsApp' ELSE 'Usuario eliminado' END) AS nombre,
            COALESCE(u.rol, '') AS rol,
            COUNT(*)::int AS pedidos,
            SUM(p.propina) FILTER (WHERE pg.metodo = 'efectivo') AS efectivo,
            SUM(p.propina) FILTER (WHERE pg.metodo = 'transferencia') AS transferencia,
            SUM(p.propina) FILTER (WHERE pg.metodo = 'tarjeta') AS tarjeta,
            SUM(p.propina) AS total
       FROM TB_T_pago pg
       JOIN TB_T_pedido p ON p.id_pago = pg.id_pago
       LEFT JOIN TB_M_usuario u ON u.id_usuario = p.id_usuario
      WHERE pg.id_cierre = $1 AND pg.estado = 'registrado' AND p.propina > 0
      GROUP BY 1, 2, 3
      ORDER BY SUM(p.propina) DESC, 2`,
    [idCierre]
  );
  const porPersona = personas.map((r) => ({
    usuario: r.id_usuario || undefined,
    nombre: r.nombre,
    rol: r.rol,
    pedidos: r.pedidos,
    efectivo: Number(r.efectivo || 0),
    transferencia: Number(r.transferencia || 0),
    tarjeta: Number(r.tarjeta || 0),
    total: Number(r.total || 0),
  }));

  return { efectivo, transferencia, tarjeta, total: Math.round((efectivo + transferencia + tarjeta) * 100) / 100, porPersona };
}

// Formato de salida compatible con el frontend (CashContext).
async function aSalida(c, db = pool) {
  if (!c) return null;
  return {
    _id: c.id_cierre,
    id: c.id_cierre,
    estado: c.estado,
    montoInicial: Number(c.monto_inicial),
    abiertoPor: { _id: c.id_usuario_apertura, nombre: c.ua_nombre, rol: c.ua_rol },
    fechaApertura: c.fecha_apertura,
    cerradoPor: c.id_usuario_cierre ? { _id: c.id_usuario_cierre, nombre: c.uc_nombre, rol: c.uc_rol } : null,
    fechaCierre: c.fecha_cierre || undefined,
    ventasEfectivo: Number(c.ventas_efectivo),
    ventasTransferencia: Number(c.ventas_transferencia),
    ventasTarjeta: Number(c.ventas_tarjeta),
    totalGastos: Number(c.total_gastos),
    // Incluidas en las ventas de arriba; { efectivo, transferencia, tarjeta, total }
    propinas: await propinasDeCaja(c.id_cierre, db),
    efectivoEsperado: num(c.efectivo_esperado),
    efectivoContado: num(c.efectivo_contado),
    diferencia: num(c.diferencia),
    // Como antes: el detalle de ventas se muestra en las cajas ya cerradas
    ventas: c.estado === 'cerrada' ? await ventasDeCaja(c.id_cierre, db) : [],
    createdAt: c.fecha_apertura,
  };
}

async function buscarAbierta(db = pool) {
  const { rows } = await db.query(`${SELECT_CAJA} WHERE c.estado = 'abierta'`);
  return rows[0] || null;
}

async function buscarPorId(id, db = pool) {
  const { rows } = await db.query(`${SELECT_CAJA} WHERE c.id_cierre = $1`, [id]);
  return rows[0] || null;
}

async function listar(db = pool) {
  const { rows } = await db.query(`${SELECT_CAJA} ORDER BY c.fecha_apertura DESC, c.id_cierre DESC`);
  return rows;
}

async function abrir({ idUsuario, montoInicial }, db) {
  const { rows } = await db.query(
    'INSERT INTO TB_T_cierre_caja (id_usuario_apertura, monto_inicial) VALUES ($1, $2) RETURNING id_cierre',
    [idUsuario, montoInicial]
  );
  return buscarPorId(rows[0].id_cierre, db);
}

// Cierra la caja abierta. Devuelve la caja cerrada o null si no habia caja abierta.
async function cerrar({ idUsuario, efectivoContado }, db) {
  // FOR UPDATE: espera a los cobros en curso y evita cerrar dos veces a la vez
  const { rows } = await db.query(
    "SELECT id_cierre FROM TB_T_cierre_caja WHERE estado = 'abierta' FOR UPDATE"
  );
  if (!rows[0]) return null;
  const idCierre = rows[0].id_cierre;

  await db.query(
    `UPDATE TB_T_cierre_caja c
        SET estado = 'cerrada', id_usuario_cierre = $2, fecha_cierre = now(),
            ventas_efectivo = r.ventas_efectivo, ventas_transferencia = r.ventas_transferencia,
            ventas_tarjeta = r.ventas_tarjeta, total_gastos = r.total_gastos,
            efectivo_contado = $3
       FROM VW_RESUMEN_CIERRE r
      WHERE r.id_cierre = c.id_cierre AND c.id_cierre = $1`,
    [idCierre, idUsuario, efectivoContado]
  );
  return buscarPorId(idCierre, db);
}

module.exports = { aSalida, buscarAbierta, listar, abrir, cerrar };
