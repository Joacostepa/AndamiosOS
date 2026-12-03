-- ============================================================
-- Sistemas #12 (Agustina, 02/11): la documentación básica del técnico de SyH va en
-- todos los paquetes.
--
-- A los cuatro y no sólo a Básico (decisión de JS, 03/12): los paquetes son acumulativos,
-- y pasar de Básico a uno más grande no puede sacar este papel.
--
-- Convive con "Documentación de técnico de SyH", que el sistema agrega solo cuando el
-- cliente contrató el técnico (REQUISITO_SYH en servicio.ts): son papeles distintos.
--
-- Básico es el paquete por defecto: desde ahora lo reciben todas las obras nuevas. Las
-- que ya tienen papeles no cambian hasta que alguien vuelva a aplicar un paquete.
-- Idempotente: no lo agrega dos veces.
-- ============================================================

UPDATE hab_paquetes
   SET requisitos = array_append(requisitos, 'Documentación de técnico de SyH (Básica)')
 WHERE nombre IN ('Básico', '+ No repetición', '+ SVO', 'Completo')
   AND NOT ('Documentación de técnico de SyH (Básica)' = ANY (requisitos));
