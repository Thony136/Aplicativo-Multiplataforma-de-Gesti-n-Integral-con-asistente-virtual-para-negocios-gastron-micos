import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Order } from '../context/AppContext';

// ---------- Tipos ----------

export type OpcionesReporte = {
  negocio: string;                 // nombre que sale en el encabezado
  generadoPor: string;             // usuario que genera el reporte
  periodo: string;                 // texto del periodo, ej. "Del 01/11/2026 al 12/11/2026"
  filtros: string[];               // filtros aplicados, ej. ["Pago: Efectivo"]
  canceladas?: { cantidad: number; monto: number }; // cancelados del periodo (no suman a las ventas)
  incluirDetalle: boolean;         // agrega la tabla de transacciones al final
};

// ---------- Utilidades de formato ----------

const NARANJA: [number, number, number] = [249, 115, 22];
const OSCURO: [number, number, number] = [31, 41, 55];
const GRIS: [number, number, number] = [107, 114, 128];
const CLARO: [number, number, number] = [243, 244, 246];

const redondear = (n: number) => Math.round(n * 100) / 100;
export const dinero = (n: number) => `$${redondear(n).toFixed(2)}`;
const dos = (n: number) => String(n).padStart(2, '0');
export const fechaCorta = (d: Date) => `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()}`;
const hora = (d: Date) => `${dos(d.getHours())}:${dos(d.getMinutes())}`;
const pct = (parte: number, total: number) => (total > 0 ? `${((parte / total) * 100).toFixed(1)} %` : '0.0 %');

const METODOS: Record<Order['paymentMethod'], string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  card: 'Tarjeta',
};

const ROLES: Record<string, string> = {
  admin: 'Administrador',
  cajero: 'Cajero',
  mesero: 'Mesero',
  cocina: 'Cocina',
};

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// ---------- Cálculos (también los usa la vista previa de la pantalla) ----------

export function resumirVentas(ventas: Order[]) {
  const total = redondear(ventas.reduce((s, o) => s + o.total, 0));
  const cantidad = ventas.length;
  return {
    total,
    cantidad,
    promedio: cantidad > 0 ? redondear(total / cantidad) : 0,
    mayor: ventas.reduce((m, o) => Math.max(m, o.total), 0),
  };
}

type Fila = { clave: string; etiqueta: string; pedidos: number; total: number };

function agrupar(ventas: Order[], claveDe: (o: Order) => { clave: string; etiqueta: string }): Fila[] {
  const mapa = new Map<string, Fila>();
  ventas.forEach(o => {
    const { clave, etiqueta } = claveDe(o);
    const f = mapa.get(clave) ?? { clave, etiqueta, pedidos: 0, total: 0 };
    f.pedidos += 1;
    f.total += o.total;
    mapa.set(clave, f);
  });
  return Array.from(mapa.values()).map(f => ({ ...f, total: redondear(f.total) }));
}

// ---------- Generación del PDF ----------

export function generarReporteVentasPdf(todas: Order[], opc: OpcionesReporte): jsPDF {
  // Los pedidos cancelados nunca suman a las ventas
  const ventas = todas.filter(o => !o.cancelled);
  const resumen = resumirVentas(ventas);

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const ancho = doc.internal.pageSize.getWidth();
  const alto = doc.internal.pageSize.getHeight();
  const margen = 14;
  const util = ancho - margen * 2;
  const ahora = new Date();

  const finalY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;
  let y = 0;

  // Salta de página si no cabe lo que viene
  const asegurar = (necesario: number) => {
    if (y + necesario > alto - 18) {
      doc.addPage();
      y = 18;
    }
  };

  const titulo = (texto: string, espacioMinimo = 32) => {
    asegurar(espacioMinimo); // evita un titulo solo al final de la pagina
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...OSCURO);
    doc.text(texto, margen, y);
    doc.setDrawColor(...NARANJA);
    doc.setLineWidth(0.6);
    doc.line(margen, y + 1.8, margen + 12, y + 1.8);
    y += 7;
  };

  const nota = (texto: string) => {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(...GRIS);
    const lineas = doc.splitTextToSize(texto, util) as string[];
    doc.text(lineas, margen, y);
    y += lineas.length * 3.6 + 1;
  };

  const tabla = (cabecera: string[], filas: (string | number)[][], opciones: { numericas?: number[]; pie?: (string | number)[] } = {}) => {
    const numericas = opciones.numericas ?? [];
    const estiloColumnas: Record<number, { halign: 'right' }> = {};
    numericas.forEach(i => { estiloColumnas[i] = { halign: 'right' }; });
    autoTable(doc, {
      startY: y,
      head: [cabecera],
      body: filas.map(f => f.map(String)),
      foot: opciones.pie ? [opciones.pie.map(String)] : undefined,
      margin: { left: margen, right: margen, bottom: 18 },
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2, textColor: OSCURO, lineColor: [229, 231, 235], lineWidth: 0.2 },
      headStyles: { fillColor: OSCURO, textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: CLARO, textColor: OSCURO, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [250, 250, 251] },
      columnStyles: estiloColumnas,
      showFoot: 'lastPage',
      // alinea a la derecha tambien el encabezado y el pie de las columnas numericas
      didParseCell: data => {
        if (data.section !== 'body' && numericas.includes(data.column.index)) data.cell.styles.halign = 'right';
      },
    });
    y = finalY() + 8;
  };

  // ----- Encabezado -----
  doc.setFillColor(...OSCURO);
  doc.rect(0, 0, ancho, 30, 'F');
  doc.setFillColor(...NARANJA);
  doc.rect(0, 30, ancho, 1.6, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(opc.negocio, margen, 13);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'normal');
  doc.text('Reporte de ventas', margen, 21);
  doc.setFontSize(9);
  doc.text(opc.periodo, margen, 27);
  doc.setFontSize(8.5);
  doc.text(`Generado el ${fechaCorta(ahora)} a las ${hora(ahora)}`, ancho - margen, 13, { align: 'right' });
  doc.text(`Por: ${opc.generadoPor}`, ancho - margen, 18.5, { align: 'right' });

  y = 40;
  if (opc.filtros.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...GRIS);
    doc.text(`Filtros: ${opc.filtros.join('  |  ')}`, margen, y);
    y += 7;
  }

  // ----- Sin ventas -----
  if (ventas.length === 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...OSCURO);
    doc.text('No hay ventas para los criterios seleccionados.', margen, y + 6);
    pieDePagina(doc, opc.negocio, margen, ancho, alto);
    return doc;
  }

  // ----- 1. Resumen -----
  titulo('1. Resumen del periodo');
  const cajas: [string, string][] = [
    ['Total vendido', dinero(resumen.total)],
    ['Pedidos', String(resumen.cantidad)],
    ['Ticket promedio', dinero(resumen.promedio)],
    ['Pedido mayor', dinero(resumen.mayor)],
  ];
  const anchoCaja = (util - 3 * 4) / 4;
  cajas.forEach(([etiqueta, valor], i) => {
    const x = margen + i * (anchoCaja + 4);
    doc.setFillColor(...CLARO);
    doc.roundedRect(x, y, anchoCaja, 17, 1.5, 1.5, 'F');
    doc.setFillColor(...NARANJA);
    doc.rect(x, y, 1.2, 17, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...GRIS);
    doc.text(etiqueta, x + 4, y + 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...OSCURO);
    doc.text(valor, x + 4, y + 13.5);
  });
  y += 23;

  const iva = redondear(ventas.reduce((s, o) => s + (o.iva ?? 0), 0));
  const descuentos = redondear(ventas.reduce((s, o) => s + (o.discountAmount ?? 0), 0));
  const propinas = redondear(ventas.reduce((s, o) => s + (o.tip ?? 0), 0));
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...OSCURO);
  doc.text(`IVA: ${dinero(iva)}     Descuentos otorgados: ${dinero(descuentos)}     Propinas: ${dinero(propinas)}`, margen, y);
  y += 5;
  if (opc.canceladas && opc.canceladas.cantidad > 0) {
    doc.setTextColor(...GRIS);
    doc.text(`Pedidos cancelados en el periodo: ${opc.canceladas.cantidad} (${dinero(opc.canceladas.monto)}). No se incluyen en las ventas.`, margen, y);
    y += 5;
  }
  nota('El IVA, los descuentos y las propinas suman solo los pedidos que guardan ese desglose. Los totales ya incluyen IVA y propina.');
  y += 3;

  // ----- 2. Método de pago -----
  titulo('2. Ventas por método de pago');
  const porMetodo = agrupar(ventas, o => ({ clave: o.paymentMethod, etiqueta: METODOS[o.paymentMethod] ?? o.paymentMethod }))
    .sort((a, b) => b.total - a.total);
  tabla(
    ['Método', 'Pedidos', 'Total', '% del total'],
    porMetodo.map(f => [f.etiqueta, f.pedidos, dinero(f.total), pct(f.total, resumen.total)]),
    { numericas: [1, 2, 3], pie: ['Total', resumen.cantidad, dinero(resumen.total), '100 %'] }
  );

  // ----- 3. Evolución en el tiempo -----
  const claveDia = (o: Order) => {
    const d = new Date(o.createdAt);
    return { clave: `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`, etiqueta: fechaCorta(d) };
  };
  const claveMes = (o: Order) => {
    const d = new Date(o.createdAt);
    return { clave: `${d.getFullYear()}-${dos(d.getMonth() + 1)}`, etiqueta: `${MESES_CORTOS[d.getMonth()]} ${d.getFullYear()}` };
  };
  const dias = agrupar(ventas, claveDia).sort((a, b) => a.clave.localeCompare(b.clave));
  const porMes = dias.length > 31;
  const serie = porMes ? agrupar(ventas, claveMes).sort((a, b) => a.clave.localeCompare(b.clave)) : dias;

  titulo(porMes ? '3. Ventas por mes' : '3. Ventas por día', serie.length > 1 ? 66 : 32);
  if (serie.length > 1) {
    graficoBarras(doc, serie, porMes, margen, y, util, 42);
    y += 50;
  }
  const mejor = serie.reduce((m, f) => (f.total > m.total ? f : m), serie[0]);
  const peor = serie.reduce((m, f) => (f.total < m.total ? f : m), serie[0]);
  tabla(
    [porMes ? 'Mes' : 'Fecha', 'Pedidos', 'Total', 'Promedio por pedido'],
    serie.map(f => [f.etiqueta, f.pedidos, dinero(f.total), dinero(f.total / f.pedidos)]),
    { numericas: [1, 2, 3] }
  );
  if (serie.length > 1) {
    nota(`Mayor venta: ${mejor.etiqueta} (${dinero(mejor.total)}). Menor venta: ${peor.etiqueta} (${dinero(peor.total)}).`);
    y += 2;
  }

  // ----- 4. Productos más vendidos -----
  titulo('4. Productos más vendidos');
  const productos = new Map<string, { unidades: number; importe: number }>();
  ventas.forEach(o => o.items.forEach(it => {
    const p = productos.get(it.name) ?? { unidades: 0, importe: 0 };
    p.unidades += it.quantity;
    p.importe += it.price * it.quantity;
    productos.set(it.name, p);
  }));
  const rankingProductos = Array.from(productos.entries())
    .map(([nombre, p]) => ({ nombre, unidades: p.unidades, importe: redondear(p.importe) }))
    .sort((a, b) => b.unidades - a.unidades || b.importe - a.importe);
  const totalImporte = rankingProductos.reduce((s, p) => s + p.importe, 0);
  const top = rankingProductos.slice(0, 10);
  tabla(
    ['#', 'Producto', 'Unidades', 'Importe', '% del importe'],
    top.map((p, i) => [i + 1, p.nombre, p.unidades, dinero(p.importe), pct(p.importe, totalImporte)]),
    { numericas: [2, 3, 4] }
  );
  nota(`Importe = precio de venta × unidades, antes de descuentos, IVA y propina. Se muestran los ${top.length} primeros de ${rankingProductos.length} productos vendidos.`);
  if (rankingProductos.length > 3) {
    const menos = rankingProductos.slice(-3).reverse();
    nota(`Menos vendidos: ${menos.map(p => `${p.nombre} (${p.unidades})`).join(', ')}.`);
  }
  y += 3;

  // ----- 5. Vendedores -----
  titulo('5. Ventas por responsable');
  const porVendedor = agrupar(ventas, o => ({
    // Los pedidos de WhatsApp no tienen colaborador: los toma el asistente
    clave: o.createdBy?.id ?? (o.origin === 'whatsapp' ? 'whatsapp' : 'sin'),
    etiqueta: o.createdBy
      ? `${o.createdBy.name}|${ROLES[o.createdBy.role] ?? o.createdBy.role}`
      : o.origin === 'whatsapp' ? 'WhatsApp|Asistente virtual' : 'Sin registrar|-',
  })).sort((a, b) => b.total - a.total);
  tabla(
    ['Responsable', 'Rol', 'Pedidos', 'Total', '% del total'],
    porVendedor.map(f => {
      const [nombre, rol] = f.etiqueta.split('|');
      return [nombre, rol, f.pedidos, dinero(f.total), pct(f.total, resumen.total)];
    }),
    { numericas: [2, 3, 4] }
  );

  // ----- 6. Horas -----
  titulo('6. Horas con más ventas');
  const porHora = agrupar(ventas, o => {
    const h = new Date(o.createdAt).getHours();
    return { clave: dos(h), etiqueta: `${dos(h)}:00 a ${dos(h)}:59` };
  }).sort((a, b) => b.total - a.total).slice(0, 5);
  tabla(
    ['Franja horaria', 'Pedidos', 'Total', '% del total'],
    porHora.map(f => [f.etiqueta, f.pedidos, dinero(f.total), pct(f.total, resumen.total)]),
    { numericas: [1, 2, 3] }
  );

  // ----- 7. Detalle -----
  if (opc.incluirDetalle) {
    titulo('7. Detalle de transacciones');
    const ordenadas = [...ventas].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    tabla(
      ['#', 'Fecha', 'Cliente', 'Mesa', 'Pago', 'Productos', 'Total'],
      ordenadas.map(o => [
        o.orderNumber,
        `${fechaCorta(new Date(o.createdAt))} ${hora(new Date(o.createdAt))}`,
        o.customerName,
        o.tableNumber ?? '-',
        METODOS[o.paymentMethod] ?? o.paymentMethod,
        o.items.map(it => `${it.quantity}x ${it.name}`).join(', '),
        dinero(o.total),
      ]),
      { numericas: [6], pie: ['', '', '', '', '', `${resumen.cantidad} pedidos`, dinero(resumen.total)] }
    );
  }

  pieDePagina(doc, opc.negocio, margen, ancho, alto);
  return doc;
}

// ---------- Gráfico de barras dibujado con el PDF ----------

function graficoBarras(doc: jsPDF, serie: Fila[], porMes: boolean, x: number, y: number, ancho: number, alto: number) {
  const max = Math.max(...serie.map(f => f.total), 1);
  const izq = 14; // espacio para el eje vertical
  const baseY = y + alto - 6;
  const areaAlto = alto - 12;
  const areaAncho = ancho - izq;
  const paso = areaAncho / serie.length;
  const grosor = Math.min(paso * 0.65, 14);

  // Eje y líneas guía
  doc.setDrawColor(229, 231, 235);
  doc.setLineWidth(0.2);
  [0, 0.5, 1].forEach(p => {
    const yy = baseY - areaAlto * p;
    doc.line(x + izq, yy, x + ancho, yy);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(...GRIS);
    doc.text(dinero(max * p), x + izq - 1.5, yy + 1, { align: 'right' });
  });

  serie.forEach((f, i) => {
    const alturaBarra = (f.total / max) * areaAlto;
    const bx = x + izq + paso * i + (paso - grosor) / 2;
    doc.setFillColor(...NARANJA);
    doc.rect(bx, baseY - alturaBarra, grosor, alturaBarra, 'F');
    // etiqueta del eje x: día o mes
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(...GRIS);
    const etiqueta = porMes ? f.etiqueta.split(' ')[0] : f.etiqueta.slice(0, 2);
    if (serie.length <= 16 || i % 2 === 0) {
      doc.text(etiqueta, bx + grosor / 2, baseY + 3.5, { align: 'center' });
    }
    if (serie.length <= 12) {
      doc.setTextColor(...OSCURO);
      doc.text(dinero(f.total), bx + grosor / 2, baseY - alturaBarra - 1, { align: 'center' });
    }
  });
}

// ---------- Pie de página con numeración ----------

function pieDePagina(doc: jsPDF, negocio: string, margen: number, ancho: number, alto: number) {
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setDrawColor(229, 231, 235);
    doc.setLineWidth(0.2);
    doc.line(margen, alto - 12, ancho - margen, alto - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...GRIS);
    doc.text(`${negocio} - Reporte de ventas (documento interno)`, margen, alto - 7);
    doc.text(`Página ${i} de ${paginas}`, ancho - margen, alto - 7, { align: 'right' });
  }
}