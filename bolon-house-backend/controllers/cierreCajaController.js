const Caja = require('../models/cajaRepo');
const { conTransaccion } = require('../config/db');

const redondear = (n) => Math.round(n * 100) / 100;

// @desc    Caja abierta en este momento (o null si no hay)
// @route   GET /api/cierres/actual
const obtenerCajaActual = async (req, res, next) => {
  try {
    res.json(await Caja.aSalida(await Caja.buscarAbierta()));
  } catch (error) {
    next(error);
  }
};

// @desc    Abrir la caja con el monto inicial
// @route   POST /api/cierres/abrir
const abrirCaja = async (req, res, next) => {
  try {
    const montoInicial = Number(req.body.montoInicial);
    if (req.body.montoInicial === undefined || req.body.montoInicial === '' || isNaN(montoInicial) || montoInicial < 0) {
      return res.status(400).json({ mensaje: 'Ingresa un monto inicial válido' });
    }

    const yaAbierta = await Caja.buscarAbierta();
    if (yaAbierta) {
      return res.status(409).json({ mensaje: `Ya hay una caja abierta por ${yaAbierta.ua_nombre || 'otro usuario'}` });
    }

    const caja = await conTransaccion(req.usuario.id, (client) =>
      Caja.abrir({ idUsuario: req.usuario.id, montoInicial: redondear(montoInicial) }, client)
    );
    res.status(201).json(await Caja.aSalida(caja));
  } catch (error) {
    // El indice unico uq_cierre_una_abierta evita dos aperturas simultaneas
    if (error && error.code === '23505') {
      return res.status(409).json({ mensaje: 'Ya hay una caja abierta' });
    }
    next(error);
  }
};

// @desc    Cerrar la caja abierta. Las ventas y los gastos los calcula la base de datos
//          (VW_RESUMEN_CIERRE): cobros y gastos registrados en esta caja.
// @route   POST /api/cierres/cerrar
// Body: { efectivoContado }  (totalGastos ya no se toma del navegador)
const cerrarCaja = async (req, res, next) => {
  try {
    const efectivoContado = Number(req.body.efectivoContado);
    if (req.body.efectivoContado === undefined || req.body.efectivoContado === '' || isNaN(efectivoContado) || efectivoContado < 0) {
      return res.status(400).json({ mensaje: 'Ingresa el efectivo contado' });
    }

    const cerrada = await conTransaccion(req.usuario.id, (client) =>
      Caja.cerrar({ idUsuario: req.usuario.id, efectivoContado: redondear(efectivoContado) }, client)
    );
    if (!cerrada) {
      return res.status(400).json({ mensaje: 'No hay una caja abierta para cerrar' });
    }
    res.json(await Caja.aSalida(cerrada));
  } catch (error) {
    next(error);
  }
};

// @desc    Historial de cierres (incluye la caja abierta, si hay)
// @route   GET /api/cierres
const obtenerCierres = async (req, res, next) => {
  try {
    const cajas = await Caja.listar();
    res.json(await Promise.all(cajas.map((c) => Caja.aSalida(c))));
  } catch (error) {
    next(error);
  }
};

module.exports = { obtenerCajaActual, abrirCaja, cerrarCaja, obtenerCierres };
