-- Tomás también atiende lo que llega por mail (JS, 08/12/2026): «todo lo que llega por email
-- también pueda recibirlo Tomás, y que en la bandeja aparezca que llegó por ese canal», y apenas
-- llega, la plantilla «consulta_recibida» por WhatsApp para que el cliente conteste.
--
-- cli_mails: cada mail que se leyó de la casilla (info@ y el formulario de la web), una sola vez,
-- con lo que se hizo. Los parámetros: el interruptor (apagado) y desde cuándo se lee (en segundos;
-- 0 = nada), así al prenderlo no agarra los mails viejos.
--
-- REGLA DE LOS DOS PASOS: sólo agrega. Se aplica ANTES de subir el código que la lee.
-- Idempotente, sin BEGIN/COMMIT.

DO $mig$ BEGIN

  CREATE TABLE IF NOT EXISTS cli_mails (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    gmail_id         TEXT NOT NULL UNIQUE,
    hilo_gmail       TEXT NOT NULL,
    -- El Message-ID del mail y el del mail nuestro que le pidió el celular: las respuestas se
    -- reconocen por In-Reply-To/References (no por el hilo de Gmail, que junta los formularios).
    message_id       TEXT,
    respuesta_message_id TEXT,
    -- Los intentos (un error pasajero se reintenta; al tercero queda en error y se avisa).
    intentos         INTEGER NOT NULL DEFAULT 0,
    -- web (el formulario) · mail (escrito a info@)
    canal            TEXT NOT NULL CHECK (canal IN ('web', 'mail')),
    de               TEXT,
    asunto           TEXT,
    recibido_at      TIMESTAMPTZ NOT NULL,
    -- nuevo · no_es_pedido · pidio_celular (se le contestó el mail) · espera_8 (de noche) ·
    -- plantilla (salió) · sumado (a una charla abierta) · error · simulado
    estado           TEXT NOT NULL DEFAULT 'nuevo'
                     CHECK (estado IN ('nuevo', 'no_es_pedido', 'pidio_celular', 'espera_8', 'plantilla', 'sumado', 'error', 'simulado')),
    conversacion_id  UUID REFERENCES cli_conversaciones(id) ON DELETE SET NULL,
    telefono         TEXT,
    -- Lo que devolvió la IA (clasificar.ts) y lo que se usó para la plantilla.
    datos            JSONB NOT NULL DEFAULT '{}'::jsonb,
    error            TEXT,
    plantilla_at     TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_cli_mails_hilo ON cli_mails(hilo_gmail);
  CREATE INDEX IF NOT EXISTS idx_cli_mails_message ON cli_mails(message_id);
  CREATE INDEX IF NOT EXISTS idx_cli_mails_respuesta ON cli_mails(respuesta_message_id);
  CREATE INDEX IF NOT EXISTS idx_cli_mails_espera ON cli_mails(created_at) WHERE estado = 'espera_8';

  ALTER TABLE cli_mails ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS "Clientes WhatsApp: ver mails" ON cli_mails;
  CREATE POLICY "Clientes WhatsApp: ver mails" ON cli_mails FOR SELECT TO authenticated
    USING (clientes_whatsapp_puede_ver());

  INSERT INTO cotizacion_parametros (clave, grupo, etiqueta, descripcion, tipo, unidad, valor, texto, vigente_desde, orden) VALUES
  ('clientes_mail_activo', 'agente_clientes', 'Tomás — consultas por mail',
   '1: Tomás lee lo que llega a info@ y el formulario de la web, abre la charla en la bandeja y le manda al cliente la plantilla «consulta_recibida» (de noche, a las 8); si no hay celular, le contesta el mail pidiéndolo. 0: apagado.',
   'numero', '0 = apagado · 1 = prendido', 0, NULL, '2026-12-09', 60),
  ('clientes_mail_desde', 'agente_clientes', 'Tomás — consultas por mail desde',
   'Desde cuándo se leen los mails (segundos desde 1970). Se pone al prenderlo, para que no tome los mails viejos.',
   'numero', 'segundos', 0, NULL, '2026-12-09', 61)
  ON CONFLICT (clave) DO NOTHING;

END $mig$;
