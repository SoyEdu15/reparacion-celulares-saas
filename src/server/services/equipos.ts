import type { Prisma } from '@prisma/client';
import { withTenant } from '@/lib/rls';
import { digitosTelefono } from './clientes';

export const EQUIPOS_POR_PAGINA = 50;

/**
 * Lista de equipos con buscador y paginación. `q` busca cada palabra en el
 * IMEI, la marca, el modelo, el color y el nombre o teléfono del cliente
 * (todas las palabras deben aparecer en alguno de esos campos).
 */
export async function listarEquipos(tenantId: string, opciones: { q?: string; pagina?: number } = {}) {
  const palabras = (opciones.q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 6);
  const condiciones: Prisma.EquipoWhereInput[] = palabras.map((w) => {
    const o: Prisma.EquipoWhereInput[] = [
      { imei: { contains: w, mode: 'insensitive' } },
      { marca: { contains: w, mode: 'insensitive' } },
      { modelo: { contains: w, mode: 'insensitive' } },
      { color: { contains: w, mode: 'insensitive' } },
      { cliente: { nombre: { contains: w, mode: 'insensitive' } } },
    ];
    const digitos = digitosTelefono(w);
    if (digitos.length >= 3) o.push({ cliente: { telefono: { contains: digitos } } });
    return { OR: o };
  });
  const where: Prisma.EquipoWhereInput = condiciones.length ? { AND: condiciones } : {};
  const pagina = Math.max(1, Math.floor(opciones.pagina ?? 1));

  const [total, equipos] = await withTenant(tenantId, (tx) =>
    Promise.all([
      tx.equipo.count({ where }),
      tx.equipo.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (pagina - 1) * EQUIPOS_POR_PAGINA,
        take: EQUIPOS_POR_PAGINA,
        include: { cliente: { select: { id: true, nombre: true, telefono: true } } },
      }),
    ]),
  );
  return { total, pagina, equipos, paginas: Math.max(1, Math.ceil(total / EQUIPOS_POR_PAGINA)) };
}

/**
 * Incluye el historial de reparaciones del equipo (sección 4.5: reemplazo de
 * un módulo de inventario — el foco es trazabilidad histórica) para poder
 * ver de un vistazo si tiene una reparación con garantía vigente antes de
 * registrar un ingreso nuevo (sección 4.4).
 */
export function obtenerEquipo(tenantId: string, id: string) {
  return withTenant(tenantId, (tx) =>
    tx.equipo.findUnique({
      where: { id },
      include: {
        cliente: { select: { id: true, nombre: true } },
        reparaciones: {
          orderBy: { fechaRecibido: 'desc' },
          include: { tecnicoAsignado: { select: { nombre: true } } },
        },
      },
    }),
  );
}

type DatosEquipo = { marca: string; modelo: string; color: string; imei: string };

export function crearEquipo(tenantId: string, clienteId: string, data: DatosEquipo) {
  return withTenant(tenantId, (tx) =>
    tx.equipo.create({
      data: {
        tenantId,
        clienteId,
        marca: data.marca,
        modelo: data.modelo,
        color: data.color || null,
        imei: data.imei || null,
      },
    }),
  );
}

export function editarEquipo(tenantId: string, id: string, data: DatosEquipo) {
  return withTenant(tenantId, (tx) =>
    tx.equipo.update({
      where: { id },
      data: {
        marca: data.marca,
        modelo: data.modelo,
        color: data.color || null,
        imei: data.imei || null,
      },
    }),
  );
}
