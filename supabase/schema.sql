-- ==============================================================================
-- FINANZAS PWA - ESQUEMA DE BASE DE DATOS POSTGRESQL & SUPABASE
-- Versión: 4.0.0 (DDL Declarativo Limpio: RLS por Propietario Autenticado y Pesos Enteros COP)
-- TimeZone Canónica: America/Bogota (Corte Nómina: día 25)
-- ==============================================================================

-- 1. EXTENSIONES
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ==============================================================================
-- 2. TABLAS PRINCIPALES (DDL DECLARATIVO LIMPIO)
-- ==============================================================================

-- 2.1 Carteras y Cuentas de Balance
CREATE TABLE IF NOT EXISTS public.carteras (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    nombre TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('debito', 'credito', 'inversion', 'efectivo', 'deuda', 'remunerado')),
    saldo_inicial NUMERIC NOT NULL DEFAULT 0,
    saldo_actual NUMERIC NOT NULL DEFAULT 0,
    icono TEXT DEFAULT '💳',
    orden INT NOT NULL DEFAULT 99,
    permite_gasto BOOLEAN NOT NULL DEFAULT true,
    activa BOOLEAN NOT NULL DEFAULT true,
    dia_corte INT,
    dia_pago INT,
    limite_credito NUMERIC,
    color_card TEXT,
    meta_monto NUMERIC,
    meta_fecha_inicio DATE,
    meta_fecha_objetivo DATE,
    ultimo_ajuste_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_carteras_user_nombre UNIQUE (user_id, nombre),
    CONSTRAINT carteras_saldos_pesos_enteros CHECK (saldo_inicial = trunc(saldo_inicial) AND saldo_actual = trunc(saldo_actual))
);

-- 2.2 Transacciones de Ingreso, Gasto, Transferencia y Conciliación
CREATE TABLE IF NOT EXISTS public.transacciones (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    client_mutation_id UUID,
    fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    tipo TEXT NOT NULL CHECK (tipo IN ('GASTO', 'INGRESO', 'TRANSFERENCIA', 'AJUSTE')),
    monto NUMERIC NOT NULL,
    macro_categoria TEXT NOT NULL DEFAULT '',
    subcategoria TEXT NOT NULL DEFAULT '',
    cuenta TEXT NOT NULL DEFAULT '',
    cuenta_origen TEXT,
    cuenta_destino TEXT,
    detalle TEXT DEFAULT '',
    ciclo TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT transacciones_monto_pesos_enteros CHECK (monto = trunc(monto) AND monto > 0)
);

-- 2.3 Catálogo Maestro de Categorías y Presupuestos Base
CREATE TABLE IF NOT EXISTS public.catalogo_categorias (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL DEFAULT 'GASTO' CHECK (tipo IN ('GASTO', 'INGRESO')),
    macro_categoria TEXT NOT NULL,
    subcategoria TEXT NOT NULL,
    presupuesto_base NUMERIC NOT NULL DEFAULT 0,
    activo BOOLEAN NOT NULL DEFAULT true,
    orden_macro INTEGER NOT NULL DEFAULT 99,
    orden INTEGER NOT NULL DEFAULT 99,
    medio_pago_sugerido TEXT,
    cuenta_defecto TEXT,
    color TEXT,
    icono TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_catalogo_user_tipo_macro_sub UNIQUE (user_id, tipo, macro_categoria, subcategoria),
    CONSTRAINT catalogo_presupuesto_pesos_enteros CHECK (presupuesto_base = trunc(presupuesto_base) AND presupuesto_base >= 0)
);

-- 2.4 Gastos Recurrentes Programados
CREATE TABLE IF NOT EXISTS public.gastos_recurrentes (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    nombre TEXT NOT NULL,
    monto NUMERIC NOT NULL,
    macro_categoria TEXT NOT NULL,
    subcategoria TEXT NOT NULL,
    cuenta TEXT NOT NULL,
    dia_pago INT NOT NULL CHECK (dia_pago BETWEEN 1 AND 31),
    activo BOOLEAN NOT NULL DEFAULT true,
    ultimo_ciclo_ejecutado TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT gastos_recurrentes_monto_pesos_enteros CHECK (monto = trunc(monto) AND monto > 0)
);

-- 2.4b Omisiones puntuales de gastos recurrentes por ciclo Corte 25
CREATE TABLE IF NOT EXISTS public.gastos_recurrentes_omitidos (
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    recurrente_id TEXT NOT NULL REFERENCES public.gastos_recurrentes(id) ON DELETE CASCADE,
    ciclo TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, recurrente_id, ciclo)
);

-- 2.5 Histórico de Patrimonio Neto
CREATE TABLE IF NOT EXISTS public.historico_patrimonio (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    fecha_cierre TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    total_activos NUMERIC NOT NULL DEFAULT 0,
    total_pasivos NUMERIC NOT NULL DEFAULT 0,
    patrimonio_neto NUMERIC NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT historico_patrimonio_pesos_enteros CHECK (
        total_activos = trunc(total_activos) AND
        total_pasivos = trunc(total_pasivos) AND
        patrimonio_neto = trunc(patrimonio_neto)
    )
);

-- 2.6 Registro de Préstamos / Cuentas por Cobrar
CREATE TABLE IF NOT EXISTS public.prestamos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    deudor TEXT NOT NULL,
    monto NUMERIC NOT NULL CHECK (monto > 0 AND monto = trunc(monto)),
    fecha_prestamo DATE NOT NULL DEFAULT CURRENT_DATE,
    cuenta_origen TEXT NOT NULL,
    cuenta_destino TEXT,
    nota TEXT,
    estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'PAGADO')),
    fecha_pago DATE,
    tx_salida_id TEXT,
    tx_entrada_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.7 TABLA DE TANQUEADAS Y CONTROL DE COMBUSTIBLE
CREATE TABLE IF NOT EXISTS public.tanqueadas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    transaccion_id TEXT,
    vehiculo TEXT NOT NULL CHECK (vehiculo IN ('MAZDA_2', 'MOTOCICLETA')),
    fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    monto NUMERIC NOT NULL CHECK (monto > 0),
    kilometraje INTEGER CHECK (kilometraje IS NULL OR kilometraje >= 0),
    galones NUMERIC(8,3) CHECK (galones IS NULL OR galones > 0),
    precio_galon NUMERIC CHECK (precio_galon IS NULL OR precio_galon > 0),
    tanque_lleno BOOLEAN NOT NULL DEFAULT TRUE,
    estacion TEXT,
    nota TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- 3. ÍNDICES ESTRATÉGICOS
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_carteras_user_orden ON public.carteras (user_id, orden);
CREATE INDEX IF NOT EXISTS idx_transacciones_user_fecha ON public.transacciones (user_id, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_transacciones_user_ciclo ON public.transacciones (user_id, ciclo);
CREATE INDEX IF NOT EXISTS idx_transacciones_user_cuentas ON public.transacciones (user_id, cuenta_origen, cuenta_destino);
CREATE UNIQUE INDEX IF NOT EXISTS uq_transacciones_client_mutation_id_partial ON public.transacciones (client_mutation_id) WHERE client_mutation_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_transacciones_client_mutation_id ON public.transacciones (client_mutation_id);
CREATE INDEX IF NOT EXISTS idx_catalogo_user_macro ON public.catalogo_categorias (user_id, macro_categoria);
CREATE INDEX IF NOT EXISTS idx_recurrentes_user_activo ON public.gastos_recurrentes (user_id, activo);
CREATE INDEX IF NOT EXISTS idx_historico_patrimonio_user_fecha_cierre ON public.historico_patrimonio (user_id, fecha_cierre DESC);
CREATE INDEX IF NOT EXISTS idx_tanqueadas_user_vehiculo_fecha ON public.tanqueadas (user_id, vehiculo, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_tanqueadas_transaccion_id ON public.tanqueadas (transaccion_id) WHERE transaccion_id IS NOT NULL;

-- ==============================================================================
-- 4. FUNCIONES RPC
-- ==============================================================================

-- 4.1 Cálculo del ciclo nómina en horario Colombia (Corte 25 - Formato 'YYYY-MM')
CREATE OR REPLACE FUNCTION public.cycle_id_colombia(p_date TIMESTAMPTZ DEFAULT NOW())
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_bogota_date TIMESTAMP;
    v_year INT;
    v_month INT;
    v_day INT;
    v_cycle_year INT;
    v_cycle_month INT;
BEGIN
    v_bogota_date := p_date AT TIME ZONE 'America/Bogota';
    v_year := EXTRACT(YEAR FROM v_bogota_date)::INT;
    v_month := EXTRACT(MONTH FROM v_bogota_date)::INT;
    v_day := EXTRACT(DAY FROM v_bogota_date)::INT;

    IF v_day >= 25 THEN
        v_cycle_year := v_year;
        v_cycle_month := v_month;
    ELSE
        v_cycle_month := v_month - 1;
        IF v_cycle_month < 1 THEN
            v_cycle_month := 12;
            v_cycle_year := v_year - 1;
        ELSE
            v_cycle_year := v_year;
        END IF;
    END IF;

    RETURN TO_CHAR(v_cycle_year, 'FM0000') || '-' || TO_CHAR(v_cycle_month, 'FM00');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cycle_id_colombia(TIMESTAMPTZ) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cycle_id_colombia(TIMESTAMPTZ) TO authenticated;

-- 4.2 Intercambio Transaccional y Seguro del Orden de Carteras
CREATE OR REPLACE FUNCTION public.swap_carteras_orden(
    id_a TEXT,
    orden_a INT,
    id_b TEXT,
    orden_b INT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user_id UUID;
    v_count_a INT;
    v_count_b INT;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    -- Validar propiedad de id_a
    UPDATE public.carteras
    SET orden = orden_a, updated_at = NOW()
    WHERE id = id_a AND user_id = v_user_id;
    GET DIAGNOSTICS v_count_a = ROW_COUNT;

    IF v_count_a = 0 THEN
        RAISE EXCEPTION 'Cartera A no encontrada o no pertenece al usuario autenticado';
    END IF;

    -- Validar propiedad de id_b
    UPDATE public.carteras
    SET orden = orden_b, updated_at = NOW()
    WHERE id = id_b AND user_id = v_user_id;
    GET DIAGNOSTICS v_count_b = ROW_COUNT;

    IF v_count_b = 0 THEN
        RAISE EXCEPTION 'Cartera B no encontrada o no pertenece al usuario autenticado';
    END IF;

    RETURN true;
EXCEPTION
    WHEN OTHERS THEN
        RAISE EXCEPTION 'Fallo al intercambiar orden de carteras: %', SQLERRM;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.swap_carteras_orden(TEXT, INT, TEXT, INT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.swap_carteras_orden(TEXT, INT, TEXT, INT) TO authenticated;

-- 4.3 Procesamiento Atómico de Gastos Recurrentes en Base de Datos
CREATE OR REPLACE FUNCTION public.process_recurring_expenses_rpc()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user_id UUID;
    v_now_bogota TIMESTAMP;
    v_year INT;
    v_month INT;
    v_day INT;
    v_cycle_id TEXT;
    v_days_in_month INT;
    v_rec RECORD;
    v_effective_day INT;
    v_tx_id TEXT;
    v_count INT := 0;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    v_now_bogota := NOW() AT TIME ZONE 'America/Bogota';
    v_year := EXTRACT(YEAR FROM v_now_bogota)::INT;
    v_month := EXTRACT(MONTH FROM v_now_bogota)::INT;
    v_day := EXTRACT(DAY FROM v_now_bogota)::INT;

    v_cycle_id := public.cycle_id_colombia(NOW());

    -- Días reales en el mes actual en Bogotá (soporta bisiestos y meses cortos)
    v_days_in_month := EXTRACT(DAY FROM (DATE_TRUNC('month', v_now_bogota) + INTERVAL '1 month - 1 day'))::INT;

    FOR v_rec IN
        SELECT r.* FROM public.gastos_recurrentes r
        WHERE r.activo = true
          AND r.user_id = v_user_id
          AND NOT EXISTS (
              SELECT 1
              FROM public.gastos_recurrentes_omitidos o
              WHERE o.user_id = r.user_id
                AND o.recurrente_id = r.id
                AND o.ciclo = v_cycle_id
          )
        FOR UPDATE
    LOOP
        v_effective_day := LEAST(v_rec.dia_pago, v_days_in_month);

        IF v_day >= v_effective_day AND (v_rec.ultimo_ciclo_ejecutado IS NULL OR v_rec.ultimo_ciclo_ejecutado != v_cycle_id) THEN
            v_tx_id := 'REC_' || v_rec.id || '_' || v_cycle_id;

            -- Inserción idempotente de la transacción asociada al usuario
            INSERT INTO public.transacciones (
                id,
                user_id,
                fecha,
                tipo,
                monto,
                macro_categoria,
                subcategoria,
                cuenta,
                cuenta_origen,
                cuenta_destino,
                detalle,
                ciclo
            ) VALUES (
                v_tx_id,
                v_user_id,
                NOW(),
                'GASTO',
                v_rec.monto,
                v_rec.macro_categoria,
                v_rec.subcategoria,
                v_rec.cuenta,
                v_rec.cuenta,
                NULL,
                'Débito automático programado: ' || v_rec.nombre,
                v_cycle_id
            ) ON CONFLICT (id) DO NOTHING;

            -- Actualizar el último ciclo ejecutado en el gasto recurrente del usuario
            UPDATE public.gastos_recurrentes
            SET ultimo_ciclo_ejecutado = v_cycle_id
            WHERE id = v_rec.id AND user_id = v_user_id;

            v_count := v_count + 1;
        END IF;
    END LOOP;

    RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.process_recurring_expenses_rpc() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.process_recurring_expenses_rpc() TO authenticated;

-- ==============================================================================
-- 5. TRIGGER: RECALCULAR SALDOS DE CARTERAS
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.recalcular_saldos_carteras()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user_id UUID;
    v_cuentas_afectadas TEXT[] := ARRAY[]::TEXT[];
    v_cuenta TEXT;
    v_entradas NUMERIC;
    v_salidas NUMERIC;
BEGIN
    v_user_id := COALESCE(NEW.user_id, OLD.user_id);
    IF v_user_id IS NULL THEN
        v_user_id := auth.uid();
    END IF;

    -- Recolectar nombres de cuentas impactadas
    IF TG_OP = 'INSERT' THEN
        IF NEW.cuenta_origen IS NOT NULL THEN v_cuentas_afectadas := array_append(v_cuentas_afectadas, NEW.cuenta_origen); END IF;
        IF NEW.cuenta_destino IS NOT NULL THEN v_cuentas_afectadas := array_append(v_cuentas_afectadas, NEW.cuenta_destino); END IF;
    ELSIF TG_OP = 'DELETE' THEN
        IF OLD.cuenta_origen IS NOT NULL THEN v_cuentas_afectadas := array_append(v_cuentas_afectadas, OLD.cuenta_origen); END IF;
        IF OLD.cuenta_destino IS NOT NULL THEN v_cuentas_afectadas := array_append(v_cuentas_afectadas, OLD.cuenta_destino); END IF;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.cuenta_origen IS NOT NULL THEN v_cuentas_afectadas := array_append(v_cuentas_afectadas, OLD.cuenta_origen); END IF;
        IF OLD.cuenta_destino IS NOT NULL THEN v_cuentas_afectadas := array_append(v_cuentas_afectadas, OLD.cuenta_destino); END IF;
        IF NEW.cuenta_origen IS NOT NULL THEN v_cuentas_afectadas := array_append(v_cuentas_afectadas, NEW.cuenta_origen); END IF;
        IF NEW.cuenta_destino IS NOT NULL THEN v_cuentas_afectadas := array_append(v_cuentas_afectadas, NEW.cuenta_destino); END IF;
    END IF;

    -- Recalcular saldo_actual para cada cartera afectada del usuario correspondiente
    FOREACH v_cuenta IN ARRAY (SELECT ARRAY(SELECT DISTINCT unnest(v_cuentas_afectadas)))
    LOOP
        SELECT COALESCE(SUM(monto), 0) INTO v_entradas
        FROM public.transacciones
        WHERE cuenta_destino = v_cuenta
          AND (v_user_id IS NULL OR user_id = v_user_id);

        SELECT COALESCE(SUM(monto), 0) INTO v_salidas
        FROM public.transacciones
        WHERE cuenta_origen = v_cuenta
          AND (v_user_id IS NULL OR user_id = v_user_id);

        UPDATE public.carteras
        SET saldo_actual = saldo_inicial + v_entradas - v_salidas,
            updated_at = NOW()
        WHERE nombre = v_cuenta
          AND (v_user_id IS NULL OR user_id = v_user_id);
    END LOOP;

    RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.recalcular_saldos_carteras() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.recalcular_saldos_carteras() TO authenticated;

DROP TRIGGER IF EXISTS trg_recalcular_saldos_carteras ON public.transacciones;
CREATE TRIGGER trg_recalcular_saldos_carteras
AFTER INSERT OR UPDATE OR DELETE ON public.transacciones
FOR EACH ROW
EXECUTE FUNCTION public.recalcular_saldos_carteras();

-- ==============================================================================
-- 6. POLÍTICAS DE SEGURIDAD (RLS) ESTRICTAS POR PROPIETARIO
-- ==============================================================================

ALTER TABLE public.carteras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transacciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogo_categorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gastos_recurrentes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.historico_patrimonio ENABLE ROW LEVEL SECURITY;

-- Limpieza y creación de políticas propietarias
DROP POLICY IF EXISTS "Acceso total a carteras" ON public.carteras;
DROP POLICY IF EXISTS "Propietario carteras" ON public.carteras;
DROP POLICY IF EXISTS "propietario_carteras" ON public.carteras;
CREATE POLICY "propietario_carteras" ON public.carteras
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Acceso total a transacciones" ON public.transacciones;
DROP POLICY IF EXISTS "Propietario transacciones" ON public.transacciones;
DROP POLICY IF EXISTS "propietario_transacciones" ON public.transacciones;
CREATE POLICY "propietario_transacciones" ON public.transacciones
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Acceso total a catalogo_categorias" ON public.catalogo_categorias;
DROP POLICY IF EXISTS "Propietario catalogo_categorias" ON public.catalogo_categorias;
DROP POLICY IF EXISTS "propietario_catalogo_categorias" ON public.catalogo_categorias;
CREATE POLICY "propietario_catalogo_categorias" ON public.catalogo_categorias
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Acceso total a gastos_recurrentes" ON public.gastos_recurrentes;
DROP POLICY IF EXISTS "Propietario gastos_recurrentes" ON public.gastos_recurrentes;
DROP POLICY IF EXISTS "propietario_gastos_recurrentes" ON public.gastos_recurrentes;
CREATE POLICY "propietario_gastos_recurrentes" ON public.gastos_recurrentes
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Acceso total a historico_patrimonio" ON public.historico_patrimonio;
DROP POLICY IF EXISTS "Propietario historico_patrimonio" ON public.historico_patrimonio;
DROP POLICY IF EXISTS "propietario_historico_patrimonio" ON public.historico_patrimonio;
CREATE POLICY "propietario_historico_patrimonio" ON public.historico_patrimonio
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

-- ==============================================================================
-- 7. PERMISOS EXPLÍCITOS DE TABLAS
-- ==============================================================================

REVOKE ALL ON TABLE public.carteras FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.carteras TO authenticated;

REVOKE ALL ON TABLE public.transacciones FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.transacciones TO authenticated;

REVOKE ALL ON TABLE public.catalogo_categorias FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.catalogo_categorias TO authenticated;

REVOKE ALL ON TABLE public.gastos_recurrentes FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gastos_recurrentes TO authenticated;

REVOKE ALL ON TABLE public.historico_patrimonio FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.historico_patrimonio TO authenticated;

-- Habilitar REPLICA IDENTITY FULL para transmisiones Realtime precisas de deletes/updates
ALTER TABLE public.carteras REPLICA IDENTITY FULL;
ALTER TABLE public.transacciones REPLICA IDENTITY FULL;
ALTER TABLE public.gastos_recurrentes REPLICA IDENTITY FULL;


-- RPCs de renombrado en cascada (documentados en 20261117_categorias_ingresos_y_cascada.sql)
CREATE OR REPLACE FUNCTION public.rename_categoria_cascade(
  p_tipo TEXT,
  p_old_macro TEXT,
  p_old_sub TEXT,
  p_new_macro TEXT,
  p_new_sub TEXT
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE public.catalogo_categorias
     SET macro_categoria = p_new_macro,
         subcategoria    = p_new_sub,
         updated_at      = NOW()
   WHERE user_id = auth.uid()
     AND tipo = p_tipo
     AND macro_categoria = p_old_macro
     AND subcategoria = p_old_sub;

  UPDATE public.transacciones
     SET macro_categoria = p_new_macro,
         subcategoria    = p_new_sub
   WHERE user_id = auth.uid()
     AND macro_categoria = p_old_macro
     AND subcategoria = p_old_sub;
END;
$$;

CREATE OR REPLACE FUNCTION public.rename_macro_cascade(
  p_tipo TEXT,
  p_old_macro TEXT,
  p_new_macro TEXT
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE public.catalogo_categorias
     SET macro_categoria = p_new_macro,
         updated_at      = NOW()
   WHERE user_id = auth.uid()
     AND tipo = p_tipo
     AND macro_categoria = p_old_macro;

  UPDATE public.transacciones
     SET macro_categoria = p_new_macro
   WHERE user_id = auth.uid()
     AND macro_categoria = p_old_macro;
END;
$$;


-- RPCs de reordenamiento manual de macrocategorías y subcategorías
CREATE OR REPLACE FUNCTION public.swap_macro_orden(
  p_tipo TEXT,
  p_macro_a TEXT,
  p_orden_a INTEGER,
  p_macro_b TEXT,
  p_orden_b INTEGER
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE public.catalogo_categorias
     SET orden_macro = p_orden_b,
         updated_at = NOW()
   WHERE user_id = auth.uid()
     AND tipo = p_tipo
     AND macro_categoria = p_macro_a;

  UPDATE public.catalogo_categorias
     SET orden_macro = p_orden_a,
         updated_at = NOW()
   WHERE user_id = auth.uid()
     AND tipo = p_tipo
     AND macro_categoria = p_macro_b;
END;
$$;

CREATE OR REPLACE FUNCTION public.swap_subcategoria_orden(
  p_id_a TEXT,
  p_orden_a INTEGER,
  p_id_b TEXT,
  p_orden_b INTEGER
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE public.catalogo_categorias
     SET orden = p_orden_b,
         updated_at = NOW()
   WHERE user_id = auth.uid()
     AND id = p_id_a;

  UPDATE public.catalogo_categorias
     SET orden = p_orden_a,
         updated_at = NOW()
   WHERE user_id = auth.uid()
     AND id = p_id_b;
END;
$$;


-- RLS y permisos para public.prestamos
ALTER TABLE public.prestamos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "propietario_prestamos" ON public.prestamos;
CREATE POLICY "propietario_prestamos" ON public.prestamos
    FOR ALL TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON TABLE public.prestamos FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.prestamos TO authenticated;
ALTER TABLE public.prestamos REPLICA IDENTITY FULL;

-- RPCs de gestión de préstamos
CREATE OR REPLACE FUNCTION public.crear_prestamo_rpc(
  p_deudor TEXT,
  p_monto NUMERIC,
  p_fecha_prestamo DATE,
  p_cuenta_origen TEXT,
  p_nota TEXT
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_prestamo_id UUID;
  v_tx_id UUID;
BEGIN
  INSERT INTO public.transacciones (
    user_id, tipo, monto, macro_categoria, subcategoria,
    cuenta_origen, cuenta_destino, detalle, fecha
  ) VALUES (
    auth.uid(), 'GASTO', p_monto, 'Varios', 'Préstamos Otorgados',
    p_cuenta_origen, NULL, 'Préstamo a ' || p_deudor || COALESCE(': ' || p_nota, ''),
    p_fecha_prestamo::timestamptz
  ) RETURNING id INTO v_tx_id;

  INSERT INTO public.prestamos (
    user_id, deudor, monto, fecha_prestamo, cuenta_origen, nota, estado, tx_salida_id
  ) VALUES (
    auth.uid(), p_deudor, p_monto, p_fecha_prestamo, p_cuenta_origen, p_nota, 'PENDIENTE', v_tx_id::text
  ) RETURNING id INTO v_prestamo_id;

  RETURN v_prestamo_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.cobrar_prestamo_rpc(
  p_prestamo_id UUID,
  p_cuenta_destino TEXT,
  p_fecha_pago DATE DEFAULT CURRENT_DATE
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_prestamo RECORD;
  v_tx_id UUID;
  v_fecha_efectiva DATE;
BEGIN
  SELECT * INTO v_prestamo FROM public.prestamos
   WHERE id = p_prestamo_id AND user_id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Préstamo no encontrado';
  END IF;

  IF v_prestamo.estado = 'PAGADO' THEN
    RAISE EXCEPTION 'El préstamo ya ha sido cobrado previamente';
  END IF;

  v_fecha_efectiva := COALESCE(p_fecha_pago, CURRENT_DATE);

  INSERT INTO public.transacciones (
    user_id, tipo, monto, macro_categoria, subcategoria,
    cuenta_origen, cuenta_destino, detalle, fecha
  ) VALUES (
    auth.uid(), 'INGRESO', v_prestamo.monto, 'Otros Ingresos', 'Préstamos Cobrados',
    NULL, p_cuenta_destino, 'Pago de préstamo: ' || v_prestamo.deudor || COALESCE(' (' || v_prestamo.nota || ')', ''),
    v_fecha_efectiva::timestamptz
  ) RETURNING id INTO v_tx_id;

  UPDATE public.prestamos
     SET estado = 'PAGADO',
         cuenta_destino = p_cuenta_destino,
         fecha_pago = v_fecha_efectiva,
         tx_entrada_id = v_tx_id::text,
         updated_at = NOW()
   WHERE id = p_prestamo_id AND user_id = auth.uid();
END;
$$;

CREATE OR REPLACE FUNCTION public.eliminar_prestamo_rpc(
  p_prestamo_id UUID
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_prestamo RECORD;
BEGIN
  SELECT * INTO v_prestamo FROM public.prestamos
   WHERE id = p_prestamo_id AND user_id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Préstamo no encontrado';
  END IF;

  IF v_prestamo.tx_salida_id IS NOT NULL THEN
    DELETE FROM public.transacciones WHERE id::text = v_prestamo.tx_salida_id AND user_id = auth.uid();
  END IF;

  IF v_prestamo.tx_entrada_id IS NOT NULL THEN
    DELETE FROM public.transacciones WHERE id::text = v_prestamo.tx_entrada_id AND user_id = auth.uid();
  END IF;

  DELETE FROM public.prestamos WHERE id = p_prestamo_id AND user_id = auth.uid();
END;
$$;

-- RLS y permisos para public.tanqueadas
ALTER TABLE public.tanqueadas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "propietario_tanqueadas" ON public.tanqueadas;
CREATE POLICY "propietario_tanqueadas" ON public.tanqueadas
    FOR ALL TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON TABLE public.tanqueadas FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tanqueadas TO authenticated;
ALTER TABLE public.tanqueadas REPLICA IDENTITY FULL;

-- Trigger para eliminar tanqueada vinculada cuando se borra su transacción
CREATE OR REPLACE FUNCTION public.trg_delete_tanqueada_on_transaccion_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF OLD.id IS NOT NULL THEN
    DELETE FROM public.tanqueadas
     WHERE transaccion_id = OLD.id::text;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_transacciones_delete_tanqueada ON public.transacciones;
CREATE TRIGGER trg_transacciones_delete_tanqueada
  AFTER DELETE ON public.transacciones
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_delete_tanqueada_on_transaccion_delete();
