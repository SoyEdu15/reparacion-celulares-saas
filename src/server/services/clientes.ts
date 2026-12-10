import type { Prisma } from '@prisma/client';
import { withTenant } from '@/lib/rls';

export const CLIENTES_POR_PAGINA = 50;

/**
 * Deja solo los dígitos de un teléfono escrito como sea ("+57 300-123 4567",
 * "300 123 4567"…) y quita el 57 del país si el número quedó con 12 dígitos,
 * para comparar contra el número local guardado como "+57XXXXXXXXXX".
 */
export function digitosTelefono(texto: string): string {
  const d = texto.replace(/\D/g, '');
  return d.length === 12 && d.startsWith('57') ? d.slice(2) : d;
}

/**
 * Lista de clientes con buscador y paginación. `q` busca cada palabra en el
 * nombre, la cédula o el teléfono (este último comparando solo dígitos, con o
 * sin +57). Todas las palabras deben aparecer en alguno de esos campos.
 */
export async function listarClientes(tenantId: string, opciones: { q?: string; pagina?: number } = {}) {
  const q = (opciones.q ?? '').trim();
  // Un teléfono escrito con espacios ("300 123 4567") es una sola búsqueda, no tres palabras.
  const telefonoCompleto = /^[\d\s+().-]+$/.test(q) ? digitosTelefono(q) : '';
  const palabras = telefonoCompleto ? [telefonoCompleto] : q.split(/\s+/).filter(Boolean).slice(0, 6);
  const condiciones: Prisma.ClienteWhereInput[] = palabras.map((w) => {
    const o: Prisma.ClienteWhereInput[] = [
      { nombre: { contains: w, mode: 'insensitive' } },
      { cedula: { contains: w, mode: 'insensitive' } },
    ];
    const digitos = digitosTelefono(w);
    if (digitos.length >= 3) o.push({ telefono: { contains: digitos } });
    return { OR: o };
  });
  const where: Prisma.ClienteWhereInput = condiciones.length ? { AND: condiciones } : {};
  const pagina = Math.max(1, Math.floor(opciones.pagina ?? 1));

  const [total, clientes] = await withTenant(tenantId, (tx) =>
    Promise.all([
      tx.cliente.count({ where }),
      tx.cliente.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (pagina - 1) * CLIENTES_POR_PAGINA,
        take: CLIENTES_POR_PAGINA,
      }),
    ]),
  );
  return { total, pagina, clientes, paginas: Math.max(1, Math.ceil(total / CLIENTES_POR_PAGINA)) };
}

/** Búsqueda por teléfono o cédula (sección 4.1: "busca por teléfono/cédula"). */
export function buscarClientes(tenantId: string, q: string) {
  const digitos = digitosTelefono(q);
  return withTenant(tenantId, (tx) =>
    tx.cliente.findMany({
      where: {
        OR: [
          { telefono: { contains: q } },
          ...(digitos.length >= 3 ? [{ telefono: { contains: digitos } }] : []),
          { cedula: { contains: q } },
          { nombre: { contains: q, mode: 'insensitive' } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
  );
}

export function obtenerCliente(tenantId: string, id: string) {
  return withTenant(tenantId, (tx) =>
    tx.cliente.findUnique({
      where: { id },
      include: {
        equipos: { orderBy: { createdAt: 'desc' } },
        // Órdenes del cliente con lo necesario para calcular su saldo
        // (mismo criterio que services/por-cobrar.ts).
        reparaciones: {
          orderBy: { fechaRecibido: 'desc' },
          select: {
            id: true,
            numeroOrden: true,
            estado: true,
            fechaRecibido: true,
            presupuestoEstimado: true,
            presupuestoFinal: true,
            equipo: { select: { marca: true, modelo: true } },
            pagos: { select: { tipo: true, monto: true } },
            facturas: { orderBy: { createdAt: 'desc' }, take: 1, select: { total: true } },
          },
        },
      },
    }),
  );
}

type DatosCliente = { nombre: string; telefono: string; cedula: string; email: string };

export function crearCliente(tenantId: string, data: DatosCliente) {
  return withTenant(tenantId, (tx) =>
    tx.cliente.create({
      data: {
        tenantId,
        nombre: data.nombre,
        telefono: data.telefono,
        cedula: data.cedula || null,
        email: data.email || null,
      },
    }),
  );
}

export function editarCliente(tenantId: string, id: string, data: DatosCliente) {
  return withTenant(tenantId, (tx) =>
    tx.cliente.update({
      where: { id },
      data: {
        nombre: data.nombre,
        telefono: data.telefono,
        cedula: data.cedula || null,
        email: data.email || null,
      },
    }),
  );
}
