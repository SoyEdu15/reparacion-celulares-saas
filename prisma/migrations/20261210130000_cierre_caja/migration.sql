-- Cierre de caja diario.
CREATE TABLE "cierres_caja" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "dia" TEXT NOT NULL,
    "base_inicial" INTEGER NOT NULL,
    "entradas_efectivo" INTEGER NOT NULL,
    "salidas_efectivo" INTEGER NOT NULL,
    "efectivo_esperado" INTEGER NOT NULL,
    "efectivo_contado" INTEGER NOT NULL,
    "diferencia" INTEGER NOT NULL,
    "otros_medios" INTEGER NOT NULL DEFAULT 0,
    "nota" TEXT,
    "cerrado_por_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "cierres_caja_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cierres_caja_tenant_id_dia_key" ON "cierres_caja"("tenant_id", "dia");

ALTER TABLE "cierres_caja" ADD CONSTRAINT "cierres_caja_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cierres_caja" ADD CONSTRAINT "cierres_caja_cerrado_por_id_fkey" FOREIGN KEY ("cerrado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RLS: misma política estándar que el resto de tablas de tenant.
GRANT SELECT, INSERT, UPDATE, DELETE ON cierres_caja TO app_tenant, app_admin;
ALTER TABLE cierres_caja ENABLE ROW LEVEL SECURITY;
ALTER TABLE cierres_caja FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON cierres_caja
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
