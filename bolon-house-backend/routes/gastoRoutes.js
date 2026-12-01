const express = require('express');
const router = express.Router();
const { crearGasto, obtenerGastosHoy, eliminarGasto } = require('../controllers/gastoController');
const { protegerRuta } = require('../middleware/authMiddleware');

router.use(protegerRuta);
router.post('/', crearGasto);
router.get('/hoy', obtenerGastosHoy);
router.delete('/:id', eliminarGasto);

module.exports = router;