const Producto = require('../models/productoRepo');
const { conTransaccion } = require('../config/db');

// Nota: el producto no guarda tipo de masa ni "IVA incluido".
// La masa es una variante (TB_M_variante) y el IVA siempre se suma al precio.

const precioValido = (p) => typeof p === 'number' ? Number.isFinite(p) && p >= 0 : p !== '' && Number.isFinite(Number(p)) && Number(p) >= 0;

// Valida los campos recibidos y traduce la categoria (nombre) a su id.
// Devuelve { error } o { datos }.
const prepararDatos = async (body, { parcial }) => {
  const { nombre, categoria, descripcion, precio, disponible, codigoMenu, aplicaIva } = body;
  const datos = { descripcion, disponible, codigoMenu, aplicaIva };

  if (!parcial && (!nombre || !categoria || precio === undefined)) {
    return { error: 'Nombre, categoria y precio son obligatorios' };
  }
  if (nombre !== undefined) {
    if (!String(nombre).trim()) return { error: 'El nombre del producto es obligatorio' };
    datos.nombre = nombre;
  }
  if (precio !== undefined) {
    if (!precioValido(precio)) return { error: 'El precio no puede ser negativo' };
    datos.precio = Number(precio);
  }
  if (categoria !== undefined) {
    const id = await Producto.idCategoria(categoria);
    if (!id) return { error: `Categoria '${categoria}' no valida` };
    datos.idCategoria = id;
  }
  return { datos };
};

// @desc    Crear un nuevo producto
// @route   POST /api/productos
// @access  Privado (admin)
const crearProducto = async (req, res, next) => {
  try {
    const { error, datos } = await prepararDatos(req.body, { parcial: false });
    if (error) return res.status(400).json({ mensaje: error });

    const producto = await conTransaccion(req.usuario.id, (client) => Producto.crear(datos, client));
    res.status(201).json(Producto.aSalida(producto));
  } catch (error) {
    next(error);
  }
};

// @desc    Obtener todos los productos (con filtro opcional por categoria)
// @route   GET /api/productos?categoria=Bolones&disponible=true
// @access  Publico
const obtenerProductos = async (req, res, next) => {
  try {
    const filtro = {};
    if (req.query.categoria) filtro.categoria = req.query.categoria;
    if (req.query.disponible) filtro.disponible = req.query.disponible === 'true';

    const productos = await Producto.listar(filtro);
    res.json(productos.map(Producto.aSalida));
  } catch (error) {
    next(error);
  }
};

// @desc    Obtener un producto por id
// @route   GET /api/productos/:id
// @access  Publico
const obtenerProductoPorId = async (req, res, next) => {
  try {
    if (!Producto.idValido(req.params.id)) {
      return res.status(400).json({ mensaje: 'ID invalido' });
    }
    const producto = await Producto.buscarPorId(req.params.id);
    if (!producto) {
      return res.status(404).json({ mensaje: 'Producto no encontrado' });
    }
    res.json(Producto.aSalida(producto));
  } catch (error) {
    next(error);
  }
};

// @desc    Actualizar un producto
// @route   PUT /api/productos/:id
// @access  Privado (admin)
const actualizarProducto = async (req, res, next) => {
  try {
    if (!Producto.idValido(req.params.id)) {
      return res.status(400).json({ mensaje: 'ID invalido' });
    }
    const { error, datos } = await prepararDatos(req.body, { parcial: true });
    if (error) return res.status(400).json({ mensaje: error });
    delete datos.codigoMenu; // el codigo del menu no se modifica

    const producto = await conTransaccion(req.usuario.id, (client) =>
      Producto.actualizar(req.params.id, datos, client)
    );
    if (!producto) {
      return res.status(404).json({ mensaje: 'Producto no encontrado' });
    }
    res.json(Producto.aSalida(producto));
  } catch (error) {
    next(error);
  }
};

// @desc    Eliminar un producto
// @route   DELETE /api/productos/:id
// @access  Privado (admin)
const eliminarProducto = async (req, res, next) => {
  try {
    if (!Producto.idValido(req.params.id)) {
      return res.status(400).json({ mensaje: 'ID invalido' });
    }
    const eliminado = await conTransaccion(req.usuario.id, (client) => Producto.eliminar(req.params.id, client));
    if (!eliminado) {
      return res.status(404).json({ mensaje: 'Producto no encontrado' });
    }
    res.json({ mensaje: 'Producto eliminado correctamente' });
  } catch (error) {
    // 23503: el producto ya aparece en pedidos (TB_T_detalle_pedido)
    if (error.code === '23503') {
      return res.status(409).json({
        mensaje: 'No se puede eliminar: el producto ya figura en pedidos. Marquelo como no disponible.',
      });
    }
    next(error);
  }
};

module.exports = {
  crearProducto,
  obtenerProductos,
  obtenerProductoPorId,
  actualizarProducto,
  eliminarProducto,
};
