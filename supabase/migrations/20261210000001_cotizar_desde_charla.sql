-- «Cotizar con estos datos» desde la charla (rediseño de Comercial, etapa 1; JS, 10/12/2026):
-- docs/comercial/rediseno/propuesta.md §2.4.
--
-- El presupuesto del cotizador rápido (una conversación del asistente) guarda de qué charla del
-- WhatsApp de clientes salió. Con ese vínculo:
--   · la charla muestra la franja «Presupuesto» (en qué quedó, quién lo tiene, «Seguir yo»);
--   · «Mandar con Tomás» sale por ESA charla, sin buscarla por teléfono;
--   · si se toca «Cotizar» otra vez, se abre el que ya está en curso.
-- `precarga`: lo que se llevó de la ficha de Tomás al abrirlo (el origen de cada campo, los
-- avisos, la medida del cliente contra la del catastro y los archivos copiados de la charla).
--
-- REGLA DE LOS DOS PASOS: sólo agrega (dos columnas que pueden quedar vacías y un índice). El
-- código que corre hoy no las lee. Idempotente, sin BEGIN/COMMIT.

DO $mig$ BEGIN

  ALTER TABLE asistente_conversaciones
    ADD COLUMN IF NOT EXISTS cli_conversacion_id UUID REFERENCES cli_conversaciones(id) ON DELETE SET NULL;

  ALTER TABLE asistente_conversaciones
    ADD COLUMN IF NOT EXISTS precarga JSONB;

  CREATE INDEX IF NOT EXISTS idx_asistente_conv_charla
    ON asistente_conversaciones(cli_conversacion_id, created_at DESC)
    WHERE cli_conversacion_id IS NOT NULL;

END $mig$;
