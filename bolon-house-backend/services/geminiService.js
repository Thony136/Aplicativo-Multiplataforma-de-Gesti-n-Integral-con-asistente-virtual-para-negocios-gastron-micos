const { GoogleGenerativeAI } = require('@google/generative-ai');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Modelo y nivel de razonamiento configurables en .env. Un modelo "lite" con razonamiento
// minimo responde en pocos segundos y tiene mas cupo diario en el plan gratuito.
const MODELO = process.env.GEMINI_MODELO || 'gemini-3.5-flash-lite';
const RAZONAMIENTO = process.env.GEMINI_RAZONAMIENTO || 'minimal'; // minimal | low | medium | high

const modelo = genAI.getGenerativeModel({
  model: MODELO,
  generationConfig: {
    responseMimeType: 'application/json',
    thinkingConfig: { thinkingLevel: RAZONAMIENTO },
  },
});

const RESPUESTA_ERROR = {
  intencion: 'otro',
  nombre: null,
  personas: null,
  fecha: null,
  hora: null,
  faltaInformacion: [],
  pedido: null,
  respuestaParaElCliente: 'Disculpa, no entendí bien tu mensaje. ¿Podrías repetirlo?',
};

// contexto.menu: texto con la carta vigente (codigo, nombre, precio y variantes permitidas)
// contexto.pedidoActual: pedido por WhatsApp aun sin confirmar (o null)
async function interpretarMensaje(mensajeUsuario, historial = [], contexto = {}) {
  const hoy = new Date().toLocaleDateString('es-EC', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  const prompt = `Eres el asistente de WhatsApp del restaurante "Cavalero & Co.". Hoy es ${hoy}.
Atiendes RESERVAS de mesa y PEDIDOS para retirar en el local o a domicilio.
Responde ÚNICAMENTE con un JSON válido, sin texto adicional, sin markdown, con esta forma exacta:

{
  "intencion": "reservar" | "consultar" | "cancelar" | "pedir" | "otro",
  "nombre": string | null,
  "personas": number | null,
  "fecha": "YYYY-MM-DD" | null,
  "hora": "HH:mm" | null,
  "faltaInformacion": string[],
  "pedido": {
    "items": [{ "codigo": string, "cantidad": number, "variantes": { "<nombre de variante>": "<opción>" } }],
    "tipoEntrega": "retiro" | "domicilio" | null,
    "direccion": string | null,
    "confirma": boolean,
    "cancela": boolean
  } | null,
  "respuestaParaElCliente": string
}

Reglas generales:
- "respuestaParaElCliente" debe ser un mensaje corto, cálido y en español, listo para enviarse por WhatsApp.
- "nombre" es el nombre del cliente si lo dijo en esta conversación.

Reglas para RESERVAS (intencion "reservar"; "cancelar" si quiere anular una reserva):
- Si el cliente no da su nombre, personas, fecha u hora, indícalo en "faltaInformacion" y pide esos datos amablemente.
- Si el cliente dice "mañana", "el viernes", etc., calcula la fecha real en base a hoy.
- Para cancelar, extrae "fecha" y "hora" de la reserva si las menciona. No digas que ya está cancelada: el sistema lo confirma.
- En reservas, "pedido" es null.

Reglas para PEDIDOS (intencion "pedir"):
- Usa SOLO productos de la carta de abajo, por su "codigo". Si pide algo que no está, díselo y sugiere opciones de la carta.
- "items" es SIEMPRE el pedido COMPLETO actualizado: parte del "pedido en curso" y aplica lo que el cliente agregue, quite o cambie.
- "variantes": solo las que el producto permite y con una de sus opciones. No incluyas "Presentación" (siempre es para llevar). Si el cliente no eligió una variante, omítela.
- "tipoEntrega": "retiro" si lo recoge en el local, "domicilio" si quiere que se lo lleven. NO pidas la dirección: un delivery contacta al cliente para coordinar el pago y la entrega. Si el cliente la da por su cuenta, ponla en "direccion".
- "confirma": true SOLO si el cliente acepta explícitamente el resumen que ya se le mostró (por ejemplo "sí", "confirmo", "dale"). "cancela": true si ya no quiere el pedido.
- No calcules precios ni totales y no digas que el pedido está registrado: el sistema envía el resumen con el total y la confirmación.
- Si falta qué pedir, la forma de entrega o el nombre, pídelo amablemente en "respuestaParaElCliente".
- Nunca escribas tú el resumen del pedido ni digas que quedó confirmado: el sistema envía el resumen con subtotal, IVA y total, y la confirmación.
- Si el cliente quiere cancelar un pedido que YA confirmó antes (por ejemplo "cancela mi pedido", "ya no quiero lo que pedí"): "intencion" es "pedir", "pedido.cancela" es true e "items" vacío. No digas que ya está cancelado: el sistema lo confirma.
- Nunca menciones números de pedido: son internos del local.
- Si la intención no es pedir y no hay pedido en curso, "pedido" es null.

Carta disponible (codigo | nombre | precio | variantes permitidas):
${contexto.menu || '(no disponible)'}

Pedido en curso (aún sin confirmar):
${contexto.pedidoActual ? JSON.stringify(contexto.pedidoActual) : 'ninguno'}

Historial reciente de la conversación:
${historial.map((h) => `${h.rol}: ${h.texto}`).join('\n')}

Mensaje actual del cliente: "${mensajeUsuario}"`;

  const result = await modelo.generateContent(prompt);
  const texto = result.response.text().trim();
  const limpio = texto.replace(/```json|```/g, '').trim();

  try {
    return { ...RESPUESTA_ERROR, ...JSON.parse(limpio) };
  } catch {
    return { ...RESPUESTA_ERROR };
  }
}

module.exports = { interpretarMensaje };
