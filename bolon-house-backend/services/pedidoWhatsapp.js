const { pool } = require('../config/db');
const Pedido = require('../models/pedidoRepo');
const VARIANTES = require('../data/variantesMenu');
const { IVA_PORCENTAJE, r2, calcularRecargo, calcularTotales } = require('../utils/calculoPedido');

// Pedidos por WhatsApp: la carta para Gemini, el armado del pedido (precios, variantes,
// recargos e IVA calculados por el sistema), el resumen y los mensajes de confirmacion.

const MAX_CANTIDAD = 50;
const TIEMPO_RETIRO = process.env.WA_TIEMPO_RETIRO || '20 a 30 minutos';
const TIEMPO_DOMICILIO = process.env.WA_TIEMPO_DOMICILIO || '40 a 60 minutos';

const dinero = (n) => `$${Number(n).toFixed(2)}`;

// Direccion que se guarda en los pedidos a domicilio: la coordina el delivery por telefono
const DIRECCION_POR_COORDINAR = 'Por coordinar con el delivery';

async function productosDisponibles(db = pool) {
  const { rows } = await db.query(
    `SELECT p.id_producto, p.codigo_menu, p.nombre, p.precio, p.aplica_iva, c.nombre AS categoria
       FROM TB_M_producto p JOIN TB_M_categoria c ON c.id_categoria = p.id_categoria
      WHERE p.activo AND p.disponible AND c.activo
      ORDER BY c.nombre, p.nombre`
  );
  return rows;
}

// Carta en texto para Gemini: "b1 | Bolón Sencillo | $2.50 | Relleno: Queso/Chicharrón/Mixto; Masa: Verde/Mixta/Maduro"
async function textoMenu(db = pool) {
  const productos = await productosDisponibles(db);
  return productos
    .map((p) => {
      const variantes = (VARIANTES[p.codigo_menu] || [])
        .filter((v) => v.nombre !== 'Presentación')
        .map((v) => `${v.nombre}: ${v.opciones.join('/')}`)
        .join('; ');
      return `${p.codigo_menu} | ${p.nombre} | ${dinero(p.precio)} | ${variantes || 'sin variantes'}`;
    })
    .join('\n');
}

// items de Gemini -> lineas con precio del sistema. Variante no elegida o invalida: primera opcion.
// "Presentación" siempre "Para llevar" (suma el recargo de empaque).
// Devuelve { lineas, items (normalizados), noEncontrados }.
async function armarLineas(items, db = pool) {
  const productos = await productosDisponibles(db);
  const lineas = [];
  const normalizados = [];
  const noEncontrados = [];
  for (const it of Array.isArray(items) ? items : []) {
    const codigo = String((it && it.codigo) || '').trim();
    const p = productos.find((x) => x.codigo_menu === codigo);
    if (!p) {
      if (codigo) noEncontrados.push(codigo);
      continue;
    }
    const cantidad = Math.min(MAX_CANTIDAD, Math.max(1, parseInt(it.cantidad, 10) || 1));
    const elegidas = (it && typeof it.variantes === 'object' && it.variantes) || {};
    const variantes = {};
    const partes = [];
    for (const v of VARIANTES[codigo] || []) {
      const opcion = v.nombre === 'Presentación'
        ? 'Para llevar'
        : v.opciones.includes(elegidas[v.nombre]) ? elegidas[v.nombre] : v.opciones[0];
      if (v.nombre !== 'Presentación') variantes[v.nombre] = opcion;
      partes.push(`${v.nombre}: ${opcion}`);
    }
    const personalizacion = partes.join(', ');
    lineas.push({
      idProducto: p.id_producto,
      codigo,
      nombre: p.nombre,
      cantidad,
      personalizacion,
      precioUnitario: r2(Number(p.precio) + calcularRecargo(personalizacion)),
      incluyeIva: false,
      aplicaIva: p.aplica_iva !== false,
    });
    normalizados.push({ codigo, cantidad, variantes });
  }
  return { lineas, items: normalizados, noEncontrados };
}

async function totalesDe(lineas, db = pool) {
  const ivaPorcentaje = (await Pedido.porcentajeIva(db)) ?? IVA_PORCENTAJE;
  return calcularTotales({ lineas, ivaPorcentaje });
}

const variantesVisibles = (personalizacion) =>
  personalizacion.split(', ').filter((x) => x && !x.startsWith('Presentación')).join(', ');

const horaTexto = (fecha) => new Date(fecha).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });

// Linea de tiempo del resumen y, si se llego al maximo por la cola, el aviso al cliente
function textoTiempo(estimacion, tipoEntrega) {
  if (!estimacion) return '';
  const que = tipoEntrega === 'domicilio' ? 'Tiempo estimado de entrega' : 'Tiempo estimado para retirar';
  const linea = `⏱️ ${que}: *${estimacion.maximo ? 'hasta ' : ''}${estimacion.minutos} minutos* (aprox. ${horaTexto(estimacion.entregaEstimada)})\n`;
  if (!estimacion.maximo) return linea;
  return (
    linea +
    '\n🍳 En este momento nuestra cocina está atendiendo varios pedidos en cola, por lo que el tiempo ' +
    `de tu pedido puede ser de hasta *${estimacion.minutos} minutos*. Preparamos cada pedido al momento ` +
    'para que lo disfrutes fresco y con la calidad de siempre. ¡Gracias por tu paciencia!\n'
  );
}

function textoResumen({ nombre, lineas, totales, tipoEntrega, direccion, estimacion }) {
  const detalle = lineas
    .map((l) => {
      const v = variantesVisibles(l.personalizacion);
      return `• ${l.cantidad}× ${l.nombre}${v ? ` (${v})` : ''} — ${dinero(l.precioUnitario * l.cantidad)}`;
    })
    .join('\n');
  const entrega = tipoEntrega === 'domicilio'
    ? `A domicilio${direccion && direccion !== DIRECCION_POR_COORDINAR ? ` (${direccion})` : ''}. ` +
      'Un delivery se pondrá en contacto contigo para coordinar la entrega.'
    : 'Retiro en el local';
  const conEmpaque = lineas.some((l) => l.personalizacion.includes('Presentación: Para llevar'));
  return (
    `Este es el resumen de tu pedido${nombre ? `, ${nombre}` : ''}:\n\n${detalle}\n\n` +
    `Subtotal: ${dinero(totales.subtotal)}\nIVA (${totales.ivaPorcentaje}%): ${dinero(totales.iva)}\n*Total: ${dinero(totales.total)}*\n` +
    `Entrega: ${entrega}\n` +
    (conEmpaque ? '_Los precios incluyen el empaque para llevar._\n' : '') +
    textoTiempo(estimacion, tipoEntrega) +
    '💳 _El pago es por transferencia: al confirmar te enviamos los datos de la cuenta._\n' +
    '\n' +
    (estimacion && estimacion.maximo ? '¿Aceptas tu pedido con este tiempo de espera?' : '¿Confirmas tu pedido?') +
    ' Responde *SÍ* para confirmarlo o dime qué deseas cambiar.'
  );
}

// pagado: el cliente ya envio el comprobante de la transferencia
function textoConfirmacion({ nombre, numero, totales, tipoEntrega, estimacion, pagado }) {
  // El numero de pedido es interno del local: no se le muestra al cliente
  const saludo = pagado
    ? `¡Gracias${nombre ? `, ${nombre}` : ''}! Recibimos tu comprobante de transferencia 🧾 Tu pedido quedó confirmado ✅ y ya pasó a cocina 👨‍🍳`
    : `¡Gracias${nombre ? `, ${nombre}` : ''}! Tu pedido quedó confirmado ✅`;
  const tiempo = estimacion
    ? `${estimacion.maximo ? 'hasta ' : ''}${estimacion.minutos} minutos (aprox. ${horaTexto(estimacion.entregaEstimada)})`
    : null;
  const lineaTotal = pagado ? `*Total pagado: ${dinero(totales.total)}*` : `*Total: ${dinero(totales.total)}*`;
  if (tipoEntrega === 'domicilio') {
    return (
      `${saludo}\n\n${lineaTotal}\nTiempo estimado de entrega: ${tiempo || TIEMPO_DOMICILIO}.\n\n` +
      (pagado
        ? 'Un delivery se pondrá en contacto contigo a este número para coordinar la entrega. '
        : 'Un delivery se pondrá en contacto contigo a este número para coordinar el pago y la entrega. ') +
      'El costo del envío no está incluido en este total y se acuerda directamente con el delivery.\n\n' +
      '¡Gracias por preferir Cavalero & Co.!'
    );
  }
  return (
    `${saludo}\n\n${lineaTotal}\nEstará listo para retirar en ${tiempo || TIEMPO_RETIRO} en Cavalero & Co.` +
    (pagado ? '' : ' Puedes pagarlo al momento de retirarlo.') +
    '\n\n¡Te esperamos!'
  );
}

module.exports = {
  DIRECCION_POR_COORDINAR,
  textoMenu,
  armarLineas,
  totalesDe,
  textoResumen,
  textoConfirmacion,
};
