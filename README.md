# Cavalero & Co. — Aplicativo de gestión integral con asistente virtual

Sistema de gestión para un local de comida (bolones, tigrillos, tortas, tortillas, especiales,
patacones, bebidas y extras): toma de pedidos por mesa y en caja, cocina, cobros, comprobantes,
cierre de caja, reportes y un **asistente virtual de WhatsApp** que recibe pedidos y reservas.

Construido con **React + Vite** (frontend), **Node.js + Express** (backend), **PostgreSQL**,
**JWT**, la **API de WhatsApp Cloud (Meta)**, **Google Gemini** y **PayPal** (modo de pruebas).

## Estructura del proyecto

```
bolon-house-backend/    -> API REST (Node + Express + PostgreSQL + JWT) y asistente de WhatsApp
  sql/                  -> scripts de la base de datos (01 a 06)
  tests/                -> pruebas automáticas del asistente virtual
bolon-house-frontend/   -> aplicación React (mesero, cocina, cajero y administrador)
bolon-house-postman.json -> colección de Postman para probar la API
```

## 1. Base de datos (PostgreSQL)

1. Crea la base `cavalero`.
2. Ejecuta los scripts de `bolon-house-backend/sql/` **en este orden** (por ejemplo, en el Query Tool de pgAdmin):

| Orden | Script | Contenido |
|---|---|---|
| 1 | `01_cavalero_postgres_esquema_v4.sql` | Tablas, llaves primarias y foráneas, restricciones |
| 2 | `02_cavalero_postgres_reglas_v4.sql` | Reglas avanzadas, triggers y auditoría |
| 3 | `04_cavalero_vista_estado_mesa_v4.sql` | Vistas (estado de las mesas y resumen del cierre) |
| 4 | `05_cavalero_intento_pago_tarjeta.sql` | Intentos de pago con tarjeta (PayPal) |
| 5 | `06_cavalero_tiempo_estimado.sql` | Tiempo estimado de cada pedido |

## 2. Backend

```bash
cd bolon-house-backend
npm install
cp .env.example .env      # y completa los valores (ver tabla de abajo)
npm run catalogo           # carga las categorías y el menú inicial
npm run crear-admin        # crea el primer administrador (pide los datos por consola)
npm run dev                # corre en http://localhost:5000
```

Variables principales del `.env` (el archivo `.env` **no se sube al repositorio**):

| Variable | Para qué sirve |
|---|---|
| `DATABASE_URL` | Conexión a PostgreSQL: `postgresql://usuario:CONTRASENA@localhost:5432/cavalero` |
| `JWT_SECRET` | Clave para firmar las sesiones. Usa un valor largo y aleatorio, nunca el de ejemplo |
| `GEMINI_API_KEY`, `GEMINI_MODELO` | Inteligencia artificial que interpreta los mensajes de WhatsApp |
| `WA_PHONE_NUMBER_ID`, `WA_BUSINESS_ACCOUNT_ID`, `WA_TOKEN` | Número y cuenta de WhatsApp Business (API de Meta) |
| `META_VERIFY_TOKEN` | Texto que Meta usa para verificar el webhook |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | Pagos con tarjeta en modo de pruebas (sandbox) |
| `TRANSFERENCIA_*` | Cuenta bancaria que se envía a los clientes para el pago por transferencia |

## 3. Frontend

```bash
cd bolon-house-frontend
npm install
cp .env.example .env      # URL de la API y datos de la cuenta para transferencias
npm run dev                # corre en http://localhost:5173 (o el puerto que indique Vite)
```

`VITE_API_URL` debe apuntar al backend (por defecto `http://localhost:5000/api`).
Los datos `VITE_TRANSFERENCIA_*` deben coincidir con los `TRANSFERENCIA_*` del backend.

## 4. Asistente virtual de WhatsApp

El asistente recibe los mensajes por un *webhook*: Meta los envía a una URL pública con HTTPS que
llega al backend. En desarrollo se usa un túnel de Cloudflare:

```bash
cloudflared tunnel --url http://localhost:5000      # muestra una URL https://xxxx.trycloudflare.com
cd bolon-house-backend
npm run webhook -- https://xxxx.trycloudflare.com   # le indica a Meta la URL del túnel
```

La URL del túnel rápido cambia cada vez que se abre: hay que volver a ejecutar `npm run webhook`.
Con el número de prueba de Meta solo responde a los números agregados como destinatarios.

Qué puede hacer el cliente por WhatsApp:

- Ver el **menú interactivo** por categorías y armar su pedido (retiro o domicilio).
- Recibir el resumen con subtotal, IVA, total y **tiempo estimado**, y confirmar.
- Pagar por **transferencia** enviando la foto del comprobante; el pedido pasa a cocina.
- **Reservar** una mesa (el sistema asigna una mesa libre) y **cancelar** reservas o pedidos.
- Recibir el **comprobante en PDF** cuando el pedido se cobra o se entrega.

## 5. Pruebas automáticas

```bash
cd bolon-house-backend
npm test
```

60 escenarios: 49 de conversación del asistente (mensajes incompletos, errores de interpretación de
la IA, cancelaciones, reservas simultáneas y ausencia de disponibilidad) y 11 del cambio de mesa de
una reserva por el mesero (mesa ocupada o sin capacidad, aviso al cliente y falla de WhatsApp). Usan la base real dentro
de una transacción que se revierte al final (no dejan datos) y simulan Meta y Gemini, así que no
envían mensajes reales ni gastan la cuota de la IA.

## 6. Flujo para probar la aplicación

1. Corre el backend y el frontend en paralelo.
2. Inicia sesión con el administrador creado con `npm run crear-admin` y crea los usuarios de cada rol.
3. Como **cajero**, abre la caja en **Cierre de Caja** (todo cobro y gasto se registra en la caja abierta).
4. Como **mesero**, toma pedidos desde **Mesas** y, si hace falta, cambia la mesa de una reserva con **Cambiar mesa** (el cliente recibe el aviso por WhatsApp); como **cocina**, avanza su estado en **Órdenes**.
5. Como **cajero**, cobra los pedidos (efectivo, transferencia o tarjeta) y cierra la caja:
   las ventas y los gastos los calcula la base de datos.
6. Como **administrador**, revisa el **Dashboard**, **Reportes**, **Productos**, **Usuarios** y el historial de cierres.

## 7. Postman

Importa `bolon-house-postman.json` para probar la API por separado del frontend.

### Endpoints principales

| Método | Ruta | Acceso |
|---|---|---|
| POST | /api/auth/register | público |
| POST | /api/auth/login | público |
| POST | /api/auth/logout | privado |
| GET  | /api/auth/me | privado |
| GET  | /api/auth/usuarios | admin |
| PUT  | /api/auth/usuarios/:id | admin |
| DELETE | /api/auth/usuarios/:id | admin |
| GET  | /api/productos | público |
| GET  | /api/productos/:id | público |
| POST | /api/productos | admin |
| PUT  | /api/productos/:id | admin |
| DELETE | /api/productos/:id | admin |
| GET  | /api/mesas | privado |
| PUT  | /api/mesas/reservas/:id/mesa | mesero, admin (cambia la mesa de una reserva y avisa al cliente por WhatsApp) |
| GET  | /api/pedidos | privado |
| GET  | /api/pedidos/:id | privado |
| POST | /api/pedidos | cajero, mesero |
| PUT  | /api/pedidos/:id | privado |
| POST | /api/pedidos/:id/tiempo | cocina |
| GET  | /api/pedidos/:id/transferencia | cajero, admin |
| DELETE | /api/pedidos/:id | admin |
| POST | /api/cobros | privado (no cocina) |
| POST | /api/facturas | privado (no cocina) |
| GET  | /api/facturas/:id | privado (no cocina) |
| GET  | /api/paypal/token | privado (no cocina) |
| POST | /api/paypal/ordenes | privado (no cocina) |
| POST | /api/paypal/ordenes/:orderId/capturar | privado (no cocina) |
| GET  | /api/cierres/actual | cajero, admin |
| POST | /api/cierres/abrir | cajero, admin |
| POST | /api/cierres/cerrar | cajero, admin |
| GET  | /api/cierres | cajero, admin |
| POST | /api/gastos | privado |
| GET  | /api/gastos/hoy | privado |
| DELETE | /api/gastos/:id | privado |
| GET  | /api/empleados | admin |
| GET  | /api/empleados/usuario/:idUsuario | admin |
| PUT  | /api/empleados/usuario/:idUsuario | admin |
| GET/POST | /api/whatsapp/webhook | Meta |

## 8. Nota sobre el Menú vs Productos administrados

La pantalla **Menú** y **Nuevo Pedido** usan el catálogo visual original del diseño (con variantes
de relleno/masa). Cada ítem está vinculado a su producto real en PostgreSQL mediante el campo
`codigoMenu` (`codigo_menu`), así que los pedidos que se crean sí quedan guardados con datos reales.
La pantalla **Productos** (panel admin) sí lee y escribe directamente contra la API: ahí puedes
crear, editar o eliminar productos y ver el CRUD completo en acción.

## Autores

- Anthony Alexi Valero Moran
- Angela Dennisse Cavero Mosquera
