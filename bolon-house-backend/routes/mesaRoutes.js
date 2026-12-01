const express = require('express');
const router = express.Router();
const { listarMesas } = require('../controllers/mesaController');
const { protegerRuta } = require('../middleware/authMiddleware');

router.use(protegerRuta);
router.get('/', listarMesas);

module.exports = router;
