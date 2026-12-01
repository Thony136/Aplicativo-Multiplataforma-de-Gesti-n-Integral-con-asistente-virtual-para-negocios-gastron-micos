const Usuario = require('../models/usuarioRepo');
const { conTransaccion } = require('../config/db');
const generarToken = require('../utils/generarToken');

const EMAIL_VALIDO = /^\S+@\S+\.\S+$/;

// Datos de sesion que recibe el frontend al registrarse o iniciar sesion.
const respuestaSesion = (fila) => ({
  _id: fila.id_usuario,
  nombre: fila.nombre,
  email: fila.email,
  rol: fila.rol,
  token: generarToken(fila.id_usuario),
});

// @desc    Registrar un nuevo usuario
// @route   POST /api/auth/register
// @access  Publico
const registrarUsuario = async (req, res, next) => {
  try {
    const { nombre, email, password, rol = 'mesero' } = req.body;

    if (!nombre || !email || !password) {
      return res.status(400).json({ mensaje: 'Nombre, correo y contrasena son obligatorios' });
    }
    if (!EMAIL_VALIDO.test(String(email).trim())) {
      return res.status(400).json({ mensaje: 'Correo electronico invalido' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ mensaje: 'La contrasena debe tener al menos 6 caracteres' });
    }
    if (!Usuario.ROLES.includes(rol)) {
      return res.status(400).json({ mensaje: 'Rol invalido' });
    }

    if (await Usuario.existeEmail(email)) {
      return res.status(400).json({ mensaje: 'Ya existe un usuario con ese correo' });
    }

    // Registro publico: no hay usuario autenticado que figure en la auditoria.
    const usuario = await conTransaccion(null, (client) =>
      Usuario.crear({ nombre, email, password, rol }, client)
    );

    res.status(201).json(respuestaSesion(usuario));
  } catch (error) {
    next(error);
  }
};

// @desc    Iniciar sesion
// @route   POST /api/auth/login
// @access  Publico
const iniciarSesion = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ mensaje: 'Correo y contrasena son obligatorios' });
    }

    const usuario = await Usuario.buscarPorEmailConPassword(email);
    const passwordCorrecta = usuario ? await Usuario.compararPassword(password, usuario.password_hash) : false;
    const exito = Boolean(usuario && passwordCorrecta && usuario.activo);

    await Usuario.registrarLogin({ idUsuario: usuario && usuario.id_usuario, email, exito });

    if (!usuario || !passwordCorrecta) {
      return res.status(401).json({ mensaje: 'Credenciales invalidas' });
    }
    if (!usuario.activo) {
      return res.status(403).json({ mensaje: 'Usuario inactivo' });
    }

    res.json(respuestaSesion(usuario));
  } catch (error) {
    next(error);
  }
};

// @desc    Cerrar sesion (invalidacion en el cliente)
// @route   POST /api/auth/logout
// @access  Privado
const cerrarSesion = async (req, res) => {
  // Con JWT sin estado, el logout real ocurre en el cliente eliminando el token.
  res.json({ mensaje: 'Sesion cerrada correctamente' });
};

// @desc    Obtener datos del usuario autenticado
// @route   GET /api/auth/me
// @access  Privado
const obtenerPerfil = async (req, res, next) => {
  try {
    const usuario = await Usuario.buscarPorId(req.usuario.id);
    res.json(Usuario.aSalida(usuario));
  } catch (error) {
    next(error);
  }
};

// @desc    Listar todos los usuarios registrados
// @route   GET /api/auth/usuarios
// @access  Privado (admin)
const obtenerUsuarios = async (req, res, next) => {
  try {
    const usuarios = await Usuario.listar();
    res.json(usuarios.map(Usuario.aSalida));
  } catch (error) {
    next(error);
  }
};

// @desc    Actualizar nombre o rol de un usuario
// @route   PUT /api/auth/usuarios/:id
// @access  Privado (admin)
const actualizarUsuario = async (req, res, next) => {
  try {
    const { nombre, rol } = req.body;

    if (!Usuario.idValido(req.params.id)) {
      return res.status(400).json({ mensaje: 'ID invalido' });
    }
    if (nombre !== undefined && !String(nombre).trim()) {
      return res.status(400).json({ mensaje: 'El nombre es obligatorio' });
    }
    if (rol !== undefined && !Usuario.ROLES.includes(rol)) {
      return res.status(400).json({ mensaje: 'Rol invalido' });
    }

    const usuario = await conTransaccion(req.usuario.id, (client) =>
      Usuario.actualizar(req.params.id, { nombre, rol }, client)
    );
    if (!usuario) {
      return res.status(404).json({ mensaje: 'Usuario no encontrado' });
    }

    res.json(Usuario.aSalida(usuario));
  } catch (error) {
    next(error);
  }
};

// @desc    Eliminar un usuario
// @route   DELETE /api/auth/usuarios/:id
// @access  Privado (admin)
const eliminarUsuario = async (req, res, next) => {
  try {
    if (!Usuario.idValido(req.params.id)) {
      return res.status(400).json({ mensaje: 'ID invalido' });
    }
    if (String(req.params.id) === String(req.usuario.id)) {
      return res.status(400).json({ mensaje: 'No puedes eliminar tu propio usuario' });
    }

    const eliminado = await conTransaccion(req.usuario.id, (client) =>
      Usuario.eliminar(req.params.id, client)
    );
    if (!eliminado) {
      return res.status(404).json({ mensaje: 'Usuario no encontrado' });
    }

    res.json({ mensaje: 'Usuario eliminado correctamente' });
  } catch (error) {
    // 23503: el usuario esta referenciado (ficha de empleado, cobros, cajas, pedidos...)
    if (error.code === '23503') {
      return res.status(409).json({
        mensaje: 'No se puede eliminar: el usuario tiene registros asociados (empleado, pedidos, cobros o cajas)',
      });
    }
    next(error);
  }
};

module.exports = {
  registrarUsuario,
  iniciarSesion,
  cerrarSesion,
  obtenerPerfil,
  obtenerUsuarios,
  actualizarUsuario,
  eliminarUsuario,
};
