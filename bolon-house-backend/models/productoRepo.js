const { pool } = require('../config/db');

// Acceso a TB_M_producto y TB_M_categoria (PostgreSQL).
// La API sigue recibiendo y devolviendo la categoria por su nombre ("Bolones", "Bebidas", ...).
// IVA: segun el esquema v4, si aplica_iva es TRUE el IVA se SUMA al precio del menu
// (el precio no lo incluye). Por eso la salida siempre envia incluyeIva = false.

const SELECT_PRODUCTO = `
  SELECT p.id_producto, p.codigo_menu, p.nombre, p.descripcion, p.precio,
         p.aplica_iva, p.disponible, p.activo, c.nombre AS categoria
    FROM TB_M_producto p
    JOIN TB_M_categoria c ON c.id_categoria = p.id_categoria`;

// Formato de salida compatible con el frontend (lee _id, codigoMenu, categoria, aplicaIva...).
const aSalida = (f) =>
  f && {
    _id: f.id_producto,
    id: f.id_producto,
    codigoMenu: f.codigo_menu,
    nombre: f.nombre,
    categoria: f.categoria,
    descripcion: f.descripcion || '',
    precio: Number(f.precio),
    incluyeIva: false,
    aplicaIva: f.aplica_iva,
    disponible: f.disponible,
    activo: f.activo,
  };

const idValido = (id) => /^[1-9][0-9]*$/.test(String(id));

const textoONull = (v) => {
  if (v === undefined || v === null) return null;
  const t = String(v).trim();
  return t === '' ? null : t;
};

async function idCategoria(nombre, db = pool) {
  const { rows } = await db.query(
    'SELECT id_categoria FROM TB_M_categoria WHERE nombre = $1 AND activo',
    [String(nombre).trim()]
  );
  return rows[0] ? rows[0].id_categoria : null;
}

async function listar({ categoria, disponible } = {}, db = pool) {
  const condiciones = [];
  const valores = [];
  if (categoria !== undefined) {
    valores.push(categoria);
    condiciones.push(`c.nombre = $${valores.length}`);
  }
  if (disponible !== undefined) {
    valores.push(disponible);
    condiciones.push(`p.disponible = $${valores.length}`);
  }
  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const { rows } = await db.query(`${SELECT_PRODUCTO} ${where} ORDER BY c.nombre, p.nombre`, valores);
  return rows;
}

async function buscarPorId(id, db = pool) {
  if (!idValido(id)) return null;
  const { rows } = await db.query(`${SELECT_PRODUCTO} WHERE p.id_producto = $1`, [id]);
  return rows[0] || null;
}

async function buscarPorCodigo(codigo, db = pool) {
  const { rows } = await db.query(`${SELECT_PRODUCTO} WHERE p.codigo_menu = $1`, [String(codigo).trim()]);
  return rows[0] || null;
}

// codigo_menu es obligatorio en el esquema. Si no se envia, se genera "P<id>"
// usando el mismo valor de la identidad (sin carreras entre inserciones).
async function crear(datos, db = pool) {
  const { rows } = await db.query(
    `WITH s AS (SELECT nextval(pg_get_serial_sequence('tb_m_producto', 'id_producto')) AS id)
     INSERT INTO TB_M_producto
            (id_producto, id_categoria, codigo_menu, nombre, descripcion, precio, aplica_iva, disponible)
     OVERRIDING SYSTEM VALUE
     SELECT s.id, $1, COALESCE($2, 'P' || s.id), $3, $4, $5, $6, $7 FROM s
     RETURNING id_producto`,
    [
      datos.idCategoria,
      textoONull(datos.codigoMenu),
      String(datos.nombre).trim(),
      textoONull(datos.descripcion),
      datos.precio,
      datos.aplicaIva === undefined ? true : Boolean(datos.aplicaIva),
      datos.disponible === undefined ? true : Boolean(datos.disponible),
    ]
  );
  return buscarPorId(rows[0].id_producto, db);
}

// Solo actualiza los campos recibidos (codigo_menu no se edita, igual que antes).
async function actualizar(id, cambios, db = pool) {
  const columnas = {
    idCategoria: 'id_categoria',
    nombre: 'nombre',
    descripcion: 'descripcion',
    precio: 'precio',
    aplicaIva: 'aplica_iva',
    disponible: 'disponible',
  };
  const sets = [];
  const valores = [id];
  for (const [campo, columna] of Object.entries(columnas)) {
    if (cambios[campo] === undefined) continue;
    let valor = cambios[campo];
    if (campo === 'nombre') valor = String(valor).trim();
    if (campo === 'descripcion') valor = textoONull(valor);
    if (campo === 'aplicaIva' || campo === 'disponible') valor = Boolean(valor);
    valores.push(valor);
    sets.push(`${columna} = $${valores.length}`);
  }
  if (sets.length) {
    const { rowCount } = await db.query(
      `UPDATE TB_M_producto SET ${sets.join(', ')} WHERE id_producto = $1`,
      valores
    );
    if (!rowCount) return null;
  }
  return buscarPorId(id, db);
}

async function eliminar(id, db = pool) {
  const { rowCount } = await db.query('DELETE FROM TB_M_producto WHERE id_producto = $1', [id]);
  return rowCount > 0;
}

module.exports = {
  aSalida,
  idValido,
  idCategoria,
  listar,
  buscarPorId,
  buscarPorCodigo,
  crear,
  actualizar,
  eliminar,
};
