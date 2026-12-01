const path = require('path');
const PDFDocument = require('pdfkit');

// PDF del comprobante con el mismo contenido y formato que el que se imprime desde el
// administrador (ComprobanteModal): ticket de 80 mm de ancho y alto ajustado al contenido.

const MM = 72 / 25.4; // puntos por milimetro
const ANCHO = 80 * MM;
const MARGEN = 4 * MM;
const UTIL = ANCHO - MARGEN * 2;
const LOGO = path.join(__dirname, '..', 'assets', 'logo.png');

const money = (n) => `$${Number(n).toFixed(2)}`;
const etiquetaMetodo = (m) => (m === 'efectivo' ? 'Efectivo' : m === 'tarjeta' ? 'Tarjeta' : 'Transferencia');
const fechaTexto = (iso) =>
  new Date(iso).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' });
const detalleIva = (i) =>
  i.subtotalSinIva === undefined || i.subtotalConIva === undefined
    ? ''
    : `Sin IVA ${money(i.subtotalSinIva)} · Con IVA ${money(i.subtotalConIva)}${i.aplicaIva === false ? ' (exento)' : ''}`;

// Dibuja el comprobante; devuelve la altura usada (en puntos)
function dibujar(doc, f) {
  const negro = '#111111';
  const gris = '#555555';
  let y = MARGEN;

  const texto = (t, { size = 9, bold = false, color = negro, align = 'left', x = MARGEN, width = UTIL } = {}) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
    doc.text(t, x, y, { width, align });
    y = doc.y + 1;
  };
  const separador = () => {
    y += 3;
    doc.moveTo(MARGEN, y).lineTo(ANCHO - MARGEN, y).dash(2, { space: 2 }).lineWidth(0.6).strokeColor('#888888').stroke().undash();
    y += 5;
  };
  // Fila con texto a la izquierda y monto a la derecha
  const fila = (izq, der, { size = 9, bold = false } = {}) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(negro);
    const anchoDer = doc.widthOfString(der) + 2;
    const top = y;
    doc.text(der, ANCHO - MARGEN - anchoDer, top, { width: anchoDer, align: 'right' });
    doc.text(izq, MARGEN, top, { width: UTIL - anchoDer - 4 });
    y = Math.max(doc.y, top + size) + 2;
  };

  // Encabezado
  const altoLogo = 18 * MM;
  doc.image(LOGO, (ANCHO - altoLogo) / 2, y, { fit: [altoLogo, altoLogo], align: 'center' });
  y += altoLogo + 3;
  texto(f.negocio.nombre, { size: 12, bold: true, align: 'center' });
  if (f.negocio.ruc) texto(`RUC: ${f.negocio.ruc}`, { align: 'center' });
  if (f.negocio.direccion) texto(f.negocio.direccion, { align: 'center' });
  if (f.negocio.telefono) texto(`Tel: ${f.negocio.telefono}`, { align: 'center' });
  separador();

  texto(`Comprobante ${f.numeroComprobante}`, { bold: true });
  texto(`Fecha: ${fechaTexto(f.fecha)}`);
  texto(`Cliente: ${f.nombreCliente}`);
  if (f.identificacionCliente) texto(`Cédula/RUC: ${f.identificacionCliente}`);
  if (f.mesa) texto(`Mesa: ${f.mesa}`);
  separador();

  // Productos
  for (const i of f.items) {
    const top = y;
    const monto = money(i.precioUnitario * i.cantidad);
    doc.font('Helvetica').fontSize(9);
    const anchoMonto = doc.widthOfString(monto) + 2;
    doc.fillColor(negro).text(monto, ANCHO - MARGEN - anchoMonto, top, { width: anchoMonto, align: 'right' });
    const anchoIzq = UTIL - anchoMonto - 6;
    doc.text(`${i.cantidad}× ${i.nombre}`, MARGEN, top, { width: anchoIzq });
    y = doc.y;
    if (i.personalizacion) texto(i.personalizacion, { size: 7.5, color: gris, width: anchoIzq });
    if (detalleIva(i)) texto(detalleIva(i), { size: 7.5, color: gris, width: anchoIzq });
    y += 2;
  }
  separador();

  // Totales
  fila('Subtotal (sin IVA)', money(f.subtotal));
  if (f.descuento > 0) fila('Descuento', `-${money(f.descuento)}`);
  fila(`IVA (${f.ivaPorcentaje}%)`, money(f.iva));
  if (f.propina > 0) fila('Propina', money(f.propina));
  y += 2;
  doc.moveTo(MARGEN, y).lineTo(ANCHO - MARGEN, y).lineWidth(0.8).strokeColor(negro).stroke();
  y += 4;
  fila('TOTAL', money(f.total), { size: 11, bold: true });
  y += 3;

  texto(`Pago: ${etiquetaMetodo(f.metodoPago)}`);
  if (f.referenciaPago) texto(`Referencia: ${f.referenciaPago}`);
  if (f.montoRecibido !== undefined) texto(`Recibido: ${money(f.montoRecibido)}`);
  if (f.vuelto !== undefined) texto(`Vuelto: ${money(f.vuelto)}`);
  y += 6;
  texto('Comprobante interno sin validez tributaria.\nNo reemplaza la factura electrónica del SRI.', {
    size: 7.5, color: gris, align: 'center',
  });
  return y + MARGEN;
}

// Primero mide el alto con una hoja larga y luego genera la hoja con el alto justo.
function generarComprobantePdf(factura) {
  const medir = new PDFDocument({ size: [ANCHO, 3000], margin: 0 });
  const alto = Math.ceil(dibujar(medir, factura)) + 4;
  medir.end();

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: [ANCHO, alto],
      margin: 0,
      info: { Title: `Comprobante ${factura.numeroComprobante}`, Author: factura.negocio.nombre },
    });
    const partes = [];
    doc.on('data', (c) => partes.push(c));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    dibujar(doc, factura);
    doc.end();
  });
}

module.exports = { generarComprobantePdf };
