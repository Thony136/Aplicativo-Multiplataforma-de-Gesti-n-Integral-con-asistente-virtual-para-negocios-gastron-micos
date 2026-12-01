-- =====================================================
-- Cavalero & Co. - Reglas avanzadas v4 (PostgreSQL)
-- Archivo 2 de 2. Ejecutar DESPUES del archivo 01 v4.
-- No importar en Lucidchart: son reglas, no estructura.
-- =====================================================

-- 1) Anti doble reserva: una mesa no puede tener dos reservas
--    que se solapen en el tiempo (las canceladas no cuentan).
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE TB_T_reservacion
    ADD CONSTRAINT ex_reservacion_sin_solape
    EXCLUDE USING gist (
        id_mesa WITH =,
        tsrange(fecha_hora, fecha_hora + duracion_min * INTERVAL '1 minute') WITH &&
    )
    WHERE (estado <> 'cancelada');

-- 1b) La reserva no puede superar la capacidad de la mesa asignada
CREATE OR REPLACE FUNCTION fn_validar_capacidad_reserva() RETURNS trigger AS $$
DECLARE v_capacidad INT;
BEGIN
    SELECT capacidad INTO v_capacidad FROM TB_M_mesa WHERE id_mesa = NEW.id_mesa;
    IF NEW.personas > v_capacidad THEN
        RAISE EXCEPTION 'La mesa % admite % personas y la reserva es para %',
            NEW.id_mesa, v_capacidad, NEW.personas;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_reservacion_capacidad
    BEFORE INSERT OR UPDATE OF id_mesa, personas ON TB_T_reservacion
    FOR EACH ROW EXECUTE FUNCTION fn_validar_capacidad_reserva();

-- 2) Cierre de caja: columnas calculadas por la base de datos
--    efectivo_esperado = inicial + ventas en efectivo - gastos
--    diferencia        = contado - esperado (queda vacia mientras la caja esta abierta)
ALTER TABLE TB_T_cierre_caja
    ADD COLUMN efectivo_esperado NUMERIC(10,2)
        GENERATED ALWAYS AS (monto_inicial + ventas_efectivo - total_gastos) STORED,
    ADD COLUMN diferencia NUMERIC(10,2)
        GENERATED ALWAYS AS (efectivo_contado - (monto_inicial + ventas_efectivo - total_gastos)) STORED;

-- Solo puede haber una caja abierta a la vez
CREATE UNIQUE INDEX uq_cierre_una_abierta ON TB_T_cierre_caja (estado) WHERE estado = 'abierta';

-- 3) Cambio del cobro en efectivo (NULL en transferencia y tarjeta)
ALTER TABLE TB_T_pago
    ADD COLUMN cambio NUMERIC(10,2)
        GENERATED ALWAYS AS (monto_recibido - monto) STORED;

-- 4) Tiempo que tardo el asistente en responder cada mensaje (RNF09), en milisegundos
ALTER TABLE TB_T_mensaje_whatsapp
    ADD COLUMN tiempo_respuesta_ms INT
        GENERATED ALWAYS AS (
            (EXTRACT(EPOCH FROM (fecha_respuesta - fecha_recepcion)) * 1000)::INT
        ) STORED;

-- 5) Numero de pedido consecutivo mediante secuencia
CREATE SEQUENCE seq_pedido START 1;
ALTER TABLE TB_T_pedido ALTER COLUMN numero SET DEFAULT nextval('seq_pedido');
ALTER SEQUENCE seq_pedido OWNED BY TB_T_pedido.numero;

-- 6) Una sola conversacion activa por numero de WhatsApp
CREATE UNIQUE INDEX uq_conversacion_activa ON TB_T_conversacion_whatsapp (telefono) WHERE estado = 'activa';

-- 7) Indices para las consultas mas frecuentes
CREATE INDEX idx_pedido_estado_fecha ON TB_T_pedido (estado, fecha_creacion DESC);
CREATE INDEX idx_pedido_mesa         ON TB_T_pedido (id_mesa) WHERE id_mesa IS NOT NULL;
CREATE INDEX idx_pedido_pago         ON TB_T_pedido (id_pago) WHERE id_pago IS NOT NULL;
CREATE INDEX idx_pedido_sin_cobrar   ON TB_T_pedido (fecha_creacion) WHERE id_pago IS NULL AND estado <> 'cancelado';
CREATE INDEX idx_pedido_origen       ON TB_T_pedido (origen);
CREATE INDEX idx_detalle_pedido      ON TB_T_detalle_pedido (id_pedido);
CREATE INDEX idx_pago_cierre         ON TB_T_pago (id_cierre);
CREATE INDEX idx_gasto_cierre        ON TB_T_gasto (id_cierre);
CREATE INDEX idx_reservacion_fecha   ON TB_T_reservacion (fecha_hora);
CREATE INDEX idx_mensaje_conversacion ON TB_T_mensaje_whatsapp (id_conversacion, fecha_recepcion);

-- 8) Anulaciones (v4): pagos y gastos no se borran, se anulan.
--    a) Un registro anulado no vuelve a activarse.
--    b) No se puede anular un pago ni un gasto de una caja ya cerrada (el cierre guarda
--       totales; anular despues los dejaria desactualizados).
--    c) Al anular un pago, los pedidos que cubria vuelven a "pendiente de cobro"
--       (id_pago = NULL; su estado de preparacion no cambia) y su recibo queda 'anulada'.
--       Para cobrar de nuevo se crea un pago nuevo (con su propio recibo).
CREATE OR REPLACE FUNCTION fn_validar_anulacion() RETURNS trigger AS $$
DECLARE
    v_estado_caja TEXT;
BEGIN
    IF OLD.estado = 'anulado' AND NEW.estado <> 'anulado' THEN
        RAISE EXCEPTION 'Un registro anulado no puede volver a activarse';
    END IF;
    IF NEW.estado = 'anulado' AND OLD.estado <> 'anulado' THEN
        SELECT estado INTO v_estado_caja FROM TB_T_cierre_caja WHERE id_cierre = NEW.id_cierre;
        IF v_estado_caja = 'cerrada' THEN
            RAISE EXCEPTION 'No se puede anular: la caja de este registro ya esta cerrada';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_pago_validar_anulacion
    BEFORE UPDATE OF estado ON TB_T_pago
    FOR EACH ROW EXECUTE FUNCTION fn_validar_anulacion();

CREATE TRIGGER trg_gasto_validar_anulacion
    BEFORE UPDATE OF estado ON TB_T_gasto
    FOR EACH ROW EXECUTE FUNCTION fn_validar_anulacion();

CREATE OR REPLACE FUNCTION fn_pago_anulado() RETURNS trigger AS $$
BEGIN
    UPDATE TB_T_pedido  SET id_pago = NULL      WHERE id_pago = NEW.id_pago;
    UPDATE TB_T_factura SET estado = 'anulada'  WHERE id_pago = NEW.id_pago AND estado = 'emitida';
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_pago_anulado
    AFTER UPDATE OF estado ON TB_T_pago
    FOR EACH ROW WHEN (OLD.estado <> 'anulado' AND NEW.estado = 'anulado')
    EXECUTE FUNCTION fn_pago_anulado();

-- 9) Datos iniciales (antes de los triggers, para que no llenen la auditoria)
INSERT INTO TB_M_mesa (numero, capacidad)
SELECT n, 4 FROM generate_series(1, 7) AS n;

INSERT INTO TB_M_configuracion_negocio (nombre, porcentaje_iva)
VALUES ('Cavalero & Co.', 15.00);

-- 10) Auditoria automatica mediante triggers (RNF11).
--    El backend debe indicar quien actua al inicio de cada transaccion:
--        SELECT set_config('app.id_usuario', '<id del usuario>', true);
--    Los eventos 'login' los inserta el backend directamente en auditoria.
--    Se auditan 11 tablas. No se auditan las del asistente virtual (conversacion y
--    mensaje: ya son un historial) ni las variantes (las define el negocio).
CREATE OR REPLACE FUNCTION fn_auditar() RETURNS trigger AS $$
DECLARE
    v_pk      TEXT  := TG_ARGV[0];  -- nombre de la columna PK de la tabla
    v_usuario INT   := NULLIF(current_setting('app.id_usuario', true), '')::INT;
    v_old     JSONB;
    v_new     JSONB;
    v_id      INT;
    v_accion  TEXT;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_accion := 'crear';
        v_new := to_jsonb(NEW) - 'password_hash';
        v_id  := (v_new ->> v_pk)::INT;
    ELSIF TG_OP = 'UPDATE' THEN
        v_accion := 'actualizar';
        v_old := to_jsonb(OLD) - 'password_hash';
        v_new := to_jsonb(NEW) - 'password_hash';
        IF v_old = v_new THEN
            RETURN NULL;  -- sin cambios reales, no se registra
        END IF;
        v_id := (v_new ->> v_pk)::INT;
    ELSE
        v_accion := 'eliminar';
        v_old := to_jsonb(OLD) - 'password_hash';
        v_id  := (v_old ->> v_pk)::INT;
    END IF;

    INSERT INTO TB_A_auditoria (id_usuario, tabla, id_registro, accion, valores_anteriores, valores_nuevos)
    VALUES (v_usuario, TG_TABLE_NAME, v_id, v_accion, v_old, v_new);

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_aud_usuario     AFTER INSERT OR UPDATE OR DELETE ON TB_M_usuario     FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_usuario');
CREATE TRIGGER trg_aud_empleado    AFTER INSERT OR UPDATE OR DELETE ON TB_M_empleado    FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_empleado');
CREATE TRIGGER trg_aud_categoria   AFTER INSERT OR UPDATE OR DELETE ON TB_M_categoria   FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_categoria');
CREATE TRIGGER trg_aud_producto    AFTER INSERT OR UPDATE OR DELETE ON TB_M_producto    FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_producto');
CREATE TRIGGER trg_aud_mesa        AFTER INSERT OR UPDATE OR DELETE ON TB_M_mesa        FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_mesa');
CREATE TRIGGER trg_aud_pedido      AFTER INSERT OR UPDATE OR DELETE ON TB_T_pedido      FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_pedido');
CREATE TRIGGER trg_aud_pago        AFTER INSERT OR UPDATE OR DELETE ON TB_T_pago        FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_pago');
CREATE TRIGGER trg_aud_factura     AFTER INSERT OR UPDATE OR DELETE ON TB_T_factura     FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_factura');
CREATE TRIGGER trg_aud_gasto       AFTER INSERT OR UPDATE OR DELETE ON TB_T_gasto       FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_gasto');
CREATE TRIGGER trg_aud_cierre      AFTER INSERT OR UPDATE OR DELETE ON TB_T_cierre_caja FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_cierre');
CREATE TRIGGER trg_aud_reservacion AFTER INSERT OR UPDATE OR DELETE ON TB_T_reservacion FOR EACH ROW EXECUTE FUNCTION fn_auditar('id_reserva');

CREATE INDEX idx_auditoria_tabla_reg ON TB_A_auditoria (tabla, id_registro);
CREATE INDEX idx_auditoria_usuario   ON TB_A_auditoria (id_usuario);
CREATE INDEX idx_auditoria_fecha     ON TB_A_auditoria (fecha DESC);
