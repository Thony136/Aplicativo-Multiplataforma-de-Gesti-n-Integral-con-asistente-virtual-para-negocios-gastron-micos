const express = require('express');
const router = express.Router();
const {
  obtenerCajaActual,
  abrirCaja,
  cerrarCaja,
  obtenerCierres,
} = require('../controllers/cierreCajaController');
const { protegerRuta, autorizarRoles } = require('../middleware/authMiddleware');

// Solo cajero y administrador pueden usar la caja
router.use(protegerRuta, autorizarRoles('cajero', 'admin'));

// '/actual' debe ir antes de cualquier ruta con parámetro
router.get('/actual', obtenerCajaActual);
router.post('/abrir', abrirCaja);
router.post('/cerrar', cerrarCaja);
router.get('/', obtenerCierres);

module.exports = router;