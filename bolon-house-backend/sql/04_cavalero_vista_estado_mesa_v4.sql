-- 04 (v4): vistas. 1) estado de mesa DERIVADO (no se guarda en TB_M_mesa). Ejecutar despues de 01 y 02.
-- Prioridad: ocupada > reservada > disponible.
-- ocupada   : hay pedido de mesa sin cobrar (id_pago NULL) y no cancelado.
-- reservada : hay reservacion confirmada en curso o que empieza en los proximos 60 min (ventana por confirmar con la ingeniera).
-- disponible: ninguna de las anteriores. Mesas con activa = FALSE no se listan.
CREATE OR REPLACE VIEW VW_estado_mesa AS
SELECT m.id_mesa, m.numero, m.capacidad,
  CASE
    WHEN EXISTS (SELECT 1 FROM TB_T_pedido p
                 WHERE p.id_mesa = m.id_mesa AND p.id_pago IS NULL AND p.estado <> 'cancelado')
      THEN 'ocupada'
    WHEN EXISTS (SELECT 1 FROM TB_T_reservacion r
                 WHERE r.id_mesa = m.id_mesa AND r.estado = 'confirmada'
                   AND now() >= r.fecha_hora - INTERVAL '60 minutes'
                   AND now() <  r.fecha_hora + (r.duracion_min || ' minutes')::interval)
      THEN 'reservada'
    ELSE 'disponible'
  END AS estado_mesa
FROM TB_M_mesa m WHERE m.activa;

-- 2) Resumen del cierre de caja EXCLUYENDO lo anulado (v4).
--    Para cada caja: ventas por metodo (solo pagos 'registrado') y total de gastos
--    (solo gastos 'registrado'). El backend usa estas cifras al cerrar la caja y las guarda
--    en TB_T_cierre_caja; efectivo_esperado y diferencia los calcula la tabla.
CREATE OR REPLACE VIEW VW_RESUMEN_CIERRE AS
SELECT c.id_cierre, c.estado, c.monto_inicial,
       COALESCE((SELECT SUM(p.monto) FROM TB_T_pago p
                 WHERE p.id_cierre = c.id_cierre AND p.estado = 'registrado' AND p.metodo = 'efectivo'), 0)       AS ventas_efectivo,
       COALESCE((SELECT SUM(p.monto) FROM TB_T_pago p
                 WHERE p.id_cierre = c.id_cierre AND p.estado = 'registrado' AND p.metodo = 'transferencia'), 0) AS ventas_transferencia,
       COALESCE((SELECT SUM(p.monto) FROM TB_T_pago p
                 WHERE p.id_cierre = c.id_cierre AND p.estado = 'registrado' AND p.metodo = 'tarjeta'), 0)       AS ventas_tarjeta,
       COALESCE((SELECT SUM(g.monto) FROM TB_T_gasto g
                 WHERE g.id_cierre = c.id_cierre AND g.estado = 'registrado'), 0)                                AS total_gastos
FROM TB_T_cierre_caja c;
