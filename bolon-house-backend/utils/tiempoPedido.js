const { pool } = require('../config/db');

// Tiempo estimado de un pedido (elaboracion + entrega), en minutos.
//
//  1) Preparacion del pedido, segun tamano y complejidad:
//     - cada producto tiene minutos por unidad segun su categoria (o un valor propio);
//     - las unidades repetidas se preparan juntas: cada unidad extra suma la mitad;
//     - la cocina trabaja los productos en paralelo: cuenta completo el producto mas largo
//       y el resto suma el 40 %.
//  2) Cola de la cocina: se atienden COCINA_SIMULTANEOS pedidos a la vez. Cada pedido en
//     cola (pendiente o en preparacion) ocupa un puesto hasta su hora estimada. El pedido
//     nuevo empieza cuando se libera el primer puesto, y nunca antes de INICIO_MIN minutos
//     (el primer pedido puede empezar en 5 minutos).
//  3) A domicilio se suman DELIVERY_MIN minutos de entrega.
//  4) El total nunca pasa de MAXIMO_MIN (45). Si llega al maximo, se avisa al cliente de
//     WhatsApp que hay varios pedidos en cola.

const INICIO_MIN = 5;
const MAXIMO_MIN = 45;
const COCINA_SIMULTANEOS = Math.max(1, parseInt(process.env.COCINA_PEDIDOS_SIMULTANEOS, 10) || 2);
const DELIVERY_MIN = Math.max(0, parseInt(process.env.TIEMPO_DELIVERY_MIN, 10) || 10);

// Minutos por unidad segun la categoria del producto
const MINUTOS_CATEGORIA = {
  Bebidas: 1,
  Extras: 2,
  Bolones: 4,
  Patacones: 4,
  Tortillas: 4,
  Tigrillos: 5,
  Especiales: 6,
  'Tortas de bolon': 8,
};
// Productos que tardan distinto que su categoria (tortas grandes)
const MINUTOS_PRODUCTO = { tb1: 6, tb2: 12, tb3: 15, tb4: 18 };
const MINUTOS_POR_DEFECTO = 4;

const MS = 60 * 1000;

// lineas: [{ idProducto, cantidad }] -> minutos de preparacion del pedido
async function minutosPreparacion(lineas, db = pool) {
  const ids = [...new Set(lineas.map((l) => Number(l.idProducto)).filter(Boolean))];
  const { rows } = ids.length
    ? await db.query(
        `SELECT p.id_producto, p.codigo_menu, c.nombre AS categoria
           FROM TB_M_producto p JOIN TB_M_categoria c ON c.id_categoria = p.id_categoria
          WHERE p.id_producto = ANY($1::int[])`,
        [ids]
      )
    : { rows: [] };
  const info = new Map(rows.map((r) => [r.id_producto, r]));

  const tiempos = lineas.map((l) => {
    const p = info.get(Number(l.idProducto)) || {};
    const porUnidad = MINUTOS_PRODUCTO[p.codigo_menu] ?? MINUTOS_CATEGORIA[p.categoria] ?? MINUTOS_POR_DEFECTO;
    const cantidad = Math.max(1, Number(l.cantidad) || 1);
    return porUnidad * (1 + 0.5 * (cantidad - 1));
  });
  if (!tiempos.length) return 1;
  const mayor = Math.max(...tiempos);
  const resto = tiempos.reduce((s, t) => s + t, 0) - mayor;
  return Math.max(1, Math.ceil(mayor + 0.4 * resto));
}

// Pedidos en cola (ocupan la cocina) con la hora en que la cocina los termina
async function colaCocina(db = pool) {
  const { rows } = await db.query(
    `SELECT tipo_pedido, entrega_estimada
       FROM TB_T_pedido
      WHERE estado IN ('pendiente', 'preparando') AND entrega_estimada IS NOT NULL
      ORDER BY fecha_creacion, id_pedido`
  );
  return rows.map((r) => ({
    finCocina: new Date(r.entrega_estimada).getTime() - (r.tipo_pedido === 'domicilio' ? DELIVERY_MIN * MS : 0),
  }));
}

// Estimacion para un pedido nuevo.
// tipoPedido: 'mesa' | 'para_llevar' | 'retiro' | 'domicilio'
// Devuelve { minutos, entregaEstimada (Date), preparacion, enCola, maximo }.
// Dentro de una transaccion, el bloqueo evita que dos pedidos simultaneos calculen con la misma cola.
async function estimar({ lineas, tipoPedido }, db = pool, ahora = new Date()) {
  await db.query("SELECT pg_advisory_xact_lock(hashtext('tb_t_pedido.tiempo_estimado'))");
  const t0 = ahora.getTime();
  const preparacion = await minutosPreparacion(lineas, db);
  const cola = await colaCocina(db);

  // Puestos de la cocina: libres desde ahora + 5 min; cada pedido en cola ocupa el que se libera primero
  const puestos = Array(COCINA_SIMULTANEOS).fill(t0 + INICIO_MIN * MS);
  for (const p of cola) {
    const i = puestos.indexOf(Math.min(...puestos));
    puestos[i] = Math.max(puestos[i], p.finCocina);
  }
  const inicio = Math.min(...puestos);
  const fin = inicio + preparacion * MS + (tipoPedido === 'domicilio' ? DELIVERY_MIN * MS : 0);

  let minutos = Math.max(1, Math.ceil((fin - t0) / MS));
  const maximo = minutos >= MAXIMO_MIN;
  if (maximo) minutos = MAXIMO_MIN;
  return {
    minutos,
    entregaEstimada: new Date(t0 + minutos * MS),
    preparacion,
    enCola: cola.length,
    maximo,
  };
}

module.exports = { INICIO_MIN, MAXIMO_MIN, minutosPreparacion, estimar };
