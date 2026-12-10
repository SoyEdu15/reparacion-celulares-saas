import { z } from 'zod';

// Mensajes de validación por defecto en español (antes salían en inglés,
// p. ej. "Too small: expected number to be >0").
z.config(z.locales.es());
