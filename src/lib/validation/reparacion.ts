import { z } from 'zod';
import './zod-es';
import { telefonoNullableSchema } from './telefono';
import { esDiaValido, hoyBogota, sumarDias } from '@/lib/fechas-bogota';

export const tipoPinValues = ['PIN', 'PATRON', 'CONTRASENA', 'OTRO'] as const;

export const ingresoEquipoSchema = z
  .object({
    clienteId: z.string().uuid().nullable(),
    clienteNombre: z.string().trim().max(160).nullable(),
    clienteTelefono: telefonoNullableSchema,
    clienteCedula: z.string().trim().max(20).nullable(),
    clienteEmail: z.string().trim().toLowerCase().max(200).nullable(),

    equipoId: z.string().uuid().nullable(),
    equipoMarca: z.string().trim().max(60).nullable(),
    equipoModelo: z.string().trim().max(60).nullable(),
    equipoColor: z.string().trim().max(40).nullable(),
    equipoImei: z.string().trim().max(40).nullable(),

    danosReportados: z.string().trim().min(3, 'Describe el daño o falla reportado').max(2000),
    estadoFisico: z.string().trim().max(2000).nullable(),

    /** Opcional: si se asigna un técnico ya en el ingreso, la orden entra directo a diagnóstico en vez de a la cola. */
    tecnicoAsignadoId: z.string().uuid().nullable(),

    fechaEstimadaEntrega: z
      .string()
      .trim()
      .nullable()
      .refine((v) => v === null || esDiaValido(v), { message: 'La fecha estimada de entrega no es válida' })
      .refine((v) => v === null || v >= hoyBogota(), { message: 'La fecha estimada de entrega no puede ser anterior a hoy' })
      .refine((v) => v === null || v <= sumarDias(hoyBogota(), 366), {
        message: 'La fecha estimada de entrega está demasiado lejos (máximo un año)',
      }),
    presupuestoEstimado: z.number({ message: 'Presupuesto inválido' }).int('Presupuesto inválido').positive('El presupuesto debe ser mayor a cero').nullable(),
    presupuestoEstimadoAceptado: z.boolean(),
    /** Abono opcional que el cliente deja en el ingreso; queda como el primer pago de la orden (ver PagoReparacion). */
    anticipo: z.number({ message: 'Abono inválido' }).int('Abono inválido').min(0, 'El abono no puede ser negativo').nullable(),
    anticipoMetodoPago: z.enum(['EFECTIVO', 'TRANSFERENCIA', 'TARJETA', 'OTRO']).default('EFECTIVO'),

    /** Reclamo de garantía: id de la orden entregada cuya garantía cubre este ingreso (sin cobro). */
    esGarantiaDeId: z.string().uuid().nullable().default(null),

    consentimientoDatos: z.boolean().refine((v) => v === true, {
      message: 'Debes aceptar el tratamiento de datos personales (Habeas Data)',
    }),

    pinTipo: z.enum(tipoPinValues).nullable(),
    pinValor: z.string().trim().max(200).nullable(),
    consentimientoPin: z.boolean(),
  })
  .refine((data) => Boolean(data.clienteId) || Boolean(data.clienteNombre && data.clienteTelefono), {
    message: 'Selecciona un cliente existente o completa nombre y teléfono para crear uno nuevo',
    path: ['clienteNombre'],
  })
  .refine((data) => Boolean(data.equipoId) || Boolean(data.equipoMarca && data.equipoModelo), {
    message: 'Selecciona un equipo existente o completa marca y modelo para crear uno nuevo',
    path: ['equipoMarca'],
  })
  .refine((data) => !data.pinValor || data.consentimientoPin, {
    message: 'Para guardar el PIN/patrón, el cliente debe aceptar el consentimiento específico',
    path: ['consentimientoPin'],
  })
  .refine((data) => !data.pinValor || Boolean(data.pinTipo), {
    message: 'Indica el tipo de PIN/patrón',
    path: ['pinTipo'],
  });

export type IngresoEquipoInput = z.infer<typeof ingresoEquipoSchema>;

export const asignarTecnicoSchema = z.object({
  reparacionId: z.string().uuid(),
  tecnicoId: z.string().uuid(),
});
