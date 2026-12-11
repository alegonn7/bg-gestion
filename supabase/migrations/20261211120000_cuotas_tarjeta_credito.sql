-- =====================================================
-- Cuotas con interés en tarjeta de crédito (BG Gestión + BG Tienda)
--
-- Un único plan de cuotas por empresa, igual para todos los productos. Ej:
--   [{"cuotas":1,"interes":0},{"cuotas":3,"interes":10},{"cuotas":6,"interes":20}]
-- Se edita desde BG Gestión (Configuración → Tarjeta de crédito) o desde BG Tienda (Medios de
-- pago): es el mismo dato.
--
-- Caja: la venta con crédito se guarda con el total CON interés (antes el recargo solo iba a
-- card_amount y el total quedaba sin él, por eso caja e historial no coincidían), las cuotas y el
-- recargo aparte.
--
-- Tienda: no cobra la tarjeta (se coordina por WhatsApp). El pedido queda "pending" con
-- payment_method = 'credit_card', las cuotas elegidas y el recargo.
--
-- Todo agrega columnas/parámetros con valor por defecto: las versiones viejas de la app siguen
-- cobrando igual que antes.
-- =====================================================

-- 1. Plan de cuotas por empresa
ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS credit_installments jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE organizations DROP CONSTRAINT IF EXISTS organizations_credit_installments_array;
ALTER TABLE organizations ADD CONSTRAINT organizations_credit_installments_array
  CHECK (jsonb_typeof(credit_installments) = 'array');

-- Mostrar las cuotas en la tienda y aceptar "tarjeta de crédito por WhatsApp" en el checkout
ALTER TABLE store_settings
  ADD COLUMN IF NOT EXISTS credit_card_enabled boolean NOT NULL DEFAULT false;

-- 2. Ventas de caja: cuotas y recargo
ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS card_installments     integer,
  ADD COLUMN IF NOT EXISTS card_surcharge_pct    numeric,
  ADD COLUMN IF NOT EXISTS card_surcharge_amount numeric NOT NULL DEFAULT 0;

-- 3. Pedidos de la tienda
ALTER TABLE store_orders DROP CONSTRAINT IF EXISTS store_orders_payment_method_check;
ALTER TABLE store_orders ADD CONSTRAINT store_orders_payment_method_check
  CHECK (payment_method = ANY (ARRAY['whatsapp'::text, 'mercadopago'::text, 'transfer'::text, 'credit_card'::text]));

ALTER TABLE store_orders
  ADD COLUMN IF NOT EXISTS card_installments     integer,
  ADD COLUMN IF NOT EXISTS card_surcharge_pct    numeric,
  ADD COLUMN IF NOT EXISTS card_surcharge_amount numeric;

-- 4. Venta de caja con cuotas. Se reemplaza la función por una con 3 parámetros más, todos con
-- valor por defecto: la app vieja (que manda solo los 12 de siempre) sigue funcionando.
DROP FUNCTION IF EXISTS public.process_pos_sale(uuid, uuid, numeric, numeric, numeric, text, numeric, numeric, numeric, uuid, text, jsonb);

CREATE OR REPLACE FUNCTION public.process_pos_sale(
  p_client_sale_id        uuid,
  p_branch_id             uuid,
  p_total                 numeric,
  p_subtotal              numeric,
  p_discount              numeric,
  p_payment_method        text,
  p_cash_amount           numeric,
  p_card_amount           numeric,
  p_transfer_amount       numeric,
  p_transfer_account_id   uuid,
  p_price_mode            text,
  p_items                 jsonb,
  p_card_installments     integer DEFAULT NULL,
  p_card_surcharge_pct    numeric DEFAULT NULL,
  p_card_surcharge_amount numeric DEFAULT 0
)
RETURNS sales
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user   uuid;
  v_org    uuid;
  v_branch_org uuid;
  v_sale   sales;
  v_item   RECORD;
  v_pb     products_branch;
  v_new_stock integer;
BEGIN
  SELECT id, organization_id INTO v_user, v_org
  FROM users WHERE auth_id = auth.uid();

  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  IF p_client_sale_id IS NOT NULL THEN
    SELECT * INTO v_sale FROM sales WHERE client_sale_id = p_client_sale_id;
    IF FOUND THEN
      RETURN v_sale;
    END IF;
  END IF;

  SELECT organization_id INTO v_branch_org FROM branches WHERE id = p_branch_id;
  IF v_branch_org IS NULL OR v_branch_org <> v_org THEN
    RAISE EXCEPTION 'branch_not_in_organization';
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'empty_cart';
  END IF;

  INSERT INTO sales (
    branch_id, total, subtotal, discount, payment_method,
    cash_amount, card_amount, transfer_amount, transfer_account_id,
    created_by, status, client_sale_id,
    card_installments, card_surcharge_pct, card_surcharge_amount
  ) VALUES (
    p_branch_id, p_total, p_subtotal, coalesce(p_discount, 0), p_payment_method,
    coalesce(p_cash_amount, 0), coalesce(p_card_amount, 0), coalesce(p_transfer_amount, 0),
    p_transfer_account_id, v_user, 'completed', p_client_sale_id,
    p_card_installments, p_card_surcharge_pct, coalesce(p_card_surcharge_amount, 0)
  )
  RETURNING * INTO v_sale;

  FOR v_item IN
    SELECT * FROM jsonb_to_recordset(p_items)
      AS x(product_branch_id uuid, quantity integer, price numeric, cost numeric, subtotal numeric)
  LOOP
    SELECT * INTO v_pb FROM products_branch WHERE id = v_item.product_branch_id FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'product_not_found: %', v_item.product_branch_id;
    END IF;

    IF v_pb.branch_id <> p_branch_id THEN
      RAISE EXCEPTION 'product_not_in_branch: %', v_item.product_branch_id;
    END IF;

    v_new_stock := v_pb.stock_quantity - v_item.quantity;

    UPDATE products_branch
       SET stock_quantity = v_new_stock,
           version = version + 1,
           updated_at = now()
     WHERE id = v_pb.id;

    INSERT INTO sale_items (sale_id, product_branch_id, quantity, price, cost, subtotal)
    VALUES (v_sale.id, v_pb.id, v_item.quantity, v_item.price, v_item.cost, v_item.subtotal);

    INSERT INTO inventory_movements (
      product_branch_id, branch_id, movement_type, transaction_type,
      quantity, stock_before, stock_after, price_at_movement, cost_at_movement,
      sale_id, reason, notes, created_by
    ) VALUES (
      v_pb.id, v_pb.branch_id, 'exit', 'sale',
      v_item.quantity, v_pb.stock_quantity, v_new_stock, v_item.price, v_item.cost,
      v_sale.id, 'Venta #' || left(v_sale.id::text, 8),
      'Método: ' || p_payment_method || ' | Modo precio: ' || coalesce(p_price_mode, 'ars'),
      v_user
    );
  END LOOP;

  RETURN v_sale;
END;
$function$;

REVOKE ALL ON FUNCTION public.process_pos_sale(uuid, uuid, numeric, numeric, numeric, text, numeric, numeric, numeric, uuid, text, jsonb, integer, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_pos_sale(uuid, uuid, numeric, numeric, numeric, text, numeric, numeric, numeric, uuid, text, jsonb, integer, numeric, numeric) TO authenticated;

-- 5. Confirmar un pedido de la tienda pagado con tarjeta: la venta incluye el recargo financiero
-- (es ingreso del comercio) y guarda las cuotas. El resto, igual que antes.
CREATE OR REPLACE FUNCTION public.confirm_store_order(p_store_order_id uuid)
 RETURNS sales
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order         store_orders;
  v_item          RECORD;
  v_pb            products_branch;
  v_sale          sales;
  v_confirmed_by  uuid;
  v_org_id        uuid;
  v_sale_total    numeric;
  v_surcharge     numeric;
BEGIN
  SELECT id, organization_id INTO v_confirmed_by, v_org_id
  FROM users WHERE auth_id = auth.uid();

  IF v_confirmed_by IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT * INTO v_order FROM store_orders WHERE id = p_store_order_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'store_order_not_found';
  END IF;

  IF v_order.status <> 'pending' THEN
    RAISE EXCEPTION 'store_order_not_pending';
  END IF;

  IF v_org_id <> v_order.organization_id THEN
    RAISE EXCEPTION 'not_authorized_for_this_organization';
  END IF;

  -- Solo la mercadería (+ el recargo financiero si pagó con tarjeta en cuotas). El envío se le
  -- paga al correo (no es ingreso) y la comisión la paga el comprador.
  v_surcharge := CASE WHEN v_order.payment_method = 'credit_card' THEN coalesce(v_order.card_surcharge_amount, 0) ELSE 0 END;
  v_sale_total := coalesce(v_order.subtotal, 0) + v_surcharge;

  INSERT INTO sales (branch_id, total, subtotal, payment_method, status, created_by,
                     card_installments, card_surcharge_pct, card_surcharge_amount)
  VALUES (
    v_order.branch_id, v_sale_total, coalesce(v_order.subtotal, 0),
    'Online', 'completed', v_confirmed_by,
    CASE WHEN v_order.payment_method = 'credit_card' THEN v_order.card_installments END,
    CASE WHEN v_order.payment_method = 'credit_card' THEN v_order.card_surcharge_pct END,
    v_surcharge
  )
  RETURNING * INTO v_sale;

  FOR v_item IN
    SELECT * FROM store_order_items WHERE store_order_id = p_store_order_id
  LOOP
    SELECT pb.* INTO v_pb
    FROM products_branch pb
    WHERE pb.product_id = v_item.product_id
      AND pb.branch_id = v_order.branch_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'product_not_found_in_online_branch: %', v_item.product_name;
    END IF;

    PERFORM adjust_branch_stock(
      v_pb.id, -v_item.quantity, 'sale',
      format('Pedido online #%s', left(p_store_order_id::text, 8)),
      format('Tienda online — %s', coalesce(v_order.customer_name, 'cliente')),
      v_sale.id, v_confirmed_by
    );

    INSERT INTO sale_items (sale_id, product_branch_id, quantity, price, cost, subtotal)
    VALUES (
      v_sale.id, v_pb.id, v_item.quantity,
      coalesce(v_item.unit_price, v_pb.price_sale, 0),
      coalesce(v_pb.price_cost, 0),
      coalesce(v_item.subtotal, v_item.quantity * coalesce(v_item.unit_price, v_pb.price_sale, 0))
    );
  END LOOP;

  UPDATE store_orders
     SET status = 'confirmed', confirmed_by = v_confirmed_by, sale_id = v_sale.id,
         confirmed_at = now(), updated_at = now()
   WHERE id = p_store_order_id;

  RETURN v_sale;
END;
$function$;

-- 6. La tienda pública lee el plan y si mostrar cuotas (mismo store_directory de prod + 2 columnas)
CREATE OR REPLACE VIEW store_directory AS
SELECT o.id AS organization_id,
    o.name AS organization_name,
    o.slug,
    s.branch_id,
    s.store_name,
    o.logo_url,
    s.favicon_url,
    s.accent_color,
    s.whatsapp_number,
    s.whatsapp_message_template,
    s.instagram_url,
    s.facebook_url,
    s.show_prices,
    s.payment_online_enabled,
    s.hero_title,
    s.hero_subtitle,
    s.features,
    s.logo_height,
    s.header_display,
    (s.payment_online_enabled AND (EXISTS ( SELECT 1
           FROM store_mercadopago_credentials c
          WHERE (c.organization_id = o.id)))) AS mercadopago_available,
    s.shipping_enabled,
    s.shipping_carrier,
    s.whatsapp_orders_enabled,
    s.transfer_enabled,
    s.transfer_cbu,
    s.transfer_alias,
    s.transfer_receipt_email,
    s.free_shipping_threshold,
    COALESCE(NULLIF(btrim((s.extra ->> 'pickup_address'::text)), ''::text), NULLIF(btrim(b.address), ''::text)) AS pickup_address,
    NULLIF(btrim((s.extra ->> 'pickup_hours'::text)), ''::text) AS pickup_hours,
    s.credit_card_enabled,
    o.credit_installments
   FROM ((organizations o
     JOIN store_settings s ON ((s.organization_id = o.id)))
     LEFT JOIN branches b ON ((b.id = s.branch_id)))
  WHERE ((s.enabled = true) AND ((COALESCE(o.subscription_status, 'active'::character varying))::text <> ALL ((ARRAY['pending'::character varying, 'suspended'::character varying])::text[])));

-- 7. Pantalla de pedido: cuotas y recargo
CREATE OR REPLACE FUNCTION public.get_public_store_order(p_store_order_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'id', o.id,
    'order_number', o.order_number,
    'organization_id', o.organization_id,
    'status', o.status,
    'payment_method', o.payment_method,
    'mp_status', o.mp_status,
    'subtotal', o.subtotal,
    'mp_fee_amount', o.mp_fee_amount,
    'total', o.total,
    'delivery_method', o.delivery_method,
    'shipping_carrier', o.shipping_carrier,
    'shipping_street', o.shipping_street,
    'shipping_number', o.shipping_number,
    'shipping_floor_apartment', o.shipping_floor_apartment,
    'shipping_city', o.shipping_city,
    'shipping_province', o.shipping_province,
    'shipping_postal_code', o.shipping_postal_code,
    'shipping_cost', o.shipping_cost,
    'shipping_original_cost', o.shipping_original_cost,
    'tracking_code', o.tracking_code,
    'shipped_at', o.shipped_at,
    'created_at', o.created_at,
    'confirmed_at', o.confirmed_at,
    'card_installments', o.card_installments,
    'card_surcharge_pct', o.card_surcharge_pct,
    'card_surcharge_amount', o.card_surcharge_amount,
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'product_name', i.product_name,
        'size', i.size,
        'quantity', i.quantity,
        'unit_price', i.unit_price,
        'subtotal', i.subtotal
      ) ORDER BY i.id)
      FROM store_order_items i
      WHERE i.store_order_id = o.id
    ), '[]'::jsonb)
  )
  FROM store_orders o
  WHERE o.id = p_store_order_id;
$function$;

-- 8. Guardar el plan de cuotas (dueño o admin). organizations solo deja actualizar al dueño, y
-- un admin también configura la caja y la tienda: por eso una función propia, que además valida.
CREATE OR REPLACE FUNCTION public.set_credit_installments(p_plan jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_org  uuid;
  v_role text;
  v_plan jsonb;
BEGIN
  SELECT organization_id, role::text INTO v_org, v_role FROM users WHERE auth_id = auth.uid();
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF v_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;
  IF p_plan IS NULL OR jsonb_typeof(p_plan) <> 'array' OR jsonb_array_length(p_plan) > 24 THEN
    RAISE EXCEPTION 'invalid_plan';
  END IF;

  -- Solo {cuotas entero 1..48, interes 0..500}, una fila por cantidad de cuotas, ordenado
  SELECT coalesce(jsonb_agg(jsonb_build_object('cuotas', cuotas, 'interes', interes) ORDER BY cuotas), '[]'::jsonb)
    INTO v_plan
  FROM (
    SELECT DISTINCT ON (cuotas) cuotas, interes
    FROM (
      SELECT (e->>'cuotas')::numeric::int AS cuotas, round((e->>'interes')::numeric, 2) AS interes
      FROM jsonb_array_elements(p_plan) e
    ) x
    WHERE cuotas BETWEEN 1 AND 48 AND interes BETWEEN 0 AND 500
    ORDER BY cuotas
  ) y;

  UPDATE organizations SET credit_installments = v_plan WHERE id = v_org;
  RETURN v_plan;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_credit_installments(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_credit_installments(jsonb) TO authenticated;
