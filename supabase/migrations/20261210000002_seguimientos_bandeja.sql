-- La pestaña «Seguimientos» de la bandeja (rediseño de Comercial, etapa 1b; JS, 10/12/2026):
-- docs/comercial/rediseno/propuesta.md §2.1.
--
-- La lista de la bandeja (que se consulta cada 8 s) busca los seguimientos de propuesta de los
-- últimos 60 días (cli_hilo con autor «plantilla»). Este índice parcial evita recorrer el hilo
-- entero en cada consulta. El código anda igual sin él (sólo más lento).
--
-- REGLA DE LOS DOS PASOS: sólo agrega un índice. Idempotente, sin BEGIN/COMMIT.

DO $mig$ BEGIN

  CREATE INDEX IF NOT EXISTS idx_cli_hilo_plantilla
    ON cli_hilo(momento DESC)
    WHERE autor = 'plantilla';

END $mig$;
