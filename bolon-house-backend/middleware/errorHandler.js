const errorHandler = (err, req, res, next) => {
  console.error(err.stack);

  // Errores de PostgreSQL (codigos SQLSTATE)
  if (err.code === '23505') {
    return res.status(400).json({ mensaje: 'Ya existe un registro con ese valor', restriccion: err.constraint });
  }
  if (err.code === '23514' || err.code === '23502' || err.code === '22P02' || err.code === '22003' || err.code === '22001') {
    return res.status(400).json({ mensaje: 'Datos invalidos', restriccion: err.constraint });
  }
  if (err.code === '23503') {
    return res.status(409).json({ mensaje: 'La operacion afecta registros relacionados', restriccion: err.constraint });
  }
  // Mensajes de los triggers del esquema (RAISE EXCEPTION)
  if (err.code === 'P0001') {
    return res.status(400).json({ mensaje: err.message });
  }

  res.status(err.statusCode || 500).json({
    mensaje: err.message || 'Error interno del servidor',
  });
};

module.exports = errorHandler;
