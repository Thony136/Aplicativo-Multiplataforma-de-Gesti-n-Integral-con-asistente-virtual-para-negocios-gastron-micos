// Datos de la cuenta donde los clientes hacen la transferencia.
// Los datos reales se configuran en bolon-house-frontend/.env (VITE_TRANSFERENCIA_*), que no se
// sube al repositorio; aqui solo quedan valores de ejemplo. Deben coincidir con los del backend.
const valor = (v: string | undefined, ejemplo: string) => (v ?? '').trim() || ejemplo;

export const DATOS_TRANSFERENCIA = {
  banco: valor(import.meta.env.VITE_TRANSFERENCIA_BANCO, 'Banco de ejemplo'),
  tipoCuenta: valor(import.meta.env.VITE_TRANSFERENCIA_TIPO_CUENTA, 'Ahorro'),
  numeroCuenta: valor(import.meta.env.VITE_TRANSFERENCIA_NUMERO_CUENTA, '0000000000'),
  titular: valor(import.meta.env.VITE_TRANSFERENCIA_TITULAR, 'NOMBRE DEL TITULAR'),
  identificacion: valor(import.meta.env.VITE_TRANSFERENCIA_IDENTIFICACION, '0000000000'),
  correo: valor(import.meta.env.VITE_TRANSFERENCIA_CORREO, ''),
};
