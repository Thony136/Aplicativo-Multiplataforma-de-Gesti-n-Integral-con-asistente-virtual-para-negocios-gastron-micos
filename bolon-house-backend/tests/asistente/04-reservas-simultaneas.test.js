// Escenarios: varios clientes reservan el mismo horario a la vez.
// Nunca debe asignarse la misma mesa dos veces en horarios que se cruzan.
const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { Pool } = require('pg');
const E = require('../apoyo/entorno');

const { entiende, gemini } = E;
const WA = require(path.join(E.RAIZ, 'models', 'whatsappRepo'));

const reservar = (cli, { nombre, personas = 2, fecha, hora }) => {
  gemini.entiende(entiende.reserva({ nombre, personas, fecha, hora }));
  return cli.escribe(`Reserva para ${personas} el ${fecha} a las ${hora}, soy ${nombre}`);
};

describe('Reservas simultáneas', () => {
  before(E.prepararEntorno);
  after(E.cerrarEntorno);
  beforeEach(E.antesDeCadaPrueba);
  afterEach(E.despuesDeCadaPrueba);

  it('dos clientes piden el mismo horario: reciben mesas distintas', async () => {
    const fecha = E.fechaEn(40);
    const a = E.clienteWhatsApp('593000000401');
    const b = E.clienteWhatsApp('593000000402');
    await reservar(a, { nombre: 'Ana', fecha, hora: '20:00' });
    await reservar(b, { nombre: 'Beto', fecha, hora: '20:00' });

    const [ra] = await E.reservasDe(a.telefono);
    const [rb] = await E.reservasDe(b.telefono);
    assert.ok(ra && rb, 'ambos deben tener reserva');
    assert.notEqual(ra.mesa, rb.mesa);
  });

  it('más clientes que mesas en el mismo horario: se llenan todas y el siguiente recibe "sin mesas"', async () => {
    const fecha = E.fechaEn(41);
    const mesas = await E.mesasActivas();
    const asignadas = [];
    for (let i = 0; i < mesas.length; i++) {
      const cli = E.clienteWhatsApp(`5930000004${String(10 + i).padStart(2, '0')}`);
      await reservar(cli, { nombre: `Cliente ${i + 1}`, fecha, hora: '13:00' });
      asignadas.push((await E.reservasDe(cli.telefono))[0].mesa);
    }
    assert.equal(new Set(asignadas).size, mesas.length, 'cada cliente en una mesa diferente');

    const ultimo = E.clienteWhatsApp('593000000499');
    const r = await reservar(ultimo, { nombre: 'Último', fecha, hora: '13:30' }); // se cruza con 13:00-14:30
    assert.match(r.texto, /no tenemos mesas disponibles/);
    assert.equal((await E.reservasDe(ultimo.telefono)).length, 0);
  });

  it('otro cliente gana la mesa justo entre buscarla y reservarla: se asigna la siguiente libre', async () => {
    const fecha = E.fechaEn(42);
    const cli = E.clienteWhatsApp('593000000403');
    let mesaGanada = null;

    // Justo despues de que el asistente encuentra las mesas libres, "otro cliente" reserva la primera
    E.interceptar(
      (sql) => sql.includes('FROM TB_M_mesa m') && sql.includes('NOT EXISTS'),
      async (resultado) => {
        mesaGanada = resultado.rows[0].numero;
        await E.ocuparMesa(mesaGanada, `${fecha} 19:00`, { telefono: '593000000404', nombre: 'Rápido' });
      }
    );
    const r = await reservar(cli, { nombre: 'Lento', fecha, hora: '19:00' });

    const [reserva] = await E.reservasDe(cli.telefono);
    assert.ok(mesaGanada, 'la intercepción debe haberse ejecutado');
    assert.ok(reserva, 'el cliente igual obtiene una mesa');
    assert.notEqual(reserva.mesa, mesaGanada, 'no se le asigna la mesa que ganó el otro');
    assert.match(r.texto, new RegExp(`mesa ${reserva.mesa}`));
    assert.ok(!E.errores.some((e) => /23P01|exclusion/i.test(e)), 'el conflicto no debe llegar como error');
  });

  it('el mismo cliente repite la reserva: no se le asignan dos mesas', async () => {
    const fecha = E.fechaEn(43);
    const cli = E.clienteWhatsApp('593000000405');
    await reservar(cli, { nombre: 'Doble', fecha, hora: '20:00' });
    const r = await reservar(cli, { nombre: 'Doble', fecha, hora: '20:00' });

    assert.equal((await E.reservasDe(cli.telefono)).length, 1, 'solo una reserva para el mismo horario');
    assert.match(r.texto, /Ya tienes una reserva/);
  });
});

// Concurrencia REAL: dos conexiones distintas a PostgreSQL reservando a la vez.
// Ninguna transaccion se confirma (ambas se revierten): no queda ningun dato.
describe('Reservas simultáneas en dos conexiones reales', () => {
  let pool;
  before(() => { pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 }); });
  after(() => pool.end());

  it('la segunda reserva espera a la primera y nunca obtiene la misma mesa mientras la otra la tiene', async () => {
    const fechaHora = `${E.fechaEn(44)} 21:00`;
    const a = await pool.connect();
    const b = await pool.connect();
    try {
      await a.query('BEGIN');
      await b.query('BEGIN');
      await b.query("SET LOCAL lock_timeout = '5s'");

      const ra = await WA.reservarMesa({ idConversacion: null, nombreCliente: 'A', telefono: '593000000406', personas: 2, fechaHora }, a);
      assert.ok(ra.mesa, 'la primera conexión obtiene mesa');

      // B no ve la reserva de A (sin confirmar), intenta la misma mesa y debe QUEDAR ESPERANDO
      let terminoB = false;
      const promesaB = WA.reservarMesa({ idConversacion: null, nombreCliente: 'B', telefono: '593000000407', personas: 2, fechaHora }, b)
        .finally(() => { terminoB = true; });
      await new Promise((ok) => setTimeout(ok, 700));
      assert.equal(terminoB, false, 'B debe esperar: la base no deja reservar la misma mesa a la vez');

      // A se arrepiente (ROLLBACK): recien entonces B obtiene la mesa
      await a.query('ROLLBACK');
      const rb = await promesaB;
      assert.equal(rb.mesa, ra.mesa, 'liberada la mesa, B la obtiene');
    } finally {
      await a.query('ROLLBACK').catch(() => {});
      await b.query('ROLLBACK').catch(() => {});
      a.release();
      b.release();
    }
  });
});
