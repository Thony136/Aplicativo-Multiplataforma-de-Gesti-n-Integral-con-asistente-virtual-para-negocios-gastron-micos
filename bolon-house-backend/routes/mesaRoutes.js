const express = require('express');
const router = express.Router();
const { listarMesas, reasignarReserva } = require('../controllers/mesaController');
const { protegerRuta, autorizarRoles } = require('../middleware/authMiddleware');

router.use(protegerRuta);
router.get('/', listarMesas);
// El mesero cambia la mesa de una reserva y se avisa al cliente por WhatsApp
router.put('/reservas/:id/mesa', autorizarRoles('mesero', 'admin'), reasignarReserva);

module.exports = router;
