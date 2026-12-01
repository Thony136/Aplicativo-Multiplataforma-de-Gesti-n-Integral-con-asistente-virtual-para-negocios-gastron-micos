// Escenarios: el cliente cancela reservas y pedidos (en armado, confirmados o ya en cocina).
// La cancelacion debe ocurrir de verdad en la base y solo sobre lo que pertenece a ese numero.
const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../apoyo/entorno');

const { entiende, gemini } = E;

// Pedido de WhatsApp completo: resumen -> si -> comprobante (queda pendiente en cocina)
async function pedidoConfirmado(cli, nombre = 'Rosa') {
  gemini.entiende(entiende.pedido({ items: [{ codigo: 'b1', cantidad: 1 }], tipoEntrega: 'retiro', nombre }));
  await cli.escribe('Un bolón sencillo para retirar');
  gemini.entiende(entiende.pedido({ confirma: true }));
  await cli.escribe('sí');
  await cli.enviaFoto();
  const pedidos = await E.pedidosDe(cli.telefono);
  return pedidos[pedidos.length - 1];
}

describe('Cancelaciones', () => {
  before(E.prepararEntorno);
  after(E.cerrarEntorno);
  beforeEach(E.antesDeCadaPrueba);
  afterEach(E.despuesDeCadaPrueba);

  it('cancela su única reserva: queda cancelada en la base', async () => {
    const cli = E.clienteWhatsApp('593000000301');
    const fecha = E.fechaEn(20);
    await E.ocuparMesa(2, `${fecha} 13:00`, { telefono: cli.telefono, nombre: 'Rosa' });

    gemini.entiende(entiende.cancelacion({ nombre: 'Rosa', texto: '¡Listo! Ya cancelé tu reserva.' }));
    const r = await cli.escribe('Quiero cancelar mi reserva');

    const [reserva] = await E.reservasDe(cli.telefono);
    assert.equal(reserva.estado, 'cancelada');
    assert.match(r.texto, /Cancelamos tu reserva/);
  });

  it('varias reservas y no dice cuál: las lista y no cancela ninguna', async () => {
    const cli = E.clienteWhatsApp('593000000302');
    await E.ocuparMesa(1, `${E.fechaEn(20)} 13:00`, { telefono: cli.telefono });
    await E.ocuparMesa(1, `${E.fechaEn(21)} 20:00`, { telefono: cli.telefono });

    gemini.entiende(entiende.cancelacion());
    const r = await cli.escribe('Cancela mi reserva');

    assert.match(r.texto, /Tienes estas reservas vigentes/);
    assert.match(r.texto, /1\)[\s\S]*2\)/);
    assert.ok((await E.reservasDe(cli.telefono)).every((x) => x.estado === 'confirmada'));
  });

  it('varias reservas e indica la fecha: cancela solo esa', async () => {
    const cli = E.clienteWhatsApp('593000000303');
    const f1 = E.fechaEn(20);
    const f2 = E.fechaEn(21);
    await E.ocuparMesa(1, `${f1} 13:00`, { telefono: cli.telefono });
    await E.ocuparMesa(1, `${f2} 20:00`, { telefono: cli.telefono });

    gemini.entiende(entiende.cancelacion({ fecha: f2 }));
    await cli.escribe('Cancela la del sábado');

    const reservas = await E.reservasDe(cli.telefono);
    assert.equal(reservas.find((x) => x.fecha_hora.startsWith(f1)).estado, 'confirmada');
    assert.equal(reservas.find((x) => x.fecha_hora.startsWith(f2)).estado, 'cancelada');
  });

  it('quiere cancelar pero no tiene reservas ni pedidos: lo indica, aunque la IA diga lo contrario', async () => {
    const cli = E.clienteWhatsApp('593000000304');
    gemini.entiende(entiende.cancelacion({ texto: 'Tu reserva fue cancelada con éxito.' }));
    const r = await cli.escribe('Cancela mi reserva');
    assert.match(r.texto, /No encontramos reservas vigentes/);
  });

  it('no puede cancelar la reserva de otro número', async () => {
    const dueño = E.clienteWhatsApp('593000000305');
    const otro = E.clienteWhatsApp('593000000306');
    await E.ocuparMesa(3, `${E.fechaEn(20)} 13:00`, { telefono: dueño.telefono });

    gemini.entiende(entiende.cancelacion());
    await otro.escribe('Cancela la reserva de la mesa 3');

    assert.equal((await E.reservasDe(dueño.telefono))[0].estado, 'confirmada');
  });

  it('cancela un pedido que todavía estaba armando: se descarta sin crear nada', async () => {
    const cli = E.clienteWhatsApp('593000000307');
    gemini.entiende(entiende.pedido({ items: [{ codigo: 'b1', cantidad: 1 }], tipoEntrega: 'retiro', nombre: 'Rosa' }));
    await cli.escribe('Un bolón para retirar');
    const r = await cli.toca('cancelar', '❌ Cancelar');

    assert.match(r.texto, /descartamos el pedido/);
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0);
  });

  it('cancela mientras se esperaba la transferencia: no se crea el pedido', async () => {
    const cli = E.clienteWhatsApp('593000000308');
    gemini.entiende(entiende.pedido({ items: [{ codigo: 'b1', cantidad: 1 }], tipoEntrega: 'retiro', nombre: 'Rosa' }));
    await cli.escribe('Un bolón para retirar');
    gemini.entiende(entiende.pedido({ confirma: true }));
    const r1 = await cli.escribe('sí');
    assert.deepEqual(r1.opciones.map((o) => o.id), ['cancelar']);

    await cli.toca('cancelar', '❌ Cancelar pedido');
    const r2 = await cli.enviaFoto(); // ya no hay pedido esperando pago
    assert.match(r2.texto, /No tienes un pedido esperando pago/);
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0);
  });

  it('cancela un pedido confirmado que cocina aún no empieza: queda cancelado', async () => {
    const cli = E.clienteWhatsApp('593000000309');
    const pedido = await pedidoConfirmado(cli);
    assert.equal(pedido.estado, 'pendiente');

    gemini.entiende(entiende.pedido({ cancela: true, texto: 'Pedido cancelado' }));
    const r = await cli.escribe('Ya no quiero mi pedido, cancélalo');

    assert.equal((await E.pedidosDe(cli.telefono))[0].estado, 'cancelado');
    assert.match(r.texto, /fue cancelado y no se te cobrará/);
  });

  it('pedido que cocina ya está preparando: no se cancela por WhatsApp', async () => {
    const cli = E.clienteWhatsApp('593000000310');
    const pedido = await pedidoConfirmado(cli);
    await E.consultar("UPDATE TB_T_pedido SET estado = 'preparando' WHERE id_pedido = $1", [pedido.id_pedido]);

    gemini.entiende(entiende.pedido({ cancela: true, texto: 'Listo, tu pedido fue cancelado.' }));
    const r = await cli.escribe('Cancela mi pedido');

    assert.equal((await E.pedidosDe(cli.telefono))[0].estado, 'preparando');
    assert.match(r.texto, /no se puede cancelar por este medio/);
  });

  it('dos pedidos activos: pregunta cuál con botones y cancela solo el elegido', async () => {
    const cli = E.clienteWhatsApp('593000000311');
    const p1 = await pedidoConfirmado(cli, 'Rosa');
    const p2 = await pedidoConfirmado(cli, 'Rosa');

    gemini.entiende(entiende.pedido({ cancela: true }));
    const r = await cli.escribe('Cancela mi pedido');
    assert.equal(r.opciones.length, 2, 'un botón por pedido');
    assert.ok(r.opciones.every((o) => !o.titulo.includes('#')), 'los botones no muestran el número interno');

    await cli.toca(`cancelarpedido:${p2.id_pedido}`, r.opciones[1].titulo);
    const estados = Object.fromEntries((await E.pedidosDe(cli.telefono)).map((p) => [p.id_pedido, p.estado]));
    assert.equal(estados[p1.id_pedido], 'pendiente');
    assert.equal(estados[p2.id_pedido], 'cancelado');
  });

  it('no puede cancelar el pedido de otro número aunque use su id', async () => {
    const dueño = E.clienteWhatsApp('593000000312');
    const otro = E.clienteWhatsApp('593000000313');
    const pedido = await pedidoConfirmado(dueño);

    await otro.toca(`cancelarpedido:${pedido.id_pedido}`, 'Pedido');
    assert.equal((await E.pedidosDe(dueño.telefono))[0].estado, 'pendiente');
  });
});
