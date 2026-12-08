-- Dirección › Equipo (docs/direccion/equipo/): la pantalla nueva entra al snapshot diario y a
-- «Actualizar ahora». Sólo amplía dos CHECK; no crea tablas.
--
-- · direccion_snapshots.pantalla: suma 'equipo'. Sus filas se guardan TODAS con
--   reservado = true (snapshot.ts → esPantallaReservada), así la política vigente
--   "Dirección: leer" (NOT reservado OR dir_es_socio()) ya las cierra a quien no es socio.
-- · direccion_auditoria.accion: suma 'actualizar:equipo' y 'abrir_equipo' (quién abre la
--   pantalla, como Socios), conservando la lista que hoy está
--   en producción (leída el 08/12/2026, con 'permiso_sistemas' y 'permiso_guardias').

ALTER TABLE direccion_snapshots DROP CONSTRAINT IF EXISTS direccion_snapshots_pantalla_check;
ALTER TABLE direccion_snapshots ADD CONSTRAINT direccion_snapshots_pantalla_check
  CHECK (pantalla IN ('semana', 'caja', 'ventas', 'cobranzas', 'calle', 'equipo', 'socios', 'datos'));

ALTER TABLE direccion_auditoria DROP CONSTRAINT IF EXISTS direccion_auditoria_accion;
ALTER TABLE direccion_auditoria ADD CONSTRAINT direccion_auditoria_accion CHECK (
  accion IN ('abrir_socios', 'politica', 'meta', 'dueno', 'config', 'aviso_cargar', 'aviso_cerrar',
             'permiso_socios', 'permiso_socios_base', 'permiso_sistemas', 'permiso_guardias', 'abrir_equipo')
  OR accion ~ '^actualizar:(semana|caja|ventas|cobranzas|calle|equipo|socios|datos)$');
