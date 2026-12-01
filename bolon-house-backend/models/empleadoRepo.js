const { pool } = require('../config/db');

// Fichas de empleado (TB_M_empleado, 1 a 1 con TB_M_usuario).

// campo de la API -> columna
const COLUMNAS = {
  cedula: 'cedula',
  nombres: 'nombres',
  apellidos: 'apellidos',
  fechaNacimiento: 'fecha_nacimiento',
  telefono: 'telefono',
  direccion: 'direccion',
  contactoEmergenciaNombre: 'contacto_emergencia_nombre',
  contactoEmergenciaTelefono: 'contacto_emergencia_telefono',
  cargo: 'cargo',
  fechaIngreso: 'fecha_ingreso',
  tipoContrato: 'tipo_contrato',
  turno: 'turno',
  activo: 'activo',
  fechaSalida: 'fecha_salida',
  afiliado: 'afiliado',
  numeroAfiliacion: 'numero_afiliacion',
  fechaAfiliacion: 'fecha_afiliacion',
};
const FECHAS = ['fechaNacimiento', 'fechaIngreso', 'fechaSalida', 'fechaAfiliacion'];

// Las fechas se leen como texto 'YYYY-MM-DD' para no depender de la zona horaria.
const SELECT_EMPLEADO = `SELECT e.*, ${FECHAS.map((f) => `to_char(e.${COLUMNAS[f]}, 'YYYY-MM-DD') AS txt_${COLUMNAS[f]}`).join(', ')}
  FROM TB_M_empleado e`;

// Fila de la BD -> objeto con los nombres de la API (sin _id ni usuario)
const aCampos = (f) => {
  const datos = {};
  for (const [campo, col] of Object.entries(COLUMNAS)) {
    datos[campo] = FECHAS.includes(campo) ? f[`txt_${col}`] : f[col];
  }
  return datos;
};

// Formato de salida compatible con el frontend
const aSalida = (f) => {
  if (!f) return null;
  const d = aCampos(f);
  const salida = { _id: f.id_empleado, id: f.id_empleado, usuario: f.id_usuario };
  for (const [campo, valor] of Object.entries(d)) {
    if (valor !== null) salida[campo] = valor;
  }
  salida.numeroAfiliacion = d.numeroAfiliacion || '';
  return salida;
};

async function listar(db = pool) {
  const { rows } = await db.query(`${SELECT_EMPLEADO} ORDER BY e.apellidos, e.nombres`);
  return rows;
}

async function buscarPorUsuario(idUsuario, db = pool) {
  const { rows } = await db.query(`${SELECT_EMPLEADO} WHERE e.id_usuario = $1`, [idUsuario]);
  return rows[0] || null;
}

// datos: todos los campos de la ficha ya validados (nombres de la API)
async function crear(idUsuario, datos, db) {
  const campos = Object.keys(COLUMNAS);
  const { rows } = await db.query(
    `INSERT INTO TB_M_empleado (id_usuario, ${campos.map((c) => COLUMNAS[c]).join(', ')})
     VALUES ($1, ${campos.map((_, i) => `$${i + 2}`).join(', ')})
     RETURNING id_empleado`,
    [idUsuario, ...campos.map((c) => datos[c])]
  );
  return rows[0].id_empleado;
}

async function actualizar(idUsuario, datos, db) {
  const campos = Object.keys(COLUMNAS);
  await db.query(
    `UPDATE TB_M_empleado SET ${campos.map((c, i) => `${COLUMNAS[c]} = $${i + 2}`).join(', ')}
      WHERE id_usuario = $1`,
    [idUsuario, ...campos.map((c) => datos[c])]
  );
}

module.exports = { COLUMNAS, FECHAS, aCampos, aSalida, listar, buscarPorUsuario, crear, actualizar };
