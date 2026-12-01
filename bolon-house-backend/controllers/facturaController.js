const { conTransaccion } = require('../config/db');
const Factura = require('../models/facturaRepo');
const Pago = require('../models/pagoRepo');

const idValido = (id) => /^[1-9][0-9]*$/.test(String(id));

class ErrorFactura extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

// @desc    Generar el recibo de un pedido ya cobrado (si ya existe, lo devuelve).
//          El recibo cubre todos los pedidos de ese cobro.
// @route   POST /api/facturas
// Body: { pedidoId, nombreCliente?, identificacion? }
const generarFactura = async (req, res, next) => {
  try {
    const { pedidoId, nombreCliente, identificacion } = req.body;

    if (!pedidoId || !idValido(pedidoId)) {
      return res.status(400).json({ mensaje: 'Pedido no válido' });
    }
    const ident = identificacion ? String(identificacion).trim() : '';
    if (ident && !/^\d{10}(\d{3})?$/.test(ident)) {
      return res.status(400).json({ mensaje: 'La cédula debe tener 10 dígitos o el RUC 13' });
    }

    const resultado = await conTransaccion(req.usuario.id, async (client) => {
      const pedido = await Pago.pagoDePedido(pedidoId, client);
      if (!pedido) throw new ErrorFactura(404, 'Pedido no encontrado');
      if (pedido.estado === 'cancelado') throw new ErrorFactura(400, 'No se puede facturar un pedido cancelado');
      // En el esquema v4 el recibo pertenece a un cobro: sin cobro no hay recibo
      if (!pedido.id_pago || pedido.estado_pago !== 'registrado') {
        throw new ErrorFactura(409, 'El pedido aún no está cobrado');
      }

      // Bloqueo para que dos solicitudes a la vez no creen dos recibos del mismo cobro
      await client.query('SELECT id_pago FROM TB_T_pago WHERE id_pago = $1 FOR UPDATE', [pedido.id_pago]);
      const existente = await Factura.idPorPago(pedido.id_pago, client);
      if (existente) return { creada: false, factura: await Factura.respuesta(existente, client) };

      const idFactura = await Factura.crear(
        {
          idPago: pedido.id_pago,
          nombreCliente: (nombreCliente && String(nombreCliente).trim()) || pedido.cliente,
          identificacion: ident,
          desglose: await Pago.desgloseDePago(pedido.id_pago, client),
        },
        client
      );
      return { creada: true, factura: await Factura.respuesta(idFactura, client) };
    });

    return res.status(resultado.creada ? 201 : 200).json(resultado.factura);
  } catch (error) {
    if (error instanceof ErrorFactura) return res.status(error.status).json({ mensaje: error.message });
    next(error);
  }
};

// @desc    Obtener un recibo ya generado (para verlo o volver a imprimirlo)
// @route   GET /api/facturas/:id
const obtenerFactura = async (req, res, next) => {
  try {
    if (!idValido(req.params.id)) {
      return res.status(400).json({ mensaje: 'Comprobante no válido' });
    }
    const factura = await Factura.respuesta(req.params.id);
    if (!factura) return res.status(404).json({ mensaje: 'Comprobante no encontrado' });
    return res.json(factura);
  } catch (error) {
    next(error);
  }
};

module.exports = { generarFactura, obtenerFactura };
