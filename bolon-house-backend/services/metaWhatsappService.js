const axios = require('axios');

async function enviarWhatsApp(numeroDestino, mensaje) {
  const url = `https://graph.facebook.com/v20.0/${process.env.WA_PHONE_NUMBER_ID}/messages`;

  // Devuelve el id que Meta asigna al mensaje enviado (se guarda en TB_T_mensaje_whatsapp)
  const { data } = await axios.post(
    url,
    {
      messaging_product: 'whatsapp',
      to: numeroDestino, // formato: '593990647058' (sin el '+', sin 'whatsapp:')
      type: 'text',
      text: { body: mensaje },
    },
    {
      headers: {
        Authorization: `Bearer ${process.env.WA_TOKEN}`,
        'Content-Type': 'application/json',
      },
    }
  );
  return data?.messages?.[0]?.id;
}

// Marca el mensaje del cliente como leído y muestra "escribiendo…" mientras se prepara
// la respuesta (Meta lo quita al enviar la respuesta o a los 25 s). Si falla, no importa.
async function mostrarEscribiendo(idMensajeMeta) {
  try {
    await axios.post(
      `https://graph.facebook.com/v20.0/${process.env.WA_PHONE_NUMBER_ID}/messages`,
      {
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: idMensajeMeta,
        typing_indicator: { type: 'text' },
      },
      { headers: { Authorization: `Bearer ${process.env.WA_TOKEN}` }, timeout: 5000 }
    );
  } catch (e) {
    console.log('No se pudo mostrar "escribiendo":', e.response?.data?.error?.message || e.message);
  }
}

// Sube un archivo a Meta y lo envia como documento (por ejemplo el PDF del comprobante).
// Devuelve el id del mensaje enviado.
async function enviarDocumentoWhatsApp(numeroDestino, archivo, nombreArchivo, leyenda) {
  const base = `https://graph.facebook.com/v20.0/${process.env.WA_PHONE_NUMBER_ID}`;
  const auth = { Authorization: `Bearer ${process.env.WA_TOKEN}` };

  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'application/pdf');
  form.append('file', new Blob([archivo], { type: 'application/pdf' }), nombreArchivo);
  const { data: media } = await axios.post(`${base}/media`, form, { headers: auth });

  const { data } = await axios.post(
    `${base}/messages`,
    {
      messaging_product: 'whatsapp',
      to: numeroDestino,
      type: 'document',
      document: { id: media.id, filename: nombreArchivo, caption: leyenda },
    },
    { headers: { ...auth, 'Content-Type': 'application/json' } }
  );
  return data?.messages?.[0]?.id;
}

// Mensaje interactivo (lista o botones). interactive: objeto "interactive" de la API de Meta.
async function enviarInteractivo(numeroDestino, interactive) {
  const { data } = await axios.post(
    `https://graph.facebook.com/v20.0/${process.env.WA_PHONE_NUMBER_ID}/messages`,
    { messaging_product: 'whatsapp', to: numeroDestino, type: 'interactive', interactive },
    { headers: { Authorization: `Bearer ${process.env.WA_TOKEN}`, 'Content-Type': 'application/json' } }
  );
  return data?.messages?.[0]?.id;
}

module.exports = { enviarWhatsApp, enviarDocumentoWhatsApp, enviarInteractivo, mostrarEscribiendo };