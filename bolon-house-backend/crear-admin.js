// Crea el primer usuario administrador en PostgreSQL (TB_M_usuario).
// Uso: node crear-admin.js   (pide los datos por consola; la contrasena no se muestra)
require('dotenv').config();
const readline = require('readline');
const { pool, conTransaccion } = require('./config/db');
const Usuario = require('./models/usuarioRepo');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
let ocultar = false;
rl._writeToOutput = (texto) => {
  if (!ocultar || texto.includes(':')) rl.output.write(texto);
};
const preguntar = (texto, oculto = false) =>
  new Promise((resolve) => {
    ocultar = oculto;
    rl.question(texto, (r) => {
      if (oculto) rl.output.write('\n');
      ocultar = false;
      resolve(r.trim());
    });
  });

(async () => {
  try {
    const nombre = await preguntar('Nombre: ');
    const email = await preguntar('Correo: ');
    const password = await preguntar('Contrasena (min. 6): ', true);
    const confirmar = await preguntar('Repetir contrasena: ', true);

    if (!nombre || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Nombre o correo invalido');
    if (password.length < 6) throw new Error('La contrasena debe tener al menos 6 caracteres');
    if (password !== confirmar) throw new Error('Las contrasenas no coinciden');
    if (await Usuario.existeEmail(email)) throw new Error('Ya existe un usuario con ese correo');

    const admin = await conTransaccion(null, (client) =>
      Usuario.crear({ nombre, email, password, rol: 'admin' }, client)
    );
    console.log(`Administrador creado: id ${admin.id_usuario}, ${admin.email}`);
  } catch (e) {
    console.error('Error:', e.message);
    process.exitCode = 1;
  } finally {
    rl.close();
    await pool.end();
  }
})();
