import { z } from 'zod';
import './zod-es';

/** Contraseña de usuario del taller: mínimo 8 caracteres, con al menos una letra y un número. */
export const passwordSchema = z
  .string()
  .min(8, 'La contraseña debe tener mínimo 8 caracteres')
  .max(200)
  .regex(/\p{L}/u, 'La contraseña debe tener al menos una letra')
  .regex(/\d/, 'La contraseña debe tener al menos un número');

/** Lo mismo para el atributo `pattern` de los <input> (validación inmediata en el navegador). */
export const PASSWORD_PATTERN_HTML = '(?=.*[A-Za-zÁÉÍÓÚÜÑáéíóúüñ])(?=.*[0-9]).{8,}';
export const PASSWORD_AYUDA = 'Mínimo 8 caracteres, con al menos una letra y un número';

export const crearTecnicoSchema = z.object({
  nombre: z.string().trim().min(2, 'Nombre muy corto').max(120),
  email: z.string().trim().toLowerCase().email('Email inválido'),
  password: passwordSchema,
});

export const editarTecnicoSchema = z.object({
  id: z.string().uuid(),
  nombre: z.string().trim().min(2, 'Nombre muy corto').max(120),
  email: z.string().trim().toLowerCase().email('Email inválido'),
  password: z.union([z.literal(''), passwordSchema]),
});

export const toggleActivoSchema = z.object({
  id: z.string().uuid(),
  activo: z.boolean(),
});

export const cambiarPasswordPropiaSchema = z
  .object({
    passwordActual: z.string().min(1, 'Ingresa tu contraseña actual'),
    passwordNueva: passwordSchema,
    passwordConfirmar: z.string(),
  })
  .refine((data) => data.passwordNueva === data.passwordConfirmar, {
    message: 'Las contraseñas nuevas no coinciden',
    path: ['passwordConfirmar'],
  })
  .refine((data) => data.passwordActual !== data.passwordNueva, {
    message: 'La nueva contraseña debe ser distinta a la actual',
    path: ['passwordNueva'],
  });

export const restablecerPasswordSchema = z.object({ id: z.string().uuid() });
