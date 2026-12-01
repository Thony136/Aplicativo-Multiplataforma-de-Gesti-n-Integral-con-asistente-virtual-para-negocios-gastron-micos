// Entorno de prueba del asistente virtual de WhatsApp.
//
//  - Base de datos REAL, pero todo ocurre dentro de una transaccion que se revierte al final:
//    cada archivo de prueba abre una transaccion y cada prueba un SAVEPOINT. No queda ningun
//    dato (pedidos, reservas, mensajes ni auditoria). El numero de pedido (seq_pedido) se
//    restaura al terminar.
//  - Meta (WhatsApp) simulado: no se envia ningun mensaje real; las respuestas se guardan en
//    memoria para revisarlas.
//  - Gemini simulado: cada prueba indica que "entendio" la IA. Asi se prueban tambien las
//    interpretaciones erroneas, sin gastar la cuota diaria y con resultados repetibles.
//
// Importante: este modulo debe cargarse ANTES que el controlador (reemplaza los servicios en
// require.cache). Usar siempre prepararEntorno() en before() y cerrarEntorno() en after().
const path = require('path');

const RAIZ = path.join(__dirname, '..', '..');
require('dotenv').config({ path: path.join(RAIZ, '.env') });

const db = require(path.join(RAIZ, 'config', 'db'));

// ---------------------------------------------------------------------------------------------
// Meta (WhatsApp Cloud API) simulado
// ---------------------------------------------------------------------------------------------
const meta = {
  enviados: [], // { numero, tipo: 'texto'|'interactivo'|'documento', texto, opciones }
  rechazarInteractivos: false,
  fallarEnvios: false, // true: Meta no responde; un numero: Meta rechaza con ese codigo de error
};
let contadorMeta = 0;
const idMeta = () => `wamid.prueba.${++contadorMeta}`;

// Textos de las opciones de un mensaje interactivo (botones o filas de una lista)
const opcionesDe = (interactivo) => {
  if (interactivo.type === 'button') return interactivo.action.buttons.map((b) => ({ id: b.reply.id, titulo: b.reply.title }));
  return interactivo.action.sections.flatMap((s) => s.rows.map((r) => ({ id: r.id, titulo: r.title })));
};

// Error como lo entrega axios: con codigo (por ejemplo 131047, fuera de la ventana de 24 h)
const errorMeta = (codigo) => {
  if (typeof codigo !== 'number') return new Error('Meta no disponible (simulado)');
  const e = new Error(`Meta rechazo el mensaje (simulado ${codigo})`);
  e.response = { data: { error: { code: codigo, message: `Error ${codigo} (simulado)` } } };
  return e;
};

const metaSimulado = {
  async enviarWhatsApp(numero, texto) {
    if (meta.fallarEnvios) throw errorMeta(meta.fallarEnvios);
    meta.enviados.push({ numero, tipo: 'texto', texto });
    return idMeta();
  },
  async enviarInteractivo(numero, interactivo) {
    if (meta.fallarEnvios) throw new Error('Meta no disponible (simulado)');
    if (meta.rechazarInteractivos) {
      const e = new Error('Interactivo rechazado (simulado)');
      e.response = { data: { error: { message: 'Invalid parameter (simulado)' } } };
      throw e;
    }
    meta.enviados.push({ numero, tipo: 'interactivo', texto: interactivo.body.text, opciones: opcionesDe(interactivo) });
    return idMeta();
  },
  async enviarDocumentoWhatsApp(numero, _buffer, nombreArchivo) {
    meta.enviados.push({ numero, tipo: 'documento', texto: nombreArchivo });
    return idMeta();
  },
  async mostrarEscribiendo() {},
};

// ---------------------------------------------------------------------------------------------
// Gemini simulado: cola de interpretaciones preparadas por la prueba
// ---------------------------------------------------------------------------------------------
const BASE_GEMINI = {
  intencion: 'otro',
  nombre: null,
  personas: null,
  fecha: null,
  hora: null,
  faltaInformacion: [],
  pedido: null,
  respuestaParaElCliente: 'Hola, ¿en qué te puedo ayudar?',
};
const gemini = {
  cola: [],
  llamadas: [], // { mensaje, contexto }
  // Lo que "entendera" Gemini en el proximo mensaje (objeto, Error para simular una falla,
  // o funcion (mensaje, contexto) => objeto)
  entiende(resultado) {
    gemini.cola.push(resultado);
  },
};
const geminiSimulado = {
  async interpretarMensaje(mensaje, _historial, contexto) {
    gemini.llamadas.push({ mensaje, contexto });
    const r = gemini.cola.shift();
    if (r === undefined) throw new Error(`Prueba mal armada: Gemini no tiene interpretacion para "${mensaje}"`);
    if (r instanceof Error) throw r;
    const valor = typeof r === 'function' ? r(mensaje, contexto) : r;
    return { ...BASE_GEMINI, ...valor };
  },
};

// Atajos para armar lo que entiende Gemini
const entiende = {
  pedido: ({ items = [], tipoEntrega = null, nombre = null, confirma = false, cancela = false, texto = '' } = {}) => ({
    intencion: 'pedir',
    nombre,
    pedido: { items, tipoEntrega, direccion: null, confirma, cancela },
    respuestaParaElCliente: texto,
  }),
  reserva: ({ nombre = null, personas = null, fecha = null, hora = null, falta = [], texto = '' } = {}) => ({
    intencion: 'reservar',
    nombre,
    personas,
    fecha,
    hora,
    faltaInformacion: falta,
    respuestaParaElCliente: texto,
  }),
  cancelacion: ({ nombre = null, fecha = null, hora = null, texto = 'Claro, reviso tu reserva.' } = {}) => ({
    intencion: 'cancelar',
    nombre,
    fecha,
    hora,
    respuestaParaElCliente: texto,
  }),
  otro: (texto) => ({ intencion: 'otro', respuestaParaElCliente: texto }),
};

// ---------------------------------------------------------------------------------------------
// Reemplazo de modulos en require.cache (antes de cargar el controlador)
// ---------------------------------------------------------------------------------------------
const simular = (relativo, exportaciones) => {
  const ruta = require.resolve(path.join(RAIZ, relativo));
  require.cache[ruta] = { id: ruta, filename: ruta, loaded: true, exports: exportaciones, children: [], paths: [] };
};
simular('services/metaWhatsappService.js', metaSimulado);
simular('services/geminiService.js', geminiSimulado);

// Comprobantes de transferencia: no se descargan de Meta ni se escriben en uploads/
const PT = require(path.join(RAIZ, 'services', 'pagoTransferencia'));
const comprobantes = { guardados: [], fallarDescarga: false };
PT.descargarMedia = async () => {
  if (comprobantes.fallarDescarga) throw new Error('No se pudo descargar (simulado)');
  return { datos: Buffer.from('comprobante de prueba'), extension: 'jpg' };
};
PT.guardarComprobante = (idPedido) => comprobantes.guardados.push(Number(idPedido));

// ---------------------------------------------------------------------------------------------
// Transaccion de prueba: todas las consultas usan UNA conexion dentro de una transaccion.
// conTransaccion (BEGIN/COMMIT/ROLLBACK) se convierte en SAVEPOINTs dentro de ella.
// ---------------------------------------------------------------------------------------------
const original = { query: db.pool.query.bind(db.pool), connect: db.pool.connect.bind(db.pool) };
let cliente = null;

// Intercepcion de consultas (dentro de transacciones del codigo probado): permite simular que
// otro cliente actua JUSTO entre dos consultas, por ejemplo entre buscar una mesa libre y reservarla.
// interceptar(condicion(sql), accion(resultado, consultar)): la accion se ejecuta una vez.
const intercepciones = [];
function interceptar(condicion, accion) {
  intercepciones.push({ condicion, accion });
}
async function ejecutarConIntercepcion(texto, valores) {
  const resultado = await cliente.query(texto, valores);
  const i = intercepciones.findIndex((x) => typeof texto === 'string' && x.condicion(texto));
  if (i >= 0) {
    const [{ accion }] = intercepciones.splice(i, 1);
    await accion(resultado, (sql, v) => cliente.query(sql, v).then((r) => r.rows));
  }
  return resultado;
}
let secuenciaInicial = null;
let consolaOriginal = null;
const errores = []; // console.error del codigo probado (para detectar fallas silenciosas)

async function prepararEntorno() {
  cliente = await original.connect();
  const { rows } = await cliente.query('SELECT last_value, is_called FROM seq_pedido');
  secuenciaInicial = rows[0];
  await cliente.query('BEGIN');

  let nivel = 0;
  const clienteAnidado = {
    query(texto, valores) {
      const sql = typeof texto === 'string' ? texto.trim().toUpperCase() : '';
      if (sql === 'BEGIN') return cliente.query(`SAVEPOINT tx_${++nivel}`);
      if (sql === 'COMMIT') return cliente.query(`RELEASE SAVEPOINT tx_${nivel--}`);
      if (sql === 'ROLLBACK') {
        const n = nivel--;
        return cliente.query(`ROLLBACK TO SAVEPOINT tx_${n}`).then(() => cliente.query(`RELEASE SAVEPOINT tx_${n}`));
      }
      return ejecutarConIntercepcion(texto, valores);
    },
    release() {},
  };
  db.pool.query = (texto, valores) => cliente.query(texto, valores);
  db.pool.connect = async () => clienteAnidado;

  // El codigo probado escribe en consola; se silencia y se guardan los errores
  consolaOriginal = { log: console.log, error: console.error };
  console.log = () => {};
  console.error = (...a) => errores.push(a.map(String).join(' '));
}

async function cerrarEntorno() {
  if (consolaOriginal) Object.assign(console, consolaOriginal);
  if (cliente) {
    await cliente.query('ROLLBACK');
    // Las secuencias no se revierten: el proximo numero de pedido vuelve a ser el que era
    // (o el siguiente al mayor existente, si mientras tanto el local registro pedidos reales)
    await cliente.query(
      `SELECT setval('seq_pedido', GREATEST($1::bigint, COALESCE((SELECT max(numero) FROM TB_T_pedido), 0), 1),
                     $2::boolean OR EXISTS (SELECT 1 FROM TB_T_pedido))`,
      [secuenciaInicial.last_value, secuenciaInicial.is_called]
    );
    cliente.release();
    cliente = null;
  }
  db.pool.query = original.query;
  db.pool.connect = original.connect;
  await db.pool.end();
}

// Cada prueba empieza limpia y deshace sus cambios al terminar
async function antesDeCadaPrueba() {
  await cliente.query('SAVEPOINT prueba');
  meta.enviados.length = 0;
  meta.rechazarInteractivos = false;
  meta.fallarEnvios = false;
  gemini.cola.length = 0;
  gemini.llamadas.length = 0;
  comprobantes.guardados.length = 0;
  comprobantes.fallarDescarga = false;
  errores.length = 0;
  intercepciones.length = 0;
}
async function despuesDeCadaPrueba() {
  await cliente.query('ROLLBACK TO SAVEPOINT prueba');
  await cliente.query('RELEASE SAVEPOINT prueba');
  if (gemini.cola.length) {
    const pendientes = gemini.cola.length;
    gemini.cola.length = 0;
    throw new Error(`Prueba mal armada: quedaron ${pendientes} interpretacion(es) de Gemini sin usar`);
  }
}

const consultar = (sql, valores) => cliente.query(sql, valores).then((r) => r.rows);

// ---------------------------------------------------------------------------------------------
// Cliente de WhatsApp simulado: arma el mismo JSON que envia Meta al webhook
// ---------------------------------------------------------------------------------------------
const { recibirMensaje } = require(path.join(RAIZ, 'controllers', 'whatsappController'));

let contadorMensajes = 0;
async function webhook(mensaje) {
  const desde = meta.enviados.length;
  let estado = null;
  const res = { sendStatus: (s) => { estado = s; } };
  await recibirMensaje({ body: { entry: [{ changes: [{ value: mensaje ? { messages: [mensaje] } : { statuses: [{ status: 'read' }] } }] }] } }, res);
  return { estado, respuestas: meta.enviados.slice(desde) };
}

const nuevoId = () => `wamid.entrante.${process.pid}.${Date.now()}.${++contadorMensajes}`;

// Un cliente con su numero: escribe, toca opciones del menu y envia archivos
function clienteWhatsApp(telefono) {
  const enviar = async (mensaje) => {
    const r = await webhook({ from: telefono, id: mensaje.id || nuevoId(), ...mensaje });
    const ultima = r.respuestas[r.respuestas.length - 1] || null;
    return { ...r, texto: ultima ? ultima.texto : null, opciones: ultima ? ultima.opciones || [] : [], ultima };
  };
  return {
    telefono,
    escribe: (texto, extra = {}) => enviar({ type: 'text', text: { body: texto }, ...extra }),
    toca: (id, titulo = id) => enviar({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: titulo } } }),
    enviaFoto: () => enviar({ type: 'image', image: { id: 'media.prueba', mime_type: 'image/jpeg' } }),
    enviaSticker: () => enviar({ type: 'sticker', sticker: { id: 'sticker.prueba' } }),
    enviaAudio: () => enviar({ type: 'audio', audio: { id: 'audio.prueba' } }),
    reenvia: (mensaje) => enviar(mensaje), // mismo id: Meta reintentando el webhook
  };
}

// Evento sin mensaje (Meta avisa "leido", "entregado", etc.)
const eventoDeEstado = () => webhook(null);

// ---------------------------------------------------------------------------------------------
// Utilidades de datos
// ---------------------------------------------------------------------------------------------
// Fecha 'YYYY-MM-DD' dentro de N dias (hora de Ecuador)
const fechaEn = (dias) =>
  new Date(Date.now() + dias * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' });

const reservasDe = (telefono) =>
  consultar(
    `SELECT r.id_reserva, m.numero AS mesa, r.personas, r.estado, to_char(r.fecha_hora, 'YYYY-MM-DD HH24:MI') AS fecha_hora
       FROM TB_T_reservacion r JOIN TB_M_mesa m USING (id_mesa)
      WHERE r.telefono = $1 ORDER BY r.id_reserva`,
    [telefono]
  );

const pedidosDe = (telefono) =>
  consultar(
    `SELECT id_pedido, numero, estado, tipo_pedido, total, metodo_pago_previsto, cliente
       FROM TB_T_pedido WHERE telefono_cliente = $1 ORDER BY id_pedido`,
    [telefono]
  );

// Reserva cargada directamente (para preparar escenarios de ocupacion)
const ocuparMesa = (numeroMesa, fechaHora, { telefono = '593000009999', personas = 2, nombre = 'Ocupada' } = {}) =>
  consultar(
    `INSERT INTO TB_T_reservacion (id_mesa, nombre_cliente, telefono, personas, fecha_hora, duracion_min)
     SELECT id_mesa, $2, $3, $4, $5, 90 FROM TB_M_mesa WHERE numero = $1`,
    [numeroMesa, nombre, telefono, personas, fechaHora]
  );

const mesasActivas = () => consultar('SELECT numero, capacidad FROM TB_M_mesa WHERE activa ORDER BY numero');

module.exports = {
  prepararEntorno,
  cerrarEntorno,
  antesDeCadaPrueba,
  despuesDeCadaPrueba,
  clienteWhatsApp,
  eventoDeEstado,
  entiende,
  gemini,
  meta,
  comprobantes,
  errores,
  consultar,
  fechaEn,
  reservasDe,
  pedidosDe,
  ocuparMesa,
  mesasActivas,
  interceptar,
  RAIZ,
};
