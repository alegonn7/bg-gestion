-- Presupuestos: cotizaciones para clientes. No descuentan stock ni entran en la caja; cuando el
-- cliente confirma se pasan a venta desde el Punto de Venta (la venta queda vinculada).
-- "Vencido" no es un estado guardado: es un presupuesto abierto con valido_hasta en el pasado.

CREATE TABLE IF NOT EXISTS presupuestos (
  id                  uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     uuid          NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id           uuid          REFERENCES branches(id) ON DELETE SET NULL,   -- sucursal de los precios y el stock
  numero              bigint        NOT NULL,                                     -- lo asigna presupuestos_numerar()
  fecha               date          NOT NULL DEFAULT (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date,
  valido_hasta        date          NOT NULL,
  cliente_nombre      text          NOT NULL CHECK (length(trim(cliente_nombre)) > 0),
  cliente_telefono    text,
  cliente_email       text,
  cliente_doc_tipo    int,                                                        -- 80 = CUIT, 96 = DNI
  cliente_doc_nro     varchar(11),
  observaciones       text,
  price_mode          text          NOT NULL DEFAULT 'ars' CHECK (price_mode IN ('ars', 'usd', 'usd_to_ars')),
  -- [{ product_branch_id, codigo, descripcion, cantidad, precio, subtotal }] con los precios cotizados
  items               jsonb         NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) > 0),
  subtotal            numeric(14,2) NOT NULL CHECK (subtotal >= 0),
  descuento           numeric(14,2) NOT NULL DEFAULT 0 CHECK (descuento >= 0),
  total               numeric(14,2) NOT NULL CHECK (total >= 0),
  estado              text          NOT NULL DEFAULT 'abierto' CHECK (estado IN ('abierto', 'vendido', 'anulado')),
  sale_id             uuid          REFERENCES sales(id) ON DELETE SET NULL,
  vendido_en          timestamptz,
  created_by          uuid          REFERENCES users(id) ON DELETE SET NULL,
  created_by_name     text,
  anulado_por         uuid          REFERENCES users(id) ON DELETE SET NULL,
  anulado_por_nombre  text,
  anulado_en          timestamptz,
  created_at          timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (organization_id, numero),
  CHECK (valido_hasta >= fecha)
);

CREATE INDEX IF NOT EXISTS idx_presupuestos_org_fecha ON presupuestos (organization_id, fecha DESC, numero DESC);
CREATE INDEX IF NOT EXISTS idx_presupuestos_sale ON presupuestos (sale_id);
CREATE INDEX IF NOT EXISTS idx_presupuestos_branch ON presupuestos (branch_id);
CREATE INDEX IF NOT EXISTS idx_presupuestos_created_by ON presupuestos (created_by);
CREATE INDEX IF NOT EXISTS idx_presupuestos_anulado_por ON presupuestos (anulado_por);

-- Numeración correlativa por organización (el lock evita números repetidos)
CREATE OR REPLACE FUNCTION public.presupuestos_numerar() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('presupuestos' || NEW.organization_id::text));
  SELECT coalesce(max(p.numero), 0) + 1 INTO NEW.numero
    FROM public.presupuestos p
   WHERE p.organization_id = NEW.organization_id;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS presupuestos_numerar ON presupuestos;
CREATE TRIGGER presupuestos_numerar BEFORE INSERT ON presupuestos FOR EACH ROW EXECUTE FUNCTION public.presupuestos_numerar();

-- Quién lo hizo y quién lo anuló lo pone la base. Solo se permite pasar de abierto a vendido
-- (con una venta de la misma organización) o de abierto a anulado; nunca volver atrás.
CREATE OR REPLACE FUNCTION public.presupuestos_auditar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  usuario_id     uuid;
  usuario_nombre text;
BEGIN
  SELECT u.id, coalesce(nullif(u.full_name, ''), u.email) INTO usuario_id, usuario_nombre
    FROM public.users u
   WHERE u.auth_id = (SELECT auth.uid());

  IF TG_OP = 'INSERT' THEN
    NEW.estado := 'abierto';
    NEW.sale_id := NULL;
    NEW.vendido_en := NULL;
    NEW.created_by := coalesce(usuario_id, NEW.created_by);
    NEW.created_by_name := coalesce(usuario_nombre, NEW.created_by_name);
    RETURN NEW;
  END IF;

  IF NEW.estado = OLD.estado THEN
    RETURN NEW;
  END IF;
  IF OLD.estado <> 'abierto' THEN
    RAISE EXCEPTION 'El presupuesto ya está %', OLD.estado;
  END IF;

  IF NEW.estado = 'vendido' THEN
    IF NEW.sale_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.sales s JOIN public.branches b ON b.id = s.branch_id
       WHERE s.id = NEW.sale_id AND b.organization_id = OLD.organization_id
    ) THEN
      RAISE EXCEPTION 'La venta del presupuesto no es válida';
    END IF;
    NEW.vendido_en := now();
  ELSIF NEW.estado = 'anulado' THEN
    NEW.anulado_por := usuario_id;
    NEW.anulado_por_nombre := usuario_nombre;
    NEW.anulado_en := now();
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS presupuestos_auditar ON presupuestos;
CREATE TRIGGER presupuestos_auditar BEFORE INSERT OR UPDATE ON presupuestos FOR EACH ROW EXECUTE FUNCTION public.presupuestos_auditar();

REVOKE ALL ON FUNCTION public.presupuestos_numerar() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.presupuestos_auditar() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.presupuestos_auditar() TO authenticated;

-- Cada organización ve y crea solo sus presupuestos; de uno guardado solo cambia el estado
-- (y la venta a la que se pasó)
ALTER TABLE presupuestos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS presupuestos_select ON presupuestos;
CREATE POLICY presupuestos_select ON presupuestos FOR SELECT TO authenticated
  USING (organization_id = (SELECT organization_id FROM users WHERE auth_id = (SELECT auth.uid())));
DROP POLICY IF EXISTS presupuestos_insert ON presupuestos;
CREATE POLICY presupuestos_insert ON presupuestos FOR INSERT TO authenticated
  WITH CHECK (organization_id = (SELECT organization_id FROM users WHERE auth_id = (SELECT auth.uid())));
DROP POLICY IF EXISTS presupuestos_update ON presupuestos;
CREATE POLICY presupuestos_update ON presupuestos FOR UPDATE TO authenticated
  USING (organization_id = (SELECT organization_id FROM users WHERE auth_id = (SELECT auth.uid())))
  WITH CHECK (organization_id = (SELECT organization_id FROM users WHERE auth_id = (SELECT auth.uid())));
-- El soporte de la plataforma mira, no opera
DROP POLICY IF EXISTS soporte_ver ON presupuestos;
CREATE POLICY soporte_ver ON presupuestos FOR SELECT TO authenticated
  USING (public.is_platform_admin() AND organization_id = public.support_org_id());

REVOKE ALL ON presupuestos FROM anon;
REVOKE UPDATE, DELETE ON presupuestos FROM authenticated;
GRANT SELECT, INSERT ON presupuestos TO authenticated;
GRANT UPDATE (estado, sale_id) ON presupuestos TO authenticated;
