// Escenarios: el mesero cambia manualmente la mesa de una reserva y el cliente recibe el aviso
// por WhatsApp. Mismo entorno que las pruebas del asistente: base real dentro de una
// transaccion que se revierte y Meta simulado (no se envia ningun mensaje real).
const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const E = require('../apoyo/entorno'); // antes que el controlador (simula Meta)

const { entiende, gemini, meta } = E;
const { reasignarReserva } = require(path.join(E.RAIZ, 'controllers', 'mesaController'));
const { autorizarRoles } = require(path.join(E.RAIZ, 'middleware', 'authMiddleware'));

let idMesero;

// Llama al controlador como lo haria Express y devuelve { estado, cuerpo }
async function reasignar(idReserva, numeroMesa) {
  const [mesa] = await E.consultar('SELECT id_mesa FROM TB_M_mesa WHERE numero = $1', [numeroMesa]);
  let estado = 200;
  let cuerpo = null;
  let fallo = null;
  const res = {
    status(s) { estado = s; return this; },
    json(c) { cuerpo = c; return this; },
  };
  await reasignarReserva(
    { params: { id: String(idReserva) }, body: { idMesa: mesa ? mesa.id_mesa : 999999 }, usuario: { id: idMesero, rol: 'mesero' } },
    res,
    (e) => { fallo = e; }
  );
  if (fallo) throw fallo;
  return { estado, cuerpo };
}

// Reserva hecha por el cliente desde WhatsApp (con su conversacion)
async function reservaPorWhatsApp(telefono, { nombre = 'Lucía', personas = 2, fecha, hora = '20:00' }) {
  const cli = E.clienteWhatsApp(telefono);
  gemini.entiende(entiende.reserva({ nombre, personas, fecha, hora }));
  await cli.escribe(`Reserva para ${personas} el ${fecha} a las ${hora}, soy ${nombre}`);
  const [reserva] = await E.reservasDe(telefono);
  assert.ok(reserva, 'la reserva debe haberse creado');
  meta.enviados.length = 0; // solo interesa lo que se envie al reasignar
  return reserva;
}

// Una mesa activa distinta de las indicadas
async function otraMesa(...excluir) {
  const mesas = await E.mesasActivas();
  return mesas.find((m) => !excluir.includes(m.numero)).numero;
}

describe('Reasignación de mesa de una reserva', () => {
  before(async () => {
    await E.prepararEntorno();
    const [mesero] = await E.consultar("SELECT id_usuario FROM TB_M_usuario WHERE rol = 'mesero' ORDER BY id_usuario LIMIT 1");
    const [cualquiera] = await E.consultar('SELECT id_usuario FROM TB_M_usuario ORDER BY id_usuario LIMIT 1');
    idMesero = (mesero || cualquiera).id_usuario;
  });
  after(E.cerrarEntorno);
  beforeEach(E.antesDeCadaPrueba);
  afterEach(E.despuesDeCadaPrueba);

  it('cambia la mesa y avisa al cliente por WhatsApp con la mesa anterior y la nueva', async () => {
    const tel = '593000000601';
    const reserva = await reservaPorWhatsApp(tel, { nombre: 'Lucía', personas: 3, fecha: E.fechaEn(50), hora: '20:00' });
    const destino = await otraMesa(reserva.mesa);

    const { estado, cuerpo } = await reasignar(reserva.id_reserva, destino);

    assert.equal(estado, 200);
    assert.equal(cuerpo.notificado, true);
    assert.deepEqual(cuerpo.reserva, { id: reserva.id_reserva, mesaAnterior: reserva.mesa, mesaNueva: destino });
    const [despues] = await E.reservasDe(tel);
    assert.equal(despues.mesa, destino);
    assert.equal(despues.fecha_hora, reserva.fecha_hora, 'la fecha y hora no cambian');

    assert.equal(meta.enviados.length, 1);
    const aviso = meta.enviados[0];
    assert.equal(aviso.numero, tel);
    assert.match(aviso.texto, /Lucía/);
    assert.match(aviso.texto, new RegExp(`mesa ${reserva.mesa}\\*.*mesa ${destino}\\*`));
    assert.match(aviso.texto, /3 personas/);
    assert.match(aviso.texto, /20:00/);
  });

  it('el aviso queda guardado en la conversación del cliente', async () => {
    const tel = '593000000602';
    const reserva = await reservaPorWhatsApp(tel, { fecha: E.fechaEn(51) });
    await reasignar(reserva.id_reserva, await otraMesa(reserva.mesa));

    const [ultimo] = await E.consultar(
      `SELECT m.direccion, m.estado, m.contenido FROM TB_T_mensaje_whatsapp m
         JOIN TB_T_reservacion r ON r.id_conversacion = m.id_conversacion
        WHERE r.id_reserva = $1 ORDER BY m.id_mensaje DESC LIMIT 1`,
      [reserva.id_reserva]
    );
    assert.equal(ultimo.direccion, 'saliente');
    assert.equal(ultimo.estado, 'enviado');
    assert.match(ultimo.contenido, /se cambió de la \*mesa/);
  });

  it('la mesa destino ya tiene otra reserva que se cruza: se rechaza y no se avisa nada', async () => {
    const fecha = E.fechaEn(52);
    const reserva = await reservaPorWhatsApp('593000000603', { fecha, hora: '19:00' });
    const destino = await otraMesa(reserva.mesa);
    await E.ocuparMesa(destino, `${fecha} 19:30`, { telefono: '593000000604' }); // 19:30-21:00 se cruza

    const { estado, cuerpo } = await reasignar(reserva.id_reserva, destino);

    assert.equal(estado, 409);
    assert.match(cuerpo.mensaje, new RegExp(`mesa ${destino} ya tiene otra reserva`));
    assert.equal((await E.reservasDe('593000000603'))[0].mesa, reserva.mesa, 'sigue en su mesa');
    assert.equal(meta.enviados.length, 0);
  });

  it('una reserva en la mesa destino que NO se cruza no impide el cambio', async () => {
    const fecha = E.fechaEn(53);
    const reserva = await reservaPorWhatsApp('593000000605', { fecha, hora: '13:00' });
    const destino = await otraMesa(reserva.mesa);
    await E.ocuparMesa(destino, `${fecha} 14:30`, { telefono: '593000000606' }); // empieza cuando termina la otra

    const { estado } = await reasignar(reserva.id_reserva, destino);
    assert.equal(estado, 200);
  });

  it('la mesa destino no alcanza para las personas: se rechaza', async () => {
    const reserva = await reservaPorWhatsApp('593000000607', { personas: 4, fecha: E.fechaEn(54) });
    const destino = await otraMesa(reserva.mesa);
    await E.consultar('UPDATE TB_M_mesa SET capacidad = 2 WHERE numero = $1', [destino]);

    const { estado, cuerpo } = await reasignar(reserva.id_reserva, destino);

    assert.equal(estado, 409);
    assert.match(cuerpo.mensaje, /es para 2 personas y la reserva es para 4/);
    assert.equal(meta.enviados.length, 0);
  });

  it('elegir la misma mesa: se rechaza', async () => {
    const reserva = await reservaPorWhatsApp('593000000608', { fecha: E.fechaEn(55) });
    const { estado, cuerpo } = await reasignar(reserva.id_reserva, reserva.mesa);
    assert.equal(estado, 400);
    assert.match(cuerpo.mensaje, /ya está en la mesa/);
  });

  it('reserva cancelada por el cliente: ya no se puede reasignar', async () => {
    const reserva = await reservaPorWhatsApp('593000000609', { fecha: E.fechaEn(56) });
    await E.consultar("UPDATE TB_T_reservacion SET estado = 'cancelada', fecha_cancelacion = now() WHERE id_reserva = $1", [reserva.id_reserva]);

    const { estado } = await reasignar(reserva.id_reserva, await otraMesa(reserva.mesa));
    assert.equal(estado, 404);
    assert.equal(meta.enviados.length, 0);
  });

  it('mesa inexistente o inactiva: se rechaza', async () => {
    const reserva = await reservaPorWhatsApp('593000000610', { fecha: E.fechaEn(57) });
    const destino = await otraMesa(reserva.mesa);
    await E.consultar('UPDATE TB_M_mesa SET activa = FALSE WHERE numero = $1', [destino]);

    const { estado } = await reasignar(reserva.id_reserva, destino);
    assert.equal(estado, 404);
  });

  it('WhatsApp falla: la mesa igual se cambia y se devuelve el teléfono para llamar al cliente', async () => {
    const tel = '593000000611';
    const reserva = await reservaPorWhatsApp(tel, { nombre: 'Mario', fecha: E.fechaEn(58) });
    const destino = await otraMesa(reserva.mesa);
    meta.fallarEnvios = true;

    const { estado, cuerpo } = await reasignar(reserva.id_reserva, destino);

    assert.equal(estado, 200);
    assert.equal(cuerpo.notificado, false);
    assert.equal(cuerpo.telefono, tel);
    assert.equal(cuerpo.nombreCliente, 'Mario');
    assert.equal((await E.reservasDe(tel))[0].mesa, destino);
    const [ultimo] = await E.consultar(
      `SELECT m.estado FROM TB_T_mensaje_whatsapp m JOIN TB_T_reservacion r ON r.id_conversacion = m.id_conversacion
        WHERE r.id_reserva = $1 ORDER BY m.id_mensaje DESC LIMIT 1`,
      [reserva.id_reserva]
    );
    assert.equal(ultimo.estado, 'error');
  });

  it('pasaron más de 24 h desde el último mensaje del cliente (Meta 131047): se explica el motivo', async () => {
    const reserva = await reservaPorWhatsApp('593000000612', { fecha: E.fechaEn(59) });
    meta.fallarEnvios = 131047;

    const { estado, cuerpo } = await reasignar(reserva.id_reserva, await otraMesa(reserva.mesa));

    assert.equal(estado, 200);
    assert.equal(cuerpo.notificado, false);
    assert.match(cuerpo.motivoAviso, /24 horas/);
  });

  it('solo el mesero (y el administrador) pueden reasignar', async () => {
    const permitir = autorizarRoles('mesero', 'admin');
    const probar = (rol) => {
      let estado = null;
      let paso = false;
      permitir({ usuario: { rol } }, { status(s) { estado = s; return this; }, json() { return this; } }, () => { paso = true; });
      return paso ? 'permitido' : estado;
    };
    assert.equal(probar('mesero'), 'permitido');
    assert.equal(probar('admin'), 'permitido');
    assert.equal(probar('cajero'), 403);
    assert.equal(probar('cocina'), 403);
  });
});
