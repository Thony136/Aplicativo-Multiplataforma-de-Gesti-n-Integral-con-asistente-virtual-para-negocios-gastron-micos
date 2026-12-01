const Empleado = require('../models/empleadoRepo');
const Usuario = require('../models/usuarioRepo');
const { conTransaccion } = require('../config/db');

// Valida una cedula ecuatoriana (10 digitos, provincia, tercer digito y digito verificador).
// Comprueba el formato matematico; no confirma que la persona exista en el Registro Civil.
const cedulaValida = (c) => {
  if (!/^\d{10}$/.test(c)) return false;
  const provincia = parseInt(c.slice(0, 2), 10);
  if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return false;
  if (parseInt(c[2], 10) > 5) return false;
  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let n = parseInt(c[i], 10) * (i % 2 === 0 ? 2 : 1);
    if (n > 9) n -= 9;
    suma += n;
  }
  return (10 - (suma % 10)) % 10 === parseInt(c[9], 10);
};

const BOOLEANOS = ['activo', 'afiliado'];

// 'YYYY-MM-DD' (o una fecha ISO completa) -> 'YYYY-MM-DD'; invalida -> undefined
const normalizarFecha = (v) => {
  const t = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return undefined;
  const d = new Date(`${t}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === t ? t : undefined;
};

// Solo se aceptan los campos de la ficha. Un campo enviado vacio ('') se borra, como antes.
// Devuelve { cambios } o { error }.
const limpiar = (body) => {
  const cambios = {};
  for (const campo of Object.keys(Empleado.COLUMNAS)) {
    const v = body[campo];
    if (v === undefined) continue;
    if (v === '' || v === null) {
      cambios[campo] = null;
    } else if (BOOLEANOS.includes(campo)) {
      cambios[campo] = v === true || v === 'true';
    } else if (Empleado.FECHAS.includes(campo)) {
      const f = normalizarFecha(v);
      if (!f) return { error: `La fecha '${campo}' no es válida` };
      cambios[campo] = f;
    } else {
      cambios[campo] = String(v).trim() || null;
    }
  }
  return { cambios };
};

// Mismas reglas que el modelo anterior (y que las restricciones de TB_M_empleado)
const validar = (d) => {
  if (!d.cedula) return 'La cédula es obligatoria';
  if (!cedulaValida(d.cedula)) return 'La cédula ingresada no es válida';
  if (!d.nombres) return 'Los nombres son obligatorios';
  if (!d.apellidos) return 'Los apellidos son obligatorios';
  if (!d.fechaIngreso) return 'La fecha de ingreso es obligatoria';
  if (d.fechaSalida && d.fechaSalida < d.fechaIngreso) return 'La fecha de salida no puede ser anterior a la de ingreso';
  if (d.afiliado && !d.numeroAfiliacion) return 'El número de afiliación es obligatorio si está afiliado';
  return null;
};

const idValido = (id) => /^[1-9][0-9]*$/.test(String(id));

const listarEmpleados = async (req, res, next) => {
  try {
    const empleados = await Empleado.listar();
    res.json(empleados.map(Empleado.aSalida));
  } catch (error) {
    next(error);
  }
};

const obtenerEmpleadoPorUsuario = async (req, res, next) => {
  try {
    const { idUsuario } = req.params;
    if (!idValido(idUsuario)) {
      return res.status(400).json({ mensaje: 'Identificador de usuario no válido' });
    }
    const empleado = await Empleado.buscarPorUsuario(idUsuario);
    if (!empleado) {
      return res.status(404).json({ mensaje: 'Este usuario aún no tiene datos de empleado' });
    }
    res.json(Empleado.aSalida(empleado));
  } catch (error) {
    next(error);
  }
};

// Crea la ficha si no existe o la actualiza si ya existe.
const guardarEmpleadoPorUsuario = async (req, res, next) => {
  try {
    const { idUsuario } = req.params;
    if (!idValido(idUsuario)) {
      return res.status(400).json({ mensaje: 'Identificador de usuario no válido' });
    }
    const { cambios, error } = limpiar(req.body);
    if (error) return res.status(400).json({ mensaje: error });

    const resultado = await conTransaccion(req.usuario.id, async (client) => {
      if (!(await Usuario.buscarPorId(idUsuario, client))) return { status: 404, mensaje: 'El usuario no existe' };

      const actual = await Empleado.buscarPorUsuario(idUsuario, client);
      const datos = { ...(actual ? Empleado.aCampos(actual) : { activo: true, afiliado: false }), ...cambios };
      if (datos.activo === null) datos.activo = true;
      if (datos.afiliado === null) datos.afiliado = false;
      if (!datos.afiliado) {
        datos.numeroAfiliacion = null;
        datos.fechaAfiliacion = null;
      }
      const invalido = validar(datos);
      if (invalido) return { status: 400, mensaje: invalido };

      if (actual) await Empleado.actualizar(idUsuario, datos, client);
      else await Empleado.crear(idUsuario, datos, client);
      return { status: actual ? 200 : 201, empleado: await Empleado.buscarPorUsuario(idUsuario, client) };
    });

    if (resultado.mensaje) return res.status(resultado.status).json({ mensaje: resultado.mensaje });
    res.status(resultado.status).json(Empleado.aSalida(resultado.empleado));
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'uq_empleado_cedula') {
      return res.status(409).json({ mensaje: 'Esa cédula ya está registrada en otro empleado' });
    }
    next(error);
  }
};

module.exports = { listarEmpleados, obtenerEmpleadoPorUsuario, guardarEmpleadoPorUsuario };
