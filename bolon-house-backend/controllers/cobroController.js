const { conTransaccion } = require('../config/db');
const Pago = require('../models/pagoRepo');
const Factura = require('../models/facturaRepo');
const { porcentajeIva } = require('../models/pedidoRepo');
const { IVA_PORCENTAJE, r2, calcularTotales } = require('../utils/calculoPedido');
const { enviarFacturaDeCobro } = require('../services/facturaWhatsapp');

// Error con codigo HTTP para devolver mensajes claros desde cualquier parte del cobro
class ErrorCobro extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

// Reparte un monto entre varias partes segun su peso; la ultima se lleva la diferencia
// para que la suma sea exacta.
const repartir = (monto, pesos) => {
  const suma = pesos.reduce((s, p) => s + p, 0);
  const partes = [];
  let acumulado = 0;
  pesos.forEach((peso, i) => {
    if (i === pesos.length - 1) {
      partes.push(r2(monto - acumulado));
    } else {
      const parte = suma > 0 ? r2((monto * peso) / suma) : i === 0 ? r2(monto) : 0;
      partes.push(parte);
      acumulado = r2(acumulado + parte);
    }
  });
  return partes;
};

const idValido = (id) => /^[1-9][0-9]*$/.test(String(id));

const validarIdentificacion = (identificacion) => {
  const ident = identificacion ? String(identificacion).trim() : '';
  if (ident && !/^\d{10}(\d{3})?$/.test(ident)) {
    throw new ErrorCobro(400, 'La cédula debe tener 10 dígitos o el RUC 13');
  }
  return ident;
};

// Comprueba que los pedidos existan y sigan por cobrar (los deja bloqueados en la transaccion).
// Devuelve [{ id_pedido, numero, cliente, lineas }] o lanza ErrorCobro.
const validarPedidosPorCobrar = async (pedidoIds, db) => {
  if (!Array.isArray(pedidoIds) || pedidoIds.length === 0 || !pedidoIds.every(idValido)) {
    throw new ErrorCobro(400, 'Pedidos no válidos');
  }
  const ids = pedidoIds.map(Number);
  if (new Set(ids).size !== ids.length) {
    throw new ErrorCobro(400, 'Hay pedidos repetidos');
  }

  const filas = await Pago.pedidosParaCobrar(ids, db);
  if (filas.length !== ids.length) throw new ErrorCobro(404, 'Pedido no encontrado');

  const pedidos = [];
  for (const id of ids) {
    const p = filas.find((f) => f.id_pedido === id);
    if (p.id_pago !== null) throw new ErrorCobro(409, `El pedido #${p.numero} ya está cobrado`);
    if (p.estado === 'cancelado') throw new ErrorCobro(409, `El pedido #${p.numero} ya está cancelado`);
    pedidos.push({ ...p, lineas: await Pago.lineasDePedido(id, db) });
  }
  return pedidos;
};

// Totales de una cuenta (varios pedidos) con descuento y propina
const totalesDeCuenta = (pedidos, descuento, propina, ivaPorcentaje = IVA_PORCENTAJE) => {
  const descuentoTipo = (descuento && descuento.tipo) || 'monto';
  const descuentoValor = Number(descuento && descuento.valor) || 0;
  const totales = calcularTotales({
    lineas: pedidos.flatMap((p) => p.lineas),
    descuentoTipo,
    descuentoValor,
    propina,
    ivaPorcentaje,
  });
  if (totales.error) throw new ErrorCobro(400, totales.error);
  return { totales, descuentoTipo, descuentoValor };
};

// Registra el cobro dentro de una transaccion ya abierta (client): crea el pago en la caja abierta,
// reparte el desglose entre los pedidos, los marca como cobrados y, si se pide, emite el recibo.
// Lo usan el cobro de mesa, la venta de mostrador (al crear el pedido) y el pago con tarjeta.
// referenciaPago (tarjeta) se guarda como numero_voucher; tipoTarjeta: 'credito' | 'debito'.
const cobrarEnTransaccion = async (client, {
  pedidoIds, metodoPago, descuento, propina, montoRecibido, nombreCliente, identificacion,
  conFactura, referenciaPago, tipoTarjeta, emitidoPor, marcarEntregado = true,
}) => {
  const ident = validarIdentificacion(identificacion);
  {
    const idCierre = await Pago.cajaAbierta(client);
    if (!idCierre) throw new ErrorCobro(409, 'No hay una caja abierta. Abra la caja antes de cobrar.');

    const pedidos = await validarPedidosPorCobrar(pedidoIds, client);
    const ivaPorcentaje = (await porcentajeIva(client)) ?? IVA_PORCENTAJE;
    const { totales, descuentoTipo, descuentoValor } = totalesDeCuenta(pedidos, descuento, propina, ivaPorcentaje);
    if (totales.total <= 0) throw new ErrorCobro(400, 'El total a cobrar debe ser mayor a 0');

    // Vuelto (solo efectivo): si el monto no alcanza no se puede cobrar
    let recibido;
    const hayMonto = montoRecibido !== undefined && montoRecibido !== null && montoRecibido !== '';
    if (metodoPago === 'efectivo' && hayMonto) {
      recibido = Number(montoRecibido);
      if (isNaN(recibido) || recibido < 0) throw new ErrorCobro(400, 'El monto recibido no es válido');
      if (recibido < totales.total) throw new ErrorCobro(400, 'El monto recibido no alcanza para cubrir el total');
    }

    const pago = await Pago.crear(
      {
        idCierre,
        idUsuario: emitidoPor,
        metodo: metodoPago,
        monto: totales.total,
        montoRecibido: recibido,
        tipoTarjeta,
        numeroVoucher: referenciaPago,
      },
      client
    );
    const vuelto = pago.cambio === null ? undefined : Number(pago.cambio);

    // Se reparte el desglose entre los pedidos (proporcional a su subtotal) para que
    // la suma de los pedidos coincida con el total cobrado y el cierre de caja cuadre.
    const pesos = pedidos.map((p) => calcularTotales({ lineas: p.lineas, ivaPorcentaje }).subtotal);
    const subtotales = repartir(totales.subtotal, pesos);
    const descuentos = repartir(totales.descuento, pesos);
    const ivas = repartir(totales.iva, pesos);
    const propinas = repartir(totales.propina, pesos);

    for (let i = 0; i < pedidos.length; i++) {
      await Pago.asignarAPedido(
        pedidos[i].id_pedido,
        pago.id_pago,
        {
          subtotal: subtotales[i],
          descuentoTipo,
          descuentoValor: descuentoTipo === 'porcentaje' ? descuentoValor : descuentos[i],
          descuento: descuentos[i],
          iva: ivas[i],
          ivaPorcentaje: totales.ivaPorcentaje,
          propina: propinas[i],
          total: r2(subtotales[i] - descuentos[i] + ivas[i] + propinas[i]),
        },
        client,
        marcarEntregado
      );
    }

    let factura = null;
    if (conFactura) {
      // Si el recibo falla, el cobro igual se guarda: se avisa en lugar de dar error
      await client.query('SAVEPOINT sp_factura');
      try {
        const idFactura = await Factura.crear(
          {
            idPago: pago.id_pago,
            nombreCliente: (nombreCliente && String(nombreCliente).trim()) || pedidos[0].cliente,
            identificacion: ident,
            desglose: totales,
          },
          client
        );
        await client.query('RELEASE SAVEPOINT sp_factura');
        factura = await Factura.respuesta(idFactura, client);
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT sp_factura');
        console.error('No se pudo generar el comprobante:', error.message);
      }
    }

    return {
      idPago: pago.id_pago,
      total: totales.total,
      vuelto,
      pedidos: pedidos.map((p) => String(p.id_pedido)),
      factura,
      // Si el cobro se guardo pero el recibo no, se avisa para reintentar desde la pantalla
      avisoFactura: conFactura && !factura ? 'El cobro se guardó, pero no se pudo generar el comprobante' : undefined,
    };
  }
};

// Igual que cobrarEnTransaccion, en su propia transaccion.
const registrarCobro = (datos) =>
  conTransaccion(datos.emitidoPor, (client) => cobrarEnTransaccion(client, datos));

// @desc    Cobrar los pedidos de una mesa en efectivo o transferencia
//          (descuento, propina, IVA, vuelto y recibo opcional). La tarjeta se cobra por /api/paypal.
// @route   POST /api/cobros
// Body: { pedidoIds, metodoPago, descuento: { tipo, valor }, propina, montoRecibido,
//         nombreCliente, identificacion, conFactura, anticipado }
// anticipado = true: pedido de mesa que se cobra al tomarlo; queda en su estado (no pasa a
// "entregado") para que cocina lo siga preparando.
const cobrarPedidos = async (req, res, next) => {
  try {
    const {
      pedidoIds, metodoPago, descuento, propina, montoRecibido, nombreCliente, identificacion, conFactura, anticipado,
      verificarTransferencia,
    } = req.body;
    if (metodoPago !== 'efectivo' && metodoPago !== 'transferencia') {
      return res.status(400).json({ mensaje: 'Método de pago no válido' });
    }
    if (verificarTransferencia === true && metodoPago !== 'transferencia') {
      return res.status(400).json({ mensaje: 'La verificación es solo para pagos por transferencia' });
    }
    // Solo se pasan los campos permitidos: la referencia de pago nunca la manda el navegador
    const datos = {
      pedidoIds, metodoPago, descuento, propina, montoRecibido, nombreCliente, identificacion, conFactura,
      emitidoPor: req.usuario.id,
      marcarEntregado: anticipado !== true,
    };
    // verificarTransferencia: el cajero reviso el comprobante que el cliente envio por WhatsApp.
    // En la misma transaccion del cobro queda anotado en el pedido quien lo verifico y cuando.
    const resultado = await conTransaccion(req.usuario.id, async (client) => {
      const r = await cobrarEnTransaccion(client, datos);
      if (verificarTransferencia === true) {
        const { rowCount } = await client.query(
          `UPDATE TB_T_pedido p
              SET notas = 'Transferencia verificada por ' || u.nombre || ' el ' ||
                          to_char(now() AT TIME ZONE 'America/Guayaquil', 'DD/MM/YYYY HH24:MI') ||
                          ' (comprobante enviado por WhatsApp)'
             FROM TB_M_usuario u
            WHERE u.id_usuario = $2 AND p.id_pedido = ANY($1::int[]) AND p.origen = 'whatsapp'`,
          [pedidoIds.map(Number), req.usuario.id]
        );
        r.transferenciaVerificada = rowCount > 0;
      }
      return r;
    });
    // Pedido de WhatsApp: copia del comprobante al cliente (despues de guardar el cobro;
    // si el envio falla, el cobro sigue valido y solo se avisa).
    // Transferencia verificada: el comprobante se envia recien al marcar el pedido como entregado.
    if (verificarTransferencia === true) {
      resultado.envioAlEntregar = Boolean(resultado.factura);
    } else if (resultado.factura) {
      try {
        resultado.whatsapp = (await enviarFacturaDeCobro(resultado.idPago)) || undefined;
      } catch (e) {
        console.error('Error al enviar el comprobante por WhatsApp:', e.message);
        resultado.whatsapp = { enviado: false, error: 'No se pudo enviar el comprobante por WhatsApp' };
      }
    }
    res.json(resultado);
  } catch (error) {
    if (error instanceof ErrorCobro) return res.status(error.status).json({ mensaje: error.message });
    next(error);
  }
};

module.exports = {
  cobrarPedidos,
  repartir,
  registrarCobro,
  cobrarEnTransaccion,
  validarPedidosPorCobrar,
  validarIdentificacion,
  totalesDeCuenta,
  ErrorCobro,
};
