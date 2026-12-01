const { pool, conTransaccion } = require('../config/db');
const { enviarWhatsApp } = require('../services/metaWhatsappService');
const WA = require('../models/whatsappRepo');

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

// Error de negocio con su codigo HTTP (se responde con { mensaje })
const rechazo = (statusCode, mensaje) => Object.assign(new Error(mensaje), { statusCode, esRechazo: true });

// "2026-12-07" -> "lunes 7 de diciembre"
const fechaLegible = (fecha) =>
  new Date(`${fecha}T12:00:00`).toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long' });

const textoReasignacion = (r) =>
  `Hola ${r.nombre_cliente} 👋, te escribimos de Cavalero & Co.\n\n` +
  `Por organización del local, tu reserva para ${r.personas} ${r.personas === 1 ? 'persona' : 'personas'} ` +
  `del ${fechaLegible(r.fecha)} a las ${r.hora} se cambió de la *mesa ${r.mesa_anterior}* a la *mesa ${r.mesa_nueva}*.\n\n` +
  'La fecha y la hora siguen iguales. ¡Te esperamos!';

// @desc    El mesero cambia manualmente la mesa de una reserva confirmada y se avisa al cliente
//          por WhatsApp. Body: { idMesa } (id de la mesa destino).
//          La mesa destino debe estar activa, alcanzar para las personas, no tener otra reserva
//          que se cruce en ese horario (ex_reservacion_sin_solape) y, si la reserva ya empezo,
//          no estar ocupada.
// @route   PUT /api/mesas/reservas/:id/mesa
// @access  Privado (mesero, admin)
const reasignarReserva = async (req, res, next) => {
  const idReserva = Number(req.params.id);
  const idMesa = Number(req.body?.idMesa);
  if (!Number.isInteger(idReserva) || idReserva <= 0 || !Number.isInteger(idMesa) || idMesa <= 0) {
    return res.status(400).json({ mensaje: 'Datos invalidos' });
  }

  let reserva;
  try {
    reserva = await conTransaccion(req.usuario.id, async (db) => {
      const { rows: [r] } = await db.query(
        `SELECT r.id_reserva, r.id_mesa, r.id_conversacion, r.nombre_cliente, r.telefono, r.personas,
                to_char(r.fecha_hora, 'YYYY-MM-DD') AS fecha, to_char(r.fecha_hora, 'HH24:MI') AS hora,
                r.fecha_hora <= localtimestamp AS en_curso, m.numero AS mesa_anterior
           FROM TB_T_reservacion r JOIN TB_M_mesa m ON m.id_mesa = r.id_mesa
          WHERE r.id_reserva = $1 AND r.estado = 'confirmada'
            AND r.fecha_hora + r.duracion_min * INTERVAL '1 minute' > localtimestamp
            FOR UPDATE OF r`,
        [idReserva]
      );
      if (!r) throw rechazo(404, 'La reserva no existe, ya terminó o fue cancelada');
      if (r.id_mesa === idMesa) throw rechazo(400, `La reserva ya está en la mesa ${r.mesa_anterior}`);

      const { rows: [m] } = await db.query(
        'SELECT numero, capacidad, estado_mesa FROM VW_estado_mesa WHERE id_mesa = $1',
        [idMesa]
      );
      if (!m) throw rechazo(404, 'La mesa no existe o no está activa');
      if (m.capacidad < r.personas) {
        throw rechazo(409, `La mesa ${m.numero} es para ${m.capacidad} personas y la reserva es para ${r.personas}`);
      }
      if (r.en_curso && m.estado_mesa === 'ocupada') {
        throw rechazo(409, `La mesa ${m.numero} está ocupada en este momento`);
      }

      try {
        await db.query('UPDATE TB_T_reservacion SET id_mesa = $2 WHERE id_reserva = $1', [idReserva, idMesa]);
      } catch (error) {
        if (error.code === '23P01') throw rechazo(409, `La mesa ${m.numero} ya tiene otra reserva en ese horario`);
        throw error;
      }
      return { ...r, mesa_nueva: m.numero };
    });
  } catch (error) {
    if (error.esRechazo) return res.status(error.statusCode).json({ mensaje: error.message });
    return next(error);
  }

  // Aviso al cliente (despues de confirmar el cambio: si WhatsApp falla, la reasignacion se mantiene)
  const texto = textoReasignacion(reserva);
  let notificado = false;
  let motivoAviso = null;
  let idMensajeMeta = null;
  try {
    idMensajeMeta = await enviarWhatsApp(reserva.telefono, texto);
    notificado = true;
  } catch (error) {
    const meta = error.response?.data?.error;
    console.error(`No se pudo avisar la reasignacion de la reserva ${reserva.id_reserva}:`, meta?.message || error.message);
    // 131047: Meta solo permite texto libre dentro de las 24 h desde el ultimo mensaje del cliente
    motivoAviso = meta?.code === 131047
      ? 'Pasaron más de 24 horas desde el último mensaje del cliente y WhatsApp no permite escribirle.'
      : 'WhatsApp no respondió.';
  }
  if (reserva.id_conversacion) {
    try {
      await WA.registrarSaliente({ idConversacion: reserva.id_conversacion, contenido: texto, enviado: notificado, idMensajeMeta });
    } catch (error) {
      console.error('No se pudo guardar el aviso de reasignacion:', error.message);
    }
  }

  res.json({
    reserva: { id: reserva.id_reserva, mesaAnterior: reserva.mesa_anterior, mesaNueva: reserva.mesa_nueva },
    notificado,
    // Si no se pudo avisar, el mesero llama al cliente
    ...(notificado ? {} : { motivoAviso, telefono: reserva.telefono, nombreCliente: reserva.nombre_cliente }),
  });
};

module.exports = { listarMesas, reasignarReserva };
