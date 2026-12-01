const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Ejecuta una función dentro de una transacción.
// Si se indica idUsuario, la auditoría lo registra automáticamente.
async function conTransaccion(idUsuario, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (idUsuario) {
      await client.query("SELECT set_config('app.id_usuario', $1, true)", [String(idUsuario)]);
    }
    const resultado = await fn(client);
    await client.query('COMMIT');
    return resultado;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { pool, conTransaccion };
