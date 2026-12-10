import type { EstadoReparacion, Prisma } from '@prisma/client';
import { crearAbonoInicial } from './pagos-reparacion';
import { validarOrdenGarantia } from './garantias';
import { withTenant } from '@/lib/rls';
import { encryptPin } from '@/lib/crypto/pin-encryption';
import { uploadFoto, presignFotoView } from '@/lib/storage/r2';
import type { IngresoEquipoInput } from '@/lib/validation/reparacion';

/**
 * Purga manual del PIN/patrón (sección 7.1). Sobrescribe el valor cifrado
 * (la columna es NOT NULL, así que no se puede dejar en null; el vacío +
 * purgadoEn seteado es la señal de "ya no hay nada que descifrar aquí").
 * Queda quién y cuándo purgó, para auditoría.
 */
export function purgarPin(tenantId: string, reparacionId: string, usuarioId: string) {
  return withTenant(tenantId, (tx) =>
    tx.pinDesbloqueo.update({
      where: { reparacionId },
      data: { valorCifrado: '', purgadoEn: new Date(), purgadoPorId: usuarioId },
    }),
  );
}

export const REPARACIONES_POR_PAGINA = 50;

/**
 * Lista de órdenes con buscador y paginación. `q` busca cada palabra en el
 * número de orden, el nombre o teléfono del cliente, y la marca, modelo o
 * IMEI del equipo (todas las palabras deben aparecer en alguno de esos campos).
 */
export async function listarReparaciones(
  tenantId: string,
  opciones: { estado?: EstadoReparacion; q?: string; pagina?: number } = {},
) {
  const palabras = (opciones.q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 6);
  const condiciones: Prisma.ReparacionWhereInput[] = palabras.map((w) => {
    const digitos = w.replace(/\D/g, '');
    const o: Prisma.ReparacionWhereInput[] = [
      { cliente: { nombre: { contains: w, mode: 'insensitive' } } },
      { equipo: { marca: { contains: w, mode: 'insensitive' } } },
      { equipo: { modelo: { contains: w, mode: 'insensitive' } } },
      { equipo: { imei: { contains: w, mode: 'insensitive' } } },
    ];
    if (digitos.length >= 3) o.push({ cliente: { telefono: { contains: digitos } } });
    const numero = /^#?\d{1,9}$/.test(w) ? Number(w.replace('#', '')) : null;
    if (numero != null) o.push({ numeroOrden: numero });
    return { OR: o };
  });
  const where: Prisma.ReparacionWhereInput = {
    ...(opciones.estado ? { estado: opciones.estado } : {}),
    ...(condiciones.length ? { AND: condiciones } : {}),
  };
  const pagina = Math.max(1, Math.floor(opciones.pagina ?? 1));

  const [total, reparaciones] = await withTenant(tenantId, (tx) =>
    Promise.all([
      tx.reparacion.count({ where }),
      tx.reparacion.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (pagina - 1) * REPARACIONES_POR_PAGINA,
        take: REPARACIONES_POR_PAGINA,
        include: {
          cliente: { select: { id: true, nombre: true, telefono: true } },
          equipo: { select: { id: true, marca: true, modelo: true } },
          tecnicoAsignado: { select: { id: true, nombre: true } },
        },
      }),
    ]),
  );
  return { total, pagina, reparaciones, paginas: Math.max(1, Math.ceil(total / REPARACIONES_POR_PAGINA)) };
}

export async function obtenerReparacionDetalle(tenantId: string, id: string) {
  const reparacion = await withTenant(tenantId, (tx) =>
    tx.reparacion.findUnique({
      where: { id },
      include: {
        cliente: true,
        equipo: true,
        tipoReparacion: true,
        recibidoPor: { select: { id: true, nombre: true } },
        tecnicoAsignado: { select: { id: true, nombre: true } },
        diagnosticadoPor: { select: { id: true, nombre: true } },
        reparadoPor: { select: { id: true, nombre: true } },
        presupuestoAprobadoPor: { select: { id: true, nombre: true } },
        pinDesbloqueo: true,
        fotos: { orderBy: [{ esFotoIngreso: 'desc' }, { createdAt: 'asc' }] },
        historialEstados: {
          orderBy: { createdAt: 'asc' },
          include: { usuario: { select: { id: true, nombre: true } } },
        },
      },
    }),
  );
  if (!reparacion) return null;

  const fotosConUrl = await Promise.all(
    reparacion.fotos.map(async (foto) => ({ ...foto, url: await presignFotoView(foto.storageKey) })),
  );

  return { ...reparacion, fotos: fotosConUrl };
}

/**
 * Ingreso de equipo (sección 4.1): todo en una sola operación — cliente
 * (existente o nuevo), equipo (existente o nuevo), snapshot de la política
 * de custodia vigente, y el PIN solo si hay valor + consentimiento
 * específico. Las fotos se suben después de crear la fila (necesitan el
 * id de la reparación para la ruta en el bucket).
 *
 * Asignación de técnico (opcional, tanto el dueño como el técnico pueden
 * elegirla en el formulario): si se indica un técnico ya en el ingreso, la
 * orden entra directo a DIAGNOSTICO en vez de a la cola ESPERANDO_TECNICO
 * — dejarla vacía es exactamente el flujo original (recibido/en cola son,
 * en la práctica de un mostrador, el mismo instante).
 */
export async function crearReparacion(tenantId: string, recibidoPorId: string, data: IngresoEquipoInput, fotos: File[]) {
  const reparacion = await withTenant(tenantId, async (tx) => {
    let tecnicoAsignado: { id: string; nombre: string } | null = null;
    if (data.tecnicoAsignadoId) {
      const usuario = await tx.usuario.findUnique({ where: { id: data.tecnicoAsignadoId } });
      if (!usuario || usuario.rol !== 'TECNICO' || !usuario.activo) {
        throw new Error('El técnico seleccionado no es válido');
      }
      tecnicoAsignado = { id: usuario.id, nombre: usuario.nombre };
    }

    let clienteId = data.clienteId;
    if (!clienteId) {
      const cliente = await tx.cliente.create({
        data: {
          tenantId,
          nombre: data.clienteNombre!,
          telefono: data.clienteTelefono!,
          cedula: data.clienteCedula,
          email: data.clienteEmail,
        },
      });
      clienteId = cliente.id;
    }

    // Reclamo de garantía: la orden original debe estar entregada, con
    // garantía vigente y ser del mismo equipo. Si no se eligió equipo pero el
    // IMEI coincide con uno de este mismo cliente, se reusa ese equipo.
    const garantia = data.esGarantiaDeId
      ? await validarOrdenGarantia(tx, data.esGarantiaDeId, { equipoId: data.equipoId, imei: data.equipoImei })
      : null;

    let equipoId = data.equipoId ?? (garantia && garantia.equipo.clienteId === clienteId ? garantia.equipoId : null);
    if (equipoId) {
      const equipoExistente = await tx.equipo.findUnique({ where: { id: equipoId } });
      if (!equipoExistente || equipoExistente.clienteId !== clienteId) {
        throw new Error('El equipo seleccionado no pertenece a este cliente');
      }
    } else {
      const equipo = await tx.equipo.create({
        data: {
          tenantId,
          clienteId,
          marca: data.equipoMarca!,
          modelo: data.equipoModelo!,
          color: data.equipoColor,
          imei: data.equipoImei,
        },
      });
      equipoId = equipo.id;
    }

    const tenant = await tx.tenant.update({
      where: { id: tenantId },
      data: { ultimoNumeroOrden: { increment: 1 } },
      select: { ultimoNumeroOrden: true, diasCustodiaGratis: true },
    });

    const fechaLimiteCustodia = new Date();
    fechaLimiteCustodia.setDate(fechaLimiteCustodia.getDate() + tenant.diasCustodiaGratis);

    const estadoInicial = tecnicoAsignado ? 'DIAGNOSTICO' : 'ESPERANDO_TECNICO';

    const nuevaReparacion = await tx.reparacion.create({
      data: {
        tenantId,
        clienteId,
        equipoId,
        numeroOrden: tenant.ultimoNumeroOrden,
        estado: estadoInicial,
        danosReportados: garantia ? `[GARANTÍA orden #${garantia.numeroOrden}] ${data.danosReportados}` : data.danosReportados,
        estadoFisico: data.estadoFisico,
        recibidoPorId,
        tecnicoAsignadoId: tecnicoAsignado?.id ?? null,
        tecnicoAsignadoEn: tecnicoAsignado ? new Date() : null,
        // En garantía no se cobra: presupuesto 0 ya aceptado (el diagnóstico pasa directo a reparar) y sin abono.
        presupuestoEstimado: garantia ? 0 : data.presupuestoEstimado,
        presupuestoEstimadoAceptado: garantia ? true : data.presupuestoEstimado != null && data.presupuestoEstimadoAceptado,
        anticipo: garantia ? 0 : (data.anticipo ?? 0),
        esReclamoGarantiaDeId: garantia?.id ?? null,
        // Mediodía en Bogotá: guardado a medianoche UTC se mostraría como el día anterior.
        fechaEstimadaEntrega: data.fechaEstimadaEntrega ? new Date(`${data.fechaEstimadaEntrega}T17:00:00.000Z`) : null,
        diasCustodiaGratisAplicado: tenant.diasCustodiaGratis,
        fechaLimiteCustodia,
        consentimientoDatosAceptadoEn: new Date(),
      },
    });

    await crearAbonoInicial(tx, {
      tenantId,
      reparacionId: nuevaReparacion.id,
      usuarioId: recibidoPorId,
      monto: garantia ? 0 : (data.anticipo ?? 0),
      metodoPago: data.anticipoMetodoPago,
    });

    await tx.historialEstado.create({
      data: {
        tenantId,
        reparacionId: nuevaReparacion.id,
        estadoAnterior: null,
        estadoNuevo: estadoInicial,
        usuarioId: recibidoPorId,
        notaCorta:
          (tecnicoAsignado ? `Equipo recibido y asignado a ${tecnicoAsignado.nombre}` : 'Equipo recibido') +
          (garantia ? ` — reclamo de garantía de la orden #${garantia.numeroOrden}` : ''),
      },
    });

    if (data.pinValor && data.consentimientoPin && data.pinTipo) {
      await tx.pinDesbloqueo.create({
        data: {
          tenantId,
          reparacionId: nuevaReparacion.id,
          tipo: data.pinTipo,
          valorCifrado: encryptPin(data.pinValor),
          consentimientoAceptadoEn: new Date(),
        },
      });
    }

    return nuevaReparacion;
  });

  const keys = await Promise.all(fotos.map((foto) => uploadFoto(tenantId, reparacion.id, foto)));

  await withTenant(tenantId, (tx) =>
    tx.fotoEquipo.createMany({
      data: keys.map((storageKey, i) => ({
        tenantId,
        reparacionId: reparacion.id,
        esFotoIngreso: true,
        storageKey,
        orden: i + 1,
        subidoPorId: recibidoPorId,
      })),
    }),
  );

  return reparacion;
}
