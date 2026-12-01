-- =============================================================================
-- Cavalero & Co. - Script 06: tiempo estimado de cada pedido
-- Ejecutar una sola vez sobre la base "cavalero" (despues de los scripts 01-05).
--
-- Al crear un pedido, el sistema calcula cuantos minutos tardara (cola de la cocina +
-- tamano y complejidad del pedido, maximo 45) y la hora estimada de entrega.
-- Las ordenes muestran una alerta 5 minutos antes de esa hora.
-- Los pedidos anteriores a este script quedan con estas columnas en NULL.
-- =============================================================================

ALTER TABLE TB_T_pedido
  ADD COLUMN IF NOT EXISTS minutos_estimados SMALLINT,
  ADD COLUMN IF NOT EXISTS entrega_estimada  TIMESTAMPTZ;

ALTER TABLE TB_T_pedido DROP CONSTRAINT IF EXISTS ck_pedido_minutos_estimados;
ALTER TABLE TB_T_pedido
  ADD CONSTRAINT ck_pedido_minutos_estimados
  CHECK (minutos_estimados IS NULL OR minutos_estimados BETWEEN 1 AND 45);

COMMENT ON COLUMN TB_T_pedido.minutos_estimados IS
  'Minutos estimados de elaboracion y entrega, calculados al crear el pedido (1 a 45)';
COMMENT ON COLUMN TB_T_pedido.entrega_estimada IS
  'Hora estimada en que el pedido debe estar listo (retiro/mesa) o entregado (domicilio)';

-- Para buscar rapido la cola de la cocina (pedidos pendientes o en preparacion)
CREATE INDEX IF NOT EXISTS ix_pedido_cola
  ON TB_T_pedido (fecha_creacion)
  WHERE estado IN ('pendiente', 'preparando');
