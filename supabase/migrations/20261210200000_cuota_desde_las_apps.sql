-- =====================================================
-- La cuota de Binary Goats se gestiona desde las apps (BG Gestión y BG Tienda).
--
-- Hasta ahora solo las altas automáticas de la landing tenían suscripción (débito automático de
-- Mercado Pago). Ahora cualquier empresa puede pasar al "cobro por el sistema" desde el panel
-- superadmin y pagar su cuota de tres formas:
--   * débito automático (suscripción de Mercado Pago, como hasta ahora),
--   * un link de Mercado Pago por un mes (tarjeta, dinero en cuenta, Rapipago/Pago Fácil),
--   * a mano (transferencia o efectivo), que registra Binary Goats desde el panel superadmin.
-- Cada pago aprobado corre "pagado_hasta" un mes. Sin débito automático vigente, la cuenta pasa a
-- atrasada al vencer y se suspende sola a los 5 días; se reactiva sola apenas entra un pago.
--
-- Las empresas sin fila en platform_subscriptions (o con gestion_externa) siguen como siempre: la
-- cuota se arregla por fuera y el estado lo maneja Binary Goats a mano. Todo es aditivo.
-- =====================================================

-- 1. platform_subscriptions acepta los dos productos. El CHECK original solo aceptaba 'tienda', así
--    que un alta de BG Gestión desde la landing fallaba al guardar la suscripción.
ALTER TABLE public.platform_subscriptions DROP CONSTRAINT IF EXISTS platform_subscriptions_product_check;
ALTER TABLE public.platform_subscriptions
  ADD CONSTRAINT platform_subscriptions_product_check CHECK (product IN ('tienda', 'gestion'));

ALTER TABLE public.platform_subscriptions
  -- Hasta cuándo está paga la cuenta. Lo corre cada pago aprobado (trigger de platform_payments).
  ADD COLUMN IF NOT EXISTS pagado_hasta timestamptz,
  -- true: Binary Goats la sacó del cobro por el sistema (se arregla por fuera, sin avisos ni
  -- suspensión automática). Se conserva el historial de pagos.
  ADD COLUMN IF NOT EXISTS gestion_externa boolean NOT NULL DEFAULT false,
  -- Último link de pago de un mes (Checkout Pro) que se generó, para confirmarlo aunque el aviso de
  -- Mercado Pago se pierda (external_reference del pago).
  ADD COLUMN IF NOT EXISTS link_referencia text,
  ADD COLUMN IF NOT EXISTS link_creado_at timestamptz,
  -- Último recordatorio mandado por mail ("{fecha de vencimiento}:{etapa}"), para no repetirlo.
  ADD COLUMN IF NOT EXISTS recordatorio_clave text,
  -- El cliente dio de baja la suscripción desde la app (botón "Cancelar suscripción"). La cuenta
  -- sigue hasta pagado_hasta (organizations.subscription_ends_at) y después se suspende, sin
  -- recordatorios. Un pago nuevo (link o manual) la vuelve a dar de alta.
  ADD COLUMN IF NOT EXISTS baja_solicitada_at timestamptz;

-- 2. platform_payments: además de los cobros del débito automático, los pagos por link y los
--    manuales. Los que no son del débito no tienen mp_authorized_payment_id.
ALTER TABLE public.platform_payments ALTER COLUMN mp_authorized_payment_id DROP NOT NULL;

ALTER TABLE public.platform_payments
  -- debito_automatico / link_mp / transferencia / efectivo / otro
  ADD COLUMN IF NOT EXISTS metodo text NOT NULL DEFAULT 'debito_automatico',
  ADD COLUMN IF NOT EXISTS meses integer NOT NULL DEFAULT 1 CHECK (meses BETWEEN 1 AND 24),
  ADD COLUMN IF NOT EXISTS nota text,
  ADD COLUMN IF NOT EXISTS registrado_por text,
  -- Hasta cuándo quedó paga la cuenta con este pago (lo completa el trigger).
  ADD COLUMN IF NOT EXISTS periodo_hasta timestamptz;

ALTER TABLE public.platform_payments DROP CONSTRAINT IF EXISTS platform_payments_metodo_check;
ALTER TABLE public.platform_payments
  ADD CONSTRAINT platform_payments_metodo_check
  CHECK (metodo IN ('debito_automatico', 'link_mp', 'transferencia', 'efectivo', 'otro'));

-- Un aviso repetido del mismo pago por link no lo registra dos veces.
CREATE UNIQUE INDEX IF NOT EXISTS platform_payments_link_mp_payment_key
  ON public.platform_payments (mp_payment_id) WHERE metodo = 'link_mp';

-- 3. Cada pago aprobado corre el vencimiento.
--    * Débito automático: el mes pago va desde el día del débito.
--    * Link o manual: se suma a lo ya pagado; si la cuenta ya estaba suspendida (más de 5 días
--      vencida), el mes cuenta desde hoy, para no cobrarle el tiempo que no pudo usarla.
--    Un pago por link o manual reactiva la cuenta atrasada o suspendida. Los del débito los
--    maneja sincronizarSuscripcion() (Edge Functions), que además manda los mails.
CREATE OR REPLACE FUNCTION public.aplicar_pago_cuota() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_pagado_hasta timestamptz;
  v_base timestamptz;
  v_hasta timestamptz;
BEGIN
  IF NEW.status <> 'approved' OR NEW.periodo_hasta IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT pagado_hasta INTO v_pagado_hasta
  FROM platform_subscriptions WHERE id = NEW.subscription_id FOR UPDATE;

  IF NEW.metodo = 'debito_automatico' THEN
    v_hasta := coalesce(NEW.debit_date, now()) + interval '1 month';
  ELSE
    v_base := CASE
      WHEN v_pagado_hasta IS NULL OR v_pagado_hasta < now() - interval '5 days' THEN now()
      ELSE v_pagado_hasta
    END;
    v_hasta := v_base + make_interval(months => NEW.meses);
  END IF;

  NEW.periodo_hasta := v_hasta;

  UPDATE platform_subscriptions
  SET pagado_hasta = greatest(coalesce(pagado_hasta, v_hasta), v_hasta),
      last_paid_at = greatest(coalesce(last_paid_at, coalesce(NEW.debit_date, now())), coalesce(NEW.debit_date, now())),
      recordatorio_clave = NULL,
      updated_at = now()
  WHERE id = NEW.subscription_id;

  IF NEW.metodo <> 'debito_automatico' AND v_hasta > now() THEN
    -- Pagar de nuevo anula una baja pedida desde la app.
    UPDATE platform_subscriptions SET past_due_since = NULL, baja_solicitada_at = NULL WHERE id = NEW.subscription_id;
    UPDATE organizations
    SET subscription_status = 'active', subscription_ends_at = NULL, updated_at = now()
    WHERE id = NEW.organization_id
      AND (subscription_status IN ('past_due', 'suspended') OR subscription_ends_at IS NOT NULL);
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS platform_payments_aplicar_pago ON public.platform_payments;
CREATE TRIGGER platform_payments_aplicar_pago
  BEFORE INSERT OR UPDATE OF status ON public.platform_payments
  FOR EACH ROW EXECUTE FUNCTION public.aplicar_pago_cuota();

-- Las suscripciones de la landing que ya tienen cobros arrancan con su vencimiento calculado.
UPDATE public.platform_subscriptions ps
SET pagado_hasta = x.hasta
FROM (
  SELECT subscription_id, max(coalesce(debit_date, created_at)) + interval '1 month' AS hasta
  FROM public.platform_payments WHERE status = 'approved'
  GROUP BY subscription_id
) x
WHERE x.subscription_id = ps.id AND ps.pagado_hasta IS NULL;

-- Y sus cobros viejos quedan marcados como ya aplicados (si no, el trigger los volvería a sumar).
UPDATE public.platform_payments
SET periodo_hasta = coalesce(debit_date, created_at) + interval '1 month'
WHERE status = 'approved' AND periodo_hasta IS NULL;

-- 4. Suspensión automática (cron cada hora, mismo nombre que antes).
--    Débito automático vigente = suscripción de Mercado Pago autorizada y no cancelada: ahí manda
--    Mercado Pago (reintenta ~10 días), y se suspende a los 15 días de atraso, como hasta ahora.
--    Sin débito vigente: atrasada al vencer pagado_hasta, suspendida 5 días después.
--    Nunca toca las empresas con la cuota por fuera (sin fila o gestion_externa).
CREATE OR REPLACE FUNCTION public.suspender_suscripciones_vencidas() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count integer := 0;
  v_n integer;
BEGIN
  -- Reglas de siempre (débito automático y cancelaciones con fecha de corte).
  UPDATE organizations o
  SET subscription_status = 'suspended', updated_at = now()
  FROM platform_subscriptions ps
  WHERE ps.organization_id = o.id
    AND NOT ps.gestion_externa
    AND o.subscription_status IN ('active', 'past_due')
    AND (
      (o.subscription_ends_at IS NOT NULL AND o.subscription_ends_at < now())
      OR (o.subscription_status = 'past_due' AND ps.past_due_since < now() - interval '15 days')
    );
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_count := v_count + v_n;

  -- Sin débito vigente: suspendida a los 5 días de vencida.
  UPDATE organizations o
  SET subscription_status = 'suspended', updated_at = now()
  FROM platform_subscriptions ps
  WHERE ps.organization_id = o.id
    AND NOT ps.gestion_externa
    AND ps.pagado_hasta IS NOT NULL
    AND NOT (ps.mp_preapproval_id IS NOT NULL AND ps.cancelled_at IS NULL AND ps.mp_status = 'authorized')
    AND o.subscription_status IN ('active', 'past_due')
    AND ps.pagado_hasta < now() - interval '5 days';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_count := v_count + v_n;

  -- Sin débito vigente: atrasada apenas vence.
  WITH vencidas AS (
    UPDATE organizations o
    SET subscription_status = 'past_due', updated_at = now()
    FROM platform_subscriptions ps
    WHERE ps.organization_id = o.id
      AND NOT ps.gestion_externa
      AND ps.pagado_hasta IS NOT NULL
      AND NOT (ps.mp_preapproval_id IS NOT NULL AND ps.cancelled_at IS NULL AND ps.mp_status = 'authorized')
      AND o.subscription_status = 'active'
      AND ps.pagado_hasta < now()
    RETURNING o.id
  )
  UPDATE platform_subscriptions ps
  SET past_due_since = coalesce(ps.past_due_since, now())
  FROM vencidas WHERE ps.organization_id = vencidas.id;

  RETURN v_count;
END $$;

REVOKE ALL ON FUNCTION public.suspender_suscripciones_vencidas() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aplicar_pago_cuota() FROM PUBLIC, anon, authenticated;

-- 5. Recordatorios por mail y confirmación de links de pago (Edge Function recordatorios-cuota).
--    Todos los días a las 12:00 UTC = 09:00 en Argentina.
SELECT cron.unschedule('recordatorios-cuota')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'recordatorios-cuota');

SELECT cron.schedule(
  'recordatorios-cuota',
  '0 12 * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://eawotrxenraxxeozqpkv.supabase.co/functions/v1/recordatorios-cuota',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-clave-cron', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'sincronizar_suscripciones_clave')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  )
  $cron$
);
