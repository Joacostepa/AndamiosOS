-- ============================================================
-- Sistemas #15 (Agustina, 02/11): el aviso de obra diario.
--
-- Una fila = "el aviso de esta obra para este día ya se mandó". Desmarcar borra la fila:
-- es un tilde de trabajo del día, no un trámite con historial (eso es hab_gestiones).
-- Lo marca y lo lee el panel de planificación de Habilitaciones con la sesión del usuario.
-- APLICAR ANTES DE PUBLICAR EL CÓDIGO.
-- ============================================================

CREATE TABLE IF NOT EXISTS hab_avisos_obra (
  odoo_ot_id  BIGINT NOT NULL,
  fecha       DATE NOT NULL,
  enviado_por UUID REFERENCES user_profiles(id) DEFAULT auth.uid(),
  enviado_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (odoo_ot_id, fecha)
);

CREATE INDEX IF NOT EXISTS hab_avisos_obra_fecha ON hab_avisos_obra (fecha);

ALTER TABLE hab_avisos_obra ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados marcan avisos de obra" ON hab_avisos_obra;
CREATE POLICY "Autenticados marcan avisos de obra" ON hab_avisos_obra
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
