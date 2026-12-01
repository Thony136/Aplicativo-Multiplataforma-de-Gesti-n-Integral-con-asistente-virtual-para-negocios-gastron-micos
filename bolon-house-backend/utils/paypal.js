const crypto = require('crypto');

// Demostración con el modo de pruebas (sandbox) de PayPal: no se mueve dinero real.
const BASE_URL = process.env.PAYPAL_BASE_URL || 'https://api-m.sandbox.paypal.com';

const verificarConfiguracion = () => {
  if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET) {
    const e = new Error('PayPal no está configurado en el servidor');
    e.status = 500;
    throw e;
  }
  if (!BASE_URL.includes('sandbox')) {
    const e = new Error('Solo se permite el modo de pruebas (sandbox) de PayPal');
    e.status = 500;
    throw e;
  }
};

// Convierte un error de PayPal en un Error nuestro, sin exponer credenciales.
const errorDePaypal = async (respuesta, accion) => {
  let detalle = '';
  let debugId = '';
  try {
    const cuerpo = await respuesta.json();
    detalle = cuerpo.message || cuerpo.error_description || cuerpo.error || '';
    debugId = cuerpo.debug_id || '';
  } catch {
    // la respuesta no era JSON
  }
  const e = new Error(`PayPal rechazó la operación (${accion})${detalle ? `: ${detalle}` : ''}${debugId ? ` [${debugId}]` : ''}`);
  e.status = 502;
  return e;
};

// Pide un token a PayPal con el Client ID y el Secret. "extra" son los parámetros del formulario.
const pedirToken = async (extra) => {
  verificarConfiguracion();
  const basic = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString('base64');
  const respuesta = await fetch(`${BASE_URL}/v1/oauth2/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', ...extra }).toString(),
  });
  if (!respuesta.ok) throw await errorDePaypal(respuesta, 'token');
  return (await respuesta.json()).access_token;
};

// Token de acceso completo (solo se usa en el servidor)
const obtenerAccessToken = () => pedirToken({});

// Token seguro para el navegador (el que usa el SDK v6 para mostrar los campos de tarjeta)
const obtenerClientToken = () => pedirToken({ response_type: 'client_token', intent: 'sdk_init' });

const crearOrden = async ({ total, referencia }) => {
  const token = await obtenerAccessToken();
  const respuesta = await fetch(`${BASE_URL}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'PayPal-Request-Id': crypto.randomUUID(),
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        { reference_id: referencia, amount: { currency_code: 'USD', value: Number(total).toFixed(2) } },
      ],
    }),
  });
  if (!respuesta.ok) throw await errorDePaypal(respuesta, 'crear orden');
  return respuesta.json();
};

const capturarOrden = async (orderId) => {
  const token = await obtenerAccessToken();
  const respuesta = await fetch(`${BASE_URL}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'PayPal-Request-Id': crypto.randomUUID(),
    },
  });
  if (!respuesta.ok) throw await errorDePaypal(respuesta, 'capturar pago');
  return respuesta.json();
};

module.exports = { obtenerClientToken, crearOrden, capturarOrden };