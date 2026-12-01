import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Cierre } from '../context/CashContext';

// ---------- Tipos ----------

export type GastoReporte = { descripcion: string; monto: number; createdAt: Date };

export type OpcionesCierrePdf = {
  negocio: string;               // nombre que sale en el encabezado
  generadoPor: string;           // usuario que descarga el reporte
  gastos?: GastoReporte[];       // detalle de gastos (solo se muestra si suma el total del cierre)
  incluirDetalle?: boolean;      // lista de ventas de la jornada (por defecto, si)
};

// ---------- Utilidades ----------

const NARANJA: [number, number, number] = [249, 115, 22];
const OSCURO: [number, number, number] = [31, 41, 55];
const GRIS: [number, number, number] = [107, 114, 128];
const CLARO: [number, number, number] = [243, 244, 246];
const ROJO: [number, number, number] = [185, 28, 28];
const VERDE: [number, number, number] = [21, 128, 61];

const redondear = (n: number) => Math.round(n * 100) / 100;
const dinero = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(redondear(n)).toFixed(2)}`;
const conSigno = (n: number) => `${n > 0 ? '+' : ''}${dinero(n)}`;
const dos = (n: number) => String(n).padStart(2, '0');
const fecha = (d: Date) => `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()}`;
const hora = (d: Date) => `${dos(d.getHours())}:${dos(d.getMinutes())}`;
const fechaHora = (d: Date) => `${fecha(d)} ${hora(d)}`;

const METODOS: Record<string, string> = { cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta' };
const ROLES: Record<string, string> = { admin: 'Administrador', cajero: 'Cajero', mesero: 'Mesero', cocina: 'Cocina' };
const persona = (u: { name: string; role: string } | null) =>
  u ? `${u.name}${u.role ? ` (${ROLES[u.role] ?? u.role})` : ''}` : '—';

// ---------- Generación del PDF ----------

export function generarReporteCierreCajaPdf(cierre: Cierre, opc: OpcionesCierrePdf): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const ancho = doc.internal.pageSize.getWidth();
  const alto = doc.internal.pageSize.getHeight();
  const margen = 14;
  const util = ancho - margen * 2;
  const ahora = new Date();
  const cerrado = cierre.estado === 'cerrada';
  const nombreCajero = cierre.closedBy?.name ?? cierre.openedBy?.name ?? '';

  const finalY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;
  let y = 0;

  const asegurar = (necesario: number) => {
    if (y + necesario > alto - 18) {
      doc.addPage();
      y = 18;
    }
  };

  const titulo = (texto: string, espacioMinimo = 30) => {
    asegurar(espacioMinimo);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...OSCURO);
    doc.text(texto, margen, y);
    doc.setDrawColor(...NARANJA);
    doc.setLineWidth(0.6);
    doc.line(margen, y + 1.8, margen + 12, y + 1.8);
    y += 7;
  };

  const tabla = (
    cabecera: string[],
    filas: (string | number)[][],
    opciones: { numericas?: number[]; ancho?: number } = {}
  ) => {
    const numericas = opciones.numericas ?? [];
    const estiloColumnas: Record<number, { halign: 'right' }> = {};
    numericas.forEach(i => { estiloColumnas[i] = { halign: 'right' }; });
    autoTable(doc, {
      startY: y,
      head: [cabecera],
      body: filas.map(f => f.map(String)),
      margin: { left: margen, right: margen + (opciones.ancho ? util - opciones.ancho : 0), bottom: 18 },
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2, textColor: OSCURO, lineColor: [229, 231, 235], lineWidth: 0.2 },
      headStyles: { fillColor: OSCURO, textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [250, 250, 251] },
      columnStyles: estiloColumnas,
      didParseCell: data => {
        if (data.section === 'head' && numericas.includes(data.column.index)) data.cell.styles.halign = 'right';
      },
    });
    y = finalY() + 6;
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
  doc.text('Cierre y entrega de caja', margen, 21);
  doc.setFontSize(9);
  doc.text(
    cerrado && cierre.closedAt ? `Jornada del ${fecha(cierre.openedAt)} al ${fecha(cierre.closedAt)}` : `Jornada iniciada el ${fecha(cierre.openedAt)}`,
    margen, 27
  );
  doc.setFontSize(8.5);
  doc.text(`Generado el ${fecha(ahora)} a las ${hora(ahora)}`, ancho - margen, 13, { align: 'right' });
  doc.text(`Por: ${opc.generadoPor}`, ancho - margen, 18.5, { align: 'right' });

  y = 40;

  // ----- 1. Datos de la jornada -----
  titulo('1. Datos de la jornada');
  tabla(
    ['', 'Responsable', 'Fecha y hora'],
    [
      ['Apertura de caja', persona(cierre.openedBy), fechaHora(cierre.openedAt)],
      ['Cierre de caja', cerrado ? persona(cierre.closedBy) : 'Caja aún abierta', cerrado && cierre.closedAt ? fechaHora(cierre.closedAt) : '—'],
    ]
  );

  // ----- 2. Cuadre de efectivo -----
  titulo('2. Cuadre del efectivo');
  const dif = redondear(cierre.diferencia);
  const estadoDif = dif === 0 ? 'Caja cuadrada' : dif > 0 ? 'Sobrante' : 'Faltante';
  tabla(
    ['Concepto', 'Valor'],
    [
      ['Monto inicial de caja', dinero(cierre.montoInicial)],
      ['(+) Ventas en efectivo', dinero(cierre.ventasEfectivo)],
      ...(cierre.propinas.efectivo > 0 ? [['      incluye propinas en efectivo', dinero(cierre.propinas.efectivo)]] : []),
      ['(-) Gastos de la jornada', dinero(cierre.totalGastos)],
      ['(=) Efectivo esperado en caja', dinero(cierre.efectivoEsperado)],
      ['Efectivo contado (entregado)', dinero(cierre.efectivoContado)],
      [`Diferencia (${estadoDif})`, conSigno(dif)],
    ],
    { numericas: [1] }
  );
  // resalta la ultima fila segun la diferencia
  {
    const color = dif === 0 ? VERDE : ROJO;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...color);
    doc.text(
      dif === 0 ? 'La caja cuadra: el efectivo contado coincide con el esperado.'
        : dif > 0 ? `Hay un sobrante de ${dinero(dif)} respecto al efectivo esperado.`
        : `Hay un faltante de ${dinero(Math.abs(dif))} respecto al efectivo esperado.`,
      margen, y - 1
    );
    y += 5;
  }

  // ----- 3. Ventas por método de pago -----
  titulo('3. Ventas por método de pago');
  const cuenta = (m: string) => cierre.ventas.filter(v => v.paymentMethod === m).length;
  const totalVentas = redondear(cierre.ventasEfectivo + cierre.ventasTransferencia + cierre.ventasTarjeta);
  tabla(
    ['Método', 'Pedidos', 'Total'],
    [
      ['Efectivo', cuenta('cash'), dinero(cierre.ventasEfectivo)],
      ['Transferencia', cuenta('transfer'), dinero(cierre.ventasTransferencia)],
      ['Tarjeta', cuenta('card'), dinero(cierre.ventasTarjeta)],
      ['Total de la jornada', cierre.ventas.length, dinero(totalVentas)],
    ],
    { numericas: [1, 2] }
  );
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(...GRIS);
  doc.text('Las transferencias y tarjetas no afectan el efectivo físico de la caja.', margen, y - 2.5);
  y += 3;

  // ----- Propinas (ya incluidas en las ventas de cada método; son del personal) -----
  titulo('Propinas de la jornada');
  const conPropina = (m: string) => cierre.ventas.filter(v => v.paymentMethod === m && v.tip > 0).length;
  tabla(
    ['Método', 'Pedidos con propina', 'Propinas'],
    [
      ['Efectivo', conPropina('cash'), dinero(cierre.propinas.efectivo)],
      ['Transferencia', conPropina('transfer'), dinero(cierre.propinas.transferencia)],
      ['Tarjeta', conPropina('card'), dinero(cierre.propinas.tarjeta)],
      ['Total de propinas', cierre.ventas.filter(v => v.tip > 0).length, dinero(cierre.propinas.total)],
    ],
    { numericas: [1, 2] }
  );
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(...GRIS);
  doc.text('Las propinas ya están incluidas en las ventas de cada método de pago y corresponden al personal.', margen, y - 2.5);
  y += 3;

  // A quién pertenece cada propina: al colaborador que tomó el pedido
  if (cierre.propinas.porPersona.length > 0) {
    titulo('Propinas por persona');
    tabla(
      ['Persona', 'Pedidos', 'Efectivo', 'Transferencia', 'Tarjeta', 'Total'],
      [
        ...cierre.propinas.porPersona.map(p => [
          persona({ name: p.nombre, role: p.rol }),
          p.pedidos,
          dinero(p.efectivo),
          dinero(p.transferencia),
          dinero(p.tarjeta),
          dinero(p.total),
        ]),
        ['Total', cierre.propinas.porPersona.reduce((s, p) => s + p.pedidos, 0), dinero(cierre.propinas.efectivo),
          dinero(cierre.propinas.transferencia), dinero(cierre.propinas.tarjeta), dinero(cierre.propinas.total)],
      ],
      { numericas: [1, 2, 3, 4, 5] }
    );
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(...GRIS);
    doc.text('Cada propina corresponde al colaborador que tomó el pedido (mesero o cajero).', margen, y - 2.5);
    y += 3;
  }

  // ----- 4. Gastos (solo si el detalle cuadra con el total del cierre) -----
  const gastos = opc.gastos ?? [];
  const sumaGastos = redondear(gastos.reduce((s, g) => s + g.monto, 0));
  if (gastos.length > 0 && Math.abs(sumaGastos - redondear(cierre.totalGastos)) < 0.01) {
    titulo('4. Gastos de la jornada');
    tabla(
      ['Hora', 'Descripción', 'Monto'],
      [...gastos.map(g => [hora(new Date(g.createdAt)), g.descripcion, dinero(g.monto)]), ['', 'Total gastos', dinero(sumaGastos)]],
      { numericas: [2] }
    );
  }

  // ----- 5. Detalle de ventas -----
  if ((opc.incluirDetalle ?? true) && cierre.ventas.length > 0) {
    titulo('Detalle de ventas de la jornada', 40);
    const filas = [...cierre.ventas]
      .sort((a, b) => a.orderNumber - b.orderNumber)
      .map(v => [
        `#${v.orderNumber}`,
        hora(v.createdAt),
        v.table ? `Mesa ${v.table}` : '—',
        `${v.sellerName}${v.sellerRole ? ` (${ROLES[v.sellerRole] ?? v.sellerRole})` : ''}`,
        METODOS[v.paymentMethod] ?? v.paymentMethod,
        dinero(v.total),
      ]);
    tabla(['Venta', 'Hora', 'Mesa', 'Vendió', 'Pago', 'Total'], filas, { numericas: [5] });
  }

  // ----- Entrega de caja y firmas -----
  titulo('Entrega de caja', 80);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...OSCURO);
  const parrafo = doc.splitTextToSize(
    `Yo, ${nombreCajero || '________________________'}, en calidad de cajero, entrego al administrador el efectivo de ${dinero(cierre.efectivoContado)} ` +
    `correspondiente a la jornada que inició el ${fechaHora(cierre.openedAt)}${cerrado && cierre.closedAt ? ` y cerró el ${fechaHora(cierre.closedAt)}` : ''}. ` +
    `Resultado del cuadre: ${estadoDif.toLowerCase()}${dif !== 0 ? ` de ${dinero(Math.abs(dif))}` : ''}.`,
    util
  ) as string[];
  doc.text(parrafo, margen, y);
  y += parrafo.length * 4.6 + 4;

  // Observaciones
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Observaciones', margen, y);
  y += 2;
  doc.setDrawColor(209, 213, 219);
  doc.setLineWidth(0.3);
  doc.roundedRect(margen, y, util, 12, 1.5, 1.5, 'S');
  y += 12 + 16;

  // Firmas
  const colAncho = (util - 16) / 2;
  const bloque = (x: number, rol: string, accion: string, nombre: string) => {
    doc.setDrawColor(...OSCURO);
    doc.setLineWidth(0.4);
    doc.line(x, y, x + colAncho, y);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...OSCURO);
    doc.text(`${rol} - ${accion}`, x + colAncho / 2, y + 5.5, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...GRIS);
    const renglon = (etiqueta: string, valor: string, dy: number) => {
      doc.text(etiqueta, x, y + dy);
      const x0 = x + doc.getTextWidth(etiqueta) + 1.5;
      if (valor) {
        doc.setTextColor(...OSCURO);
        doc.text(valor, x0, y + dy);
        doc.setTextColor(...GRIS);
      } else {
        doc.setDrawColor(156, 163, 175);
        doc.setLineWidth(0.2);
        doc.line(x0, y + dy + 0.6, x + colAncho, y + dy + 0.6);
      }
    };
    renglon('Nombre:', nombre, 13);
    renglon('C.I.:', '', 20);
    renglon('Fecha y hora:', '', 27);
  };
  bloque(margen, 'Cajero', 'Entrega', nombreCajero);
  bloque(margen + colAncho + 16, 'Administrador', 'Recibe', '');
  y += 32;

  // ----- Pie de página -----
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setDrawColor(229, 231, 235);
    doc.setLineWidth(0.2);
    doc.line(margen, alto - 12, ancho - margen, alto - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...GRIS);
    doc.text(`${opc.negocio} - Cierre y entrega de caja (documento interno)`, margen, alto - 7);
    doc.text(`Página ${i} de ${paginas}`, ancho - margen, alto - 7, { align: 'right' });
  }
  void CLARO;
  return doc;
}