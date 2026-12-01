// Escenarios: no hay mesas o productos disponibles.
// El asistente debe decirlo con claridad y no registrar reservas ni pedidos imposibles.
const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../apoyo/entorno');

const { entiende, gemini } = E;

const reservar = (cli, { nombre = 'Sofía', personas = 2, fecha, hora }) => {
  gemini.entiende(entiende.reserva({ nombre, personas, fecha, hora }));
  return cli.escribe(`Reserva para ${personas} el ${fecha} a las ${hora}`);
};
const llenarTodas = async (fechaHora) => {
  for (const m of await E.mesasActivas()) await E.ocuparMesa(m.numero, fechaHora);
};
const producto = (codigo, disponible) =>
  E.consultar('UPDATE TB_M_producto SET disponible = $2 WHERE codigo_menu = $1', [codigo, disponible]);

describe('Ausencia de disponibilidad', () => {
  before(E.prepararEntorno);
  after(E.cerrarEntorno);
  beforeEach(E.antesDeCadaPrueba);
  afterEach(E.despuesDeCadaPrueba);

  it('todas las mesas ocupadas en ese horario: lo indica, ofrece otro horario y no reserva', async () => {
    const fecha = E.fechaEn(50);
    await llenarTodas(`${fecha} 19:00`);
    const cli = E.clienteWhatsApp('593000000501');
    const r = await reservar(cli, { fecha, hora: '19:30' });

    assert.match(r.texto, /no tenemos mesas disponibles/);
    assert.match(r.texto, /otro horario/);
    assert.equal((await E.reservasDe(cli.telefono)).length, 0);
  });

  it('justo cuando termina la reserva anterior (90 min) la mesa vuelve a estar libre', async () => {
    const fecha = E.fechaEn(51);
    await llenarTodas(`${fecha} 19:00`); // ocupadas de 19:00 a 20:30
    const cli = E.clienteWhatsApp('593000000502');

    const antes = await reservar(cli, { fecha, hora: '20:29' });
    assert.match(antes.texto, /no tenemos mesas disponibles/, 'a las 20:29 aún se cruza');

    const justo = await reservar(cli, { fecha, hora: '20:30' });
    assert.match(justo.texto, /quedó confirmada/, 'a las 20:30 ya está libre');
  });

  it('una mesa desactivada por el local no se asigna', async () => {
    const fecha = E.fechaEn(52);
    await E.consultar('UPDATE TB_M_mesa SET activa = false WHERE numero = 1');
    const cli = E.clienteWhatsApp('593000000503');
    await reservar(cli, { fecha, hora: '12:00' });

    const [reserva] = await E.reservasDe(cli.telefono);
    assert.ok(reserva);
    assert.notEqual(reserva.mesa, 1);
  });

  it('solo quedan mesas inactivas libres: no hay disponibilidad', async () => {
    const fecha = E.fechaEn(53);
    await E.consultar('UPDATE TB_M_mesa SET activa = false WHERE numero > 1');
    await E.ocuparMesa(1, `${fecha} 18:00`);
    const cli = E.clienteWhatsApp('593000000504');
    const r = await reservar(cli, { fecha, hora: '18:00' });

    assert.match(r.texto, /no tenemos mesas disponibles/);
    assert.equal((await E.reservasDe(cli.telefono)).length, 0);
  });

  it('grupo más grande que cualquier mesa: lo explica y no le sugiere otro horario inútil', async () => {
    const [{ max }] = await E.consultar('SELECT max(capacidad) AS max FROM TB_M_mesa WHERE activa');
    const cli = E.clienteWhatsApp('593000000505');
    const r = await reservar(cli, { personas: Number(max) + 2, fecha: E.fechaEn(54), hora: '13:00' });

    assert.equal((await E.reservasDe(cli.telefono)).length, 0);
    assert.match(r.texto, new RegExp(`hasta ${max} personas`), 'debe indicar la capacidad máxima');
    assert.doesNotMatch(r.texto, /otro horario/, 'con otro horario tampoco habría mesa');
  });

  it('pide un producto agotado (no disponible): lo avisa y no lo incluye', async () => {
    await producto('b1', false);
    const cli = E.clienteWhatsApp('593000000506');
    gemini.entiende(entiende.pedido({ items: [{ codigo: 'b1', cantidad: 1 }, { codigo: 'beb1', cantidad: 1 }], tipoEntrega: 'retiro', nombre: 'Sofía' }));
    const r = await cli.escribe('Un bolón sencillo y un café para retirar');

    assert.match(r.texto, /no están disponibles/);
    assert.match(r.texto, /Café/);
    assert.doesNotMatch(r.texto, /Bolón Sencillo/);
  });

  it('el producto se agota mientras lo elige en el menú: lo indica y vuelve a las categorías', async () => {
    const cli = E.clienteWhatsApp('593000000507');
    await cli.toca('prod:beb1', 'Café');
    await producto('beb1', false);
    const r = await cli.toca('cant:beb1:2', '2');

    assert.match(r.texto, /ya no está disponible/);
    assert.ok(r.opciones.some((o) => o.id.startsWith('cat:')), 'muestra las categorías para elegir otro');
  });

  it('agotado entre el resumen y la confirmación: no se pide el pago de algo que no hay', async () => {
    const cli = E.clienteWhatsApp('593000000508');
    gemini.entiende(entiende.pedido({ items: [{ codigo: 'b1', cantidad: 1 }], tipoEntrega: 'retiro', nombre: 'Sofía' }));
    await cli.escribe('Un bolón para retirar');
    await producto('b1', false);

    gemini.entiende(entiende.pedido({ confirma: true }));
    const r = await cli.escribe('sí');
    assert.match(r.texto, /no están disponibles/);
    assert.doesNotMatch(r.texto, /transferencia por/i);
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0);
  });

  it('agotado después de que el cliente transfirió: se le avisa que el local lo contactará', async () => {
    const cli = E.clienteWhatsApp('593000000509');
    gemini.entiende(entiende.pedido({ items: [{ codigo: 'b1', cantidad: 1 }], tipoEntrega: 'retiro', nombre: 'Sofía' }));
    await cli.escribe('Un bolón para retirar');
    gemini.entiende(entiende.pedido({ confirma: true }));
    await cli.escribe('sí');
    await producto('b1', false);

    const r = await cli.enviaFoto(); // ya pagó
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0, 'no se crea un pedido imposible');
    assert.match(r.texto, /comprobante/i, 'reconoce que recibió el pago');
    assert.match(r.texto, /devoluci|contact|comunic/i, 'le indica qué pasará con su dinero');
  });
});
