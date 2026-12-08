-- La bandeja fácil de doble altura (JS, 08/12/2026): «con doble altura sigue siendo fácil, solo
-- que vamos a aumentar el valor a 190.000 el metro lineal».
--
-- Tomás manda la foto de Google de la fachada (mostrar_fachada) y la IA mira si la planta baja es
-- de doble altura; ahí la bandeja va como la de 6 m del motor, que es un rango (bandeja_6m_ml) y
-- pide el valor: lo pone este parámetro.
--
-- REGLA DE LOS DOS PASOS: esta migración SÓLO AGREGA la clave. parametrosFacilDesdeFilas corta si
-- falta, así que se aplica ANTES de subir el código que la lee.
-- Idempotente, sin BEGIN/COMMIT.

DO $mig$ BEGIN

  INSERT INTO cotizacion_parametros (clave, grupo, etiqueta, descripcion, tipo, unidad, valor, texto, vigente_desde, orden) VALUES
  ('agente_facil_doble_ml', 'agente_clientes', 'Bandeja fácil — $/m.l. de doble altura',
   'El precio por metro lineal de la bandeja fácil cuando la planta baja es de doble altura (la bandeja de 6 m del motor, que es un rango: si este valor queda afuera del rango, deja de ser fácil). JS (08/12): 190.000.',
   'numero', '$/m.l.', 190000, NULL, '2026-12-08', 50)
  ON CONFLICT (clave) DO NOTHING;

  IF NOT EXISTS (SELECT 1 FROM cotizacion_parametros_cambios WHERE clave = 'agente_facil_doble_ml') THEN
    INSERT INTO cotizacion_parametros_cambios (clave, antes, despues, motivo, autor_id) VALUES
    ('agente_facil_doble_ml', NULL, jsonb_build_object('valor', 190000, 'vigente_desde', '2026-12-08'),
     'JS (08/12): la bandeja de doble altura sigue siendo fácil, a $ 190.000 el metro lineal.', NULL);
  END IF;

END $mig$;
