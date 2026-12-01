# Bolón House — Sistema de Ventas

Sistema de ventas para un local de desayunos (bolones, tigrillos, tortas, tortillas, especiales,
patacones, bebidas y extras), construido con React + Node.js/Express + PostgreSQL + JWT.

## Estructura del proyecto

```
bolon-house-backend/   -> API REST (Node + Express + PostgreSQL + JWT)
bolon-house-frontend/  -> Aplicacion React (login, dashboard, menu, pedidos, caja, usuarios)
```

## 1. Base de datos (PostgreSQL)

1. Crea la base `cavalero`.
2. Ejecuta los scripts del esquema v4 en este orden (por ejemplo, en el Query Tool de pgAdmin):
   `01_cavalero_postgres_esquema_v4.sql`, `02_cavalero_postgres_reglas_v4.sql`,
   `04_cavalero_vista_estado_mesa_v4.sql` y, por ultimo,
   `bolon-house-backend/sql/05_cavalero_intento_pago_tarjeta.sql` (pagos con tarjeta) y
   `bolon-house-backend/sql/06_cavalero_tiempo_estimado.sql` (tiempo estimado de cada pedido).

## 2. Backend

```bash
cd bolon-house-backend
npm install
cp .env.example .env      # y edita DATABASE_URL / JWT_SECRET
npm run catalogo           # carga las categorias y el menu inicial
npm run crear-admin        # crea el primer administrador (pide los datos por consola)
npm run dev                # corre en http://localhost:5000
```

`DATABASE_URL` tiene la forma `postgresql://usuario:CONTRASENA@localhost:5432/cavalero`.
El archivo `.env` no se sube al repositorio.

## 3. Frontend

```bash
cd bolon-house-frontend
npm install
npm run dev                # corre en http://localhost:5173 (o el puerto que indique Vite)
```

El frontend ya viene configurado para apuntar a `http://localhost:5000/api` (archivo `.env`).
Si el backend corre en otra URL, edita `VITE_API_URL` en ese archivo.

## 4. Flujo para probar

1. Corre el backend y el frontend en paralelo.
2. Entra a la app e inicia sesion con el administrador creado con `npm run crear-admin`.
3. Abre la caja en **Cierre de Caja** (todo cobro y todo gasto se registra en la caja abierta).
4. Revisa el **Menu**, crea un **Nuevo Pedido**, muévelo entre estados en **Pedidos** y cóbralo.
5. Cierra la caja: las ventas y los gastos los calcula la base de datos.
6. Como admin, entra a **Productos** y **Usuarios** para probar el CRUD completo.

## 5. Postman

Importa la coleccion de Postman (endpoints documentados abajo) para probar la API por separado
del frontend, tal como pide la rubrica.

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
| POST | /api/productos | admin |
| PUT  | /api/productos/:id | admin |
| DELETE | /api/productos/:id | admin |
| GET  | /api/pedidos | privado |
| POST | /api/pedidos | privado |
| PUT  | /api/pedidos/:id | privado |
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

## 6. Nota sobre el Menú vs Productos administrados

La pantalla **Menú** y **Nuevo Pedido** usan el catálogo visual original del diseño (con variantes
de relleno/masa). Cada ítem está vinculado a su producto real en PostgreSQL mediante el campo
`codigoMenu` (`codigo_menu`), así que los pedidos que se crean sí quedan guardados con datos reales.
La pantalla **Productos** (panel admin) sí lee y escribe directamente contra la API — ahí puedes
crear, editar o eliminar productos y ver el CRUD completo en acción.
