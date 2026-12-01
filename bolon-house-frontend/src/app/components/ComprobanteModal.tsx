import { Printer, X } from 'lucide-react';
import logoCV from '../../imports/LogoCV_Claro.png';

export type FacturaData = {
  numeroComprobante: string;
  fecha: string;
  nombreCliente: string;
  identificacionCliente?: string;
  items: {
    nombre: string;
    cantidad: number;
    precioUnitario: number;
    personalizacion?: string;
    aplicaIva?: boolean; // false: este producto no paga IVA
    subtotalSinIva?: number; // importes del producto antes del descuento
    subtotalConIva?: number;
  }[];  descuento: number;
  iva: number;
  ivaPorcentaje: number;
  propina: number;
  total: number;
  metodoPago: 'efectivo' | 'transferencia' | 'tarjeta';
  referenciaPago?: string; // ID de la transacción de PayPal (solo tarjeta)
  montoRecibido?: number;
  vuelto?: number;
  mesa?: string;
  negocio: { nombre: string; ruc: string; direccion: string; telefono: string };
};

const money = (n: number) => `$${n.toFixed(2)}`;
const etiquetaMetodo = (m: FacturaData['metodoPago']) =>
  m === 'efectivo' ? 'Efectivo' : m === 'tarjeta' ? 'Tarjeta' : 'Transferencia';
const fechaTexto = (iso: string) =>
  new Date(iso).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' });

// Texto "Sin IVA $x · Con IVA $y" de un producto (vacío en comprobantes antiguos que no lo guardaron)
const detalleIva = (i: FacturaData['items'][number]) =>
  i.subtotalSinIva === undefined || i.subtotalConIva === undefined
    ? ''
    : `Sin IVA ${money(i.subtotalSinIva)} · Con IVA ${money(i.subtotalConIva)}${i.aplicaIva === false ? ' (exento)' : ''}`;

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

// HTML del comprobante para imprimir o guardar como PDF desde el diálogo del navegador
function htmlImpresion(f: FacturaData, logoUrl: string): string {
  const fila = (a: string, b: string, fuerte = false) =>
    `<tr${fuerte ? ' class="t"' : ''}><td>${esc(a)}</td><td class="r">${esc(b)}</td></tr>`;
  const items = f.items
    .map(
      i => `<tr><td>${i.cantidad}× ${esc(i.nombre)}${i.personalizacion ? `<br><small>${esc(i.personalizacion)}</small>` : ''}${detalleIva(i) ? `<br><small>${esc(detalleIva(i))}</small>` : ''}</td>
      <td class="r">${money(i.precioUnitario * i.cantidad)}</td></tr>`
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(f.numeroComprobante)}</title>
<style>
  @page{size:80mm 297mm;margin:0}
  *{box-sizing:border-box} html,body{margin:0}
  body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#111;width:80mm;padding:4mm}
  h1{font-size:15px;margin:0 0 2px;text-align:center} p{margin:2px 0} .c{text-align:center}
  table{width:100%;border-collapse:collapse;margin:6px 0} td{padding:2px 0;vertical-align:top} .r{text-align:right;white-space:nowrap}
  .t td{font-weight:bold;font-size:14px;border-top:1px solid #111;padding-top:4px} small{color:#555}
  .logo{display:block;margin:0 auto 4px;max-width:36mm;max-height:22mm;width:auto;height:auto}
  hr{border:0;border-top:1px dashed #888;margin:6px 0} .aviso{font-size:10px;color:#555;text-align:center;margin-top:8px}
</style></head><body>
<img class="logo" src="${esc(logoUrl)}" alt="">
<h1>${esc(f.negocio.nombre)}</h1>
${f.negocio.ruc ? `<p class="c">RUC: ${esc(f.negocio.ruc)}</p>` : ''}
${f.negocio.direccion ? `<p class="c">${esc(f.negocio.direccion)}</p>` : ''}
${f.negocio.telefono ? `<p class="c">Tel: ${esc(f.negocio.telefono)}</p>` : ''}
<hr>
<p><b>Comprobante ${esc(f.numeroComprobante)}</b></p>
<p>Fecha: ${esc(fechaTexto(f.fecha))}</p>
<p>Cliente: ${esc(f.nombreCliente)}</p>
${f.identificacionCliente ? `<p>Cédula/RUC: ${esc(f.identificacionCliente)}</p>` : ''}
${f.mesa ? `<p>Mesa: ${esc(f.mesa)}</p>` : ''}
<hr>
<table>${items}</table>
<hr>
<table>
${fila('Subtotal (sin IVA)', money(f.subtotal))}
${f.descuento > 0 ? fila('Descuento', `−${money(f.descuento)}`) : ''}
${fila(`IVA (${f.ivaPorcentaje}%)`, money(f.iva))}
${f.propina > 0 ? fila('Propina', money(f.propina)) : ''}
${fila('TOTAL', money(f.total), true)}
</table>
<p>Pago: ${etiquetaMetodo(f.metodoPago)}</p>
${f.referenciaPago ? `<p>Referencia: ${esc(f.referenciaPago)}</p>` : ''}
${f.montoRecibido !== undefined ? `<p>Recibido: ${money(f.montoRecibido)}</p>` : ''}
${f.vuelto !== undefined ? `<p>Vuelto: ${money(f.vuelto)}</p>` : ''}
<p class="aviso">Comprobante interno sin validez tributaria.<br>No reemplaza la factura electrónica del SRI.</p>
</body></html>`;
}

// Abre el diálogo de impresión con el comprobante en formato de ticket (80 mm)
export function imprimirComprobante(f: FacturaData) {
  imprimir(f);
}

function imprimir(f: FacturaData) {
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    return;
  }
  // El logo necesita una dirección completa para cargarse dentro del iframe
  const logoUrl = new URL(logoCV, window.location.href).href;
  doc.open();
  doc.write(htmlImpresion(f, logoUrl));
  doc.close();

  // Se espera a que cargue el logo para medir bien el alto de la hoja
  const img = doc.querySelector('img');
  const logoListo = new Promise<void>(resolve => {
    if (!img || img.complete) return resolve();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    setTimeout(resolve, 2000);
  });

  logoListo.then(() => {
    setTimeout(() => {
      // La hoja se ajusta al contenido: 80 mm de ancho y el alto real del comprobante
      const altoMm = Math.ceil((doc.body.scrollHeight * 25.4) / 96) + 4;
      const estilo = doc.createElement('style');
      estilo.textContent = `@page{size:80mm ${altoMm}mm;margin:0}`;
      doc.head.appendChild(estilo);
      win.focus();
      win.print();
      setTimeout(() => iframe.remove(), 1500);
    }, 100);
  });
}

export function ComprobanteModal({ factura, onClose }: { factura: FacturaData; onClose: () => void }) {
  const muted = { color: 'var(--color-text-muted)' };
  const Fila = ({ label, valor, negativo }: { label: string; valor: number; negativo?: boolean }) => (
    <div className="flex justify-between text-sm">
      <span style={muted}>{label}</span>
      <span style={{ color: 'var(--color-text)' }}>{negativo ? '−' : ''}{money(valor)}</span>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div
        className="relative z-10 rounded-2xl w-full max-w-sm shadow-2xl flex flex-col max-h-[90vh]"
        style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}
      >
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--color-border)' }}>
          <div>
            <h3 className="font-bold" style={{ color: 'var(--color-text)' }}>Comprobante {factura.numeroComprobante}</h3>
            <p className="text-xs" style={muted}>{fechaTexto(factura.fecha)}</p>
          </div>
          <button onClick={onClose} className="hover:opacity-70" style={muted}><X className="w-5 h-5" /></button>
        </div>

        <div className="px-5 py-4 overflow-y-auto space-y-3">
          <div className="flex flex-col items-center gap-1 pb-1">
            <img src={logoCV} alt="" className="max-h-16 w-auto object-contain" />
            <p className="font-bold text-sm" style={{ color: 'var(--color-text)' }}>{factura.negocio.nombre}</p>
          </div>

          <div className="text-sm space-y-0.5">
            <p style={{ color: 'var(--color-text)' }}>{factura.nombreCliente}</p>
            {factura.identificacionCliente && <p className="text-xs" style={muted}>Cédula/RUC: {factura.identificacionCliente}</p>}
            {factura.mesa && <p className="text-xs" style={muted}>Mesa {factura.mesa}</p>}
          </div>

          <div className="space-y-1.5 pb-3" style={{ borderBottom: '1px solid var(--color-border)' }}>
            {factura.items.map((it, i) => (
              <div key={i} className="flex justify-between text-sm gap-3">
                <div className="min-w-0">
                  <p style={{ color: 'var(--color-text)' }}>{it.cantidad}× {it.nombre}</p>
                  {it.personalizacion && <p className="text-xs" style={muted}>{it.personalizacion}</p>}
                  {detalleIva(it) && <p className="text-xs" style={muted}>{detalleIva(it)}</p>}
                </div>
                <span style={muted}>{money(it.precioUnitario * it.cantidad)}</span>
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <Fila label="Subtotal (sin IVA)" valor={factura.subtotal} />
            {factura.descuento > 0 && <Fila label="Descuento" valor={factura.descuento} negativo />}
            <Fila label={`IVA (${factura.ivaPorcentaje}%)`} valor={factura.iva} />
            {factura.propina > 0 && <Fila label="Propina" valor={factura.propina} />}
            <div className="flex justify-between items-center pt-2 mt-1" style={{ borderTop: '1px solid var(--color-border)' }}>
              <span className="font-semibold" style={{ color: 'var(--color-text)' }}>Total</span>
              <span className="font-bold text-xl" style={{ color: 'var(--color-accent)' }}>{money(factura.total)}</span>
            </div>
          </div>

          <div className="text-xs space-y-0.5" style={muted}>
            <p>Pago: {etiquetaMetodo(factura.metodoPago)}</p>
            {factura.referenciaPago && <p>Referencia: {factura.referenciaPago}</p>}
            {factura.montoRecibido !== undefined && <p>Recibido: {money(factura.montoRecibido)}</p>}
            {factura.vuelto !== undefined && <p>Vuelto: {money(factura.vuelto)}</p>}
          </div>

          <p className="text-[11px] text-center" style={muted}>
            Comprobante interno sin validez tributaria. No reemplaza la factura electrónica del SRI.
          </p>
        </div>

        <div className="flex gap-3 px-5 py-4" style={{ borderTop: '1px solid var(--color-border)' }}>
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl font-semibold text-sm"
            style={{ backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)' }}
          >
            Cerrar
          </button>
          <button
            onClick={() => imprimir(factura)}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl font-semibold text-sm hover:opacity-90"
            style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
          >
            <Printer className="w-4 h-4" /> Imprimir / PDF
          </button>
        </div>
      </div>
    </div>
  );
}