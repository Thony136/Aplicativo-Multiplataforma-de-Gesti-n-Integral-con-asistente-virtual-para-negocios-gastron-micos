// Cuenta donde los clientes de WhatsApp hacen la transferencia antes de confirmar su pedido.
// Los datos reales se configuran en el .env (TRANSFERENCIA_*), que no se sube al repositorio;
// aqui solo quedan valores de ejemplo. Deben coincidir con los del frontend
// (VITE_TRANSFERENCIA_* en bolon-house-frontend/.env).
const valor = (nombre, ejemplo) => (process.env[nombre] || '').trim() || ejemplo;

module.exports = {
  banco: valor('TRANSFERENCIA_BANCO', 'Banco de ejemplo'),
  tipoCuenta: valor('TRANSFERENCIA_TIPO_CUENTA', 'Ahorro'),
  numeroCuenta: valor('TRANSFERENCIA_NUMERO_CUENTA', '0000000000'),
  titular: valor('TRANSFERENCIA_TITULAR', 'NOMBRE DEL TITULAR'),
  identificacion: valor('TRANSFERENCIA_IDENTIFICACION', '0000000000'),
  correo: valor('TRANSFERENCIA_CORREO', ''),
};
