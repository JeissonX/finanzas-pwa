-- 20261212_fase2_ui_metas_omitidos.sql
-- Migración aditiva Fase 2: colores/metas/conciliación en carteras, visual en catalogo_categorias,
-- tabla gastos_recurrentes_omitidos y parche de process_recurring_expenses_rpc().

-- 1. Columnas aditivas en public.carteras
ALTER TABLE public.carteras ADD COLUMN IF NOT EXISTS color_card TEXT;
ALTER TABLE public.carteras ADD COLUMN IF NOT EXISTS meta_monto NUMERIC;
ALTER TABLE public.carteras ADD COLUMN IF NOT EXISTS meta_fecha_inicio DATE;
ALTER TABLE public.carteras ADD COLUMN IF NOT EXISTS meta_fecha_objetivo DATE;
ALTER TABLE public.carteras ADD COLUMN IF NOT EXISTS ultimo_ajuste_at TIMESTAMPTZ;

ALTER TABLE public.carteras DROP CONSTRAINT IF EXISTS chk_carteras_meta_monto_entero;
ALTER TABLE public.carteras ADD CONSTRAINT chk_carteras_meta_monto_entero CHECK (
    meta_monto IS NULL OR (meta_monto > 0 AND meta_monto = trunc(meta_monto))
);

-- 2. Columnas aditivas en public.catalogo_categorias
ALTER TABLE public.catalogo_categorias ADD COLUMN IF NOT EXISTS color TEXT;
ALTER TABLE public.catalogo_categorias ADD COLUMN IF NOT EXISTS icono TEXT;

-- 3. Tabla de omisiones puntuales de gastos recurrentes por ciclo Corte 25
CREATE TABLE IF NOT EXISTS public.gastos_recurrentes_omitidos (
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    recurrente_id TEXT NOT NULL REFERENCES public.gastos_recurrentes(id) ON DELETE CASCADE,
    ciclo TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, recurrente_id, ciclo)
);

CREATE INDEX IF NOT EXISTS idx_gastos_recurrentes_omitidos_user_ciclo
    ON public.gastos_recurrentes_omitidos (user_id, ciclo);

ALTER TABLE public.gastos_recurrentes_omitidos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "propietario_gastos_recurrentes_omitidos" ON public.gastos_recurrentes_omitidos;
CREATE POLICY "propietario_gastos_recurrentes_omitidos" ON public.gastos_recurrentes_omitidos
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

REVOKE ALL ON TABLE public.gastos_recurrentes_omitidos FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gastos_recurrentes_omitidos TO authenticated;
ALTER TABLE public.gastos_recurrentes_omitidos REPLICA IDENTITY FULL;

-- 4. Parche de public.process_recurring_expenses_rpc() para respetar gastos_recurrentes_omitidos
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
