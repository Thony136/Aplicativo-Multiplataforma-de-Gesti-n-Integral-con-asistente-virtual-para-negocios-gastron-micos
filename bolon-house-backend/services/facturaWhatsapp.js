const { pool } = require('../config/db');
const Factura = require('../models/facturaRepo');
const { enviarWhatsApp, enviarDocumentoWhatsApp } = require('./metaWhatsappService');
const { generarComprobantePdf } = require('./comprobantePdf');

// Envia por WhatsApp el PDF del comprobante (el mismo que se imprime en el administrador) de un cobro cuando alguno de sus pedidos
// llego por WhatsApp. Se llama DESPUES de confirmar el cobro: si el envio falla, el cobro
// y el comprobante quedan guardados igual y solo se informa el error.

const dinero = (n) => `$${Number(n).toFixed(2)}`;
const METODO = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' };

function textoFactura(f) {
  const n = f.negocio || {};
  const fecha = new Date(f.fecha).toLocaleString('es-EC', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const items = f.items
    .map((i) => {
      const variantes = (i.personalizacion || '')
        .split(', ')
        .filter((x) => x && !x.startsWith('Presentación'))
        .join(', ');
      return `• ${i.cantidad}× ${i.nombre}${variantes ? ` (${variantes})` : ''} — ${dinero(i.precioUnitario * i.cantidad)}`;
    })
    .join('\n');

  const lineas = [
    `*${n.nombre || 'Cavalero & Co.'}*`,
    n.ruc ? `RUC: ${n.ruc}` : null,
    n.direccion || null,
    n.telefono ? `Tel: ${n.telefono}` : null,
    '',
    `*Comprobante ${f.numeroComprobante}*`,
    `Fecha: ${fecha}`,
    `Cliente: ${f.nombreCliente}`,
    f.identificacionCliente ? `Cédula/RUC: ${f.identificacionCliente}` : 'Consumidor final',
    '',
    items,
    '',
    `Subtotal: ${dinero(f.subtotal)}`,
    f.descuento > 0 ? `Descuento: -${dinero(f.descuento)}` : null,
    `IVA (${f.ivaPorcentaje}%): ${dinero(f.iva)}`,
    f.propina > 0 ? `Propina: ${dinero(f.propina)}` : null,
    `*Total: ${dinero(f.total)}*`,
    '',
    `Pago: ${METODO[f.metodoPago] || f.metodoPago}`,
    f.montoRecibido !== undefined ? `Recibido: ${dinero(f.montoRecibido)}` : null,
    f.vuelto !== undefined && f.vuelto > 0 ? `Vuelto: ${dinero(f.vuelto)}` : null,
    '',
    '_Comprobante interno, no es una factura electrónica del SRI._',
    '¡Gracias por tu compra! 🙌',
  ];
  return lineas.filter((l) => l !== null).join('\n');
}

// Devuelve null si el cobro no tiene pedidos de WhatsApp o no tiene comprobante;
// si no, { enviado: boolean, telefono, error? }.
async function enviarFacturaDeCobro(idPago, db = pool) {
  const { rows } = await db.query(
    `SELECT id_conversacion, telefono_cliente FROM TB_T_pedido
      WHERE id_pago = $1 AND origen = 'whatsapp' AND telefono_cliente IS NOT NULL
      ORDER BY id_pedido LIMIT 1`,
    [idPago]
  );
  if (!rows[0]) return null;
  const { id_conversacion: idConversacion, telefono_cliente: telefono } = rows[0];

  const idFactura = await Factura.idPorPago(idPago, db);
  if (!idFactura) return null;
  const factura = await Factura.respuesta(idFactura, db);
  // Texto que acompaña al PDF (el numero y el total ya van dentro del comprobante)
  const leyenda = '¡Gracias por tu compra! Te enviamos tu comprobante.';
  let texto = `[PDF] Comprobante ${factura.numeroComprobante}.pdf
${leyenda}`;

  let idMensajeMeta = null;
  let error;
  let formato = 'pdf';
  try {
    try {
      const pdf = await generarComprobantePdf(factura);
      idMensajeMeta = await enviarDocumentoWhatsApp(telefono, pdf, `Comprobante ${factura.numeroComprobante}.pdf`, leyenda);
    } catch (e) {
      // 131047 (fuera de las 24 h) tambien impide el texto: no se reintenta
      if (e.response?.data?.error?.code === 131047) throw e;
      // Si el PDF no se pudo generar o subir, se envia el comprobante como texto
      console.error('No se pudo enviar el PDF del comprobante, se envía como texto:', e.response?.data?.error?.message || e.message);
      formato = 'texto';
      texto = textoFactura(factura);
      idMensajeMeta = await enviarWhatsApp(telefono, texto);
    }
  } catch (e) {
    const meta = e.response?.data?.error;
    // 131047: pasaron mas de 24 h desde el ultimo mensaje del cliente (Meta no deja escribirle)
    error = meta?.code === 131047
      ? 'Pasaron más de 24 horas desde el último mensaje del cliente; WhatsApp no permite escribirle.'
      : meta?.message || e.message;
    console.error('No se pudo enviar el comprobante por WhatsApp:', error);
  }

  // Queda en la conversacion como mensaje saliente (enviado o con error)
  if (idConversacion) {
    await db
      .query(
        `INSERT INTO TB_T_mensaje_whatsapp (id_conversacion, id_mensaje_meta, direccion, contenido, estado)
         VALUES ($1, $2, 'saliente', $3, $4)`,
        [idConversacion, idMensajeMeta, texto, idMensajeMeta ? 'enviado' : 'error']
      )
      .catch((e) => console.error('No se pudo registrar el envío del comprobante:', e.message));
  }

  return { enviado: Boolean(idMensajeMeta), telefono, formato, error };
}

// Al marcar como entregado un pedido de WhatsApp ya cobrado: envia su comprobante si todavia no
// se le envio al cliente (por ejemplo, una transferencia verificada que esperaba la entrega).
// Devuelve null si no corresponde enviar nada; si no, el resultado de enviarFacturaDeCobro.
async function enviarFacturaAlEntregar(idPedido, db = pool) {
  const { rows } = await db.query(
    `SELECT p.id_pago, p.id_conversacion, f.numero_comprobante
       FROM TB_T_pedido p
       JOIN TB_T_factura f ON f.id_pago = p.id_pago AND f.estado = 'emitida'
      WHERE p.id_pedido = $1 AND p.origen = 'whatsapp' AND p.estado = 'entregado'`,
    [idPedido]
  );
  const p = rows[0];
  if (!p) return null;
  // Ya enviado antes (queda registrado como mensaje saliente "[PDF] Comprobante F-...")
  const { rows: enviados } = await db.query(
    `SELECT 1 FROM TB_T_mensaje_whatsapp
      WHERE id_conversacion = $1 AND direccion = 'saliente' AND estado = 'enviado'
        AND (contenido LIKE $2 OR contenido LIKE $3)
      LIMIT 1`,
    [p.id_conversacion, `[PDF] Comprobante ${p.numero_comprobante}.pdf%`, `%Comprobante ${p.numero_comprobante}*%`]
  );
  if (enviados.length) return null;
  return enviarFacturaDeCobro(p.id_pago, db);
}

module.exports = { textoFactura, enviarFacturaDeCobro, enviarFacturaAlEntregar };
