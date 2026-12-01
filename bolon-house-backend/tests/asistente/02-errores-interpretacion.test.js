// Escenarios: la IA (Gemini) entiende mal, inventa datos, confirma sin permiso o no responde.
// El sistema no debe registrar ni confirmar nada que no ocurrio, y siempre debe contestar.
const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../apoyo/entorno');

const { entiende, gemini } = E;

// Lleva un pedido hasta el resumen con el total (Gemini entendio todo bien)
async function hastaElResumen(cli, items = [{ codigo: 'b1', cantidad: 2 }]) {
  gemini.entiende(entiende.pedido({ items, tipoEntrega: 'retiro', nombre: 'Carla' }));
  const r = await cli.escribe('2 bolones sencillos para retirar, soy Carla');
  assert.match(r.texto, /Total/);
  return r;
}

describe('Errores de interpretación', () => {
  before(E.prepararEntorno);
  after(E.cerrarEntorno);
  beforeEach(E.antesDeCadaPrueba);
  afterEach(E.despuesDeCadaPrueba);

  it('Gemini falla (cuota agotada o sin conexión): el cliente recibe una disculpa, no silencio', async () => {
    const cli = E.clienteWhatsApp('593000000201');
    const error = new Error('[429 Too Many Requests] Quota exceeded (simulado)');
    gemini.entiende(error);
    const r = await cli.escribe('Hola, quiero pedir');

    assert.ok(r.texto, 'el cliente debe recibir una respuesta');
    assert.match(r.texto, /menú/i, 'debe ofrecer el menú, que funciona sin la IA');
  });

  it('producto inexistente (código inventado por la IA): avisa y no lo cobra', async () => {
    const cli = E.clienteWhatsApp('593000000202');
    gemini.entiende(entiende.pedido({ items: [{ codigo: 'pizza99', cantidad: 1 }], tipoEntrega: 'retiro', nombre: 'Carla' }));
    const r = await cli.escribe('Quiero una pizza hawaiana para retirar');

    assert.match(r.texto, /no están disponibles/);
    assert.doesNotMatch(r.texto, /Total/, 'no debe armar un resumen con un producto que no existe');
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0);
  });

  it('cantidades absurdas: se limitan a un máximo razonable', async () => {
    const cli = E.clienteWhatsApp('593000000203');
    gemini.entiende(entiende.pedido({ items: [{ codigo: 'b1', cantidad: 5000 }], tipoEntrega: 'retiro', nombre: 'Carla' }));
    const r = await cli.escribe('Quiero 5000 bolones');
    const cantidad = Number((r.texto.match(/(\d+)\s*×\s*Bolón Sencillo/) || [])[1]);
    assert.ok(cantidad >= 1 && cantidad <= 50, `cantidad en el resumen: ${cantidad}`);
  });

  it('la IA dice "confirmado" sin que el cliente vea el resumen: no se crea el pedido', async () => {
    const cli = E.clienteWhatsApp('593000000204');
    gemini.entiende(entiende.pedido({ items: [{ codigo: 'b1', cantidad: 1 }], tipoEntrega: 'retiro', nombre: 'Carla', confirma: true }));
    const r = await cli.escribe('un bolón para retirar, soy Carla, confirmado');

    assert.match(r.texto, /Total/, 'primero debe mostrarse el resumen con el total');
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0);
  });

  it('la IA redacta una confirmación falsa cuando faltan datos del pedido: no llega al cliente', async () => {
    const cli = E.clienteWhatsApp('593000000205');
    gemini.entiende(entiende.pedido({
      items: [{ codigo: 'b1', cantidad: 1 }], nombre: 'Carla',
      texto: '¡Listo, Carla! Tu pedido quedó confirmado y ya pasó a cocina.',
    }));
    const r = await cli.escribe('Un bolón, soy Carla');

    assert.doesNotMatch(r.texto, /confirmado|pasó a cocina/i, 'el cliente no puede recibir una confirmación falsa');
    assert.deepEqual(r.opciones.map((o) => o.id), ['entrega:retiro', 'entrega:domicilio']);
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0);
  });

  it('la IA redacta una reserva confirmada con datos incompletos: no llega al cliente', async () => {
    const cli = E.clienteWhatsApp('593000000206');
    gemini.entiende(entiende.reserva({
      nombre: 'Pedro', personas: 2, hora: '20:00', falta: ['fecha'],
      texto: '¡Perfecto, Pedro! Tu reserva quedó confirmada. ¡Te esperamos!',
    }));
    const r = await cli.escribe('Reserva para 2 a las 8, soy Pedro');

    assert.doesNotMatch(r.texto, /confirmad|te esperamos/i, 'no hay reserva: no se puede decir que está confirmada');
    assert.match(r.texto, /fecha|día/i, 'debe pedir el dato que falta');
    assert.equal((await E.reservasDe(cli.telefono)).length, 0);
  });

  it('fecha u hora en formato inválido: no se reserva', async () => {
    const cli = E.clienteWhatsApp('593000000207');
    gemini.entiende(entiende.reserva({ nombre: 'Pedro', personas: 2, fecha: 'mañana', hora: '8pm', texto: '¿Me confirmas la fecha y la hora?' }));
    await cli.escribe('Reserva para mañana a las 8pm, somos 2, Pedro');
    assert.equal((await E.reservasDe(cli.telefono)).length, 0);
  });

  it('fecha que ya pasó: lo indica y no reserva', async () => {
    const cli = E.clienteWhatsApp('593000000208');
    gemini.entiende(entiende.reserva({ nombre: 'Pedro', personas: 2, fecha: E.fechaEn(-2), hora: '20:00' }));
    const r = await cli.escribe('Reserva para el lunes pasado');
    assert.match(r.texto, /ya pasó/);
    assert.equal((await E.reservasDe(cli.telefono)).length, 0);
  });

  it('"Sí" con tilde y mayúscula confirma aunque la IA no lo marque', async () => {
    const cli = E.clienteWhatsApp('593000000209');
    await hastaElResumen(cli);
    gemini.entiende(entiende.otro('¡Genial!')); // la IA no marca confirma
    const r = await cli.escribe('Sí');

    assert.match(r.texto, /transferencia/i, 'tras confirmar se piden los datos de la transferencia');
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0, 'el pedido se crea recién con el comprobante');
  });

  it('el cliente cambia el pedido justo antes de confirmar: se reenvía el resumen, no se confirma el anterior', async () => {
    const cli = E.clienteWhatsApp('593000000210');
    await hastaElResumen(cli);
    gemini.entiende(entiende.pedido({ items: [{ codigo: 'b1', cantidad: 2 }, { codigo: 'beb1', cantidad: 1 }], confirma: true }));
    const r = await cli.escribe('Agrégale un café y confirmo');

    assert.match(r.texto, /Café/);
    assert.match(r.texto, /Total/, 'resumen nuevo con el café');
    assert.doesNotMatch(r.texto, /transferencia por/i, 'no debe pedir el pago de un resumen que el cliente no vio');
  });

  it('la IA devuelve el carrito vacío a mitad del pedido: no se pierde lo que ya pidió', async () => {
    const cli = E.clienteWhatsApp('593000000211');
    await hastaElResumen(cli);
    gemini.entiende(entiende.pedido({ items: [] }));
    const r = await cli.escribe('¿cuánto era?');
    assert.match(r.texto, /2× Bolón Sencillo/);
  });

  it('flujo completo correcto: resumen → sí → comprobante → pedido en cocina por transferencia', async () => {
    const cli = E.clienteWhatsApp('593000000212');
    await hastaElResumen(cli);
    gemini.entiende(entiende.pedido({ confirma: true }));
    await cli.escribe('sí');
    const r = await cli.enviaFoto();

    const pedidos = await E.pedidosDe(cli.telefono);
    assert.equal(pedidos.length, 1);
    assert.equal(pedidos[0].estado, 'pendiente');
    assert.equal(pedidos[0].metodo_pago_previsto, 'transferencia');
    assert.match(pedidos[0].cliente, /^Carla \(0212\)$/, 'nombre con los 4 últimos dígitos');
    assert.deepEqual(E.comprobantes.guardados, [pedidos[0].id_pedido]);
    assert.match(r.texto, /comprobante/i);
    assert.doesNotMatch(r.texto, new RegExp(`#${pedidos[0].numero}\\b`), 'el número interno de pedido no se muestra');
  });

  it('el comprobante no se puede descargar de Meta: se pide reenviarlo y no se crea el pedido', async () => {
    const cli = E.clienteWhatsApp('593000000213');
    await hastaElResumen(cli);
    gemini.entiende(entiende.pedido({ confirma: true }));
    await cli.escribe('sí');
    E.comprobantes.fallarDescarga = true;
    const r = await cli.enviaFoto();

    assert.match(r.texto, /No pudimos abrir el archivo/);
    assert.equal((await E.pedidosDe(cli.telefono)).length, 0);
  });

  it('Meta rechaza el mensaje con botones: se reenvía como texto', async () => {
    const cli = E.clienteWhatsApp('593000000214');
    E.meta.rechazarInteractivos = true;
    const r = await cli.escribe('menú');
    assert.equal(r.ultima.tipo, 'texto');
    assert.match(r.texto, /categoría/i);
  });
});
