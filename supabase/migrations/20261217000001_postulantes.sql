-- Postulantes (JS, 17/12/2026): la primera sección del módulo de RRHH. Cuando alguien le escribe
-- a Tomás buscando trabajo (montadores, choferes, herreros), Tomás le hace una mini entrevista de
-- primer filtro por WhatsApp y guarda acá lo que contesta. Reemplaza el formulario de Google
-- «Solicitud de Empleo», que se va a sacar. Lo ve Juan Agustín en RRHH › Postulantes.
--
-- Una fila por charla (conversacion_id único): Tomás la va completando con cada respuesta.
-- Los datos son personales: sólo los lee quien tiene el módulo «postulantes» (o un admin) y
-- sólo se escriben desde el servidor (Tomás y la API de RRHH, con la clave de servicio).
--
-- REGLA DE LOS DOS PASOS: sólo agrega. Se aplica ANTES de subir el código que la lee.
-- Idempotente, sin BEGIN/COMMIT.

DO $mig$ BEGIN

  -- ── Permiso del módulo ────────────────────────────────────────────────────
  CREATE OR REPLACE FUNCTION public.postulantes_puede_ver()
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $fn$
    SELECT COALESCE((
      SELECT p.activo AND (
        p.rol::text = 'admin'
        OR p.permisos->>'postulantes' IN ('ver', 'editar')
      )
      FROM public.user_profiles p WHERE p.id = auth.uid()
    ), false);
  $fn$;
  REVOKE ALL ON FUNCTION public.postulantes_puede_ver() FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.postulantes_puede_ver() TO authenticated;

  -- ── rrhh_postulantes ──────────────────────────────────────────────────────
  CREATE TABLE IF NOT EXISTS rrhh_postulantes (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    -- La charla de WhatsApp de donde salió (una por charla). Si la charla se borra, queda la fila.
    conversacion_id      UUID UNIQUE REFERENCES cli_conversaciones(id) ON DELETE SET NULL,
    origen               TEXT NOT NULL DEFAULT 'whatsapp' CHECK (origen IN ('whatsapp', 'manual')),
    telefono             TEXT NOT NULL,
    nombre               TEXT,
    -- ayudante · medio_oficial · oficial · capataz · chofer · herrero · deposito · otro
    puestos              TEXT[] NOT NULL DEFAULT '{}',
    -- En qué empresas, cuánto tiempo y qué armaba, como lo contó.
    experiencia          TEXT,
    ieric                TEXT CHECK (ieric IN ('si', 'no', 'vencida')),
    localidad            TEXT,
    trabaja_actualmente  BOOLEAN,
    disponibilidad       TEXT,
    -- Choferes: qué registro tiene y con qué vehículos de carga manejó.
    registro             TEXT,
    -- Herreros y soldadores: qué tipo de soldadura hace.
    soldadura            TEXT,
    referencias          TEXT,
    -- Mandó el CV por WhatsApp (el archivo queda en la charla) · no tiene · no se sabe.
    cv                   TEXT CHECK (cv IN ('mando', 'no_tiene')),
    -- Lo que Tomás quiera sumar (habla de usted, lo recomendó alguien, otro oficio).
    notas                TEXT,
    -- Tomás terminó la entrevista (todo contestado, o no quiso seguir). Ahí se avisa.
    completo_at          TIMESTAMPTZ,
    -- Lo maneja RRHH.
    estado               TEXT NOT NULL DEFAULT 'nuevo'
                           CHECK (estado IN ('nuevo', 'contactado', 'entrevistado', 'contratado', 'descartado')),
    nota_rrhh            TEXT,
    estado_por           UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
    estado_at            TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_rrhh_postulantes_lista ON rrhh_postulantes(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_rrhh_postulantes_telefono ON rrhh_postulantes(telefono);

  ALTER TABLE rrhh_postulantes ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS "Postulantes: ver" ON rrhh_postulantes;
  CREATE POLICY "Postulantes: ver" ON rrhh_postulantes FOR SELECT TO authenticated
    USING (postulantes_puede_ver());

END $mig$;
