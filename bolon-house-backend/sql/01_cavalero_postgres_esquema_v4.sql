-- =====================================================
-- Cavalero & Co. - Esquema relacional v4 (PostgreSQL)
-- Archivo 1 de 2: tablas, llaves primarias/foraneas y restricciones.
-- Incluye el asistente virtual de WhatsApp (reservas y pedidos).
-- Nomenclatura: TB_M_ = tabla maestra (datos base del negocio);
--               TB_T_ = tabla transaccional (operaciones y registros);
--               TB_A_ = tabla de auditoria (bitacora inmutable).
-- v4: TB_A_auditoria pasa a TB_A_auditoria y las 8 tablas que no tenian campo de
--     estado lo reciben (activo / estado).
-- Para dibujar el MER en Lucidchart usar el archivo
-- 03_cavalero_erd_lucidchart_v4.sql (misma estructura, solo PK/FK).
-- =====================================================

-- ---------- CATALOGO ----------

CREATE TABLE TB_M_categoria (
    id_categoria INT GENERATED ALWAYS AS IDENTITY,
    nombre VARCHAR(100) NOT NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_categoria PRIMARY KEY (id_categoria),
    CONSTRAINT uq_categoria_nombre UNIQUE (nombre)
);

CREATE TABLE TB_M_producto (
    id_producto INT GENERATED ALWAYS AS IDENTITY,
    id_categoria INT NOT NULL,
    codigo_menu VARCHAR(20) NOT NULL,
    nombre VARCHAR(150) NOT NULL,
    descripcion VARCHAR(300) NULL,
    precio NUMERIC(10,2) NOT NULL,
    -- TRUE: al precio del menu se le suma el IVA. FALSE: el producto no paga IVA.
    aplica_iva BOOLEAN NOT NULL DEFAULT TRUE,
    disponible BOOLEAN NOT NULL DEFAULT TRUE,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_producto PRIMARY KEY (id_producto),
    CONSTRAINT uq_producto_codigo UNIQUE (codigo_menu),
    CONSTRAINT fk_producto_categoria FOREIGN KEY (id_categoria)
        REFERENCES TB_M_categoria (id_categoria),
    CONSTRAINT ck_producto_precio CHECK (precio >= 0)
);

-- Variantes predefinidas por el negocio (ej. tipo de masa, presentacion)
CREATE TABLE TB_M_variante (
    id_variante INT GENERATED ALWAYS AS IDENTITY,
    nombre VARCHAR(60) NOT NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_variante PRIMARY KEY (id_variante),
    CONSTRAINT uq_variante_nombre UNIQUE (nombre)
);

-- Opciones de cada variante y su recargo
CREATE TABLE TB_M_opcion_variante (
    id_opcion INT GENERATED ALWAYS AS IDENTITY,
    id_variante INT NOT NULL,
    nombre VARCHAR(60) NOT NULL,
    recargo NUMERIC(10,2) NOT NULL DEFAULT 0,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_opcion_variante PRIMARY KEY (id_opcion),
    CONSTRAINT uq_opcion_variante UNIQUE (id_variante, nombre),
    CONSTRAINT fk_opcion_variante FOREIGN KEY (id_variante)
        REFERENCES TB_M_variante (id_variante) ON DELETE CASCADE,
    CONSTRAINT ck_opcion_recargo CHECK (recargo >= 0)
);

-- Que variantes admite cada producto (relacion muchos a muchos)
CREATE TABLE TB_M_producto_variante (
    id_producto INT NOT NULL,
    id_variante INT NOT NULL,
    CONSTRAINT pk_producto_variante PRIMARY KEY (id_producto, id_variante),
    CONSTRAINT fk_pv_producto FOREIGN KEY (id_producto)
        REFERENCES TB_M_producto (id_producto) ON DELETE CASCADE,
    CONSTRAINT fk_pv_variante FOREIGN KEY (id_variante)
        REFERENCES TB_M_variante (id_variante) ON DELETE CASCADE
);

-- ---------- LOCAL, PERSONAL Y SEGURIDAD ----------

-- El estado de la mesa (disponible, ocupada, por cobrar) NO se guarda:
-- se calcula a partir de los pedidos abiertos de la mesa y de las reservas.
CREATE TABLE TB_M_mesa (
    id_mesa INT GENERATED ALWAYS AS IDENTITY,
    numero INT NOT NULL,
    capacidad INT NOT NULL DEFAULT 4,
    activa BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_mesa PRIMARY KEY (id_mesa),
    CONSTRAINT uq_mesa_numero UNIQUE (numero),
    CONSTRAINT ck_mesa_capacidad CHECK (capacidad >= 1)
);

CREATE TABLE TB_M_usuario (
    id_usuario INT GENERATED ALWAYS AS IDENTITY,
    nombre VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    rol VARCHAR(20) NOT NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    fecha_creacion TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pk_usuario PRIMARY KEY (id_usuario),
    CONSTRAINT uq_usuario_email UNIQUE (email),
    CONSTRAINT ck_usuario_rol CHECK (rol IN ('admin','cajero','mesero','cocina'))
);

-- Ficha del empleado (relacion 1 a 1 con usuario). Solo la ve el administrador.
CREATE TABLE TB_M_empleado (
    id_empleado INT GENERATED ALWAYS AS IDENTITY,
    id_usuario INT NOT NULL,
    cedula VARCHAR(10) NOT NULL,
    nombres VARCHAR(100) NOT NULL,
    apellidos VARCHAR(100) NOT NULL,
    fecha_nacimiento DATE NULL,
    telefono VARCHAR(30) NULL,
    direccion VARCHAR(200) NULL,
    contacto_emergencia_nombre VARCHAR(150) NULL,
    contacto_emergencia_telefono VARCHAR(30) NULL,
    cargo VARCHAR(60) NULL,
    fecha_ingreso DATE NOT NULL,
    tipo_contrato VARCHAR(30) NULL,
    turno VARCHAR(30) NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    fecha_salida DATE NULL,
    afiliado BOOLEAN NOT NULL DEFAULT FALSE,
    numero_afiliacion VARCHAR(20) NULL,
    fecha_afiliacion DATE NULL,
    CONSTRAINT pk_empleado PRIMARY KEY (id_empleado),
    CONSTRAINT uq_empleado_usuario UNIQUE (id_usuario),
    CONSTRAINT uq_empleado_cedula UNIQUE (cedula),
    CONSTRAINT fk_empleado_usuario FOREIGN KEY (id_usuario)
        REFERENCES TB_M_usuario (id_usuario),
    CONSTRAINT ck_empleado_cedula CHECK (cedula ~ '^[0-9]{10}$'),
    CONSTRAINT ck_empleado_salida CHECK (fecha_salida IS NULL OR fecha_salida >= fecha_ingreso),
    CONSTRAINT ck_empleado_afiliacion CHECK (
        (afiliado AND numero_afiliacion IS NOT NULL)
        OR (NOT afiliado AND numero_afiliacion IS NULL AND fecha_afiliacion IS NULL)
    )
);

-- ---------- ASISTENTE VIRTUAL (WhatsApp) ----------

-- Una conversacion por cliente (numero de WhatsApp). Mientras esta activa guarda
-- en "contexto" los datos reunidos y el resumen que el cliente aun no confirma.
-- Asi la conversacion sobrevive si el servidor se reinicia.
CREATE TABLE TB_T_conversacion_whatsapp (
    id_conversacion INT GENERATED ALWAYS AS IDENTITY,
    telefono VARCHAR(30) NOT NULL,
    nombre_cliente VARCHAR(150) NULL,
    estado VARCHAR(12) NOT NULL DEFAULT 'activa',
    flujo VARCHAR(10) NULL,
    contexto JSONB NULL,
    fecha_inicio TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    fecha_ultimo_mensaje TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pk_conversacion PRIMARY KEY (id_conversacion),
    CONSTRAINT ck_conversacion_estado CHECK (estado IN ('activa','finalizada','expirada')),
    CONSTRAINT ck_conversacion_flujo CHECK (flujo IS NULL OR flujo IN ('reserva','pedido'))
);

-- Cada mensaje recibido o enviado. Para los mensajes entrantes se guarda cuando
-- se recibio y cuando se respondio (permite medir el tiempo de respuesta, RNF09).
CREATE TABLE TB_T_mensaje_whatsapp (
    id_mensaje BIGINT GENERATED ALWAYS AS IDENTITY,
    id_conversacion INT NOT NULL,
    id_mensaje_meta VARCHAR(120) NULL,
    direccion VARCHAR(10) NOT NULL,
    contenido TEXT NOT NULL,
    intencion VARCHAR(12) NULL,
    fecha_recepcion TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    fecha_respuesta TIMESTAMPTZ NULL,
    -- recibido: llego al webhook; procesado: interpretado; enviado: respuesta entregada a Meta; error: fallo
    estado VARCHAR(10) NOT NULL DEFAULT 'recibido',
    CONSTRAINT pk_mensaje PRIMARY KEY (id_mensaje),
    CONSTRAINT ck_mensaje_estado CHECK (estado IN ('recibido','procesado','enviado','error')),
    CONSTRAINT uq_mensaje_meta UNIQUE (id_mensaje_meta),
    CONSTRAINT fk_mensaje_conversacion FOREIGN KEY (id_conversacion)
        REFERENCES TB_T_conversacion_whatsapp (id_conversacion),
    CONSTRAINT ck_mensaje_direccion CHECK (direccion IN ('entrante','saliente')),
    CONSTRAINT ck_mensaje_intencion CHECK (intencion IS NULL
        OR intencion IN ('reservar','consultar','cancelar','pedir','otro')),
    CONSTRAINT ck_mensaje_respuesta CHECK (fecha_respuesta IS NULL OR fecha_respuesta >= fecha_recepcion)
);

-- La reserva la crea el asistente: verifica disponibilidad y confirma con una mesa asignada.
-- Si no hay mesa disponible no se crea ninguna fila. El cliente puede cancelar.
-- fecha_hora es TIMESTAMP (sin zona): hora local del restaurante (necesario para la
-- restriccion anti-solape del archivo 2).
CREATE TABLE TB_T_reservacion (
    id_reserva INT GENERATED ALWAYS AS IDENTITY,
    id_mesa INT NOT NULL,
    id_conversacion INT NULL,
    nombre_cliente VARCHAR(150) NOT NULL,
    telefono VARCHAR(30) NOT NULL,
    personas INT NOT NULL,
    fecha_hora TIMESTAMP NOT NULL,
    duracion_min INT NOT NULL DEFAULT 90,
    estado VARCHAR(12) NOT NULL DEFAULT 'confirmada',
    notas VARCHAR(300) NULL,
    fecha_creacion TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    fecha_cancelacion TIMESTAMPTZ NULL,
    CONSTRAINT pk_reservacion PRIMARY KEY (id_reserva),
    CONSTRAINT fk_reservacion_mesa FOREIGN KEY (id_mesa)
        REFERENCES TB_M_mesa (id_mesa),
    CONSTRAINT fk_reservacion_conversacion FOREIGN KEY (id_conversacion)
        REFERENCES TB_T_conversacion_whatsapp (id_conversacion),
    CONSTRAINT ck_reservacion_personas CHECK (personas >= 1),
    CONSTRAINT ck_reservacion_duracion CHECK (duracion_min > 0),
    CONSTRAINT ck_reservacion_estado CHECK (estado IN ('confirmada','cancelada')),
    CONSTRAINT ck_reservacion_cancelacion CHECK ((estado = 'cancelada') = (fecha_cancelacion IS NOT NULL))
);

-- ---------- CAJA ----------

CREATE TABLE TB_T_cierre_caja (
    id_cierre INT GENERATED ALWAYS AS IDENTITY,
    estado VARCHAR(10) NOT NULL DEFAULT 'abierta',
    -- Apertura: quien abre la caja (cajero de turno) y con cuanto dinero
    id_usuario_apertura INT NOT NULL,
    fecha_apertura TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    monto_inicial NUMERIC(10,2) NOT NULL,
    -- Cierre: se completa cuando el cajero confirma el cierre
    id_usuario_cierre INT NULL,
    fecha_cierre TIMESTAMPTZ NULL,
    ventas_efectivo NUMERIC(10,2) NOT NULL DEFAULT 0,
    ventas_transferencia NUMERIC(10,2) NOT NULL DEFAULT 0,
    ventas_tarjeta NUMERIC(10,2) NOT NULL DEFAULT 0,
    total_gastos NUMERIC(10,2) NOT NULL DEFAULT 0,
    efectivo_contado NUMERIC(10,2) NULL,
    CONSTRAINT pk_cierre_caja PRIMARY KEY (id_cierre),
    CONSTRAINT fk_cierre_usuario_apertura FOREIGN KEY (id_usuario_apertura)
        REFERENCES TB_M_usuario (id_usuario),
    CONSTRAINT fk_cierre_usuario_cierre FOREIGN KEY (id_usuario_cierre)
        REFERENCES TB_M_usuario (id_usuario),
    CONSTRAINT ck_cierre_estado CHECK (estado IN ('abierta','cerrada')),
    CONSTRAINT ck_cierre_montos CHECK (monto_inicial >= 0 AND ventas_efectivo >= 0
        AND ventas_transferencia >= 0 AND ventas_tarjeta >= 0 AND total_gastos >= 0),
    CONSTRAINT ck_cierre_coherencia CHECK (
        (estado = 'abierta' AND id_usuario_cierre IS NULL AND fecha_cierre IS NULL AND efectivo_contado IS NULL)
        OR
        (estado = 'cerrada' AND id_usuario_cierre IS NOT NULL AND fecha_cierre IS NOT NULL
            AND efectivo_contado IS NOT NULL AND efectivo_contado >= 0
            AND fecha_cierre >= fecha_apertura)
    )
);

-- Un cobro (puede cubrir varios pedidos de una misma mesa). Siempre ocurre con la caja
-- abierta: id_cierre indica en que jornada entro la venta. id_usuario = quien cobro.
CREATE TABLE TB_T_pago (
    id_pago INT GENERATED ALWAYS AS IDENTITY,
    id_cierre INT NOT NULL,
    id_usuario INT NOT NULL,
    metodo VARCHAR(15) NOT NULL,
    monto NUMERIC(10,2) NOT NULL,
    monto_recibido NUMERIC(10,2) NULL,
    -- Tarjeta: solo tipo y voucher del terminal de pago (POS). NUNCA numero ni CVV (RNF04).
    tipo_tarjeta VARCHAR(10) NULL,
    numero_voucher VARCHAR(30) NULL,
    fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- anulado: no cuenta en el cierre de caja y los pedidos vuelven a pendiente de cobro (ver 02)
    estado VARCHAR(10) NOT NULL DEFAULT 'registrado',
    CONSTRAINT pk_pago PRIMARY KEY (id_pago),
    CONSTRAINT ck_pago_estado CHECK (estado IN ('registrado','anulado')),
    CONSTRAINT fk_pago_cierre FOREIGN KEY (id_cierre)
        REFERENCES TB_T_cierre_caja (id_cierre),
    CONSTRAINT fk_pago_usuario FOREIGN KEY (id_usuario)
        REFERENCES TB_M_usuario (id_usuario),
    CONSTRAINT ck_pago_metodo CHECK (metodo IN ('efectivo','transferencia','tarjeta')),
    CONSTRAINT ck_pago_tipo_tarjeta CHECK (tipo_tarjeta IN ('credito','debito')),
    CONSTRAINT ck_pago_monto CHECK (monto > 0),
    -- Solo el efectivo registra monto recibido, y debe alcanzar para pagar.
    CONSTRAINT ck_pago_recibido CHECK (
        (metodo = 'efectivo' AND (monto_recibido IS NULL OR monto_recibido >= monto))
        OR (metodo <> 'efectivo' AND monto_recibido IS NULL)
    ),
    CONSTRAINT ck_pago_voucher CHECK (
        (metodo = 'tarjeta' AND tipo_tarjeta IS NOT NULL AND numero_voucher IS NOT NULL)
        OR (metodo <> 'tarjeta' AND tipo_tarjeta IS NULL AND numero_voucher IS NULL)
    )
);

-- Recibo simple (comprobante interno, sin validez tributaria). Uno por cobro.
CREATE TABLE TB_T_factura (
    id_factura INT GENERATED ALWAYS AS IDENTITY,
    id_pago INT NOT NULL,
    numero_comprobante VARCHAR(20) NOT NULL,
    fecha_emision TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    nombre_cliente VARCHAR(150) NOT NULL DEFAULT 'Consumidor final',
    identificacion_cliente VARCHAR(20) NOT NULL DEFAULT '9999999999999',
    subtotal NUMERIC(10,2) NOT NULL,
    descuento NUMERIC(10,2) NOT NULL DEFAULT 0,
    iva NUMERIC(10,2) NOT NULL,
    porcentaje_iva NUMERIC(5,2) NOT NULL,
    propina NUMERIC(10,2) NOT NULL DEFAULT 0,
    total NUMERIC(10,2) NOT NULL,
    estado VARCHAR(10) NOT NULL DEFAULT 'emitida',
    CONSTRAINT pk_factura PRIMARY KEY (id_factura),
    CONSTRAINT ck_factura_estado CHECK (estado IN ('emitida','anulada')),
    CONSTRAINT uq_factura_pago UNIQUE (id_pago),
    CONSTRAINT uq_factura_numero UNIQUE (numero_comprobante),
    CONSTRAINT fk_factura_pago FOREIGN KEY (id_pago)
        REFERENCES TB_T_pago (id_pago),
    CONSTRAINT ck_factura_montos CHECK (subtotal >= 0 AND descuento >= 0 AND iva >= 0 AND propina >= 0),
    CONSTRAINT ck_factura_desglose CHECK (total = subtotal - descuento + iva + propina)
);

-- Todo gasto se registra con la caja abierta y queda ligado a ese cierre.
CREATE TABLE TB_T_gasto (
    id_gasto INT GENERATED ALWAYS AS IDENTITY,
    id_cierre INT NOT NULL,
    id_usuario INT NOT NULL,
    descripcion VARCHAR(200) NOT NULL,
    monto NUMERIC(10,2) NOT NULL,
    fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- El gasto no se elimina: se anula (queda el registro y la fecha de anulacion).
    estado VARCHAR(10) NOT NULL DEFAULT 'registrado',
    fecha_anulacion TIMESTAMPTZ NULL,
    CONSTRAINT pk_gasto PRIMARY KEY (id_gasto),
    CONSTRAINT ck_gasto_estado CHECK (estado IN ('registrado','anulado')),
    CONSTRAINT ck_gasto_anulacion CHECK ((estado = 'anulado') = (fecha_anulacion IS NOT NULL)),
    CONSTRAINT fk_gasto_cierre FOREIGN KEY (id_cierre)
        REFERENCES TB_T_cierre_caja (id_cierre),
    CONSTRAINT fk_gasto_usuario FOREIGN KEY (id_usuario)
        REFERENCES TB_M_usuario (id_usuario),
    CONSTRAINT ck_gasto_monto CHECK (monto > 0)
);

-- ---------- PEDIDOS ----------

-- Pedido tomado en el local (origen 'local', lo registra un colaborador) o recibido por
-- WhatsApp (origen 'whatsapp', sin colaborador, ya confirmado por el cliente).
-- Mientras id_pago sea NULL el pedido esta pendiente de cobro.
CREATE TABLE TB_T_pedido (
    id_pedido INT GENERATED ALWAYS AS IDENTITY,
    numero INT NOT NULL,
    origen VARCHAR(10) NOT NULL DEFAULT 'local',
    tipo_pedido VARCHAR(12) NOT NULL DEFAULT 'mesa',
    id_mesa INT NULL,
    id_usuario INT NULL,
    id_conversacion INT NULL,
    id_pago INT NULL,
    cliente VARCHAR(150) NULL,
    telefono_cliente VARCHAR(30) NULL,
    direccion_entrega VARCHAR(200) NULL,
    metodo_pago_previsto VARCHAR(15) NULL,
    confirmado_en TIMESTAMPTZ NULL,
    -- Desglose de la venta (el servidor lo calcula; el descuento se resta del subtotal
    -- sin IVA y la propina se suma al final sin pagar IVA).
    subtotal NUMERIC(10,2) NOT NULL,
    descuento_tipo VARCHAR(12) NOT NULL DEFAULT 'monto',
    descuento_valor NUMERIC(10,2) NOT NULL DEFAULT 0,
    descuento NUMERIC(10,2) NOT NULL DEFAULT 0,
    iva NUMERIC(10,2) NOT NULL,
    porcentaje_iva NUMERIC(5,2) NOT NULL DEFAULT 15,
    propina NUMERIC(10,2) NOT NULL DEFAULT 0,
    total NUMERIC(10,2) NOT NULL,
    estado VARCHAR(12) NOT NULL DEFAULT 'pendiente',
    notas VARCHAR(300) NULL,
    fecha_creacion TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pk_pedido PRIMARY KEY (id_pedido),
    CONSTRAINT uq_pedido_numero UNIQUE (numero),
    CONSTRAINT fk_pedido_mesa FOREIGN KEY (id_mesa)
        REFERENCES TB_M_mesa (id_mesa),
    CONSTRAINT fk_pedido_usuario FOREIGN KEY (id_usuario)
        REFERENCES TB_M_usuario (id_usuario),
    CONSTRAINT fk_pedido_conversacion FOREIGN KEY (id_conversacion)
        REFERENCES TB_T_conversacion_whatsapp (id_conversacion),
    CONSTRAINT fk_pedido_pago FOREIGN KEY (id_pago)
        REFERENCES TB_T_pago (id_pago),
    CONSTRAINT ck_pedido_origen CHECK (origen IN ('local','whatsapp')),
    CONSTRAINT ck_pedido_tipo CHECK (tipo_pedido IN ('mesa','para_llevar','retiro','domicilio')),
    CONSTRAINT ck_pedido_metodo_previsto CHECK (metodo_pago_previsto IS NULL
        OR metodo_pago_previsto IN ('efectivo','transferencia','tarjeta')),
    CONSTRAINT ck_pedido_total CHECK (total >= 0),
    CONSTRAINT ck_pedido_montos CHECK (subtotal >= 0 AND iva >= 0 AND descuento >= 0 AND propina >= 0 AND descuento_valor >= 0),
    CONSTRAINT ck_pedido_descuento_tipo CHECK (descuento_tipo IN ('monto','porcentaje')),
    CONSTRAINT ck_pedido_descuento_max CHECK (descuento <= subtotal AND (descuento_tipo <> 'porcentaje' OR descuento_valor <= 100)),
    CONSTRAINT ck_pedido_desglose CHECK (total = subtotal - descuento + iva + propina),
    CONSTRAINT ck_pedido_estado CHECK (estado IN ('pendiente','preparando','listo','entregado','cancelado')),
    -- Pedido del local: lo registra un colaborador y es de mesa o para llevar.
    -- Pedido de WhatsApp: sin colaborador, con conversacion, telefono y confirmacion del
    -- cliente, y es de retiro o domicilio. El pago es al recibir (metodo previsto: efectivo o transferencia).
    CONSTRAINT ck_pedido_origen_reglas CHECK (
        (origen = 'local' AND id_usuario IS NOT NULL AND tipo_pedido IN ('mesa','para_llevar')
            AND id_conversacion IS NULL AND confirmado_en IS NULL)
        OR
        (origen = 'whatsapp' AND id_usuario IS NULL AND tipo_pedido IN ('retiro','domicilio')
            AND id_conversacion IS NOT NULL AND telefono_cliente IS NOT NULL
            AND cliente IS NOT NULL AND confirmado_en IS NOT NULL
            AND (metodo_pago_previsto IS NULL OR metodo_pago_previsto <> 'tarjeta'))
    ),
    -- Un pedido de tipo mesa lleva mesa; los demas tipos no.
    CONSTRAINT ck_pedido_mesa CHECK ((tipo_pedido = 'mesa') = (id_mesa IS NOT NULL)),
    CONSTRAINT ck_pedido_direccion CHECK (tipo_pedido <> 'domicilio' OR direccion_entrega IS NOT NULL)
);

CREATE TABLE TB_T_detalle_pedido (
    id_detalle INT GENERATED ALWAYS AS IDENTITY,
    id_pedido INT NOT NULL,
    id_producto INT NOT NULL,
    nombre_producto VARCHAR(150) NOT NULL,
    cantidad INT NOT NULL,
    -- precio del menu mas los recargos de las variantes elegidas
    precio_unitario NUMERIC(10,2) NOT NULL,
    -- variantes elegidas (ej. "Masa: Mixta, Presentacion: Para llevar")
    personalizacion VARCHAR(300) NULL,
    -- copia de producto.aplica_iva al vender, para no alterar pedidos antiguos
    aplica_iva BOOLEAN NOT NULL DEFAULT TRUE,
    estado VARCHAR(10) NOT NULL DEFAULT 'activo',
    CONSTRAINT pk_detalle_pedido PRIMARY KEY (id_detalle),
    CONSTRAINT ck_detalle_estado CHECK (estado IN ('activo','anulado')),
    CONSTRAINT fk_detalle_pedido FOREIGN KEY (id_pedido)
        REFERENCES TB_T_pedido (id_pedido) ON DELETE CASCADE,
    CONSTRAINT fk_detalle_producto FOREIGN KEY (id_producto)
        REFERENCES TB_M_producto (id_producto),
    CONSTRAINT ck_detalle_cantidad CHECK (cantidad >= 1),
    CONSTRAINT ck_detalle_precio CHECK (precio_unitario >= 0)
);

-- ---------- NEGOCIO Y AUDITORIA ----------

-- Una sola fila con los datos del negocio (encabezado del recibo) y la tarifa de IVA vigente.
CREATE TABLE TB_M_configuracion_negocio (
    id_config SMALLINT NOT NULL DEFAULT 1,
    nombre VARCHAR(150) NOT NULL,
    ruc VARCHAR(13) NULL,
    direccion VARCHAR(200) NULL,
    telefono VARCHAR(30) NULL,
    porcentaje_iva NUMERIC(5,2) NOT NULL DEFAULT 15.00,
    CONSTRAINT pk_configuracion PRIMARY KEY (id_config),
    CONSTRAINT ck_configuracion_unica CHECK (id_config = 1)
);

-- Bitacora de auditoria (RNF11): quien hizo que, sobre que registro, antes y despues.
-- id_usuario admite NULL (intento de login con correo inexistente, pedido de WhatsApp)
-- y se conserva el historial aunque el usuario se elimine. Nunca guarda password_hash.
CREATE TABLE TB_A_auditoria (
    id_auditoria BIGINT GENERATED ALWAYS AS IDENTITY,
    id_usuario INT NULL,
    tabla VARCHAR(50) NOT NULL,
    id_registro INT NULL,
    accion VARCHAR(20) NOT NULL,
    valores_anteriores JSONB NULL,
    valores_nuevos JSONB NULL,
    fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pk_auditoria PRIMARY KEY (id_auditoria),
    CONSTRAINT fk_auditoria_usuario FOREIGN KEY (id_usuario)
        REFERENCES TB_M_usuario (id_usuario) ON DELETE SET NULL,
    CONSTRAINT ck_auditoria_accion CHECK (accion IN ('crear','actualizar','eliminar','login'))
);
