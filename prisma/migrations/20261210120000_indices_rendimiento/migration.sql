-- Índices de rendimiento (solo índices, sin cambios de modelos).

-- CreateIndex
CREATE INDEX IF NOT EXISTS "facturas_tenant_id_created_at_idx" ON "facturas"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "historial_estados_tenant_id_estado_nuevo_created_at_idx" ON "historial_estados"("tenant_id", "estado_nuevo", "created_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "reparaciones_tenant_id_created_at_idx" ON "reparaciones"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "reparaciones_tenant_id_fecha_fin_garantia_idx" ON "reparaciones"("tenant_id", "fecha_fin_garantia");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "productos_tenant_id_codigo_idx" ON "productos"("tenant_id", "codigo");
