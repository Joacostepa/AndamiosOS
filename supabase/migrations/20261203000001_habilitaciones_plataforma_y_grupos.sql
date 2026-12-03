-- ============================================================
-- Sistemas #6 (Agustina, 21/10): plataforma, grupos de papeles y notas para Logística.
--
--   - hab_ots.por_plataforma / plataforma_nombre: los papeles de la obra se cargan en una
--     plataforma del cliente (y cuál), en vez de mandarse por mail.
--   - hab_requisitos.grupo: Operarios / Empresa / Vehículos. NULL = el que sugiere el
--     nombre (grupoSugerido en src/lib/habilitaciones/grupos.ts); se guarda sólo cuando
--     alguien lo cambia a mano.
--   - hab_gestiones.tipo 'logistica': cambiar las observaciones para Logística, que viven
--     en Odoo (x_aba_orden_trabajo.x_hab_obs), queda en el historial como todo lo demás.
--
-- hab_gestion_de devuelve to_jsonb(r) de cada requisito: la columna nueva llega sola.
-- APLICAR ANTES DE PUBLICAR EL CÓDIGO.
-- ============================================================

ALTER TABLE hab_ots ADD COLUMN IF NOT EXISTS por_plataforma BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE hab_ots ADD COLUMN IF NOT EXISTS plataforma_nombre TEXT;
ALTER TABLE hab_requisitos ADD COLUMN IF NOT EXISTS grupo TEXT CHECK (grupo IN ('operarios', 'empresa', 'vehiculos'));

DO $mig$ BEGIN
  ALTER TABLE hab_gestiones DROP CONSTRAINT IF EXISTS hab_gestiones_tipo_check;
  ALTER TABLE hab_gestiones ADD CONSTRAINT hab_gestiones_tipo_check CHECK (tipo IN (
    'triage', 'consulta', 'reclamo', 'envio', 'aprobacion',
    'observacion', 'permiso', 'renovacion', 'excepcion', 'posposicion',
    'requisitos', 'habilitacion', 'logistica'));
  PERFORM pg_notify('pgrst', 'reload schema');
END $mig$;
