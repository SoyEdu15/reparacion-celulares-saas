import { Prisma } from '@prisma/client';
import { withTenant } from '@/lib/rls';

/**
 * Órdenes donde el cliente todavía debe plata: el total a cobrar (factura si
 * ya se entregó; si no, presupuesto final o, en su defecto, el estimado) es
 * mayor que lo neto pagado (abonos + saldo − devoluciones, igual que
 * netoPagado() en pagos-reparacion.ts). No cuentan las órdenes no reparables
 * ni canceladas.
 *
 * Se calcula en SQL para no traer todo el historial de órdenes a memoria.
 */

export type OrdenPorCobrar = {
  id: string;
  numeroOrden: number;
  estado: string;
  fechaRecibido: Date;
  clienteId: string;
  clienteNombre: string;
  clienteTelefono: string;
  equipo: string;
  presupuesto: number;
  abonado: number;
  saldo: number;
  diasDesdeIngreso: number;
};

const DIA_MS = 24 * 60 * 60 * 1000;

type Fila = {
  id: string;
  numero_orden: number;
  estado: string;
  fecha_recibido: Date;
  cliente_id: string;
  cliente_nombre: string;
  cliente_telefono: string;
  marca: string;
  modelo: string;
  presupuesto: number;
  abonado: number;
};

function consultaPorCobrar(filtro: Prisma.Sql) {
  return Prisma.sql`
    SELECT * FROM (
      SELECT r.id, r.numero_orden, r.estado::text AS estado, r.fecha_recibido,
             c.id AS cliente_id, c.nombre AS cliente_nombre, c.telefono AS cliente_telefono,
             e.marca, e.modelo,
             COALESCE(f.total, r.presupuesto_final, r.presupuesto_estimado)::int AS presupuesto,
             COALESCE(p.neto, 0)::int AS abonado
      FROM reparaciones r
      JOIN clientes c ON c.id = r.cliente_id
      JOIN equipos e ON e.id = r.equipo_id
      LEFT JOIN LATERAL (
        SELECT total FROM facturas WHERE reparacion_id = r.id ORDER BY created_at DESC LIMIT 1
      ) f ON true
      LEFT JOIN LATERAL (
        SELECT SUM(CASE WHEN tipo = 'DEVOLUCION' THEN -monto ELSE monto END) AS neto
        FROM pagos_reparacion WHERE reparacion_id = r.id
      ) p ON true
      WHERE r.estado::text NOT IN ('NO_REPARABLE', 'CANCELADO') ${filtro}
    ) x
    WHERE x.presupuesto IS NOT NULL AND x.presupuesto > x.abonado
    ORDER BY x.fecha_recibido ASC
  `;
}

function aOrden(f: Fila): OrdenPorCobrar {
  return {
    id: f.id,
    numeroOrden: f.numero_orden,
    estado: f.estado,
    fechaRecibido: f.fecha_recibido,
    clienteId: f.cliente_id,
    clienteNombre: f.cliente_nombre,
    clienteTelefono: f.cliente_telefono,
    equipo: `${f.marca} ${f.modelo}`,
    presupuesto: f.presupuesto,
    abonado: f.abonado,
    saldo: f.presupuesto - f.abonado,
    diasDesdeIngreso: Math.max(0, Math.floor((Date.now() - new Date(f.fecha_recibido).getTime()) / DIA_MS)),
  };
}

/** Listado de la pantalla "Por cobrar". `q` busca por # de orden, nombre o teléfono del cliente. */
export async function listarPorCobrar(tenantId: string, q = ''): Promise<OrdenPorCobrar[]> {
  const texto = q.trim();
  let filtro = Prisma.empty;
  if (texto) {
    const like = `%${texto.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const numero = /^#?\d{1,9}$/.test(texto) ? Number(texto.replace('#', '')) : null;
    filtro =
      numero != null
        ? Prisma.sql`AND (r.numero_orden = ${numero} OR c.telefono ILIKE ${like})`
        : Prisma.sql`AND (c.nombre ILIKE ${like} OR c.telefono ILIKE ${like})`;
  }
  const filas = await withTenant(tenantId, (tx) => tx.$queryRaw<Fila[]>(consultaPorCobrar(filtro)));
  return filas.map(aOrden);
}

/** Órdenes con saldo pendiente de un cliente (ficha del cliente). */
export async function listarPorCobrarDeCliente(tenantId: string, clienteId: string): Promise<OrdenPorCobrar[]> {
  const filas = await withTenant(tenantId, (tx) =>
    tx.$queryRaw<Fila[]>(consultaPorCobrar(Prisma.sql`AND r.cliente_id = ${clienteId}`)),
  );
  return filas.map(aOrden);
}

/** Cantidad de órdenes con saldo y total adeudado (tarjeta del dashboard). */
export async function resumenPorCobrar(tenantId: string): Promise<{ cantidad: number; total: number }> {
  const ordenes = await listarPorCobrar(tenantId);
  return { cantidad: ordenes.length, total: ordenes.reduce((s, o) => s + o.saldo, 0) };
}
