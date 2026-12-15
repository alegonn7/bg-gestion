-- Mail donde la tienda quiere recibir los avisos de pedidos nuevos (BG Tienda).
-- Hasta ahora esos avisos iban siempre al mail con el que inicia sesión cada dueño/admin, que a
-- veces no es una casilla que miren. Si esto está cargado, los avisos van solo acá; vacío =
-- como antes (los mails de inicio de sesión de dueños y admins).
-- Va en organizations (privada, solo la ven sus usuarios) y no en store_settings, que es de
-- lectura pública para las tiendas activas.

ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS order_notification_email text;

-- organizations solo deja hacer UPDATE al dueño; esto deja cambiarlo también a un admin.
CREATE OR REPLACE FUNCTION public.set_order_notification_email(p_email text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_org   uuid;
  v_role  text;
  v_email text;
BEGIN
  SELECT organization_id, role::text INTO v_org, v_role FROM users WHERE auth_id = auth.uid();
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF v_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;

  v_email := nullif(lower(btrim(coalesce(p_email, ''))), '');
  IF v_email IS NOT NULL AND (length(v_email) > 254 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
    RAISE EXCEPTION 'invalid_email';
  END IF;

  UPDATE organizations SET order_notification_email = v_email WHERE id = v_org;
  RETURN v_email;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_order_notification_email(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_order_notification_email(text) TO authenticated;
