const { pool } = require('../config/db');
const PW = require('./pedidoWhatsapp');
const VARIANTES = require('../data/variantesMenu');

// Menu interactivo de WhatsApp (listas y botones de Meta) para armar el pedido tocando opciones:
// categoria -> producto -> variantes -> cantidad -> "agregar mas" o "terminar".
// Cada funcion devuelve una "salida": { texto, interactivo? }. "texto" es lo que se guarda en el
// historial (y lo que se envia si el mensaje interactivo falla).
//
// Limites de Meta: lista hasta 10 filas, titulo de fila 24 caracteres, descripcion 72,
// boton de lista 20; botones de respuesta hasta 3, titulo 20; cuerpo con botones 1024.

const POR_PAGINA = 9; // 9 productos + fila "Ver más"
const corto = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
const dinero = (n) => `$${Number(n).toFixed(2)}`;

// Variantes que elige el cliente (la Presentación siempre es "Para llevar")
const variantesElegibles = (codigo) => (VARIANTES[codigo] || []).filter((v) => v.nombre !== 'Presentación');

async function categorias(db = pool) {
  const { rows } = await db.query(
    `SELECT c.id_categoria, c.nombre, count(p.*)::int AS productos
       FROM TB_M_categoria c
       JOIN TB_M_producto p ON p.id_categoria = c.id_categoria AND p.activo AND p.disponible
      WHERE c.activo
      GROUP BY c.id_categoria, c.nombre
      ORDER BY c.nombre`
  );
  return rows;
}

async function productosDe(idCategoria, db = pool) {
  const { rows } = await db.query(
    `SELECT p.codigo_menu, p.nombre, p.precio, c.nombre AS categoria
       FROM TB_M_producto p JOIN TB_M_categoria c ON c.id_categoria = p.id_categoria
      WHERE p.id_categoria = $1 AND p.activo AND p.disponible AND c.activo
      ORDER BY p.precio, p.nombre`,
    [idCategoria]
  );
  return rows;
}

async function producto(codigo, db = pool) {
  const { rows } = await db.query(
    'SELECT codigo_menu, nombre, precio, id_categoria FROM TB_M_producto WHERE codigo_menu = $1 AND activo AND disponible',
    [codigo]
  );
  return rows[0] || null;
}

const lista = ({ cuerpo, boton, titulo, filas, encabezado, pie }) => ({
  type: 'list',
  ...(encabezado ? { header: { type: 'text', text: corto(encabezado, 60) } } : {}),
  body: { text: corto(cuerpo, 4096) },
  ...(pie ? { footer: { text: corto(pie, 60) } } : {}),
  action: { button: corto(boton, 20), sections: [{ title: corto(titulo, 24), rows: filas.slice(0, 10) }] },
});
const botones = (cuerpo, opciones) => ({
  type: 'button',
  body: { text: corto(cuerpo, 1024) },
  action: { buttons: opciones.slice(0, 3).map(([id, title]) => ({ type: 'reply', reply: { id, title: corto(title, 20) } })) },
});

// Texto plano equivalente (historial y respaldo si Meta rechaza el interactivo)
function textoDe(cuerpo, opciones) {
  return `${cuerpo}\n\n${opciones.map((o, i) => `${i + 1}) ${o}`).join('\n')}`;
}
// 1) Categorias
async function menuCategorias(cuerpo = '¿Qué te gustaría pedir? Elige una categoría 👇') {
  const cats = await categorias();
  const filas = cats.map((c) => ({
    id: `cat:${c.id_categoria}`,
    title: corto(c.nombre, 24),
    description: `${c.productos} opcion${c.productos !== 1 ? 'es' : ''}`,
  }));
  return {
    texto: textoDe(cuerpo, cats.map((c) => c.nombre)),
    interactivo: lista({ encabezado: 'Menú Cavalero & Co.', cuerpo, boton: 'Ver categorías', titulo: 'Categorías', filas }),
  };
}

// 2) Productos de una categoria (paginado de 9 en 9)
async function menuProductos(idCategoria, pagina = 0) {
  const prods = await productosDe(idCategoria);
  if (!prods.length) return menuCategorias('Esa categoría no tiene productos disponibles ahora. Elige otra 👇');
  const desde = pagina * POR_PAGINA;
  const visibles = prods.slice(desde, desde + POR_PAGINA);
  const filas = visibles.map((p) => ({
    id: `prod:${p.codigo_menu}`,
    title: corto(p.nombre, 24),
    description: corto(`${dinero(p.precio)}${p.nombre.length > 24 ? ` · ${p.nombre}` : ''}`, 72),
  }));
  if (prods.length > desde + POR_PAGINA) {
    filas.push({ id: `cat:${idCategoria}:${pagina + 1}`, title: 'Ver más productos ▸', description: 'Siguiente página' });
  }
  const categoria = prods[0].categoria;
  const cuerpo = `*${categoria}*\nElige un producto 👇`;
  return {
    texto: textoDe(cuerpo, visibles.map((p) => `${p.nombre} — ${dinero(p.precio)}`)),
    interactivo: lista({ cuerpo, boton: 'Ver productos', titulo: categoria, filas, pie: 'Precios sin IVA' }),
  };
}

// 3) Variante numero idx del producto (botones si hay 3 opciones o menos; lista si hay mas)
function menuVariante(prod, idx) {
  const v = variantesElegibles(prod.codigo_menu)[idx];
  const cuerpo = `*${prod.nombre}*\nElige ${v.nombre.toLowerCase()} 👇`;
  const opciones = v.opciones.map((o, i) => [`var:${prod.codigo_menu}:${idx}:${i}`, o]);
  const interactivo = opciones.length <= 3
    ? botones(cuerpo, opciones)
    : lista({ cuerpo, boton: `Elegir ${v.nombre}`.slice(0, 20), titulo: v.nombre, filas: opciones.map(([id, title]) => ({ id, title: corto(title, 24) })) });
  return { texto: textoDe(cuerpo, v.opciones), interactivo };
}

// 4) Cantidad (1 a 10)
function menuCantidad(prod, variantes) {
  const detalle = Object.values(variantes).join(', ');
  const cuerpo = `*${prod.nombre}*${detalle ? ` (${detalle})` : ''}\n¿Cuántos deseas?`;
  const filas = Array.from({ length: 10 }, (_, i) => ({
    id: `cant:${prod.codigo_menu}:${i + 1}`,
    title: `${i + 1}`,
    description: dinero(Number(prod.precio) * (i + 1)),
  }));
  return {
    texto: `${cuerpo} (responde con un número del 1 al 10)`,
    interactivo: lista({ cuerpo, boton: 'Elegir cantidad', titulo: 'Cantidad', filas, pie: 'Precios sin IVA ni empaque' }),
  };
}

// Detalle del carrito con precios del sistema
async function textoCarrito(items) {
  const { lineas } = await PW.armarLineas(items);
  if (!lineas.length) return { texto: 'Tu pedido está vacío.', lineas };
  const detalle = lineas
    .map((l) => {
      const v = l.personalizacion.split(', ').filter((x) => x && !x.startsWith('Presentación')).join(', ');
      return `• ${l.cantidad}× ${l.nombre}${v ? ` (${v})` : ''} — ${dinero(l.precioUnitario * l.cantidad)}`;
    })
    .join('\n');
  const subtotal = lineas.reduce((s, l) => s + l.precioUnitario * l.cantidad, 0);
  return { texto: `${detalle}\n\nSubtotal: ${dinero(subtotal)} (+ IVA)`, lineas };
}

// 5) Producto agregado: carrito + "agregar mas" / "terminar" / "cancelar"
async function menuSeguir(agregado, items) {
  const { texto } = await textoCarrito(items);
  const cuerpo = `✅ Agregado: ${agregado}\n\n*Tu pedido:*\n${texto}`;
  const opciones = [['menu', '➕ Agregar más'], ['fin', '🧾 Terminar pedido'], ['cancelar', '❌ Cancelar']];
  return { texto: textoDe(cuerpo, opciones.map((o) => o[1])), interactivo: botones(cuerpo, opciones) };
}

// Forma de entrega
function menuEntrega(cuerpo = '¿Cómo deseas recibir tu pedido?') {
  const opciones = [['entrega:retiro', '🏪 Retiro en local'], ['entrega:domicilio', '🛵 A domicilio']];
  return { texto: textoDe(cuerpo, opciones.map((o) => o[1])), interactivo: botones(cuerpo, opciones) };
}

// Resumen final con el total: confirmar / agregar mas / cancelar
function menuConfirmar(resumen) {
  // Con botones no hace falta "Responde SÍ...": queda solo la pregunta
  const cuerpo = resumen.replace(/ Responde \*SÍ\*.*$/s, '');
  const opciones = [['confirmar', '✅ Confirmar'], ['menu', '➕ Agregar más'], ['cancelar', '❌ Cancelar']];
  if (cuerpo.length > 1024) return { texto: resumen }; // muy largo para botones: va como texto
  return { texto: textoDe(cuerpo, opciones.map((o) => o[1])), interactivo: botones(cuerpo, opciones) };
}

// Agrega (o suma) un producto al carrito: mismo codigo y mismas variantes = misma linea
function agregarAlCarrito(items, nuevo) {
  const clave = (i) => `${i.codigo}|${JSON.stringify(i.variantes || {})}`;
  const lista2 = (items || []).map((i) => ({ ...i }));
  const existente = lista2.find((i) => clave(i) === clave(nuevo));
  if (existente) existente.cantidad = Math.min(50, Number(existente.cantidad) + nuevo.cantidad);
  else lista2.push(nuevo);
  return lista2;
}

module.exports = {
  variantesElegibles,
  producto,
  menuCategorias,
  menuProductos,
  menuVariante,
  menuCantidad,
  menuSeguir,
  menuEntrega,
  menuConfirmar,
  agregarAlCarrito,
};
