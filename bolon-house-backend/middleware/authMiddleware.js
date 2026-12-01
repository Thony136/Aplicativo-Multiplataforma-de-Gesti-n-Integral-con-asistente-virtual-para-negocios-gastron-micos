const jwt = require('jsonwebtoken');
const Usuario = require('../models/usuarioRepo');

// Verifica que el request incluya un token valido
const protegerRuta = async (req, res, next) => {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer')) {
    return res.status(401).json({ mensaje: 'No autorizado, token no proporcionado' });
  }

  let decoded;
  try {
    decoded = jwt.verify(auth.split(' ')[1], process.env.JWT_SECRET);
  } catch (error) {
    return res.status(401).json({ mensaje: 'Token invalido o expirado' });
  }

  try {
    const usuario = await Usuario.buscarPorId(decoded.id);
    if (!usuario) {
      return res.status(401).json({ mensaje: 'Usuario no encontrado' });
    }
    if (!usuario.activo) {
      return res.status(403).json({ mensaje: 'Usuario inactivo' });
    }

    // req.usuario.id (y _id) es el id_usuario de PostgreSQL
    req.usuario = Usuario.aSalida(usuario);
    return next();
  } catch (error) {
    return next(error);
  }
};

// Restringe el acceso segun el rol del usuario
const autorizarRoles = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.usuario.rol)) {
      return res.status(403).json({ mensaje: 'No tienes permisos para esta accion' });
    }
    next();
  };
};

module.exports = { protegerRuta, autorizarRoles };
