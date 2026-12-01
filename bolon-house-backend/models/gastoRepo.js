const { pool } = require('../config/db');

// Gastos (TB_T_gasto).
// Todo gasto queda ligado a la caja abierta (id_cierre).

const aSalida = (g) =>
  g && {
    _id: g.id_gasto,
    id: g.id_gasto,
    descripcion: g.descripcion,
    monto: Number(g.monto),
    estado: g.estado,
    idCierre: g.id_cierre,
    registradoPor: g.id_usuario,
    createdAt: g.fecha,
  };

async function crear({ idCierre, idUsuario, descripcion, monto }, db) {
  const { rows } = await db.query(
    `INSERT INTO TB_T_gasto (id_cierre, id_usuario, descripcion, monto)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [idCierre, idUsuario, descripcion, monto]
  );
  return rows[0];
}

// Gastos registrados entre dos fechas (el dia de hoy, igual que antes)
async function listarEntre(inicio, fin, db = pool) {
  const { rows } = await db.query(
    `SELECT * FROM TB_T_gasto
      WHERE fecha >= $1 AND fecha <= $2 AND estado = 'registrado'
      ORDER BY fecha DESC, id_gasto DESC`,
    [inicio, fin]
  );
  return rows;
}

async function eliminar(id, db) {
  const { rowCount } = await db.query('DELETE FROM TB_T_gasto WHERE id_gasto = $1', [id]);
  return rowCount > 0;
}

module.exports = { aSalida, crear, listarEntre, eliminar };
