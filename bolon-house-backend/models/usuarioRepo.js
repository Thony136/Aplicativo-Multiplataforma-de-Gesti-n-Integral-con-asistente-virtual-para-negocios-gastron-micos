const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');

// Acceso a TB_M_usuario (PostgreSQL).

const ROLES = ['admin', 'cajero', 'mesero', 'cocina'];

// Columnas publicas: nunca se devuelve password_hash.
const COLUMNAS = 'id_usuario, nombre, email, rol, activo, fecha_creacion';

// Formato de salida compatible con el frontend (que lee _id, nombre, email, rol).
const aSalida = (fila) =>
  fila && {
    _id: fila.id_usuario,
    id: fila.id_usuario,
    nombre: fila.nombre,
    email: fila.email,
    rol: fila.rol,
    activo: fila.activo,
    createdAt: fila.fecha_creacion,
  };

const normalizarEmail = (email) => String(email || '').trim().toLowerCase();

const hashPassword = async (password) => bcrypt.hash(password, await bcrypt.genSalt(10));

const compararPassword = (password, hash) => bcrypt.compare(password, hash);

// Acepta solo enteros positivos como id (evita errores de tipo en la consulta).
const idValido = (id) => /^[1-9][0-9]*$/.test(String(id));

async function buscarPorId(id, db = pool) {
  if (!idValido(id)) return null;
  const { rows } = await db.query(`SELECT ${COLUMNAS} FROM TB_M_usuario WHERE id_usuario = $1`, [id]);
  return rows[0] || null;
}

// Incluye password_hash: solo para verificar el inicio de sesion.
async function buscarPorEmailConPassword(email, db = pool) {
  const { rows } = await db.query(
    `SELECT ${COLUMNAS}, password_hash FROM TB_M_usuario WHERE email = $1`,
    [normalizarEmail(email)]
  );
  return rows[0] || null;
}

async function existeEmail(email, db = pool) {
  const { rowCount } = await db.query('SELECT 1 FROM TB_M_usuario WHERE email = $1', [normalizarEmail(email)]);
  return rowCount > 0;
}

async function crear({ nombre, email, password, rol }, db = pool) {
  const passwordHash = await hashPassword(password);
  const { rows } = await db.query(
    `INSERT INTO TB_M_usuario (nombre, email, password_hash, rol)
     VALUES ($1, $2, $3, $4) RETURNING ${COLUMNAS}`,
    [String(nombre).trim(), normalizarEmail(email), passwordHash, rol]
  );
  return rows[0];
}

async function listar(db = pool) {
  const { rows } = await db.query(`SELECT ${COLUMNAS} FROM TB_M_usuario ORDER BY fecha_creacion DESC, id_usuario DESC`);
  return rows;
}

async function actualizar(id, { nombre, rol }, db = pool) {
  const { rows } = await db.query(
    `UPDATE TB_M_usuario
        SET nombre = COALESCE($2, nombre),
            rol    = COALESCE($3, rol)
      WHERE id_usuario = $1
      RETURNING ${COLUMNAS}`,
    [id, nombre === undefined ? null : String(nombre).trim(), rol === undefined ? null : rol]
  );
  return rows[0] || null;
}

async function eliminar(id, db = pool) {
  const { rowCount } = await db.query('DELETE FROM TB_M_usuario WHERE id_usuario = $1', [id]);
  return rowCount > 0;
}

// Evento de inicio de sesion en la auditoria (los triggers no lo cubren).
async function registrarLogin({ idUsuario, email, exito }, db = pool) {
  await db.query(
    `INSERT INTO TB_A_auditoria (id_usuario, tabla, id_registro, accion, valores_nuevos)
     VALUES ($1, 'tb_m_usuario', $1, 'login', $2)`,
    [idUsuario || null, JSON.stringify({ email: normalizarEmail(email), exito })]
  );
}

module.exports = {
  ROLES,
  aSalida,
  idValido,
  compararPassword,
  buscarPorId,
  buscarPorEmailConPassword,
  existeEmail,
  crear,
  listar,
  actualizar,
  eliminar,
  registrarLogin,
};
