const express = require('express');
const router = express.Router();
const {
  obtenerTokenNavegador,
  crearOrdenPaypal,
  capturarOrdenPaypal,
} = require('../controllers/paypalController');
const { protegerRuta } = require('../middleware/authMiddleware');

// Misma regla que el cobro en efectivo o transferencia (/api/cobros):
// cocina no cobra; cualquier otro rol (admin, cajero, mesero...) sí puede.
const noCocina = (req, res, next) => {
  if (req.usuario && req.usuario.rol === 'cocina') {
    return res.status(403).json({ mensaje: 'No tienes permisos para esta accion' });
  }
  next();
};

router.use(protegerRuta, noCocina);

router.get('/token', obtenerTokenNavegador);
router.post('/ordenes', crearOrdenPaypal);
router.post('/ordenes/:orderId/capturar', capturarOrdenPaypal);

module.exports = router;