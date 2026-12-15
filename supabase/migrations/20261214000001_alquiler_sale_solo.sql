-- El alquiler simple que cotiza Tomás sale solo, sin la tarjeta «Espera tu OK» (JS, 14/12/2026:
-- «quiero que Tomás directamente empiece a cotizar los alquileres simples solo, que no haga falta
-- aprobación»). Del 12/11 al 14/12 se aprobaron 14 a mano, ninguno corregido.
--
-- Es el interruptor: 1 sale solo, 0 vuelve la tarjeta. Nunca sale solo con deuda vencida (o sin
-- poder revisarla) o palabras de alerta: ahí sigue la tarjeta. (La cuenta de los socios también,
-- cuando esté cargada: hoy la lista está vacía, docs/sofia/cuentas-socios.md.)
--
-- El código lo lee con 1 por defecto (config.ts), así que esta migración no es requisito para
-- subirlo: sirve para poder apagarlo desde Parámetros → Agente de clientes sin deploy.
-- Idempotente, sin BEGIN/COMMIT.

DO $mig$ BEGIN

  INSERT INTO cotizacion_parametros (clave, grupo, etiqueta, descripcion, tipo, unidad, valor, texto, vigente_desde, orden) VALUES
  ('clientes_alquiler_sale_solo', 'agente_clientes', 'Tomás — alquiler simple sin aprobación',
   '1: el presupuesto del alquiler simple que arma Tomás le llega al cliente apenas Tomás contesta, sin la tarjeta. 0: espera el OK de una persona, como antes. Con deuda vencida o palabras de alerta siempre espera el OK. JS (14/12): 1.',
   'numero', '0 = espera el OK · 1 = sale solo', 1, NULL, '2026-12-14', 60)
  ON CONFLICT (clave) DO NOTHING;

  IF NOT EXISTS (SELECT 1 FROM cotizacion_parametros_cambios WHERE clave = 'clientes_alquiler_sale_solo') THEN
    INSERT INTO cotizacion_parametros_cambios (clave, antes, despues, motivo, autor_id) VALUES
    ('clientes_alquiler_sale_solo', NULL, jsonb_build_object('valor', 1, 'vigente_desde', '2026-12-14'),
     'JS (14/12): el alquiler simple de Tomás sale solo, sin aprobación.', NULL);
  END IF;

END $mig$;
