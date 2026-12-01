const WA = require('../models/whatsappRepo');
const Pedido = require('../models/pedidoRepo');
const PW = require('../services/pedidoWhatsapp');
const { conTransaccion } = require('../config/db');
const { datosNegocio } = require('../models/facturaRepo');
const { interpretarMensaje } = require('../services/geminiService');
const { enviarWhatsApp, enviarInteractivo, mostrarEscribiendo } = require('../services/metaWhatsappService');
const MI = require('../services/menuInteractivo');
const { estimar } = require('../utils/tiempoPedido');
const PT = require('../services/pagoTransferencia');

const MAX_HISTORIAL = 10;

// Meta llama esto UNA VEZ para verificar que el webhook es tuyo
const verificarWebhook = (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.META_VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
};

const fechaValida = (f) => typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f);
const horaValida = (h) => typeof h === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(h);

// Datos completos para reservar (mismo criterio que antes, con formato validado)
const datosReserva = (r) => {
  const personas = Number(r.personas);
  const completa =
    r.intencion === 'reservar' && r.nombre && Number.isInteger(personas) && personas >= 1 &&
    fechaValida(r.fecha) && horaValida(r.hora) &&
    (!Array.isArray(r.faltaInformacion) || r.faltaInformacion.length === 0);
  return completa ? { nombre: String(r.nombre).trim().slice(0, 150), personas, fechaHora: `${r.fecha} ${r.hora}` } : null;
};

const fechaLegible = (fecha, hora) => {
  const d = new Date(`${fecha}T${hora}:00`);
  return `${d.toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long' })} a las ${hora}`;
};

const describirReserva = (r) =>
  `${fechaLegible(r.fecha, r.hora)} (mesa ${r.mesa}, ${r.personas} persona(s))`;

// Textos que solo el sistema puede afirmar (algo quedo registrado, confirmado o en cocina).
// Si la IA los escribe cuando el sistema no registro nada, se reemplazan por una pregunta del
// sistema: el cliente nunca recibe una confirmacion falsa.
const AFIRMA_REGISTRO = /confirmad[oa]|registrad[oa]|reservad[oa]|agendad[oa]|cancelad[oa]|qued[oó] list[oa]|te esperamos|pas[oó] a cocina|en preparaci[oó]n|en camino/i;
const textoSeguro = (textoIA, alternativo) => (textoIA && !AFIRMA_REGISTRO.test(textoIA) ? textoIA : alternativo);

// "tu nombre, el número de personas y la hora"
const enumerar = (partes) =>
  partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0];

// Pregunta del sistema con los datos que faltan para reservar
const preguntaReserva = (r) => {
  const personas = Number(r.personas);
  const faltan = [
    !r.nombre && 'tu nombre',
    !(Number.isInteger(personas) && personas >= 1) && 'el número de personas',
    !fechaValida(r.fecha) && 'la fecha',
    !horaValida(r.hora) && 'la hora',
  ].filter(Boolean);
  return faltan.length
    ? `Con gusto te ayudo con tu reserva 🙂 Para registrarla necesito ${enumerar(faltan)}.`
    : '¿Me confirmas los datos de tu reserva: nombre, número de personas, fecha y hora?';
};

// Respuesta cuando la IA no esta disponible (cuota agotada, sin conexion): se ofrece el menu,
// que funciona sin la IA, en lugar de dejar al cliente sin respuesta.
const MENSAJE_FALLA_IA =
  'Disculpa, en este momento no pude entender tu mensaje 😕 Mientras tanto puedes hacer tu pedido con el *menú* 👇 o escribirme de nuevo en unos minutos.';

// Stickers, audios, ubicaciones, contactos...: no se envian a la IA (no hay texto que leer)
const MENSAJE_NO_SOPORTADO =
  'Por ahora solo puedo leer mensajes de *texto* 🙂 Escríbeme lo que necesitas o escribe *menú* para ver la carta.';

// Cancela la reserva vigente del cliente (por su numero de WhatsApp).
//  - Si indico fecha u hora, se filtra por ellas.
//  - Una sola coincidencia: se cancela. Varias: se pregunta cual. Ninguna: se avisa.
// Devuelve { cancelada, respuesta }.
const cancelarReservaCliente = (telefono, resultado) =>
  conTransaccion(null, async (client) => {
    const nombre = resultado.nombre ? `, ${String(resultado.nombre).trim()}` : '';
    const todas = await WA.reservasVigentes(telefono, {}, client);
    if (todas.length === 0) {
      return {
        cancelada: false,
        respuesta: `No encontramos reservas vigentes a este número de WhatsApp${nombre}. Si reservaste desde otro número, escríbenos desde ese número.`,
      };
    }

    const fecha = fechaValida(resultado.fecha) ? resultado.fecha : null;
    const hora = horaValida(resultado.hora) ? resultado.hora : null;
    const filtradas = fecha || hora ? await WA.reservasVigentes(telefono, { fecha, hora }, client) : todas;

    if (filtradas.length === 1) {
      const r = filtradas[0];
      if (await WA.cancelarReserva(r.id_reserva, telefono, client)) {
        console.log(`Reserva ${r.id_reserva} cancelada por WhatsApp`);
        return {
          cancelada: true,
          respuesta: `Listo${nombre}. Cancelamos tu reserva del ${describirReserva(r)}. ¡Esperamos verte pronto en Cavalero & Co.!`,
        };
      }
    }

    const lista = (filtradas.length > 1 ? filtradas : todas).map((r, i) => `${i + 1}) ${describirReserva(r)}`).join('\n');
    return {
      cancelada: false,
      respuesta: `Tienes estas reservas vigentes:\n${lista}\n¿Cuál deseas cancelar? Indícame la fecha y la hora.`,
    };
  });

// Nombre del cliente con los 4 ultimos digitos de su celular: "Guillermo (7058)".
// Ayuda a distinguir pedidos de clientes con el mismo nombre. Maximo 150 caracteres (columna cliente).
const nombreConTelefono = (nombre, telefono) => {
  const fin = String(telefono || '').replace(/\D/g, '').slice(-4);
  const limpio = String(nombre).trim();
  return fin ? `${limpio.slice(0, 150 - 7)} (${fin})` : limpio.slice(0, 150);
};

const ESTADO_TEXTO = { pendiente: 'pendiente', preparando: 'en preparación', listo: 'listo para entregar' };

// Como ve el cliente su pedido. El numero de pedido es interno del local y NO se muestra:
// se identifica por la hora, los productos y el total ("de las 08:52 p. m.: 1× Torta… — $14.66").
const horaCorta = (f) => new Date(f).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });
const describirPedido = (p) => `de las ${horaCorta(p.fecha_creacion)} (${p.productos} — $${Number(p.total).toFixed(2)})`;

// Cancela un pedido de WhatsApp ya confirmado (por el numero de celular del cliente). Solo se
// puede mientras cocina no lo empieza; si ya se esta preparando, se indica llamar al local.
// Si tiene varios pedidos activos se le muestran como botones para elegir (idPedido).
// La respuesta la arma el sistema para no confirmar algo que no ocurrio.
// Devuelve { cancelado, respuesta, salida? } o null si el cliente no tiene pedidos activos.
const cancelarPedidoCliente = (telefono, idPedido, nombre) =>
  conTransaccion(null, async (client) => {
    const activos = await Pedido.whatsappActivosDe(telefono, client);
    if (activos.length === 0) return null;
    const saludo = nombre ? `, ${String(nombre).trim()}` : '';

    const elegido = idPedido
      ? activos.find((p) => String(p.id_pedido) === String(idPedido))
      : activos.length === 1 ? activos[0] : null;
    if (!elegido) {
      const cuerpo = 'Tienes varios pedidos activos. ¿Cuál deseas cancelar? 👇';
      const opciones = activos.slice(0, 10).map((p) => ({
        id: `cancelarpedido:${p.id_pedido}`,
        // "10:17 p. m. · $5.18" (cabe en los 20 caracteres de un boton y distingue pedidos de la misma hora)
        title: `${horaCorta(p.fecha_creacion)} · $${Number(p.total).toFixed(2)}`.slice(0, 20),
        description: `${p.productos} — $${Number(p.total).toFixed(2)}`.slice(0, 72),
      }));
      const texto = `${cuerpo}\n\n${activos.map((p, i) => `${i + 1}) Pedido ${describirPedido(p)}`).join('\n')}`;
      const interactivo = opciones.length <= 3
        ? { type: 'button', body: { text: texto.slice(0, 1024) }, action: { buttons: opciones.map((o) => ({ type: 'reply', reply: { id: o.id, title: o.title.slice(0, 20) } })) } }
        : { type: 'list', body: { text: cuerpo }, action: { button: 'Ver pedidos', sections: [{ title: 'Pedidos activos', rows: opciones }] } };
      return { cancelado: false, respuesta: texto, salida: { texto, interactivo } };
    }

    if (elegido.estado !== 'pendiente') {
      const { telefono: tel } = await datosNegocio(client);
      return {
        cancelado: false,
        respuesta: `Lo sentimos${saludo}, tu pedido ${describirPedido(elegido)} ya está ${ESTADO_TEXTO[elegido.estado]} y no se puede cancelar por este medio.` +
          (tel ? ` Si necesitas ayuda, llámanos al ${tel}.` : ' Si necesitas ayuda, comunícate con el local.'),
      };
    }

    if (await Pedido.cancelarWhatsapp(elegido.id_pedido, client)) {
      console.log(`Pedido #${elegido.numero} cancelado por el cliente desde WhatsApp`);
      return {
        cancelado: true,
        respuesta: `Listo${saludo}. Tu pedido ${describirPedido(elegido)} fue cancelado y no se te cobrará nada. Si deseas pedir algo más, aquí estamos para ayudarte.`,
      };
    }
    return { cancelado: false, respuesta: 'No pudimos cancelar tu pedido en este momento. Por favor, intenta de nuevo o comunícate con el local.' };
  });

// Pedido por WhatsApp. Gemini entrega el carrito y los datos de entrega; el sistema calcula
// precios y total, envia el resumen y solo crea el pedido cuando el cliente confirma ESE resumen.
// pendiente: pedido aun sin confirmar guardado en la conversacion (contexto.pedido).
// Devuelve { respuesta, pendiente (nuevo o null), finalizar }.
// comprobante: { datos, extension } del comprobante de transferencia que envio el cliente (o undefined).
async function procesarPedido({ conversacion, telefono, resultado, pendiente, comprobante }) {
  const g = resultado.pedido || {};
  const nombre = resultado.nombre || conversacion.nombre_cliente || (pendiente && pendiente.nombre) || null;

  if (g.cancela) {
    // Pedido que aun se estaba armando (sin confirmar): solo se descarta
    if (pendiente && !g.idPedido) {
      return {
        respuesta: 'Listo, descartamos el pedido que estabas armando. Si deseas pedir algo más, aquí estamos para ayudarte.',
        pendiente: null,
        finalizar: false,
      };
    }
    // Pedido ya confirmado: se cancela de verdad en la base (idPedido: elegido con un boton)
    const r = await cancelarPedidoCliente(telefono, g.idPedido, nombre);
    return {
      respuesta: r ? r.respuesta : 'No encontramos pedidos activos a este número de WhatsApp. Si deseas hacer un pedido, dime qué te gustaría.',
      salida: r && r.salida,
      pendiente: null,
      finalizar: Boolean(r && r.cancelado),
    };
  }

  const datos = {
    // Si Gemini no devuelve productos se conserva el carrito en curso (no se borra por error)
    items: Array.isArray(g.items) && g.items.length ? g.items : (pendiente && pendiente.items) || [],
    tipoEntrega: ['retiro', 'domicilio'].includes(g.tipoEntrega) ? g.tipoEntrega : (pendiente && pendiente.tipoEntrega) || null,
    direccion: (g.direccion && String(g.direccion).trim()) || (pendiente && pendiente.direccion) || null,
    nombre,
  };
  const { lineas, items, noEncontrados } = await PW.armarLineas(datos.items);
  datos.items = items;
  // A domicilio no se pide direccion: un delivery la coordina con el cliente por telefono.
  // (La base exige una direccion en los pedidos a domicilio: se guarda este texto si no la dio.)
  if (datos.tipoEntrega === 'domicilio' && !datos.direccion) datos.direccion = PW.DIRECCION_POR_COORDINAR;
  const firma = JSON.stringify([items, datos.tipoEntrega]);

  // Aviso si pidio algo que no esta en la carta (o no esta disponible)
  const aviso = noEncontrados.length
    ? 'Algunos productos que mencionaste no están disponibles en este momento. '
    : '';

  // El cliente ya transfirio, pero algun producto se agoto mientras pagaba: el pedido no se puede
  // enviar a cocina. Se le dice que su pago fue recibido y que el local lo contactara.
  if (comprobante && pendiente && pendiente.esperandoPago && pendiente.firma !== firma) {
    const { telefono: tel } = await datosNegocio();
    console.error(`Comprobante recibido de ${telefono} por $${pendiente.montoPago} pero el pedido ya no está disponible: requiere devolución o cambio`);
    return {
      respuesta:
        `Recibimos tu comprobante 🧾${nombre ? `, ${String(nombre).trim()}` : ''}, pero lo sentimos: mientras realizabas la transferencia ` +
        'se agotó uno o más productos de tu pedido, así que no pudimos enviarlo a cocina. ' +
        `Comunícate con el local${tel ? ` al ${tel}` : ''} para coordinar la devolución de tu dinero o el cambio por otro producto.`,
      pendiente: null,
      finalizar: false,
    };
  }

  // Faltan datos: se usa la pregunta de Gemini, salvo que afirme algo que no ocurrio
  const falta = !lineas.length || !datos.tipoEntrega || !datos.nombre;
  if (falta) {
    let preguntaSistema;
    if (!lineas.length) preguntaSistema = '¿Qué te gustaría pedir?';
    else if (!datos.tipoEntrega) preguntaSistema = '¿Lo retiras en el local o te lo enviamos a domicilio?';
    else preguntaSistema = '¿A nombre de quién registramos el pedido?';
    const pregunta = textoSeguro(resultado.respuestaParaElCliente, preguntaSistema);
    return { respuesta: aviso + pregunta, pendiente: { ...datos, firma, resumenEnviado: false }, finalizar: false };
  }

  const totales = await PW.totalesDe(lineas);

  // Esperando la transferencia: el pedido se crea (y pasa a cocina) solo cuando el cliente
  // envia la foto o PDF del comprobante. Mientras tanto se le recuerdan los datos de la cuenta.
  if (pendiente && pendiente.esperandoPago && pendiente.firma === firma) {
    if (!comprobante) {
      return { respuesta: PT.textoRecordatorio(totales.total), pendiente, finalizar: false };
    }
    const creado = await conTransaccion(null, async (client) => {
      const estimacion = await estimar({ lineas, tipoPedido: datos.tipoEntrega }, client);
      const pedido = await Pedido.crearWhatsapp(
        {
          idConversacion: conversacion.id_conversacion,
          telefono,
          cliente: nombreConTelefono(datos.nombre, telefono),
          tipoEntrega: datos.tipoEntrega,
          direccion: datos.direccion ? String(datos.direccion).trim().slice(0, 200) : null,
          totales,
          estimacion,
          metodoPago: 'transferencia',
          notas: 'Pago por transferencia: comprobante recibido por WhatsApp (verificar antes de registrar el cobro)',
        },
        lineas,
        client
      );
      return { pedido, estimacion };
    });
    PT.guardarComprobante(creado.pedido.id_pedido, comprobante);
    console.log(`Pedido #${creado.pedido.numero} creado por WhatsApp con comprobante de transferencia (${creado.estimacion.minutos} min)`);
    return {
      respuesta: PW.textoConfirmacion({
        nombre: datos.nombre, numero: creado.pedido.numero, totales, tipoEntrega: datos.tipoEntrega,
        estimacion: creado.estimacion, pagado: true,
      }),
      pendiente: null,
      finalizar: true,
    };
  }

  // Confirmacion del resumen: se le piden los datos de la transferencia (aun no se crea el pedido).
  // El tiempo se recalcula con la cola actual; si subio mas de 5 minutos respecto del que
  // acepto el cliente, se le vuelve a enviar el resumen con el tiempo nuevo.
  if (g.confirma && pendiente && pendiente.resumenEnviado && pendiente.firma === firma) {
    const estimacion = await estimar({ lineas, tipoPedido: datos.tipoEntrega });
    const ofrecidos = Number(pendiente.minutosOfrecidos) || 0;
    if (ofrecidos && estimacion.minutos > ofrecidos + 5) {
      return {
        respuesta:
          'Mientras confirmabas ingresaron más pedidos y el tiempo estimado cambió. Te enviamos el resumen actualizado:\n\n' +
          PW.textoResumen({ nombre: datos.nombre, lineas, totales, tipoEntrega: datos.tipoEntrega, direccion: datos.direccion, estimacion }),
        pendiente: { ...datos, firma, resumenEnviado: true, minutosOfrecidos: estimacion.minutos },
        finalizar: false,
      };
    }
    return {
      respuesta: PT.textoInstrucciones(totales.total),
      pendiente: { ...datos, firma, resumenEnviado: true, minutosOfrecidos: estimacion.minutos, esperandoPago: true, montoPago: totales.total },
      finalizar: false,
    };
  }

  // Datos completos: se envia (o reenvia, si cambio algo) el resumen con el total y el tiempo estimado
  const estimacion = await estimar({ lineas, tipoPedido: datos.tipoEntrega });
  return {
    respuesta: aviso + PW.textoResumen({ nombre: datos.nombre, lineas, totales, tipoEntrega: datos.tipoEntrega, direccion: datos.direccion, estimacion }),
    pendiente: { ...datos, firma, resumenEnviado: true, minutosOfrecidos: estimacion.minutos },
    finalizar: false,
  };
}

// Convierte el resultado de procesarPedido en un mensaje con botones cuando corresponde:
// resumen -> Confirmar / Agregar mas / Cancelar; sin productos -> lista de categorias;
// sin forma de entrega -> Retiro / Domicilio. Lo demas va como texto.
async function salidaDePedido(r) {
  if (r.salida) return r.salida;
  if (r.finalizar || !r.pendiente) return { texto: r.respuesta };
  const p = r.pendiente;
  // Esperando el comprobante: datos de la cuenta y un boton para cancelar
  if (p.esperandoPago) {
    return {
      texto: r.respuesta,
      interactivo: {
        type: 'button',
        body: { text: r.respuesta.slice(0, 1024) },
        action: { buttons: [{ type: 'reply', reply: { id: 'cancelar', title: '❌ Cancelar pedido' } }] },
      },
    };
  }
  if (p.resumenEnviado) return MI.menuConfirmar(r.respuesta);
  if (!p.items || !p.items.length) return MI.menuCategorias(r.respuesta);
  if (!p.tipoEntrega) return MI.menuEntrega(r.respuesta);
  return { texto: r.respuesta };
}

// Opcion tocada en el menu interactivo (o equivalente escrito). No usa Gemini.
// ids: menu | cat:<id>[:pagina] | prod:<codigo> | var:<codigo>:<idx>:<opcion> | cant:<codigo>:<n>
//      fin | entrega:<retiro|domicilio> | confirmar | cancelar
// Devuelve { salida, pendiente, menu, finalizar }.
async function manejarOpcion(id, { conversacion, telefono, pendiente, menu }) {
  const [accion, a, b, c] = String(id).split(':');
  const base = pendiente || { items: [] };

  // Reusa el flujo normal del pedido (precios, resumen, confirmacion) con los datos del carrito
  const conPedido = async (extra) => {
    const resultado = {
      intencion: 'pedir',
      nombre: null,
      respuestaParaElCliente: '',
      pedido: {
        items: base.items || [],
        tipoEntrega: base.tipoEntrega || null,
        direccion: base.direccion || null,
        confirma: false,
        cancela: false,
        ...extra,
      },
    };
    const r = await procesarPedido({ conversacion, telefono, resultado, pendiente });
    return { salida: await salidaDePedido(r), pendiente: r.pendiente, menu: null, finalizar: r.finalizar };
  };

  // Siguiente variante por elegir; cuando no quedan, la cantidad
  const siguientePaso = (prod, variantes) => {
    const idx = MI.variantesElegibles(prod.codigo_menu).findIndex((v) => !(v.nombre in variantes));
    if (idx >= 0) {
      return { salida: MI.menuVariante(prod, idx), pendiente, menu: { codigo: prod.codigo_menu, idx, variantes } };
    }
    return { salida: MI.menuCantidad(prod, variantes), pendiente, menu: { codigo: prod.codigo_menu, variantes, paso: 'cantidad' } };
  };
  const noDisponible = async () => ({
    salida: await MI.menuCategorias('Ese producto ya no está disponible. Elige otro 👇'),
    pendiente,
    menu: null,
  });

  switch (accion) {
    case 'cat':
      return { salida: await MI.menuProductos(Number(a), Number(b) || 0), pendiente, menu: null };

    case 'prod': {
      const prod = await MI.producto(a);
      return prod ? siguientePaso(prod, {}) : noDisponible();
    }

    case 'var': {
      const prod = await MI.producto(a);
      const v = MI.variantesElegibles(a)[Number(b)];
      if (!prod || !v) return noDisponible();
      const previas = menu && menu.codigo === a ? menu.variantes || {} : {};
      const opcion = v.opciones[Number(c)] ?? v.opciones[0];
      return siguientePaso(prod, { ...previas, [v.nombre]: opcion });
    }

    case 'cant': {
      const prod = await MI.producto(a);
      if (!prod) return noDisponible();
      const cantidad = Math.min(50, Math.max(1, parseInt(b, 10) || 1));
      const variantes = menu && menu.codigo === a ? menu.variantes || {} : {};
      const items = MI.agregarAlCarrito(base.items || [], { codigo: a, cantidad, variantes });
      // En el orden del menu (la base guarda el contexto como jsonb y reordena las claves)
      const detalle = MI.variantesElegibles(a).map((v) => variantes[v.nombre]).filter(Boolean).join(', ');
      return {
        salida: await MI.menuSeguir(`${cantidad}× ${prod.nombre}${detalle ? ` (${detalle})` : ''}`, items),
        pendiente: { ...base, items, resumenEnviado: false },
        menu: null,
      };
    }

    case 'fin':
      if (!base.items || !base.items.length) {
        return { salida: await MI.menuCategorias('Aún no agregaste productos. Elige una categoría 👇'), pendiente, menu: null };
      }
      return conPedido({});

    case 'entrega':
      return conPedido({ tipoEntrega: a === 'domicilio' ? 'domicilio' : 'retiro' });

    case 'confirmar':
      if (!pendiente || !pendiente.resumenEnviado) {
        return { salida: { texto: 'No tienes un pedido pendiente de confirmar. Escribe *menú* para hacer uno.' }, pendiente, menu: null };
      }
      return conPedido({ confirma: true });

    case 'cancelar':
      if (!pendiente) return { salida: { texto: 'No tienes un pedido en curso. Escribe *menú* cuando quieras pedir.' }, pendiente, menu: null };
      return conPedido({ cancela: true });

    // Pedido confirmado que el cliente eligio cancelar (boton con el id interno, que no ve)
    case 'cancelarpedido':
      return conPedido({ cancela: true, idPedido: a });

    default:
      return { salida: await MI.menuCategorias(), pendiente, menu: null };
  }
}

// "menú", "ver menu", "la carta"... abre el menu interactivo sin pasar por Gemini
// "Sí" y equivalentes (sin \b: en JavaScript \b no reconoce letras con tilde como la "í")
const SI = /^\s*(s[ií]+|claro|confirmo|confirmado|acepto|dale|ok|okay|listo|de acuerdo|correcto)[\s.!,👍]*$/iu;
const PIDE_MENU =/^\s*(quiero\s+)?(ver\s+)?(el\s+|la\s+)?(men[uú]|carta)\s*[.!?]*\s*$/i;

// Meta llama esto cada vez que llega un mensaje real
const recibirMensaje = async (req, res) => {
  res.sendStatus(200);

  try {
    const mensajeData = req.body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!mensajeData) {
      console.log('No había datos de mensaje (puede ser un evento de "leído" o similar)');
      return;
    }

    const numeroCliente = mensajeData.from;
    // Opcion tocada en una lista o boton del menu interactivo
    const opcion = mensajeData.interactive?.list_reply || mensajeData.interactive?.button_reply || null;
    // Foto o PDF (comprobante de transferencia)
    const media = mensajeData.image || mensajeData.document || null;
    // Sticker, audio, ubicacion...: no hay texto para la IA
    const noSoportado = !mensajeData.text?.body?.trim() && !opcion && !media;
    const mensajeEntrante = mensajeData.text?.body || (opcion && opcion.title) ||
      (media ? `[${mensajeData.image ? 'Imagen' : 'Documento'} enviado${media.caption ? `: ${media.caption}` : ''}]` : '') ||
      `[Mensaje de tipo ${mensajeData.type || 'desconocido'}]`;

    // 1) Conversacion y mensaje entrante. Si Meta reenvia el mismo mensaje, no se procesa otra vez.
    if (await WA.mensajeYaRecibido(mensajeData.id)) {
      console.log('Mensaje repetido de Meta, se ignora:', mensajeData.id);
      return;
    }
    const conversacion = await WA.conversacionActiva(numeroCliente);
    const idMensaje = await WA.registrarEntrante({
      idConversacion: conversacion.id_conversacion,
      idMensajeMeta: mensajeData.id,
      contenido: mensajeEntrante,
    });
    if (!idMensaje) {
      console.log('Mensaje repetido de Meta, se ignora:', mensajeData.id);
      return;
    }

    mostrarEscribiendo(mensajeData.id); // sin await: no retrasa la respuesta

    const contexto = conversacion.contexto || {};
    const historial = contexto.historial || [];
    historial.push({ rol: 'cliente', texto: mensajeEntrante });
    let pedidoPendiente = contexto.pedido || null;
    const menuEstado = contexto.menu || null;

    let salida;
    let finalizar = false;
    let flujo = null;
    let menu = null;
    let intencion;
    let nombreCliente = null;

    // 2a) Menu interactivo: opcion tocada, cantidad escrita como numero o "menú"
    let idOpcion = opcion ? opcion.id : null;
    if (!idOpcion && menuEstado && menuEstado.paso === 'cantidad' && /^\s*\d{1,2}\s*$/.test(mensajeEntrante)) {
      idOpcion = `cant:${menuEstado.codigo}:${parseInt(mensajeEntrante, 10)}`;
    }
    if (!idOpcion && PIDE_MENU.test(mensajeEntrante)) idOpcion = 'menu';

    if (noSoportado) {
      // 2d) Sticker, audio, ubicacion...: respuesta fija, sin consultar a la IA
      salida = { texto: MENSAJE_NO_SOPORTADO };
      intencion = 'otro';
    } else if (media) {
      // 2c) Foto o PDF: si el pedido espera la transferencia, es el comprobante y el pedido pasa a cocina
      flujo = 'pedido';
      intencion = 'pedir';
      if (pedidoPendiente && pedidoPendiente.esperandoPago) {
        let comprobante = null;
        try {
          comprobante = await PT.descargarMedia(media.id);
        } catch (e) {
          console.error('No se pudo descargar el comprobante:', e.response?.data?.error?.message || e.message);
        }
        if (comprobante) {
          const r = await procesarPedido({
            conversacion,
            telefono: numeroCliente,
            resultado: { intencion: 'pedir', nombre: null, respuestaParaElCliente: '', pedido: {} },
            pendiente: pedidoPendiente,
            comprobante,
          });
          salida = await salidaDePedido(r);
          pedidoPendiente = r.pendiente;
          finalizar = Boolean(r.finalizar);
        } else {
          salida = { texto: 'No pudimos abrir el archivo 😕 Por favor envíanos el comprobante como *foto* (JPG o PNG) o como *PDF*.' };
        }
      } else {
        salida = { texto: '¡Gracias por la imagen! 🙂 No tienes un pedido esperando pago en este momento. Escribe *menú* para hacer un pedido.' };
      }
    } else if (idOpcion) {
      const r = await manejarOpcion(idOpcion, { conversacion, telefono: numeroCliente, pendiente: pedidoPendiente, menu: menuEstado });
      salida = r.salida;
      pedidoPendiente = r.pendiente;
      menu = r.menu;
      finalizar = Boolean(r.finalizar);
      flujo = 'pedido';
      intencion = 'pedir';
    } else {
      // 2b) Interpretacion con Gemini (con la carta vigente y el pedido en curso).
      //     Si la IA falla (cuota agotada, sin conexion) se sigue sin ella: el cliente recibe una
      //     disculpa con el menu, y un "sí" a un resumen ya enviado igual se reconoce.
      let falloIA = false;
      const resultado = await interpretarMensaje(mensajeEntrante, historial, {
        menu: await PW.textoMenu(),
        pedidoActual: pedidoPendiente && {
          items: pedidoPendiente.items,
          tipoEntrega: pedidoPendiente.tipoEntrega,
          direccion: pedidoPendiente.direccion,
          resumenEnviado: pedidoPendiente.resumenEnviado,
        },
      }).catch((error) => {
        falloIA = true;
        console.error('Gemini no respondió:', error.message);
        return {
          intencion: 'otro', nombre: null, personas: null, fecha: null, hora: null,
          faltaInformacion: [], pedido: null, respuestaParaElCliente: MENSAJE_FALLA_IA,
        };
      });
      intencion = resultado.intencion;
      nombreCliente = resultado.nombre;
      let respuesta = resultado.respuestaParaElCliente;
      let rPedido = null;
      flujo = resultado.intencion === 'reservar' ? 'reserva' : null;

      // Pedido: si el cliente esta pidiendo o tiene un pedido en curso. Con un pedido en curso,
      // todo mensaje (salvo reservas) pasa por el flujo del pedido: asi el resumen, el total y la
      // confirmacion los arma el sistema y Gemini no confirma nada por su cuenta.
      const enCurso = pedidoPendiente && pedidoPendiente.items && pedidoPendiente.items.length;
      const esPedido = resultado.intencion === 'pedir' || (pedidoPendiente && resultado.pedido) ||
        (enCurso && !['reservar', 'cancelar'].includes(resultado.intencion));
      // "Sí" al resumen ya enviado cuenta como confirmacion aunque Gemini no lo marque
      if (enCurso && pedidoPendiente.resumenEnviado && SI.test(mensajeEntrante)) {
        resultado.pedido = { ...(resultado.pedido || {}), confirma: true, cancela: false };
      }
      if (esPedido) {
        rPedido = await procesarPedido({ conversacion, telefono: numeroCliente, resultado, pendiente: pedidoPendiente });
        respuesta = rPedido.respuesta;
        pedidoPendiente = rPedido.pendiente;
        finalizar = rPedido.finalizar;
        flujo = 'pedido';
      }

      // 3) Reserva: el asistente asigna una mesa libre y confirma; si no hay, no se crea ninguna
      const datos = esPedido ? null : datosReserva(resultado);
      if (datos) {
        const r = await conTransaccion(null, (client) =>
          WA.reservarMesa(
            {
              idConversacion: conversacion.id_conversacion,
              nombreCliente: datos.nombre,
              telefono: numeroCliente,
              personas: datos.personas,
              fechaHora: datos.fechaHora,
            },
            client
          )
        );
        const cuando = fechaLegible(resultado.fecha, resultado.hora);
        if (r.mesa) {
          respuesta = `¡Listo, ${datos.nombre}! Tu reserva para ${datos.personas} persona(s) el ${cuando} quedó confirmada en la mesa ${r.mesa}. ¡Te esperamos en Cavalero & Co.!`;
          finalizar = true;
          console.log(`Reserva confirmada en la mesa ${r.mesa}`);
        } else if (r.motivo === 'pasada') {
          respuesta = `La fecha ${cuando} ya pasó. ¿Para qué día y hora te gustaría reservar?`;
        } else if (r.motivo === 'duplicada') {
          // El cliente repitio el mensaje: no se le asigna una segunda mesa
          respuesta = `Ya tienes una reserva para ${r.personas} persona(s) a esa hora en la mesa ${r.mesaReservada}, ${datos.nombre}. ` +
            'No es necesario volver a reservar 🙂 Si deseas cambiarla, cancela la actual y vuelve a reservar.';
        } else if (r.motivo === 'capacidad') {
          // Ninguna mesa alcanza: otro horario tampoco serviria
          const { telefono: tel } = await datosNegocio();
          respuesta = `Lo siento, ${datos.nombre}, nuestras mesas son para hasta ${r.capacidadMaxima} personas, así que no podemos reservar para ${datos.personas} por este medio. ` +
            `Comunícate con el local${tel ? ` al ${tel}` : ''} y te ayudamos a organizar tu visita.`;
        } else {
          respuesta = `Lo siento, ${datos.nombre}, no tenemos mesas disponibles para ${datos.personas} persona(s) el ${cuando}. ¿Te sirve otro horario?`;
        }
      }

      // Reserva con datos incompletos: se usa la pregunta de la IA, salvo que diga que ya quedo
      // reservada (no lo esta): en ese caso el sistema pregunta lo que falta.
      if (resultado.intencion === 'reservar' && !esPedido && !datos) {
        respuesta = textoSeguro(respuesta, preguntaReserva(resultado));
      }

      // 3b) Cancelacion: se cancela de verdad en la base. La respuesta la arma el sistema
      //     (no Gemini) para no confirmar algo que no ocurrio.
      if (resultado.intencion === 'cancelar' && !esPedido) {
        // Si no tiene reservas pero si un pedido activo, se entiende que quiere cancelar el pedido
        const tieneReservas = (await WA.reservasVigentes(numeroCliente)).length > 0;
        const rp = tieneReservas ? null : await cancelarPedidoCliente(numeroCliente, null, resultado.nombre);
        const r = rp ? { respuesta: rp.respuesta, cancelada: rp.cancelado, salida: rp.salida } : await cancelarReservaCliente(numeroCliente, resultado);
        respuesta = r.respuesta;
        finalizar = r.cancelada;
        if (r.salida) salida = r.salida; // varios pedidos: botones para elegir cual cancelar
      }

      if (salida) {
        // ya armada (botones para elegir el pedido a cancelar)
      } else if (rPedido) salida = await salidaDePedido(rPedido);
      else if (falloIA) salida = await MI.menuCategorias(respuesta); // sin IA: disculpa + menu
      else if (resultado.intencion === 'consultar' && /men[uú]|carta|qu[eé] (tienen|venden|hay)/i.test(mensajeEntrante)) {
        salida = await MI.menuCategorias(respuesta); // pregunta por la carta: se muestra el menu
      } else salida = { texto: respuesta };
    }

    historial.push({ rol: 'asistente', texto: salida.texto });
    await WA.marcarProcesado(idMensaje, intencion);
    await WA.guardarContexto(conversacion.id_conversacion, {
      historial: historial.slice(-MAX_HISTORIAL),
      pedido: pedidoPendiente,
      menu,
      flujo,
      nombreCliente,
      finalizar,
    });

    // 4) Respuesta al cliente (interactiva si se puede; si Meta la rechaza, como texto) y registro
    let enviado = false;
    let idMeta;
    try {
      if (salida.interactivo) {
        try {
          idMeta = await enviarInteractivo(numeroCliente, salida.interactivo);
        } catch (error) {
          console.error('Meta rechazó el mensaje interactivo, se envía como texto:', error?.response?.data?.error?.message || error.message);
          idMeta = await enviarWhatsApp(numeroCliente, salida.texto);
        }
      } else {
        idMeta = await enviarWhatsApp(numeroCliente, salida.texto);
      }
      enviado = true;
      console.log('Mensaje enviado correctamente');
    } catch (error) {
      console.error('No se pudo enviar la respuesta por WhatsApp:', error?.response?.data || error.message);
    }
    await WA.registrarRespuesta({
      idMensaje,
      idConversacion: conversacion.id_conversacion,
      contenido: salida.texto,
      enviado,
      idMensajeMeta: idMeta,
    });
  } catch (error) {
    console.error('Error en webhook de WhatsApp (Meta):', error?.response?.data || error.message);
  }
};

module.exports = { verificarWebhook, recibirMensaje, datosReserva };
