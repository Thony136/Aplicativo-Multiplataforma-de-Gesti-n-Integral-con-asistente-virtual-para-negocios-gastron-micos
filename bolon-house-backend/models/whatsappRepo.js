const { pool } = require('../config/db');

// Asistente virtual de WhatsApp (PostgreSQL):
//   TB_T_conversacion_whatsapp: una conversacion activa por telefono; "contexto" guarda el
//                               historial reciente (sobrevive a un reinicio del servidor).
//   TB_T_mensaje_whatsapp:      cada mensaje entrante y saliente (tiempo de respuesta, RNF09).
//   TB_T_reservacion:           reservas confirmadas con mesa asignada.

const INTENCIONES = ['reservar', 'consultar', 'cancelar', 'pedir', 'otro'];
const DURACION_MIN = 90;

// Conversacion activa del telefono (la crea si no existe). El indice unico
// uq_conversacion_activa garantiza una sola activa por numero.
async function conversacionActiva(telefono, db = pool) {
  await db.query(
    `INSERT INTO TB_T_conversacion_whatsapp (telefono) VALUES ($1)
     ON CONFLICT (telefono) WHERE estado = 'activa' DO NOTHING`,
    [telefono]
  );
  const { rows } = await db.query(
    "SELECT * FROM TB_T_conversacion_whatsapp WHERE telefono = $1 AND estado = 'activa'",
    [telefono]
  );
  return rows[0];
}

async function mensajeYaRecibido(idMensajeMeta, db = pool) {
  if (!idMensajeMeta) return false;
  const { rowCount } = await db.query('SELECT 1 FROM TB_T_mensaje_whatsapp WHERE id_mensaje_meta = $1', [idMensajeMeta]);
  return rowCount > 0;
}

// Registra el mensaje entrante. Devuelve null si Meta ya lo habia enviado antes
// (Meta reintenta el webhook): asi no se responde dos veces.
async function registrarEntrante({ idConversacion, idMensajeMeta, contenido }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO TB_T_mensaje_whatsapp (id_conversacion, id_mensaje_meta, direccion, contenido)
     VALUES ($1, $2, 'entrante', $3)
     ON CONFLICT (id_mensaje_meta) DO NOTHING
     RETURNING id_mensaje`,
    [idConversacion, idMensajeMeta || null, contenido]
  );
  if (!rows[0]) return null;
  await db.query(
    'UPDATE TB_T_conversacion_whatsapp SET fecha_ultimo_mensaje = now() WHERE id_conversacion = $1',
    [idConversacion]
  );
  return rows[0].id_mensaje;
}

async function marcarProcesado(idMensaje, intencion, db = pool) {
  await db.query(
    "UPDATE TB_T_mensaje_whatsapp SET estado = 'procesado', intencion = $2 WHERE id_mensaje = $1",
    [idMensaje, INTENCIONES.includes(intencion) ? intencion : 'otro']
  );
}

// Resultado del envio de la respuesta: guarda la hora de respuesta y el mensaje saliente.
async function registrarRespuesta({ idMensaje, idConversacion, contenido, enviado, idMensajeMeta }, db = pool) {
  await db.query(
    `UPDATE TB_T_mensaje_whatsapp
        SET estado = $2, fecha_respuesta = CASE WHEN $3::boolean THEN now() ELSE NULL END
      WHERE id_mensaje = $1`,
    [idMensaje, enviado ? 'enviado' : 'error', Boolean(enviado)]
  );
  await db.query(
    `INSERT INTO TB_T_mensaje_whatsapp (id_conversacion, id_mensaje_meta, direccion, contenido, estado)
     VALUES ($1, $2, 'saliente', $3, $4)`,
    [idConversacion, idMensajeMeta || null, contenido, enviado ? 'enviado' : 'error']
  );
}

// Mensaje que el local envia por iniciativa propia (sin mensaje entrante que responder),
// por ejemplo el aviso de que el mesero cambio la mesa de la reserva.
async function registrarSaliente({ idConversacion, contenido, enviado, idMensajeMeta }, db = pool) {
  await db.query(
    `INSERT INTO TB_T_mensaje_whatsapp (id_conversacion, id_mensaje_meta, direccion, contenido, estado)
     VALUES ($1, $2, 'saliente', $3, $4)`,
    [idConversacion, idMensajeMeta || null, contenido, enviado ? 'enviado' : 'error']
  );
}

// contexto = { historial, pedido } ; pedido: pedido por WhatsApp aun sin confirmar (o null)
async function guardarContexto(idConversacion, { historial, pedido, menu, flujo, nombreCliente, finalizar }, db = pool) {
  await db.query(
    `UPDATE TB_T_conversacion_whatsapp
        SET contexto = $2,
            flujo = COALESCE($3, flujo),
            nombre_cliente = COALESCE($4, nombre_cliente),
            estado = CASE WHEN $5::boolean THEN 'finalizada' ELSE estado END
      WHERE id_conversacion = $1`,
    [
      idConversacion,
      JSON.stringify({ historial, pedido: pedido || null, menu: menu || null }),
      flujo || null,
      nombreCliente ? String(nombreCliente).trim().slice(0, 150) : null,
      Boolean(finalizar),
    ]
  );
}

// Crea la reserva confirmada en la mesa libre mas pequena que alcance para las personas.
// fechaHora: 'YYYY-MM-DD HH:mm' (hora local del restaurante).
// Devuelve { mesa } o { motivo: 'pasada' | 'capacidad' | 'duplicada' | 'sin_mesa', ... }:
//   capacidad: ninguna mesa activa alcanza (capacidadMaxima);
//   duplicada: el mismo telefono ya tiene una reserva que se cruza con ese horario
//              (mesaReservada, personas), por ejemplo si repitio el mensaje.
async function reservarMesa({ idConversacion, nombreCliente, telefono, personas, fechaHora }, db) {
  const { rows: [{ pasada }] } = await db.query('SELECT $1::timestamp < localtimestamp AS pasada', [fechaHora]);
  if (pasada) return { motivo: 'pasada' };

  const { rows: [{ maxima }] } = await db.query('SELECT max(capacidad) AS maxima FROM TB_M_mesa WHERE activa');
  if (maxima !== null && personas > maxima) return { motivo: 'capacidad', capacidadMaxima: maxima };

  const { rows: [previa] } = await db.query(
    `SELECT mr.numero, r.personas
       FROM TB_T_reservacion r JOIN TB_M_mesa mr ON mr.id_mesa = r.id_mesa
      WHERE r.telefono = $1 AND r.estado <> 'cancelada'
        AND tsrange(r.fecha_hora, r.fecha_hora + r.duracion_min * INTERVAL '1 minute')
         && tsrange($2::timestamp, $2::timestamp + $3 * INTERVAL '1 minute')
      LIMIT 1`,
    [telefono, fechaHora, DURACION_MIN]
  );
  if (previa) return { motivo: 'duplicada', mesaReservada: previa.numero, personas: previa.personas };

  // Mesas activas con capacidad suficiente y sin reservas que se crucen en ese horario
  const { rows: mesas } = await db.query(
    `SELECT m.id_mesa, m.numero FROM TB_M_mesa m
      WHERE m.activa AND m.capacidad >= $1
        AND NOT EXISTS (
          SELECT 1 FROM TB_T_reservacion r
           WHERE r.id_mesa = m.id_mesa AND r.estado <> 'cancelada'
             AND tsrange(r.fecha_hora, r.fecha_hora + r.duracion_min * INTERVAL '1 minute')
              && tsrange($2::timestamp, $2::timestamp + $3 * INTERVAL '1 minute'))
      ORDER BY m.capacidad, m.numero`,
    [personas, fechaHora, DURACION_MIN]
  );

  for (const mesa of mesas) {
    // Si otra reserva gano la mesa al mismo tiempo (ex_reservacion_sin_solape), se prueba la siguiente
    await db.query('SAVEPOINT sp_reserva');
    try {
      await db.query(
        `INSERT INTO TB_T_reservacion
           (id_mesa, id_conversacion, nombre_cliente, telefono, personas, fecha_hora, duracion_min)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [mesa.id_mesa, idConversacion, nombreCliente, telefono, personas, fechaHora, DURACION_MIN]
      );
      await db.query('RELEASE SAVEPOINT sp_reserva');
      return { mesa: mesa.numero };
    } catch (error) {
      await db.query('ROLLBACK TO SAVEPOINT sp_reserva');
      if (error.code !== '23P01') throw error;
    }
  }
  return { motivo: 'sin_mesa' };
}

// Reservas confirmadas del telefono que aun no terminan (las que el cliente puede cancelar).
// fecha 'YYYY-MM-DD' y hora 'HH:mm' son filtros opcionales.
async function reservasVigentes(telefono, { fecha, hora } = {}, db = pool) {
  const { rows } = await db.query(
    `SELECT r.id_reserva, r.nombre_cliente, r.personas, m.numero AS mesa,
            to_char(r.fecha_hora, 'YYYY-MM-DD') AS fecha, to_char(r.fecha_hora, 'HH24:MI') AS hora
       FROM TB_T_reservacion r JOIN TB_M_mesa m ON m.id_mesa = r.id_mesa
      WHERE r.telefono = $1 AND r.estado = 'confirmada'
        AND r.fecha_hora + r.duracion_min * INTERVAL '1 minute' > localtimestamp
        AND ($2::date IS NULL OR r.fecha_hora::date = $2::date)
        AND ($3::time IS NULL OR r.fecha_hora::time = $3::time)
      ORDER BY r.fecha_hora`,
    [telefono, fecha || null, hora || null]
  );
  return rows;
}

// Cancela la reserva (solo si sigue confirmada y pertenece a ese telefono).
async function cancelarReserva(idReserva, telefono, db) {
  const { rowCount } = await db.query(
    `UPDATE TB_T_reservacion SET estado = 'cancelada', fecha_cancelacion = now()
      WHERE id_reserva = $1 AND telefono = $2 AND estado = 'confirmada'`,
    [idReserva, telefono]
  );
  return rowCount > 0;
}

module.exports = {
  reservasVigentes,
  cancelarReserva,
  conversacionActiva,
  mensajeYaRecibido,
  registrarEntrante,
  marcarProcesado,
  registrarRespuesta,
  registrarSaliente,
  guardarContexto,
  reservarMesa,
};
