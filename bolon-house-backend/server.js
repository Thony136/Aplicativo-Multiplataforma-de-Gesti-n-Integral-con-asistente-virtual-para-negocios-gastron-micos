const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

console.log('PHONE ID:', process.env.WA_PHONE_NUMBER_ID);
console.log('¿TOKEN CARGADO?:', process.env.WA_TOKEN ? 'SÍ' : 'NO');


const express = require('express');
const cors = require('cors');
const { pool } = require('./config/db');
const errorHandler = require('./middleware/errorHandler');
const authRoutes = require('./routes/authRoutes');
const productoRoutes = require('./routes/productoRoutes');
const pedidoRoutes = require('./routes/pedidoRoutes');

const app = express();

// Middlewares globales
app.use(cors());
app.use(express.json());

// Rutas
app.use('/api/auth', authRoutes);
app.use('/api/productos', productoRoutes);
app.use('/api/pedidos', pedidoRoutes);
app.use('/api/gastos', require('./routes/gastoRoutes'));
app.use('/api/pedidos', require('./routes/pedidoRoutes'));
app.use('/api/cierres', require('./routes/cierreCajaRoutes'));
app.use('/api/facturas', require('./routes/facturaRoutes'));
app.use('/api/paypal', require('./routes/paypalRoutes'));
app.use('/api/cobros', require('./routes/cobroRoutes'));
app.use('/api/whatsapp', require('./routes/whatsappRoutes'));
app.use('/api/empleados', require('./routes/empleadoRoutes'));
app.use('/api/mesas', require('./routes/mesaRoutes'));

// Ruta de prueba
app.get('/', (req, res) => {
  res.json({ mensaje: 'API de Bolon House funcionando correctamente' });
});

// Manejo de rutas no encontradas
app.use((req, res) => {
  res.status(404).json({ mensaje: 'Ruta no encontrada' });
});

// Middleware de manejo de errores (siempre al final)
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

// Se comprueba la conexion a PostgreSQL antes de aceptar peticiones
pool
  .query('SELECT current_database() AS bd')
  .then(({ rows }) => {
    console.log(`PostgreSQL conectado: base ${rows[0].bd}`);
    app.listen(PORT, () => {
      console.log(`Servidor corriendo en el puerto ${PORT}`);
    });
  })
  .catch((error) => {
    console.error(`Error al conectar a PostgreSQL: ${error.message}`);
    process.exit(1);
  });
