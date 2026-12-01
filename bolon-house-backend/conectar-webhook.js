// Conecta el webhook de WhatsApp (Meta) a la direccion actual del tunel de Cloudflare.
// Uso:  npm run webhook -- https://xxxx.trycloudflare.com
//
// Cada vez que se abre un tunel rapido de Cloudflare, su direccion cambia. Este script:
//   1) comprueba que el tunel responda y que el token de verificacion coincida;
//   2) le indica a Meta la nueva direccion (override_callback_uri de la cuenta de WhatsApp).
// Usa WA_TOKEN, META_VERIFY_TOKEN y WA_BUSINESS_ACCOUNT_ID del .env (no los muestra).
require('dotenv').config();
const axios = require('axios');

const WABA_ID = process.env.WA_BUSINESS_ACCOUNT_ID || '2618945428562408';
const base = String(process.argv[2] || '').trim().replace(/\/+$/, '');

(async () => {
  if (!/^https:\/\/[^/]+$/.test(base)) {
    console.log('Indica la direccion del tunel, por ejemplo:\n  npm run webhook -- https://xxxx.trycloudflare.com');
    process.exit(1);
  }
  const url = `${base}/api/whatsapp/webhook`;

  // 1) El tunel puede tardar unos segundos en estar disponible
  let listo = false;
  for (let i = 0; i < 10 && !listo; i++) {
    try {
      const r = await axios.get(url, {
        params: { 'hub.mode': 'subscribe', 'hub.verify_token': process.env.META_VERIFY_TOKEN, 'hub.challenge': 'ok' },
        timeout: 8000,
      });
      listo = r.data === 'ok';
      if (!listo) console.log('El tunel responde, pero el token de verificacion no coincide.');
    } catch (e) {
      console.log('Esperando al tunel...', e.response?.status || e.code);
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
  if (!listo) {
    console.log('El tunel no responde. Revisa que el backend (npm run dev) y cloudflared esten abiertos.');
    process.exit(1);
  }
  console.log('Tunel OK:', url);

  // 2) Meta envia los mensajes a la nueva direccion
  try {
    const auth = { headers: { Authorization: `Bearer ${process.env.WA_TOKEN}` } };
    await axios.post(
      `https://graph.facebook.com/v21.0/${WABA_ID}/subscribed_apps`,
      { override_callback_uri: url, verify_token: process.env.META_VERIFY_TOKEN },
      auth
    );
    const { data } = await axios.get(`https://graph.facebook.com/v21.0/${WABA_ID}/subscribed_apps`, auth);
    const app = (data.data || []).find((a) => a.override_callback_uri);
    console.log('Meta conectado. Los mensajes de WhatsApp llegan a:', app ? app.override_callback_uri : '(sin confirmar)');
  } catch (e) {
    console.log('Meta rechazo el cambio:', e.response?.data?.error?.message || e.message);
    process.exit(1);
  }
})();
