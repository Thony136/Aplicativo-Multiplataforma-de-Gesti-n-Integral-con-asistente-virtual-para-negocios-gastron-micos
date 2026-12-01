-- =====================================================
-- Cavalero & Co. - Intentos de pago con tarjeta (PayPal, modo de pruebas)
-- Archivo 5. Ejecutar DESPUES de 01, 02 y 04 (v4). Se puede ejecutar una sola vez.
--
-- El servidor (no el navegador) decide que pedidos se cobran y cuanto: al crear la orden
-- de PayPal se guarda aqui el intento, y al capturar solo se acepta si el intento sigue
-- 'creada'. Si PayPal cobra pero el sistema no logra registrar el cobro, el intento queda
-- 'cobro_pendiente' con el id de la transaccion, para que el administrador lo resuelva.
-- Nunca se guarda el numero de la tarjeta ni el CVV (RNF04).
-- =====================================================

CREATE TABLE TB_T_intento_pago_tarjeta (
    id_intento INT GENERATED ALWAYS AS IDENTITY,
    order_id VARCHAR(64) NOT NULL,
    id_usuario INT NOT NULL,
    -- cobro registrado cuando el intento termina 'cobrada'
    id_pago INT NULL,
    descuento_tipo VARCHAR(12) NOT NULL DEFAULT 'monto',
    descuento_valor NUMERIC(10,2) NOT NULL DEFAULT 0,
    propina NUMERIC(10,2) NOT NULL DEFAULT 0,
    total NUMERIC(10,2) NOT NULL,
    nombre_cliente VARCHAR(150) NULL,
    identificacion VARCHAR(13) NULL,
    con_factura BOOLEAN NOT NULL DEFAULT FALSE,
    -- creada -> procesando -> cobrada | rechazada | cobro_pendiente ; anulada = reemplazada o pedidos ya no cobrables
    estado VARCHAR(16) NOT NULL DEFAULT 'creada',
    id_transaccion VARCHAR(30) NULL,
    fecha_creacion TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    fecha_actualizacion TIMESTAMPTZ NULL,
    CONSTRAINT pk_intento_pago_tarjeta PRIMARY KEY (id_intento),
    CONSTRAINT uq_intento_order UNIQUE (order_id),
    CONSTRAINT fk_intento_usuario FOREIGN KEY (id_usuario)
        REFERENCES TB_M_usuario (id_usuario),
    CONSTRAINT fk_intento_pago FOREIGN KEY (id_pago)
        REFERENCES TB_T_pago (id_pago),
    CONSTRAINT ck_intento_estado CHECK (estado IN
        ('creada','procesando','cobrada','rechazada','cobro_pendiente','anulada')),
    CONSTRAINT ck_intento_descuento_tipo CHECK (descuento_tipo IN ('monto','porcentaje')),
    CONSTRAINT ck_intento_montos CHECK (total > 0 AND descuento_valor >= 0 AND propina >= 0),
    CONSTRAINT ck_intento_cobrada CHECK ((estado = 'cobrada') = (id_pago IS NOT NULL))
);

-- Pedidos que cubre cada intento (relacion muchos a muchos)
CREATE TABLE TB_T_intento_pago_pedido (
    id_intento INT NOT NULL,
    id_pedido INT NOT NULL,
    CONSTRAINT pk_intento_pago_pedido PRIMARY KEY (id_intento, id_pedido),
    CONSTRAINT fk_ipp_intento FOREIGN KEY (id_intento)
        REFERENCES TB_T_intento_pago_tarjeta (id_intento) ON DELETE CASCADE,
    CONSTRAINT fk_ipp_pedido FOREIGN KEY (id_pedido)
        REFERENCES TB_T_pedido (id_pedido) ON DELETE CASCADE
);

CREATE INDEX idx_intento_estado ON TB_T_intento_pago_tarjeta (estado);
CREATE INDEX idx_ipp_pedido     ON TB_T_intento_pago_pedido (id_pedido);

-- Auditoria (misma funcion fn_auditar del archivo 02)
CREATE TRIGGER trg_aud_intento_tarjeta AFTER INSERT OR UPDATE OR DELETE ON TB_T_intento_pago_tarjeta
    FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_intento');
