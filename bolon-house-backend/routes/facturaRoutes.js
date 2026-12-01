const express = require('express');
const router = express.Router();
const { generarFactura, obtenerFactura } = require('../controllers/facturaController');
const { protegerRuta } = require('../middleware/authMiddleware');


// Cocina no cobra ni factura; cualquier otro rol (admin, cajero, mesero...) sí puede
const noCocina = (req, res, next) => {
  if (req.usuario && req.usuario.rol === 'cocina') {
    return res.status(403).json({ mensaje: 'No tienes permisos para esta accion' });
  }
  next();
};

router.use(protegerRuta, noCocina);
router.post('/', generarFactura);
router.get('/:id', obtenerFactura);

module.exports = router;