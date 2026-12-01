const express = require('express');
const router = express.Router();
const {
  crearPedido,
  obtenerPedidos,
  obtenerPedidoPorId,
  actualizarPedido,
  agregarTiempoPedido,
  comprobanteTransferencia,
  eliminarPedido,
} = require('../controllers/pedidoController');
const { protegerRuta, autorizarRoles } = require('../middleware/authMiddleware');

// Todas las rutas de pedidos requieren sesion iniciada
router.use(protegerRuta);

// Solo caja (cajero) y mesa (mesero) toman pedidos; los de WhatsApp los crea el asistente
router.post('/', autorizarRoles('cajero', 'mesero'), crearPedido);
router.get('/', obtenerPedidos);
router.get('/:id', obtenerPedidoPorId);
// Comprobante de transferencia de un pedido de WhatsApp (para verificar el pago)
router.get('/:id/transferencia', autorizarRoles('cajero', 'admin'), comprobanteTransferencia);
router.put('/:id', actualizarPedido);
// Solo cocina puede pedir mas tiempo para un pedido
router.post('/:id/tiempo', autorizarRoles('cocina'), agregarTiempoPedido);
router.delete('/:id', autorizarRoles('admin'), eliminarPedido);

module.exports = router;
