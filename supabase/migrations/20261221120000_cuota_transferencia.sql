-- =====================================================
-- Cuota de Binary Goats: pago por transferencia con comprobante.
--
-- Desde "Mi suscripción" (BG Gestión y BG Tienda) el cliente ve el alias de Binary Goats, transfiere
-- y sube el comprobante. De buena fe, el mes se toma como pagado en el momento (corre pagado_hasta
-- y, si estaba atrasada o suspendida, la cuenta se reactiva), le llega un mail a Binary Goats y el
-- pago queda "en revisión" en el panel superadmin hasta que lo confirma. Si la plata no llegó,
-- "No llegó" lo anula: devuelve el mes y, si con eso queda vencida, la cuenta vuelve a atrasada o
-- suspendida con las reglas de siempre.
--
-- Todo es aditivo. Las empresas con la cuota por fuera no cambian.
-- =====================================================

-- 1. Datos de la cuenta de Binary Goats que ve el cliente (una sola fila, la edita el superadmin
--    desde el panel). Sin alias cargado, la opción de transferencia no aparece.
CREATE TABLE IF NOT EXISTS public.platform_datos_transferencia (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  alias text,
  cbu text,
  titular text,
  banco text,
  cuit text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
INSERT INTO public.platform_datos_transferencia (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- Solo el service role (Edge Function cuota y panel superadmin).
ALTER TABLE public.platform_datos_transferencia ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_datos_transferencia FROM anon, authenticated;

-- 2. Pagos por transferencia: comprobante y revisión de Binary Goats.
ALTER TABLE public.platform_payments
  -- Ruta del archivo en el bucket privado comprobantes-cuota.
  ADD COLUMN IF NOT EXISTS comprobante_path text,
  -- pendiente: subido por el cliente, ya cuenta como pagado; confirmado; rechazado (no llegó).
  ADD COLUMN IF NOT EXISTS revision text CHECK (revision IN ('pendiente', 'confirmado', 'rechazado')),
  ADD COLUMN IF NOT EXISTS revisado_at timestamptz,
  ADD COLUMN IF NOT EXISTS revisado_por text,
  -- Hasta cuándo estaba paga la cuenta antes de este pago (lo completa el trigger). Sirve para
  -- devolver el vencimiento exacto si la transferencia no llegó.
  ADD COLUMN IF NOT EXISTS vencimiento_anterior timestamptz;

-- Un solo comprobante en revisión por empresa: no se pueden encadenar meses sin que se confirmen.
CREATE UNIQUE INDEX IF NOT EXISTS platform_payments_una_transferencia_pendiente
  ON public.platform_payments (subscription_id) WHERE revision = 'pendiente';

-- El trigger de siempre, que además guarda el vencimiento anterior.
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
  NEW.vencimiento_anterior := v_pagado_hasta;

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

-- 3. Bucket privado para los comprobantes (imágenes o PDF, hasta 6 MB). Sin políticas: solo lo usa
--    el service role (sube la Edge Function, el panel muestra un link firmado).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'comprobantes-cuota', 'comprobantes-cuota', false, 6291456,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- 4. "No llegó": anula una transferencia en revisión. Devuelve los meses que había sumado y aplica
--    las reglas de suspensión de siempre (atrasada al vencer, suspendida a los 5 días).
CREATE OR REPLACE FUNCTION public.rechazar_transferencia_cuota(p_pago uuid, p_por text)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_pago platform_payments%ROWTYPE;
  v_hasta timestamptz;
BEGIN
  SELECT * INTO v_pago FROM platform_payments WHERE id = p_pago FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El pago no existe';
  END IF;
  IF v_pago.revision IS DISTINCT FROM 'pendiente' THEN
    RAISE EXCEPTION 'Este pago ya fue revisado';
  END IF;

  UPDATE platform_payments
  SET status = 'rejected', status_detail = 'transferencia_no_recibida', revision = 'rechazado',
      revisado_at = now(), revisado_por = p_por, updated_at = now()
  WHERE id = p_pago;

  -- Si después no entró otro pago, vuelve exactamente al vencimiento que tenía (aunque estuviera
  -- suspendida hace semanas). Si entraron otros, se sumaron encima de este: se restan sus meses.
  IF v_pago.periodo_hasta IS NOT NULL THEN
    UPDATE platform_subscriptions ps
    SET pagado_hasta = CASE
          WHEN v_pago.vencimiento_anterior IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM platform_payments otro
            WHERE otro.subscription_id = v_pago.subscription_id AND otro.id <> v_pago.id
              AND otro.status = 'approved' AND otro.created_at >= v_pago.created_at
          ) THEN v_pago.vencimiento_anterior
          ELSE ps.pagado_hasta - make_interval(months => v_pago.meses)
        END,
        recordatorio_clave = NULL,
        updated_at = now()
    WHERE id = v_pago.subscription_id
    RETURNING pagado_hasta INTO v_hasta;

    -- Si queda vencida, la cuenta vuelve a atrasada o suspendida con las reglas de siempre.
    -- past_due_since no puede ser anterior al vencimiento.
    UPDATE platform_subscriptions
    SET past_due_since = greatest(v_hasta, coalesce(past_due_since, v_hasta))
    WHERE id = v_pago.subscription_id AND v_hasta < now();
    PERFORM public.suspender_suscripciones_vencidas();
  END IF;

  RETURN v_hasta;
END $$;

REVOKE ALL ON FUNCTION public.rechazar_transferencia_cuota(uuid, text) FROM PUBLIC, anon, authenticated;
