# Finanzas PWA

Aplicación web progresiva (PWA) offline-first para control financiero personal y gestión patrimonial en Colombia, respaldada por Supabase (PostgreSQL + Realtime) con cálculo automático de saldos mediante triggers de base de datos, políticas estrictas de seguridad por propietario (RLS), restricciones de pesos colombianos enteros (COP) y ciclo salarial con corte al día 25 en hora Colombia (`America/Bogota`).

---

## 🌟 Arquitectura y Características

1. **Gestión de Base de Datos, Hardening RLS y Auditoría Contable (Supabase)**:
   - **DDL Declarativo Limpio**: Documentado en `supabase/schema.sql` para nuevas instalaciones desde cero, con restricciones `CHECK` de pesos enteros (`monto = trunc(monto)`), clave foránea `user_id` vinculada a `auth.users(id)` con `DEFAULT auth.uid()`, e índices estratégicos.
   - **Migración Versionada e Idempotente (`20261027_hardening_rls_and_constraints.sql`)**: Diseñada para actualizar bases preexistentes de forma segura:
     - **Verificación de Propietario Explícito**: Requiere obligatoriamente que el DBA defina la variable de sesión `SET LOCAL app.owner_user_id = '<UUID_PROPIETARIO>';` antes de correr, abortando si no se define o si el usuario no existe en `auth.users`.
     - **Pre-validación Contable Estricta (Sin Truncamiento Silencioso)**: No altera importes ni saldos; aborta la migración con un mensaje explícito si detecta importes `<= 0`, valores fraccionarios o saldos inconsistentes en cualquiera de las 5 tablas maestras.
     - **Aislamiento Multi-Usuario**: Endurece las restricciones únicas por usuario (`uq_carteras_user_nombre` y `uq_catalogo_user_tipo_macro_sub`).
   - **Triggers y Funciones RPC Transaccionales**:
     - Trigger `recalcular_saldos_carteras` (`SECURITY DEFINER`, `SET search_path = pg_catalog, public`) que recalcula automáticamente `saldo_actual` ante inserciones, ediciones o eliminaciones en `transacciones`.
     - Trigger `trg_transacciones_delete_tanqueada` para limpiar automáticamente la tanqueada vinculada al eliminar su transacción asociada.
     - RPCs de carteras y ciclo: `swap_carteras_orden`, `process_recurring_expenses_rpc`, `cycle_id_colombia`.
     - RPCs de catálogo: `rename_categoria_cascade`, `rename_macro_cascade`, `swap_macro_orden`, `swap_subcategoria_orden`.
     - RPCs de préstamos: `crear_prestamo_rpc`, `cobrar_prestamo_rpc`, `eliminar_prestamo_rpc`.
   - **Seguridad RLS y Permisos**: Acceso exclusivo a usuarios `authenticated` mediante políticas `propietario_<tabla>`, revocando todo acceso a `anon` y `public`.

2. **Motor Offline-First con Exclusión Mutua Multipestaña**:
   - Cola de persistencia offline basada en IndexedDB (`finanzas_offline_db`) con mutaciones atómicas (`insert`, `delete`, `update`) y coalescencia de operaciones sobre el mismo registro.
   - **Coordinación entre Pestañas sin Deadlocks**:
     - Separación clara entre operaciones desbloqueadas (`*Unlocked`) y wrappers públicos bajo lock (`withQueueLock`).
     - Exclusión mutua principal mediante la Web Locks API (`navigator.locks`).
     - **Fallback de Exclusión Mutua por Lease**: Cuando el navegador no soporte `navigator.locks`, utiliza un mecanismo de lease lock en `localStorage` (clave `'finanzas_queue_fallback_lock'`, lease de 5000ms con identificador único de pestaña, reintentos con backoff exponencial y jitter, y liberación garantizada en bloque `finally`).
   - **Desacoplamiento Optimista**: Inserción remota (`insertRemote`) separada del cálculo optimista local (`applyOptimisticTransaction`), garantizando cero duplicación de saldos tras sincronizaciones offline.
   - **Visibilidad Inmediata de Errores y Blindaje de Sesión**: Emisión de eventos globales `supabase-sync-error` con el código y mensaje crudo de PostgreSQL/PostgREST ante cualquier rechazo remoto, validación estricta de `session.user.id` antes de interactuar con la tabla `transacciones` y normalización de cuentas nulas y montos enteros COP.

3. **Autenticación Limpia**:
   - Componente `AuthGate` sin contraseñas precargadas ni datos sensibles en código fuente. Recordación segura del último correo electrónico en `localStorage`.

4. **Ciclo Salarial y Segmentación por Periodos en Horario Colombia (`src/utils/periodFilter.ts` y `PeriodSelector.tsx`)**:
   - Evaluación estricta en zona horaria `America/Bogota` mediante `Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' })` para evitar desfases UTC en compras nocturnas.
   - Identificador canónico con año `YYYY-MM` (ej. `2026-10`) para el ciclo de corte día 25 al 24 del mes siguiente, más ajuste automático de fechas para gastos recurrentes en meses cortos.
   - Selector reutilizable `<PeriodSelector />` con 4 presets: `Ciclo actual`, `Ciclo anterior`, `30 días` y `Rango` personalizado (`Desde` / `Hasta`).

5. **Analíticas, Drill-Down y Control de Gasolina (`AnalyticsView.tsx`)**:
   - **Pulso del Periodo y Distribución por Macrocategoría**: Recálculo dinámico de ingresos, gastos, balance y tasa de ahorro sobre el rango seleccionado; muestra *Gasto Máximo Sugerido / Día* hasta el día 24 en `CICLO_ACTUAL` y *Promedio Diario Gastado* en los demás rangos. Incluye gráfico donut y lista interactiva con **drill-down** al hacer clic en cualquier macrocategoría para desplegar sus subcategorías (monto, % dentro de la macro y número de movimientos).
   - **Control de Gasolina por Vehículo (`MAZDA_2` y `MOTOCICLETA`)**: Registro, edición y eliminación de tanqueadas (`public.tanqueadas`) con gasto y galones filtrados por el periodo activo, conservando el rendimiento promedio (`km/gal`) y costo (`$/km`) calculados por tramos *full-to-full* sobre el histórico completo.
   - **Patrimonio Neto Consolidado y Runway**: Cálculo de liquidez + préstamos por cobrar - pasivos con proyección a 6 meses y cobertura de reserva (Runway) calculada dinámicamente frente a las categorías esenciales del presupuesto.
   - **Simulador de Crédito Mazda 2 (Amortización Francesa)**: Simulación período a período con tasa mensual efectiva real `(1 + EA)^(1/12) - 1`, escenarios *Reducir Plazo* y *Reducir Cuota*, y parametrización local de tasa E.A.

6. **Presupuestos y Catálogo Unificado (`BudgetAccordion.tsx`)**:
   - Gestión de categorías de `GASTO` e `INGRESO` en un catálogo unificado, con creación, edición, renombrado en cascada, archivado lógico y reordenamiento manual de macros y subcategorías.
   - Integración de `<PeriodSelector />` en *Gastos y Presupuestos*: en `CICLO_ACTUAL` y `CICLO_ANTERIOR` conserva las barras comparativas contra `presupuesto_base`, porcentaje ejecutado y disponible; en `ULTIMOS_30` y `PERSONALIZADO` muestra el total gastado y el conteo de movimientos en rango sin falsas alertas de sobregiro mensual.

7. **Historial de Movimientos, Filtros Avanzados y Exportación CSV (`TransactionsView.tsx`)**:
   - Buscador de texto en vivo, pestañas por tipo (`TODOS`, `GASTO`, `INGRESO`, `TRANSFERENCIA`, `AJUSTE`) y toggle de ciclo activo.
   - Panel desplegable de **Filtros Avanzados** con rango de fechas `Desde` / `Hasta` (evaluado en hora Bogotá), `Macrocategoría`, `Subcategoría` filtrada reactivamente y `Cartera / Cuenta` (coincidencia en cuenta principal, origen o destino).
   - Pastilla resumen viva encima del listado con el conteo de movimientos, total de gastos y total de ingresos del segmento filtrado.
   - Exportación a CSV (`exportTransactionsToCSV`) usando exactamente el listado filtrado activo.

8. **Gasto con Amortización de Deuda (Doble Impacto Contable)**:
   - Registro unificado de pagos de deuda (ej. Cuota regular Mazda 2 o abonos extraordinarios a capital) sin necesidad de movimientos manuales adicionales.
   - **Impacto Presupuestal y Pasivo Simultáneo**: Se computa como gasto del ciclo en la macro "Pago Deuda", se descuenta de la cartera de origen líquida (`cuenta_origen`) y suma contablemente a la cartera de pasivo (`cuenta_destino`), amortizando directamente su saldo negativo mediante el trigger transaccional de Supabase.
   - **Selector Dual y Sugerencia Inteligente**: En `QuickRegister` y `EditTransactionModal`, al seleccionar la macro "Pago Deuda", se activan dos selectores: cartera líquida de origen y cartera de deuda receptora (con pre-selección automática basada en subcategoría: Mazda/Carro -> Crédito Mazda 2, Lulo -> TC Lulo Bank, Rappi -> RappiCard).

9. **Carteras, Tarjetas de Crédito y Préstamos por Cobrar (`WalletsView.tsx`)**:
   - **Ciclo de Vida de Carteras**: Creación y edición accesible (`WalletModal`) con selector de tipo (`BOLSILLO`, `DEBITO`, `EFECTIVO`, `CREDITO`, `PRESTAMO`), saldo inicial en COP e icono personalizable. Archivado lógico (`activa = false`) cuando existen movimientos históricos y eliminación física cuando no los hay, con sección colapsable para restaurar archivadas.
   - **Monitor de Ciclo de Facturación para Tarjetas de Crédito (`CreditCardCycleModal`)**: Pastilla interactiva (`Corte: día {dia_corte} · Paga: día {dia_pago}`), cálculo en horario Colombia (`America/Bogota`), total a pagar en el corte, fecha límite, cupo disponible con barra de utilización e historial de compras del corte.
   - **Préstamos por Cobrar**: Registro de préstamos otorgados, cobro hacia cartera líquida destino y eliminación con reversión atómica de transacciones vinculadas mediante RPCs en Supabase.

10. **Rendimiento, Code Splitting y PWA**:
    - Carga diferida (`React.lazy` y `Suspense`) del módulo `AnalyticsView` y gráficos Recharts.
    - Service Worker (`finanzas-pwa-v36` en `public/sw.js`) con estrategia cache-first para recursos estáticos propios y purga selectiva de versiones previas.

---

## 🏗️ Tecnologías

- **Frontend**: React 19, TypeScript 6
- **Empaquetador**: Vite 8
- **Persistencia & Backend**: Supabase (PostgreSQL 15+, Triggers SQL, RPCs, Realtime WebSockets, RLS)
- **Estilos**: TailwindCSS 3
- **Iconografía**: Lucide React
- **Gráficos**: Recharts (cargado bajo demanda)
- **Linter**: Oxlint
- **Despliegue**: Vercel

---

## 📋 Comandos Disponibles

- `npm run dev`: Inicia el servidor de desarrollo local con recarga rápida (HMR).
- `npm run lint`: Ejecuta el análisis estático con `oxlint`.
- `npx tsc --noEmit`: Validación estricta de tipos TypeScript (0 errores).
- `npm run build`: Compilación de producción (`tsc -b && vite build`).
- `npm run preview`: Previsualización local del bundle generado en `dist/`.
- `npx vercel --prod --yes`: Despliegue directo a producción en Vercel.

---

## 🔐 Ejecución de Migraciones de Base de Datos

> [!IMPORTANT]
> **REGLA DE DESPLIEGUE OBLIGATORIA**: Aplicar las migraciones correspondientes en el SQL Editor de Supabase **ANTES** de publicar una nueva versión del frontend que dependa de ellas.

Migraciones incluidas en `supabase/migrations/`:

1. **`20261027_hardening_rls_and_constraints.sql`**: Endurecimiento RLS, pre-validación contable y restricciones únicas por usuario. Requiere definir el UUID propietario en la sentencia inicial antes de ejecutar:

```sql
BEGIN;

-- Reemplazar con el UUID real de su usuario propietario en auth.users (Authentication -> Users):
SET LOCAL app.owner_user_id = '00000000-0000-0000-0000-000000000000';

-- ... (cuerpo completo de la migración) ...

COMMIT;
```

2. **`20261028_idempotency_client_mutation_id.sql`**: Idempotencia para reintentos offline mediante `client_mutation_id` (`IF NOT EXISTS`).
3. **`20261028_carteras_lifecycle_and_credit_cycle.sql`**: Columnas `activa`, `dia_corte`, `dia_pago` y `limite_credito` en `public.carteras`.
4. **`20261117_categorias_ingresos_y_cascada.sql`**: Catálogo unificado `GASTO`/`INGRESO`, consolidación de macros y RPCs `rename_categoria_cascade` y `rename_macro_cascade`.
5. **`20261118_catalogo_orden_manual.sql`**: Columnas `orden_macro`/`orden` en `catalogo_categorias` y RPCs `swap_macro_orden` y `swap_subcategoria_orden`.
6. **`20261118_prestamos_y_gasolina.sql`**: Tablas `public.prestamos` y `public.tanqueadas` con RLS, RPCs de préstamos y trigger de borrado en cascada para tanqueadas.

---

## ⚠️ Riesgos Aceptados

1. **Uso en varios dispositivos**:
   Un reintento tardío de una actualización ya confirmada puede sobrescribir una edición posterior hecha desde otro dispositivo. Mitigarlo requeriría control de versión en el servidor. Se asume un único dispositivo activo.

2. **Presupuestos, configuración, préstamos y tanqueadas**:
   Las mutaciones de catálogo/presupuestos, carteras, préstamos y tanqueadas se ejecutan directamente online y no pasan por la cola offline de transacciones.

3. **Regla de despliegue**:
   Verificar que todas las migraciones de `supabase/migrations/` estén aplicadas en Supabase antes de publicar actualizaciones del frontend.
