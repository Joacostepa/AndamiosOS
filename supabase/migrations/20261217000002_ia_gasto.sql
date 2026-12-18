-- Gasto de Tomás (JS, 17/12/2026): lo que cuesta la IA de Comercial, por día, en dólares. Se ve
-- en Comercial › Parámetros › Gasto de Tomás, sólo los socios.
--
-- Las respuestas de Tomás en las charlas ya tienen su costo en cli_api_mensajes.costo_usd. Lo que
-- no se guardaba en ningún lado son los otros pedidos a Claude, y van acá, uno por pedido:
--   · documentos    — Tomás lee el DNI y los papeles de un alquiler (Haiku).
--   · seguimiento   — decide el seguimiento de cada propuesta.
--   · mail          — clasifica las consultas que entran por mail y por la web.
--   · fachada       — lee la foto de la fachada (bordes y planta baja).
--   · mejorar_texto — «Mejorar con IA» de la caja de la bandeja (lo usa el equipo).
--   · cotizador     — interpreta lo pegado y redacta el alcance en el cotizador (el equipo).
-- Desde que se aplica en adelante: lo de antes no se puede recuperar.
--
-- Sólo el servidor la lee y la escribe (clave de servicio): RLS prendido y sin políticas.
--
-- REGLA DE LOS DOS PASOS: sólo agrega. Se aplica ANTES de subir el código que la usa.
-- Idempotente, sin BEGIN/COMMIT.

DO $mig$ BEGIN

  CREATE TABLE IF NOT EXISTS ia_gasto (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    origen           TEXT NOT NULL,
    modelo           TEXT,
    costo_usd        NUMERIC(10, 5) NOT NULL DEFAULT 0,
    -- El `usage` crudo de la API, para recalcular si cambia un precio.
    uso              JSON,
    -- La charla, cuando el pedido es de una (documentos, «Mejorar con IA»).
    conversacion_id  UUID REFERENCES cli_conversaciones(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_ia_gasto_fecha ON ia_gasto(created_at);

  ALTER TABLE ia_gasto ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE ia_gasto FROM anon, authenticated;

  -- ── Las cuentas, en la base (no viajan miles de filas) ───────────────────
  -- Por día de Buenos Aires y por origen: las charlas (cli_api_mensajes) + lo de arriba.
  CREATE OR REPLACE FUNCTION public.ia_gasto_por_dia(p_desde timestamptz)
  RETURNS TABLE (dia date, origen text, usd numeric, pedidos bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $fn$
    SELECT (m.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, 'charlas', SUM(m.costo_usd), COUNT(*)
      FROM cli_api_mensajes m
     WHERE m.costo_usd > 0 AND m.created_at >= p_desde
     GROUP BY 1
    UNION ALL
    SELECT (g.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, g.origen, SUM(g.costo_usd), COUNT(*)
      FROM ia_gasto g
     WHERE g.costo_usd > 0 AND g.created_at >= p_desde
     GROUP BY 1, 2;
  $fn$;
  REVOKE ALL ON FUNCTION public.ia_gasto_por_dia(timestamptz) FROM PUBLIC, anon, authenticated;

  -- Las charlas que más gastaron desde p_desde (respuestas de Tomás + lo atado a la charla).
  CREATE OR REPLACE FUNCTION public.ia_gasto_charlas(p_desde timestamptz, p_limite int)
  RETURNS TABLE (conversacion_id uuid, usd numeric, turnos bigint, ultimo timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $fn$
    SELECT x.conversacion_id, SUM(x.usd), COUNT(DISTINCT x.turno_id), MAX(x.created_at)
      FROM (
        SELECT m.conversacion_id, m.costo_usd AS usd, m.turno_id, m.created_at
          FROM cli_api_mensajes m
         WHERE m.costo_usd > 0 AND m.created_at >= p_desde
        UNION ALL
        SELECT g.conversacion_id, g.costo_usd, NULL::uuid, g.created_at
          FROM ia_gasto g
         WHERE g.conversacion_id IS NOT NULL AND g.costo_usd > 0 AND g.created_at >= p_desde
      ) x
     GROUP BY x.conversacion_id
     ORDER BY 2 DESC
     LIMIT LEAST(GREATEST(p_limite, 1), 100);
  $fn$;
  REVOKE ALL ON FUNCTION public.ia_gasto_charlas(timestamptz, int) FROM PUBLIC, anon, authenticated;

END $mig$;
