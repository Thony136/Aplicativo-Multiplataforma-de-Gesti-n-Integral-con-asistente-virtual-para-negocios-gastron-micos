// Escenarios: el cliente escribe mensajes incompletos o que el asistente no puede leer.
// El asistente debe pedir lo que falta y NO registrar nada hasta tener todos los datos.
const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../apoyo/entorno');

const { entiende, gemini } = E;

describe('Mensajes incompletos', () => {
  before(E.prepararEntorno);
  after(E.cerrarEntorno);
  beforeEach(E.antesDeCadaPrueba);
  afterEach(E.despuesDeCadaPrueba);

  it('reserva sin personas, fecha ni hora: pide los datos y no reserva', async () => {
    const ana = E.clienteWhatsApp('593000000101');
    gemini.entiende(entiende.reserva({
      nombre: 'Ana', falta: ['personas', 'fecha', 'hora'],
      texto: '¡Claro, Ana! ¿Para cuántas personas, qué día y a qué hora?',
    }));
    const r = await ana.escribe('Quiero reservar una mesa, soy Ana');

    assert.match(r.texto, /personas/i);
    assert.equal((await E.reservasDe(ana.telefono)).length, 0, 'no debe crear la reserva');
  });

  it('reserva completada en varios mensajes: se registra una sola vez al tener todo', async () => {
    const ana = E.clienteWhatsApp('593000000102');
    const fecha = E.fechaEn(30);

    gemini.entiende(entiende.reserva({ nombre: 'Ana', falta: ['personas', 'fecha', 'hora'], texto: '¿Para cuántas personas y cuándo?' }));
    await ana.escribe('Hola, quiero reservar. Soy Ana');
    assert.equal((await E.reservasDe(ana.telefono)).length, 0);

    gemini.entiende(entiende.reserva({ nombre: 'Ana', personas: 3, falta: ['fecha', 'hora'], texto: '¿Qué día y a qué hora?' }));
    await ana.escribe('Somos 3');
    assert.equal((await E.reservasDe(ana.telefono)).length, 0);

    gemini.entiende(entiende.reserva({ nombre: 'Ana', personas: 3, fecha, hora: '19:30' }));
    const r = await ana.escribe('El sábado a las 7 y media de la noche');

    const reservas = await E.reservasDe(ana.telefono);
    assert.equal(reservas.length, 1);
    assert.equal(reservas[0].fecha_hora, `${fecha} 19:30`);
    assert.equal(reservas[0].personas, 3);
    assert.match(r.texto, /quedó confirmada en la mesa \d+/);
  });

  it('pedido sin forma de entrega: ofrece Retiro / Domicilio y no crea el pedido', async () => {
    const luis = E.clienteWhatsApp('593000000103');
    gemini.entiende(entiende.pedido({ items: [{ codigo: 'b1', cantidad: 2 }], nombre: 'Luis' }));
    const r = await luis.escribe('Quiero 2 bolones sencillos, soy Luis');

    assert.deepEqual(r.opciones.map((o) => o.id), ['entrega:retiro', 'entrega:domicilio']);
    assert.equal((await E.pedidosDe(luis.telefono)).length, 0);
  });

  it('pedido sin nombre: pregunta a nombre de quién y conserva el carrito', async () => {
    const cli = E.clienteWhatsApp('593000000104');
    gemini.entiende(entiende.pedido({ items: [{ codigo: 'b1', cantidad: 1 }], tipoEntrega: 'retiro' }));
    const r = await cli.escribe('Un bolón sencillo para retirar');
    assert.match(r.texto, /nombre/i);

    // Solo da el nombre: el carrito anterior se mantiene y llega el resumen con el total
    gemini.entiende(entiende.pedido({ nombre: 'Marta' }));
    const r2 = await cli.escribe('Marta');
    assert.match(r2.texto, /Total/i);
    assert.match(r2.texto, /Bolón Sencillo/);
    assert.deepEqual(r2.opciones.map((o) => o.id), ['confirmar', 'menu', 'cancelar']);
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0, 'aún no confirma: no hay pedido');
  });

  it('"sí" sin un resumen previo no crea ningún pedido', async () => {
    const cli = E.clienteWhatsApp('593000000105');
    gemini.entiende(entiende.otro('¡Hola! ¿En qué te ayudo? Puedes pedir o reservar.'));
    await cli.escribe('sí');
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0);
  });

  it('cantidad escrita como número mientras elige en el menú', async () => {
    const cli = E.clienteWhatsApp('593000000106');
    await cli.toca('prod:beb1', 'Café'); // producto sin variantes: pide la cantidad
    const r = await cli.escribe('3');

    assert.equal(gemini.llamadas.length, 0, 'el menú no usa Gemini');
    assert.match(r.texto, /Agregado: 3× Café/);
  });

  it('sticker o audio: responde que solo entiende texto, sin llamar a Gemini', async () => {
    const cli = E.clienteWhatsApp('593000000107');
    const r1 = await cli.enviaSticker();
    const r2 = await cli.enviaAudio();

    assert.equal(gemini.llamadas.length, 0, 'no debe gastar una consulta a Gemini en un mensaje vacío');
    for (const r of [r1, r2]) {
      assert.ok(r.texto, 'debe responder algo al cliente');
      assert.match(r.texto, /texto/i);
    }
  });

  it('foto sin un pedido esperando pago: lo indica y no crea nada', async () => {
    const cli = E.clienteWhatsApp('593000000108');
    const r = await cli.enviaFoto();
    assert.match(r.texto, /No tienes un pedido esperando pago/);
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0);
  });

  it('aviso de estado de Meta (leído/entregado) sin mensaje: se ignora', async () => {
    const r = await E.eventoDeEstado();
    assert.equal(r.estado, 200, 'Meta siempre recibe 200');
    assert.equal(r.respuestas.length, 0);
    assert.equal(gemini.llamadas.length, 0);
  });

  it('Meta reenvía el mismo mensaje: se responde una sola vez', async () => {
    const cli = E.clienteWhatsApp('593000000109');
    const mensaje = { id: 'wamid.repetido.109', type: 'text', text: { body: 'Hola' } };
    gemini.entiende(entiende.otro('¡Hola! ¿En qué te ayudo?'));
    const r1 = await cli.reenvia(mensaje);
    const r2 = await cli.reenvia(mensaje);

    assert.equal(r1.respuestas.length, 1);
    assert.equal(r2.respuestas.length, 0, 'el reintento de Meta no se procesa otra vez');
  });
});
