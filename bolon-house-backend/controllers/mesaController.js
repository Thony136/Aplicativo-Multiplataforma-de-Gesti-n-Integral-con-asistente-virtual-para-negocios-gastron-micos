const { pool } = require('../config/db');

// @desc    Mesas activas con su estado (VW_estado_mesa: ocupada > reservada > disponible)
//          y sus proximas reservas confirmadas (las que aun no terminan).
// @route   GET /api/mesas
// @access  Privado
const listarMesas = async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT v.id_mesa, v.numero, v.capacidad, v.estado_mesa,
              COALESCE((
                SELECT json_agg(json_build_object(
                         'id', r.id_reserva,
                         'nombreCliente', r.nombre_cliente,
                         'personas', r.personas,
                         'fechaHora', to_char(r.fecha_hora, 'YYYY-MM-DD"T"HH24:MI'),
                         'duracionMin', r.duracion_min
                       ) ORDER BY r.fecha_hora)
                  FROM TB_T_reservacion r
                 WHERE r.id_mesa = v.id_mesa AND r.estado = 'confirmada'
                   AND r.fecha_hora + r.duracion_min * INTERVAL '1 minute' > localtimestamp
              ), '[]'::json) AS reservas
         FROM VW_estado_mesa v
        ORDER BY v.numero`
    );
    res.json(
      rows.map((m) => ({
        id: m.id_mesa,
        numero: m.numero,
        capacidad: m.capacidad,
        estado: m.estado_mesa,
        reservas: m.reservas,
      }))
    );
  } catch (error) {
    next(error);
  }
};

module.exports = { listarMesas };
