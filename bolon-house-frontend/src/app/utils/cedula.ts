// Valida una cédula ecuatoriana: 10 dígitos, provincia (01-24 o 30),
// tercer dígito menor a 6 y dígito verificador (módulo 10).
// Comprueba el formato; no confirma que la persona exista.
export function cedulaValida(c: string): boolean {
  if (!/^\d{10}$/.test(c)) return false;
  const provincia = parseInt(c.slice(0, 2), 10);
  if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return false;
  if (parseInt(c[2], 10) > 5) return false;
  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let n = parseInt(c[i], 10) * (i % 2 === 0 ? 2 : 1);
    if (n > 9) n -= 9;
    suma += n;
  }
  return (10 - (suma % 10)) % 10 === parseInt(c[9], 10);
}