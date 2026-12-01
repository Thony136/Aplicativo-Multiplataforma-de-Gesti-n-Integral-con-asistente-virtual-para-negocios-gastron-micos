const Intento = require('../models/intentoTarjetaRepo');
const Pago = require('../models/pagoRepo');
const { porcentajeIva } = require('../models/pedidoRepo');
const { conTransaccion } = require('../config/db');
const { IVA_PORCENTAJE } = require('../utils/calculoPedido');
const paypal = require('../utils/paypal');
const {
  registrarCobro, validarPedidosPorCobrar, validarIdentificacion, totalesDeCuenta, ErrorCobro,
} = require('./cobroController');

const responderError = (res, next, error) => {
  if (error instanceof ErrorCobro || (error && error.status)) {
    return res.status(error.status).json({ mensaje: error.message });
  }
  return next(error);
};

// Comprueba que haya caja abierta y que los pedidos sigan por cobrar; calcula los totales.
// Se hace antes de crear la orden y antes de capturar, para no cobrar algo que luego no se pueda registrar.
const revisarCuenta = (idUsuario, pedidoIds, descuento, propina) =>
  conTransaccion(idUsuario, async (client) => {
    if (!(await Pago.cajaAbierta(client))) {
      throw new ErrorCobro(409, 'No hay una caja abierta. Abra la caja antes de cobrar.');
    }
    const pedidos = await validarPedidosPorCobrar(pedidoIds, client);
    const ivaPorcentaje = (await porcentajeIva(client)) ?? IVA_PORCENTAJE;
    return { pedidos, ...totalesDeCuenta(pedidos, descuento, propina, ivaPorcentaje) };
  });

// PayPal informa CREDIT, DEBIT, PREPAID o UNKNOWN. El esquema solo admite 'credito' o 'debito':
// todo lo que no sea debito se registra como credito.
const tipoTarjeta = (resultado) => {
  const tipo = resultado && resultado.payment_source && resultado.payment_source.card && resultado.payment_source.card.type;
  return String(tipo || '').toUpperCase() === 'DEBIT' ? 'debito' : 'credito';
};

// @desc    Token seguro para que el navegador muestre los campos de tarjeta de PayPal
// @route   GET /api/paypal/token
const obtenerTokenNavegador = async (req, res, next) => {
  try {
    const accessToken = await paypal.obtenerClientToken();
    res.json({ accessToken });
  } catch (error) {
    responderError(res, next, error);
  }
};

// @desc    Crear la orden de PayPal. El monto lo calcula el servidor con los pedidos (no el navegador)
//          y se guarda que pedidos cubre, para que al capturar no se pueda cambiar.
// @route   POST /api/paypal/ordenes
// Body: { pedidoIds, descuento: { tipo, valor }, propina, nombreCliente, identificacion, conFactura }
const crearOrdenPaypal = async (req, res, next) => {
  try {
    const { pedidoIds, descuento, propina, nombreCliente, identificacion, conFactura } = req.body;

    const ident = validarIdentificacion(identificacion);
    const { pedidos, totales, descuentoTipo, descuentoValor } = await revisarCuenta(req.usuario.id, pedidoIds, descuento, propina);
    if (!(totales.total > 0)) return res.status(400).json({ mensaje: 'El total a cobrar debe ser mayor a 0' });

    const orden = await paypal.crearOrden({
      total: totales.total,
      referencia: pedidos.map((p) => `#${p.numero}`).join(',').slice(0, 120),
    });

    const idsPedidos = pedidos.map((p) => p.id_pedido);
    await conTransaccion(req.usuario.id, async (client) => {
      // Las ordenes anteriores sin pagar de estos mismos pedidos quedan anuladas
      await Intento.anularAnteriores(idsPedidos, client);
      await Intento.crear(
        {
          orderId: orden.id,
          idUsuario: req.usuario.id,
          idsPedidos,
          descuentoTipo,
          descuentoValor,
          propina: totales.propina,
          total: totales.total,
          nombreCliente: nombreCliente ? String(nombreCliente).trim() : '',
          identificacion: ident,
          conFactura: !!conFactura,
        },
        client
      );
    });

    res.status(201).json({ orderId: orden.id, total: totales.total });
  } catch (error) {
    responderError(res, next, error);
  }
};

// @desc    Capturar el pago de la orden y, si PayPal lo aprueba, registrar el cobro de los pedidos
// @route   POST /api/paypal/ordenes/:orderId/capturar
const capturarOrdenPaypal = async (req, res, next) => {
  try {
    const { orderId } = req.params;
    if (!/^[A-Za-z0-9_-]{5,64}$/.test(orderId)) {
      return res.status(400).json({ mensaje: 'Orden no válida' });
    }

    // La orden solo se puede usar una vez y solo por quien la creo
    const intento = await conTransaccion(req.usuario.id, (client) =>
      Intento.tomarParaCaptura(orderId, req.usuario.id, client)
    );
    if (!intento) {
      return res.status(409).json({ mensaje: 'Esta orden de pago no existe o ya fue procesada' });
    }
    const marcar = (estado, extra) =>
      conTransaccion(req.usuario.id, (client) => Intento.cambiarEstado(intento.id_intento, estado, extra, client));

    // Antes de pedir el dinero se verifica que la caja siga abierta y los pedidos sigan por cobrar
    try {
      await revisarCuenta(req.usuario.id, intento.pedidos.map(String),
        { tipo: intento.descuento_tipo, valor: intento.descuento_valor }, intento.propina);
    } catch (error) {
      await marcar('anulada');
      return responderError(res, next, error);
    }

    let resultado;
    try {
      resultado = await paypal.capturarOrden(orderId);
    } catch (error) {
      await marcar('rechazada');
      return responderError(res, next, error);
    }

    const captura =
      resultado.purchase_units &&
      resultado.purchase_units[0] &&
      resultado.purchase_units[0].payments &&
      resultado.purchase_units[0].payments.captures &&
      resultado.purchase_units[0].payments.captures[0];

    const estadoCaptura = captura ? captura.status : null;
    const idTransaccion = captura ? captura.id : null;
    const monto = captura ? Number(captura.amount.value) : null;
    const moneda = captura ? captura.amount.currency_code : null;

    // El pago solo vale si la orden Y el cobro estan completados (PayPal puede dejar la orden
    // en COMPLETED con el cobro DECLINED)
    if (resultado.status !== 'COMPLETED' || estadoCaptura !== 'COMPLETED') {
      await marcar('rechazada', { idTransaccion });
      return res.status(402).json({
        mensaje: 'La tarjeta fue rechazada. Revisa los datos o prueba con otra tarjeta.',
        estado: resultado.status,
        estadoCaptura,
      });
    }

    // El monto cobrado debe coincidir con el calculado por el servidor
    if (monto === null || Math.abs(monto - intento.total) > 0.005 || moneda !== 'USD') {
      await marcar('cobro_pendiente', { idTransaccion });
      return res.status(502).json({
        mensaje: `PayPal cobró un monto distinto al esperado (transacción ${idTransaccion}). Avisa al administrador.`,
      });
    }

    // Se registra el cobro de los pedidos (TB_T_pago, metodo tarjeta, voucher = id de la transaccion)
    let cobro;
    try {
      cobro = await registrarCobro({
        pedidoIds: intento.pedidos.map(String),
        metodoPago: 'tarjeta',
        descuento: { tipo: intento.descuento_tipo, valor: intento.descuento_valor },
        propina: intento.propina,
        nombreCliente: intento.nombre_cliente,
        identificacion: intento.identificacion,
        conFactura: intento.con_factura,
        referenciaPago: idTransaccion,
        tipoTarjeta: tipoTarjeta(resultado),
        emitidoPor: req.usuario.id,
      });
    } catch (error) {
      console.error(`Cobro con tarjeta sin registrar (transacción ${idTransaccion}):`, error.message);
      await marcar('cobro_pendiente', { idTransaccion });
      return res.status(500).json({
        mensaje: `El pago con tarjeta se aprobó (transacción ${idTransaccion}) pero no se pudo registrar el cobro. Avisa al administrador.`,
      });
    }

    await marcar('cobrada', { idTransaccion, idPago: cobro.idPago });
    return res.json({
      estado: resultado.status,
      estadoCaptura,
      idTransaccion,
      monto,
      moneda,
      ...cobro,
    });
  } catch (error) {
    responderError(res, next, error);
  }
};

module.exports = { obtenerTokenNavegador, crearOrdenPaypal, capturarOrdenPaypal };
