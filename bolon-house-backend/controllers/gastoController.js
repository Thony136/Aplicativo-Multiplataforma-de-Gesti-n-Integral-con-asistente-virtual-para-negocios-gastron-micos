const Gasto = require('../models/gastoRepo');
const Pago = require('../models/pagoRepo');
const { conTransaccion } = require('../config/db');

const idValido = (id) => /^[1-9][0-9]*$/.test(String(id));

// @desc    Registrar un gasto en la caja abierta
// @route   POST /api/gastos
const crearGasto = async (req, res, next) => {
  try {
    const descripcion = req.body.descripcion ? String(req.body.descripcion).trim() : '';
    const monto = Number(req.body.monto);
    if (!descripcion) return res.status(400).json({ mensaje: 'La descripción es obligatoria' });
    if (req.body.monto === undefined || req.body.monto === '' || isNaN(monto) || monto <= 0) {
      return res.status(400).json({ mensaje: 'El monto debe ser mayor a 0' });
    }

    const gasto = await conTransaccion(req.usuario.id, async (client) => {
      const idCierre = await Pago.cajaAbierta(client);
      if (!idCierre) return null;
      return Gasto.crear({ idCierre, idUsuario: req.usuario.id, descripcion, monto: Math.round(monto * 100) / 100 }, client);
    });
    if (!gasto) return res.status(409).json({ mensaje: 'No hay una caja abierta. Abra la caja antes de registrar gastos.' });
    res.status(201).json(Gasto.aSalida(gasto));
  } catch (error) {
    next(error);
  }
};

// @desc    Gastos registrados hoy
// @route   GET /api/gastos/hoy
const obtenerGastosHoy = async (req, res, next) => {
  try {
    const inicio = new Date(); inicio.setHours(0, 0, 0, 0);
    const fin = new Date(); fin.setHours(23, 59, 59, 999);
    const gastos = await Gasto.listarEntre(inicio, fin);
    res.json(gastos.map(Gasto.aSalida));
  } catch (error) {
    next(error);
  }
};

// @desc    Eliminar un gasto
// @route   DELETE /api/gastos/:id
// Pendiente de confirmar con la ingeniera: el esquema v4 propone anular en lugar de borrar.
const eliminarGasto = async (req, res, next) => {
  try {
    if (!idValido(req.params.id)) return res.status(400).json({ mensaje: 'ID invalido' });
    await conTransaccion(req.usuario.id, (client) => Gasto.eliminar(req.params.id, client));
    res.json({ mensaje: 'Gasto eliminado' });
  } catch (error) {
    next(error);
  }
};

module.exports = { crearGasto, obtenerGastosHoy, eliminarGasto };
