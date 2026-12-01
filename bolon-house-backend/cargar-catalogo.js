// Carga en PostgreSQL las 8 categorias y el menu inicial (data/menuInicial.js).
// Se puede ejecutar mas de una vez: lo que ya existe (mismo nombre o codigo) no se duplica.
// Uso: node cargar-catalogo.js
require('dotenv').config();
const { pool, conTransaccion } = require('./config/db');
const productos = require('./data/menuInicial');

const CATEGORIAS = ['Bolones', 'Tigrillos', 'Tortas de bolon', 'Tortillas', 'Especiales', 'Patacones', 'Bebidas', 'Extras'];

(async () => {
  try {
    const r = await conTransaccion(null, async (client) => {
      let categorias = 0;
      for (const nombre of CATEGORIAS) {
        const { rowCount } = await client.query(
          'INSERT INTO TB_M_categoria (nombre) VALUES ($1) ON CONFLICT (nombre) DO NOTHING',
          [nombre]
        );
        categorias += rowCount;
      }

      let nuevos = 0;
      for (const p of productos) {
        const { rowCount } = await client.query(
          `INSERT INTO TB_M_producto (id_categoria, codigo_menu, nombre, descripcion, precio)
           SELECT id_categoria, $2, $3, $4, $5 FROM TB_M_categoria WHERE nombre = $1
           ON CONFLICT (codigo_menu) DO NOTHING`,
          [p.categoria, p.codigoMenu, p.nombre, p.descripcion || null, p.precio]
        );
        nuevos += rowCount;
      }
      return { categorias, nuevos };
    });
    console.log(`Categorias nuevas: ${r.categorias}. Productos nuevos: ${r.nuevos} de ${productos.length}.`);
  } catch (e) {
    console.error('Error:', e.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
