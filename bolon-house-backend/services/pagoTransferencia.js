const fs = require('fs');
const path = require('path');
const axios = require('axios');
const DATOS = require('../data/datosTransferencia');

// Pago por transferencia de los pedidos de WhatsApp:
//  - texto con los datos de la cuenta que se le envia al cliente al confirmar el resumen;
//  - descarga del comprobante (foto o PDF) que el cliente envia por WhatsApp;
//  - ubicacion del comprobante guardado de cada pedido (uploads/transferencias/<id_pedido>.<ext>).
// Los comprobantes son datos del cliente: se guardan fuera de la carpeta publica y solo se
// entregan por una ruta con sesion (cajero o admin).

const CARPETA = path.join(__dirname, '..', 'uploads', 'transferencias');
const EXTENSIONES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const MAX_BYTES = 10 * 1024 * 1024;

const dinero = (n) => `$${Number(n).toFixed(2)}`;

function textoInstrucciones(total) {
  const filas = [
    `🏦 *Banco:* ${DATOS.banco}`,
    `💳 *Cuenta de ${DATOS.tipoCuenta.toLowerCase()}:* ${DATOS.numeroCuenta}`,
    `👤 *Titular:* ${DATOS.titular}`,
    DATOS.identificacion ? `🪪 *Cédula/RUC:* ${DATOS.identificacion}` : null,
    DATOS.correo ? `✉️ *Correo:* ${DATOS.correo}` : null,
  ].filter(Boolean);
  return (
    `¡Perfecto! Para confirmar tu pedido, realiza una transferencia por *${dinero(total)}* a esta cuenta:\n\n` +
    `${filas.join('\n')}\n\n` +
    '📸 Luego envíanos por aquí la *foto o captura del comprobante*. Apenas lo recibamos, tu pedido pasa a cocina.'
  );
}

// Recuerda los datos si el cliente escribe sin enviar el comprobante
function textoRecordatorio(total) {
  return (
    `Aún no recibimos tu comprobante 🙂 Recuerda transferir *${dinero(total)}* a ${DATOS.banco}, ` +
    `cuenta ${DATOS.numeroCuenta} (${DATOS.titular}) y enviarnos aquí la *foto o captura del comprobante*.\n\n` +
    'Si deseas cambiar algo de tu pedido, dímelo; o escribe *cancelar* si ya no lo quieres.'
  );
}

// Descarga de Meta el archivo que envio el cliente (imagen o PDF).
// Devuelve { datos: Buffer, extension } o lanza un error con un mensaje claro.
async function descargarMedia(idMedia) {
  const auth = { Authorization: `Bearer ${process.env.WA_TOKEN}` };
  const { data: info } = await axios.get(`https://graph.facebook.com/v21.0/${idMedia}`, { headers: auth });
  const extension = EXTENSIONES[String(info.mime_type || '').split(';')[0]];
  if (!extension) throw new Error('formato no admitido');
  if (info.file_size && info.file_size > MAX_BYTES) throw new Error('archivo muy grande');
  const { data } = await axios.get(info.url, { headers: auth, responseType: 'arraybuffer', maxContentLength: MAX_BYTES });
  return { datos: Buffer.from(data), extension };
}

function guardarComprobante(idPedido, { datos, extension }) {
  fs.mkdirSync(CARPETA, { recursive: true });
  fs.writeFileSync(path.join(CARPETA, `${Number(idPedido)}.${extension}`), datos);
}

// Ruta del comprobante guardado de un pedido, o null si no hay
function rutaComprobante(idPedido) {
  const id = Number(idPedido);
  if (!Number.isInteger(id) || id <= 0) return null;
  for (const ext of Object.values(EXTENSIONES)) {
    const ruta = path.join(CARPETA, `${id}.${ext}`);
    if (fs.existsSync(ruta)) return ruta;
  }
  return null;
}

module.exports = { textoInstrucciones, textoRecordatorio, descargarMedia, guardarComprobante, rutaComprobante };
