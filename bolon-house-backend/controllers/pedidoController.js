const Pedido = require('../models/pedidoRepo');
const { conTransaccion } = require('../config/db');
const { IVA_PORCENTAJE, r2, calcularRecargo, calcularTotales } = require('../utils/calculoPedido');
const { cobrarEnTransaccion, ErrorCobro } = require('./cobroController');
const { rutaComprobante } = require('../services/pagoTransferencia');
const { enviarFacturaAlEntregar } = require('../services/facturaWhatsapp');

const METODOS = ['efectivo', 'transferencia', 'tarjeta'];

const texto = (v, porDefecto = null) => {
  if (v === undefined || v === null) return porDefecto;
  const t = String(v).trim();
  return t === '' ? porDefecto : t;
};

// "3" -> id de la mesa numero 3; "" / undefined -> null (para llevar).
// Devuelve { idMesa } o { error }.
const resolverMesa = async (mesa, db) => {
  const valor = texto(mesa);
  if (valor === null) return { idMesa: null };
  if (!/^[0-9]+$/.test(valor)) return { error: `Mesa '${mesa}' no valida` };
  const idMesa = await Pedido.idMesaPorNumero(Number(valor), db);
  return idMesa ? { idMesa } : { error: `La mesa ${valor} no existe o no esta activa` };
};

// Error de validacion que se responde con 400/404 desde dentro de la transaccion
class ErrorPedido extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

// @desc    Crear un nuevo pedido
// @route   POST /api/pedidos
// @access  Privado
// Body: { items, cliente, mesa, notas, metodoPago,
//         descuento: { tipo: 'monto' | 'porcentaje', valor }, propina, montoRecibido, cobrar }
// cobrar = true (venta de mostrador, sin mesa, en efectivo o transferencia): el pedido se cobra
// en la misma transaccion (TB_T_pago en la caja abierta). Si no se puede cobrar, no se crea nada.
// Los pedidos de mesa se cobran despues (/api/cobros) y la tarjeta por /api/paypal.
const crearPedido = async (req, res, next) => {
  try {
    const { items, cliente, mesa, notas, metodoPago, descuento, propina, montoRecibido, cobrar } = req.body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ mensaje: 'El pedido debe incluir al menos un producto' });
    }
    if (metodoPago !== undefined && metodoPago !== null && metodoPago !== '' && !METODOS.includes(metodoPago)) {
      return res.status(400).json({ mensaje: 'Metodo de pago no valido' });
    }

    const resultado = await conTransaccion(req.usuario.id, async (client) => {
      // Los precios se reconstruyen desde la base de datos para evitar precios manipulados.
      // El precio unitario incluye los recargos de las variantes (masa, presentacion).
      const lineas = [];
      for (const item of items) {
        const producto = await Pedido.buscarProducto(item.producto, client);
        if (!producto) throw new ErrorPedido(404, `Producto ${item.producto} no encontrado`);
        const cantidad = Number(item.cantidad) || 1;
        if (!Number.isInteger(cantidad) || cantidad < 1) throw new ErrorPedido(400, 'Cantidad no valida');
        const personalizacion = texto(item.personalizacion, '');
        lineas.push({
          idProducto: producto.id_producto,
          nombre: producto.nombre,
          precioUnitario: r2(Number(producto.precio) + calcularRecargo(personalizacion)),
          cantidad,
          personalizacion,
          // El IVA siempre se suma al precio del menu; solo los productos exentos no lo pagan
          incluyeIva: false,
          aplicaIva: producto.aplica_iva !== false,
        });
      }

      const { idMesa, error: errorMesa } = await resolverMesa(mesa, client);
      if (errorMesa) throw new ErrorPedido(400, errorMesa);

      const descuentoTipo = (descuento && descuento.tipo) || 'monto';
      const descuentoValor = Number(descuento && descuento.valor) || 0;
      const ivaPorcentaje = (await Pedido.porcentajeIva(client)) ?? IVA_PORCENTAJE;

      const totales = calcularTotales({ lineas, descuentoTipo, descuentoValor, propina, ivaPorcentaje });
      if (totales.error) throw new ErrorPedido(400, totales.error);

      // Vuelto: solo informativo en la respuesta. El monto recibido se guarda al cobrar (TB_T_pago).
      let recibido;
      let vuelto;
      const hayMonto = montoRecibido !== undefined && montoRecibido !== null && montoRecibido !== '';
      if (metodoPago !== 'transferencia' && hayMonto) {
        recibido = Number(montoRecibido);
        if (isNaN(recibido) || recibido < 0) throw new ErrorPedido(400, 'El monto recibido no es valido');
        if (recibido >= totales.total) vuelto = r2(recibido - totales.total);
      }

      const pedido = await Pedido.crear(
        {
          idUsuario: req.usuario.id,
          idMesa,
          cliente: texto(cliente, 'Consumidor final'),
          notas: texto(notas),
          metodoPago: texto(metodoPago),
          descuentoTipo,
          descuentoValor,
          totales,
        },
        lineas,
        client
      );

      // Venta de mostrador: se cobra ya, con el mismo descuento y propina del pedido
      if (cobrar === true && !idMesa && (metodoPago === 'efectivo' || metodoPago === 'transferencia')) {
        await cobrarEnTransaccion(client, {
          pedidoIds: [pedido.id_pedido],
          metodoPago,
          descuento: { tipo: descuentoTipo, valor: descuentoValor },
          propina,
          montoRecibido: metodoPago === 'efectivo' ? montoRecibido : undefined,
          nombreCliente: pedido.cliente,
          conFactura: false,
          emitidoPor: req.usuario.id,
          marcarEntregado: false, // cocina todavia tiene que prepararlo
        });
        return { pedido: await Pedido.buscarPorId(pedido.id_pedido, client), cobrado: true };
      }
      return { pedido, recibido, vuelto };
    });

    const salida = Pedido.aSalida(resultado.pedido);
    if (!resultado.cobrado) {
      if (resultado.recibido !== undefined) salida.montoRecibido = resultado.recibido;
      if (resultado.vuelto !== undefined) salida.vuelto = resultado.vuelto;
    }
    res.status(201).json(salida);
  } catch (error) {
    if (error instanceof ErrorPedido || error instanceof ErrorCobro) {
      return res.status(error.status).json({ mensaje: error.message });
    }
    next(error);
  }
};

// @desc    Obtener todos los pedidos (con filtro opcional por estado)
// @route   GET /api/pedidos?estado=pendiente
// @access  Privado
const obtenerPedidos = async (req, res, next) => {
  try {
    const filtro = {};
    if (req.query.estado) {
      if (!Pedido.ESTADO_A_BD[req.query.estado]) return res.status(400).json({ mensaje: 'Estado no valido' });
      filtro.estado = req.query.estado;
    }
    const pedidos = await Pedido.listar(filtro);
    res.json(pedidos.map(Pedido.aSalida));
  } catch (error) {
    next(error);
  }
};

// @desc    Obtener un pedido por id
// @route   GET /api/pedidos/:id
// @access  Privado
const obtenerPedidoPorId = async (req, res, next) => {
  try {
    if (!Pedido.idValido(req.params.id)) return res.status(400).json({ mensaje: 'ID invalido' });
    const pedido = await Pedido.buscarPorId(req.params.id);
    if (!pedido) return res.status(404).json({ mensaje: 'Pedido no encontrado' });
    res.json(Pedido.aSalida(pedido));
  } catch (error) {
    next(error);
  }
};

// @desc    Actualizar el estado (u otros datos) de un pedido
// @route   PUT /api/pedidos/:id
// @access  Privado
const actualizarPedido = async (req, res, next) => {
  try {
    if (!Pedido.idValido(req.params.id)) return res.status(400).json({ mensaje: 'ID invalido' });
    const { estado, cliente, mesa, notas } = req.body;
    if (estado !== undefined && !Pedido.ESTADO_A_BD[estado]) {
      return res.status(400).json({ mensaje: 'Estado no valido' });
    }

    const pedido = await conTransaccion(req.usuario.id, async (client) => {
      const cambios = { estado };
      if (cliente !== undefined) cambios.cliente = texto(cliente, 'Consumidor final');
      if (notas !== undefined) cambios.notas = texto(notas);
      if (mesa !== undefined) {
        const { idMesa, error } = await resolverMesa(mesa, client);
        if (error) throw new ErrorPedido(400, error);
        cambios.idMesa = idMesa;
      }
      return Pedido.actualizar(req.params.id, cambios, client);
    });
    if (!pedido) return res.status(404).json({ mensaje: 'Pedido no encontrado' });
    const salida = Pedido.aSalida(pedido);
    // Pedido de WhatsApp ya cobrado que se entrega: se le envia su comprobante en PDF si aun
    // no lo recibio (transferencia verificada). Si el envio falla, la entrega queda igual.
    if (Pedido.ESTADO_A_BD[estado] === 'entregado' && pedido.origen === 'whatsapp' && pedido.id_pago) {
      try {
        const r = await enviarFacturaAlEntregar(pedido.id_pedido);
        if (r) salida.whatsapp = r;
      } catch (e) {
        console.error('No se pudo enviar el comprobante al entregar:', e.message);
        salida.whatsapp = { enviado: false, error: 'No se pudo enviar el comprobante por WhatsApp' };
      }
    }
    res.json(salida);
  } catch (error) {
    if (error instanceof ErrorPedido) return res.status(error.status).json({ mensaje: error.message });
    next(error);
  }
};

// @desc    Agregar minutos al tiempo estimado de un pedido (cocina, cuando necesita mas tiempo)
// @route   POST /api/pedidos/:id/tiempo   Body: { minutos } (1 a 60)
// @access  Privado (cocina, cajero, admin)
const agregarTiempoPedido = async (req, res, next) => {
  try {
    if (!Pedido.idValido(req.params.id)) return res.status(400).json({ mensaje: 'ID invalido' });
    const minutos = Number(req.body.minutos);
    if (!Number.isInteger(minutos) || minutos < 1 || minutos > 60) {
      return res.status(400).json({ mensaje: 'Los minutos deben ser un número entero entre 1 y 60' });
    }
    const pedido = await conTransaccion(req.usuario.id, (client) => Pedido.agregarTiempo(req.params.id, minutos, client));
    if (!pedido) return res.status(409).json({ mensaje: 'El pedido no existe o ya fue entregado o cancelado' });
    res.json(Pedido.aSalida(pedido));
  } catch (error) {
    next(error);
  }
};

// @desc    Comprobante de transferencia (foto o PDF) que el cliente envio por WhatsApp
// @route   GET /api/pedidos/:id/transferencia
// @access  Privado (cajero, admin)
const comprobanteTransferencia = (req, res) => {
  const ruta = Pedido.idValido(req.params.id) && rutaComprobante(req.params.id);
  if (!ruta) return res.status(404).json({ mensaje: 'Este pedido no tiene comprobante de transferencia' });
  res.set('Cache-Control', 'no-store');
  res.sendFile(ruta);
};

// @desc    Eliminar un pedido
// @route   DELETE /api/pedidos/:id
// @access  Privado (admin)
const eliminarPedido = async (req, res, next) => {
  try {
    if (!Pedido.idValido(req.params.id)) return res.status(400).json({ mensaje: 'ID invalido' });
    const eliminado = await conTransaccion(req.usuario.id, (client) => Pedido.eliminar(req.params.id, client));
    if (!eliminado) return res.status(404).json({ mensaje: 'Pedido no encontrado' });
    res.json({ mensaje: 'Pedido eliminado correctamente' });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  crearPedido,
  obtenerPedidos,
  obtenerPedidoPorId,
  actualizarPedido,
  agregarTiempoPedido,
  comprobanteTransferencia,
  eliminarPedido,
};
