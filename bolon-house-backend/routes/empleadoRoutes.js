const express = require('express');
const router = express.Router();
const {
  listarEmpleados,
  obtenerEmpleadoPorUsuario,
  guardarEmpleadoPorUsuario,
} = require('../controllers/empleadoController');
const { protegerRuta, autorizarRoles } = require('../middleware/authMiddleware');

// Datos personales: solo el administrador puede verlos o modificarlos.
router.use(protegerRuta, autorizarRoles('admin'));

router.get('/', listarEmpleados);
router.get('/usuario/:idUsuario', obtenerEmpleadoPorUsuario);
router.put('/usuario/:idUsuario', guardarEmpleadoPorUsuario);

module.exports = router;